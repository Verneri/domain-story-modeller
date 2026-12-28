import { wardleyWorkspace } from './wardley';
import { AutosaveService } from 'src/app/tools/autosave/services/autosave.service';
import { EditorRpc, type RpcRequest } from './rpc';
import { APP_BOOTSTRAP_LISTENER, effect, inject, NgZone } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { appConfig } from 'src/app/app.config';
import { INITIAL_TITLE } from 'src/app/domain/entities/constants';
import { DirtyFlagService } from 'src/app/tools/modeler/services/dirty-flag.service';
import { ModelerService } from 'src/app/tools/modeler/services/modeler.service';
import { EditorAdapter } from './editor';
import {
  Action,
  DesktopChanges,
  DesktopAutosave,
  DesktopModeler,
  Documents,
  Invoke,
} from './documents';

interface Host extends Window {
  runEditorSmokeTest?: (
    editor: EditorAdapter,
    documents: Documents,
    rpc: EditorRpc,
    workspace: ReturnType<typeof wardleyWorkspace>,
  ) => void;
  __TAURI__?: {
    core: { invoke: Invoke };
    event: {
      listen<T = Action>(
        name: string,
        callback: (event: { payload: T }) => void,
      ): Promise<unknown>;
    };
  };
}

appConfig.providers.push(
  { provide: AutosaveService, useClass: DesktopAutosave },
  { provide: DirtyFlagService, useExisting: DesktopChanges },
  { provide: ModelerService, useClass: DesktopModeler },
  {
    provide: APP_BOOTSTRAP_LISTENER,
    multi: true,
    useFactory: () => {
      const rpc = inject(EditorRpc);
      const editor = inject(EditorAdapter);
      const documents = inject(Documents);
      const zone = inject(NgZone);
      const messages = inject(MatSnackBar);
      effect(() => {
        const title =
          editor.title() === INITIAL_TITLE ? 'Untitled' : editor.title();
        const name = documents.file()?.name;
        document.title =
          (editor.dirty() ? '• ' : '') +
          title +
          (name ? ' — ' + name : '') +
          ' — Domain Story Modeller';
      });
      return async () => {
        const host = window as Host;
        const tauri = host.__TAURI__;
        if (!tauri) return;
        const style = document.createElement('style');
        style.textContent =
          '#canvas .desktop-pin .djs-visual { outline: 3px dashed #00867e; outline-offset: 5px; }';
        document.head.append(style);
        const workspace = wardleyWorkspace(tauri.core.invoke);
        rpc.wardley = workspace;
        const run = (action: Action | 'wardley') =>
          workspace.route(action) ||
          action === 'wardley' ||
          zone.run(() =>
            documents
              .run(action, tauri.core.invoke)
              .then((message) => {
                if (message)
                  messages.open(message, 'Dismiss', { duration: 4000 });
              })
              .catch((error) => messages.open(String(error), 'Dismiss')),
          );
        // The native menu owns Cmd/Ctrl+S. Don't also start a browser download.
        document.addEventListener(
          'keydown',
          (event) => {
            if (
              (event.metaKey || event.ctrlKey) &&
              !event.altKey &&
              event.key.toLowerCase() === 's'
            ) {
              event.preventDefault();
              event.stopImmediatePropagation();
              void run(event.shiftKey ? 'saveAs' : 'save');
            }
          },
          true,
        );
        await tauri.event.listen<Action | 'wardley'>(
          'document-action',
          ({ payload }) => void run(payload),
        );
        await tauri.event.listen<RpcRequest>('editor-rpc', ({ payload }) => {
          void zone.run(async () => {
            const reply = await rpc.reply(payload);
            await tauri.core.invoke('rpc_reply', {
              ticket: payload.ticket,
              reply,
            });
          });
        });
        await tauri.core.invoke('documents_ready');
        host.runEditorSmokeTest?.(editor, documents, rpc, workspace);
      };
    },
  },
);
