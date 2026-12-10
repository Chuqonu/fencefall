import { DAMAGE_TYPES } from '../shared.js';
import { ENEMIES, resolveElementResist } from '../data/enemies.js';
import { SKILLS, getSkillMetaPerks, getSkillMetaMultiplier } from '../data/skills.js';

export function wallDamageTimeline(byWave) {
  const waves = [];
  for (const [waveKey, hits] of Object.entries(byWave || {})) {
    const wave = Number(waveKey);
    if (!Number.isSafeInteger(wave) || wave < 1 || !hits || typeof hits !== 'object') continue;
    const enemies = Object.entries(hits)
      .filter(([id, hp]) => Object.hasOwn(ENEMIES, id) && Number.isFinite(hp) && hp > 0)
      .map(([id, hp]) => ({ id, hp }))
      .sort((a, b) => b.hp - a.hp);
    if (enemies.length) waves.push({ wave, enemies, total: enemies.reduce((sum, hit) => sum + hit.hp, 0) });
  }
  return waves.sort((a, b) => a.wave - b.wave);
}

export function bossMatchup(spec, damageByElement, unlockedSkills, skillLevels = {}, skillDamage = {}) {
  const boss = ENEMIES[spec?.boss];
  if (!boss) return null;
  const mix = Object.entries(damageByElement || {})
    .filter(([key, amount]) => (DAMAGE_TYPES.includes(key) || key === 'true') && Number.isFinite(amount) && amount > 0)
    .sort((a, b) => b[1] - a[1]);
  const dominant = mix[0]?.[0] || null;
  const total = mix.reduce((sum, pair) => sum + pair[1], 0);
  function skillAgainstBoss(id) {
    const skill = SKILLS[id];
    const level = skillLevels[id] || 1;
    const canHit = boss.layer !== 'air' || skill.hitsAir || getSkillMetaPerks(id, level).scorchLowAir === true;
    return {
      id, type: skill.damageType, canHit,
      multiplier: canHit ? resolveElementResist(boss, skill.damageType, skill.isBallistic) : 0,
      research: getSkillMetaMultiplier(id, level),
    };
  }
  const options = (unlockedSkills || []).filter(id => Object.hasOwn(SKILLS, id))
    .map(skillAgainstBoss).filter(o => o.canHit)
    .sort((a, b) => b.multiplier - a.multiplier || b.research - a.research);
  const leader = Object.entries(skillDamage)
    .filter(([id, amount]) => Object.hasOwn(SKILLS, id) && Number.isFinite(amount) && amount > 0)
    .sort((a, b) => b[1] - a[1])[0];
  const primary = leader ? skillAgainstBoss(leader[0]) : null;
  const multiplier = boss.resists[dominant] ?? 1;
  const blocked = primary && !primary.canHit ? primary.id : null;
  const ballisticDrag = primary?.canHit && primary.type === dominant && primary.multiplier < multiplier
    ? primary : null;
  const alternative = blocked ? options[0] : options.find(o => o.multiplier > (ballisticDrag?.multiplier ?? multiplier));
  return { boss, dominant, share: total ? Math.round(mix[0][1] / total * 100) : 0, multiplier, alternative, blocked, ballisticDrag };
}
