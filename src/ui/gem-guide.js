/** An optional goal links real inventory to upcoming deterministic rewards.
 * This view can select a stage. A visit never starts a battle, applies a
 * tactic, changes sockets, or spends a material without a separate action.
 */
import {RARITIES} from '../shared.js';
import {GEM_AFFIXES,GEM_AFFIX_IDS,GEM_BUCKET_ORDER,GEM_BUCKET_INFO,getGemBucketForAffix,
  getGemAffixValue} from '../data/meta-catalog.js';
import {DOCTRINES,getDoctrineGoal} from '../systems/doctrines.js';
import {getDoctrineRewardSources} from '../systems/progression.js';
import {MAX_GEM_TARGET,gemProgress,trackedGemIds,firstSource} from '../systems/gem-goal.js';
import {formatGemEffect,t} from '../i18n.js';
import {btn,h,openPanel} from './controls.js';
import {gemShapeIcon,catalogIcon,navIcon} from './icons.js';
import {gemKeepIds} from './gem-fit.js';
import {findMissionReward} from './rematch.js';
import {openTargetWash} from './training.js';

const grade=(lang,id)=>t(lang,'rarity.'+id+'.name');
const effect=(lang,id,rarity)=>formatGemEffect(id,getGemAffixValue(id,rarity),lang);
const stageText=(zh,n)=>zh?'第 '+n+' 关':'Stage '+n;
const tactic=(lang,id)=>DOCTRINES[id]?.name[lang]||(lang==='zh'?'基础':'Standard');
const note=(doc,text,warn=false)=>h(doc,'p',{className:warn?'ff-salvage-warning':'ff-fit-hint',text});
const eligibleTiers=id=>RARITIES.filter(r=>getGemAffixValue(id,r)!=null);
const defaultGem=profile=>({breach:'gun_pierce',arc:'skill_cdr',guard:'wall_immunity'})[profile.doctrines?.active]||'opening_draft';

function trialRequirement(row,lang) {
  const zh=lang==='zh';
  const win=zh?'以此战术首次赢得试炼。':'Win this trial for the first time using this tactic.';
  if(row.condition==='win')return win;
  if(row.condition==='medalFirst')return zh
    ?'先在普通关拿到这枚战术勋章，再首次赢得试炼。同场新获勋章会改发其他宝石。'
    :'Earn this medal in the normal stage first. A new medal on the trial win changes the gem.';
  return zh
    ?'试炼首胜和新勋章必须同局完成。提前拿走勋章或首胜时未达标都会换成其他宝石。'
    :'Earn the new medal on your first trial win. Earning it earlier or missing it on that win changes the gem.';
}

function sourcePicker(ctx,affixId,minRarity,onChange) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const effectLabel=zh?'目标词条':'Affix';
  const tierLabel=zh?'最低品质':'Min. grade';
  const names=h(doc,'select',{'data-testid':'source-affix','aria-label':effectLabel});
  for(const bucket of GEM_BUCKET_ORDER) {
    const group=h(doc,'optgroup',{label:GEM_BUCKET_INFO[bucket].name[lang]});
    for(const id of GEM_AFFIX_IDS)if(getGemBucketForAffix(id)===bucket) {
      group.append(h(doc,'option',{value:id,text:GEM_AFFIXES[id].name[lang]}));
    }
    names.append(group);
  }
  names.value=affixId;
  const tier=h(doc,'select',{'data-testid':'source-grade','aria-label':tierLabel});
  const updateGrade=wanted=>{
    const options=eligibleTiers(names.value);
    tier.replaceChildren(...options.map(id=>h(doc,'option',{value:id,text:grade(lang,id)})));
    tier.value=options.includes(wanted)?wanted:options[0];
  };
  updateGrade(minRarity);
  names.addEventListener('change',()=>{
    updateGrade(tier.value);
    onChange(names.value,tier.value);
  });
  tier.addEventListener('change',()=>onChange(names.value,tier.value));
  const label=(txt,control)=>h(doc,'label',{},[h(doc,'span',{text:txt}),control]);
  return h(doc,'section',{className:'ff-source-picker'},[
    label(effectLabel,names),label(tierLabel,tier),
  ]);
}

function openGuide(ctx,trigger,actions,seed,mode) {
  const {doc,lang,profile,api}=ctx;
  const zh=lang==='zh';
  const pin=gemProgress(profile);
  const affix=seed?.affixId||pin?.affixId||defaultGem(profile);
  const tier=seed?.rarity||pin?.minRarity||eligibleTiers(affix)[0];
  const panel=openPanel(ctx,{id:'gem-guide',trigger,title:zh?'寻找宝石':'Find a gem',
    subtitle:zh?'按词条与品质查来源':'Sources by affix and grade'});
  const {body,foot}=panel;
  const status=h(doc,'p',{role:'alert',className:'ff-plan-error'});
  const close=btn(ctx,{label:zh?'关闭':'Close',testid:'btn-source-close'});
  const track=btn(ctx,{primary:true,className:'ff-confirm',testid:'btn-source-track'});
  const clear=btn(ctx,{testid:'btn-source-clear',label:zh?'取消追踪':'Unpin'});
  const caption=h(doc,'span',{className:'ff-fit-caption','aria-live':'polite'});
  let current=null;
  const fresh=()=>api.getProfile()===profile;
  const save=request=>{
    if(!fresh()){status.textContent=t(lang,'staleWash');return;}
    const result=api.act('setGemTarget',request);
    if(!result?.ok){status.textContent=t(lang,result?.reason||'invalidGemTarget');return;}
    panel.close();
    ctx.rerender();
    actions.notify('ok',request.affixId?(zh?'已追踪。大厅和结算页会显示下一步。':
      'Pinned. Review the next step in the lobby or after battle.'):(zh?'已取消追踪。':'Goal unpinned.'));
  };
  close.addEventListener('click',panel.close);
  track.addEventListener('click',()=>{
    if(track.disabled || !current?.ok)return;
    save({affixId:current.affixId,minRarity:current.minRarity});
  });
  clear.addEventListener('click',()=>save({affixId:null}));
  foot.append(status,caption,clear,close,track);
  const go=(stage,id,key,trial=false)=>{
    const match=profile.doctrines?.active===id;
    const n=stageText(zh,stage);
    const location=trial?(zh?'试炼 '+stage:'Trial '+stage):n;
    const label=match?(trial?(zh?'核对试炼 · 第 '+stage+' 关':'Review trial '+stage):(zh?location+' · 前往备战':'Prepare · '+location))
      :(zh?location+' · 核对战术':'Check tactic · '+location);
    const b=btn(ctx,{testid:'source-go-'+key,className:'ff-source-go','data-stage':stage,
      'data-route':id||'standard','data-trial':String(trial),label});
    b.addEventListener('click',()=>{
      if(!fresh()){status.textContent=t(lang,'staleWash');return;}
      panel.close();
      actions.visit(stage,id,trial,!match);
    });
    return b;
  };
  const heading=(id,name)=>h(doc,'div',{className:'ff-source-title'},[
    id?catalogIcon(doc,DOCTRINES[id].icon,24):navIcon(doc,'shield',20),
    h(doc,'strong',{text:name}),h(doc,'b',{text:tactic(lang,id)}),
  ]);
  const category=(name,children)=>h(doc,'section',{className:'ff-source-route','data-testid':'source-'+name},children);
  function medal(row,key) {
    const later=key==='future',steps=row.prerequisites;
    const name=later?(zh?'后续章节':'Coming up'):steps.length
      ?(zh?'按顺序集章':'Medal path'):(zh?'直接获取':'Earn directly');
    const info=zh?'第 '+row.chapter+' 章 · 第 '+row.chapterMedals+' 枚新勋章':
      'Chapter '+row.chapter+' · Medal '+row.chapterMedals;
    const reward=effect(lang,row.affixId,row.gemRarity);
    const first=steps[0]||row.stage;
    const card=category(key,[
      heading(row.routeId,name),
      h(doc,'span',{className:'ff-source-gem',text:grade(lang,row.gemRarity)+' · '+reward}),
      h(doc,'small',{text:info+(zh?' · 已获 ':' · Owned ')+row.chapterOwned+'/10'}),
    ]);
    if(later) {
      card.append(note(doc,zh?'推进至第 '+row.unlockAfter+' 关通关后可完成此路径。'
        :'Clear through stage '+row.unlockAfter+' to reach this path.'));
    }
    if(steps.length) {
      const path=h(doc,'div',{className:'ff-source-path','data-testid':'source-path-'+key});
      for (const n of [...steps,row.stage])path.append(h(doc,'span',{
        className:n===row.stage?'is-prize':n===first?'is-next':'','data-step':n,text:n,
      }));
      card.append(path,note(doc,zh
        ?'依次拿下以上关卡的战术勋章，把第 '+row.stage+' 关留到最后。顺序会改变奖励。'
        :'Earn the medals in this order. Save stage '+row.stage+' for last. The order changes the reward.'));
    }
    const task=getDoctrineGoal(row.routeId,first);
    card.append(h(doc,'p',{className:'ff-source-goal',text:stageText(zh,first)+' · '+task.goal[lang]}));
    if(row.nextStage)card.append(go(row.nextStage,row.routeId,key));
    return card;
  }
  function trial(row,key) {
    const name=(zh?'试炼 ':'Trial ')+row.stage;
    const card=category(key,[
      heading(row.routeId,name),
      h(doc,'span',{className:'ff-source-gem',text:grade(lang,row.gemRarity)+' · '+effect(lang,row.affixId,row.gemRarity)}),
      note(doc,trialRequirement(row,lang),row.condition!=='win'),
    ]);
    if(row.goal)card.append(h(doc,'p',{className:'ff-source-goal',text:row.goal[lang]}));
    if (!row.unlocked) card.append(note(doc,zh?'先通关第 '+row.stage+' 关。':'Clear stage '+row.stage+' first.'));
    else {
      if(row.full)card.append(note(doc,zh
        ?'背包已满，首胜宝石将折成 '+row.convertedCoins+' 金币，之后无法补领。'
        :'Bag full. The first-win gem will convert to '+row.convertedCoins+' coins permanently.',true));
      if(row.condition==='medalFirst') {
        card.append(go(row.stage,row.routeId,key+'-medal'));
      } else card.append(go(row.stage,row.routeId,key,true));
    }
    return card;
  }
  function mission(row) {
    const id=row.needsPin?current.affixId:row.reward.affixId;
    const card=category('mission',[
      h(doc,'div',{className:'ff-source-title'},[
        navIcon(doc,'crate',21),
        h(doc,'strong',{text:zh?'旧城补给行动':'City supply run'}),
        h(doc,'b',{text:stageText(zh,row.stage)}),
      ]),
      h(doc,'span',{className:'ff-source-gem',text:grade(lang,row.rarity)+' · '+effect(lang,id,row.rarity)}),
      note(doc,zh?'四次信号收取至少三份并获胜。每关首奖仅一次。'
        :'Win with 3 of 4 pickups. This stage pays its prize once.'),
    ]);
    if(row.needsPin)card.append(note(doc,zh?'先在下方追踪这个词条，再来核对首奖。'
      :'Pin this affix below, then return to check the new prize.',true));
    else {
      if(row.reward.tracked)card.append(note(doc,zh?'此关首奖可由追踪目标决定。请在出战前核对。'
        :'This stage can reward a pinned affix. Review the prize before starting.'));
      const check=btn(ctx,{testid:'source-go-mission',className:'ff-source-go',
        label:zh?'核对补给行动':'Review supply mission','aria-haspopup':'dialog'});
      check.addEventListener('click',()=>{
        if(!fresh()){status.textContent=t(lang,'staleGems');return;}
        panel.close();
        actions.mission(row.stage,trigger);
      });
      card.append(check);
    }
    return card;
  }
  function workshop(row) {
    const card=category('wash',[heading(row.routeId,zh?'定向洗练':'Refit')]);
    const offer=row.offer;
    if(!row.unlocked) {
      const label=row.frontier?(zh?'远征勋章':'Frontier medals'):(zh?'战术勋章':'Medals');
      const skip=row.frontier?'':(zh?' 或通关 200':' or clear 200');
      card.append(note(doc,label+' '+row.earned+'/'+row.required+skip));
      if (row.nextStage)card.append(go(row.nextStage,row.routeId,'learn'));
      return card;
    }
    if(!offer) {
      const shape=GEM_BUCKET_INFO[current.bucket].shortName[lang];
      card.append(note(doc,zh
        ?'需要闲置的'+grade(lang,row.minRarity)+'及以上'+shape+'宝石。锁定、镶嵌、待洗或撤销需要的宝石不会被选中。'
        :'Needs a free '+shape+' gem of grade '+grade(lang,row.minRarity)+' or higher. Locked, socketed, pending and Undo gems are protected.'));
      return card;
    }
    card.append(h(doc,'span',{className:'ff-source-gem',text:
      grade(lang,offer.rarity)+' · '+effect(lang,offer.oldAffixId,offer.rarity)+' → '+effect(lang,offer.affixId,offer.rarity)}));
    const costs=Object.entries(offer.cost).map(([k,n])=>t(lang,k)+' '+n.toLocaleString('en-US'));
    card.append(note(doc,costs.join(' · ')));
    if(offer.lastCopy)card.append(note(doc,zh
      ?'同品质及以上仅剩一颗原词条。可先保留，改从战役中寻找。'
      :'Only one copy of the original affix at this grade or higher. You can keep it and look for a stage reward.',true));
    if(!offer.affordable)card.append(note(doc,t(lang,offer.reason)));
    const b=btn(ctx,{label:zh?'核对替换与费用':'Review refit and cost',
      className:'ff-source-go',testid:'btn-source-refit','data-gem':offer.gemId,'aria-haspopup':'dialog'});
    b.addEventListener('click',()=>{
      const gem=profile.gems.bag.find(g=>g.id===offer.gemId);
      if(!fresh()||!gem||gem.affixId!==offer.oldAffixId||gem.rarity!==offer.rarity) {
        status.textContent=t(lang,'staleWash');
        return;
      }
      panel.close();
      openTargetWash(ctx,gem,trigger,result=>{
        if(result?.ok) {
          ctx.rerender();
          actions.notify('ok','targetWashDone',{name:formatGemEffect(result.affixId,result.value,lang)});
        } else actions.notify('warn',result?.reason||'staleWash');
      },offer.affixId);
    });
    card.append(b);
    return card;
  }
  function draw(affixId,minRarity) {
    status.textContent='';
    body.replaceChildren();
    const q=current=getDoctrineRewardSources(profile,{affixId,minRarity,stablePath:true,keepIds:gemKeepIds(profile)});
    if(!q.ok) {
      status.textContent=t(lang,'invalidGemTarget');
      track.disabled=true;
      return;
    }
    const selected=pin?.affixId===q.affixId&&pin.minRarity===q.minRarity;
    clear.hidden=!selected;
    track.hidden=selected&&!pin.met;
    track.disabled=q.ownedAtTier>=MAX_GEM_TARGET;
    track.textContent=selected&&pin.met?(zh?'再追踪一颗':'Track another'):
      pin?(zh?'更换追踪':'Change goal'):(zh?'追踪此词条':'Track this gem');
    caption.textContent=selected?(zh?'持有目标 ':'Goal ')+pin.have+' / '+pin.count
      :pin?(zh?'当前追踪 · ':'Pinned · ')+GEM_AFFIXES[pin.affixId].name[lang]:'';
    body.append(h(doc,'div',{className:'ff-source-heading','data-testid':'source-summary'},[
      gemShapeIcon(doc,q.bucket,q.minRarity,38),h(doc,'div',{},[
        h(doc,'strong',{text:effect(lang,q.affixId,q.minRarity)}),
        h(doc,'small',{text:(zh?'持有该品质或更高 ':'At this grade or higher · ')+q.ownedAtTier+
          (zh?' 颗 · 空位 ':' · Free slots ')+q.freeSlots}),
      ]),
    ]));
    if(selected&&pin.met && actions.inspect) {
      const ids=new Set(trackedGemIds(profile));
      const drops=mode==='result'?ctx.run?.settlement?.gemDrops:[];
      const earned=drops?.find(g=>ids.has(g?.id));
      // Match the actual loot ID in the live inventory. A reward may have
      // since been spent, washed, or replaced by an imported profile.
      const itemId=earned?.id||[...ids].at(-1);
      const item=profile.gems.bag.find(g=>g.id===itemId);
      if(item) {
        const inspect=btn(ctx,{testid:'btn-source-item',className:'ff-source-go is-prize',
          'data-gem':item.id,'aria-haspopup':'dialog',
          label:earned?(zh?'✓ 查看本局获得的宝石':'✓ Inspect this drop'):
            (zh?'✓ 查看达标宝石':'✓ Inspect matching gem')});
        inspect.addEventListener('click',()=>{
          if(!fresh()||!trackedGemIds(profile).includes(item.id)) {
            status.textContent=t(lang,'staleGems');return;
          }
          panel.close();
          actions.inspect(item);
        });
        body.append(inspect);
      }
    }
    if(q.full) {
      const tidy=btn(ctx,{label:zh?'整理宝石背包':'Make space in Gems',testid:'btn-source-bag'});
      tidy.addEventListener('click',()=>{panel.close();actions.bag();});
      body.append(note(doc,zh?'背包已满，掉落将自动回收，无法计入目标。':'Bag full. Drops are converted instead of added to your goal.',true),tidy);
    }
    if(!q.unlocked) {
      body.append(note(doc,zh?'先完成首场战斗，再选择一条战术路线。':'Finish your first battle to choose a tactic.'));
    } else {
      const option=findMissionReward(profile,q.affixId,q.minRarity);
      if(q.immediate)body.append(medal(q.immediate,'now'));
      if(option&&!option.tracked)body.append(mission(option));
      const [first,...others]=q.trials;
      if(first?.condition==='win')body.append(trial(first,'trial'));
      if(q.planned)body.append(medal(q.planned,'plan'));
      if(first&&first.condition!=='win')body.append(trial(first,'trial'));
      if(others.length) {
        const extra=h(doc,'details',{className:'ff-more-sources'},[
          h(doc,'summary',{text:(zh?'其他试炼组合 · ':'More trial options · ')+others.length}),
        ]);
        let attached=false;
        extra.addEventListener('toggle',()=>{
          if(!extra.open||attached)return;
          attached=true;
          others.forEach((item,i)=>extra.append(trial(item,'trial-'+(i+1))));
        });
        body.append(extra);
      }
      if(option?.tracked)body.append(mission(option));
      if(q.wash)body.append(workshop(q.wash));
      if(q.nextUnlock)body.append(medal(q.nextUnlock,'future'));
      if(q.trialUnlock)body.append(trial(q.trialUnlock,'future-trial'));
      if(!option && !q.immediate && !q.planned && !q.trials.length && !q.trialUnlock && !q.nextUnlock) {
        body.append(note(doc,zh?'未找到可保证该词条的关卡。普通掉落和合成仍有机会获得。'
          :'No guaranteed stage reward remains for this affix. Regular drops and combining may still yield it.'));
      }
    }
    body.append(note(doc,zh?'目标为再获得一颗。追踪按背包持有量更新，合成和回收默认保留。选关后须另行确认战术和出战。'
      :'Track one more copy. Combining and recycling protect these gems by default. Confirm any tactic change and deployment separately.'));
    body.scrollTop=0;
  }
  panel.header.after(sourcePicker(ctx,affix,tier,draw));
  draw(affix,tier);
  panel.show();
}

/** A pin is cheap to display even on a full profile. The path solver runs
 * only when requested, or after the pinned card has actually been painted.
 */
export function gemGuideButton(ctx,actions,mode='bag',seed=null) {
  const {doc,lang,profile,api}=ctx;
  const zh=lang==='zh';
  const pin=gemProgress(profile);
  if(!pin&&(mode==='lobby'||mode==='result'))return null;
  const detail=mode==='detail';
  const head=detail?(zh?'查找此词条':'Find this affix'):!pin?(zh?'寻找宝石':'Find a gem'):
    (pin.met?'✓ ':'')+grade(lang,pin.minRarity)+' · '+GEM_AFFIXES[pin.affixId].name[lang];
  const caption=detail?(zh?'战役、试炼与洗练':'Stages, trials and refits'):
    !pin?(zh?'按词条查看来源和条件':'Look up sources and conditions'):
    pin.met?(zh?'已达成 · 查看宝石或更换目标':'Goal met · View gem or change goal'):
    (zh?'查看路径与解锁条件':'Review routes and requirements');
  const hint=h(doc,'small',{text:caption});
  const icon=detail?gemShapeIcon(doc,getGemBucketForAffix(seed.affixId),seed.rarity,28)
    :pin?gemShapeIcon(doc,getGemBucketForAffix(pin.affixId),pin.minRarity,30)
    :navIcon(doc,'rune',22);
  const trigger=btn(ctx,{
    testid:'btn-find-gem-'+mode,'aria-haspopup':'dialog',
    className:'ff-gem-goal is-'+mode+(pin?.met&&!detail?' is-met':''),
  },[
    icon,h(doc,'span',{},[h(doc,'strong',{text:head}),hint]),
    !detail&&pin?h(doc,'b',{text:pin.have+'/'+pin.count}):null,h(doc,'b',{'aria-hidden':'true',text:'›'}),
  ]);
  trigger.addEventListener('click',()=>openGuide(ctx,trigger,actions,seed,mode));
  if(!detail&&pin&&!pin.met&&doc.defaultView?.requestAnimationFrame) {
    const view=doc.defaultView;
    const lookup=()=>{
      if(!trigger.isConnected || api.getProfile()!==profile)return;
      const sources=getDoctrineRewardSources(profile,{affixId:pin.affixId,minRarity:pin.minRarity,stablePath:true,keepIds:gemKeepIds(profile)});
      if(!sources?.ok)return;
      if(sources.full){
        hint.textContent=zh?'背包已满 · 请先腾出空位':'Bag full · Make space first';
        return;
      }
      if(!sources.unlocked){
        hint.textContent=zh?'完成首场战斗后可选战术':'Finish a battle to unlock tactics';
        return;
      }
      const next=firstSource(sources);
      const option=findMissionReward(profile,pin.affixId,pin.minRarity);
      if(option&&!option.needsPin && (!next || (!option.tracked&&!sources.immediate)||
         ['wash','learn','later'].includes(next.kind))) {
        hint.textContent=(zh?'下一步 · 补给行动 · ':'Next · Supply run · ')+stageText(zh,option.stage);
        trigger.dataset.next=String(option.stage);
        return;
      }
      if (!next)return;
      const {kind,row}=next;
      const name=tactic(lang,row.routeId);
      const stage=row.nextStage||row.stage;
      const label=kind==='trial'&&row.condition!=='medalFirst'?(zh?'试炼 ':'Trial ')+stage:stageText(zh,stage);
      hint.textContent=kind==='wash'?(zh?'定向洗练 · 核对费用':'Refit · Review cost')
        :kind==='later'?(zh?'先通关第 '+row.unlockAfter+' 关':'First clear stage '+row.unlockAfter)
        :(zh?'下一步 · ':'Next · ')+name+' · '+label;
      trigger.dataset.next=String(stage||kind);
    };
    view.requestAnimationFrame(()=>{
      if (!trigger.isConnected)return;
      if(view.requestIdleCallback)view.requestIdleCallback(lookup,{timeout:750});
      else view.requestAnimationFrame(lookup);
    });
  }
  return trigger;
}
