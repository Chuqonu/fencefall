export function h(doc, tag, attrs = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'className' || k === 'class') node.className = v;
    else if (k === 'text') node.textContent = String(v);
    else if (k === 'value') node.value = String(v);
    else if (k === 'disabled' && v === true) node.disabled = true;
    else if (k === 'selected' && v === true) node.selected = true;
    else node.setAttribute(k, String(v));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.append(typeof child === 'string' || typeof child === 'number' ? doc.createTextNode(String(child)) : child);
  }
  return node;
}

export function btn(ctx, opts, children = []) {
  const {label, primary, disabled, pressed, active, className, testid, action, ...rest} = opts;
  const cls = ['btn', primary ? 'btn-primary' : '', active ? 'is-active' : '', className || ''].filter(Boolean).join(' ');
  const node = h(ctx.doc, 'button', {
    type: 'button',
    className: cls,
    disabled: Boolean(disabled),
    'data-testid': testid,
    'data-action': action,
    'aria-pressed': pressed != null ? (pressed ? 'true' : 'false') : undefined,
    ...rest,
  }, children);
  if (label != null && children.length === 0) node.textContent = String(label);
  return node;
}

/** The panel goes in the top layer, separate from the scene transition. */
export function openPanel(ctx, {id, title, subtitle = '', trigger}) {
  const {doc, lang} = ctx;
  const dialog = h(doc, 'dialog', {
    className: 'ff-dialog', 'data-testid': id, 'aria-label': title, lang,
  });
  const x = btn(ctx, {label: '×', testid: id + '-close', className: 'ff-close',
    'aria-label': lang === 'zh' ? '关闭' : 'Close'});
  const body = h(doc, 'div', {className: 'ff-dialog-scroll'});
  const foot = h(doc, 'footer', {className: 'ff-dialog-foot'});
  const header = h(doc, 'header', {className: 'ff-dialog-head'}, [
    h(doc, 'div', {}, [
      subtitle ? h(doc, 'small', {text: subtitle}) : null,
      h(doc, 'h2', {text: title}),
    ]), x,
  ]);
  dialog.append(header, body, foot);
  const close = () => {
    if (dialog.open && dialog.close) dialog.close();
    dialog.remove();
    const key = trigger?.getAttribute?.('data-testid');
    if (key) doc.querySelector?.(`[data-testid="${key}"]`)?.focus?.({preventScroll: true});
  };
  x.addEventListener('click', close);
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dialog.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  const show = () => {
    doc.body.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    x.focus?.({preventScroll: true});
  };
  return {dialog, body, foot, header, show, close};
}
