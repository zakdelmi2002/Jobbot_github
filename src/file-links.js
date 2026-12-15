import { googleId } from './installation-config.js';

const TTL = 600, MAX_BYTES = 10 * 1024 * 1024;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const err = (error, status, detail = {}) => Response.json({ error, ...detail }, { status, headers: { 'cache-control': 'no-store' } });
const inaccessible = () => err('file_not_accessible', 409, { instruction: 'Téléverse le PDF par POST /api/drive/upload, puis mets son lien dans cv_link ou letter_link.' });

export function driveIdFromLink(link) {
  const bare = googleId(link);
  if (bare) return bare;
  try {
    const u = new URL(link);
    if (u.protocol !== 'https:' || u.username || u.password || u.port ||
        !['drive.google.com', 'docs.google.com'].includes(u.hostname)) return '';
    const m = u.pathname.match(/^\/(?:file|document)\/d\/([^/]+)(?:\/|$)/);
    return googleId(m?.[1] || u.searchParams.get('id'));
  } catch { return ''; }
}

export function safePdfName(displayName, company, kind) {
  const suffix = kind === 'letter' ? 'Lettre.pdf' : 'CV.pdf';
  const name = String(displayName || '').normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 79 - suffix.length).replace(/[_-]+$/g, '');
  return name ? name + '_' + suffix : suffix;
}

async function hash(token) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))),
    b => b.toString(16).padStart(2, '0')).join('');
}

export async function issueFileLink(req, env, agent, { nowSec, logTool }) {
  if (agent !== 'muse') return err('forbidden', 403);
  const b = await req.json().catch(() => null);
  if (!b || !Number.isSafeInteger(b.application_id) || b.application_id <= 0 ||
      !['cv', 'letter'].includes(b.kind)) return err('invalid_request', 400);
  const row = await env.DB.prepare('SELECT cv_link, letter_link FROM applications WHERE id=?').bind(b.application_id).first();
  if (!row) return err('application_not_found', 404);
  const link = row[b.kind === 'cv' ? 'cv_link' : 'letter_link'];
  if (!link || !String(link).trim()) return err('no_file_for_kind', 409);
  const id = driveIdFromLink(link);
  if (!id) return err('bad_drive_link', 409);
  if (driveIdFromLink(row.cv_link)===driveIdFromLink(row.letter_link)) return err('duplicate_documents',409);
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const now = nowSec();
  await env.DB.prepare('DELETE FROM file_links WHERE expires_at < ?').bind(now - 86400).run();
  await env.DB.prepare('INSERT INTO file_links(token_hash, application_id, kind, drive_id, agent, created_at, expires_at) VALUES (?,?,?,?,?,?,?)')
    .bind(await hash(token), b.application_id, b.kind, id, agent, now, now + TTL).run();
  await logTool(env, 'files', 'link', 'app ' + b.application_id + ' ' + b.kind, agent);
  return Response.json({ url: new URL('/f/' + token, req.url).href, expires_in: TTL,
    filename: safePdfName(env.JOBBOT_DISPLAY_NAME, '', b.kind) }, { headers: { 'cache-control': 'no-store' } });
}

async function boundedPdf(response) {
  if (Number(response.headers.get('content-length')) > MAX_BYTES) {
    await response.body?.cancel();
    return { error: 'too_large' };
  }
  const reader = response.body?.getReader();
  if (!reader) return { error: 'not_a_pdf' };
  const parts = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        return { error: 'too_large' };
      }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') return { error: 'not_a_pdf' };
  return { bytes };
}

export async function downloadFileLink(token, env, { nowSec, googleAccessToken }) {
  if (!tokenPattern.test(token)) return err('not_found', 404);
  const key = await hash(token), now = nowSec();
  const row = await env.DB.prepare('SELECT * FROM file_links WHERE token_hash=?').bind(key).first();
  if (!row) return err('not_found', 404);
  if (row.expires_at <= now) return err('expired', 410);
  if (row.used_at !== null) return err('used', 410);
  const claim = await env.DB.prepare('UPDATE file_links SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?')
    .bind(now, key, now).run();
  if (!claim.meta.changes) return err('used', 410);
  const retry = async (code = 'drive_unavailable') => {
    await env.DB.prepare('UPDATE file_links SET used_at=NULL WHERE token_hash=? AND used_at=?').bind(key, now).run();
    return err(code, 503);
  };
  try {
    const access = await googleAccessToken(env);
    if (!access) return await retry('google_not_connected');
    const base = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(row.drive_id);
    const opts = { headers: { authorization: 'Bearer ' + access }, redirect: 'error' };
    const meta = await fetch(base + '?fields=mimeType,name,size', opts);
    if (meta.status >= 500 || meta.status === 429) return await retry();
    if (meta.status === 404 || meta.status === 403) return inaccessible();
    if (!meta.ok) return err('drive_failed', 502);
    const info = await meta.json();
    const isDoc = info.mimeType === 'application/vnd.google-apps.document';
    if (!isDoc && info.mimeType !== 'application/pdf') return err('unsupported_type', 415);
    if (!isDoc && Number(info.size) > MAX_BYTES) return err('too_large', 422);
    const file = await fetch(base + (isDoc ? '/export?mimeType=application/pdf' : '?alt=media'), opts);
    if (file.status >= 500 || file.status === 429) return await retry();
    if (file.status === 404 || file.status === 403) return inaccessible();
    if (!file.ok) return err('drive_failed', 502);
    const pdf = await boundedPdf(file);
    if (pdf.error) return err(pdf.error, 422);
    const filename = safePdfName(env.JOBBOT_DISPLAY_NAME, '', row.kind);
    return new Response(pdf.bytes, { headers: {
      'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="' + filename + '"',
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer'
    } });
  } catch { return await retry(); }
}
