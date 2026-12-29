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


/** A fresh deployment can replace a live save, even from the pause screen. */
export function confirmRunReplacement(ctx, current, trigger, restart, onReplace) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const panel=openPanel(ctx,{
    id:'replace-run', trigger,
    title:restart ? (zh?'从头挑战本关？':'Restart this stage?')
      : (zh?'替换暂停的战斗？':'Replace paused battle?'),
    subtitle:zh?'第 '+current.stageNumber+' 关 · 第 '+current.wave.current+' 波'
      :'Stage '+current.stageNumber+' · Wave '+current.wave.current,
  });
  const message=current.endless
    ? (zh?'本次无尽挑战会结束。已结算的战役奖励会保留。'
         :'This ends your endless run. You keep the campaign rewards you already earned.')
    : (zh?'本局构筑和未结算奖励会丢失。取消可保留当前战斗。'
         :'This discards your current build and unclaimed rewards. Cancel to keep this battle.');
  panel.body.append(h(doc,'p',{text:message}));
  const cancel=btn(ctx,{testid:'btn-keep-run',label:zh?'取消':'Cancel'});
  const replace=btn(ctx,{testid:'btn-replace-run',className:'btn-danger',
    label:restart?(zh?'确认重开':'Restart'):(zh?'确认替换':'Replace run')});
  cancel.addEventListener('click',panel.close);
  replace.addEventListener('click',()=>{
    if (replace.disabled) return;
    replace.disabled=true;
    panel.close();
    onReplace();
  });
  panel.foot.append(cancel,replace);
  panel.show();
  cancel.focus?.({preventScroll:true});
}
