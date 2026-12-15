import test from 'node:test';
import assert from 'node:assert/strict';
import { passSchedule, passHealth } from './src/v512.js';

const settings = {
  pass_read_midnight_time: '00:00', pass_search_time: '05:00',
  pass_sweep_morning_time: '09:00', pass_contacts_time: '09:00',
  pass_send_time: '10:00', pass_read_noon_time: '12:00',
  pass_sweep_evening_time: '17:00',
  pass_validation_time: '06:00', pass_ats_time: '07:00',
  confirmed_times: { read_midnight: '00:00', search: '05:00', sweep_morning: '09:00', contacts: '09:00', send: '10:00', read_noon: '12:00', sweep_evening: '17:00' },
};

test('validation and ATS are merged into the send pass', () => {
  const s = passSchedule(settings);
  assert.deepEqual(s.map((x) => x.pass), ['read_midnight', 'search', 'sweep_morning', 'contacts', 'send', 'read_noon', 'sweep_evening']);
  assert.match(s.find((x) => x.pass === 'send').label, /CV sous 70, score ATS/);
});

test('voluntary search pause is shown, not missing', () => {
  const s = passSchedule({ ...settings, search_paused_until: '2026-12-17T20:00:00-05:00', search_pause_reason: 'file à écouler' })
    .map((r) => ({ ...r, paused_active: r.pass === 'search' }));
  const health = passHealth(s, {}, 450, new Set(s.map((x) => x.pass)));
  assert.equal(health.find((x) => x.pass === 'search').state, 'paused');
  assert.equal(health.find((x) => x.pass === 'search').paused_until, '2026-12-17T20:00:00-05:00');
});
