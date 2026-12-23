import { inject, Injectable } from '@angular/core';
import { environment } from 'src/environments/environment';
import { ExportService } from 'src/app/tools/export/services/export.service';
import { ImportDomainStoryService } from 'src/app/tools/import/services/import-domain-story.service';
import { DirtyFlagService } from 'src/app/tools/modeler/services/dirty-flag.service';
import { ModelerService } from 'src/app/tools/modeler/services/modeler.service';
import { PropertiesService } from 'src/app/tools/properties/services/properties.service';
import type { ConfigAndDST } from 'src/app/tools/export/domain/export/configAndDst';
import type CommandStack from 'diagram-js/lib/command/CommandStack';

@Injectable({ providedIn: 'root' })
export class EditorAdapter {
  private readonly modeler = inject(ModelerService);
  private readonly properties = inject(PropertiesService);
  private readonly exports = inject(ExportService);
  private readonly imports = inject(ImportDomainStoryService);
  private readonly changes = inject(DirtyFlagService);

  readonly title = this.properties.title;
  readonly dirty = this.changes.dirty;

  // Return the same serializable data as an .egn download, detached from live objects.
  snapshot(): ConfigAndDST {
    const businessObjects = this.modeler
      .getStory()
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id));
    const document = this.exports.createConfigAndDST({
      businessObjects,
      title: this.title(),
      description: this.properties.description(),
      scope: this.properties.scope(),
      version: environment.version,
    });
    return JSON.parse(JSON.stringify(document));
  }

  finishEditing(): void {
    const editing = this.modeler.getModeler().get('directEditing');
    if (editing.isActive()) editing.complete();
  }

  openEgn(text: string, filename: string, discardConfirmed = false): void {
    if (this.dirty() && !discardConfirmed) throw new Error('Unsaved changes');
    const data = JSON.parse(text);
    if (
      !Array.isArray(data?.domainStory?.businessObjects) ||
      typeof data.domainStory.version !== 'string'
    ) {
      throw new Error('Expected an EGN document');
    }
    this.imports.processDomainStoryImport(text, filename, false, true, false);
  }

  rename(title: string): void {
    if (!title.trim()) throw new Error('A title is required');
    if (title === this.title()) return;
    this.properties.updateTitleAndDescriptionAndScope(
      title,
      this.properties.description(),
      this.properties.scope(),
      true,
    );
    this.changes.makeDirty();
  }

  // Opening a story recreates the modeler and its command stack.
  private get stack(): CommandStack {
    return this.modeler.getModeler().get('commandStack');
  }

  undo(): void {
    if (this.stack.canUndo()) this.stack.undo();
  }

  redo(): void {
    if (this.stack.canRedo()) this.stack.redo();
  }

  fit(): void {
    this.modeler.fitStoryToScreen();
  }
}
