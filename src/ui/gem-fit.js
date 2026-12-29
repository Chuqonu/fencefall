/** One-click filling of empty slots. Swaps always get an exact preview.
 * Undo stays local to the current game session and is never exported. */
import {GEM_BUCKET_INFO,getGemBucketForAffix} from '../data/meta-catalog.js';
import {DOCTRINES} from '../systems/doctrines.js';
import {previewGemFit,computeMetaStats} from '../systems/progression.js';
import {singleSocketQuote} from '../systems/doctrines-gems.js';
import {sameQuote} from '../systems/doctrines-loadouts.js';
import {getCard} from '../data/skills.js';
import {t,formatGemEffect} from '../i18n.js';
import {gemShapeIcon,navIcon} from './icons.js';
import {h,btn,openPanel} from './controls.js';
import {comparison} from './loadouts.js';

const undoByProfile=new WeakMap();
export const pageName=(lang,index)=>index<3?t(lang,'gemPageName'+index)
  :lang==='zh'?'第 '+(index+1)+' 页':'Page '+(index+1);
export const socketName=(lang,bucket,index)=>GEM_BUCKET_INFO[bucket].shortName[lang]+' '+(index+1);

function last(profile) {
  const entry=undoByProfile.get(profile);
  if (!entry) return null;
  const sockets=profile.gems.pages[entry.pageIndex]?.sockets;
  const present=new Set(profile.gems.bag.map(g=>g.id));
  if (!entry.changes.every(c=>sockets?.[c.bucket]?.[c.index]===c.to && (!c.from || present.has(c.from)))) {
    undoByProfile.delete(profile);
    return null;
  }
  return entry;
}

export function gemKeepIds(profile) {
  return last(profile)?.changes.map(c=>c.from).filter(Boolean)||[];
}

function gemLabel(ctx,gem) {
  const {doc,lang}=ctx;
  if (!gem) return h(doc,'span',{className:'ff-gem-label is-empty',text:lang==='zh'?'空位':'Empty'});
  return h(doc,'span',{className:'ff-gem-label is-r-'+gem.rarity},[
    gemShapeIcon(doc,getGemBucketForAffix(gem.affixId),gem.rarity,24),
    h(doc,'span',{},[h(doc,'small',{text:t(lang,'rarity.'+gem.rarity+'.name')}),
      h(doc,'b',{text:formatGemEffect(gem.affixId,gem.value,lang)})]),
  ]);
}

// The player can equip into open sockets immediately. Replacing a stone
// or taking a gun penalty always shows the exact trade and old socket.
export function socketWithReview(ctx,trigger,item,target,apply) {
  const {doc,lang,profile,api}=ctx;
  const zh=lang==='zh';
  const {socketIdx,bucket}=target;
  const read=()=>singleSocketQuote(profile,item.id,socketIdx,computeMetaStats);
  const quote=read();
  const proceed=()=>apply(quote.ok?()=> {
    if(quote.canUndo)undoByProfile.set(profile,quote);
    else undoByProfile.delete(profile);
  }:null);
  if(api.getProfile()!==profile||!quote.ok||quote.changes[0].bucket!==bucket)return apply(null);
  const old=profile.gems.bag.find(g=>g.id===quote.changes[0].from);
  if(!old&&item.value>=0)return proceed();
  const panel=openPanel(ctx,{
    id:'socket-review',trigger,title:old?(zh?'核对宝石替换':'Review gem swap'):(zh?'核对枪伤变化':'Check gun damage'),
    subtitle:pageName(lang,quote.pageIndex)+' · '+socketName(lang,bucket,socketIdx),
  });
  const group=h(doc,'section',{className:'ff-single-socket'},[
    h(doc,'span',{text:zh?'当前':'Now'}),gemLabel(ctx,old),
    h(doc,'span',{text:zh?'换成':'After'}),gemLabel(ctx,item),
  ]);
  panel.body.append(group,comparison(ctx,quote));
  if(old)panel.body.append(h(doc,'p',{className:'ff-fit-hint',text:zh?'原宝石保留在背包，其他宝石页不变。'
    :'The original stays in your bag. Other gem pages stay as they are.'}));
  if(quote.canUndo)panel.body.append(h(doc,'p',{className:'ff-fit-hint',text:zh?'可在宝石页撤销本次镶嵌。'
    :'Undo this fit on the Gems page.'}));
  const error=h(doc,'p',{role:'alert',className:'ff-plan-error'});
  const cancel=btn(ctx,{testid:'socket-keep',label:zh?'保留现状':'Keep current'});
  cancel.addEventListener('click',panel.close);
  const swap=btn(ctx,{testid:'socket-approve',primary:true,label:old?(zh?'替换宝石':'Swap gem'):(zh?'镶嵌':'Socket')});
  swap.addEventListener('click',()=>{
    if(swap.disabled)return;
    swap.disabled=true;
    if(api.getProfile()!==profile||!sameQuote(quote,read())) {
      error.textContent=t(lang,'staleGems');return;
    }
    panel.close();
    proceed();
  });
  panel.foot.append(error,cancel,swap);
  panel.show();
  cancel.focus?.({preventScroll:true});
}

function capNote(ctx,quote) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const before=quote.capped?.length||0;
  const after=quote.remaining?.length||0;
  if (!before && !after) return null;
  const where=quote.remaining.map(c=>socketName(lang,c.bucket,c.index)).join(' · ');
  return h(doc,'p',{className:'ff-gem-cap','data-testid':'gem-unused'},[
    h(doc,'strong',{text:(zh?'已达上限的多余孔位 ':'Redundant sockets ')+before+' → '+after}),
    where?h(doc,'span',{text:where+(zh?' · 可手动换其他属性':' · Try a different effect')}):null,
  ]);
}

export function gemUndo(ctx,notify) {
  const {doc,lang,profile,api}=ctx;
  const undo=last(profile);
  if (!undo || profile.gems.activePageIndex!==undo.pageIndex || (profile.doctrines?.active??null)!==undo.routeId) return null;
  const restore=btn(ctx,{className:'m-mini-btn',testid:'btn-gem-undo'},[
    navIcon(doc,'reroll',16),lang==='zh'?'撤销镶嵌':'Undo fit',
  ]);
  restore.addEventListener('click',()=>{
    if (restore.disabled) return;
    restore.disabled=true;
    const result=api.getProfile()===profile?api.act('restoreGemFit',{undo}):{ok:false};
    undoByProfile.delete(profile);
    ctx.rerender();
    if (result?.ok) notify('ok','gemFitUndone',undefined,{powerDelta:result.powerGain});
    else notify('warn','staleGems');
  });
  return h(doc,'div',{className:'ff-fit-undo'},[
    h(doc,'span',{text:pageName(lang,undo.pageIndex)+(lang==='zh'?' · 已调整 ':' · Changed ')+undo.gemsChanged}),
    restore,
  ]);
}

function diagnosis(ctx,quote,byId) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const advice=h(doc,'div',{className:'ff-gem-diagnosis'});
  const fixed=quote.blocked?.length||0;
  const cap=capNote(ctx,quote);
  if (cap) advice.append(cap);
  if (fixed) advice.append(h(doc,'p',{className:'ff-fit-hint',text:zh?
    '保留 '+fixed+' 个锁定或待确认洗练的孔位。':'Kept '+fixed+' locked or pending sockets.'}));
  const active=quote.next?.quint?.map(id=>byId.get(id)).filter(Boolean)||[];
  if (active.some(g=>g.affixId==='gun_volley' && g.value<0)) {
    advice.append(h(doc,'p',{className:'ff-gem-cap','data-testid':'gem-volley-tip',text:zh
      ?'齐射会多打一发，低品质齐射也会削弱每发伤害。继续叠加可能降低总伤，空位可以留给其他词条。'
      :'Volley adds a bullet. Lower grades also reduce damage per bullet. Stacking more can weaken a full volley.'}));
  }
  return advice;
}

function showChanges(ctx,quote,byId) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const changes=h(doc,'div',{className:'ff-gem-fit-parts','data-testid':'gem-proposals'});
  for (const move of quote.changes) {
    const old=byId.get(move.from);
    const next=byId.get(move.to);
    const wasCapped=quote.capped.some(c=>c.gemId===move.from);
    changes.append(h(doc,'article',{className:'ff-gem-swap','data-socket':move.bucket+'-'+move.index},[
      h(doc,'header',{},[
        h(doc,'strong',{text:socketName(lang,move.bucket,move.index)}),
        h(doc,'span',{className:wasCapped?'is-loss':'',text:wasCapped?(zh?'原词条已溢出':'Old effect capped')
          :old?(zh?'替换':'Swap'):(zh?'填空':'Fill')}),
      ]),
      h(doc,'div',{},[gemLabel(ctx,old),h(doc,'span',{text:'→','aria-hidden':'true'}),gemLabel(ctx,next)]),
    ]));
  }
  return changes;
}

/** A vacant socket has no old item to replace. Keep this path instant
 * unless choosing a penalty-bearing stone needs the player's attention. */
export function openGemFit(ctx,trigger,notify) {
  const {doc,lang,api,profile}=ctx;
  const zh=lang==='zh';
  const pageIndex=profile.gems.activePageIndex;
  const byId=new Map(profile.gems.bag.map(g=>[g.id,g]));
  const initial=previewGemFit(profile,{pageIndex});
  if (!initial.ok && initial.reason!=='already_optimal') {
    notify('warn',initial.reason);
    return;
  }
  const announce=(result,quote)=>{
    undoByProfile.set(profile,result.undo||quote);
    ctx.rerender();
    notify('ok','gemAutoFillDone',{count:result.gemsChanged},{powerDelta:quote.powerGain});
  };
  if (initial.ok && !initial.capped.length && initial.changes.every(c=>!c.from && byId.get(c.to)?.value>=0)) {
    const result=api.getProfile()===profile?api.act('autoFillGemPage',{pageIndex,expected:initial}):{ok:false,reason:'staleGems'};
    if (result?.ok) announce(result,initial);
    else notify('warn',result?.reason||'staleGems');
    return;
  }
  const route=DOCTRINES[initial.routeId];
  const target=getCard(initial.target);
  const title=zh?'推荐镶嵌':'Gem fit';
  const panel=openPanel(ctx,{id:'gem-fit',title,trigger,subtitle:pageName(lang,pageIndex)});
  const {body,foot}=panel;
  const tabs=h(doc,'div',{className:'ff-gem-tabs',role:'group','aria-label':zh?'选择调整范围':'Scope'});
  const buttons=[];
  const status=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  const summary=h(doc,'span',{className:'ff-fit-caption',role:'status'});
  const apply=btn(ctx,{testid:'btn-gem-fit-apply',primary:true,className:'ff-confirm'});
  const cancel=btn(ctx,{testid:'btn-gem-fit-cancel',label:zh?'返回':'Back'});
  cancel.addEventListener('click',panel.close);
  let quote;
  function show(fillOnly) {
    status.textContent='';
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(Boolean(i)===fillOnly)));
    quote=fillOnly?previewGemFit(profile,{pageIndex,fillOnly:true}):initial;
    body.replaceChildren();
    const focus=route?route.name[lang]:(zh?'综合配装':'Balanced');
    const goal=target?(zh?' · 目标 ':' · Goal ')+target.name[lang]:'';
    body.append(h(doc,'strong',{className:'ff-gem-focus',text:focus+goal}));
    body.append(h(doc,'p',{className:'ff-fit-hint',text:fillOnly?
      (zh?'只使用空位，不替换任何已镶嵌宝石。':'Use empty sockets only. All current gems stay in place.')
      :(zh?'参考战术、技能研发和属性上限。锁定想保留的宝石可以固定孔位。'
        :'Accounts for tactics, research and caps. Lock a gem to keep it in place.')}));
    body.append(diagnosis(ctx,quote,byId));
    if (quote.ok) {
      body.append(comparison(ctx,quote));
      body.append(h(doc,'p',{className:'ff-fit-hint',text:zh
        ?'下场生效，其他页不变。所有旧宝石保留，本次打开游戏期间可撤销上次推荐。'
        :'Applies next battle. Other pages stay intact. You keep all gems and can undo this fit during this session.'}));
      body.append(showChanges(ctx,quote,byId));
    } else {
      body.append(h(doc,'p',{className:'ff-fit-hint',text:quote.reason==='already_optimal'
        ?fillOnly?(zh?'没有可提升的空位，可切回推荐调整。':'No useful additions to empty sockets. Check the suggested swaps.')
          :t(lang,'gemAutoFillAlready')
        :t(lang,quote.reason)}));
    }
    const swaps=quote.changes?.filter(c=>c.from).length||0;
    const fills=(quote.gemsChanged||0)-swaps;
    summary.textContent=quote.ok?(zh?'填空 '+fills+' · 替换 '+swaps:'Fill '+fills+' · Replace '+swaps)
      :(zh?'当前配置不变':'No changes');
    apply.disabled=!quote.ok;
    apply.textContent=zh?'应用到第 '+(pageIndex+1)+' 页':'Apply to page '+(pageIndex+1);
    body.scrollTop=0;
  }
  for (const [i,label] of (zh?['推荐调整','只填空位']:['Suggested','Fill empty']).entries()) {
    const b=btn(ctx,{testid:i?'gem-fit-fill':'gem-fit-all',label,className:'ff-gem-tab',pressed:!i});
    b.addEventListener('click',()=>show(Boolean(i)));
    tabs.append(b);
    buttons.push(b);
  }
  panel.header.after(tabs);
  apply.addEventListener('click',()=>{
    if (apply.disabled || !quote.ok) return;
    apply.disabled=true;
    const current=api.getProfile()===profile?api.act('applyGemFit',{pageIndex,fillOnly:quote.fillOnly,expected:quote})
      :{ok:false,reason:'staleGems'};
    if (!current?.ok) {status.textContent=t(lang,current?.reason||'staleGems');return;}
    panel.close();
    announce(current,quote);
  });
  foot.append(status,summary,cancel,apply);
  show(false);
  panel.show();
}
