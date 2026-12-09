export const DAILY_SLOTS = [
  { hour: 10, minute: 0, label: '10:00 AM' },
  { hour: 19, minute: 0, label: '7:00 PM' },
  { hour: 21, minute: 0, label: '9:00 PM' },
];

export const NEW_WINDOW_MS = 24 * 60 * 60 * 1000;
export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export function getNextScheduledRun(now = new Date()) {
  const candidates = [];
  for (const dayOffset of [0, 1]) {
    for (const slot of DAILY_SLOTS) {
      const dt = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + dayOffset,
        slot.hour,
        slot.minute,
        0,
        0
      );
      if (dt.getTime() > now.getTime() + 1000) {
        candidates.push({ date: dt, label: slot.label });
      }
    }
  }
  candidates.sort((a, b) => a.date.getTime() - b.date.getTime());
  return candidates[0];
}

export function computeIsNew(jobRecord, nowMs = Date.now()) {
  if (!jobRecord || jobRecord.dismissedNew) return false;
  const firstSeen = Date.parse(jobRecord.firstSeenAt || '');
  if (Number.isNaN(firstSeen)) return false;
  return nowMs - firstSeen < NEW_WINDOW_MS;
}

export function mergeCrawledJobs(
  existingMap,
  incomingJobs,
  triggerLabel,
  nowIso = new Date().toISOString()
) {
  const nowMs = Date.parse(nowIso);
  const nextMap = { ...existingMap };
  const newlyDiscovered = [];

  for (const job of incomingJobs) {
    const prev = nextMap[job.id];
    if (!prev) {
      const record = {
        ...job,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
        discoveredBy: triggerLabel,
        dismissedNew: false,
      };
      nextMap[job.id] = record;
      newlyDiscovered.push(record);
    } else {
      nextMap[job.id] = {
        ...prev,
        ...job,
        firstSeenAt: prev.firstSeenAt,
        discoveredBy: prev.discoveredBy || triggerLabel,
        dismissedNew: Boolean(prev.dismissedNew),
        lastSeenAt: nowIso,
        description: job.description || prev.description || '',
        excerpt: job.excerpt || prev.excerpt || '',
      };
    }
  }

  for (const [id, rec] of Object.entries(nextMap)) {
    const lastSeen = Date.parse(rec.lastSeenAt || rec.firstSeenAt || '');
    if (!Number.isNaN(lastSeen) && nowMs - lastSeen > RETENTION_MS) {
      delete nextMap[id];
    }
  }

  return { nextMap, newlyDiscovered };
}
