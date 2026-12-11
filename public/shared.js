export const $ = (selector, root = document) => root.querySelector(selector);
export const escape = value => String(value ?? '').replace(/[&<>"']/g,c => (
  {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const formatCode = code => code.match(/.{1,4}/g).join('-');
export const timeText = ms => {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(secs/60).toString().padStart(2,'0')+':'+(secs%60).toString().padStart(2,'0');
};
export const hour = ms => new Intl.DateTimeFormat('de-AT',{hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'Europe/Vienna'}).format(ms);
let serverTime = 0, sampled = 0;
export function syncClock(now) { serverTime = now; sampled = performance.now(); }
export function now() { return serverTime + performance.now() - sampled; }
export function notify(message, error = false) {
  const box = $('#feedbackBox');
  box.textContent = message;
  box.className = message ? 'feedback '+(error ? 'error' : 'success') : '';
}
export async function api(route, token, body) {
  const init = {headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(8000)};
  if (body !== undefined) {
    init.method='POST'; init.headers['Content-Type']='application/json'; init.body=JSON.stringify(body);
  }
  let response;
  try { response = await fetch('/api/'+route,init); }
  catch { throw new Error('Verbindung zum Spielserver unterbrochen.'); }
  let result;
  try { result = await response.json(); } catch { throw new Error('Der Spielserver ist derzeit nicht erreichbar.'); }
  if (!response.ok) {
    const error = new Error(result.error || 'Anfrage fehlgeschlagen.'); error.status=response.status; throw error;
  }
  if (result.now !== undefined) syncClock(result.now);
  return result;
}
export function ticker(round) {
  return round.status === 'waiting' ? '15:00' : timeText(round.end-now());
}
export function formData(form) { return Object.fromEntries(new FormData(form)); }
