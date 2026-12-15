// Installation-local calendar helpers. No reliance on the Worker host timezone.
export function installationTimeZone(env = {}) {
  const zone = String(env.JOBBOT_TIME_ZONE || 'UTC').trim() || 'UTC';
  try { dateFormatter(zone); return zone; }
  catch { throw new Error('invalid_installation_timezone'); }
}
const dates = new Map();
function dateFormatter(timeZone) {
  if (!dates.has(timeZone)) dates.set(timeZone, new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', calendar: 'iso8601', numberingSystem: 'latn' }));
  return dates.get(timeZone);
}
function key(formatter, ms) {
  const parts = Object.fromEntries(formatter.formatToParts(new Date(ms)).map(p => [p.type, p.value]));
  return parts.year + '-' + parts.month + '-' + parts.day;
}
export function localDateKey(nowMs, timeZone) {
  return key(dateFormatter(timeZone), nowMs);
}
// Return half-open epoch-second bounds for the local civil date.
// Searching for calendar-day boundaries accommodates ordinary 23/25-hour
// DST days and non-integral UTC offsets without assuming midnight = UTC-5.
export function localDayBounds(nowMs, timeZone) {
  const fmt = dateFormatter(timeZone);
  const date = key(fmt, nowMs);
  const center = Math.floor(nowMs / 1000);
  function boundary(strict) {
    let lo = center - 172800, hi = center + 172800;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const d = key(fmt, mid * 1000);
      if (strict ? d > date : d >= date) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
  return { date, start: boundary(false), end: boundary(true) };
}
