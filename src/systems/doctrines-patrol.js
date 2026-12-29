// V14 awards 55% of stage coins and 45% of the other base rewards per
// hour. Keep the exact fraction of one item between collections. With the
// final-stage rate and a 12h cap all intermediate values are safe integers.
const HOUR = 3600_000;
const DENOMINATOR = 20 * HOUR;
const RATES = { coins: 11, blueprints: 9, manuals: 9, wallMats: 9, exp: 9 };
const GEM_INTERVAL = 3 * HOUR;
const GEAR_INTERVAL = 4 * HOUR;
const PERIOD = 12 * HOUR;

export function readPatrolCarry(raw) {
  if (raw === undefined) return {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const clean = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key !== 'cycleMs' && !Object.hasOwn(RATES, key)) return null;
    const limit = key === 'cycleMs' ? PERIOD : DENOMINATOR;
    if (!Number.isInteger(value) || value < 0 || value >= limit) return null;
    if (value) clean[key] = value;
  }
  return clean;
}

export function accruePatrol(base, elapsedMs, raw) {
  const prior = readPatrolCarry(raw) || {};
  const earned = {}, carry = {};
  for (const [key, rate] of Object.entries(RATES)) {
    const amount = (prior[key] || 0) + base[key] * rate * elapsedMs;
    earned[key] = Math.floor(amount / DENOMINATOR);
    const remainder = amount % DENOMINATOR;
    if (remainder) carry[key] = remainder;
  }

  // Consume the same random draws in the same order whether the player
  // taps once or many times. A tie at hour 12 awards the gem first.
  const start = prior.cycleMs || 0;
  const end = start + elapsedMs;
  if (end % PERIOD) carry.cycleMs = end % PERIOD;
  let gem = start + GEM_INTERVAL - start % GEM_INTERVAL;
  let gear = start + GEAR_INTERVAL - start % GEAR_INTERVAL;
  const drops = [];
  while (gem <= end || gear <= end) {
    if (gem <= gear) {
      drops.push('gem');
      gem += GEM_INTERVAL;
    } else {
      drops.push('gear');
      gear += GEAR_INTERVAL;
    }
  }
  return {
    earned, carry, drops, gemProgressMs: end % GEM_INTERVAL, gearProgressMs: end % GEAR_INTERVAL,
  };
}
