// Only installation settings and database values define available domains.
export function validTracks(items) {
  return Array.isArray(items) && items.length > 0 && items.length <= 40 &&
    items.every(t => typeof t === 'string' && t.trim() === t && t.length && t.length <= 80 && !/[\x00-\x1f]/.test(t)) &&
    new Set(items).size === items.length;
}
export async function domains(db, settings) {
  if (validTracks(settings.tracks)) return settings.tracks;
  const {results} = await db.prepare("SELECT track FROM applications WHERE trim(track) <> '' GROUP BY track ORDER BY COUNT(*) DESC, track").all();
  return (results || []).map(r => r.track).filter(Boolean);
}
export function selectedTrack(tracks, url, cookie) {
  let saved;
  try { saved = decodeURIComponent(cookie); } catch {}
  const name = url.searchParams.get('track') ?? saved;
  return tracks.includes(name) ? name : tracks[0] || '';
}
export function domainFilter(track, tracks) {
  if (!track) return {sql:'1', args:[]};
  if (!tracks.includes(track)) return {sql:'0', args:[]};
  return track === tracks[0]
    ? {sql:"(track = ? OR track IS NULL OR track NOT IN (SELECT value FROM json_each(?)))", args:[track,JSON.stringify(tracks)]}
    : {sql:'track = ?',args:[track]};
}
// Preserve unchanged names. A replacement at the same position is a rename.
// Removed names fall back to the first retained domain, never deleting rows.
export function reassign(db, old, next) {
  const map = old.map((t,i) => [t,next[i] && !old.includes(next[i]) ? next[i] : next[0]])
    .filter(([t]) => !next.includes(t));
  if (!map.length) return [];
  return [db.prepare('UPDATE applications SET track = CASE track '+
    map.map(()=> 'WHEN ? THEN ?').join(' ')+' ELSE track END WHERE track IN (SELECT value FROM json_each(?))')
    .bind(...map.flat(),JSON.stringify(map.map(([t])=>t)))];
}
export function scopedQuery(db, filter) {
  return (sql,...args) => {
    const q = db.prepare('WITH selected AS (SELECT * FROM applications WHERE '+filter.sql+') '+sql);
    return filter.args.length || args.length ? q.bind(...filter.args,...args) : q;
  };
}
// Unlinked questions are shared. Support both historic CSV and JSON identifiers.
export const needScope = `(app_ids IS NULL OR app_ids IN ('','*','[]') OR EXISTS (
 SELECT 1 FROM json_each(CASE WHEN json_valid(app_ids) THEN app_ids
 WHEN json_valid('['||app_ids||']') THEN '['||app_ids||']' ELSE '[]' END)
 WHERE value IN (SELECT id FROM selected)))`;
export const pendingScope = `CASE WHEN json_valid(payload) THEN
 (json_extract(payload,'$.app_id') IS NULL OR json_extract(payload,'$.app_id') IN (SELECT id FROM selected))
 AND (json_extract(payload,'$.track') IS NULL OR json_extract(payload,'$.track') IN (SELECT track FROM selected))
 ELSE 1 END`;
