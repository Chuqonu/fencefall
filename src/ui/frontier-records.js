/** Frontier marks and voluntary boss rematches. Build details on demand. */
import {bossPortrait} from '../render/boss-portraits.js';
import {STAGES_PER_CHAPTER, TOTAL_STAGES} from '../shared.js';
import {FRONTIER_CHAPTERS, getFrontierTrial, isFrontierTrialUnlocked} from '../data/frontier.js';
import {getStageSpec, highestUnlockedStage} from '../data/expeditions.js';
import {SKILLS} from '../data/skills.js';
import {formatGemEffect} from '../i18n.js';
import {getGemAffixValue,getGemBucketForAffix} from '../data/meta-catalog.js';
import {DOCTRINES, FRONTIER_START} from '../systems/doctrines.js';
import {gemProgress} from '../systems/gem-goal.js';
import {getTrialRewardPreview,getRecoveryTrialChoices} from '../systems/progression.js';
import {getFrontierObjective} from '../systems/frontier.js';
import {catalogIcon, navIcon,gemShapeIcon} from './icons.js';
import {h, btn, openPanel} from './controls.js';
import {confirmFullBag} from './gem-space.js';
import {chooseTrialGoal,earnedFeats,featCount} from './trial-goals.js';

const trialCount = FRONTIER_CHAPTERS.length;
const markCount = TOTAL_STAGES - FRONTIER_START + 1;
const stageTitle = (stage, zh) => zh ? `第 ${stage} 关` : `Stage ${stage}`;
const won = (profile, stage) => !!profile.campaign?.frontierTrials?.includes(stage);

// Only the six recovery trials have four distinct Star Core previews.
// Compare without equipping. The standard tactics review still owns every
// change of loadout, including linked pages and preferred parts.
function prizeChoices(ctx,panel,stage,review) {
  const {doc,profile,lang}=ctx;
  const offers=getRecoveryTrialChoices(profile,stage);
  if(!offers)return;
  const zh=lang==='zh';
  const target=gemProgress(profile);
  const tracked=target&&!target.met?target.affixId:null;
  const details=h(doc,'details',{className:'ff-prize-routes'},[
    h(doc,'summary',{'data-testid':'trial-compare',text:zh?'按战术比较 4 种首胜星核':'Compare all 4 first-win cores'}),
    h(doc,'p',{text:zh?'按出战战术发一颗。切换战术后重打不会再发。'
      :'Your starting tactic sets the one prize for this trial. Replays never pay it again.'}),
  ]);
  for(const row of offers) {
    const {routeId:id,affixId,withMedalAffixId:alt,rarity,selected}=row;
    const route=DOCTRINES[id]?.name[lang]||(zh?'基础战术':'Standard');
    const pinned=tracked===affixId||tracked===alt;
    const effect=a=>formatGemEffect(a,getGemAffixValue(a,rarity),lang);
    const name=(selected?'✓ ':'')+route+(pinned?(zh?' · 追踪':' · Pinned'):'');
    const label=h(doc,'span',{},[
      h(doc,'strong',{text:name}),h(doc,'span',{text:effect(affixId)}),
    ]);
    if(alt!==affixId)label.append(h(doc,'small',{text:(zh?'同场新勋章改为 ':'With a new medal instead · ')+effect(alt)}));
    const items=[
      gemShapeIcon(doc,getGemBucketForAffix(affixId),rarity,26),label,
      h(doc,'b',{text:selected?(zh?'当前':'Current'):(zh?'核对 ›':'Review ›')}),
    ];
    const key='trial-choice-'+(id||'standard');
    const choice=selected?h(doc,'div',{className:'ff-prize-route is-current','data-testid':key},items)
      :btn(ctx,{className:'ff-prize-route',testid:key,'aria-haspopup':'dialog'},items);
    if(!selected)choice.addEventListener('click',()=>{
      if(ctx.api.getProfile()!==profile)return;
      panel.close();
      review(id);
    });
    details.append(choice);
  }
  panel.body.append(details);
}

export function trialDetails(ctx, stage, trigger, actions, trackedGoal) {
  const {doc, lang, profile} = ctx;
  if (!isFrontierTrialUnlocked(profile, stage)) return;
  const spec = getStageSpec(stage);
  const trial = getFrontierTrial(stage);
  const zh = lang === 'zh';
  const earned = won(profile, stage);
  const plan = DOCTRINES[trial.doctrine];
  const panel = openPanel(ctx, {
    id: 'trial-brief', trigger, title: trial.name[lang],
    subtitle: stageTitle(stage, zh) + (zh ? ' · 首领试炼' : ' · Boss trial'),
  });
  panel.dialog.style.setProperty('--route', spec.frontier.accent);
  panel.body.append(
    h(doc, 'div', {className: 'ff-trial-head'}, [
      bossPortrait(doc,stage,spec.boss,66)||catalogIcon(doc, spec.boss, 66),
      h(doc, 'div', {}, [
        h(doc, 'strong', {text: spec.bossTitle[lang]}),
        h(doc, 'p', {text: trial.hint[lang]}),
      ]),
    ]),
    h(doc, 'p', {className: 'ff-trial-tip', text: trial.counter[lang]}),
    h(doc, 'div', {className: 'ff-trial-kit'}, [
      h(doc, 'strong', {text: (zh ? '推荐战术 · ' : 'Suggested style · ') + plan.name[lang]}),
      h(doc, 'div', {className: 'ff-plan-skills'}, trial.skills.map(id =>
        h(doc, 'span', {}, [catalogIcon(doc, id, 24), SKILLS[id].name[lang]]))),
      h(doc, 'span', {text: (zh ? '已装配 · ' : 'Equipped · ') +
        (DOCTRINES[profile.doctrines?.active]?.name[lang] || (zh ? '基础' : 'Standard'))}),
    ]),
    h(doc, 'p', {className: 'ff-trial-reward', 'data-testid': 'trial-reward',
      text: earned
        ? (zh ? '✓ 首通奖励已领，重挑战仍有常规战利品。' : '✓ Trial reward claimed. Replays give regular loot.')
        : (zh ? '首次胜利 · 试炼徽记与一颗至高宝石' : 'First win · Trial seal and a Supreme gem')}),
  );
  const preview=earned?null:getTrialRewardPreview(profile,stage);
  if (preview) {
    const effect = id=>formatGemEffect(id,getGemAffixValue(id,'supreme'),lang);
    const affix = effect(preview.affixId);
    const dual = effect(preview.withMedalAffixId);
    const normalLoot = (zh ? '预计词条 · ' : 'Expected affix · ') + affix;
    const extraLoot = (zh ? '同场新获战术勋章时改为 ' : 'With a new style medal · ') + dual;
    panel.body.append(h(doc, 'p', {className: 'ff-trial-affix',
      text: normalLoot + (dual === affix ? '' : '\n' + extraLoot)}));
    const pin=gemProgress(profile);
    if(!preview.full && pin && !pin.met && [preview.affixId,preview.withMedalAffixId].includes(pin.affixId)) {
      const changing=preview.affixId!==preview.withMedalAffixId;
      const guidance=changing
        ?(pin.affixId===preview.withMedalAffixId
          ?(zh?'同场首胜并取得新勋章才能获得追踪宝石。':'Earn a new medal on this first win for your pinned gem.')
          :(zh?'先在普通关取得勋章。试炼首胜时新获勋章会换掉追踪宝石。':'Win the medal in the normal stage first. A new medal on this win changes your pinned reward.'))
        :(zh?'试炼首次胜利将获得追踪宝石。':'Win this trial for the first time to earn your pinned gem.');
      panel.body.append(h(doc,'p',{className:changing?'ff-trial-full':'ff-trial-tip',
        'data-testid':'trial-gem-pin',text:guidance}));
    }
  }
  if(!earned)prizeChoices(ctx,panel,stage,id=>actions.review(stage,id,focused()));
  const focused=chooseTrialGoal(ctx,panel,stage,trackedGoal);
  const normal = btn(ctx, {testid: 'btn-trial-prep', label: zh ? '前往备战' : 'Prepare'});
  normal.addEventListener('click', () => { panel.close(); actions.visit(stage); });
  const start = btn(ctx, {
    testid: 'btn-trial-start', primary: true, className: 'ff-confirm',
    label: zh ? '挑战试炼' : 'Start trial',
  });
  confirmFullBag(ctx,panel,actions,'trial',preview,start);
  start.addEventListener('click', () => {
    if(start.disabled)return;
    const latest=getTrialRewardPreview(ctx.api.getProfile(),stage);
    if(!latest?.unlocked||latest.claimed!==earned||
      (preview&&(latest.freeSlots!==preview.freeSlots||latest.convertedCoins!==preview.convertedCoins||
      latest.affixId!==preview.affixId||latest.withMedalAffixId!==preview.withMedalAffixId))) {
      panel.body.prepend(h(doc,'p',{className:'ff-trial-full',role:'alert',
        text:zh?'奖励已更新，请重新查看。':'Reward changed. Reopen to review.'}));
      panel.body.scrollTop=0;
      return;
    }
    panel.close();
    actions.deploy(stage,focused());
  });
  panel.foot.append(normal, start);
  panel.show();
}

export function trialButton(ctx, stage, actions, source = 'lobby') {
  const {profile, lang, doc} = ctx;
  if (!isFrontierTrialUnlocked(profile, stage)) return null;
  const trial = getFrontierTrial(stage);
  const earned = won(profile, stage);
  const zh = lang === 'zh';
  const button = btn(ctx, {
    testid: 'btn-trial-' + source,
    className: 'ff-trial-btn' + (earned ? ' earned' : ''),
    'aria-haspopup': 'dialog',
  }, [
    navIcon(doc, 'boss_skull', 18),
    h(doc, 'strong', {text: (zh ? '试炼 · ' : 'Trial · ') + trial.name[lang]}),
    h(doc, 'small', {text: earned ? (zh ? '战功 ' : 'Honors ')+featCount(profile,stage)+'/3' : (zh ? '首胜至高宝石' : 'Supreme gem')}),
    h(doc, 'span', {'aria-hidden': true, text: '›'}),
  ]);
  button.addEventListener('click', () => trialDetails(ctx, stage, button, actions));
  return button;
}

export function trialReport(ctx, result) {
  const {doc, lang, profile} = ctx;
  const zh = lang === 'zh';
  const trial = getFrontierTrial(result.stage);
  const cleared = won(profile, result.stage);
  const reward = result.convertedCoins != null
    ? (zh ? `背包已满，折合金币 +${result.convertedCoins}` : `Bag full, +${result.convertedCoins} coins`)
    : (zh ? '至高宝石 · ' : 'Supreme gem · ') + (result.affixId?formatGemEffect(result.affixId,getGemAffixValue(result.affixId,'supreme'),lang):'');
  return h(doc, 'section', {className: 'ff-objective-result' + (cleared ? ' earned' : ''), 'data-testid': 'trial-result'}, [
    h(doc, 'strong', {text: (zh ? '试炼 · ' : 'Trial · ') + trial.name[lang] + `  ${result.medals}/${trialCount}`}),
    h(doc, 'span', {text: result.isNew ? reward : cleared
      ? (zh ? '✓ 首胜奖励已领取' : '✓ First win reward already claimed')
      : trial.hint[lang]}),
    earnedFeats(ctx,result),
  ]);
}

export function recordsButton(ctx, actions) {
  const {doc, profile, lang} = ctx;
  const zh = lang === 'zh';
  const marks = new Set(profile.campaign?.frontierMedals);
  const trials = profile.campaign?.frontierTrials?.length || 0;
  const title = zh ? '战区档案' : 'Frontier record';
  const totals = zh
    ? `应变 ${marks.size}/${markCount}　试炼 ${trials}/${trialCount}`
    : `Marks ${marks.size}/${markCount}  ·  Trials ${trials}/${trialCount}`;
  const button = btn(ctx, {className: 'ff-records-btn', testid: 'btn-frontier-records', 'aria-haspopup': 'dialog'}, [
    navIcon(doc, 'shield', 20), h(doc, 'strong', {text: title}),
    h(doc, 'span', {text: totals}), h(doc, 'b', {text: '›', 'aria-hidden': true}),
  ]);
  button.addEventListener('click', () => {
    const panel = openPanel(ctx, {id: 'frontier-records', trigger: button, title, subtitle: totals});
    const max = highestUnlockedStage(profile);
    panel.body.append(h(doc, 'p', {className: 'ff-record-intro', text: zh
      ? '达成战区目标并获胜，每关首次获得 2 份洗练剂。通关章末首领后可挑战额外试炼。'
      : 'Win and meet a stage objective to earn 2 Solvent once. Beat each chapter boss to open its trial.'}));
    const earnedTotal=FRONTIER_CHAPTERS.reduce((sum,_,i)=>sum+featCount(profile,FRONTIER_START+(i+1)*STAGES_PER_CHAPTER-1),0);
    panel.body.append(h(doc,'strong',{className:'ff-record-honors','data-testid':'trial-honors',
      text:(zh?'试炼战功 ':'Trial honors ')+earnedTotal+'/'+(trialCount*3)}));
    for (const [i, area] of FRONTIER_CHAPTERS.entries()) {
      const start = FRONTIER_START + i * STAGES_PER_CHAPTER;
      const end = start + STAGES_PER_CHAPTER - 1;
      const stages = Array.from({length: STAGES_PER_CHAPTER}, (_, n) => start + n);
      const count = stages.filter(n => marks.has(n)).length;
      const todo = stages.find(n => n <= max && !marks.has(n));
      const stage = todo ?? Math.min(end, Math.max(start, max));
      const trialOpen = isFrontierTrialUnlocked(profile, end);
      const locked = start > max;
      const entry = h(doc, 'section', {
        className: 'ff-record-area' + (locked ? ' locked' : ''),
        style: '--area:' + area.palette.accent,
      }, [
        h(doc, 'div', {className: 'ff-record-name'}, [
          h(doc, 'strong', {text: area[lang]}),
          h(doc, 'small', {text: `${start} – ${end}`}),
          h(doc, 'b', {text: `${count}/${stages.length}`}),
        ]),
        h(doc, 'div', {className: 'ff-record-track', 'aria-hidden': true},
          stages.map(n => h(doc, 'i', {className: marks.has(n) ? 'filled' : ''}))),
      ]);
      if (locked) {
        entry.append(h(doc, 'p', {text: zh ? `通关第 ${start - 1} 关开放` : `Clear stage ${start - 1} to unlock`}));
      } else {
        if (todo) entry.append(h(doc, 'p', {text: getFrontierObjective(todo).goal[lang]}));
        const row = h(doc, 'div', {className: 'ff-record-actions'});
        const visit = btn(ctx, {testid: 'btn-record-stage-' + start, label: stageTitle(stage, zh) + ' ›'});
        visit.addEventListener('click', () => { panel.close(); actions.visit(stage); });
        row.append(visit);
        if (trialOpen) {
          const honors=featCount(profile,end);
          const pending = honors<3;
          const challenge = btn(ctx, {testid: 'btn-record-trial-' + end,
            className: pending ? 'is-pending' : '',
            label: (pending ? '' : '✓ ') + (zh ? '试炼 · ' : 'Trial · ') + getFrontierTrial(end).name[lang]+'  '+honors+'/3'});
          challenge.addEventListener('click', () => {
            trialDetails(ctx, end, challenge, {
              bag() { panel.close(); actions.bag(); },
              review(n,id,goal) { panel.close(); actions.review(n,id,goal); },
              visit(n) { panel.close(); actions.visit(n); },
              deploy(n,focus) { panel.close(); actions.deploy(n,focus); },
            });
          });
          row.append(challenge);
        } else {
          row.append(h(doc, 'span', {text: zh ? `通关 ${end} 解锁试炼` : `Trial after stage ${end}`}));
        }
        entry.append(row);
      }
      panel.body.append(entry);
    }
    panel.foot.remove();
    panel.show();
  });
  return button;
}
