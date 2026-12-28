import type { Action, Invoke } from './documents';

export function wardleyWorkspace(invoke: Invoke) {
  let dialog: HTMLDialogElement | undefined;
  let frame: HTMLIFrameElement | undefined;
  let pending = false;
  function close() {
    window.removeEventListener('message', receive);
    dialog?.remove();
    dialog = undefined;
    frame = undefined;
  }
  async function receive(event: MessageEvent) {
    if (!frame || event.source !== frame.contentWindow || !dialog) return;
    const { action, contents } = event.data ?? {};
    if (action === 'ready') {
      dialog.dataset.ready = 'true';
      return;
    }
    if (action === 'exit' && !pending) {
      close();
      return;
    }
    const port = event.ports[0];
    if (!port) return;
    if (pending) {
      port.postMessage({ error: 'Finish the current file operation.' });
      return;
    }
    pending = true;
    try {
      if (action === 'comparisonSource' && !dialog.dataset.ready)
        port.postMessage({ result: await invoke('wardley_source') });
      else if (action === 'open' || action === 'openRatings')
        port.postMessage({
          result: await invoke('open_wardley', {
            assessment: action === 'openRatings',
          }),
        });
      else if (
        (action === 'save' || action === 'saveRatings') &&
        typeof contents === 'string'
      )
        port.postMessage({
          result: await invoke('save_wardley', {
            contents,
            assessment: action === 'saveRatings',
          }),
        });
      else throw Error('Unsupported map operation');
    } catch (error) {
      port.postMessage({ error: String(error) });
    } finally {
      pending = false;
      port.close();
    }
  }
  function send(action: string) {
    frame?.contentWindow?.postMessage({ action }, '*');
  }
  async function show() {
    if (dialog || document.querySelector('#dsm-review')) return;
    const view = document.createElement('dialog');
    dialog = view;
    view.id = 'dsm-wardley';
    view.setAttribute('aria-label', 'Wardley Map');
    view.style.cssText =
      'width:100vw;height:100vh;max-width:none;max-height:none;padding:0;border:0;margin:0';
    view.oncancel = (e) => {
      e.preventDefault();
      send('exit');
    };
    view.onkeydown = (e) => e.stopPropagation();
    const status = document.createElement('p');
    status.textContent = 'Opening Wardley Map…';
    const cancel = document.createElement('button');
    cancel.textContent = 'Back to Egon';
    cancel.onclick = close;
    view.append(status, cancel);
    document.body.append(view);
    view.showModal();
    try {
      const { default: html } = await import('./wardley/frame.generated.js');
      if (dialog !== view) return;
      frame = document.createElement('iframe');
      frame.title = 'Wardley Map editor';
      frame.setAttribute('sandbox', 'allow-scripts allow-forms');
      frame.style.cssText = 'width:100%;height:100%;border:0;display:block';
      frame.srcdoc = html;
      window.addEventListener('message', receive);
      view.replaceChildren(frame);
      const target = frame;
      setTimeout(() => {
        if (frame === target && !view.dataset.ready) {
          target.remove();
          view.append(status, cancel);
          status.textContent = 'Wardley Map failed to start.';
        }
      }, 15000);
    } catch (error) {
      status.textContent = String(error);
    }
  }
  function route(action: Action | 'wardley') {
    if (action === 'wardley') {
      void show();
      return true;
    }
    if (!dialog) return false;
    if (action === 'open') send('open');
    if (action === 'save' || action === 'saveAs') send('save');
    if (action === 'close') send('exit');
    return true;
  }
  async function request(method: string, params: Record<string, unknown>) {
    if (
      ![
        'wardley.start',
        'wardley.inspect',
        'wardley.compare',
        'wardley.assess',
        'wardley.propose',
        'wardley.withdraw',
      ].includes(method)
    )
      throw Error('Unsupported Wardley operation.');
    if (method === 'wardley.start') await show();
    const view = dialog;
    if (!view)
      throw Error('Open the Wardley workspace with dsm_wardley_start.');
    const deadline = Date.now() + 15000;
    while (view === dialog && !view.dataset.ready && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 80));
    const target = frame?.contentWindow;
    if (view !== dialog || !view.dataset.ready || !target || pending)
      throw Error('Wardley workspace unavailable.');
    return new Promise<unknown>((resolve, reject) => {
      const { port1, port2 } = new MessageChannel();
      const timer = setTimeout(() => {
        port1.close();
        reject(Error('Wardley response timed out. Inspect again.'));
      }, 10000);
      port1.onmessage = ({ data }) => {
        clearTimeout(timer);
        port1.close();
        if (dialog !== view) reject(Error('Wardley workspace closed.'));
        else if (data.error) reject(Error(data.error));
        else resolve(data.result);
      };
      target.postMessage({ method, params }, '*', [port2]);
    });
  }
  return {
    route,
    request,
    get visible() {
      return !!dialog;
    },
  };
}
