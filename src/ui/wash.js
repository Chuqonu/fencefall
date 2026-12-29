/** Review the actual pool before charging. Pending rolls are already paid,
 * stay in the existing save and never reroll when a panel is reopened. */
import {getGemWashPreview,computeMetaStats,resolveGemWash} from '../systems/progression.js';
import {countWashCopies} from '../systems/doctrines-wash.js';
import {formatGemEffect,t} from '../i18n.js';
import {h,btn,openPanel} from './controls.js';
import {gemKeepIds,pageName} from './gem-fit.js';
import {comparison} from './loadouts.js';
import {currencyIcon} from './icons.js';

export function affectedSockets(profile,id) {
  const pages=[];
  const contains=cells=>Array.isArray(cells)&&cells.includes(id);
  for(const [index,page] of profile.gems.pages.entries()) {
    if(Object.values(page.sockets||{}).some(contains))pages.push(index);
  }
  return {pages,legacySlot:Object.entries(profile.gems.sockets||{}).find(([,s])=>contains(s))?.[0]??null};
}

function appliedTo(ctx,channels) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const lines=[];
  if(channels.pages.length)lines.push(zh?'影响第 '+channels.pages.map(i=>i+1).join('、')+' 页'
    :'Affected pages · '+channels.pages.map(i=>i+1).join(', '));
  if(channels.legacySlot)lines.push((zh?'原版部件孔位 · ':'Legacy socket · ')+t(lang,channels.legacySlot));
  if(!lines.length)return null;
  return h(doc,'p',{className:'ff-wash-affected','data-testid':'wash-channels',text:lines.join(' · ')});
}

export function remainingCopies(ctx,quote) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const pending=Math.max(0,quote.pendingAtTier-(quote.paid?1:0));
  const last=quote.lastCopy;
  const risk=last||pending>=quote.remainingAtTier;
  const spare=quote.remainingAtTier;
  const count=last
    ?(zh?'这是同品质及以上仅剩的一颗原词条。':'Last copy of the current affix at this rarity or higher.')
    :(zh?'替换后，同品质及以上的原词条还剩 '+spare+' 颗。':
      'Other copies of the original affix at this rarity or higher · '+spare+'.');
  const waiting=pending?(zh?'其中 '+pending+' 颗也有待确认的洗练。':
    ' Pending rolls among those copies · '+pending+'.'):'';
  return h(doc,'p',{
    className:risk?'ff-salvage-warning':'ff-fit-hint',
    'data-testid':'wash-copy-count','data-last':String(last),'data-count':spare,text:count+waiting,
  });
}

/** Price a paid swap using the same commit rules on one private copy.
 * Stat changes are computed independently for each affected preset.
 */
export function pendingComparison(profile,gemId,keepIds=[]) {
  const item=profile?.gems?.bag?.find(g=>g.id===gemId);
  if(!item?.pendingWash)return {ok:false,reason:'noPendingWash'};
  const candidate={...item,pendingWash:{...item.pendingWash}};
  const copy={...profile,gems:{...profile.gems,bag:profile.gems.bag.map(g=>g===item?candidate:g)}};
  const channels=affectedSockets(profile,gemId);
  const count=countWashCopies(profile.gems.bag)(item);
  const preview={
    ...channels,...count,paid:true,gemId,expected:{...item.pendingWash},
    oldAffixId:item.affixId,oldValue:item.value,rarity:item.rarity,reviews:[],
  };
  const outcome=resolveGemWash(copy,gemId,true,{keepIds,expected:preview.expected});
  if(!outcome.ok)return {...preview,ok:false,reason:outcome.reason};
  for (const index of channels.pages) {
    const snapshot=source=>computeMetaStats({...source,gems:{...source.gems,activePageIndex:index}});
    const before=snapshot(profile);
    const after=snapshot(copy);
    preview.reviews.push({ok:true,index,before,after,powerGain:after.combatPower-before.combatPower});
  }
  return {...preview,ok:true};
}

export function randomWash(ctx,gem,trigger,notify) {
  const {doc,lang,api,profile}=ctx;
  const zh=lang==='zh';
  const quote=getGemWashPreview(profile,gem.id,{keepIds:gemKeepIds(profile)});
  if(!quote.ok){notify('warn',quote.reason);return;}
  const panel=openPanel(ctx,{id:'wash-pool',title:zh?'随机洗练':'Reroll affix',trigger,
    subtitle:t(lang,'rarity.'+gem.rarity+'.name')});
  const {body,foot}=panel;
  const effects=[...quote.options].sort((a,b)=>b.probability-a.probability);
  const head=h(doc,'div',{className:'ff-wash-odds-head'},[
    h(doc,'b',{text:zh?'可能获得的词条':'Possible affixes'}),h(doc,'span',{text:zh?'单次概率':'Chance'}),
  ]);
  const odds=h(doc,'div',{className:'ff-wash-odds','data-testid':'wash-odds'},[head]);
  for(const opt of effects)odds.append(h(doc,'div',{'data-option':opt.affixId},[
    h(doc,'span',{text:formatGemEffect(opt.affixId,opt.value,lang)}),
    h(doc,'b',{'data-chance':opt.probability,text:(100*opt.probability).toFixed(2)+'%'}),
  ]));
  body.append(h(doc,'strong',{text:formatGemEffect(gem.affixId,gem.value,lang)}),
    remainingCopies(ctx,quote));
  const affected=appliedTo(ctx,quote);
  if(affected)body.append(affected);
  body.append(h(doc,'p',{className:'ff-fit-hint',text:zh
    ?'随机获得一个新候选，可保留原词条。无论如何选择，洗练剂不退还。'
    :'Pay once for a random candidate. You may keep the original. Solvent is spent either way.'}),
    odds,h(doc,'p',{className:'ff-fit-hint',text:zh
      ?'每次独立抽取，概率已四舍五入。想要指定词条时，可查看定向洗练。'
      :'Each roll is independent. Odds are rounded. Check Refit to choose an exact affix.'}));
  const cancel=btn(ctx,{testid:'btn-wash-cancel',label:t(lang,'cancel')});
  const roll=btn(ctx,{testid:'btn-wash-roll',primary:true,className:'ff-confirm',disabled:!quote.affordable},[
    currencyIcon(doc,'washSolvent',18),
    h(doc,'span',{text:(zh?'洗练一次 · ':'Roll once · ')+quote.cost}),
  ]);
  const error=h(doc,'p',{role:'alert',className:'ff-plan-error',
    text:quote.affordable?'':t(lang,quote.reason)});
  cancel.addEventListener('click',panel.close);
  roll.addEventListener('click',()=>{
    if(roll.disabled)return;
    roll.disabled=true;
    const result=api.getProfile()===profile?api.act('washGem',{
      gemId:gem.id,previewOnly:true,expected:quote,keepIds:gemKeepIds(profile),
    }):{ok:false,reason:'staleWash'};
    if(!result?.ok){error.textContent=t(lang,result?.reason||'staleWash');return;}
    panel.close();
    ctx.rerender();
    doc.querySelector?.('[data-testid="wash-choice"]')?.scrollIntoView?.({block:'nearest'});
  });
  foot.append(error,h(doc,'span',{className:'ff-fit-caption','data-testid':'wash-cost',
    text:(zh?'洗练剂 ':'Solvent ')+quote.available+
      (quote.affordable?' → '+(quote.available-quote.cost):(zh?' · 尚缺 ':' · Short ')+(quote.cost-quote.available))}),cancel,roll);
  panel.show();
  cancel.focus?.({preventScroll:true});
}

export function paidWash(ctx,gem,notify) {
  const {doc,lang,api,profile}=ctx;
  const zh=lang==='zh';
  const quote=pendingComparison(profile,gem.id,gemKeepIds(profile));
  const card=h(doc,'section',{className:'ff-wash-paid','data-testid':'wash-choice'});
  const oldText=formatGemEffect(quote.oldAffixId,quote.oldValue,lang);
  const effect=formatGemEffect(quote.expected.affixId,quote.expected.value,lang);
  card.append(h(doc,'small',{text:zh?'已支付 · 关闭后仍可继续选择':'Already paid · close and decide later'}),
    h(doc,'strong',{'data-testid':'gem-wash-preview-'+gem.id,text:(zh?'新候选 · ':'New roll · ')+effect}),
    remainingCopies(ctx,quote));
  const affected=appliedTo(ctx,quote);
  if(affected)card.append(affected);
  for(const q of quote.reviews) {
    const details=h(doc,'details',{className:'ff-wash-delta','data-testid':'wash-page-'+q.index},[
      h(doc,'summary',{text:pageName(lang,q.index)+' · '+(zh?'战力 ':'Power ')+(q.powerGain>0?'+':'')+q.powerGain}),
      comparison(ctx,q),
    ]);
    card.append(details);
  }
  const buttons=h(doc,'div',{className:'m-row-2'});
  const accept=btn(ctx,{testid:'btn-wash-apply-'+gem.id,primary:true,disabled:!quote.ok,
    label:zh?'采用新词条':'Use new affix'});
  const keep=btn(ctx,{testid:'btn-wash-keep-'+gem.id,label:zh?'保留原词条':'Keep original'});
  if(!quote.ok) {
    card.append(h(doc,'p',{className:'ff-salvage-warning',text:t(lang,quote.reason)}));
    if(gem.locked) {
      const unlock=btn(ctx,{testid:'btn-wash-unlock',label:zh?'解锁宝石后再选':'Unlock to use new affix'});
      unlock.addEventListener('click',()=>{
        if(!gem.locked||unlock.disabled||api.getProfile()!==profile)return;
        unlock.disabled=true;
        const result=api.act('toggleGemLock',{gemId:gem.id});
        if(!result?.ok)notify('warn',result?.reason||'staleWash');
        else ctx.rerender();
      });
      card.append(unlock);
    }
  }
  function choose(use) {
    if((use&&accept.disabled)||keep.disabled)return;
    const panel=openPanel(ctx,{id:'wash-resolve',trigger:use?accept:keep,
      title:use?(zh?'采用新词条？':'Use the new affix?'):(zh?'保留原词条？':'Keep the original?'),
      subtitle:zh?'已支付 · 不会再次扣费':'Paid · no additional cost'});
    panel.body.append(
      h(doc,'strong',{className:'ff-wash-selected',text:(zh?'保留 · ':'Keep · ')+(use?effect:oldText)}),
      h(doc,'p',{className:'ff-salvage-warning',text:(zh?'永久失去 · ':'Permanently discard · ')+(use?oldText:effect)}));
    if(use) {
      panel.body.append(remainingCopies(ctx,quote));
      if(affected)panel.body.append(appliedTo(ctx,quote));
    }
    const cancel=btn(ctx,{testid:'btn-wash-review',label:zh?'返回':'Back'});
    const confirm=btn(ctx,{testid:'btn-wash-save',primary:true,className:'ff-confirm',
      label:use?(zh?'确认采用':'Use new affix'):(zh?'确认保留':'Keep original')});
    const error=h(doc,'p',{role:'alert',className:'ff-plan-error'});
    confirm.addEventListener('click',()=>{
      if(confirm.disabled)return;
      confirm.disabled=true;
      const current=api.getProfile()===profile&&profile.gems.bag.find(g=>g.id===gem.id);
      const unchanged=current===gem && gem.affixId===quote.oldAffixId && gem.rarity===quote.rarity &&
        (!use||JSON.stringify(pendingComparison(profile,gem.id,gemKeepIds(profile)))===JSON.stringify(quote));
      const result=unchanged?api.act('resolveGemWash',{
        gemId:gem.id,accept:use,expected:quote.expected,keepIds:gemKeepIds(profile),
      }):{ok:false,reason:'staleWash'};
      if(!result?.ok){error.textContent=t(lang,result?.reason||'staleWash');return;}
      panel.close();
      ctx.rerender();
      const active=quote.reviews.find(q=>q.index===profile.gems.activePageIndex);
      notify('ok',use?'washSuccess':'washRetained',undefined,{powerDelta:use?active?.powerGain:0});
    });
    cancel.addEventListener('click',panel.close);
    panel.foot.append(error,cancel,confirm);
    panel.show();
    cancel.focus?.({preventScroll:true});
  }
  accept.addEventListener('click',()=>choose(true));
  keep.addEventListener('click',()=>choose(false));
  buttons.append(keep,accept);
  card.append(buttons);
  return card;
}
