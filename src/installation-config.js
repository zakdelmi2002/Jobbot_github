// Per-installation configuration. Never pass the entire env to a response.
const idPattern = /^[A-Za-z0-9_-]{10,150}$/;
export function googleId(value) {
  return typeof value === 'string' && idPattern.test(value.trim()) ? value.trim() : '';
}
export function installationConfig(env = {}) {
  const sheetId = googleId(env.JOBBOT_SHEET_ID);
  const folders = [
    ['CV génériques', 'JOBBOT_CV_FOLDER_ID'],
    ['CV ciblés', 'JOBBOT_TARGETED_CV_FOLDER_ID'],
    ['CV enseignement', 'JOBBOT_TEACHING_CV_FOLDER_ID'],
    ['Lettres de motivation', 'JOBBOT_LETTERS_FOLDER_ID'],
    ['Offres et mandats', 'JOBBOT_POSTINGS_FOLDER_ID'],
    ['Formations', 'JOBBOT_TRAINING_FOLDER_ID'],
    ['Suivi', 'JOBBOT_TRACKING_FOLDER_ID'],
  ].map(([name, key]) => ({ name, id: googleId(env[key]) }));
  return {
    sheetUrl: sheetId ? 'https://docs.google.com/spreadsheets/d/' + sheetId + '/edit' : '',
    rootFolder: googleId(env.JOBBOT_FOLDER_ID),
    voiceSheet: googleId(env.JOBBOT_VOICE_SHEET_ID),
    folders,
    displayName: typeof env.JOBBOT_DISPLAY_NAME === 'string' ? env.JOBBOT_DISPLAY_NAME.trim().replace(/[\r\n]/g, ' ').slice(0, 150) : '',
  };
}
export function accessConfig(env = {}) {
  const team = typeof env.ACCESS_TEAM === 'string' ? env.ACCESS_TEAM.trim().replace(/\/$/, '') : '';
  const aud = typeof env.ACCESS_AUD === 'string' ? env.ACCESS_AUD.trim() : '';
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/i.test(team) || !/^[a-f0-9]{64}$/i.test(aud)) return null;
  return { team, aud };
}
