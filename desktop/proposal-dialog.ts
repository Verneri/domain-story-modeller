// Treat all model data as text. Only local controls can commit a proposal.
export function reviewProposal(
  before: unknown,
  after: unknown,
  yaml: string,
  decide: (apply: boolean) => Promise<void>,
  newStory?: { restoredTitle?: string },
) {
  const dialog = document.createElement('dialog');
  dialog.id = 'dsm-review';
  dialog.setAttribute('aria-labelledby', 'dsm-heading');
  dialog.innerHTML = `
    <style>
    #dsm-review {width:min(780px,90vw);max-height:85vh;border:0;border-radius:14px;padding:0;color:#16333a;background:white;box-shadow:0 16px 70px #001c2940;font:15px/1.5 system-ui}
    #dsm-review::backdrop {background:#0b283a66}
    #dsm-review header,#dsm-review footer {padding:18px 24px}
    #dsm-review h2 {margin:0 0 6px;font-size:21px}
    #dsm-review main {max-height:44vh;overflow:auto;padding:0 24px}
    #dsm-review article {border-top:1px solid #d5dfe2;padding:10px 0;overflow-wrap:anywhere}
    #dsm-review code {display:block;white-space:pre-wrap;padding:5px 8px;margin-top:3px}
    #dsm-review .old {background:#fff0ee;color:#892e24}
    #dsm-review .new {background:#e2f6ec;color:#115e47}
    #dsm-review footer {display:flex;gap:12px;justify-content:flex-end;border-top:1px solid #d5dfe2}
    #dsm-review button {cursor:pointer;border:1px solid #b1c6c7;border-radius:7px;background:white;padding:9px 18px;font:inherit;color:inherit}
    #dsm-review button[value=apply] {background:#006c64;color:white}
    #dsm-review summary {cursor:pointer;padding:12px 0}
    </style>
    <header><h2 id="dsm-heading">Review MCP proposal</h2>
    Applying replaces the diagram in memory and resets undo history. Export YAML separately to keep the changes.</header>
    <main><section></section><details><summary>Proposed ESDM YAML</summary><pre></pre></details></main>
    <footer><button autofocus value="reject">Reject</button><button value="apply">Apply changes</button></footer>`;
  if (newStory) {
    const header = dialog.querySelector('header')!;
    const switching = newStory.restoredTitle !== undefined;
    header.querySelector('h2')!.textContent = 'Review new MCP story';
    header.lastChild!.textContent = switching
      ? 'Creating this story will switch away from the restored draft “' +
        newStory.restoredTitle +
        '”. Reject to stay here. Autosaved drafts are kept according to your draft history settings.'
      : 'Create an unsaved diagram in Egon.';
    dialog.querySelector('button[value=apply]')!.textContent = switching
      ? 'Switch to new story'
      : 'Create story';
  }
  const list = dialog.querySelector('section')!;
  const record = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object';
  function compare(a: unknown, b: unknown, path: string) {
    if (a === b) return;
    if (record(a) && record(b) && Array.isArray(a) === Array.isArray(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const part = Array.isArray(a) ? String(Number(key) + 1) : key;
        compare(
          Object.hasOwn(a, key) ? a[key] : undefined,
          Object.hasOwn(b, key) ? b[key] : undefined,
          path ? path + ' › ' + part : part,
        );
      }
      return;
    }
    const row = document.createElement('article');
    row.textContent = path;
    for (const [kind, value] of [
      ['old', a],
      ['new', b],
    ] as const) {
      if (value === undefined) continue;
      const line = document.createElement('code');
      line.className = kind;
      line.textContent = (kind === 'old' ? '− ' : '+ ') + JSON.stringify(value);
      row.append(line);
    }
    list.append(row);
  }
  compare(before, after, '');
  dialog.querySelector('pre')!.textContent = yaml;
  function finish(apply: boolean) {
    dialog.close();
    dialog.remove();
    void decide(apply);
  }
  dialog.oncancel = (event) => {
    event.preventDefault();
    finish(false);
  };
  dialog.onkeydown = (event) => event.stopPropagation();
  for (const button of dialog.querySelectorAll('button'))
    button.onclick = () => finish(button.value === 'apply');
  document.body.append(dialog);
  dialog.showModal();
  return () => {
    dialog.close();
    dialog.remove();
  };
}
