// The V14 reader accepts 2,000 recent IDs and preserves root extensions.
// Store only paid run IDs in older history. A battle never needs copies
// of that archive or of unrelated settlement reports.
export const RECENT_PAID_LIMIT = 2000;
export const PAID_HISTORY_LIMIT = 8192;
const ARCHIVE_LIMIT = PAID_HISTORY_LIMIT - RECENT_PAID_LIMIT;
const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9._:-]{1,96}$/.test(id);

export function paidHistory(profile, receipts = []) {
  const { settledRuns = [], settledArchive = [] } = profile || {};
  for (const list of [settledRuns, settledArchive, receipts]) {
    if (!Array.isArray(list) || list.length > PAID_HISTORY_LIMIT || !list.every(validId)) return null;
  }
  // A sparse old save may still carry the original receipt even if the
  // corresponding ID was absent from its list. Keep that proof before
  // compacting a transfer. Existing recent IDs retain their original order.
  const records = new Set();
  for (const list of [settledArchive, settledRuns]) {
    for (const id of list) {
      if (records.has(id)) records.delete(id);
      records.add(id);
    }
  }
  for (const id of receipts) records.add(id);
  const ids = [...records].slice(-PAID_HISTORY_LIMIT);
  const out = { settledRuns: ids.slice(-RECENT_PAID_LIMIT) };
  if (ids.length > RECENT_PAID_LIMIT) out.settledArchive = ids.slice(0, -RECENT_PAID_LIMIT);
  return out;
}

export function hasPaidId(profile, id) {
  return (Array.isArray(profile?.settledRuns) && profile.settledRuns.includes(id))
    || (Array.isArray(profile?.settledArchive) && profile.settledArchive.includes(id));
}

// Called only after the duplicate check. Never shrink the campaign or
// receipt records while rotating the bounded list of recorded payouts.
export function appendPaidId(profile, id) {
  profile.settledRuns ??= [];
  profile.settledRuns.push(id);
  if (profile.settledRuns.length <= RECENT_PAID_LIMIT) return;
  const archive = profile.settledArchive ??= [];
  archive.push(...profile.settledRuns.splice(0, profile.settledRuns.length - RECENT_PAID_LIMIT));
  if (archive.length > ARCHIVE_LIMIT) archive.splice(0, archive.length - ARCHIVE_LIMIT);
}

export function battleProfile(profile, id) {
  const { settledArchive, settlementLedger, ...battle } = profile;
  battle.settlementLedger = {};
  const prior = settlementLedger?.[id];
  const archived = Array.isArray(settledArchive) && settledArchive.includes(id);
  if ((archived || prior?.runId === id) && !battle.settledRuns?.includes(id)) {
    battle.settledRuns = [...(battle.settledRuns || []).slice(1 - RECENT_PAID_LIMIT), id];
  }
  return battle;
}
