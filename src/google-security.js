// Google grant material belongs to one installation. Keys are Worker secrets.
const PREFIX = 'v1';
const enc = bytes => {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const dec = value => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('invalid_base64url');
  const s = value.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(s + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
  if (enc(bytes) !== value) throw new Error('invalid_base64url');
  return bytes;
};
export function tokenEncryptionReady(env = {}) {
  try { return dec(env.GOOGLE_TOKEN_ENCRYPTION_KEY).length === 32 && Boolean(env.GOOGLE_CLIENT_ID); }
  catch { return false; }
}
export function googleScopes(env = {}) {
  const scopes = ['https://www.googleapis.com/auth/drive.file'];
  if (env.GOOGLE_GMAIL_READ_ALLOWED === '1') scopes.push('https://www.googleapis.com/auth/gmail.readonly');
  if (env.GOOGLE_GMAIL_SEND_ALLOWED === '1') scopes.push('https://www.googleapis.com/auth/gmail.send');
  return scopes;
}
const aad = env => new TextEncoder().encode('jobbot-google-refresh-v1:' + String(env.GOOGLE_CLIENT_ID));
async function key(env) {
  if (!tokenEncryptionReady(env)) throw new Error('google_token_encryption_not_configured');
  return crypto.subtle.importKey('raw', dec(env.GOOGLE_TOKEN_ENCRYPTION_KEY), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function sealRefreshToken(env, token) {
  if (typeof token !== 'string' || !token || token.length > 16384) throw new Error('invalid_refresh_token');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(env) }, await key(env), new TextEncoder().encode(token));
  return [PREFIX, enc(iv), enc(new Uint8Array(ciphertext))].join('.');
}
export async function openRefreshToken(env, sealed) {
  try {
    const parts = String(sealed || '').split('.');
    if (parts.length !== 3 || parts[0] !== PREFIX || parts[2].length > 22000) return null;
    const iv = dec(parts[1]);
    if (iv.length !== 12) return null;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad(env) }, await key(env), dec(parts[2]));
    return new TextDecoder().decode(plain) || null;
  } catch { return null; }
}
