import { getRematchSpec, isRematchUnlocked, rematchReward } from '../data/rematch.js';
import { getRematchStatus } from './rematch.js';

const object = x => x !== null && typeof x === 'object' && !Array.isArray(x)
  && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const integer = (x, low, high) => Number.isSafeInteger(x) && x >= low && x <= high;

export function readRematches(profile) {
  const source = profile?.campaign?.rematches;
  if (source === undefined) return {};
  if (!object(source) || Object.keys(source).length > 20) return null;
  const clean = {};
  for (const [key, value] of Object.entries(source)) {
    const n = Number(key);
    if (String(n) !== key || !isRematchUnlocked(profile, n) || (value !== 1 && value !== 3)) return null;
    clean[key] = value;
  }
  return clean;
}

export function rematchReceiptValid(receipt, stage) {
  const r = receipt?.rematch;
  if (r === null || r === undefined) return true;
  const spec = getRematchSpec(stage);
  if (!spec || !object(r) || r.stage !== stage || r.kind !== spec.kind || r.total !== 4 || r.target !== 3
      || !integer(r.saved, 0, 4) || !object(r.counts) || receipt.trial || receipt.frontier
      || !['met', 'perfect', 'achieved', 'isNew', 'newMastery', 'claimed', 'mastered'].every(k => typeof r[k] === 'boolean')) return false;
  const numbers = ['ammo', 'tech', 'repair'].map(k => r.counts[k]);
  const varied = numbers.every(n => n > 0);
  if (Object.keys(r.counts).length !== 3 || !numbers.every(n => integer(n, 0, 4)) || numbers.reduce((a, b) => a + b, 0) !== r.saved
      || r.met !== (r.saved >= 3) || r.perfect !== (r.saved === 4 && varied)
      || r.achieved !== (receipt.result === 'victory' && r.met)
      || (r.isNew && (!r.achieved || !r.claimed)) || (r.mastered && !r.claimed)
      || (r.newMastery && (!r.perfect || !r.achieved || !r.mastered))) return false;
  if (!r.isNew) return r.reward === null && r.gemId === null && r.convertedCoins === 0;
  const first = receipt.gemDrops?.[0];
  if (!object(first) || !object(r.reward) || r.reward.affixId !== first.affixId
      || r.reward.rarity !== spec.rarity || first.rarity !== spec.rarity
      || r.reward.tracked !== spec.tracked || r.reward.fallback !== spec.affixId
      || typeof r.reward.matched !== 'boolean' || (r.reward.matched && !spec.tracked)
      || (!r.reward.matched && spec.affixId !== first.affixId)) return false;
  return first.autoConverted === true
    ? r.gemId === null && integer(r.convertedCoins, 0, 350) && first.coins === r.convertedCoins
    : r.gemId === first.id && r.convertedCoins === 0;
}

export function createRematches({ limit, coinMax, convert, createGem }) {
  function preview(profile, stage) {
    const spec = getRematchSpec(stage);
    if (!spec) return null;
    const reward = rematchReward(profile, stage);
    const prior = profile?.campaign?.rematches?.[stage] || 0;
    const freeSlots = Math.max(0, limit - (profile?.gems?.bag?.length || 0));
    const room = Math.max(0, coinMax - (profile?.currencies?.coins || 0));
    return {
      ...spec, unlocked: isRematchUnlocked(profile, stage),
      claimed: !!(prior & 1), mastered: !!(prior & 2), reward,
      target: 3, total: 4, freeSlots, full: !freeSlots,
      convertedCoins: prior || freeSlots ? 0 : Math.min(room, convert(reward.rarity)),
    };
  }

  function settle(profile, s, result, drops, rng) {
    if (!profile || !s.systems?.rematch || s.endless || s.trial) return null;
    const view = getRematchStatus(s);
    if (!view) return null;
    const { stage, kind, total, target, saved, counts, met, perfect } = view;
    const achieved = result === 'victory' && met;
    const prior = profile.campaign.rematches?.[stage] || 0;
    const isNew = achieved && !(prior & 1);
    const newMastery = achieved && perfect && !(prior & 2);
    const next = prior | (achieved ? 1 : 0) | (newMastery ? 2 : 0);
    if (next !== prior) {
      profile.campaign.rematches ??= {};
      profile.campaign.rematches[stage] = next;
    }
    const resultView = {
      stage, kind, total, target, saved, counts, met, perfect, achieved, isNew, newMastery,
      claimed: !!(next & 1), mastered: !!(next & 2), reward: null, gemId: null, convertedCoins: 0,
    };
    if (isNew) {
      // The announced reward is tied to the starting pin, even if the
      // destination save or another drop already met the target.
      const reward = rematchReward(s.profileSnapshot, stage);
      const gem = createGem(profile, { affixId: reward.affixId, rarity: reward.rarity, rng });
      resultView.reward = reward;
      if (gem.autoConverted) resultView.convertedCoins = gem.coins;
      else resultView.gemId = gem.id;
      drops.push(gem);
    }
    return resultView;
  }

  return { preview, settle };
}
