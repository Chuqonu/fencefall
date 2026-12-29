/** Engraving is an explicit choice, never part of a bulk training action.
 * The screen first lets you try two/four parts, then quotes every affected
 * loadout and requires a separate confirmation before changing the profile.
 */
import { gearAffixSpec } from '../data/meta-catalog.js';
import { DOCTRINES } from '../systems/doctrines.js';
import { getImprintView, previewImprint, getImprintUndoIds } from '../systems/progression.js';
import { t, formatSubAffix } from '../i18n.js';
import { catalogIcon } from './icons.js';
import { h, btn, openPanel } from './controls.js';
import { PATTERN_ART, setName, shortName, describeResonance, lostTiers } from './gear-sets.js';
import { comparison, pendingFitIds } from './loadouts.js';

const undoByProfile=new WeakMap();

// A removed imprint is no longer visible on the item. Keep that exact
// spare available while this session can still restore the old setup.
export function pendingImprintIds(profile) {
  const undo=undoByProfile.get(profile);
  return undo?getImprintUndoIds(profile,{undo}):[];
}

export function pendingPartIds(profile) {
  return [...new Set([...pendingFitIds(profile),...pendingImprintIds(profile)])];
}

const routeSets={breach:'vanguard_ballistics',guard:'aegis_bastion',arc:'tesla_grid'};
const favored={
  vanguard_ballistics:['critChance','critDamage','gunDmgPct'],
  aegis_bastion:['wallMaxHp','baseAtk'],
  tesla_grid:['elem_electric','elem_energy'],
  tempest_recon:['elem_wind','eliteBossDmgPct'],
  cryo_containment:['elem_ice'],
  pyroclast_ordnance:['elem_fire','elem_ice'],
};
const advice={
  vanguard_ballistics:['配合破阵，优先选连发和穿透。','Try Breach with burst and pierce cards.'],
  aegis_bastion:['固守配合超载挡伤，留住护墙次数。','Use Bulwark and Overdrive to block hits.'],
  tesla_grid:['点燃敌人后用电击引爆溅射。','Hit a burning foe with electricity to trigger Catalyst.'],
  tempest_recon:['用旋风聚怪，集火高血量精英。','Group foes with Cyclone and focus healthy elites.'],
  cryo_containment:['冻结敌人，再用装甲车碎冰。','Freeze foes, then shatter them with Armored Car.'],
  pyroclast_ordnance:['先施加冻结或冻伤，再用火引爆温差。','Hit frozen or frostbitten foes with fire for Steam bursts.'],
};

// At most six equipped parts (20 distinct triples). Prefer preserving whole
// set bonuses, then saved presets, then affixes that support this tactic.
// Never spend a slot on a reserve item, or guess that a player wants to unlock it.
export function suggestImprint(view,routeId,id,tier) {
  const pattern=view.patterns.find(p=>p.id===id);
  if (!pattern?.basic || ![2,4].includes(tier) || (tier===4 && !pattern.advanced)) return [];
  const needed=tier-pattern.count;
  const parts=view.parts.filter(p=>p.worn && p.eligible && p.setId!==id);
  if (needed<=0 || needed>parts.length) return [];
  let best=null;
  let minCost=Infinity;
  const preferred=new Set([...(DOCTRINES[routeId]?.gearStats||[]),...(favored[id]||[])]);
  const selected=[];
  function score() {
    let cost=0;
    let free=view.limit-view.used;
    const displaced=new Map();
    for (const part of selected) {
      if (part.setId) {
        displaced.set(part.setId,(displaced.get(part.setId)||0)+1);
        cost+=12;
      } else {
        if (--free<0) return;
        const sub=part.subAffix;
        const spec=gearAffixSpec(sub);
        const strength=spec?sub.value/spec.values[spec.values.length-1]:1;
        cost+=Math.min(2,strength)+(preferred.has(sub?.stat)?5:0);
      }
      cost+=part.routes.length*100;
    }
    for (const p of view.patterns) {
      const next=p.count-(displaced.get(p.id)||0);
      const lose4=p.active4 && next<4;
      const lose2=p.active2 && next<2;
      if (!lose4 && !lose2) continue;
      // Equal tier loss: keep the main tactic's synergy, then disrupt fewer sets.
      if (lose4) cost+=12000;
      if (lose2) cost+=10000;
      cost+=500;
      if (p.id===routeSets[routeId]) cost+=1500*(Number(lose2)+Number(lose4));
    }
    if (cost<minCost) { best=selected.map(p=>p.itemId); minCost=cost; }
  }
  function walk(start) {
    if (selected.length===needed) {score();return;}
    for (let i=start;i<=parts.length-needed+selected.length;i++) {
      selected.push(parts[i]); walk(i+1); selected.pop();
    }
  }
  walk(0);
  return best||[];
}

function tierRow(ctx,p,tier) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const ready=tier===2?p.basic:p.advanced;
  const active=p['active'+tier];
  let message=active?(zh?'已生效':'Active'):ready
    ? (zh?'再装备 '+(tier-p.count)+' 件':'Equip '+(tier-p.count)+' more')
    : (zh?'通关第 '+p.stage+' 关':'Clear stage '+p.stage);
  if (tier===4 && !ready && !active) {
    const trial=p.counter?(zh?'通关 260':'Clear 260')
      :(zh?'通关 260 并完成 '+p.trial+' 试炼拆招':'Clear 260 and counter the '+p.trial+' trial');
    message=trial+(zh?'，或通关 ':' or clear ')+p.catchUp;
  }
  return h(doc,'div',{className:'ff-engrave-tier'+(active?' is-lit':ready?'':' is-locked'),'data-testid':'imprint-tier-'+tier},[
    h(doc,'b',{text:'×'+tier}),
    h(doc,'div',{},[h(doc,'strong',{text:p['desc'+tier][lang]}),h(doc,'small',{text:message})]),
  ]);
}

function partButton(ctx,p,removing,part,select) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const unavailable=!part.eligible || (removing?!part.setId:!p.basic || !!part.nativeSetId || part.setId===p.id);
  const tag=shortName(lang,part.nativeSetId||part.setId);
  const title=t(lang,part.slot)+(tag?' · '+tag:'');
  const sub=part.subAffix?formatSubAffix(part.subAffix,lang):'';
  const detail=part.nativeSetId?(zh?'原生套件':'Native set')
    :part.locked?(zh?'请先解锁':'Locked')
    :!part.eligible?(zh?'需要史诗副词缀':'Needs epic affix')
    :removing && !part.setId?(zh?'无刻印':'Unmarked')
    :!removing && part.setId?(part.setId===p.id?(zh?'已刻印':'Engraved'):(zh?'替换刻印':'Replace imprint'))
    :(removing?(zh?'恢复 ':'Restore '):(zh?'暂停 ':'Suspend '))+sub;
  const check=h(doc,'span',{className:'ff-engrave-check','aria-hidden':'true'});
  const node=btn(ctx,{className:'ff-engrave-part is-r-'+part.rarity,
    testid:'imprint-part-'+part.itemId,disabled:unavailable,pressed:false},[
    catalogIcon(doc,part.slot,29),h(doc,'span',{},[
      h(doc,'strong',{text:title}),h(doc,'small',{text:detail}),
      !part.worn?h(doc,'small',{text:part.routes.length
        ?part.routes.map(id=>DOCTRINES[id].name[lang]).join(' · '):t(lang,'rarity.'+part.rarity+'.gearName')}):null,
    ]),check,
  ]);
  const mark=on=>{
    node.setAttribute('aria-pressed',String(on));
    check.textContent=on?'✓':'';
  };
  node.addEventListener('click',()=>{if (!unavailable) mark(select(part.itemId));});
  return {node,mark};
}

function reviewEffects(ctx,quote) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const box=h(doc,'div',{className:'ff-engrave-review'});
  const rows=describeResonance(ctx,quote,true);
  if (rows) box.append(rows);
  if (!lostTiers(quote.activeAfter,quote.activeBefore).length && quote.setId) {
    box.append(h(doc,'p',{className:'ff-salvage-warning',text:zh?
      '本次没有新激活的共鸣。未凑齐或尚未解锁的档位不提供加成。':
      'No new set bonus. You need both enough equipped parts and an unlocked tier.'}));
  }
  box.append(comparison(ctx,quote));
  box.append(h(doc,'p',{className:'ff-fit-hint',text:zh?
    '战力未计入所有触发效果。每件装备只能有一种刻印，取下可恢复副词缀。':
    'Power omits some triggered effects. One imprint per part. Removing it restores the affix.'}));
  for (const c of quote.changes) {
    const title=t(lang,c.slot)+' · '+(c.from?shortName(lang,c.from):zh?'无':'None')+' → '+
      (c.to?shortName(lang,c.to):zh?'无':'None');
    const prefix=!c.to?(zh?'恢复 ':'Restore '):!c.from?(zh?'暂停 ':'Suspend '):(zh?'仍暂停 ':'Still off ');
    box.append(h(doc,'div',{className:'ff-engrave-change'},[
      catalogIcon(doc,c.slot,32),h(doc,'span',{},[
        h(doc,'b',{text:title}),h(doc,'small',{text:prefix+formatSubAffix(c.subAffix,lang)}),
      ]),
      !c.worn?h(doc,'small',{text:zh?'背包':'Bag'}):null,
    ]));
  }
  if (quote.impacts.length) {
    box.append(h(doc,'p',{className:'ff-fit-hint',text:zh?'下列套装共用这些部件，会同步改变。':'These saved loadouts share your parts and will change too.'}));
    for (const impact of quote.impacts) {
      box.append(h(doc,'div',{className:'ff-engrave-impact','data-testid':'imprint-impact-'+impact.id},[
        h(doc,'b',{text:DOCTRINES[impact.id].name[lang]}),
        h(doc,'span',{text:impact.before.toLocaleString('en-US')+' → '+impact.after.toLocaleString('en-US')}),
      ]));
    }
  }
  return box;
}

// The last exact quote lives only in this page. A reload keeps applied marks,
// which can always be removed free of charge, even from reserve parts.
export function openImprints(ctx,trigger,initialId) {
  const {doc,profile,lang,api}=ctx;
  const zh=lang==='zh';
  let view=getImprintView(profile);
  if (!view.unlocked && !view.used) return;
  const first=view.patterns.find(p=>p.id===initialId)
    || view.patterns.find(p=>p.active4)
    || view.patterns.find(p=>p.active2)
    || view.patterns.find(p=>p.basic && p.id===routeSets[profile.doctrines?.active])
    || view.patterns.find(p=>p.basic);
  const panel=openPanel(ctx,{id:'engraving',trigger,title:zh?'刻印共鸣':'Resonance',
    subtitle:zh?'免费改刻或取下 · 下局生效':'Free to change · Next battle'});
  const {body,foot,dialog}=panel;
  const error=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  let id=first?.id||null;
  const selected=new Set();
  let busy=false;
  let note='';
  function refresh(idToFocus) {
    selected.clear();
    view=getImprintView(profile);
    if (!id && !view.used) id=first?.id||view.patterns[0]?.id;
    draw(idToFocus);
  }
  function run(action,payload) {
    if (busy) return;
    busy=true;
    const result=profile===api.getProfile()?api.act(action,payload):{ok:false,reason:'staleGear'};
    busy=false;
    if (!result?.ok) {
      error.textContent=t(lang,result?.reason||'staleGear');
      if (action==='restoreImprint') undoByProfile.delete(profile);
      return;
    }
    if (result.undo) undoByProfile.set(profile,result.undo);
    else undoByProfile.delete(profile);
    ctx.rerender();
    note=action==='restoreImprint'?(zh?'已撤销，恢复原配置。':'Undone. Original configuration restored.')
      :id?(zh?'已刻印 '+result.count+' 件':'Engraved '+result.count+' parts')
      :(zh?'已取下 '+result.count+' 枚刻印':'Removed '+result.count+' imprints');
    refresh('engraving-close');
  }
  function review(quote) {
    if (!quote?.ok) return;
    body.replaceChildren(h(doc,'h3',{className:'ff-engrave-heading',text:
      id?(zh?'核对刻印 · ':'Confirm · ')+setName(lang,id):(zh?'核对取下的刻印':'Review removal')}),
      reviewEffects(ctx,quote));
    error.textContent='';
    const back=btn(ctx,{testid:'btn-imprint-back',label:zh?'调整':'Edit'});
    const confirm=btn(ctx,{testid:'btn-imprint-apply',className:'ff-confirm',primary:true,
      label:id?(zh?'确认刻印 '+quote.count+' 件':'Engrave '+quote.count)
        :(zh?'确认取下 '+quote.count+' 枚':'Remove '+quote.count)});
    confirm.addEventListener('click',()=>{
      if (confirm.disabled) return;
      confirm.disabled=true;
      run('applyImprint',{itemIds:quote.itemIds,setId:id,expected:quote});
    });
    back.addEventListener('click',()=>draw('btn-imprint-review'));
    foot.replaceChildren(error,back,confirm);
    body.scrollTop=0;
    back.focus?.({preventScroll:true});
  }
  function choose(next) {
    if (id!==next) {id=next; selected.clear(); note='';}
    draw('imprint-pattern-'+(id||'off'));
  }
  function draw(focusId) {
    const p=view.patterns.find(pattern=>pattern.id===id);
    const removing=!p;
    const accent=PATTERN_ART[id]?.accent||'#e0d1b7';
    dialog.style.setProperty('--route',accent);
    dialog.setAttribute('data-pattern',id||'off');
    body.replaceChildren();
    error.textContent='';
    const tabs=h(doc,'div',{className:'ff-engrave-tabs',role:'group','aria-label':zh?'选择刻印':'Choose imprint'});
    for (const option of view.patterns) {
      const art=PATTERN_ART[option.id];
      const active=option.active4?4:option.active2?2:0;
      const value=option.basic || active
        ? (active?'✓ ':'')+(zh?option.count+' 件':option.count+' pcs')
        : (zh?'第 '+option.stage+' 关':'Stage '+option.stage);
      const row=btn(ctx,{className:'ff-engrave-tab',style:'--mark:'+art.accent,
        testid:'imprint-pattern-'+option.id,pressed:id===option.id,
        'aria-label':option.name[lang]+' · '+value},[
        catalogIcon(doc,art.icon,24),
        h(doc,'span',{},[h(doc,'b',{text:zh?option.name.zh:art.short}),h(doc,'small',{text:value})]),
      ]);
      tabs.append(row);
      row.addEventListener('click',()=>choose(option.id));
    }
    body.append(tabs);
    const management=h(doc,'div',{className:'ff-engrave-manage'},[
      h(doc,'span',{text:(zh?'刻印占用 ':'Imprints ')+view.used+' / '+view.limit,'data-testid':'imprint-used'}),
    ]);
    if (view.used) {
      const remove=btn(ctx,{className:'m-mini-btn',testid:'imprint-pattern-off',pressed:removing,
        label:zh?'取下刻印':'Remove imprints'});
      remove.addEventListener('click',()=>choose(null));
      management.append(remove);
    }
    if (removing) {
      body.append(management,h(doc,'p',{className:'ff-fit-hint',text:zh?'选择要取下刻印的装备。原副词缀立即恢复，背包里的部件也可取下。'
        :'Choose engraved parts to restore their affixes. Include items in the bag if needed.'}));
    } else {
      const hint=advice[p.id][zh?0:1];
      body.append(h(doc,'section',{className:'ff-engrave-card'},[
        h(doc,'h3',{className:'ff-engrave-heading',text:p.name[lang]}),
        tierRow(ctx,p,2),tierRow(ctx,p,4),
        h(doc,'p',{text:hint}),
      ]));
      if (view.used) body.append(management);
    }

    const rows=new Map();
    let quote=null;
    const total=h(doc,'span',{className:'ff-fit-caption',role:'status','aria-live':'polite'});
    const next=btn(ctx,{testid:'btn-imprint-review',primary:true,className:'ff-confirm',disabled:true});
    next.addEventListener('click',()=>review(quote));

    function update() {
      quote=selected.size?previewImprint(profile,{setId:id,itemIds:[...selected]}):null;
      next.disabled=!quote?.ok;
      next.textContent=(zh?'查看变化':'Review')+(selected.size?' · '+selected.size:'');
      error.textContent=quote&&!quote.ok?t(lang,quote.reason):'';
      total.className='ff-fit-caption';
      if (!quote?.ok) {
        total.textContent=note || (removing?(zh?'选择要恢复的部件':'Select parts to restore')
          :p.basic?(zh?'可手动勾选，确认前不会变更':'Tap parts to try. Confirm to apply.')
          :(zh?'通关第 '+p.stage+' 关开放刻印':'Clear stage '+p.stage+' to unlock'));
        return;
      }
      const lost=lostTiers(quote.activeBefore,quote.activeAfter);
      const gained=lostTiers(quote.activeAfter,quote.activeBefore);
      const labels=list=>list.map(k=>shortName(lang,k.setId)+'×'+k.tier).join(' ');
      if (lost.length) total.className+=' is-loss';
      const msgs=[];
      if (lost.length) msgs.push((zh?'失去 ':'Lose ')+labels(lost));
      if (gained.length) msgs.push((zh?'激活 ':'Gain ')+labels(gained));
      total.textContent=msgs.join(' · ') || (zh?'共鸣档位不变':'No change in set bonuses');
    }
    const select=itemId=>{
      if (selected.has(itemId)) selected.delete(itemId);
      else selected.add(itemId);
      update();
      return selected.has(itemId);
    };
    function preview(ids) {
      selected.clear();
      ids.forEach(x=>selected.add(x));
      for (const [id,row] of rows) row.mark(selected.has(id));
      update();
      body.querySelector?.('.ff-engrave-parts')?.scrollIntoView?.({block:'nearest'});
    }
    if (removing || p.basic) {
      if (!removing) {
        const tries=h(doc,'div',{className:'ff-engrave-tries'});
        for (const tier of [2,4]) {
          const ids=suggestImprint(view,profile.doctrines?.active,id,tier);
          const active=p['active'+tier];
          const label=active?(zh?tier+' 件已激活':tier+' active')
            :tier===4 && !p.advanced?(zh?'4 件未解锁':'4 locked')
            :(zh?'试配 '+tier+' 件':'Try '+tier+' parts');
          const trial=btn(ctx,{testid:'btn-imprint-try-'+tier,label,disabled:!ids.length});
          trial.addEventListener('click',()=>preview(ids));
          tries.append(trial);
        }
        body.append(tries,h(doc,'p',{className:'ff-fit-hint',text:zh?
          '装备 2 或 4 件同款触发共鸣。史诗以上部件暂停一条副词缀，取下后恢复。':
          'Equip 2 or 4 matching parts. Each epic or better part gives up one affix until you remove the imprint.'}));
      }
      for (const worn of [true,false]) {
        const parts=view.parts.filter(part=>part.worn===worn && (removing?part.setId:worn));
        if (!parts.length) continue;
        const group=h(doc,'div',{className:'ff-engrave-parts'});
        for (const part of parts) {
          const row=partButton(ctx,p,removing,part,select);
          rows.set(part.itemId,row);
          row.mark(selected.has(part.itemId));
          group.append(row.node);
        }
        if (removing) body.append(h(doc,'h4',{text:worn?(zh?'已装备':'Equipped'):(zh?'背包':'In bag')}));
        body.append(group);
      }
      if (!removing && !view.parts.some(part=>part.worn && part.eligible)) {
        body.append(h(doc,'p',{className:'ff-salvage-warning',text:zh?'先在部件页穿戴未锁定、有副词缀的史诗或更高品质部件。':
          'Equip an unlocked epic or better part with a sub-affix in Parts first.'}));
      }
    }
    foot.replaceChildren(error,total);
    const undo=undoByProfile.get(profile);
    if (undo) {
      const revert=btn(ctx,{testid:'btn-imprint-undo',label:zh?'撤销上次':'Undo last'});
      revert.addEventListener('click',()=>run('restoreImprint',{undo}));
      foot.append(revert);
    } else {
      const done=btn(ctx,{testid:'btn-imprint-done',label:zh?'返回':'Back'});
      done.addEventListener('click',panel.close);
      foot.append(done);
    }
    if (removing || p.basic) foot.append(next);
    update();
    body.scrollTop=0;
    if (focusId) dialog.querySelector?.(`[data-testid="${focusId}"]`)?.focus?.({preventScroll:true});
  }
  draw();
  panel.show();
}

export function imprintButton(ctx) {
  const {doc,lang,profile}=ctx;
  if (!(profile.campaign?.highestCleared>=200)) return null;
  const b=btn(ctx,{className:'ff-imprint-entry',testid:'btn-imprint','aria-haspopup':'dialog'},[
    catalogIcon(doc,'electro_pierce',20),h(doc,'span',{text:lang==='zh'?'刻印共鸣':'Resonance'}),
  ]);
  b.addEventListener('click',()=>openImprints(ctx,b));
  return b;
}
