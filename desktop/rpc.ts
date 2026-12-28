import type { wardleyWorkspace } from './wardley';
import { reviewProposal } from './proposal-dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { inject, Injectable } from '@angular/core';
import { ModelerService } from 'src/app/tools/modeler/services/modeler.service';
import {
  draftStory,
  type ReviewedEdit,
  importEsdm,
  exportEsdm,
  proposeChanges,
} from './layout/editor-layout.js';
import { EditorAdapter } from './editor';
import { DesktopChanges, Documents } from './documents';

type Outcome =
  'pending' | 'applying' | 'withdrawn' | 'accepted' | 'rejected' | 'stale';

export interface RpcRequest {
  ticket: number;
  method: string;
  params: Record<string, unknown>;
}

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

@Injectable({ providedIn: 'root' })
export class EditorRpc {
  wardley?: ReturnType<typeof wardleyWorkspace>;
  private readonly editor = inject(EditorAdapter);
  private readonly documents = inject(Documents);
  private readonly changes = inject(DesktopChanges);
  private readonly modeler = inject(ModelerService);
  private readonly messages = inject(MatSnackBar);
  constructor() {
    this.documents.onDesktopImport = () => {
      this.preview = {
        desktop: true,
        id: crypto.randomUUID(),
        generation: this.changes.generation,
        snapshot: JSON.stringify(this.editor.snapshot()),
        semantic: this.withoutGeometry(),
        reviewable: true,
        version: 0,
      };
    };
  }
  private draftId?: string;
  private dismissDialog?: () => void;
  // Only the issuer receives the capability. Never serialize it in status,
  // inspection, review, error messages, or the document itself.
  private receipts = new Map<
    string,
    { document: string; key: string; outcome: Outcome }
  >();

  private issue(id: string, document: string) {
    if (this.receipts.size >= 128)
      this.receipts.delete(this.receipts.keys().next().value!);
    const key = crypto.randomUUID();
    this.receipts.set(id, { document, key, outcome: 'pending' });
    return key;
  }

  private mark(id: string | undefined, outcome: Outcome) {
    const receipt = id && this.receipts.get(id);
    if (
      receipt &&
      (receipt.outcome === 'pending' || receipt.outcome === 'applying')
    )
      receipt.outcome = outcome;
  }
  private preview?: {
    desktop?: boolean;
    openRequest?: string;
    invalidated?: string;
    withdrawn?: string;
    id: string;
    generation: number;
    snapshot: string;
    version: number;
    semantic: string;
    reviewable: boolean;
    proposal?: {
      id: string;
      snapshot: string;
      text: string;
      edit: ReviewedEdit;
    };
    review?: {
      claim?: string;
      id: string;
      snapshot: string;
      text: string;
      refresh: boolean;
      edit?: ReviewedEdit;
    };
  };

  private withoutGeometry() {
    const data = this.editor.snapshot();
    for (const object of data.domainStory.businessObjects) {
      for (const key of ['x', 'y', 'waypoints'])
        Reflect.deleteProperty(object, key);
    }
    return JSON.stringify(data);
  }

  async reply(request: RpcRequest) {
    try {
      return { result: await this.dispatch(request) };
    } catch (error) {
      return {
        error: {
          code: error instanceof RpcError ? error.code : -32000,
          message: error instanceof Error ? error.message : String(error),
        },
      };
    }
  }

  private async dispatch({ method, params }: RpcRequest) {
    if (method.startsWith('wardley.') && this.wardley) {
      if (
        method === 'wardley.start' &&
        (this.documents.isBusy ||
          this.dismissDialog ||
          this.modeler.getModeler().get('directEditing').isActive())
      )
        throw new RpcError(
          -32003,
          'Finish the current editor operation first.',
        );
      return this.wardley.request(method, params);
    }
    if (
      this.wardley?.visible &&
      (method === 'story.proposeNew' || method === 'story.propose')
    )
      throw new RpcError(
        -32003,
        'Return to Egon before proposing story edits.',
      );
    const model = this.modeler.getModeler();
    const active =
      this.preview?.generation === this.changes.generation
        ? this.preview
        : undefined;
    const status = () => ({
      title: this.editor.title(),
      dirty: this.editor.dirty(),
      withdrawn: active?.withdrawn ?? null,
      proposal: this.draftId ?? active?.proposal?.id ?? null,
      reviewIn: active?.desktop ? 'Egon' : active?.reviewable ? 'Neovim' : null,
      reviewable: active?.reviewable ?? false,
      document: active?.id ?? null,
      version: active?.version ?? null,
    });
    if (method === 'story.withdraw') {
      const { document, proposal, withdrawalKey } = params;
      const receipt =
        typeof proposal === 'string' && this.receipts.get(proposal);
      if (
        !receipt ||
        receipt.document !== document ||
        receipt.key !== withdrawalKey
      )
        throw new RpcError(-32004, 'Invalid proposal receipt.');
      if (receipt.outcome === 'pending') {
        if (this.draftId === proposal) {
          this.draftId = undefined;
        } else if (
          active &&
          active.id === document &&
          active.proposal?.id === proposal
        ) {
          active.proposal = undefined;
          active.review = undefined;
          active.withdrawn = String(proposal);
        } else {
          receipt.outcome = 'stale';
        }
        if (receipt.outcome === 'pending') {
          receipt.outcome = 'withdrawn';
          if (this.dismissDialog) {
            this.dismissDialog();
            this.dismissDialog = undefined;
            this.messages.open(
              'MCP proposal withdrawn. No changes applied.',
              'Dismiss',
            );
          }
        }
      }
      return {
        document,
        proposal,
        outcome: receipt.outcome,
        withdrawn: receipt.outcome === 'withdrawn',
      };
    }
    if (method === 'story.resolveReview') {
      if (
        !active ||
        active.desktop ||
        active.id !== params.document ||
        !active.review ||
        active.review.id !== params.review ||
        !active.review.claim ||
        active.review.claim !== params.claim ||
        !active.proposal ||
        typeof params.applied !== 'boolean' ||
        this.receipts.get(active.proposal.id)?.outcome !== 'applying'
      )
        throw new RpcError(-32004, 'Review is no longer current.');
      active.review.claim = undefined;
      this.mark(active.proposal.id, params.applied ? 'accepted' : 'pending');
      if (params.applied) active.proposal = undefined;
      return { document: active.id, review: active.review.id };
    }
    if (method === 'editor.status') {
      const selected = model.get('selection').get();
      const arrow =
        selected.length === 1 && selected[0].waypoints
          ? selected[0]
          : undefined;
      const path =
        active && arrow && this.changes.origin?.trace.get(arrow.id)?.[0]?.path;
      const match = path?.match(/^\/sentences\/(\d+)\/edges\//);
      return { ...status(), selectedIndex: match ? Number(match[1]) : null };
    }
    if (
      ![
        'story.open',
        'story.inspect',
        'story.review',
        'story.propose',
        'story.proposeNew',
        'story.receive',
        'story.checkReview',
        'story.rejectReview',
        'story.layout',
        'story.select',
        'story.replay',
        'editor.fit',
      ].includes(method)
    )
      throw new RpcError(-32601, 'Method not found');
    if (this.documents.isBusy || model.get('directEditing').isActive())
      throw new RpcError(-32003, 'Editor busy');
    if (active?.desktop && active.proposal && method !== 'story.inspect')
      throw new RpcError(-32005, 'Review the pending proposal in Egon first.');
    if (this.draftId)
      throw new RpcError(-32005, 'Review the new story in Egon first.');
    if (method === 'story.proposeNew') {
      const generation = this.changes.generation;
      const snapshot = JSON.stringify(this.editor.snapshot());
      const restored = this.changes.restoredDraftAvailable;
      const canStart = () =>
        !active &&
        generation === this.changes.generation &&
        !this.documents.isBusy &&
        !this.editor.dirty() &&
        !this.changes.file() &&
        !this.changes.origin &&
        !model.get('directEditing').isActive() &&
        (restored
          ? restored()
          : !this.editor.snapshot().domainStory.businessObjects.length) &&
        snapshot === JSON.stringify(this.editor.snapshot());
      if (!canStart())
        throw new RpcError(
          -32005,
          'Use an empty window or an unchanged startup draft. Save your work before starting another story.',
        );
      const text = await draftStory(params);
      const candidate = await importEsdm(text, 'occurrences');
      if (!canStart() || this.draftId)
        throw new RpcError(-32005, 'Editor changed while preparing the story.');
      const id = crypto.randomUUID();
      this.dismissDialog = reviewProposal(
        {},
        candidate.source,
        text,
        { proposed: candidate },
        async (apply) => {
          if (this.draftId !== id) return;
          this.draftId = undefined;
          this.dismissDialog = undefined;
          this.mark(id, apply ? 'applying' : 'rejected');
          if (!apply) return;
          try {
            if (!canStart())
              throw Error('Editor changed. Request a fresh story.');
            await this.documents.startStory(text);
            this.mark(id, 'accepted');
            this.messages.open(
              'Story created. Export YAML to keep it or use :DstReceive in Neovim.',
              'Dismiss',
              { duration: 6000 },
            );
          } catch (error) {
            this.mark(id, 'stale');
            this.messages.open(String(error), 'Dismiss');
          }
        },
        { restoredTitle: restored ? this.editor.title() : undefined },
      );
      this.draftId = id;
      return {
        document: 'new',
        withdrawalKey: this.issue(id, 'new'),
        queued: true,
        proposal: id,
        reviewIn: 'Egon',
        sentences: candidate.sentences.length,
      };
    }
    if (method === 'story.receive') {
      const origin = this.changes.origin;
      if (!active?.desktop || !origin || params.document !== active.id)
        throw new RpcError(-32004, 'Select a current Egon ESDM story.');
      if (active.semantic !== this.withoutGeometry())
        throw new RpcError(-32005, 'Export your manual changes first.');
      return { document: active.id, text: origin.text, view: origin.view };
    }
    if (method === 'story.open') {
      const { text, version, view = 'occurrences' } = params;
      if (
        typeof text !== 'string' ||
        !Number.isSafeInteger(version) ||
        typeof version !== 'number' ||
        version < 0 ||
        (view !== 'occurrences' && view !== 'shared')
      )
        throw new RpcError(
          -32602,
          'Expected YAML text, a nonnegative buffer version and a valid view',
        );
      // A transport failure can lose the reply after the handle rotated.
      // Return the same handle only for an exact retry of this live import.
      const openRequest =
        typeof params.openRequest === 'string' &&
        params.openRequest.length <= 96
          ? params.openRequest
          : undefined;
      if (
        openRequest &&
        active?.openRequest === openRequest &&
        version === active.version &&
        view === this.changes.origin?.view &&
        text === this.changes.origin?.text
      ) {
        return {
          document: active.id,
          version,
          title: this.editor.title(),
          invalidated: active.invalidated,
          sentences: this.changes.origin.sentences.length,
          lines: this.changes.origin.sentences.map((s) => s.line),
        };
      }
      if (params.document != null && params.document !== active?.id)
        throw new RpcError(-32004, 'Stale document');
      if (active?.desktop && params.document != null) {
        const origin = this.changes.origin;
        if (
          !origin ||
          params.reviewable !== true ||
          params.receive !== true ||
          view !== origin.view ||
          text.replace(/\r\n/g, '\n').replace(/\n$/, '') !==
            origin.text.replace(/\r\n/g, '\n').replace(/\n$/, '') ||
          active.semantic !== this.withoutGeometry()
        )
          throw new RpcError(
            -32004,
            'Receive the current Egon source before starting live preview.',
          );
        const id = crypto.randomUUID();
        this.preview = {
          ...active,
          openRequest,
          desktop: false,
          id,
          version,
          snapshot: JSON.stringify(this.editor.snapshot()),
        };
        return {
          document: id,
          version,
          title: this.editor.title(),
          sentences: origin.sentences.length,
          lines: origin.sentences.map((s) => s.line),
        };
      }
      const refresh = active && params.document === active.id;
      if (refresh && version < active.version)
        throw new RpcError(-32004, 'Stale buffer version');
      const incremental =
        !!refresh &&
        params.incremental === true &&
        view === this.changes.origin?.view;
      const review = active?.review;
      const reviewed =
        incremental &&
        review?.refresh &&
        params.review === review.id &&
        text === review.text &&
        !this.changes.file() &&
        review.snapshot === JSON.stringify(this.editor.snapshot());
      if (active?.review?.claim && !reviewed)
        throw new RpcError(-32003, 'Review decision in progress.');
      if (params.review != null && !reviewed)
        throw new RpcError(
          -32005,
          'Diagram changed after review. Keep both versions and review again.',
        );
      if (!incremental && this.changes.layout.pins.size)
        throw new RpcError(
          -32005,
          'Save your layout and unpin the current nodes before replacing the diagram',
        );
      if (
        !reviewed &&
        this.editor.dirty() &&
        !(
          refresh &&
          (incremental
            ? active.semantic === this.withoutGeometry()
            : active.snapshot === JSON.stringify(this.editor.snapshot()))
        )
      )
        throw new RpcError(
          -32005,
          'Save the current diagram before replacing it',
        );
      const invalidated =
        refresh && !reviewed ? active.proposal?.id : undefined;
      await this.documents.openBuffer(
        text,
        view,
        incremental,
        reviewed ? review?.edit : undefined,
      );
      this.mark(active?.proposal?.id, reviewed ? 'accepted' : 'stale');
      const id = crypto.randomUUID();
      this.preview = {
        id,
        generation: this.changes.generation,
        openRequest,
        invalidated,
        reviewable: params.reviewable === true,
        semantic: this.withoutGeometry(),
        snapshot: JSON.stringify(this.editor.snapshot()),
        version,
      };
      return {
        document: id,
        version,
        title: this.editor.title(),
        invalidated,
        sentences: this.changes.origin?.sentences.length,
        lines: this.changes.origin?.sentences.map((s) => s.line),
      };
    }
    if (!active || params.document !== active.id)
      throw new RpcError(-32004, 'Open the current buffer first');
    if (method === 'story.propose') {
      const origin = this.changes.origin;
      const identity = this.changes.layout.identity;
      if (
        !origin ||
        !identity ||
        (!active.reviewable && params.dryRun !== true)
      )
        throw new RpcError(-32004, 'Open a standalone YAML preview in Neovim.');
      if (active.proposal)
        throw new RpcError(
          -32005,
          'An earlier proposal is awaiting :DstReview.',
        );
      if (active.semantic !== this.withoutGeometry())
        throw new RpcError(-32005, 'Review the manual diagram changes first.');
      const current = this.editor.snapshot();
      const snapshot = JSON.stringify(current);
      const pins = JSON.stringify([...this.changes.layout.pins]);
      const unchanged = () =>
        active === this.preview &&
        origin === this.changes.origin &&
        identity === this.changes.layout.identity &&
        pins === JSON.stringify([...this.changes.layout.pins]) &&
        snapshot === JSON.stringify(this.editor.snapshot()) &&
        !this.documents.isBusy &&
        !model.get('directEditing').isActive();
      const candidate = await proposeChanges(
        origin,
        identity,
        current.domainStory,
        this.changes.layout.pins,
        params.changes,
      );
      if (!unchanged() || active.proposal)
        throw new RpcError(-32005, 'Diagram changed during proposal.');
      if (params.dryRun === true)
        return {
          document: active.id,
          queued: false,
          text: candidate.text,
          sentences: candidate.sentences,
        };
      const id = crypto.randomUUID();
      if (active.desktop) {
        this.dismissDialog = reviewProposal(
          origin.source,
          candidate.source,
          candidate.text,
          {
            proposed: candidate.preview,
            current: { objects: current.domainStory.businessObjects, identity },
            moved: candidate.moved,
          },
          async (apply) => {
            if (active.proposal?.id !== id) return;
            active.proposal = undefined;
            this.dismissDialog = undefined;
            this.mark(id, apply ? 'applying' : 'rejected');
            if (!apply) return;
            try {
              if (!unchanged())
                throw Error('Diagram changed. Request a fresh proposal.');
              await this.documents.applyProposal(candidate.text, candidate);
              this.mark(id, 'accepted');
              this.messages.open(
                'Proposal applied. Export YAML to keep your changes.',
                'Dismiss',
                { duration: 5000 },
              );
            } catch (error) {
              this.mark(id, 'stale');
              this.messages.open(String(error), 'Dismiss');
            }
          },
        );
      }
      active.review = undefined;
      active.proposal = {
        id,
        snapshot,
        text: candidate.text,
        edit: { objects: candidate.objects, order: candidate.order },
      };
      return {
        document: active.id,
        withdrawalKey: this.issue(id, active.id),
        queued: true,
        reviewIn: active.desktop ? 'Egon' : 'Neovim',
        proposal: id,
        sentences: candidate.sentences,
      };
    }
    if (
      active.proposal &&
      this.receipts.get(active.proposal.id)?.outcome === 'applying' &&
      ['story.review', 'story.rejectReview'].includes(method)
    )
      throw new RpcError(-32003, 'Review decision in progress.');
    if (method === 'story.review') {
      if (active.desktop)
        throw new RpcError(-32004, 'Review this import in Egon.');
      const origin = this.changes.origin;
      if (!origin || params.text !== origin.text)
        throw new RpcError(-32004, 'YAML differs from the original preview.');
      const current = this.editor.snapshot();
      const snapshot = JSON.stringify(current);
      const proposal = active.proposal;
      if (proposal && proposal.snapshot !== snapshot) {
        this.mark(proposal.id, 'stale');
        active.proposal = undefined;
        active.review = undefined;
        throw new RpcError(
          -32005,
          'Diagram changed. Stale MCP proposal discarded.',
        );
      }
      const exported =
        proposal?.text ?? (await exportEsdm(origin, current.domainStory));
      if (
        origin !== this.changes.origin ||
        snapshot !== JSON.stringify(this.editor.snapshot()) ||
        this.documents.isBusy ||
        model.get('directEditing').isActive()
      )
        throw new RpcError(-32005, 'Diagram changed during review.');
      // Preserve the source buffer's final newline setting.
      const text = origin.text.endsWith('\n')
        ? exported
        : exported.replace(/\n$/, '');
      const id = crypto.randomUUID();
      // Reimport would discard custom visual changes or detach a saved EGN.
      // In those cases the client can apply the YAML and leave Egon alone.
      const original: typeof current = JSON.parse(active.snapshot);
      const old = new Map(
        original.domainStory.businessObjects.map((o) => [o.id, o]),
      );
      const refresh =
        !this.changes.file() &&
        JSON.stringify(original.iconSet) === JSON.stringify(current.iconSet) &&
        current.domainStory.businessObjects.every((o) => {
          const before = old.get(o.id);
          return (
            before &&
            before.type === o.type &&
            before.pickedColor === o.pickedColor &&
            before.width === o.width &&
            before.height === o.height
          );
        });
      active.review = {
        id,
        snapshot,
        text,
        refresh,
        edit: proposal?.edit,
      };
      return {
        document: active.id,
        review: id,
        text,
        refresh,
        proposal: proposal?.id,
      };
    }
    if (method === 'story.rejectReview') {
      if (
        active.desktop ||
        !active.review ||
        params.review !== active.review.id
      )
        throw new RpcError(-32004, 'Review is no longer current.');
      this.mark(active.proposal?.id, 'rejected');
      active.review = undefined;
      active.proposal = undefined;
      return { document: active.id, rejected: true };
    }
    if (method === 'story.checkReview') {
      const review = active.review;
      if (
        !review ||
        params.review !== review.id ||
        review.snapshot !== JSON.stringify(this.editor.snapshot())
      )
        throw new RpcError(-32005, 'Diagram changed. Run :DstReview again.');
      if (active.proposal) {
        if (
          typeof params.claim !== 'string' ||
          !params.claim ||
          (review.claim && params.claim !== review.claim)
        )
          throw new RpcError(
            -32003,
            'Review decision unavailable. Update Neovim or retry the current review.',
          );
        review.claim = params.claim;
        this.mark(active.proposal.id, 'applying');
      }
      return { document: active.id, review: review.id };
    }
    if (method === 'story.inspect') {
      const objects = this.editor.snapshot().domainStory.businessObjects;
      const origin = this.changes.origin;
      const identity = this.changes.layout.identity;
      const ids = new Map(identity?.elements.map((e) => [e.id, e.uuid]));
      return {
        ...status(),
        view: origin?.view,
        sentences: origin?.sentences.map((s, i) => ({
          ...s,
          uuid: identity?.sentences[i]?.uuid,
        })),
        pins: [...this.changes.layout.pins],
        elements: objects.map((object) => ({
          ...object,
          uuid: ids.get(object.id),
          references: origin?.trace.get(object.id) ?? [],
        })),
      };
    }
    if (method === 'story.layout') {
      await this.documents.run('arrange', async () => {
        throw Error('File access disabled');
      });
      return { document: active.id };
    }
    if (method === 'editor.fit') {
      model.get('canvas').zoom('fit-viewport');
      return { document: active.id };
    }
    const origin = this.changes.origin;
    if (!origin) throw new RpcError(-32004, 'Source no longer available');
    const { index } = params;
    const sentences = origin.sentences.map((s, i) => ({ ...s, index: i }));
    if (method === 'story.replay')
      sentences.sort((a, b) => a.number - b.number || a.index - b.index);
    if (
      typeof index !== 'number' ||
      !Number.isInteger(index) ||
      !sentences[index]
    )
      throw new RpcError(-32602, 'Invalid zero-based sentence index');
    const sentence = sentences[index];
    const prefix = '/sentences/' + sentence.index + '/';
    const registry = model.get('elementRegistry');
    const elements = [...origin.trace]
      .filter(([, refs]) => refs.some((r) => r.path.startsWith(prefix)))
      .map(([id]) => registry.get(id))
      .filter(Boolean);
    if (!elements.length)
      throw new RpcError(-32004, 'Sentence no longer visible');
    model.get('selection').select(elements);
    model
      .get('canvas')
      .scrollToElement(elements.find((e) => e.waypoints) || elements[0]);
    return { ...status(), ...sentence, ids: elements.map((e) => e.id) };
  }
}
