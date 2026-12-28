import {
  EditorLayout,
  type ReviewedEdit,
  importEsdm,
  exportEsdm,
  type ImportedStory,
} from './layout/editor-layout.js';
import { inject, Injectable, signal } from '@angular/core';
import { AutosaveService } from 'src/app/tools/autosave/services/autosave.service';
import type { Draft } from 'src/app/tools/autosave/domain/draft';
import { INITIAL_TITLE } from 'src/app/domain/entities/constants';
import { DirtyFlagService } from 'src/app/tools/modeler/services/dirty-flag.service';
import { ModelerService } from 'src/app/tools/modeler/services/modeler.service';
import { sanitizeForDesktop } from 'src/app/utils/sanitizer';
import { EditorAdapter } from './editor';

interface Handle {
  id: number;
  name: string;
}

type LayoutAction = 'pin' | 'unpin' | 'arrange' | 'loadLayout' | 'saveLayout';
export type Action =
  | 'shared'
  | 'occurrences'
  | 'source'
  | 'exportEsdm'
  | LayoutAction
  | 'open'
  | 'save'
  | 'saveAs'
  | 'close';
export type Invoke = <T>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;

@Injectable({ providedIn: 'root' })
export class DesktopChanges extends DirtyFlagService {
  readonly file = signal<Handle | null>(null);
  generation = 0;
  restoredDraftAvailable?: () => boolean;
  origin?: ImportedStory;
  layout = new EditorLayout();

  // Upstream download links call makeClean even if the user cancels the download.
  override makeClean(): void {}

  saved(file: Handle | null) {
    this.file.set(file);
    super.makeClean();
  }

  replaced() {
    this.generation++;
    this.restoredDraftAvailable = undefined;
    this.origin = undefined;
    this.layout = new EditorLayout();
    this.saved(null);
  }
}

// Only startup recovery is eligible for a new-story switch. A manual import
// or reset clears the marker even if the resulting diagram looks identical.
@Injectable()
export class DesktopAutosave extends AutosaveService {
  private readonly changes = inject(DesktopChanges);
  private recovering = false;

  override loadLatestDraft() {
    this.recovering = true;
    try {
      super.loadLatestDraft();
    } finally {
      this.recovering = false;
    }
  }

  override loadDraft(draft: Draft, fitToScreen = false) {
    const saved = this.recovering ? JSON.stringify(draft) : undefined;
    super.loadDraft(draft, fitToScreen);
    if (saved) {
      this.changes.restoredDraftAvailable = () =>
        this.getDrafts().some((item) => JSON.stringify(item) === saved);
    }
  }
}

@Injectable()
export class DesktopModeler extends ModelerService {
  private readonly changes = inject(DesktopChanges);

  override postInit() {
    super.postInit();
    this.getModeler().on(
      'commandStack.changed',
      ({ trigger }: { trigger?: string }) => {
        if (trigger && trigger !== 'clear') this.changes.makeDirty();
      },
    );
  }

  override reset() {
    super.reset();
    this.changes.replaced();
  }

  override importStory(...args: Parameters<ModelerService['importStory']>) {
    super.importStory(...args);
    this.changes.replaced();
  }
}

@Injectable({ providedIn: 'root' })
export class Documents {
  private readonly editor = inject(EditorAdapter);
  private readonly changes = inject(DesktopChanges);
  readonly file = this.changes.file.asReadonly();
  private busy = false;
  onDesktopImport?: () => void;

  async startStory(text: string) {
    if (this.busy) throw Error('Editor unavailable');
    this.busy = true;
    try {
      await this.importText(
        'story.esdm.yaml',
        text,
        'occurrences',
        this.serialize(),
        this.changes.generation,
      );
      this.onDesktopImport?.();
    } finally {
      this.busy = false;
    }
  }

  async applyProposal(text: string, edit: ReviewedEdit) {
    const origin = this.changes.origin;
    if (!origin || this.busy) throw Error('Editor unavailable');
    this.busy = true;
    try {
      await this.importText(
        origin.filename,
        text,
        origin.view,
        this.serialize(),
        this.changes.generation,
        true,
        edit,
      );
      this.onDesktopImport?.();
    } finally {
      this.busy = false;
    }
  }
  private readonly modeler = inject(ModelerService);

  async run(action: Action, invoke: Invoke): Promise<string | void> {
    if (this.busy) return;
    this.busy = true;
    try {
      this.editor.finishEditing();
      if (action === 'save' || action === 'saveAs') {
        await this.save(invoke, action === 'saveAs');
        return;
      }

      if (action === 'exportEsdm') {
        const origin = this.changes.origin;
        if (!origin) return 'Import an ESDM story before exporting YAML.';
        const contents = await exportEsdm(
          origin,
          this.editor.snapshot().domainStory,
        );
        if (this.changes.origin !== origin) return;
        const saved = await invoke<boolean>('export_esdm', {
          name: origin.filename.replace(/\.esdm\.yaml$/, '-edited.esdm.yaml'),
          contents,
        });
        if (saved)
          return 'ESDM copy exported. Save the diagram and layout separately.';
        return;
      }

      if (action === 'source') {
        const origin = this.changes.origin;
        if (!origin) return 'Import an ESDM story first.';
        const selection = this.modeler.getModeler().get('selection').get();
        if (selection.length !== 1) return 'Select one node or arrow.';
        const refs = origin.trace.get(selection[0].id);
        if (!refs) return 'No original source for this element.';
        await invoke('show_source', {
          message:
            origin.filename +
            '\n' +
            refs.map((r) => 'Line ' + r.line + '  ' + r.path).join('\n'),
        });
        return;
      }

      if (
        action !== 'open' &&
        action !== 'close' &&
        action !== 'shared' &&
        action !== 'occurrences'
      ) {
        const before = this.serialize();
        const layout = this.changes.layout;
        const name =
          this.file()?.name.replace(/\.egn$/i, '') ??
          sanitizeForDesktop(this.editor.title());
        return await layout.run(
          action,
          this.modeler.getModeler(),
          JSON.parse(before).domainStory.businessObjects,
          invoke,
          (name || 'Story') + '.layout.json',
          () => this.changes.layout === layout && this.serialize() === before,
        );
      }

      if (this.editor.dirty()) {
        const before = this.serialize();
        const choice = await invoke<string>('confirm_changes');
        if (before !== this.serialize()) return;
        if (choice === 'save') {
          if (!(await this.save(invoke, false))) return;
        } else if (choice !== 'discard') return;
      }

      if (action === 'shared' || action === 'occurrences') {
        const before = this.serialize();
        const generation = this.changes.generation;
        const result = await invoke<[string, string] | null>('open_esdm');
        if (!result) return;
        await this.importText(result[0], result[1], action, before, generation);
        this.onDesktopImport?.();
        const filename = result[0];
        return (
          'Imported ' +
          filename +
          '. Save creates an EGN copy. Groups and annotations stay in YAML.'
        );
      }
      if (action === 'close') {
        await invoke('finish_close');
      } else if (action === 'open') {
        const before = this.serialize();
        const result = await invoke<[Handle, string] | null>('open_document', {
          previous: this.file()?.id ?? null,
        });
        if (!result || before !== this.serialize()) return;
        const [file, text] = result;
        this.editor.openEgn(text, file.name, true);
        this.changes.saved(file);
      }
    } finally {
      this.busy = false;
    }
  }

  get isBusy() {
    return this.busy;
  }

  async openBuffer(
    text: string,
    view: 'occurrences' | 'shared',
    incremental = false,
    edit?: ReviewedEdit,
  ) {
    if (this.busy) throw Error('Editor busy');
    this.busy = true;
    try {
      await this.importText(
        'buffer.esdm.yaml',
        text,
        view,
        this.serialize(),
        this.changes.generation,
        incremental,
        edit,
      );
    } finally {
      this.busy = false;
    }
  }

  private async importText(
    filename: string,
    text: string,
    action: 'occurrences' | 'shared',
    before: string,
    generation: number,
    incremental = false,
    edit?: ReviewedEdit,
  ) {
    const previous =
      incremental && this.changes.origin
        ? {
            identity: this.changes.layout.identity,
            source: this.changes.origin.source,
            order: edit?.order,
            objects:
              edit?.objects ?? JSON.parse(before).domainStory.businessObjects,
            pins: this.changes.layout.pins,
          }
        : undefined;
    const { contents, trace, sentences, source, pins, identity } =
      await importEsdm(text, action, previous);
    if (
      generation !== this.changes.generation ||
      before !== this.serialize() ||
      this.modeler.getModeler().get('directEditing').isActive()
    )
      throw Error('Story changed during import. Try again.');
    this.editor.openEgn(
      contents,
      filename.replace(/\.esdm\.yaml$/, '.egn'),
      true,
    );
    this.changes.layout.identity = identity;
    this.changes.layout.mark(this.modeler.getModeler(), pins);
    this.changes.origin = {
      source,
      filename,
      trace,
      sentences,
      text,
      view: action,
      baseline: this.editor.snapshot().domainStory,
    };
    this.changes.makeDirty();
  }

  private serialize() {
    return JSON.stringify(this.editor.snapshot(), null, 2);
  }

  private async save(invoke: Invoke, as: boolean) {
    const generation = this.changes.generation;
    const contents = this.serialize();
    const title = this.editor.title();
    const base =
      title === INITIAL_TITLE ? 'Untitled' : sanitizeForDesktop(title);
    const file = await invoke<Handle | null>('save_document', {
      id: as ? null : (this.file()?.id ?? null),
      name: this.file()?.name ?? (base || 'Untitled') + '.egn',
      contents,
    });
    if (!file || this.changes.generation !== generation) return false;
    if (this.serialize() !== contents) {
      this.changes.file.set(file);
      this.changes.makeDirty();
      return false;
    }
    this.changes.saved(file);
    return true;
  }
}
