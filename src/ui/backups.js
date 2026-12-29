import {STORAGE_LIMITS} from '../storage.js';
import {t} from '../i18n.js';
import {h,btn,openPanel} from './controls.js';

function fileDownload(doc,text,label) {
  if (!doc.body || !globalThis.URL?.createObjectURL || typeof Blob !== 'function') return false;
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
  try {
    const stamp=new Date().toISOString().slice(0,19).replaceAll(':','-');
    const a=h(doc,'a',{download:'Fencefall-'+label+'-'+stamp+'.json',href:url,hidden:true});
    doc.body.append(a);
    a.click();
    a.remove();
    return true;
  } catch {
    return false;
  } finally {
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
}

function copyButton(ctx,read,notify) {
  const b=btn(ctx,{testid:'btn-copy',label:t(ctx.lang,'copySave'),disabled:!read()});
  b.addEventListener('click',async()=>{
    try {
      await navigator.clipboard.writeText(read());
      notify('ok','copied');
    } catch {
      notify('warn','copyUnavailable');
    }
  });
  return b;
}

function emergency(ctx,source,trigger) {
  const {doc,lang,api}=ctx;
  const zh=lang==='zh';
  const result=source==='raw'?api.act('rescueSave'):api.act('exportSave',{profileOnly:source==='profile'});
  const title=source==='raw'?(zh?'保留原始数据':'Preserve original data')
    : source==='profile'?(zh?'仅备份养成':'Profile backup'):(zh?'备份当前进度':'Back up progress');
  const panel=openPanel(ctx,{id:'emergency-backup',trigger,title});
  if (result.ok) {
    const label=source==='raw'?(zh
      ?'保留浏览器内无法读取的原始记录，供修复时核对。此文件不能直接作为存档导入。'
      :'This keeps the unreadable data for repair. It cannot be imported directly.')
      : source==='profile'?(zh?'本文件不含当前战斗。':'This file excludes the current battle.')
      :(zh?'可在设置中导入这份备份。':'Import this backup in Settings.');
    panel.body.append(h(doc,'p',{text:label}),h(doc,'textarea',{
      readonly:true,rows:'4',value:result.text,'aria-label':title,'data-testid':'emergency-text',
    }));
    const download=btn(ctx,{label:zh?'下载文件':'Download',primary:true,testid:'btn-rescue-download'});
    download.addEventListener('click',()=>fileDownload(doc,result.text,source));
    panel.foot.append(download);
  } else {
    panel.body.append(h(doc,'p',{text:t(lang,result.reason||'invalidSave')}));
    if (source==='save') {
      const partial=btn(ctx,{label:zh?'仅导出养成':'Export profile only',testid:'btn-save-profile-only'});
      partial.addEventListener('click',()=>{panel.close();emergency(ctx,'profile',trigger);});
      panel.foot.append(partial);
    }
  }
  panel.show();
}

export function localWarning(ctx) {
  const {doc,lang,api}=ctx;
  const ui=api?.getUI?.();
  if (!ui?.saveIssue) return null;
  const zh=lang==='zh';
  const warning=h(doc,'section',{role:'alert',className:'ff-local-warning','data-testid':'storage-warning'},[
    h(doc,'strong',{text:zh?'当前进度尚未保存':'Progress has not been saved'}),
    h(doc,'p',{text:t(lang,ui.saveIssue)}),
  ]);
  const actions=h(doc,'div',{className:'m-row-2'});
  const backup=btn(ctx,{testid:'btn-save-current',label:zh?'备份当前进度':'Back up now'});
  backup.addEventListener('click',()=>emergency(ctx,'save',backup));
  const secondary=ui.canRescue
    ? btn(ctx,{testid:'btn-save-original',label:zh?'保留原始数据':'Original data'})
    : btn(ctx,{testid:'btn-retry-save',label:zh?'重试保存':'Retry save'});
  secondary.addEventListener('click',()=>{
    if (ui.canRescue) emergency(ctx,'raw',secondary);
    else { api.act('retrySave'); ctx.rerender(); }
  });
  actions.append(backup,secondary);
  warning.append(actions);
  return warning;
}

function review(ctx,raw,trigger,onImported,notify) {
  const {doc,profile,lang,api}=ctx;
  const zh=lang==='zh';
  const incoming=api.act('previewSave',{text:raw});
  if (!incoming.ok) { notify('warn',incoming.reason); return; }
  const title=zh?'确认恢复进度？':'Restore this backup?';
  const panel=openPanel(ctx,{id:'restore-preview',trigger,title});
  const current=profile.campaign.highestCleared;
  const summary=(n,lv)=>zh?'已过 '+n+' 关 · 指挥官 Lv.'+lv:'Cleared '+n+' · Commander Lv.'+lv;
  const sub=incoming.run
    ? (incoming.run.endless?'∞ ':'') + (zh
      ? '第 '+incoming.run.stage+' 关 · 第 '+incoming.run.wave+' 波'
      : 'Stage '+incoming.run.stage+' · Wave '+incoming.run.wave)
    : (zh?'无战局快照':'No saved battle');
  panel.body.append(
    h(doc,'p',{className:'ff-train-rule',text:zh?'当前浏览器':'This browser'}),
    h(doc,'strong',{text:summary(current,profile.commander.level)}),
    h(doc,'p',{className:'ff-train-rule',text:zh?'备份文件':'Backup'}),
    h(doc,'strong',{'data-testid':'incoming-progress',text:summary(incoming.stage,incoming.level)}),
    h(doc,'p',{text:sub}),
    h(doc,'p',{text:zh?'部件 '+incoming.gear+' · 宝石 '+incoming.gems+' · 试炼 '+incoming.trialCount
      :'Parts '+incoming.gear+' · Gems '+incoming.gems+' · Trials '+incoming.trialCount}),
    h(doc,'p',{className:'ff-wash-confirmation',text:incoming.notice?t(lang,incoming.notice):zh
      ?'确认后会替换本机当前的养成和战局。请先保留所需的备份。'
      :'Restoring replaces the current profile and battle on this device. Keep a backup if you need them.'}),
  );
  const save=btn(ctx,{label:zh?'先下载当前进度':'Download current save',className:'m-full-btn',testid:'btn-keep-backup'});
  const message=h(doc,'p',{role:'alert',className:'ff-plan-error'});
  save.addEventListener('click',()=>{
    const old=api.act('exportSave');
    if (!old.ok || !fileDownload(doc,old.text,'V14')) message.textContent=t(lang,old.reason||'copyUnavailable');
  });
  panel.body.append(save,message);
  const cancel=btn(ctx,{label:zh?'取消':'Cancel',testid:'btn-import-cancel'});
  const accept=btn(ctx,{label:zh?'确认恢复':'Restore',testid:'btn-import-confirm',className:'btn-danger'});
  cancel.addEventListener('click',panel.close);
  accept.addEventListener('click',()=>{
    if (accept.disabled) return;
    accept.disabled=true;
    const result=api.act('importSave',{text:raw});
    if (!result.ok) {
      message.textContent=t(lang,result.reason);
      accept.disabled=false;
      return;
    }
    panel.close();
    onImported(result);
  });
  panel.foot.append(cancel,accept);
  panel.show();
}

/** Keep exported and pasted text scoped to one local profile object. */
export function backupCard(ctx,cache,notify,onImported) {
  const {doc,lang,profile,api}=ctx;
  if (cache.backupOwner!==profile) {
    cache.backupOwner=profile;
    cache.exportText=cache.importText='';
  }
  const zh=lang==='zh';
  const save=h(doc,'section',{className:'m-card m-save','data-testid':'settings-save'},[
    h(doc,'h3',{text:t(lang,'saveData')}),
    h(doc,'p',{className:'muted',text:t(lang,'saveHelp')}),
  ]);
  const create=btn(ctx,{label:t(lang,'exportSave'),testid:'btn-export'});
  create.addEventListener('click',()=>{
    const out=api.act('exportSave');
    if (!out.ok) {notify('warn',out.reason);return;}
    cache.exportText=out.text;
    ctx.rerender();
    notify('ok','exportHint');
  });
  const copy=copyButton(ctx,()=>cache.exportText,notify);
  save.append(h(doc,'div',{className:'m-row-2'},[create,copy]));
  if (cache.exportText) save.append(h(doc,'textarea',{
    'data-testid':'export-text',readonly:true,rows:'3',value:cache.exportText,'aria-label':t(lang,'exportSave'),
  }));
  const download=btn(ctx,{label:zh?'下载存档':'Download save',testid:'btn-download-save'});
  download.addEventListener('click',()=>{
    const out=api.act('exportSave');
    if (out.ok && fileDownload(doc,out.text,'V14')) return;
    if (!out.ok) notify('warn',out.reason);
    else {cache.exportText=out.text;ctx.rerender();notify('warn','copyUnavailable');}
  });
  const upload=btn(ctx,{label:zh?'选择存档文件':'Open save file',testid:'btn-open-save'});
  const picker=h(doc,'input',{type:'file',accept:'.json,.txt,application/json,text/plain',
    hidden:true,'data-testid':'save-file','aria-label':zh?'选择存档文件':'Open save file'});
  upload.addEventListener('click',()=>picker.click());
  picker.addEventListener('change',async()=>{
    const file=picker.files?.[0];
    if (!file) return;
    picker.value='';
    if (file.size>STORAGE_LIMITS.MAX_IMPORT_CHARS*4) { notify('warn','too_large'); return; }
    try {
      const raw=await file.text();
      if (cache.backupOwner===profile && picker.isConnected) review(ctx,raw,upload,onImported,notify);
    } catch { notify('warn','invalid_json'); }
  });
  save.append(h(doc,'div',{className:'m-row-2'},[download,upload]),picker);
  const input=h(doc,'textarea',{'data-testid':'import-text',rows:'3',
    placeholder:t(lang,'pasteHere'),'aria-label':t(lang,'pasteHere'),value:cache.importText});
  input.addEventListener('input',()=>{cache.importText=input.value;});
  const restore=btn(ctx,{testid:'btn-import',label:t(lang,'importSave'),className:'m-full-btn'});
  restore.addEventListener('click',()=>{
    const raw=input.value.trim();
    if (!raw) {notify('warn','importEmpty');return;}
    review(ctx,raw,restore,onImported,notify);
  });
  save.append(input,restore);
  return save;
}
