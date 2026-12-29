// One optional supply operation on each of the first twenty chapter finales.
import { STAGES_PER_CHAPTER } from '../shared.js';
import { getGemAffixValue, RARITY_INDEX } from './meta-catalog.js';
import { gemProgress } from '../systems/gem-goal.js';
const text = (zh, en) => Object.freeze({ zh, en });
export const REMATCH_WAVES = Object.freeze([3, 8, 13, 18]);
export const REMATCH_ITEMS = Object.freeze({
  ammo: Object.freeze({ title: text('弹药', 'Ammo'), effect: text('装满弹匣，超载充能 30%', 'Reload and gain 30% Overdrive') }),
  tech: Object.freeze({ title: text('技术', 'Tech'), effect: text('主动技能冷却各减 2.5 秒，无冷却时充能 20%', 'Cut each skill cooldown by 2.5s, or gain 20% charge if all ready') }),
  repair: Object.freeze({ title: text('工程', 'Repair'), effect: text('修墙 8%，额外抵挡 1 击', 'Repair 8% wall HP and block 1 hit') }),
});
const classes = [
  ['fixed', text('旧城补给', 'City supplies'), text('瞄准一侧领取', 'Aim at either side'),
    text('对准任一补给列 0.6 秒领取。', 'Aim in either supply lane for 0.6s to collect it.')],
  ['gate', text('轮换信标', 'Switching beacons'), text('选亮起的一侧', 'Aim at the lit side'),
    text('两列每 1.8 秒轮流亮起。对准亮起的一侧 0.6 秒。', 'The lit lane switches every 1.8s. Hold it for 0.6s.')],
  ['sweep', text('流动补给', 'Moving crates'), text('跟随移动光带', 'Follow a moving lane'),
    text('两个信标左右移动。跟随其中一列 0.6 秒。', 'Both beacons slide. Track either lane for 0.6s.')],
  ['tag', text('追踪信号', 'Marked carriers'), text('跟随标记敌人', 'Track a marked foe'),
    text('跟随被标记的敌人 0.6 秒。敌人消失后，其信标停在原处。', 'Track a marked enemy for 0.6s. Its beacon stays when the enemy is gone.')],
  ['link', text('双向接力', 'Two-way relay'), text('先选一侧，再接对侧', 'Pick one, then link across'),
    text('先对准想取的一侧 0.4 秒，再对准另一侧 0.4 秒，领取第一份。', 'Aim for 0.4s on each side. Collect the supply you aimed at first.')],
];
const prizes = [
  'gun_volley', 'instakill', 'wind_pct_burn', 'opening_draft', 'crit_max_hp',
  'wall_immunity', 'gun_pierce', 'skill_cdr', 'freeze_burn_stacks', 'hit_max_hp',
  'all_pierce', 'ignore_resist', 'laser_pct_burn', 'elec_pct_burn', 'thermo_pct_burn',
  'crit_rate', 'debuff_duration', 'opening_draft', 'gun_volley', 'crit_max_hp',
];
const operations = prizes.map((affixId, i) => {
  const stage = (i + 1) * STAGES_PER_CHAPTER;
  const [kind, title, hint, rule] = classes[Math.floor(i / 4)];
  const rarity = stage === 10 ? 'epic' : stage <= 30 ? 'legendary'
    : stage === 100 || stage >= 130 ? 'supreme' : 'mythic';
  return Object.freeze({ stage, kind, title, hint, rule, affixId, rarity, tracked: stage % 50 === 0 });
});
export function getRematchSpec(stage) {
  if (!Number.isInteger(stage) || stage % STAGES_PER_CHAPTER || stage < 10 || stage > 200) return null;
  return operations[stage / STAGES_PER_CHAPTER - 1];
}
export function isRematchUnlocked(p, stage) {
  if (!getRematchSpec(stage) || !Number.isInteger(p?.campaign?.highestCleared) || p.campaign.highestCleared < stage) return false;
  const key = 'stage_' + stage;
  const valid = n => Number.isInteger(n) && n >= 1 && n <= 3;
  return p.campaign.firstCleared?.[key] === true || p.campaign.firstCleared?.[stage] === true
    || valid(p.campaign.stars?.[key]) || valid(p.campaign.stars?.[stage]);
}
export function rematchReward(p, stage) {
  const spec = getRematchSpec(stage);
  if (!spec) return null;
  const { tracked, rarity, affixId } = spec;
  const target = tracked ? gemProgress(p) : null;
  const matched = !!target && !target.met && RARITY_INDEX[rarity] >= RARITY_INDEX[target.minRarity]
    && getGemAffixValue(target.affixId, rarity) !== null;
  return { affixId: matched ? target.affixId : affixId, rarity, tracked, matched, fallback: affixId };
}
