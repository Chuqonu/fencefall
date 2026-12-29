import { availableClaims, previewClaims } from '../systems/claims.js';
import { computeNextMilestone } from '../systems/progression.js';
import { t } from '../i18n.js';
import { currencyIcon, navIcon } from './icons.js';
import { h,btn,openPanel } from './controls.js';

function showList(ctx,trigger,notify) {
  const {doc,lang,profile,api}=ctx;
  const zh=lang==='zh';
  const expected=previewClaims(profile);
  if (!expected.ok) {notify('warn',expected.reason);return;}
  const panel=openPanel(ctx,{id:'claim-review',trigger,
    title:zh?'领取已达成的奖励':'Claim earned rewards',
    subtitle:zh?'共 '+expected.count+' 项 · 每项只领一次':expected.count+' one-time rewards',
  });
  const lines=[
    [zh?'行动任务':'Missions',expected.missions.length],
    [zh?'章节星箱':'Star chests',expected.chests.length],
    [zh?'过关奖励':'Stage milestones',expected.keys.length],
  ].filter(row=>row[1]);
  const preview=h(doc,'div',{className:'ff-earned-preview','data-testid':'earned-preview'});
  const row=(icon,label,n,key)=>h(doc,'div',{'data-claim':key,'data-value':n},[
    icon,h(doc,'span',{text:label}),h(doc,'b',{text:'+'+n.toLocaleString('en-US')}),
  ]);
  for (const [key,amount] of Object.entries(expected.amounts)) {
    if (amount>0) preview.append(row(currencyIcon(doc,key,18),t(lang,'currency.'+key),amount,key));
  }
  if (expected.gear) preview.append(row(navIcon(doc,'armory',18),zh?'部件':'Parts',expected.gear,'gear'));
  if (expected.gems) preview.append(row(navIcon(doc,'diamond',18),zh?'宝石':'Gems',expected.gems,'gems'));
  panel.body.append(h(doc,'p',{className:'ff-fit-hint',text:lines.map(([k,n])=>k+' ×'+n).join(' · ')}),preview);
  if (expected.held) panel.body.append(h(doc,'p',{className:'ff-salvage-warning',text:zh
    ? '背包空间不足，保留 '+expected.held+' 个星箱。整理背包后再领。'
    : expected.held+' chests stay unclaimed until you make room in the bag.'}));
  panel.body.append(h(doc,'p',{className:'ff-fit-hint',text:zh
    ? '只领取已经达成的一次性奖励。部件和宝石收入背包，不会改变当前穿戴。'
    : 'Only completed one-time goals are included. New parts and gems go to your bag. Equipment stays unchanged.'}));
  const contents=h(doc,'details',{className:'ff-preset-detail'},[
    h(doc,'summary',{text:zh?'查看星箱与过关明细':'Show chests and milestones'}),
  ]);
  if (expected.chests.length) {
    const chapters=new Map();
    for (const {index,threshold} of expected.chests) {
      if (!chapters.has(index)) chapters.set(index,[]);
      chapters.get(index).push(threshold);
    }
    for (const [index,stars] of chapters) {
      contents.append(h(doc,'p',{text:(zh?'第 '+(index+1)+' 章':'Ch. '+(index+1))+' · '+stars.join('★ ')+'★'}));
    }
  }
  if (expected.keys.length) contents.append(h(doc,'p',{text:(zh?'过关 · ':'Stages · ')+expected.keys.join(', ')}));
  if (expected.chests.length||expected.keys.length) panel.body.append(contents);
  const error=h(doc,'p',{className:'ff-plan-error',role:'alert'});
  const cancel=btn(ctx,{testid:'btn-claim-cancel',label:t(lang,'cancel')});
  const claim=btn(ctx,{testid:'btn-claim-confirm',primary:true,className:'ff-confirm',
    label:zh?'确认领取':'Claim rewards'});
  cancel.addEventListener('click',panel.close);
  claim.addEventListener('click',()=>{
    if (claim.disabled) return;
    claim.disabled=true;
    const result=api.getProfile()===profile ? api.act('collectClaims',{expected}) : {ok:false,reason:'staleClaims'};
    if (!result?.ok) {
      error.textContent=t(lang,result?.reason||'staleClaims');
      return;
    }
    panel.close();
    ctx.rerender();
    notify('ok','collectedClaims',{n:result.count,gear:result.gear,gems:result.gems});
  });
  panel.foot.append(error,cancel,claim);
  panel.show();
}

export function collectButton(ctx,notify) {
  const {doc,lang,profile}=ctx;
  const ready=availableClaims(profile);
  if (!ready || !(ready.count+ready.held)) return null;
  if (!ready.count) return h(doc,'p',{className:'ff-salvage-warning',text:t(lang,'rewardBagFull')});
  const b=btn(ctx,{className:'ff-collect',testid:'btn-collect-ready','aria-haspopup':'dialog'},[
    navIcon(doc,'crate',19),h(doc,'strong',{text:lang==='zh'
      ?'汇总领取 · '+ready.count+' 项':'Review rewards · '+ready.count}),h(doc,'b',{'aria-hidden':'true',text:'›'}),
  ]);
  b.addEventListener('click',()=>showList(ctx,b,notify));
  return b;
}

/** Recompute from the live save whenever a receipt is revisited. Never use
 * the historical "claimable" flag as the account's current status.
 */
export function nextRewards(ctx,stageNum,notify) {
  const {doc,lang,profile}=ctx;
  const nm=computeNextMilestone(profile,stageNum);
  const collect=collectButton(ctx,notify);
  if (!nm.starChest && !nm.stageKey && !collect) return null;
  const host=h(doc,'div',{className:'m-settle-milestones','data-testid':'settlement-milestones'});
  if (collect) host.append(collect);
  function progress(label,current,max,isKey) {
    const ready=current>=max;
    const pct=Math.max(0,Math.min(1,current/max));
    const state=ready?t(lang,'claimReady'):Math.min(current,max)+' / '+max;
    host.append(h(doc,'div',{className:'m-settle-ms-row'+(ready?' is-claimable':'')},[
      h(doc,'div',{className:'m-ops-top'},[
        h(doc,'span',{text:label}),h(doc,'strong',{text:state}),
      ]),
      h(doc,'div',{className:'meter-track '+(isKey?'is-exp':'is-star')},[
        h(doc,'div',{className:'meter-fill '+(isKey?'is-xp':'is-gold'),style:'transform:scaleX('+pct.toFixed(4)+')'}),
      ]),
    ]));
  }
  const zh=lang==='zh';
  if (nm.starChest) {
    const {chapter,stars,targetStars}=nm.starChest;
    progress(zh?'第 '+chapter+' 章 · '+targetStars+'★ 宝箱':'Ch. '+chapter+' · '+targetStars+'★ chest',stars,targetStars,false);
  }
  if (nm.stageKey) {
    const {stageNum,targetStage}=nm.stageKey;
    progress(zh?'第 '+targetStage+' 关 · 补给钥匙':'Stage '+targetStage+' · Supply keys',stageNum,targetStage,true);
  }
  return host;
}
