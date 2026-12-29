/** A short, inspectable shopping list for the next deployment. */
import {GEAR_SLOT_INFO, WALL_SKILLS} from '../data/meta-catalog.js';
import {SKILLS,getSkillMetaMultiplier,getSkillMilestones} from '../data/skills.js';
import {DOCTRINES} from '../systems/doctrines.js';
import {REFIT_POLICIES,REFIT_SHARES,previewRefit} from '../systems/refit.js';
import {formatNum,t} from '../i18n.js';
import {catalogIcon,currencyIcon,navIcon} from './icons.js';
import {expense} from './training.js';
import {h,btn,openPanel} from './controls.js';

const focusNames={
  balanced:['均衡','Balance'],gun:['主炮','Guns'],wall:['城防','Wall'],research:['研究','Skills'],
};
const focusHints={
  balanced:['先主炮与城墙，再补低级部件和推荐技能。','Gun and wall first, then low-level parts and suggested skills.'],
  gun:['升级主炮与火力部件。保留城墙材料。','Research the gun and improve offensive parts. Keeps wall materials.'],
  wall:['加固城墙和护盾架，兼顾一个控制技能。','Reinforce the wall and gunshield. Train one control skill.'],
  research:['先研究构筑目标和关卡推荐，再补电机、主炮与其余已解锁技能。','Your build and suggested skills first, then the motor, gun and other unlocked skills.'],
};
const fmt=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:2});
const title=(lang,row)=>row.kind==='wall'?(lang==='zh'?'城墙防线':'Bastion')
  : row.kind==='skill'?SKILLS[row.id].name[lang]:GEAR_SLOT_INFO[row.id].name[lang];

function line(ctx,row) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const node=h(doc,'div',{className:'ff-refit-item','data-training':row.id},[
    row.kind==='wall'?navIcon(doc,'shield',26):catalogIcon(doc,row.id,26),
    h(doc,'strong',{text:title(lang,row)}),h(doc,'b',{text:'Lv.'+row.from+' → '+row.to}),
  ]);
  const extras=[];
  if (row.kind==='skill') {
    const m=lv=>'×'+fmt(getSkillMetaMultiplier(row.id,lv));
    extras.push((zh?'伤害 ':'DMG ')+m(row.from)+' → '+m(row.to));
    for(const sk of getSkillMilestones(row.id)) {
      if (row.unlocks.includes(sk.level)) extras.push(sk.name[lang]);
    }
  }
  if (row.kind==='wall') {
    for(const sk of WALL_SKILLS) {
      if (row.unlocks.includes(sk.unlockLevel)) extras.push(sk.name[lang]);
    }
  }
  if (row.kind==='gear') extras.push(GEAR_SLOT_INFO[row.id].specialtyLabel[lang]);
  if (extras.length) node.append(h(doc,'small',{text:extras.join(' · ')}));
  return node;
}

function projections(ctx,offer) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const fields=[
    ['baseAtk','攻击','ATK'],['wallMaxHp','墙血','Wall HP'],['wallFlatDr','每击减伤','Armor'],
    ['wallPctDr','减伤','DR',100],['gunDmgPct','主炮伤害','Gun DMG',100],
    ['gunMagBonus','弹匣','Magazine'],['critChance','暴击率','Crit rate',100],
    ['critDamage','暴击伤害','Crit DMG',100],['cdr','冷却缩减','CDR',100],
    ['eliteBossDmgPct','精英伤害','Elite DMG',100],
  ];
  const list=h(doc,'div',{className:'ff-refit-benefits','data-testid':'refit-benefits'});
  for(const [key,cn,en,factor=1] of fields) {
    const diff=(offer.after[key]-offer.before[key])*factor;
    if (!Number.isFinite(diff)||Math.abs(diff)<.001) continue;
    list.append(h(doc,'span',{text:(zh?cn:en)+' +'+fmt(diff)+(factor===1?'':'%')}));
  }
  return list;
}

function shortages(ctx,quote) {
  const {doc,lang,profile}=ctx;
  const zh=lang==='zh';
  const box=h(doc,'section',{className:'ff-refit-short','data-testid':'refit-blocked'},[
    h(doc,'strong',{text:t(lang,quote.reason)}),
  ]);
  for(const item of (quote.next||[]).slice(0,3)) {
    const missing=Object.entries(item.cost).map(([key,n])=>{
      const owed=n-profile.currencies[key];
      return owed>0?t(lang,'currency.'+key)+' ×'+fmt(owed):null;
    }).filter(Boolean);
    const info=missing.length?(zh?'还差 ':'Need ')+missing.join(' · ')
      :(zh?'需要 '+fmt(item.cost.coins)+' 金币':fmt(item.cost.coins)+' coins needed');
    box.append(h(doc,'p',{text:title(lang,item)+' Lv.'+item.level+' · '+info}));
  }
  return box;
}

export function openRefit(ctx,trigger,stage,{onApplied,manual}) {
  const {doc,lang,profile,api}=ctx;
  const zh=lang==='zh';
  const name=DOCTRINES[profile.doctrines?.active]?.name[lang] || (zh?'基础':'Standard');
  const next=zh?'第 '+stage+' 关':'Stage '+stage;
  const panel=openPanel(ctx,{id:'refit-plan',trigger,title:zh?'整备计划':'Upgrade plan',subtitle:next+' · '+name});
  const policies=h(doc,'div',{className:'ff-refit-policy',role:'group','aria-label':zh?'强化方向':'Priority'});
  const budgets=h(doc,'div',{className:'ff-refit-share',role:'group','aria-label':zh?'金币预算':'Coin budget'},[
    h(doc,'span',{},[currencyIcon(doc,'coins',17),zh?'金币预算':'Coin budget']),
  ]);
  const detail=h(doc,'section',{className:'ff-refit-report','data-testid':'refit-report'});
  const summary=h(doc,'div',{className:'ff-fit-caption','aria-live':'polite','data-testid':'refit-summary'});
  const message=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  const confirm=btn(ctx,{testid:'btn-refit-apply',className:'ff-confirm',primary:true});
  const cancel=btn(ctx,{testid:'btn-refit-cancel',label:t(lang,'cancel')});
  const focusBtns={},shareBtns={};
  const damaged=ctx.run?.phase==='defeat' || (ctx.run?.settlement?.stars===1);
  const offers=new Map();
  const proposal=(focus,share)=>{
    const key=focus+'-'+share;
    if (!offers.has(key)) offers.set(key,previewRefit(profile,{stage,focus,share}));
    return offers.get(key);
  };
  let focus=damaged&&proposal('wall',50).ok?'wall':'balanced';
  let share=50;
  let offer=null;
  function draw() {
    offer=proposal(focus,share);
    for(const [id,b] of Object.entries(focusBtns)) {
      b.setAttribute('aria-pressed',String(focus===id));
      b.classList.toggle('is-short',!proposal(id,share).ok);
    }
    for(const [n,b] of Object.entries(shareBtns)) b.setAttribute('aria-pressed',String(Number(n)===share));
    detail.replaceChildren(h(doc,'p',{className:'ff-fit-hint',text:focusHints[focus][zh?0:1]}));
    confirm.disabled=!offer.ok;
    confirm.textContent=zh?'确认强化':'Upgrade';
    if (!offer.ok) {
      detail.append(shortages(ctx,offer));
      summary.textContent=zh?'本次不扣费':'No charge';
      return;
    }
    const payable=Object.fromEntries(Object.entries(offer.cost).filter(([,n])=>n>0));
    const label=zh?'合计提升 '+offer.levels+' 级':'+'+offer.levels+' levels in total';
    detail.append(projections(ctx,offer),expense(ctx,payable),
      h(doc,'div',{className:'ff-refit-list'},[
        h(doc,'strong',{text:label}),...offer.changes.map(item=>line(ctx,item)),
      ]));
    const amount=fmt(offer.cost.coins);
    const gain=formatNum(offer.powerGain,lang);
    summary.textContent=zh?'消耗 '+amount+' 金币及所列材料 · 战力 +'+gain:
      amount+' coins + listed materials · PWR +'+gain;
  }
  for(const key of REFIT_POLICIES) {
    const b=btn(ctx,{testid:'refit-'+key,label:focusNames[key][zh?0:1]});
    b.addEventListener('click',()=>{focus=key;draw();});
    focusBtns[key]=b;
    policies.append(b);
  }
  for(const n of REFIT_SHARES) {
    const b=btn(ctx,{testid:'refit-'+n,label:n+'%'});
    b.addEventListener('click',()=>{share=n;draw();});
    shareBtns[n]=b;
    budgets.append(b);
  }
  cancel.addEventListener('click',panel.close);
  confirm.addEventListener('click',()=>{
    if (!offer?.ok || confirm.disabled) return;
    confirm.disabled=true;
    const result=api.getProfile()===profile
      ?api.act('applyRefit',{focus,stage,share,expected:offer})
      :{ok:false,reason:'staleTraining'};
    if (!result?.ok) {message.textContent=t(lang,result.reason||'staleTraining');return;}
    panel.close();
    onApplied(result);
  });
  panel.body.append(policies,budgets,detail,
    h(doc,'p',{className:'ff-fit-hint',text:zh
      ? '按正常强化价格结算，确认后无法撤销。下次开战生效。不会更换部件或宝石。'
      : 'Uses regular prices. Upgrades are permanent and apply next battle. Your loadout stays equipped.'}));
  if (manual) {
    const b=btn(ctx,{testid:'btn-refit-manual',label:zh?'前往部件页自行强化':'Manage parts individually',className:'m-full-btn'});
    b.addEventListener('click',()=>{panel.close();manual();});
    panel.body.append(b);
  }
  panel.foot.append(message,summary,cancel,confirm);
  draw();
  panel.show();
}
