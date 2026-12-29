import { STAGES_PER_CHAPTER, TOTAL_STAGES } from '../shared.js';
import { SKILLS } from '../data/skills.js';
import { GEM_AFFIXES, GEM_PAGE_COUNT } from '../data/meta-catalog.js';
import { DOCTRINES, FRONTIER_START, getDoctrineView, getDoctrineGoal } from '../systems/doctrines.js';
import { getStageSpec } from '../data/expeditions.js';
import { catalogIcon, navIcon } from './icons.js';
import { h, btn, openPanel } from './controls.js';
import { openPresets } from './presets.js';

function preferred(spec) {
  if (spec?.advice || spec?.frontier) return (spec.advice || spec.frontier).doctrine;
  if (spec?.enemies?.some(k => k === 'armored' || k === 'shield')) return 'breach';
  if (spec?.enemies?.some(k => k === 'hyena' || k === 'burrower')) return 'guard';
  return 'arc';
}

const stageLabel = (n, zh) => zh ? `第 ${n} 关` : `Stage ${n}`;

function condition(route, node, zh) {
  const have = node.frontierOnly ? route.frontierMedals : route.medals;
  const range = node.frontierOnly ? (zh ? '远征' : 'frontier ') : '';
  return zh
    ? `${range}勋章 ${have}/${node.required} 或通关第 ${node.unlockStage} 关`
    : `${have}/${node.required} ${range}medals or clear stage ${node.unlockStage}`;
}

export function openTactics(ctx, spec, trigger, onApply, initialRoute=null) {
  const {doc, lang, profile} = ctx;
  const zh = lang === 'zh';
  // All edits are local until Apply. Cancel, Escape, and a tab switch are free.
  const view = getDoctrineView(profile, spec.stage);
  const suggested = preferred(spec);
  let selected = view.routes.find(r => r.id === (initialRoute || view.active || suggested)) || view.routes[0];
  const panel = openPanel(ctx, {
    id: 'tactics', trigger, title: zh ? '战术手册' : 'Tactics',
    subtitle: zh ? '随时免费改配 · 下局生效' : 'Free to change · Applies next run',
  });
  const tabs = h(doc, 'div', {className: 'ff-plan-tabs', role: 'group',
    'aria-label': zh ? '战术路线' : 'Combat styles'});
  panel.header.after(tabs);
  const message = h(doc, 'small', {className: 'ff-plan-error', role: 'alert'});
  const apply = btn(ctx, {primary: true, className: 'ff-confirm', testid: 'btn-tactics-apply'});
  const clear = btn(ctx, {testid: 'btn-tactics-clear', label: zh ? '停用战术' : 'Use standard'});
  const commit = (payload) => {
    const res = ctx.api.act('configureDoctrine', payload);
    if (!res?.ok) {
      message.textContent = ctx.api.t(res?.reason || 'invalidDoctrine');
      return;
    }
    panel.close();
    onApply(res);
  };
  apply.addEventListener('click', () => {
    const {id, picks, page} = selected;
    commit({id, picks, page});
  });
  clear.addEventListener('click', () => commit({id: null}));
  panel.foot.append(message);
  if (view.active) panel.foot.append(clear);
  panel.foot.append(apply);
  const controls = view.routes.map(route => {
    const b = btn(ctx, {
      className: 'ff-plan-tab', testid: `route-${route.id}`, 'data-route': route.id,
    }, [
      catalogIcon(doc, route.icon, 31),
      h(doc, 'span', {}, [
        h(doc, 'strong', {text: route.name[lang]}),
        h(doc, 'small', {text: route.id === view.active
          ? (zh ? '已启用' : 'Equipped')
          : route.id === suggested ? (zh ? '推荐' : 'Suggested') : (zh ? '可选' : 'Available')}),
      ]),
    ]);
    b.addEventListener('click', () => { selected = route; draw(); });
    tabs.append(b);
    return b;
  });

  function draw() {
    const route = selected;
    const {body} = panel;
    panel.dialog.setAttribute('data-route', route.id);
    controls.forEach((button, i) => button.setAttribute('aria-pressed', String(view.routes[i] === route)));
    apply.textContent = zh ? `启用 · ${route.name.zh}` : `Equip ${route.name.en}`;
    body.replaceChildren();
    const target = h(doc, 'section', {className: 'ff-plan-summary'}, [
      h(doc, 'p', {className: 'ff-route-description', text: route.description[lang]}),
      h(doc, 'div', {className: 'ff-medal-goal'}, [
        navIcon(doc, 'shield', 18),
        h(doc, 'strong', {text: route.goal[lang]}),
        h(doc, 'small', {text: route.earned ? (zh ? '本关已获' : 'Earned') : stageLabel(spec.stage, zh)}),
      ]),
    ]);
    const start = spec.chapterIndex * STAGES_PER_CHAPTER + 1;
    const marks = h(doc, 'div', {className: 'ff-medals'});
    for (let i = 0; i < STAGES_PER_CHAPTER; ++i) {
      const n = start + i;
      const done = route.stages.includes(n);
      marks.append(h(doc, 'span', {
        className: (done ? 'earned' : '') + (n === spec.stage ? ' here' : ''),
        'aria-label': stageLabel(n, zh) + (done ? (zh ? '已获' : ' earned') : ''), text: n,
      }));
    }
    target.append(marks, h(doc, 'small', {className: 'ff-plan-reward', text: zh
      ? `本章 ${route.chapterMedals}/10 · 首获勋章掉落专属宝石，第 5、10 枚提质`
      : `${route.chapterMedals}/10 this chapter · Each new medal targets a gem. Quality rises at 5 and 10.`}));
    body.append(target);
    let refreshRecall = () => {};
    if (route.gear) {
      const live = profile.doctrines.routes[route.id];
      const recall = btn(ctx,{className:'ff-recall',testid:'btn-recall-preset','aria-haspopup':'dialog'});
      refreshRecall = () => {
        const pending = route.page !== live.page || route.picks.some((p,i) => p !== live.picks[i]);
        recall.disabled = pending;
        recall.textContent = pending
          ? (zh?'先启用改动，再查看整套':'Apply your edits before recalling a set')
          : (zh?'查看已存套装 · '+route.name.zh+'  ›':'Review '+route.name.en+' loadout  ›');
      };
      recall.addEventListener('click',()=>openPresets(ctx,recall,(action,result)=>{
        panel.close();
        onApply(result);
      },route.id,true));
      refreshRecall();
      body.append(recall);
    }
    const mods = h(doc, 'div', {className: 'ff-plan-mods'});
    route.nodes.forEach((node, index) => {
      const options = h(doc, 'div', {className: 'ff-plan-pair', role: 'group',
        'aria-label': (zh ? '改装 ' : 'Mod ') + (index + 1)});
      const choices = node.options.map((opt, n) => {
        const b = btn(ctx, {
          testid: `mod-${index}-${n}`, className: 'ff-mod',
          disabled: !node.unlocked, pressed: node.unlocked && route.picks[index] === n,
        }, [
          h(doc, 'strong', {text: opt.name[lang]}),
          h(doc, 'span', {text: opt.description[lang]}),
        ]);
        b.addEventListener('click', () => {
          route.picks[index] = n;
          refreshRecall();
          choices.forEach((item, j) => item.setAttribute('aria-pressed', String(j === n)));
        });
        return b;
      });
      options.append(...choices);
      const label = ['I', 'II', 'III', 'IV'][index] + '  ·  ';
      if (node.unlocked) {
        mods.append(h(doc, 'div', {className: 'ff-mod-name', text: label + (zh ? '二选一' : 'Choose one')}), options);
      } else {
        mods.append(h(doc, 'details', {className: 'ff-plan-lock'}, [
          h(doc, 'summary', {}, [
            navIcon(doc, 'lock', 15),
            h(doc, 'span', {text: label + condition(route, node, zh)}),
          ]), options,
        ]));
      }
    });
    body.append(mods);
    const pagePicker = h(doc, 'select', {'data-testid': 'link-page', 'aria-label': zh ? '联动宝石页' : 'Gem preset'});
    const opt = (val, label, selected) => h(doc, 'option', {value: val, text: label, selected});
    pagePicker.append(opt('', zh ? '沿用当前页' : 'Keep current', route.page === null));
    for (let i = 0; i < Math.min(GEM_PAGE_COUNT, profile.gems.pages.length); ++i) {
      const count = Object.values(profile.gems.pages[i].sockets).flat().filter(Boolean).length;
      const text = zh ? `第 ${i+1} 页 · ${count} 颗` : `Page ${i+1} · ${count} gems`;
      pagePicker.append(opt(i, text, route.page === i));
    }
    pagePicker.addEventListener('change', () => {
      route.page = pagePicker.value === '' ? null : Number(pagePicker.value);
      refreshRecall();
    });
    body.append(h(doc, 'section', {className: 'ff-plan-loadout'}, [
      h(doc, 'label', {}, [h(doc, 'strong', {text: zh ? '联动宝石页' : 'Gem preset'}), pagePicker]),
      h(doc, 'p', {text: (zh ? '推荐词条  ' : 'Affixes  ') + route.affixes.map(a => GEM_AFFIXES[a]?.name?.[lang]).filter(Boolean).join(' · ')}),
      h(doc, 'div', {className: 'ff-plan-skills'}, route.skills.map(key => h(doc, 'span', {}, [
        catalogIcon(doc, key, 21), SKILLS[key]?.name?.[lang],
      ]))),
    ]));
    if (!route.gear) {
      body.append(h(doc,'p',{className:'ff-fit-hint',text:zh
        ? '在部件页保存这条路线的套装，即可在此切回整套。'
        : 'Save this loadout in Parts to recall the set here.'}));
    }
    body.append(h(doc, 'small', {className: 'ff-medals-total', text: zh
      ? `${route.name.zh}总勋章 ${route.medals}/${TOTAL_STAGES} · 第 ${FRONTIER_START} 关开启远征`
      : `${route.medals}/${TOTAL_STAGES} ${route.name.en} medals · Frontier starts at ${FRONTIER_START}`}));
    body.scrollTop = 0;
  }
  draw();
  panel.show();
}

export function tacticsButton(ctx, spec, onApply, result = false) {
  const {lang, doc, profile} = ctx;
  const zh = lang === 'zh';
  const active = profile.doctrines?.active;
  const route = DOCTRINES[active];
  const label = zh ? '战术手册' : 'Tactics';
  const title = result ? (route ? (zh ? '调整战术' : 'Edit tactics') : (zh ? '选择战术' : 'Choose tactics')) : label;
  const b = btn(ctx, {
    testid: 'btn-tactics', className: 'ff-tactics-button',
    'aria-haspopup': 'dialog', 'data-route': active || 'standard',
  }, [
    route ? catalogIcon(doc, route.icon, 26) : navIcon(doc, 'skills', 22),
    h(doc, 'span', {}, [
      h(doc, 'strong', {text: title}),
      h(doc, 'small', {text: route ? route.name[lang] : (zh ? '免费切换' : 'Free switch')}),
    ]),
    h(doc, 'span', {text: '›', 'aria-hidden': 'true'}),
  ]);
  b.addEventListener('click', () => openTactics(ctx, spec, b, onApply));
  return b;
}

export function planDebrief(ctx, stage, onApply) {
  const {doc, run, profile, lang} = ctx;
  const zh = lang === 'zh';
  const spec = getStageSpec(stage);
  const result = run.settlement?.doctrine;
  const plan = DOCTRINES[result?.id];
  const lines = [];
  if (plan) {
    const target = result.target || plan.target;
    const previousStage=run.settlement.stageNumber||run.stageNumber;
    const owned=profile.doctrines?.routes?.[result.id]?.stages.includes(previousStage);
    const task=result.shortGoal?.[lang]||getDoctrineGoal(result.id,previousStage)?.shortGoal?.[lang];
    const progress=(task||'')+' '+result.current+(zh?' · 目标 ':' · Goal ')+target;
    const status = result.isNew
      ? (zh ? '新勋章' : 'Medal earned')
      : owned || result.earned ? (zh ? '已有勋章' : 'Already earned') : (zh ? '挑战未完成' : 'Try again');
    lines.push(h(doc,'strong',{text:plan.name[lang]+' · '+status}),
      h(doc,'p',{'data-testid':'debrief-progress',text:progress}));
    if (result.unlockedNodes?.length) {
      lines.push(h(doc, 'p', {text: zh ? '已解锁新改装，打开手册选择分支。' : 'New mod unlocked. Choose a branch.'}));
    }
    if (result.isNew && result.convertedCoins != null) {
      lines.push(h(doc, 'p', {text: (zh ? '宝石背包已满 · 金币 +' : 'Gem bag full · Coins +') + result.convertedCoins}));
    } else if (result.isNew && result.affixId && GEM_AFFIXES[result.affixId]) {
      const gem = GEM_AFFIXES[result.affixId].name[lang];
      lines.push(h(doc, 'p', {text: zh ? `定向掉落 · ${gem}` : `Targeted gem · ${gem}`}));
    } else if (!result.earned && !owned) {
      lines.push(h(doc, 'p', {text: (result.goal || plan.goal)[lang]}));
    }
  } else {
    lines.push(h(doc, 'strong', {text: zh ? '试试新的打法' : 'Pick a combat style'}));
    const suggested = DOCTRINES[preferred(spec)];
    lines.push(h(doc, 'p', {text: (zh ? '推荐' : 'Try ') + suggested.name[lang] + ' · ' + getDoctrineGoal(suggested.id, stage).goal[lang]}));
  }
  if (spec.frontier) lines.push(h(doc, 'p', {text: stageLabel(stage, zh) + ' · ' + spec.frontier.hint[lang]}));
  if (profile.doctrines?.active && result?.id !== profile.doctrines.active) {
    lines.push(h(doc, 'strong', {text: (zh ? '已换装 · ' : 'Equipped · ') + DOCTRINES[profile.doctrines.active].name[lang]}));
  }
  return h(doc, 'section', {className: 'ff-debrief', 'data-testid': 'debrief-tactics'}, [
    h(doc, 'div', {}, lines), tacticsButton(ctx, spec, onApply, true),
  ]);
}
