import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenEncryptionReady, googleScopes, sealRefreshToken, openRefreshToken } from './src/google-security.js';

const config = () => ({
  GOOGLE_CLIENT_ID: 'fixture-client',
  GOOGLE_TOKEN_ENCRYPTION_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'),
});
test('Google scopes are minimal until each Gmail permission is enabled', () => {
  assert.deepEqual(googleScopes({}), ['https://www.googleapis.com/auth/drive.file']);
  assert.deepEqual(googleScopes({ GOOGLE_GMAIL_READ_ALLOWED: '1' }), ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/gmail.readonly']);
  assert.deepEqual(googleScopes({ GOOGLE_GMAIL_SEND_ALLOWED: '1' }), ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/gmail.send']);
  assert.equal(googleScopes({ GOOGLE_GMAIL_SEND_ALLOWED: 'true' }).length, 1);
});
test('AES-GCM round trip uses a different IV for each encryption', async () => {
  const env = config();
  assert.equal(tokenEncryptionReady(env), true);
  const a = await sealRefreshToken(env, 'synthetic-token');
  const b = await sealRefreshToken(env, 'synthetic-token');
  assert.notEqual(a, b);
  assert.ok(!a.includes('synthetic-token'));
  assert.equal(await openRefreshToken(env, a), 'synthetic-token');
  assert.equal(await openRefreshToken(env, b), 'synthetic-token');
});
test('wrong installation key or client cannot decrypt', async () => {
  const env = config();
  const sealed = await sealRefreshToken(env, 'synthetic-token');
  assert.equal(await openRefreshToken(config(), sealed), null);
  assert.equal(await openRefreshToken({ ...env, GOOGLE_CLIENT_ID: 'different-client' }, sealed), null);
});
test('tampered ciphertext and legacy plaintext are refused', async () => {
  const env = config();
  const sealed = await sealRefreshToken(env, 'synthetic-token');
  const parts = sealed.split('.');
  parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
  assert.equal(await openRefreshToken(env, parts.join('.')), null);
  assert.equal(await openRefreshToken(env, 'legacy-plaintext'), null);
});
test('missing encryption key fails closed', async () => {
  assert.equal(tokenEncryptionReady({}), false);
  await assert.rejects(sealRefreshToken({}, 'synthetic-token'));
  assert.equal(await openRefreshToken({}, 'v1.invalid.invalid'), null);
});
