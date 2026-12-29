/** Three explicit loadout bookmarks. Changing a tactic never silently swaps
 * installed parts. Gem pages, builds and mods are read live from that tactic.
 */
import { GEAR_SLOTS } from '../shared.js';
import { getCard } from '../data/skills.js';
import { DOCTRINES, DOCTRINE_IDS } from '../systems/doctrines.js';
import { previewDoctrineLoadout } from '../systems/progression.js';
import { t } from '../i18n.js';
import { catalogIcon, navIcon } from './icons.js';
import { h, btn, openPanel } from './controls.js';
import { comparison, partInfo, rememberFit } from './loadouts.js';

const savedCount = (profile,id) => Object.values(profile.doctrines?.routes?.[id]?.gear || {}).filter(Boolean).length;
const triggerable = profile => profile.campaign?.highestCleared>0 || profile.doctrines?.debriefed;

function gearGrid(ctx, quote, record) {
  const {doc,profile,lang}=ctx;
  const zh=lang==='zh';
  const items=new Map(profile.gear.bag.map(item=>[item.id,item]));
  const list=h(doc,'div',{className:'ff-preset-grid','data-testid':'preset-items'});
  for (const slot of GEAR_SLOTS) {
    const item=items.get(record?.[slot]);
    const missing=!item && record?.[slot];
    const changed=quote.replacements.some(c=>c.slot===slot);
    const label=missing?(zh?'部件缺失':'Missing'):!item?(zh?'留空':'Empty')
      :t(lang,'rarity.'+item.rarity+'.gearName');
    list.append(h(doc,'div',{
      className:'ff-preset-slot'+(changed?' is-changed':'')+(missing?' is-missing':''),
    },[
      catalogIcon(doc,slot,30),
      h(doc,'div',{},[h(doc,'strong',{text:t(lang,slot)}),h(doc,'small',{text:label})]),
    ]));
  }
  return list;
}

function partDetails(ctx,quote,changeMode) {
  const {doc,profile,lang}=ctx;
  const zh=lang==='zh';
  const route=DOCTRINES[quote.id];
  const items=new Map(profile.gear.bag.map(item=>[item.id,item]));
  const details=h(doc,'details',{className:'ff-preset-detail','data-testid':'preset-detail'});
  const left=changeMode?quote.saved:quote.equipped;
  const right=changeMode?quote.equipped:quote.saved;
  const slots=GEAR_SLOTS.filter(slot=>left?.[slot]!==right?.[slot]);
  if (!slots.length) return null;
  const label=changeMode?(zh?'已存 → 当前':'Saved → Equipped'):(zh?'当前 → 套用后':'Equipped → New');
  details.append(h(doc,'summary',{text:label}));
  for (const slot of slots) {
    const from=items.get(left?.[slot]);
    const to=items.get(right?.[slot]);
    const row=h(doc,'div',{className:'ff-preset-swap'},[
      h(doc,'strong',{text:t(lang,slot)}),
      h(doc,'div',{className:'ff-swap-compare'},[
        partInfo(ctx,from,route),
        h(doc,'span',{'aria-hidden':'true',text:'→'}),
        !changeMode && !to
          ? h(doc,'span',{text:zh?'保留当前件':'Keep current'})
          : partInfo(ctx,to,route),
      ]),
    ]);
    details.append(row);
  }
  return details;
}

function planDetail(ctx,quote) {
  const {doc,lang,profile}=ctx;
  const zh=lang==='zh';
  const plan=getCard(quote.target);
  const route=DOCTRINES[quote.id];
  const picked=(quote.after.doctrine?.picks||[]).map((n,i)=>route.nodes[i]?.[n]?.name[lang]).filter(Boolean);
  const page=quote.linkedPage===null?(zh?'沿用当前宝石页':'Keep gem page')
    :(zh?'宝石页 ':'Gem page ')+(quote.page+1);
  const count=Object.values(profile.gems.pages[quote.page].sockets).flat().filter(Boolean).length;
  const target=plan?.name?.[lang]||(zh?'自由选卡':'Free draft');
  return h(doc,'section',{className:'ff-preset-plan'},[
    h(doc,'strong',{text:route.name[lang]+' · '+page+(zh?' · '+count+' 颗':' · '+count+' gems'),'data-testid':'preset-page'}),
    h(doc,'p',{text:route.description[lang]}),
    picked.length?h(doc,'p',{text:picked.join(' · ')}):null,
    h(doc,'div',{'data-testid':'preset-target'},[
      plan?.skillId ? catalogIcon(doc,plan.skillId,20) : navIcon(doc,'skills',17),
      h(doc,'span',{text:(zh?'构筑目标 · ':'Build · ')+target}),
    ]),
  ]);
}

export function openPresets(ctx,trigger,onChange,initialId,recallOnly=false) {
  const {doc,lang,profile,api}=ctx;
  if (!triggerable(profile)) return;
  const zh=lang==='zh';
  let selected=initialId||profile.doctrines?.active||DOCTRINE_IDS[0];
  const panel=openPanel(ctx,{id:'loadouts',trigger,title:zh?'战术套装':'Loadouts',
    subtitle:zh?'免费切换 · 下局生效':'Free switch · Next battle'});
  const tabs=h(doc,'div',{className:'ff-plan-tabs ff-preset-tabs',role:'group',
    'aria-label':zh?'选择战术套装':'Choose loadout'});
  const controls=[];
  const status=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  if (!recallOnly) {
    for (const id of DOCTRINE_IDS) {
      const route=DOCTRINES[id];
      const b=btn(ctx,{className:'ff-plan-tab',testid:'preset-'+id,'data-route':id},[
        catalogIcon(doc,route.icon,26),
        h(doc,'span',{},[
          h(doc,'strong',{text:route.name[lang]}),
          h(doc,'small',{text:savedCount(profile,id)?(zh?'已保存':'Saved'):(zh?'未保存':'Empty')}),
        ]),
      ]);
      b.addEventListener('click',()=>{selected=id;draw();});
      tabs.append(b);
      controls.push(b);
    }
    panel.header.after(tabs);
  }
  let busy=false;
  function change(action,quote) {
    if (busy) return;
    busy=true;
    const result=profile===api.getProfile()
      ? api.act(action,{id:quote.id,expected:quote}) : {ok:false,reason:'staleGear'};
    if (!result.ok) {
      status.textContent=t(lang,result.reason);
      busy=false;
      return;
    }
    if (action==='applyDoctrineLoadout') rememberFit(profile,result.undo);
    panel.close();
    onChange(action,result);
  }
  function draw(mode='preview',expected=null) {
    const quote=expected||previewDoctrineLoadout(profile,{id:selected});
    const body=panel.body;
    const foot=panel.foot;
    panel.dialog.setAttribute('data-route',selected);
    controls.forEach((b,i)=>{b.setAttribute('aria-pressed',String(DOCTRINE_IDS[i]===selected));});
    body.replaceChildren();
    panel.foot.replaceChildren(status);
    status.textContent='';
    if (!quote?.ok) {status.textContent=t(lang,quote?.reason||'invalidProfile'); return;}
    const route=DOCTRINES[selected];
    const save=mode==='save';
    if (mode!=='preview') {
      const title=save?(zh?'将当前部件存到「'+route.name.zh+'」？':'Save equipped parts to '+route.name.en+'?')
        :(zh?'删除「'+route.name.zh+'」套装？':'Delete '+route.name.en+' loadout?');
      body.append(h(doc,'strong',{className:'ff-preset-question',text:title}),
        gearGrid(ctx,quote,save?quote.equipped:quote.saved));
      const caption=save
        ? (zh?'仅记录部件，不切换战术。再次套用会读取该路线最新的改装、宝石页和构筑目标。'
             :'Saves only parts. Your active tactic stays the same. Equipping later uses the latest mods, gem page and build for this tactic.')
        : (zh?'只删除这条套装记录。部件、装备状态和改装选择均会保留。'
             :'Only this bookmark is removed. You keep your parts, equipment and mods.');
      body.append(h(doc,'p',{className:'ff-fit-hint',text:caption}));
      if (save && quote.hasSaved) {
        body.append(h(doc,'p',{className:'ff-salvage-warning',text:zh
          ?'将替换已保存的部件，未在其他套装使用的旧件会失去套装保护。'
          :'Replaces the saved items. Parts outside other sets lose loadout protection.'}));
        const rows=partDetails(ctx,quote,true);
        if (rows) { rows.open=true;body.append(rows); }
      }
      const back=btn(ctx,{testid:'btn-preset-back',label:t(lang,'cancel')});
      back.addEventListener('click',()=>draw());
      const commit=btn(ctx,{testid:'btn-preset-confirm',primary:save,className:save?'ff-confirm':'btn-danger',
        label:save?(zh?'确认保存':'Save parts'):(zh?'确认删除':'Delete')});
      commit.addEventListener('click',()=>change(save?'saveDoctrineLoadout':'deleteDoctrineLoadout',quote));
      foot.append(back,commit);
      body.scrollTop=0;
      back.focus?.({preventScroll:true});
      return;
    }
    const swapSummary = quote.gearChanged
      ? (zh?'更换 '+quote.gearChanged+' 件':'Swap '+quote.gearChanged+' parts')
      : (zh?'保留当前部件':'Keep equipped parts');
    const gain = quote.powerGain ? ' · '+(zh?'战力 ':'PWR ')+(quote.powerGain>0?'+':'')+
      quote.powerGain.toLocaleString('en-US') : '';
    const heading=quote.hasSaved
      ?(quote.applied?(zh?'已套用 · 下局生效':'Applied · Next battle'):swapSummary+gain)
      :(zh?'当前穿戴 · 尚未保存':'Worn now · Not saved');
    body.append(h(doc,'strong',{className:'ff-preset-info',text:heading,'data-testid':'preset-state'}),
      gearGrid(ctx,quote,quote.saved||quote.equipped));
    if (quote.missingSlots.length || quote.emptySlots.length) {
      const keep=quote.missingSlots.concat(quote.emptySlots).map(slot=>t(lang,slot)).join(' · ');
      body.append(h(doc,'p',{className:'ff-salvage-warning',text:zh?'缺件或留空，保留当前 '+keep:'Missing or empty. Keep current '+keep}));
    }
    body.append(planDetail(ctx,quote));
    if (quote.hasSaved) {
      if (!quote.applied) body.append(comparison(ctx,quote));
      const rows=partDetails(ctx,quote,false);
      if (rows) body.append(rows);
      if (!recallOnly) {
        const remove=btn(ctx,{testid:'btn-preset-remove',className:'ff-preset-remove',
          label:zh?'删除此套装记录':'Delete saved loadout'});
        remove.addEventListener('click',()=>draw('delete',quote));
        body.append(remove);
      }
    } else {
      body.append(h(doc,'p',{className:'ff-fit-hint',text:zh
        ?'每种战术可保存一套部件。已存部件会受到分解保护。之后从战术手册就能切回整套。'
        :'Save one set per tactic. Saved items are protected from salvage. Recall the set from Tactics.'}));
    }
    if (!recallOnly && quote.canSave && quote.changesSaved) {
      const record=btn(ctx,{testid:'btn-preset-save',primary:!quote.hasSaved,
        label:quote.hasSaved?(zh?'用当前件更新':'Replace set'):(zh?'保存当前件':'Save worn parts')});
      record.addEventListener('click',()=>draw('save',quote));
      foot.append(record);
    }
    if (quote.hasSaved && !quote.applied) {
      const apply=btn(ctx,{testid:'btn-preset-equip',primary:true,className:'ff-confirm',
        label:zh?'套用 · '+route.name.zh:'Equip '+route.name.en});
      apply.addEventListener('click',()=>change('applyDoctrineLoadout',quote));
      foot.append(apply);
    } else if (quote.applied || !quote.canSave) {
      const done=btn(ctx,{testid:'btn-preset-done',label:zh?'完成':'Done'});
      done.addEventListener('click',panel.close);
      foot.append(done);
    }
    body.scrollTop=0;
  }
  draw();
  panel.show();
}

export function presetButton(ctx,notify) {
  const {profile,doc,lang}=ctx;
  if (!triggerable(profile)) return null;
  const zh=lang==='zh';
  const count=DOCTRINE_IDS.filter(id=>savedCount(profile,id)).length;
  const b=btn(ctx,{testid:'btn-presets',className:'ff-preset-entry','aria-haspopup':'dialog'},[
    navIcon(doc,'armory',22),
    h(doc,'strong',{text:zh?'战术套装':'Loadouts'}),
    h(doc,'span',{text:count?(zh?'已存 ':'Saved ')+count+'/3':zh?'保存当前部件':'Save current set'}),
    h(doc,'b',{'aria-hidden':true,text:'›'}),
  ]);
  b.addEventListener('click',()=>openPresets(ctx,b,(action,result)=>{
    ctx.rerender();
    const text=action==='saveDoctrineLoadout'?'presetSaved':action==='deleteDoctrineLoadout'?'presetDeleted':'presetApplied';
    notify('ok',text,undefined,{powerDelta:result.powerGain});
  }));
  return b;
}
