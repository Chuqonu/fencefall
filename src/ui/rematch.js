/** Voluntary chapter-finale missions. The board and dossier are read-only.
 * Confirming a mission is the only path which starts the alternate encounter.
 */
import {REMATCH_ITEMS,REMATCH_WAVES,isRematchUnlocked,getRematchSpec} from '../data/rematch.js';
import {getRematchView} from '../systems/progression.js';
import {getGemAffixValue,getGemBucketForAffix,RARITY_INDEX} from '../data/meta-catalog.js';
import {gemProgress} from '../systems/gem-goal.js';
import {getStageSpec} from '../data/expeditions.js';
import {t,formatGemEffect} from '../i18n.js';
import {confirmFullBag} from './gem-space.js';
import {btn,h,openPanel} from './controls.js';
import {catalogIcon,gemShapeIcon,navIcon} from './icons.js';

const stage=(lang,n)=>lang==='zh'?'第 '+n+' 关':'Stage '+n;
const stageIds=Array.from({length:20},(_,i)=>(i+1)*10);
const icons={ammo:'gun',tech:'electro_pierce',repair:'reinforced_armor'};
const colors={fixed:'#83d7ff',gate:'#ffc772',sweep:'#88e6d2',tag:'#f3a8bb',link:'#ceb0ff'};
const prize=(lang,r)=>t(lang,'rarity.'+r.rarity+'.name')+' · '+
  formatGemEffect(r.affixId,getGemAffixValue(r.affixId,r.rarity),lang);
const note=(doc,text,warn=false)=>h(doc,'p',{className:warn?'ff-salvage-warning':'ff-fit-hint',text});
const art=(doc,r,size=30)=>gemShapeIcon(doc,getGemBucketForAffix(r.affixId),r.rarity,size);
const awardText=(lang,item)=>{
  if(item.mastered)return lang==='zh'?'完美 · 奖励已领':'Mastered · Claimed';
  if(item.claimed)return lang==='zh'?'已领 · 可挑战完美':'Claimed · Try mastery';
  return prize(lang,item.reward);
};

export function missionSummary(profile) {
  const marks=profile?.campaign?.rematches||{};
  const cleared=stageIds.filter(n=>isRematchUnlocked(profile,n));
  const claimed=cleared.filter(n=>marks[n]&1).length;
  const mastered=cleared.filter(n=>marks[n]&2).length;
  const next=cleared.find(n=>!marks[n])||cleared.find(n=>marks[n]!==3)||cleared.at(-1);
  return {open:cleared.length,claimed,mastered,next};
}

// A free choice of the correct grade can use an unfulfilled pin at deployment.
// No proposal is stored here: if the player changes it, the dossier requotes.
export function findMissionReward(profile,affixId,minRarity) {
  if(!(profile?.campaign?.highestCleared>=10))return null;
  const target=gemProgress(profile);
  let fallback=null;
  for(const n of stageIds) {
    if(!isRematchUnlocked(profile,n)||profile.campaign.rematches?.[n])continue;
    const v=getRematchView(profile,n);
    if(RARITY_INDEX[v.rarity]<RARITY_INDEX[minRarity])continue;
    if(v.reward.affixId===affixId)return {...v,needsPin:false};
    if(!fallback&&v.tracked&&getGemAffixValue(affixId,v.rarity)!=null&&
        !(target?.affixId===affixId&&target.minRarity===minRarity&&!target.met))
      fallback={...v,needsPin:true};
  }
  return fallback;
}

function missionTitle(zh) {return zh?'旧城补给行动':'City supply runs';}
export function openMission(ctx,trigger,actions,n,onBack) {
  const {doc,lang,profile,api}=ctx;
  const zh=lang==='zh';
  const v=getRematchView(profile,n);
  if(!v)return;
  const spec=getStageSpec(n);
  const panel=openPanel(ctx,{id:'rematch-brief',trigger,title:v.title[lang],
    subtitle:stage(lang,n)+' · '+spec.shortName[lang]});
  const {body,foot}=panel;
  panel.dialog.style.setProperty('--route',colors[v.kind]);
  const head=h(doc,'div',{className:'ff-mission-goal','data-testid':'rematch-goal'},[
    h(doc,'b',{text:zh?'收取至少 3 份并通关':'Win with at least 3 pickups'}),
    h(doc,'span',{text:zh?'四次全收且三类齐全，记录完美。':'Mastery · All 4 pickups across all 3 types.'}),
    h(doc,'span',{text:n<30?(zh?'优先选「还缺」的种类。':'Look for Need to collect a new type.')
      :(zh?'左右换列才能收齐。「末次」是最后一次出现。'
      :'Switch sides to collect all types. LAST marks a final chance.')}),
  ]);
  const waves=h(doc,'div',{className:'ff-mission-waves'},[
    ...REMATCH_WAVES.map(w=>h(doc,'span',{text:(zh?'第 '+w+' 波':'Wave '+w)})),
  ]);
  const rewards=h(doc,'section',{className:'ff-mission-reward','data-testid':'rematch-prize'},[
    v.claimed?navIcon(doc,'shield',24):art(doc,v.reward,32),
    h(doc,'span',{},[
      h(doc,'small',{text:v.claimed?(zh?'本关记录':'Best result')
        :v.reward.matched?(zh?'本次追踪 · 首奖':'Pinned · First reward'):(zh?'首次达标 · 仅一次':'First success only')}),
      h(doc,'strong',{text:awardText(lang,v)}),
    ]),
  ]);
  body.append(head,rewards);
  if(!v.claimed&&v.tracked&&!v.reward.matched) {
    body.append(note(doc,zh?'出战前追踪一个尚未达标的词条，可替换首奖。目标须符合本关品质。'
      :'A matching unfulfilled gem goal can replace this prize at deployment. The grade must qualify.'));
  }
  body.append(waves,h(doc,'p',{className:'ff-mission-rule',text:v.rule[lang]}),
    note(doc,zh?'按住战场光带或小地图对应列，键盘可用 ← 和 →。启动超载可直接收取闪电标记的一份。'
      :'Hold a lit lane on the field or map. You can also hold ← or →. Overdrive collects the marked drop.'));
  for(const [id,item] of Object.entries(REMATCH_ITEMS))body.append(
    h(doc,'div',{className:'ff-mission-item is-'+id},[
      catalogIcon(doc,icons[id],27),h(doc,'b',{text:item.title[lang]}),h(doc,'span',{text:item.effect[lang]}),
    ]));
  body.append(note(doc,zh?'行动不推进主线。补给仅本局生效，再战仍有常规掉落。'
    :'Campaign progress stays put. Supplies last for this run. Replays still give regular drops.'));
  const back=btn(ctx,{testid:'btn-mission-back',label:onBack?(zh?'行动列表':'All runs'):(zh?'取消':'Cancel')});
  back.addEventListener('click',()=>{panel.close();onBack?.();});
  const go=btn(ctx,{testid:'btn-mission-start',primary:true,className:'ff-confirm',disabled:!v.unlocked,
    label:zh?'开始补给行动':'Start supply run'});
  const error=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  if(!v.unlocked)error.textContent=t(lang,'rematchLocked');
  go.addEventListener('click',()=>{
    if(go.disabled)return;
    const latest=api.getProfile()===profile&&getRematchView(profile,n);
    if(!latest?.unlocked||latest.claimed!==v.claimed||latest.reward.affixId!==v.reward.affixId||
        latest.freeSlots!==v.freeSlots||latest.convertedCoins!==v.convertedCoins) {
      error.textContent=zh?'背包或奖励已更新，请重新查看。':'Inventory or reward changed. Reopen this panel.';
      go.disabled=true;
      return;
    }
    go.disabled=true;
    panel.close();
    actions.deployMission(n);
  });
  confirmFullBag(ctx,panel,actions,'mission',v,go);
  foot.append(error,back,go);
  panel.show();
}

export function openMissionList(ctx,trigger,actions,selected) {
  const {doc,profile,lang}=ctx;
  const zh=lang==='zh';
  const totals=missionSummary(profile);
  const panel=openPanel(ctx,{id:'rematch-list',trigger,title:missionTitle(zh),
    subtitle:zh?'通关每章第 10 关后开放':'Unlock each run by clearing a chapter'});
  const name=(zh?'首奖 ':'Rewards ')+totals.claimed+'/20 · '+(zh?'完美 ':'Mastery ')+totals.mastered+'/20';
  const {body,foot}=panel;
  const row=h(doc,'div',{className:'ff-mission-pages',role:'group',
    'aria-label':zh?'选择关卡范围':'Stage group'});
  panel.header.after(row);
  const close=btn(ctx,{testid:'btn-mission-close',label:zh?'关闭':'Close'});
  close.addEventListener('click',panel.close);
  foot.append(h(doc,'small',{className:'ff-mission-totals',text:name}),close);
  const pick=n=>Math.floor((Math.max(10,n||10)-1)/40);
  function paint(i) {
    const first=stageIds[i*4];
    const spec=getRematchSpec(first);
    panel.dialog.style.setProperty('--route',colors[spec.kind]);
    for(const b of row.children)b.setAttribute('aria-pressed',String(b.getAttribute('data-set')===String(i)));
    body.replaceChildren(h(doc,'h3',{className:'ff-mission-group',text:spec.title[lang]}),note(doc,spec.rule[lang]));
    for(const n of stageIds.slice(i*4,i*4+4)) {
      const v=getRematchView(profile,n);
      const hint=!v.unlocked?(profile.campaign.highestCleared>=n
        ?(zh?'缺少本关记录，普通通关一次后开启':'No clear record. Replay the normal stage.')
        :(zh?'通关本关后开启':'Clear this stage first'))
        :awardText(lang,v);
      const reward=v.claimed?(v.mastered?'★':'✓'):v.reward.matched?(zh?'追踪':'Pinned'):v.tracked?'◆':'';
      const b=btn(ctx,{testid:'mission-stage-'+n,className:'ff-mission-row',
        disabled:!v.unlocked,'aria-haspopup':'dialog'},[
        art(doc,v.reward),h(doc,'span',{},[
          h(doc,'strong',{text:stage(lang,n)+' · '+getStageSpec(n).shortName[lang]}),
          h(doc,'small',{text:hint}),
        ]),h(doc,'b',{text:v.unlocked?reward+' ›':''}),
      ]);
      b.addEventListener('click',()=>{
        panel.close();
        openMission(ctx,trigger,actions,n,()=>openMissionList(ctx,trigger,actions,n));
      });
      body.append(b);
    }
    if(i>0)body.append(note(doc,zh?'◆ 可按追踪选择首奖。每关只发一次，完美记录可分开补。'
      :'◆ A pinned goal can set the first prize. Each pays once. Retry for mastery.'));
    body.scrollTop=0;
  }
  for(let i=0;i<5;i++) {
    const end=stageIds[i*4+3];
    const b=btn(ctx,{testid:'mission-page-'+i,'data-set':i,label:(end-30)+'–'+end});
    b.addEventListener('click',()=>paint(i));
    row.append(b);
  }
  paint(pick(selected||totals.next));
  panel.show();
}

export function missionButton(ctx,actions,mode,n) {
  const {profile,doc,lang}=ctx;
  const zh=lang==='zh';
  if(!(profile?.campaign?.highestCleared>=10))return null;
  const direct=mode!=='board'&&isRematchUnlocked(profile,n);
  if(!direct && mode!=='board')return null;
  const totals=missionSummary(profile);
  const entry=direct?getRematchView(profile,n):null;
  const title=direct?stage(lang,n)+' · '+entry.title[lang]:missionTitle(zh);
  const hint=direct?awardText(lang,entry):
    (zh?'已开放 ':'Open ')+totals.open+'/20 · '+(zh?'完美 ':'Mastered ')+totals.mastered+'/20';
  const button=btn(ctx,{testid:'btn-mission-'+mode,'aria-haspopup':'dialog',className:'ff-mission-row is-entry'},[
    entry&&!entry.claimed?art(doc,entry.reward,27):navIcon(doc,'crate',21),
    h(doc,'span',{},[h(doc,'strong',{text:title}),h(doc,'small',{text:hint})]),
    h(doc,'b',{text:direct?'›':(zh?'首奖 ':'Prizes ')+totals.claimed+'/'+totals.open+' ›'}),
  ]);
  button.addEventListener('click',()=>{
    const list=()=>openMissionList(ctx,button,actions,direct?n:totals.next);
    if(direct)openMission(ctx,button,actions,n,list);
    else list();
  });
  return button;
}

export function missionReport(ctx,actions,r) {
  const {doc,profile,lang}=ctx;
  const zh=lang==='zh';
  const outcome=!r.achieved?(r.met?(zh?'还需获胜':'Win to qualify'):(zh?'还差 '+(r.target-r.saved)+' 份':'Need '+(r.target-r.saved)+' more'))
    :r.newMastery?(zh?'首次完美':'New mastery'):r.perfect?(zh?'完美':'Mastered'):(zh?'达标':'Qualified');
  const card=h(doc,'section',{className:'ff-mission-result','data-testid':'mission-result'},[
    h(doc,'strong',{text:(zh?'补给行动 ':'Supply run ')+r.saved+'/4 · '+outcome}),
    h(doc,'p',{text:Object.entries(r.counts).map(([id,n])=>REMATCH_ITEMS[id].title[lang]+' '+n).join(' · ')}),
  ]);
  const missing=Object.keys(REMATCH_ITEMS).filter(id=>!r.counts[id]);
  if(!r.perfect&&r.saved>=r.target)card.append(note(doc,zh?'完美需要四份和全部三类。'+(missing.length?'缺少'+missing.map(id=>REMATCH_ITEMS[id].title.zh).join('、'):'')
    :'Mastery needs all 4 and every type.'+(missing.length?' Missing '+missing.map(id=>REMATCH_ITEMS[id].title.en).join(', ')+'.':'')));
  if(r.isNew&&r.reward) {
    const item=profile.gems.bag.find(g=>g.id===r.gemId);
    if(r.gemId) {
      const value=(zh?'首奖 · ':'First reward · ')+prize(lang,r.reward);
      if(item&&item.affixId===r.reward.affixId) {
        const inspect=btn(ctx,{className:'ff-source-go',testid:'btn-mission-inspect',label:value+' ›'});
        inspect.addEventListener('click',()=>actions.inspect(item));
        card.append(inspect);
      } else card.append(note(doc,value));
    } else card.append(note(doc,zh?'背包已满，首奖折为 '+r.convertedCoins+' 金币。'
      :'Bag full. Prize converted to '+r.convertedCoins+' coins.',true));
  } else if(r.claimed)card.append(note(doc,zh?'首奖此前已获得，再战只结算常规战利品。'
    :'First prize already claimed. Replay rewards only.'));
  else card.append(note(doc,zh?'至少取得 3 份并获胜。启动超载可直接领取闪电标记的一份。'
    :'Win with 3 or more. Overdrive takes the marked drop.'));
  return card;
}
