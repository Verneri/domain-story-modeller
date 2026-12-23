import { APP_BOOTSTRAP_LISTENER, effect, inject } from '@angular/core';
import { appConfig } from 'src/app/app.config';
import { INITIAL_TITLE } from 'src/app/domain/entities/constants';
import { EditorAdapter } from './editor';

appConfig.providers.push({
  provide: APP_BOOTSTRAP_LISTENER,
  multi: true,
  useFactory: () => {
    const editor = inject(EditorAdapter);
    effect(() => {
      const title =
        editor.title() === INITIAL_TITLE ? 'Untitled' : editor.title();
      document.title =
        (editor.dirty() ? '• ' : '') + title + ' — Domain Story Modeller';
    });
    return () => {
      // Only the isolated native smoke runner installs this callback.
      const host = window as Window & {
        runEditorSmokeTest?: (editor: EditorAdapter) => void;
      };
      host.runEditorSmokeTest?.(editor);
    };
  },
});
