import {getCard, SKILLS} from '../data/skills.js';
import {getStageSpec} from '../data/expeditions.js';
import {DOCTRINES} from '../systems/doctrines.js';
import {activePlan, blueprintPath, planInLobby, PLAN_CARDS, PLAN_UNLOCK_STAGE} from '../systems/blueprints.js';
import {catalogIcon, navIcon} from './icons.js';
import {h, btn, openPanel} from './controls.js';

export const cardLabel = (card, lang) => card?.kind === 'learn'
  ? SKILLS[card.skillId]?.name?.[lang] : card?.name?.[lang] || '';

export function lockLabel(reason, lang) {
  if (!reason) return '';
  const zh = lang === 'zh';
  const skill = SKILLS[reason.skill]?.name?.[lang] || '';
  switch (reason.kind) {
    case 'level': return zh ? `${skill}研究至 Lv.${reason.level}` : `Research ${skill} to Lv.${reason.level}`;
    case 'commander': return zh ? `指挥官 Lv.${reason.level} 解锁${skill}` : `Commander Lv.${reason.level} unlocks ${skill}`;
    case 'conflict': return (zh ? '与本局改装互斥 · ' : 'Conflicts with ') + cardLabel(getCard(reason.opposed), lang);
    case 'slots': return zh ? `技能槽已满，下次为${skill}留一格` : `Slots full. Save room for ${skill} next run.`;
    default: return zh ? '本局暂不可用' : 'Unavailable in this run';
  }
}

function entriesFor(ctx) {
  const {profile, metaStats} = ctx;
  const seen = profile.blueprints?.mastered || {};
  const plan = activePlan(profile);
  const style = DOCTRINES[profile.doctrines?.active];
  const spec = getStageSpec(profile.campaign.selectedStage);
  const suggested = spec.frontier?.skills || spec.advice?.skills || [];
  return PLAN_CARDS.map(card => {
    const path = planInLobby(metaStats, card.id);
    let score = !path.blocked ? 60 - path.steps.length : 0;
    if (!seen[card.id]) score += 12;
    if (card.skillId === 'gun' && ['breach', undefined].includes(style?.id)) score += 8;
    if (style?.skills.includes(card.skillId)) score += 10;
    if (suggested.includes(card.skillId)) score += 6;
    if (plan?.id === card.id) score += 200;
    return {card, path, stage: seen[card.id], score};
  }).sort((a,b) => b.score - a.score);
}

function renderSteps(doc, lang, path) {
  const wrap = h(doc, 'ol', {className: 'ff-path-steps', 'data-testid': 'plan-steps'});
  const steps = [];
  for (const card of path.steps) {
    if (steps.at(-1)?.card === card) steps.at(-1).copies++;
    else steps.push({card, copies: 1});
  }
  for (const {card, copies} of steps) {
    wrap.append(h(doc, 'li', {'data-card-id': card.id}, [
      catalogIcon(doc, card.skillId, 20),
      cardLabel(card, lang) + (copies > 1 ? ' ×' + copies : ''),
    ]));
  }
  return wrap;
}

function openBook(ctx, trigger, onChange, initialId) {
  const {doc, profile, lang} = ctx;
  const zh = lang === 'zh';
  const active = activePlan(profile);
  const style = DOCTRINES[profile.doctrines?.active]?.name[lang] || (zh ? '基础' : 'Standard');
  const entries = entriesFor(ctx);
  const mastered = entries.filter(e => e.stage);
  const panel = openPanel(ctx, {
    id:'build-book', trigger, title: zh ? '构筑手册' : 'Build planner',
    subtitle: style + (zh ? ' · 已掌握 ' : ' · Mastered ') + mastered.length + '/' + entries.length,
  });
  let entry = entries.find(e => e.card.id === initialId) || entries[0];
  const tabs = [
    ['ready', zh ? '可用' : 'Ready', entries.filter(e=>!e.path.blocked)],
    ['evolution', zh ? '进化' : 'Evolve', entries.filter(e=>e.card.kind !== 'combo')],
    ['combo', zh ? '组合' : 'Combos', entries.filter(e=>e.card.kind === 'combo')],
    ['mastered', zh ? '已掌握' : 'Won', mastered],
  ];
  const pageSize = 6;
  let tab = tabs.find(t=>t[2].includes(entry));
  let page = Math.floor(tab[2].indexOf(entry) / pageSize);
  const rail = h(doc,'div',{className:'ff-book-tabs',role:'group','aria-label':zh?'按类型查看':'Filter by type'});
  const preview = h(doc,'section',{className:'ff-book-preview','data-testid':'book-preview','aria-live':'polite'});
  const grid = h(doc,'div',{className:'ff-book-grid'});
  const paging = h(doc,'div',{className:'ff-book-paging'});
  const directions = h(doc, 'p', {className:'ff-book-note',
    text: zh ? '选一项目标，下局可花 1 次刷新把所需卡换入第 3 格。打出进化或组合并通关，即可记录首次掌握。'
      : 'Track a build for your next run. Spend one reroll to put a needed card in slot 3. Win with any evolution or combo to record it.'});
  panel.body.append(preview, rail, grid, paging, directions);

  const message = h(doc,'p',{role:'alert',className:'ff-plan-error'});
  const accept = btn(ctx, {testid:'btn-plan-apply',primary:true,className:'ff-confirm'});
  const clear = btn(ctx, {testid:'btn-plan-clear',label:zh?'取消追踪':'Untrack'});
  const commit = id => {
    const res = ctx.api.act('setBlueprint',{id});
    if (!res.ok) {
      message.textContent = ctx.api.t(res.reason);
      return;
    }
    panel.close();
    onChange();
  };
  clear.addEventListener('click', () => commit(null));
  accept.addEventListener('click', () => {
    if (!entry) return;
    if (active?.id === entry.card.id) panel.close();
    else commit(entry.card.id);
  });
  if (active) panel.foot.append(clear);
  panel.foot.append(accept);
  panel.body.append(message);

  function showTarget() {
    if (!entry) {
      preview.replaceChildren(h(doc,'p',{text:zh?'用进化卡或组合卡通关后，在这里查看掌握记录。':'Win with an evolution or combo to see it here.'}));
      accept.textContent = zh ? '尚无记录' : 'No records';
      accept.disabled = true;
      return;
    }
    const {card, path, stage} = entry;
    const name = cardLabel(card, lang);
    panel.dialog.style.setProperty('--route', SKILLS[card.skillId].color || '#ffc458');
    const earned = stage ? (zh ? `首次掌握 · 第 ${stage} 关` : `Mastered in stage ${stage}`) : '';
    const goal = zh ? '推荐顺序' : 'Build order';
    preview.replaceChildren(
      h(doc,'div',{className:'ff-book-header'}, [
        catalogIcon(doc,card.skillId,46),
        h(doc,'div',{},[
          h(doc,'strong',{'data-testid':'plan-name',text:name}),
          h(doc,'small',{text:earned || SKILLS[card.skillId].name[lang]}),
        ]),
      ]),
      h(doc,'p',{className:'ff-book-description',text:card.description[lang]}),
      path.blocked
        ? h(doc,'p',{className:'ff-book-lock','data-testid':'plan-lock',text:lockLabel(path.blocked,lang)})
        : h(doc,'div',{className:'ff-book-route'},[
          h(doc,'span',{text:goal + ' · ' + (zh ? path.steps.length + ' 张' : path.steps.length + ' picks')}),
          renderSteps(doc,lang,path),
        ]),
    );
    const selected = active?.id === card.id;
    accept.disabled = false;
    accept.textContent = selected ? (zh ? '已追踪 · 返回' : 'Tracking · Done')
      : path.blocked ? (zh ? '设为研究目标' : 'Track research') : (zh ? '下局追踪' : 'Track next run');
  }

  function drawGrid() {
    const items = tab[2];
    const pages = Math.max(1, Math.ceil(items.length / pageSize));
    grid.replaceChildren();
    for (const item of items.slice(page*pageSize, (page+1)*pageSize)) {
      const {card, stage, path} = item;
      const label = cardLabel(card,lang);
      const pick = btn(ctx,{testid:'plan-'+card.id, className:'ff-book-card',
        pressed:item===entry, 'data-card':card.id},[
        catalogIcon(doc,card.skillId,26),
        h(doc,'span',{text:label}),
        path.blocked ? navIcon(doc,'lock',13) : stage ? h(doc,'b',{text:'✓'}) : null,
      ]);
      pick.addEventListener('click',()=>{
        entry=item;
        for (const button of grid.children) button.setAttribute('aria-pressed',String(button===pick));
        showTarget();
        panel.body.scrollTop=0;
      });
      grid.append(pick);
    }
    paging.replaceChildren();
    if (pages>1) {
      const control = (delta,label) => {
        const b=btn(ctx,{disabled:page+delta<0||page+delta>=pages,label,
          testid:delta<0?'btn-book-prev':'btn-book-next'});
        b.addEventListener('click',()=>{
          page+=delta;
          drawGrid();
          grid.firstElementChild?.focus({preventScroll:true});
        });
        return b;
      };
      paging.append(control(-1,zh?'上一页':'Prev'), h(doc,'span',{text:`${page+1} / ${pages}`}), control(1,zh?'下一页':'Next'));
    }
  }
  for (const t of tabs) {
    const b = btn(ctx,{testid:'book-tab-'+t[0],pressed:tab===t,label:t[1]});
    b.addEventListener('click',()=>{
      if (tab===t) return;
      tab=t;
      page=0;
      entry=t[2][0];
      for (const other of rail.children) other.setAttribute('aria-pressed',String(other===b));
      showTarget();
      drawGrid();
    });
    rail.append(b);
  }
  showTarget();
  drawGrid();
  panel.show();
}

export function bookButton(ctx, mode = 'lobby') {
  const {doc, profile, lang, run} = ctx;
  const zh = lang === 'zh';
  const earned = mode==='result' && Array.isArray(run?.settlement?.masteredCards)
    ? run.settlement.masteredCards.filter(id => PLAN_CARDS.includes(getCard(id))) : [];
  const unlocked = profile.campaign?.highestCleared >= PLAN_UNLOCK_STAGE;
  const tracked = activePlan(profile);
  const count = Object.keys(profile.blueprints?.mastered || {}).length;
  let heading = zh ? '构筑手册' : 'Builds';
  let sub = tracked ? cardLabel(tracked,lang) : (zh ? '已掌握 ' : 'Mastered ') + count + '/' + PLAN_CARDS.length;
  if (mode === 'lobby') sub = tracked ? sub : count + '/' + PLAN_CARDS.length;
  if (!unlocked) sub = zh ? '通关第 3 关开放' : 'Clear stage 3';
  if (mode === 'result') {
    const path = blueprintPath(run);
    if (earned.length) {
      heading = zh ? '新掌握' : 'Mastered';
      sub = earned.map(id=>cardLabel(getCard(id),lang)).join(' · ');
      if (!unlocked) sub += zh ? ' · 通关第 3 关开放手册' : ' · Planner opens after stage 3';
    } else if (path) {
      heading = cardLabel(path.target,lang);
      sub = path.complete
        ? (run.phase === 'victory' ? (zh?'已成型 · 更换目标':'Complete · Pick a new goal') : (zh?'已成型，再赢一局即可掌握':'Built. Win with it for a record.'))
        : path.blocked ? lockLabel(path.blocked,lang)
        : (zh ? '下次优先 · ' : 'Try next · ') + cardLabel(path.steps[0],lang);
    }
  }
  const icon = getCard(earned[0])?.skillId || tracked?.skillId;
  const b = btn(ctx, {testid:'btn-builds', className:'ff-book-open ff-book-'+mode,
    'aria-haspopup':unlocked?'dialog':undefined,disabled:!unlocked,title:heading + ' · ' + sub}, [
    icon ? catalogIcon(doc,icon,24) : navIcon(doc,'synergy',19),
    h(doc,'span',{},[h(doc,'strong',{text:heading}),h(doc,'small',{text:sub})]),
    unlocked ? h(doc,'b',{'aria-hidden':true,text:'›'}) : navIcon(doc,'lock',14),
  ]);
  if (unlocked) b.addEventListener('click',()=>openBook(ctx,b,ctx.rerender,earned[0]));
  return b;
}
