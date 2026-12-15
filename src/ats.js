// JobBot web v0.7 — build 3: ATS score computed in-app (bus 2210/2218).
// Weighting follows Jobscan's order (technical skills first, then degree
// — only when the offer asks for an advanced degree — then job title,
// soft skills, other keywords). No paid API, no account. This is an
// ESTIMATE, labelled as such in the UI; the weekly calibration (point 15)
// checks it against Jobscan's free tool on 4 control jobs.
// Mandates are short French summaries, CVs are FR or EN: matching is
// bilingual (SYN map) and stem-based, so "contrôle" matches "control".
// CV text is supplied by the installation; no personal CV is bundled into the Worker.

// French -> English canonical forms, applied to both sides before matching.
const SYN = {
  ingenierie: 'engineering', genie: 'engineering', electrique: 'electrical',
  electricite: 'electrical', batiment: 'building', controle: 'control',
  systemes: 'systems', logiciel: 'software', materiel: 'hardware',
  reseau: 'network', reseaux: 'networks', essais: 'testing',
  conception: 'design', embarque: 'embedded', micrologiciel: 'firmware',
  verification: 'validation', depannage: 'troubleshooting',
  automatisation: 'automation', electricien: 'electrician',
  electronique: 'electronics', informatique: 'computer',
  commande: 'control', circuits: 'circuit', puissance: 'power',
  postes: 'substation', tension: 'voltage',
  // Build 5.10.2 (ATS gap, 30/11): the FR CVs were missing these skills
  // because the map did not know them (temps reel -> RTOS, debogage ->
  // debugging, capteurs -> sensors, equipe -> team, microcontroleur ->
  // microcontroller). Keys are accent-free: normText strips accents first.
  temps: 'time', reel: 'real', debogage: 'debugging',
  capteurs: 'sensors', actionneurs: 'actuators', equipe: 'team',
  microcontroleur: 'microcontroller', microcontroleurs: 'microcontroller',
};
const SYN_RE = new RegExp('\\b(' + Object.keys(SYN).join('|') + ')\\b', 'g');

export function normText(s) {
  let t = String(s || '').toLowerCase();
  t = t.replace(/c\+\+/g, ' cplusplus ').replace(/c#/g, ' csharp ');
  t = t.normalize('NFD').replace(/[̀-ͯ]/g, '');
  t = t.replace(/[^a-z0-9]+/g, ' ');
  t = ' ' + t.replace(/\s+/g, ' ').trim() + ' ';
  t = t.replace(SYN_RE, (m) => ' ' + SYN[m] + ' ');
  return t.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
}

const wordSet = (arr) => new Set(arr);
const stem = (w) => (w.length >= 5 ? w.slice(0, 5) : w);
const hasWord = (set, w) => {
  if (set.has(w)) return true;
  if (w.length < 4) return false;
  const s = stem(w);
  for (const x of set) if (x.length >= 5 && stem(x) === s) return true;
  return false;
};

// {aliases, cat, w} — cat: tech 3, degree 2, title 2, soft 1, other 1.
const SKILLS = [
  // --- technical: embedded / firmware ---
  { a: ['c', 'cplusplus'], cat: 'tech', w: 3, label: 'C/C++' },
  { a: ['stm32'], cat: 'tech', w: 3, label: 'STM32' },
  { a: ['cortex', 'microcontroller'], cat: 'tech', w: 3, label: 'Microcontrôleurs ARM' },
  { a: ['embedded', 'linux'], cat: 'tech', w: 3, label: 'Linux embarqué' },
  { a: ['yocto'], cat: 'tech', w: 3, label: 'Yocto' },
  { a: ['bsp'], cat: 'tech', w: 3, label: 'BSP' },
  { a: ['firmware'], cat: 'tech', w: 3, label: 'Firmware' },
  { a: ['rtos', 'freertos', 'real', 'time'], cat: 'tech', w: 3, label: 'Temps réel / RTOS' },
  { a: ['drivers'], cat: 'tech', w: 3, label: 'Pilotes (drivers)' },
  { a: ['uart', 'i2c', 'spi'], cat: 'tech', w: 3, label: 'UART / I2C / SPI' },
  { a: ['can', 'j1939', 'uds'], cat: 'tech', w: 3, label: 'CAN / J1939' },
  { a: ['pcb'], cat: 'tech', w: 3, label: 'PCB' },
  { a: ['kicad', 'altium', 'eagle'], cat: 'tech', w: 3, label: 'CAO électronique' },
  { a: ['schematic'], cat: 'tech', w: 3, label: 'Schémas' },
  { a: ['gdb', 'openocd', 'debugging'], cat: 'tech', w: 3, label: 'Débogage sur cible' },
  { a: ['oscilloscope', 'analyzer'], cat: 'tech', w: 3, label: 'Instruments de mesure' },
  { a: ['docker'], cat: 'tech', w: 3, label: 'Docker' },
  { a: ['git'], cat: 'tech', w: 3, label: 'Git' },
  { a: ['cmake'], cat: 'tech', w: 3, label: 'CMake' },
  { a: ['python'], cat: 'tech', w: 3, label: 'Python' },
  { a: ['matlab', 'simulink'], cat: 'tech', w: 3, label: 'MATLAB / Simulink' },
  { a: ['vhdl', 'fpga', 'verilog'], cat: 'tech', w: 3, label: 'FPGA / VHDL' },
  { a: ['labview'], cat: 'tech', w: 3, label: 'LabVIEW' },
  { a: ['sql'], cat: 'tech', w: 3, label: 'SQL' },
  { a: ['csharp'], cat: 'tech', w: 3, label: 'C#' },
  // --- technical: automation / control / power ---
  { a: ['plc'], cat: 'tech', w: 3, label: 'PLC / Automates' },
  { a: ['codesys'], cat: 'tech', w: 3, label: 'CODESYS' },
  { a: ['scada'], cat: 'tech', w: 3, label: 'SCADA' },
  { a: ['dnp3'], cat: 'tech', w: 3, label: 'DNP3' },
  { a: ['hmi'], cat: 'tech', w: 3, label: 'HMI' },
  { a: ['modbus', 'profibus', 'opc'], cat: 'tech', w: 3, label: 'Protocoles industriels' },
  { a: ['instrumentation'], cat: 'tech', w: 3, label: 'Instrumentation' },
  { a: ['control'], cat: 'tech', w: 3, label: 'Contrôle-commande' },
  { a: ['automation'], cat: 'tech', w: 3, label: 'Automatisation' },
  { a: ['distribution', 'grid'], cat: 'tech', w: 3, label: 'Distribution électrique' },
  { a: ['protection', 'relay'], cat: 'tech', w: 3, label: 'Relais de protection' },
  { a: ['substation'], cat: 'tech', w: 3, label: 'Postes électriques' },
  { a: ['autocad', 'revit'], cat: 'tech', w: 3, label: 'AutoCAD / Revit' },
  { a: ['siemens', 'bradley', 'rockwell', 'schneider'], cat: 'tech', w: 3, label: 'Siemens / Allen-Bradley / Schneider' },
  { a: ['sensors', 'actuators'], cat: 'tech', w: 3, label: 'Capteurs / Actionneurs' },
  { a: ['motors', 'drives'], cat: 'tech', w: 3, label: 'Moteurs / Variateurs' },
  { a: ['bench'], cat: 'tech', w: 3, label: 'Bancs d’essai' },
  { a: ['hil'], cat: 'tech', w: 3, label: 'HIL' },
  { a: ['validation'], cat: 'tech', w: 3, label: 'Validation / Vérification' },
  { a: ['commissioning'], cat: 'tech', w: 3, label: 'Mise en service' },
  { a: ['building'], cat: 'tech', w: 3, label: 'Bâtiment', exact: true },
  // --- degree / credential ---
  { a: ['oiq', 'cpi'], cat: 'degree', w: 2, label: 'OIQ / CPI' },
  // --- soft skills ---
  { a: ['bilingual', 'bilingue'], cat: 'soft', w: 1, label: 'Bilingue FR/EN' },
  { a: ['teamwork', 'team'], cat: 'soft', w: 1, label: 'Travail d’équipe' },
  { a: ['communication'], cat: 'soft', w: 1, label: 'Communication' },
  { a: ['solving'], cat: 'soft', w: 1, label: 'Résolution de problèmes' },
  { a: ['autonomous', 'autonome'], cat: 'soft', w: 1, label: 'Autonomie' },
  { a: ['organized', 'rigorous', 'rigoureux'], cat: 'soft', w: 1, label: 'Rigueur / Organisation' },
  { a: ['leadership'], cat: 'soft', w: 1, label: 'Leadership' },
];

// Missing labels are French for the UI; offers are often English. Map each
// label to the offer-side aliases so the ATS-edit filter can match
// "Schémas" in a mandate that says "schematic" (14/12 fix: French labels
// were dropped before reaching the AI, so it proposed nothing).
const DISPLAY = { cplusplus: 'C++', csharp: 'C#', stm32: 'STM32', rtos: 'RTOS',
  freertos: 'FreeRTOS', uart: 'UART', i2c: 'I2C', spi: 'SPI', can: 'CAN',
  j1939: 'J1939', uds: 'UDS', pcb: 'PCB', kicad: 'KiCad', altium: 'Altium',
  gdb: 'GDB', openocd: 'OpenOCD', plc: 'PLC', codesys: 'CODESYS',
  scada: 'SCADA', dnp3: 'DNP3', hmi: 'HMI', modbus: 'Modbus',
  profibus: 'PROFIBUS', opc: 'OPC', hil: 'HIL', matlab: 'MATLAB',
  simulink: 'Simulink', vhdl: 'VHDL', fpga: 'FPGA', verilog: 'Verilog',
  labview: 'LabVIEW', sql: 'SQL', docker: 'Docker', git: 'Git',
  cmake: 'CMake', python: 'Python', yocto: 'Yocto', bsp: 'BSP',
  autocad: 'AutoCAD', revit: 'Revit', siemens: 'Siemens', bradley: 'Allen-Bradley',
  rockwell: 'Rockwell', schneider: 'Schneider', oiq: 'OIQ', cpi: 'CPI' };
export const SKILL_TERMS = new Map(SKILLS.map((sk) => [sk.label,
  sk.a.map((al) => DISPLAY[al] || (al[0].toUpperCase() + al.slice(1)))]));

const ADVANCED_DEGREE = ['master', 'maitrise', 'phd', 'doctorat', 'msc', 'meng'];
const DEGREE_OK = ['bachelor', 'baccalaureat', 'beng', 'undergraduate'];

const STOP = new Set(('the and for with you are this that from into your will our has have not was were been being would could should may might must shall does did done is am be of to in on at by a an as or if it its these those they his her their our your my me him them us i'.split(' ').concat(
  'des les une un du de la le au aux et ou pour dans sur avec par plus pas ce cette ces son sa ses qui que quoi dont est sont etre avoir'.split(' '))));

// Fit from four control samples. Use leave-one-out error to interpret
// the borderline band. Calibration does not change the minimum score.
export const ATS_CALIBRATION = { slope: 1.0485, intercept: -10.63, target: 'v9', controls: 4, inSampleMae: 8.75, looMae: 16.1, looMaeUncapped: 20.5, borderline: 16 };
export const calibrateScore = (raw) => raw == null ? null
  : Math.max(0, Math.min(100, Math.round(ATS_CALIBRATION.slope * raw + ATS_CALIBRATION.intercept)));

// Minimum 70 (the owner, voice message 1, 30/11): a CV scoring below 70 for
// a job must not go out until fixed (Muse sends the minimal text to
// correct, Muse rebuilds the PDF). Honest caveat, from the 30/11
// investigation: interviews averaged 66 on this scale vs refusals 55, so
// 70 sits above the interview mean — the gate is strict by his choice.
export const ATS_MINIMUM = 70;
// A missing or malformed stored threshold must not silently become zero.
export function parseAtsMinimum(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const raw = String(value);
  if (!/^(?:0|[1-9][0-9]?|100)$/.test(raw)) return null;
  return Number(raw);
}
export const atsBelowMinimum = (score, minimum = ATS_MINIMUM) => score != null && score < minimum;

export function scoreAts({ title, mandate, cvText, company, place, minimum = ATS_MINIMUM }) {
  const mWords = normText(mandate || '');
  const cvWords = wordSet(normText(cvText || ''));
  const tWords = normText(title || '');
  if (!mWords.length || !cvWords.size) return { score: null, raw: null, covered: [], missing: [], note: 'Mandat ou CV manquant.' };
  const mSet = wordSet(mWords);
  const covered = [], missing = [];
  let tot = 0, got = 0;
  const skillWords = new Set(SKILLS.flatMap((s) => s.a));
  for (const s of SKILLS) {
    // exact: true (Bâtiment) needs the whole word: stem matching made
    // "build" (automated build) and "buildroot" count as "building".
    const inMandate = s.exact ? s.a.some((al) => mSet.has(al)) : s.a.some((al) => hasWord(mSet, al));
    if (!inMandate) continue;
    tot += s.w;
    const inCv = s.exact ? s.a.some((al) => cvWords.has(al)) : s.a.some((al) => hasWord(cvWords, al));
    if (inCv) { got += s.w; covered.push(s.label); }
    else missing.push(s.label);
  }
  // Degree credit must come from the supplied CV, not an installation-specific assumption.
  const adv = ADVANCED_DEGREE.some((d) => hasWord(mSet, d));
  const bac = DEGREE_OK.some((d) => hasWord(mSet, d));
  if (adv || bac) {
    tot += 2;
    const label = adv ? 'Diplôme avancé (maîtrise/PhD)' : 'Baccalauréat (B.Eng.)';
    const degree = adv ? ADVANCED_DEGREE : [...DEGREE_OK, ...ADVANCED_DEGREE];
    // French CVs often state the degree as « B. Ing. » or « diplômé(e) en
    // génie … » without the word baccalauréat (review of PR 3: the
    // FR CVs lost 12 points without this).
    const normCv = ' ' + normText(cvText || '').join(' ') + ' ';
    const bachelorForm = /\b(?:b eng|b sc|b ing|diplomee? en (?:genie|engineering)|bachelor s)\b/.test(normCv);
    if (degree.some(d => cvWords.has(d)) || (!adv && bachelorForm)) {
      got += 2; covered.push(label);
    } else missing.push(label);
  }
  // Job title: ONE requirement (weight 2), partial credit by fraction of
  // title words found in the CV.
  const tw = [...new Set(tWords.filter((w) => w.length > 2 && !STOP.has(w) && !skillWords.has(w)))];
  if (tw.length) {
    const found = tw.filter((w) => hasWord(cvWords, w)).length;
    tot += 2;
    got += (2 * found) / tw.length;
    if (found === tw.length) covered.push('Titre du poste');
    else if (found) missing.push('Titre du poste (partiel : ' + tw.filter((w) => !hasWord(cvWords, w)).join(', ') + ')');
    else missing.push('Titre du poste');
  }
  // Other frequent content words in the mandate (weight 1, max 4 total).
  // Build 5.10.2: exclude the place words too (a city like Ottawa is not a
  // skill) and a small generic stop-list (work, service, block, mise...),
  // which used to add up to 4 points of pure noise.
  const OTHER_STOP = new Set(['work', 'service', 'block', 'mise', 'securite', 'security',
    // Build 5.10.4 (recalibration, 01/12): generic domain words are not
    // skills — on a short sample 'electrical' + 'engineering'
    // alone were worth 2 of 9 points, and '2026' counted as a keyword.
    // They inflated the score without saying anything about fit.
    'electrical', 'engineering', 'design', 'project', 'projects',
    'projet', 'projets', 'system', 'systems', 'technical', 'development',
    'experience', 'technology', 'technologies']);
  const companyWords = new Set(normText(company || ''));
  const placeWords = new Set(normText(place || ''));
  const freq = {};
  for (const w of mWords) {
    if (/^\d+$/.test(w)) continue; // years and numbers are not keywords
    if (w.length > 3 && !STOP.has(w) && !OTHER_STOP.has(w) && !skillWords.has(w) && !companyWords.has(w) && !placeWords.has(w)) freq[w] = (freq[w] || 0) + 1;
  }
  const others = Object.entries(freq).filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w);
  for (const w of others) {
    tot += 1;
    if (hasWord(cvWords, w)) { got += 1; covered.push(w); }
    else missing.push(w);
  }
  const raw = tot ? Math.round((got / tot) * 100) : null;
  const score = calibrateScore(raw);
  return { score, raw, covered, missing, note: 'Estimation calculée dans l’appli, calibrée sur l’échelle v9 (4 postes de contrôle). Erreur moyenne 8,75 en échantillon, 16,1 en validation croisée (leave-one-out) : les scores entre 61 et 86 sont à lire comme limites, pas comme un verdict net. Minimum ' + minimum + ' exigé avant envoi.' };
}
