/** Free, reversible equipment proposals. A plan is quoted against the exact
 * inventory and tactic on display. The next run, never a paused run, uses it.
 */
import { GEAR_SUB_AFFIXES } from '../data/meta-catalog.js';
import { DOCTRINES } from '../systems/doctrines.js';
import { previewAutoEquipGear } from '../systems/progression.js';
import { t, formatSubAffix } from '../i18n.js';
import { catalogIcon, navIcon } from './icons.js';
import { h, btn, openPanel } from './controls.js';

const undoByProfile = new WeakMap();
const number = (n) => Number(n).toLocaleString('en-US', {maximumFractionDigits:2});
const signed = n => (n < 0 ? '−' : n > 0 ? '+' : '') + number(Math.abs(n));
const stat = (stats, id) => id.startsWith('elem_') ? stats.elemDmg[id.slice(5)] : stats[id];

/** Use final stats (after caps), not a sum of the equipment's tooltip values. */
export function partStatChanges(quote) {
  if (!quote?.ok) return [];
  const list = [];
  const route = DOCTRINES[quote.routeId];
  for (const spec of GEAR_SUB_AFFIXES) {
    const scale = spec.unit === '%' ? 100 : 1;
    const before = Math.round(stat(quote.before,spec.stat)*scale*100)/100;
    const after = Math.round(stat(quote.after,spec.stat)*scale*100)/100;
    if (before === after || !Number.isFinite(after-before)) continue;
    list.push({spec,before,after,preferred:!!route?.gearStats.includes(spec.stat)});
  }
  return list.sort((a,b)=>Number(b.preferred)-Number(a.preferred));
}

export function partInfo(ctx, item, route) {
  const {doc, lang}=ctx;
  if (!item) return h(doc,'span',{className:'ff-part-info is-empty',text:lang==='zh'?'空位':'Empty'});
  const fields = [];
  if (item.baseAtk) fields.push((lang==='zh'?'攻 ':'ATK ') + number(item.baseAtk));
  if (item.baseHp) fields.push((lang==='zh'?'墙 ':'HP ') + number(item.baseHp));
  return h(doc,'span',{className:'ff-part-info is-r-'+item.rarity},[
    h(doc,'b',{text:t(lang,'rarity.'+item.rarity+'.gearName')}),
    h(doc,'span',{text:fields.join(' · ')}),
    ...(item.subAffixes||[]).map(sub=>h(doc,'span',{
      className:route?.gearStats.includes(sub.stat)?'is-fit':'',text:formatSubAffix(sub,lang),
    })),
  ]);
}

function replacement(ctx, change, byId, route, toggle) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const chip = h(doc,'strong');
  const row=btn(ctx,{className:'ff-swap-row',testid:'fit-part-'+change.slot},[
    h(doc,'span',{className:'ff-swap-head'},[
      catalogIcon(doc,change.slot,28),h(doc,'b',{text:t(lang,change.slot)}),chip,
    ]),
    h(doc,'span',{className:'ff-swap-compare'},[
      partInfo(ctx,byId.get(change.from),route),
      h(doc,'span',{'aria-hidden':'true',text:'→'}),
      partInfo(ctx,byId.get(change.to),route),
    ]),
  ]);
  const set = enabled => {
    row.setAttribute('aria-pressed',String(enabled));
    chip.textContent=enabled?(zh?'✓ 换装':'✓ Replace'):(zh?'保留原件':'Keep current');
  };
  row.addEventListener('click',()=>set(toggle(change.slot)));
  set(true);
  return row;
}

export function comparison(ctx, quote) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const stats = h(doc,'div',{className:'ff-fit-stats'});
  if (!quote?.ok) return stats;
  const power=quote.powerGain;
  const total = h(doc,'div',{className:'ff-fit-total'},[
    h(doc,'span',{text:zh?'战力':'Power'}),
    h(doc,'b',{text:number(quote.before.combatPower)+' → '+number(quote.after.combatPower)}),
    h(doc,'strong',{className:power<0?'is-loss':power>0?'is-gain':'',
      'data-testid':'fit-power','data-value':power,text:signed(power)}),
  ]);
  stats.append(total);
  for (const change of partStatChanges(quote)) {
    const {before,after,spec}=change;
    const val=n=>number(n) + (spec.unit==='%'?'%':'');
    stats.append(h(doc,'div',{className:'ff-fit-stat','data-stat':spec.stat},[
      h(doc,'span',{className:change.preferred?'is-fit':'',text:spec.name[lang]}),
      h(doc,'span',{text:val(before)+' → '+val(after)}),
      h(doc,'strong',{className:before>after?'is-loss':'is-gain',
        text:signed(after-before)+(spec.unit==='%'?'%':'')}),
    ]));
  }
  return stats;
}

export function openLoadout(ctx, trigger, notify) {
  const {doc,lang,profile,api}=ctx;
  const zh=lang==='zh';
  const initial=previewAutoEquipGear(profile);
  if (!initial.ok) {
    if (initial.reason==='already_optimal') notify('ok','autoEquipPartsAlready');
    else notify('warn',initial.reason);
    return;
  }
  const byId=new Map(profile.gear.bag.map(item=>[item.id,item]));
  const route=DOCTRINES[initial.routeId];
  const selected=new Set(initial.replacements.map(change=>change.slot));
  const panel=openPanel(ctx,{
    id:'fit-preview',trigger,title:zh?'选择换装部位':'Choose replacements',
    subtitle:(route?.name[lang]||(zh?'综合配装':'Balanced')) + (zh?' · 不消耗材料':' · No cost'),
  });
  const review=h(doc,'div',{'aria-live':'polite','aria-atomic':'true'});
  const status=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  const captionPower=h(doc,'span',{className:'ff-fit-caption'});
  const confirm=btn(ctx,{testid:'btn-fit-apply',className:'ff-confirm',primary:true});
  // Exclude unchanged slots, even if the user accepts without toggling.
  let quote=previewAutoEquipGear(profile,{slots:[...selected]});
  function update() {
    const count=selected.size;
    const enabled=count>0&&quote?.ok;
    confirm.disabled=!enabled;
    captionPower.className='ff-fit-caption'+(quote?.powerGain<0?' is-loss':'');
    captionPower.textContent=enabled ? (zh?'换装战力 ':'New power ') + number(quote.after.combatPower)
      + ' ('+signed(quote.powerGain)+')' : (zh?'当前配置不变':'No changes selected');
    confirm.textContent=zh?'换装 '+count+' 件':'Equip '+count;
    review.replaceChildren(enabled?comparison(ctx,quote):h(doc,'p',{
      text:count?t(lang,quote?.reason||'staleGear'):(zh?'至少选择一个部位。':'Select at least one part.'),
    }));
  }
  function toggle(slot) {
    if (selected.has(slot)) selected.delete(slot);
    else selected.add(slot);
    quote=selected.size ? previewAutoEquipGear(profile,{slots:[...selected]}) : null;
    update();
    return selected.has(slot);
  }
  const caption = route
    ? (zh?'青色标出本路线偏好的属性。战力可能降低，点部位可保留原件。'
         :'Teal marks stats favored by your tactic. Power can drop. Tap a part to keep it.')
    : (zh?'点部位可保留原件。':'Tap a part to keep your current one.');
  panel.body.append(review,h(doc,'p',{className:'ff-fit-hint',text:caption}));
  for (const change of initial.replacements) panel.body.append(replacement(ctx,change,byId,route,toggle));
  panel.body.append(h(doc,'p',{className:'ff-fit-hint',text:zh
    ? '下次开战生效。旧件留在背包，本次打开游戏期间可在部件页撤销上一次换装。'
    : 'Applies next battle. You keep the old parts. Undo your last change in Parts during this session.'}));
  const cancel=btn(ctx,{testid:'btn-fit-cancel',label:zh?'取消':'Cancel'});
  cancel.addEventListener('click',panel.close);
  confirm.addEventListener('click',()=>{
    if (confirm.disabled || !quote?.ok) return;
    confirm.disabled=true;
    const result=api.getProfile()===profile
      ? api.act('autoEquipBestGear',{slots:[...selected],expected:quote})
      : {ok:false,reason:'staleGear'};
    if (!result?.ok) {
      status.textContent=t(lang,result?.reason==='already_optimal'?'staleGear':result?.reason||'invalidProfile');
      return;
    }
    rememberFit(profile,result.undo);
    panel.close();
    ctx.rerender();
    notify('ok','autoEquipPartsDone',{gear:result.gearChanged},{powerDelta:result.powerGain});
  });
  panel.foot.append(status,captionPower,cancel,confirm);
  update();
  panel.show();
}

export function rememberFit(profile,undo) {
  // Keep only the most recent optional undo. Never serialize interface state.
  if (!undo) undoByProfile.delete(profile);
  else undoByProfile.set(profile,undo);
}

function lastFit(profile) {
  const undo=undoByProfile.get(profile);
  if (!undo) return null;
  const preset=!Array.isArray(undo);
  const changes=preset?undo.replacements:undo;
  const current=profile.gear.equipped;
  if ((preset && (profile.doctrines.active!==undo.id || profile.gems.activePageIndex!==undo.page ||
      !profile.doctrines.routes[undo.id].gear)) ||
      !changes.every(c=>current[c.slot]===c.to &&
        (c.from===null || profile.gear.bag.some(item=>item.id===c.from && item.slot===c.slot)))) {
    undoByProfile.delete(profile);
    return null;
  }
  return {undo,preset,changes};
}

export function pendingFitIds(profile) {
  return lastFit(profile)?.changes.map(c=>c.from).filter(Boolean) || [];
}

export function undoGearNotice(ctx, notify) {
  const {doc,lang,profile,api}=ctx;
  const last=lastFit(profile);
  if (!last) return null;
  const {undo,preset}=last;
  const zh=lang==='zh';
  const restore=btn(ctx,{testid:'btn-fit-undo',className:'m-mini-btn'},[
    navIcon(doc,'reroll',15),zh?'撤销换装':'Undo swap',
  ]);
  restore.addEventListener('click',()=>{
    if (restore.disabled) return;
    restore.disabled=true;
    const result=api.getProfile()===profile ? api.act(preset?'restoreDoctrineLoadout':'restoreAutoEquipGear',{undo}) : {ok:false};
    undoByProfile.delete(profile);
    ctx.rerender();
    if (result?.ok) notify('ok','fitRestored');
    else notify('warn','staleGear');
  });
  return h(doc,'div',{className:'ff-fit-undo'},[
    h(doc,'span',{text:preset
      ? DOCTRINES[undo.id].name[lang]+(zh?'套装 · 下局生效':' loadout · Next battle')
      :zh?'已换装 '+undo.length+' 件 · 下局生效':undo.length+' swapped · Next battle'}),
    restore,
  ]);
}
