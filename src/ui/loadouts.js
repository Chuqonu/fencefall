/** Free, reversible equipment proposals. A plan is quoted against the exact
 * inventory and tactic on display. The next run, never a paused run, uses it.
 */
import { GEAR_SUB_AFFIXES, GEM_AFFIX_SHORT_NAMES } from '../data/meta-catalog.js';
import { DOCTRINES } from '../systems/doctrines.js';
import { previewAutoEquipGear, computeMetaStats, canRestoreDoctrineLoadout } from '../systems/progression.js';
import { t, formatSubAffix } from '../i18n.js';
import { setMark, partSet, describeResonance, projectSwap, lostTiers } from './gear-sets.js';
import { catalogIcon, navIcon } from './icons.js';
import { h, btn, openPanel } from './controls.js';

const undoByProfile = new WeakMap();
const number = (n) => Number(n).toLocaleString('en-US', {maximumFractionDigits:2});
const signed = n => (n < 0 ? '−' : n > 0 ? '+' : '') + number(Math.abs(n));
const stat = (stats,id) => id.startsWith('elem_') ? stats.elemDmg?.[id.slice(5)]
  :id.startsWith('special.')?stats.specialGems?.[id.slice(8)]||0:stats[id];
const gemStats={
  gunVolleyBonus:'gun_volley',gunPierceBonus:'gun_pierce',allPierceBonus:'all_pierce',
  openingExtraDrafts:'opening_draft',critMaxHpPct:'crit_max_hp',hitMaxHpPct:'hit_max_hp',
  instakillChance:'instakill',teleportChance:'teleport',wallImmunityHits:'wall_immunity',
  cdr:'skill_cdr',eliteKillHealPct:'elite_kill_heal',killHealFlat:'kill_heal',waveHealPct:'wave_heal',
  early5WaveDmgPct:'early_5_dmg',highHpDmgPct:'high_hp_dmg',perLearnedSkillDmgPct:'per_skill_dmg',
  debuffDurationPct:'debuff_duration',debuffDmgPct:'debuff_dmg',ignoreResistChance:'ignore_resist',
};
const flatStats=new Set(['gunVolleyBonus','gunPierceBonus','allPierceBonus','openingExtraDrafts','wallImmunityHits','killHealFlat']);
const reviewStats=[
  ...GEAR_SUB_AFFIXES,
  ...[
    ['thermoBurnSec','thermo_burn_zone','s'],['arcPathParalyzeAtk','arc_path_paralyze','%'],
    ['windPctBurn','wind_pct_burn','%'],['thermoPctBurn','thermo_pct_burn','%'],
    ['elecPctBurn','elec_pct_burn','%'],['laserPctBurn','laser_pct_burn','%'],
    ['freezeBurnStacks','freeze_burn_stacks',''],
  ].map(([key,affix,unit])=>({stat:'special.'+key,unit,name:GEM_AFFIX_SHORT_NAMES[affix]})),
  ...Object.entries(gemStats).map(([stat,key])=>({stat,unit:flatStats.has(stat)?'':'%',name:GEM_AFFIX_SHORT_NAMES[key]})),
  {stat:'wallPctDr',unit:'%',name:{zh:'城墙减伤',en:'Wall DR'}},
  {stat:'wallCounterMult',unit:'%',name:{zh:'城墙反击',en:'Counter'}},
];

/** Use final stats (after caps), not a sum of the equipment's tooltip values. */
export function partStatChanges(quote) {
  if (!quote?.ok && quote?.reason!=='unsafeGearSelection') return [];
  const list = [];
  const route = DOCTRINES[quote.routeId];
  for (const spec of reviewStats) {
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
    setMark(ctx,item),
    ...(item.subAffixes||[]).map((sub,i)=>h(doc,'span',{
      className:item.imprint?.index===i?'ff-suspended':route?.gearStats.includes(sub.stat)?'is-fit':'',
      text:(item.imprint?.index===i?(lang==='zh'?'暂停 · ':'Off · '):'')+formatSubAffix(sub,lang),
    })),
  ]);
}

function replacement(ctx, change, byId, route, toggle, enabled) {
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
  row.addEventListener('click',()=>set(toggle(change.slot,row)));
  set(enabled);
  return row;
}

export function comparison(ctx, quote) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const stats = h(doc,'div',{className:'ff-fit-stats'});
  if (!quote?.ok && quote?.reason!=='unsafeGearSelection') return stats;
  if (quote.replacements?.length) {
    const changes=describeResonance(ctx,projectSwap(ctx.profile,quote.replacements));
    if (changes) stats.append(changes);
  }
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
    const val=n=>number(n)+spec.unit;
    stats.append(h(doc,'div',{className:'ff-fit-stat','data-stat':spec.stat},[
      h(doc,'span',{className:change.preferred?'is-fit':'',text:spec.name[lang]}),
      h(doc,'span',{text:val(before)+' → '+val(after)}),
      h(doc,'strong',{className:before>after?'is-loss':'is-gain',
        text:signed(after-before)+spec.unit}),
    ]));
  }
  return stats;
}

// Hand-picking an item stays instant unless it would break a live tier.
export function equipWithSetReview(ctx, trigger, item, apply, review=false) {
  const {doc,lang,profile}=ctx;
  const {slot,id}=item;
  const from=profile.gear.equipped[slot]??null;
  const old=profile.gear.bag.find(part=>part.id===from);
  const replacements=[{slot,from,to:id}];
  const equip=()=>apply(()=>rememberFit(profile,replacements));
  if (!old || (!review&&(!partSet(old) || partSet(old)===partSet(item)))) {equip();return;}
  const effects=projectSwap(profile,replacements);
  const loss=lostTiers(effects.activeBefore,effects.activeAfter).length>0;
  if (!loss&&!review) {equip();return;}
  const zh=lang==='zh';
  const title=loss?(zh?'换装会失去共鸣':'Lose a set bonus?'):(zh?'比较新部件':'Compare parts');
  const panel=openPanel(ctx,{id:'set-break',trigger,title,
    subtitle:t(lang,slot)});
  const stats=()=>computeMetaStats({...profile,gear:{...profile.gear,equipped:{...profile.gear.equipped,[slot]:id}}});
  const before=computeMetaStats(profile);
  const after=stats();
  const quote={ok:true,before,after,powerGain:after.combatPower-before.combatPower,replacements};
  panel.body.append(comparison(ctx,quote),h(doc,'p',{className:'ff-fit-hint',text:zh
    ?'原件与刻印留在背包，可在部件页撤销换装。'
    :'The original part and imprint stay in your bag. Undo this swap in Parts.'}));
  const error=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  const cancel=btn(ctx,{testid:'btn-keep-tier',label:zh?'保留':'Keep current'});
  const swap=btn(ctx,{testid:'btn-break-tier',label:loss?(zh?'仍然换装':'Swap anyway'):(zh?'换装':'Equip')});
  cancel.addEventListener('click',panel.close);
  swap.addEventListener('click',()=>{
    if (swap.disabled) return;
    swap.disabled=true;
    if (ctx.api.getProfile()!==profile || profile.gear.equipped[slot]!==from
        || !profile.gear.bag.includes(item) || JSON.stringify(effects)!==JSON.stringify(projectSwap(profile,replacements))
        || JSON.stringify(after)!==JSON.stringify(stats()) || JSON.stringify(before)!==JSON.stringify(computeMetaStats(profile))) {
      error.textContent=t(lang,'staleGear');
      return;
    }
    panel.close();
    equip();
  });
  panel.foot.append(error,cancel,swap);
  panel.show();
  cancel.focus?.({preventScroll:true});
}

export function openLoadout(ctx, trigger, notify) {
  const {doc,lang,profile,api}=ctx;
  const zh=lang==='zh';
  const safe=previewAutoEquipGear(profile,{mode:'safe'});
  if (!safe.ok && !(safe.reason==='already_optimal' && safe.tradeAvailable)) {
    if (safe.reason==='already_optimal') notify('ok','autoEquipPartsAlready');
    else notify('warn',safe.reason);
    return;
  }
  const byId=new Map(profile.gear.bag.map(item=>[item.id,item]));
  const route=DOCTRINES[safe.routeId];
  const panel=openPanel(ctx,{
    id:'fit-preview',trigger,title:zh?'选择换装部位':'Choose replacements',
    subtitle:(route?.name[lang]||(zh?'综合配装':'Balanced')) + (zh?' · 不消耗材料':' · No cost'),
  });
  const tabs=h(doc,'div',{className:'ff-fit-modes',role:'group','aria-label':zh?'换装方式':'Fit style'});
  const styles=zh?{safe:'稳妥换装',route:'战术优先'}:{safe:'Keep bonuses',route:'Favor tactic'};
  const options=new Map();
  let mode='safe';
  for(const id of ['safe','route']){
    const b=btn(ctx,{label:styles[id],testid:'btn-fit-'+id,pressed:id===mode});
    b.addEventListener('click',()=>{
      if(id===mode)return;
      mode=id;
      draw();
    });
    tabs.append(b);
    options.set(id,b);
  }
  tabs.hidden=!safe.tradeAvailable;
  panel.header.after(tabs);
  const review=h(doc,'div',{'aria-live':'polite','aria-atomic':'true'});
  const status=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  const captionPower=h(doc,'span',{className:'ff-fit-caption'});
  const confirm=btn(ctx,{testid:'btn-fit-apply',className:'ff-confirm',primary:true});
  const reset=btn(ctx,{testid:'btn-fit-reset',className:'ff-fit-reset',label:zh?'恢复全选':'Select all'});
  const plans={safe};
  const selections=new Map();
  let quote,selected;
  function update() {
    const plan=plans[mode];
    const count=selected.size;
    const slots=plan.replacements.filter(row=>selected.has(row.slot)).map(row=>row.slot);
    quote=count?previewAutoEquipGear(profile,{mode,slots}):null;
    // Row labels and confirmed IDs must still describe exactly the same items.
    if(quote?.replacements?.some(c=>!plan.replacements.some(old=>
      old.slot===c.slot && old.from===c.from && old.to===c.to)))quote={ok:false,reason:'staleGear'};
    const blocked=quote?.reason==='unsafeGearSelection';
    const trade=quote?.ok && (quote.preserved===false || quote.powerGain<0);
    if (blocked) tabs.hidden=false;
    confirm.disabled=!quote?.ok;
    confirm.classList.toggle('ff-fit-trade',Boolean(trade));
    const deltas=quote?.ok||blocked;
    captionPower.className='ff-fit-caption'+(trade||blocked?' is-loss':'');
    const warn=quote?.preserved===false ? (zh?'失去共鸣':'Lose bonus') : (zh?'战力下降':'Power down');
    captionPower.textContent=deltas ? (trade||blocked?warn+' · ':(zh?'换装战力 ':'New power '))
      + number(quote.after.combatPower)+' ('+signed(quote.powerGain)+')'
      : (zh?'当前配置不变':'No changes selected');
    status.textContent=blocked?t(lang,'unsafeGearSelection'):'';
    reset.hidden=!blocked;
    confirm.hidden=blocked;
    confirm.textContent=trade?(zh?'仍然换装 '+count+' 件':'Equip '+count+' anyway'):
      (zh?'换装 '+count+' 件':'Equip '+count);
    const empty=!plan.replacements.length;
    const message=empty?(zh?'背包中暂时没有能保住共鸣和战力的升级。切换到战术优先可比较其他方案。'
        :'No upgrade keeps all current bonuses and power. Compare the other fit under Favor tactic.')
      :count?t(lang,quote?.reason||'staleGear'):(zh?'至少选择一个部位。':'Select at least one part.');
    review.replaceChildren(deltas?comparison(ctx,quote):h(doc,'p',{className:'ff-fit-hint',text:message}));
  }
  function toggle(slot,row) {
    const y=row.getBoundingClientRect().top;
    if (selected.has(slot)) selected.delete(slot);
    else selected.add(slot);
    update();
    // Changes in stat rows or a lost tier above the part must not move the
    // next tap to a different part underneath the pointer.
    panel.body.scrollTop+=row.getBoundingClientRect().top-y;
    return selected.has(slot);
  }
  function draw() {
    panel.dialog.setAttribute('data-fit-mode',mode);
    for(const [id,b] of options)b.setAttribute('aria-pressed',String(id===mode));
    const plan=plans[mode]??=previewAutoEquipGear(profile,{mode});
    if(!selections.has(mode))selections.set(mode,new Set((plan.replacements||[]).map(c=>c.slot)));
    selected=selections.get(mode);
    const desc=mode==='safe'?(zh?'保留已激活的共鸣，战力不降。点选部位可保留原件。'
      :'Keeps active set bonuses and total power. Tap parts to keep your originals.')
      :(zh?'优先青色战术属性，可能失去共鸣或降低战力。点选部位可保留原件。'
        :'Favors tactic stats in teal. You may lose power or set bonuses. Tap a part to keep it.');
    panel.body.replaceChildren(h(doc,'p',{className:'ff-fit-hint',text:desc}),review);
    for (const change of plan.replacements||[]) {
      panel.body.append(replacement(ctx,change,byId,route,toggle,selected.has(change.slot)));
    }
    if(plan.replacements?.length)panel.body.append(h(doc,'p',{className:'ff-fit-hint',text:zh
      ?'下次开战生效。旧件留在背包，本次打开游戏期间可在部件页撤销上一次换装。'
      :'Applies next battle. You keep the old parts. Undo your last change in Parts during this session.'}));
    update();
    panel.body.scrollTop=0;
  }
  const cancel=btn(ctx,{testid:'btn-fit-cancel',label:zh?'取消':'Cancel'});
  cancel.addEventListener('click',panel.close);
  reset.addEventListener('click',()=>{
    selections.delete(mode);
    draw();
    panel.header.querySelector('button')?.focus({preventScroll:true});
  });
  confirm.addEventListener('click',()=>{
    if (confirm.disabled || !quote?.ok) return;
    confirm.disabled=true;
    const result=api.getProfile()===profile
      ? api.act('autoEquipBestGear',{mode,slots:quote.slots,expected:quote})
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
  panel.foot.append(status,captionPower,cancel,reset,confirm);
  draw();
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
  // A linked preset also depends on its pages, plan and branch choices.
  const valid=preset?canRestoreDoctrineLoadout(profile,{undo}):changes.every(c=>current[c.slot]===c.to &&
    (c.from===null || profile.gear.bag.some(item=>item.id===c.from && item.slot===c.slot)));
  if (!valid) {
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
