// Claude review of PR 3 (11/12/2026): degree credit read from the supplied CV
// must recognise French wording (« B. Ing. », « diplômé(e) en génie »), and
// still refuse credit when the CV states no degree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreAts } from './src/ats.js';

const mandate = 'Embedded C, RTOS, microcontrollers. Bachelor degree in civil engineering required.';
const base = 'Embedded C RTOS microcontrollers STM32 drivers Linux';
const score = (cvText) => scoreAts({ title: 'Embedded Software Engineer', mandate, cvText, company: 'X', place: 'Ville Exemple' });

test('bachelor credit: English and French wordings', () => {
  for (const cv of [`${base}. B.Eng. in Civil Engineering`, `${base}. B. Ing. génie civil`, `${base}. Diplômé en génie civil (université)`, `${base}. Diplômée en génie informatique`, `${base}. Baccalauréat en génie`]) {
    const r = score(cv);
    assert.ok(r.covered.includes('Baccalauréat (B.Eng.)'), cv);
  }
});

test('no degree stated: no credit', () => {
  const r = score(base);
  assert.ok(r.missing.includes('Baccalauréat (B.Eng.)'));
});
