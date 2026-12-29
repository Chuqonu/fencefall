/** Shared review panels. A preview never spends resources, changes equipment
 * or mutates the active fight. The controller rechecks the displayed quote.
 */
import {GEAR_SLOTS} from '../shared.js';
import {
  GEAR_SLOT_INFO, GEAR_SLOT_MAX_LEVEL, WALL_SKILLS, getBastionStats, getBastionUpgradeCost,
  getSkillUpgradeCost, getSlotReinforceCost, getSlotReinforceBonus,
} from '../data/meta-catalog.js';
import {SKILLS, getSkillMetaMultiplier, getSkillMilestones} from '../data/skills.js';
import {DOCTRINES} from '../systems/doctrines.js';
import {computeMetaStats, getTargetWashOptions, previewTraining} from '../systems/progression.js';
import {formatGemEffect, t} from '../i18n.js';
import {catalogIcon, currencyIcon, gemShapeIcon, navIcon} from './icons.js';
import {h, btn, openPanel} from './controls.js';
import {gemKeepIds} from './gem-fit.js';
import {remainingCopies} from './wash.js';

const number = n => Number(n).toLocaleString('en-US', {maximumFractionDigits:2});
const delta = (after,before) => (after >= before ? '+' : '') + number(after - before);
const labelFor = (kind,id,lang) => {
  if (kind==='wall') return lang==='zh'?'城墙防线':'Bastion';
  if (kind==='skill') return SKILLS[id].name[lang];
  if (kind==='squad') return lang==='zh'?'全套部件':'All parts';
  return GEAR_SLOT_INFO[id].name[lang];
};
const titleFor = (kind,lang) => {
  const zh = lang==='zh';
  if (kind==='squad') return zh?'均衡强化':'Balance parts';
  if (kind==='gear') return zh?'批量强化':'Reinforce part';
  if (kind==='wall') return zh?'批量加固':'Fortify wall';
  return zh?'批量研究':'Research levels';
};

export function expense(ctx, cost) {
  const {doc,lang,profile} = ctx;
  const zh = lang==='zh';
  const list=h(doc,'div',{className:'ff-expense','data-testid':'training-cost'},[
    h(doc,'div',{className:'ff-expense-row is-head'},[
      h(doc,'span',{text:zh?'资源':'Resource'}),
      h(doc,'span',{text:zh?'消耗':'Cost'}),
      h(doc,'span',{text:zh?'剩余':'Balance'}),
    ]),
  ]);
  for (const [key,amount] of Object.entries(cost)) {
    const left = profile.currencies[key] - amount;
    list.append(h(doc,'div',{className:'ff-expense-row' + (left < 0 ? ' is-low' : ''),'data-cost':key},[
      h(doc,'span',{},[currencyIcon(doc,key,16),t(lang,'currency.'+key)]),
      h(doc,'strong',{'data-amount':amount,text:number(amount)}),
      h(doc,'span',{text:left < 0 ? (zh?'差 ':'Short ') + number(-left) : number(left)}),
    ]));
  }
  return list;
}

function milestoneList(ctx, items) {
  const {doc,lang}=ctx;
  if (!items.length) return null;
  return h(doc,'div',{className:'ff-preview-milestones'},items.map(item =>
    h(doc,'div',{},[
      h(doc,'strong',{text:'Lv.' + (item.unlockLevel ?? item.level) + ' · ' + item.name[lang]}),
      h(doc,'span',{text:item.desc[lang]}),
    ])));
}

function firstCost(profile,kind,id) {
  if (kind==='wall') return getBastionUpgradeCost(profile.bastion.level);
  if (kind==='skill') return getSkillUpgradeCost(id,profile.skills[id]);
  const levels = profile.gear.slotLevels;
  return getSlotReinforceCost(kind==='gear' ? levels[id] : Math.min(...GEAR_SLOTS.map(k=>levels[k])));
}

function trainingGains(ctx, quote) {
  const {doc,lang,profile}=ctx;
  const {kind,id,from,to,slots}=quote;
  const zh=lang==='zh';
  const card=h(doc,'div',{className:'ff-train-gains'});
  const gains=h(doc,'div',{className:'ff-train-stats'});
  const gain=(text,value)=>gains.append(h(doc,'span',{},[text + ' ', h(doc,'strong',{text:value})]));
  if (kind==='gear'||kind==='squad') {
    const levels={...profile.gear.slotLevels};
    for (const [key,slot] of Object.entries(slots)) levels[key]=slot.to;
    const after = computeMetaStats({...profile,gear:{...profile.gear,slotLevels:levels}});
    const before=ctx.metaStats;
    gain(zh?'攻击':'ATK',delta(after.baseAtk,before.baseAtk));
    if (after.wallMaxHp!==before.wallMaxHp) gain(zh?'墙血':'Wall HP',delta(after.wallMaxHp,before.wallMaxHp));
    card.append(h(doc,'div',{className:'ff-train-slots'},Object.entries(slots).map(([key,s])=>{
      const info=GEAR_SLOT_INFO[key];
      const old=getSlotReinforceBonus(key,s.from), next=getSlotReinforceBonus(key,s.to);
      const value=(next[info.specialtyStat]-old[info.specialtyStat])*(info.specialtyUnit==='flat'?1:100);
      const ammo=next.gunMagBonus-old.gunMagBonus;
      const text=s.count>0
        ? info.specialtyLabel[lang] + ' +' + number(value) + (info.specialtyUnit==='flat'?'':'%')
        : (zh?'不变':'No change');
      return h(doc,'div',{className:'ff-train-slot'},[
        catalogIcon(doc,key,26),
        h(doc,'div',{},[
          h(doc,'strong',{text:info.name[lang]}),
          h(doc,'small',{text}),
          ammo ? h(doc,'small',{text:(zh?'弹匣 +':'Magazine +')+ammo}) : null,
        ]),
        h(doc,'span',{text:s.count ? s.from+' → '+s.to : 'Lv.'+s.from}),
      ]);
    })));
  } else if (kind==='wall') {
    const before=getBastionStats(from), after=getBastionStats(to);
    gain(zh?'墙血':'Wall HP',delta(after.wallHpBonus,before.wallHpBonus));
    gain(zh?'每击减伤':'Armor',delta(after.flatDr,before.flatDr));
    if (after.pctDr>before.pctDr) gain(zh?'额外减伤':'Damage reduction',delta(after.pctDr*100,before.pctDr*100)+'%');
    const items=milestoneList(ctx,WALL_SKILLS.filter(sk=>quote.newSkills.includes(sk.id)));
    if (items) card.append(items);
  } else {
    const multiplier=lv=>'×'+number(getSkillMetaMultiplier(id,lv));
    gain(zh?'技能倍率':'DMG',multiplier(from)+' → '+multiplier(to));
    gain(zh?'全局暴伤':'Global crit DMG','+'+quote.count*2+'%');
    const items=milestoneList(ctx,getSkillMilestones(id).filter(m=>m.level>from&&m.level<=to));
    if (items) card.append(items);
  }
  card.append(gains);
  return card;
}

function openTraining(ctx,kind,id,trigger,onDone) {
  const {doc,lang,profile}=ctx;
  const zh=lang==='zh';
  const squad=kind==='squad';
  const panel=openPanel(ctx,{id:'training',trigger,title:titleFor(kind,lang),subtitle:labelFor(kind,id,lang)});
  const form=h(doc,'div',{className:'ff-train-amount',role:'group','aria-label':zh?'计划提升等级':'Planned levels'});
  const report=h(doc,'section',{'aria-live':'polite','data-testid':'training-preview'});
  const error=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  const apply=btn(ctx,{testid:'btn-train-apply',className:'ff-confirm',primary:true});
  const back=btn(ctx,{testid:'btn-train-cancel',label:zh?'取消':'Cancel'});
  back.addEventListener('click',panel.close);
  panel.foot.append(back,apply);
  let pending;
  const amounts=[1,5,10,GEAR_SLOT_MAX_LEVEL];
  const render = count=>{
    const quote=previewTraining(profile,{kind,id,count});
    pending={kind,id,count,expected:quote};
    for (const child of form.children) child.setAttribute('aria-pressed', String(Number(child.getAttribute('data-count'))===count));
    report.replaceChildren();
    error.textContent='';
    apply.disabled=!quote.ok;
    if (!quote.ok) {
      report.append(h(doc,'p',{className:'ff-train-limit',text:t(lang,quote.reason)}));
      if (quote.reason?.startsWith('insufficient')) {
        report.append(h(doc,'p',{text:zh?'升一级所需':'Cost for one level'}),expense(ctx,firstCost(profile,kind,id)));
      }
      apply.textContent=zh?'无法提升':'Unavailable';
      return;
    }
    const actual=squad
      ? (zh?'共强化 '+quote.count+' 级':quote.count+' total levels')
      : 'Lv.'+quote.from+' → Lv.'+quote.to;
    const total=count*(squad?GEAR_SLOTS.length:1);
    const limited=count!==GEAR_SLOT_MAX_LEVEL&&quote.count<total;
    report.append(h(doc,'div',{className:'ff-train-headline'},[
      h(doc,'strong',{text:actual}),
      h(doc,'span',{text:(zh?'战力 ':'Power ')+delta(quote.powerGain,0)}),
    ]));
    if (limited) report.append(h(doc,'p',{className:'ff-train-limit',text:zh
      ? '已按当前余额和等级上限调整，仅扣除下表所列资源。'
      : 'Limited by available resources or level cap. Only the listed costs apply.'}));
    report.append(expense(ctx,quote.cost),trainingGains(ctx,quote));
    apply.textContent=zh?'确认提升 '+quote.count+' 级':'Confirm +'+quote.count;
  };
  for (const count of amounts) {
    const value=count===GEAR_SLOT_MAX_LEVEL?(zh?'最大':'Max'):'+'+count;
    const b=btn(ctx,{testid:'train-'+count,'data-count':count,label:value});
    b.addEventListener('click',()=>render(count));
    form.append(b);
  }
  panel.body.append(form);
  if (squad) panel.body.append(h(doc,'p',{className:'ff-train-rule',text:zh
    ? '每件最多提升所选级数。先补低等级部件，强化上限为指挥官等级。'
    : 'Levels per part. Lowest parts first, capped at Commander level.'}));
  panel.body.append(report,error);
  apply.addEventListener('click',()=>{
    if (apply.disabled || !pending?.expected?.ok) return;
    apply.disabled=true;
    const result=ctx.api.act('applyTraining',pending);
    if (!result?.ok) {
      error.textContent=t(lang,result?.reason||'staleTraining');
      return;
    }
    panel.close();
    onDone(result);
  });
  render(5);
  panel.show();
}

export function trainingButton(ctx, kind, id, onDone, mode='wide') {
  const {lang,doc}=ctx;
  const zh=lang==='zh';
  const label=titleFor(kind,lang);
  const text=mode==='small'?(zh?'批量研究':'Research'):label;
  const b=btn(ctx,{
    testid:'btn-training-'+(id||kind),className:'ff-train-btn is-'+mode,
    'aria-haspopup':'dialog','aria-label':label+' · '+labelFor(kind,id,lang),
  },[mode==='small'?null:navIcon(doc,'bolt',16),h(doc,'span',{text})]);
  b.addEventListener('click',event=>{
    event.stopPropagation();
    openTraining(ctx,kind,id,b,onDone);
  });
  return b;
}

function washRequirement(opt,lang) {
  const track=DOCTRINES[opt.routeId].name[lang];
  if (opt.unlocked) return track;
  const progress=opt.earned+'/'+opt.required;
  if (lang==='zh') return track+(opt.frontier?' · 远征勋章 ':' · 勋章 ')+progress+(opt.frontier?'':' 或通关 200');
  return track+(opt.frontier?' · Frontier medals ':' · Medals ')+progress+(opt.frontier?'':' or clear 200');
}

export function openTargetWash(ctx,gem,trigger,onDone,focus=null) {
  const {doc,lang,profile}=ctx;
  const zh=lang==='zh';
  const quote=getTargetWashOptions(profile,gem.id,{keepIds:gemKeepIds(profile)});
  if (!quote.ok) { onDone(quote); return; }
  const affinity=profile.doctrines?.active;
  const priority=opt=>(opt.unlocked?4:0)+(opt.affordable?2:0)+(opt.routeId===affinity?1:0);
  const options=[...quote.options].sort((a,b)=>priority(b)-priority(a));
  const panel=openPanel(ctx,{id:'target-wash',trigger,
    title:zh?'定向洗练':'Gem refit',subtitle:t(lang,'rarity.'+gem.rarity+'.name')});
  const intro=h(doc,'div',{className:'ff-convert-gem'},[
    gemShapeIcon(doc,options[0].bucket,gem.rarity,42),
    h(doc,'div',{},[
      h(doc,'small',{text:zh?'当前词条':'Current affix'}),
      h(doc,'strong',{text:formatGemEffect(gem.affixId,gem.value,lang)}),
    ]),
  ]);
  const status=h(doc,'p',{role:'alert',className:'ff-plan-error'});
  const body=h(doc,'div',{className:'ff-target-options'});
  const review=h(doc,'div',{className:'ff-target-preview','aria-live':'polite'});
  const back=btn(ctx,{testid:'btn-target-back',label:zh?'返回':'Back'});
  const action=btn(ctx,{testid:'btn-target-confirm',className:'ff-confirm',primary:true});
  panel.foot.append(back,action);
  panel.body.append(intro,remainingCopies(ctx,options[0]),review,body,status);
  let chosen=null;
  const reset=()=>{
    chosen=null;
    body.hidden=false;
    review.replaceChildren(h(doc,'p',{className:'ff-train-rule',text:zh
      ? '选择同类、同品质的一个新词条。点选查看费用，确认后才会替换。'
      : 'Choose a new affix in the same category and rarity. Review the cost before replacing it.'}));
    status.textContent='';
    action.hidden=true;
    back.textContent=zh?'关闭':'Close';
    panel.body.scrollTop=0;
  };
  const select=opt=>{
    chosen=opt;
    body.hidden=true;
    back.textContent=zh?'重选':'Choose again';
    const name=formatGemEffect(opt.affixId,opt.value,lang);
    review.replaceChildren(h(doc,'div',{className:'ff-new-affix','data-testid':'new-affix'},[
      h(doc,'small',{text:washRequirement(opt,lang)}),
      h(doc,'strong',{text:name}),
    ]),expense(ctx,opt.cost),
    h(doc,'p',{className:'ff-wash-confirmation',text:zh
      ? '确认会永久替换原词条。保留宝石品质和类别，新宝石自动上锁。'
      : 'This replaces the current affix permanently. Rarity and category stay the same. The gem locks automatically.'}));
    if (!opt.unlocked||!opt.affordable) {
      review.append(h(doc,'p',{className:'ff-train-limit',text:opt.unlocked?t(lang,opt.reason):washRequirement(opt,lang)}));
    }
    action.textContent=zh?'确认替换':'Replace affix';
    action.disabled=!opt.unlocked||!opt.affordable;
    action.hidden=false;
    panel.body.scrollTop=0;
    back.focus?.({preventScroll:true});
  };
  for (const opt of options) {
    const name=formatGemEffect(opt.affixId,opt.value,lang);
    const row=btn(ctx,{testid:'target-'+opt.affixId,
      className:'ff-target-choice'+(opt.unlocked?'':' is-locked')},[
      catalogIcon(doc,DOCTRINES[opt.routeId].icon,26),
      h(doc,'span',{},[
        h(doc,'strong',{text:name}),
        h(doc,'small',{text:washRequirement(opt,lang)}),
      ]),
      opt.unlocked?h(doc,'b',{text:'›','aria-hidden':true}):navIcon(doc,'lock',14),
    ]);
    row.addEventListener('click',()=>select(opt));
    body.append(row);
  }
  back.addEventListener('click',()=>chosen?reset():panel.close());
  action.addEventListener('click',()=>{
    if (!chosen||action.disabled) return;
    action.disabled=true;
    const result=ctx.api.getProfile()===profile?ctx.api.act('applyTargetWash',{
      gemId:gem.id,affixId:chosen.affixId,expected:chosen,keepIds:gemKeepIds(profile),
    }):{ok:false,reason:'staleWash'};
    if (!result.ok) {
      status.textContent=t(lang,result.reason||'staleWash');
      return;
    }
    panel.close();
    onDone(result);
  });
  const start=focus&&options.find(row=>row.affixId===focus);
  if(start)select(start);else reset();
  panel.show();
}

export function targetWashButton(ctx,gem,onDone) {
  const {doc,lang,profile}=ctx;
  const info=getTargetWashOptions(profile,gem.id,{keepIds:gemKeepIds(profile)});
  if (!info.ok&&info.reason==='rarityTooLow') return null;
  const holder=h(doc,'div',{className:'ff-wash-area'});
  const b=btn(ctx,{testid:'btn-target-wash-'+gem.id,className:'ff-train-btn is-wide',
    disabled:!info.ok,'aria-haspopup':'dialog'},[
    navIcon(doc,'synergy',16),
    h(doc,'span',{text:lang==='zh'?'定向洗练 · 选择新词条':'Refit · Choose a new affix'}),
  ]);
  b.addEventListener('click',()=>openTargetWash(ctx,gem,b,onDone));
  holder.append(b);
  if (!info.ok) holder.append(h(doc,'small',{text:t(lang,info.reason)}));
  return holder;
}
