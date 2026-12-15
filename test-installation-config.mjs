import test from 'node:test';
import assert from 'node:assert/strict';
import { googleId, installationConfig, accessConfig } from './src/installation-config.js';

test('fresh installation has no personal defaults', () => {
  const c = installationConfig();
  assert.equal(c.sheetUrl, '');
  assert.equal(c.rootFolder, '');
  assert.equal(c.voiceSheet, '');
  assert.equal(c.displayName, '');
  assert.ok(c.folders.every(f => f.id === ''));
  assert.equal(accessConfig(), null);
});
test('Google resource IDs are validated and no credentials are returned', () => {
  const id = 'fixture_id_123';
  const c = installationConfig({ JOBBOT_SHEET_ID: id, JOBBOT_FOLDER_ID: id, JOBBOT_CV_FOLDER_ID: id, GOOGLE_REFRESH_TOKEN: 'fixture-secret' });
  assert.equal(c.sheetUrl, 'https://docs.google.com/spreadsheets/d/' + id + '/edit');
  assert.equal(c.rootFolder, id);
  assert.equal(c.folders[0].id, id);
  assert.ok(!JSON.stringify(c).includes('fixture-secret'));
  assert.equal(googleId('https://example.invalid/file'), '');
  assert.equal(googleId("bad'id"), '');
});
test('installations do not inherit values from one another', () => {
  const a = installationConfig({ JOBBOT_FOLDER_ID: 'fixture_alpha', JOBBOT_DISPLAY_NAME: 'Example A' });
  const b = installationConfig({ JOBBOT_FOLDER_ID: 'fixture_beta' });
  assert.notEqual(a.rootFolder, b.rootFolder);
  assert.equal(b.displayName, '');
});
test('Access accepts only an explicit team origin and audience', () => {
  const aud = 'a'.repeat(64);
  const team = 'https://example.cloudflareaccess.com';
  assert.deepEqual(accessConfig({ ACCESS_TEAM: team + '/', ACCESS_AUD: aud }), { team, aud });
  for (const value of ['http://example.cloudflareaccess.com', team + '.evil.invalid', team + '/path', 'https://!@example.cloudflareaccess.com']) {
    assert.equal(accessConfig({ ACCESS_TEAM: value, ACCESS_AUD: aud }), null);
  }
  assert.equal(accessConfig({ ACCESS_TEAM: team, ACCESS_AUD: 'missing' }), null);
});
