import { inject, Injectable } from '@angular/core';
import { ModelerService } from 'src/app/tools/modeler/services/modeler.service';
import { EditorAdapter } from './editor';
import { DesktopChanges, Documents } from './documents';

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
  private readonly editor = inject(EditorAdapter);
  private readonly documents = inject(Documents);
  private readonly changes = inject(DesktopChanges);
  private readonly modeler = inject(ModelerService);
  private preview?: {
    id: string;
    generation: number;
    snapshot: string;
    version: number;
    semantic: string;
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
    const model = this.modeler.getModeler();
    const active =
      this.preview?.generation === this.changes.generation
        ? this.preview
        : undefined;
    const status = () => ({
      title: this.editor.title(),
      dirty: this.editor.dirty(),
      document: active?.id ?? null,
      version: active?.version ?? null,
    });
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
        'story.layout',
        'story.select',
        'story.replay',
        'editor.fit',
      ].includes(method)
    )
      throw new RpcError(-32601, 'Method not found');
    if (this.documents.isBusy || model.get('directEditing').isActive())
      throw new RpcError(-32003, 'Editor busy');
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
      if (params.document != null && params.document !== active?.id)
        throw new RpcError(-32004, 'Stale document');
      const refresh = active && params.document === active.id;
      if (refresh && version < active.version)
        throw new RpcError(-32004, 'Stale buffer version');
      const incremental =
        !!refresh &&
        params.incremental === true &&
        view === this.changes.origin?.view;
      if (!incremental && this.changes.layout.pins.size)
        throw new RpcError(
          -32005,
          'Save your layout and unpin the current nodes before replacing the diagram',
        );
      if (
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
      await this.documents.openBuffer(text, view, incremental);
      const id = crypto.randomUUID();
      this.preview = {
        id,
        generation: this.changes.generation,
        semantic: this.withoutGeometry(),
        snapshot: JSON.stringify(this.editor.snapshot()),
        version,
      };
      return {
        document: id,
        version,
        title: this.editor.title(),
        sentences: this.changes.origin?.sentences.length,
        lines: this.changes.origin?.sentences.map((s) => s.line),
      };
    }
    if (!active || params.document !== active.id)
      throw new RpcError(-32004, 'Open the current buffer first');
    if (method === 'story.inspect') {
      const objects = this.editor.snapshot().domainStory.businessObjects;
      const origin = this.changes.origin;
      return {
        ...status(),
        view: origin?.view,
        sentences: origin?.sentences,
        pins: [...this.changes.layout.pins],
        elements: objects.map((object) => ({
          ...object,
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
    return { ...sentence, ids: elements.map((e) => e.id), document: active.id };
  }
}
