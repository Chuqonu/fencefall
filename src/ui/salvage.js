/** Verify the actual list and net materials before a destructive inventory change. */
import { GEAR_SLOTS } from '../shared.js';
import { getGearSalvageYield } from '../data/meta-catalog.js';
import { MAX_CURRENCY_AMOUNT, previewSalvageAllLowerGear } from '../systems/progression.js';
import { formatSubAffix, t } from '../i18n.js';
import { currencyIcon, catalogIcon } from './icons.js';
import { h, btn, openPanel } from './controls.js';
import { setMark } from './gear-sets.js';
import { pendingPartIds } from './engraving.js';

const PAGE = 8;
const n = value => Number(value).toLocaleString('en-US');

function itemSummary(ctx, item) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const lines=[];
  if (item.baseAtk) lines.push((zh?'攻 ':'ATK ')+n(item.baseAtk));
  if (item.baseHp) lines.push((zh?'墙 ':'HP ')+n(item.baseHp));
  for (const sub of item.subAffixes||[]) lines.push(formatSubAffix(sub,lang));
  return h(doc,'span',{className:'ff-salvage-item'},[
    catalogIcon(doc,item.slot,30),
    h(doc,'span',{},[
      h(doc,'strong',{text:t(lang,'rarity.'+item.rarity+'.gearName')+' · '+t(lang,item.slot)}),
      h(doc,'small',{text:lines.join(' · ')}),
    ]),
  ]);
}

function yieldLine(ctx, quote) {
  const {doc,lang}=ctx;
  const coins=t(lang,'currency.coins');
  const stones=t(lang,'currency.forgingStones');
  return h(doc,'div',{className:'ff-salvage-yield',role:'status','data-testid':'salvage-yield'},[
    h(doc,'span',{'data-amount':quote.forgingStones},[
      currencyIcon(doc,'forgingStones',18),stones+' +'+n(quote.forgingStones),
    ]),
    h(doc,'span',{'data-amount':quote.coins},[
      currencyIcon(doc,'coins',18),coins+' +'+n(quote.coins),
    ]),
    quote.capped?h(doc,'small',{text:lang==='zh'?'已达资源上限，超出部分不再获得。':'At currency cap. Excess is lost.'}):null,
  ]);
}

function actionRow(ctx,panel,commit) {
  const {doc,lang}=ctx;
  const error=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  const cancel=btn(ctx,{testid:'btn-salvage-cancel',label:t(lang,'cancel')});
  const confirm=btn(ctx,{testid:'btn-salvage-apply',className:'btn-danger',label:t(lang,'salvage')});
  confirm.addEventListener('click',()=>{
    if (confirm.disabled) return;
    confirm.disabled=true;
    const result=ctx.api.getProfile()===ctx.profile && commit();
    if (!result?.ok) error.textContent=t(lang,result?.reason||'staleGear');
  });
  cancel.addEventListener('click',panel.close);
  panel.foot.append(error,cancel,confirm);
  return confirm;
}

export function reviewSingle(ctx,trigger,item,onDone) {
  const {profile,doc,lang}=ctx;
  const zh=lang==='zh';
  const panel=openPanel(ctx,{id:'salvage-part',trigger,title:zh?'分解这件部件？':'Salvage this part?'});
  const earn=getGearSalvageYield(1,item.rarity);
  const coins=Math.min(earn.coins,MAX_CURRENCY_AMOUNT-profile.currencies.coins);
  const forgingStones=Math.min(earn.forgingStones,MAX_CURRENCY_AMOUNT-profile.currencies.forgingStones);
  const removesUndo=pendingPartIds(profile).includes(item.id);
  panel.body.append(itemSummary(ctx,item),yieldLine(ctx,{
    coins,forgingStones,capped:coins!==earn.coins || forgingStones!==earn.forgingStones,
  }),h(doc,'p',{className:'ff-salvage-warning',text:removesUndo
    ? (zh?'此部件用于撤销换装或刻印。分解后不能撤销，也无法找回该部件。'
         :'Salvaging this part permanently removes it and disables equipment or engraving undo.')
    : (zh?'分解后无法找回这件部件。':'This permanently removes the part.')}));
  if (item.setId) panel.body.append(setMark(ctx,item),h(doc,'p',{className:'ff-salvage-warning',text:zh
    ?'这是旧版原生套件。常规掉落不会再生成这条原生套装属性。'
    :'Legacy set part. Its intrinsic set bonus cannot drop on new parts.'}));
  const itemSnapshot=JSON.stringify(item);
  actionRow(ctx,panel,()=>{
    const current=profile.gear.bag.find(g=>g.id===item.id);
    if (!current || JSON.stringify(current)!==itemSnapshot) return {ok:false,reason:'staleGear'};
    const result=ctx.api.act('salvageGear',{itemId:item.id});
    if (result.ok) {
      panel.close();
      onDone({...result,count:1});
    }
    return result;
  });
  panel.show();
}

export function reviewSpares(ctx,trigger,notify) {
  const {doc,lang,profile,api}=ctx;
  const zh=lang==='zh';
  const keep=new Set(pendingPartIds(profile));
  const byId=new Map(profile.gear.bag.map(g=>[g.id,g]));
  const initial=previewSalvageAllLowerGear(profile,{keepIds:[...keep]});
  if (!initial.ok) { notify('warn',initial.reason); return; }
  if (!initial.count) { notify('ok','nothingToSalvage'); return; }
  const panel=openPanel(ctx,{id:'salvage-preview',trigger,
    title:zh?'分解多余部件':'Salvage spare parts',
    subtitle:zh?'确认后无法撤销':'This cannot be undone',
  });
  const intro=h(doc,'p',{className:'ff-fit-hint',text:zh
    ?'已保留上锁件、穿戴件、套装、刻印、各战术优选和可撤销操作所需的原件。点选下方部件可额外保留。'
    :'Equipped, locked, set, engraved and recommended parts are protected, along with parts for undo. Tap a spare to keep it.'});
  const selection=h(doc,'div',{className:'ff-salvage-slots'});
  const listing=h(doc,'div',{className:'ff-salvage-list'});
  const totals=h(doc,'div',{className:'ff-salvage-totals'});
  const pageControls=h(doc,'div',{className:'ff-salvage-nav'});
  const slots=new Set(GEAR_SLOTS);
  const selectable=initial.salvagedIds.map(id=>byId.get(id));
  let quote=initial, index=0;
  const apply=actionRow(ctx,panel,()=>{
    if (!quote?.ok || !quote.count) return {ok:false,reason:'staleGear'};
    const result=api.act('salvageAllLowerGear',{slots:[...slots],keepIds:[...keep],expected:quote});
    if (result.ok) {
      panel.close();
      ctx.rerender();
      notify('ok','salvageSuccess',{count:result.count,stones:result.forgingStones,coins:result.coins});
    }
    return result;
  });
  function updateQuote() {
    quote=slots.size ? previewSalvageAllLowerGear(profile,{slots:[...slots],keepIds:[...keep]}) : null;
    apply.disabled=!quote?.ok||!quote?.count;
    apply.textContent=(zh?'分解 ':'Salvage ')+(quote?.count||0)+(zh?' 件':'');
    if (quote?.ok) totals.replaceChildren(yieldLine(ctx,quote));
    else totals.replaceChildren(h(doc,'p',{text:t(lang,quote?.reason||'invalid_slots')}));
  }
  function displayPage() {
    const list=selectable.filter(g=>slots.has(g.slot));
    listing.replaceChildren();
    pageControls.replaceChildren();
    for (const item of list.slice(index,index+PAGE)) {
      const flag=h(doc,'strong');
      const row=btn(ctx,{testid:'spare-'+item.id,className:'ff-spare'},[itemSummary(ctx,item),flag]);
      function paint() {
        row.setAttribute('aria-pressed',String(keep.has(item.id)));
        flag.textContent=keep.has(item.id)?(zh?'✓ 保留':'✓ Keep'):(zh?'分解':'Salvage');
      }
      row.addEventListener('click',()=>{
        if (keep.has(item.id)) keep.delete(item.id);
        else keep.add(item.id);
        paint();
        updateQuote();
      });
      paint();
      listing.append(row);
    }
    if (list.length>PAGE) {
      const prev=btn(ctx,{testid:'spares-prev',label:'‹','aria-label':zh?'上一页':'Previous page',disabled:index===0});
      const next=btn(ctx,{testid:'spares-next',label:'›','aria-label':zh?'下一页':'Next page',disabled:index+PAGE>=list.length});
      const position=h(doc,'span',{text:(1+index/PAGE)+' / '+Math.ceil(list.length/PAGE)});
      pageControls.append(prev,position,next);
      const move=by=>{
        index+=by;
        displayPage();
        panel.body.scrollTop=Math.max(0,listing.offsetTop-panel.body.offsetTop);
        listing.firstElementChild?.focus?.({preventScroll:true});
      };
      next.addEventListener('click',()=>move(PAGE));
      prev.addEventListener('click',()=>move(-PAGE));
    }
    updateQuote();
  }
  for (const slot of GEAR_SLOTS) {
    const count=selectable.filter(g=>g.slot===slot).length;
    if (!count) { slots.delete(slot); continue; }
    const toggle=btn(ctx,{testid:'salvage-slot-'+slot,pressed:true,label:t(lang,slot)+' '+count});
    toggle.addEventListener('click',()=>{
      if (slots.has(slot)) slots.delete(slot);
      else slots.add(slot);
      toggle.setAttribute('aria-pressed',String(slots.has(slot)));
      index=0;
      displayPage();
    });
    selection.append(toggle);
  }
  panel.body.append(intro,selection,listing,pageControls);
  panel.foot.prepend(totals);
  displayPage();
  panel.show();
}
