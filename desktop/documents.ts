import { inject, Injectable, signal } from '@angular/core';
import { INITIAL_TITLE } from 'src/app/domain/entities/constants';
import { DirtyFlagService } from 'src/app/tools/modeler/services/dirty-flag.service';
import { ModelerService } from 'src/app/tools/modeler/services/modeler.service';
import { sanitizeForDesktop } from 'src/app/utils/sanitizer';
import { EditorAdapter } from './editor';

interface Handle {
  id: number;
  name: string;
}

export type Action = 'open' | 'save' | 'saveAs' | 'close';
export type Invoke = <T>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;

@Injectable({ providedIn: 'root' })
export class DesktopChanges extends DirtyFlagService {
  readonly file = signal<Handle | null>(null);
  generation = 0;

  // Upstream download links call makeClean even if the user cancels the download.
  override makeClean(): void {}

  saved(file: Handle | null) {
    this.file.set(file);
    super.makeClean();
  }

  replaced() {
    this.generation++;
    this.saved(null);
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

  async run(action: Action, invoke: Invoke): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      this.editor.finishEditing();
      if (action === 'save' || action === 'saveAs') {
        await this.save(invoke, action === 'saveAs');
        return;
      }

      if (this.editor.dirty()) {
        const before = this.serialize();
        const choice = await invoke<string>('confirm_changes');
        if (before !== this.serialize()) return;
        if (choice === 'save') {
          if (!(await this.save(invoke, false))) return;
        } else if (choice !== 'discard') return;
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
