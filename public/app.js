import {$,escape as e,formatCode,timeText,hour,now,notify,api,ticker,formData} from './shared.js';

import {same,reconcileDraft} from './draft.mjs';

const app = $('#app');
const STORE = 'kipferl.v1.';
let token, state, catalog, draft, online = true, busy = false, resume = false, showBoard = false;
let lastMarkup = '', timer, pending = Promise.resolve(), refreshQueued = false, autoSeal = false;
const copy = value => JSON.parse(JSON.stringify(value));
const complete = board => board.filter(pair => pair.every(Boolean)).length;
const draftKey = () => STORE+'draft.'+state.round.id+'.'+state.team.id;
const sealedCode = () => sessionStorage.getItem(STORE+'seal');
function queue(fn) {
  const operation = pending.then(fn);
  pending = operation.catch(() => {});
  return operation;
}
function persist() {
  if (draft) localStorage.setItem(draftKey(),JSON.stringify(draft));
  else if (state.team) localStorage.removeItem(draftKey());
}
function currentBoard() { return draft?.board ?? state.team.board; }
function currentMarks() { return draft?.marks ?? state.team.marks; }
function mutable() {
  return state?.team && state.round.status === 'running' && now() < state.round.end && state.team.finished === null;
}
function restoreDraft() {
  try { return JSON.parse(localStorage.getItem(draftKey())); } catch { return null; }
}
function accept(next) {
  const old = state;
  const changedTeam = !old || old.round.id !== next.round.id || old.team?.id !== next.team?.id;
  state = next;
  if (next.catalog) catalog=next.catalog;
  const t = state.team;
  if (changedTeam) {
    draft = t ? restoreDraft() : null; showBoard=false;
    if (old && old.round.id !== next.round.id) {
      sessionStorage.removeItem(STORE+'seal'); notify('Die Spielleitung hat eine neue Runde vorbereitet.');
    }
  }
  if (old?.team?.phase !== t?.phase || old?.team?.opened !== t?.opened) showBoard=false;
  if (draft && t) {
    if (!mutable()) draft=null;
    else {
      const result=reconcileDraft(draft,t);
      draft=result.draft;
      if (result.conflict) notify('Ein anderer Tab oder ein anderes Gerät hat gespeichert. Der aktuelle Teamstand wurde geladen.',true);
    }
    persist();
  }
  if (!online) notify('');
  online=true;
  render();
  if (t?.phase === 2 && !t.opened && sealedCode() && !autoSeal && mutable() && !busy && t.until <= now()) {
    autoSeal=true;
    queue(async () => { try { await perform('open',{code:sealedCode()}); } finally { autoSeal=false; } });
  }
}
function offline(error) {
  if (!error.status) {
    online=false;
    notify(error.message+(draft ? ' Eingaben sind auf diesem Gerät vorgemerkt. Nur rechtzeitig übertragene Änderungen zählen.' : ' Die Verbindung wird automatisch erneut geprüft.'),true);
  } else notify(error.message,true);
  render();
}
async function refresh() {
  try {
    accept(await api('state',token));
    if (draft && mutable()) await flush();
  } catch (error) { offline(error); }
}
function poll() {
  if (refreshQueued) return;
  refreshQueued=true;
  queue(async () => { try { await refresh(); } finally { refreshQueued=false; } });
}
async function flush() {
  if (draft?.sent) accept(await api('state',token));
  while (draft && mutable()) {
    const payload={round:state.round.id,rev:draft.base,board:copy(draft.board),marks:[...draft.marks]};
    draft.sent={board:payload.board,marks:payload.marks}; persist();
    try {
      const next = await api('save',token,payload);
      if (same(draft?.board,payload.board) && same(draft?.marks,payload.marks)) { draft=null; persist(); }
      else if (draft) { draft.base=next.team.rev; delete draft.sent; persist(); }
      accept(next);
    } catch (error) {
      if (error.status === 409 || error.status === 401) accept(await api('state',token));
      throw error;
    }
  }
}
function editBoard(i,column,value) {
  if (!mutable() || busy || state.team.locked.includes(i)) return;
  if (!draft) draft={base:state.team.rev,board:copy(state.team.board),marks:[...state.team.marks]};
  if (column === 'mark') {
    draft.marks=draft.marks.filter(n => n !== i);
    if (value) draft.marks.push(i);
    draft.marks.sort((a,b) => a-b);
  } else {
    draft.board[i][column]=value;
    if (!draft.board[i].every(Boolean)) draft.marks=draft.marks.filter(n => n !== i);
  }
  persist(); render();
  clearTimeout(timer);
  timer=setTimeout(() => queue(() => flush().catch(offline)),80);
}
async function perform(action, extra = {}) {
  if (busy) return;
  busy=true; notify(''); render();
  try {
    await flush();
    const body = {round:state.round.id,rev:state.team?.rev,...extra};
    const next=await api(action,token,body);
    if (action === 'open') sessionStorage.removeItem(STORE+'seal');
    accept(next);
    if (next.notice) notify(next.notice,true);
    if (!next.notice && ['clear','report','submit','join','resume','open'].includes(action)) window.scrollTo(0,0);
  } catch (error) {
    try { if (error.status) accept(await api('state',token)); } catch {}
    offline(error);
  } finally { busy=false; render(); }
}
function login() {
  const ended=state.round.status==='ended';
  const existing=resume || ended;
  return `<div class="intro"><section><span class="eyebrow">Ermittlungsakte · Weihnachtsfeier</span>
    <div class="title-block"><h1>Sonderkommission<br><em>K.I.P.F.E.R.L.</em></h1><img class="pocket-cover" src="/akte.webp" alt=""></div>
    <p class="lead">Fünf Verdächtige, fünf Räume und eine verräterische Keksspur. Wer war wo – und wer hat welches Keks gegessen?</p>
    <div class="stats"><span>15 Minuten</span><span>6 Teams</span><span>Bis zu 8 Punkte</span></div>
    <div class="intake"><h2>${existing ? 'Teamakte wieder öffnen' : 'Ermittlungsgruppe registrieren'}</h2>
    <form class="form-stack" data-form="${existing ? 'resume':'join'}">
      <label>Teamname<input name="name" required maxlength="40" autocomplete="off" placeholder="Wie heißt eure Ermittlungsgruppe?"></label>
      ${existing ? '<label>Teamcode<input name="code" required autocomplete="off" placeholder="Code aus eurer Teamakte"></label>':''}
      <button class="primary" ${busy?'disabled':''}>${existing ? 'Teamakte öffnen':'Ermittlungen aufnehmen'} <span aria-hidden="true">→</span></button>
    </form>${ended ? '<p class="help">Die Runde ist beendet. Angemeldete Teams können ihr Ergebnis abrufen.</p>' :
      '<button class="text-btn" data-ui="resume">'+(resume?'Neue Ermittlungsgruppe registrieren':'Schon registriert? Mit Teamcode einsteigen')+'</button>'}</div>
    </section><figure class="cover"><img src="/akte.webp" alt="Illustrierter Aktendeckel mit Lupe, Vanillekipferl und rotem Siegel"></figure></div>`;
}
function teamHead(t) {
  const labels=['Entlastung','Sperrakte','Abschlussbericht'];
  return `<div class="topline"><div class="team-info">Ermittlungsgruppe<b>${e(t.name)}</b></div><div class="clock">Ermittlungszeit<b id="clock"></b></div></div>
    <ol class="steps">${labels.map((label,i)=>`<li class="${i+1===t.phase?'active':i+1<t.phase?'done':''}" ${i+1===t.phase?'aria-current="step"':''}>${['I','II','III'][i]} · ${label}</li>`).join('')}</ol>`;
}
function recovery(t) {
  return `<details class="help" id="recovery"><summary>Teamcode für einen Gerätewechsel</summary>
    <p>Öffnet den Teameinstieg am anderen Gerät und wählt „Mit Teamcode einsteigen“. Euer Code für <b>${e(t.name)}</b></p>
    <p class="teamcode">${formatCode(t.recovery)}</p></details>`;
}
function waiting(t) {
  return `<section class="panel narrow stack"><span class="eyebrow">Bereitschaft</span>
    <h1>Eure Teamakte ist angelegt.</h1><p>Sobald die Spielleitung die Runde startet, öffnet sich hier euer Ermittlungsboard. Lasst die Beweisstücke bis zum Start verschlossen.</p>
    <div class="stats"><span>15 Minuten</span><span>5 Räume</span><span>1 Fall</span></div></section>${recovery(t)}`;
}
function options(list, board, row, col) {
  return '<option value="">Auswählen …</option>'+list.map(value=>{
    const taken=board.some((pair,i)=>i!==row && pair[col]===value);
    return `<option value="${e(value)}" ${board[row][col]===value?'selected':''} ${taken?'disabled':''}>${e(value)}</option>`;
  }).join('');
}
function cards(t,readOnly=false) {
  const board=currentBoard(),marks=currentMarks();
  return `<div class="grid">${catalog.rooms.map((room,i)=>{
    const locked=t.locked.includes(i), disabled=readOnly || locked;
    const fields = disabled ? `<p>${e(board[i][0] || 'Person offen')} · ${e(board[i][1] || 'Süßigkeit offen')}</p>` :
      `<div class="room-fields">${[['Person',catalog.people],['Süßigkeit',catalog.sweets]].map(([label,list],col)=>
        `<label class="field">${label}<select aria-label="${label} – ${room}" data-room="${i}" data-col="${col}" ${busy?'disabled':''}>${options(list,board,i,col)}</select></label>`
      ).join('')}</div>`;
    return `<section class="room ${locked?'confirmed':marks.includes(i)?'marked':''}"><div class="room-title"><h3>${room}</h3><span class="room-index">Raum 0${i+1}</span></div>
      ${fields}${locked?'<span class="stamp">ENTLASTET</span>':t.phase===1 && !readOnly ? `<label class="flag"><input type="checkbox" data-room="${i}" data-col="mark"
      ${marks.includes(i)?'checked':''} ${busy || !board[i].every(Boolean) || (!marks.includes(i)&&marks.length===3)?'disabled':''}>Als gesichert markieren</label>`:''}</section>`;
  }).join('')}</div>`;
}
function boardView(t) {
  const first=t.phase===1, final=t.phase===3;
  return `<section class="board-head"><span class="eyebrow">Phase ${first?'I · Beweisstücke 01–08':final?'III · Tathergang':'II · Ermittlungsstand'}</span>
    <h1>${first?'Fünf Verdächtige. Drei können entlastet werden.':final?'Der Abschlussbericht':'Euer Ermittlungsboard'}</h1>
    <p class="muted">${first?'Ordnet Person und Süßigkeit dem jeweiligen Raum zu. Markiert eure drei gesicherten Zuordnungen und lasst sie gemeinsam prüfen.':final?'Ergänzt die beiden offenen Räume und reicht eure Rekonstruktion ein. Der erste vollständig richtige Bericht bringt drei Extrapunkte.':'Die drei bestätigten Räume sind versiegelt. Eure offenen Zuordnungen könnt ihr weiter bearbeiten.'}</p></section>
    ${final?`<details id="clue-copy"><summary>Beweisstück 09 nochmals lesen</summary><p class="sheet">${e(t.clue)}</p></details>`:''}
    <div class="counter"><b>${complete(currentBoard())} von 5 Räumen bearbeitet</b><span id="save-state"></span></div>${cards(t)}
    <div class="dock"><p>${first?currentMarks().length+' von 3 Räumen als gesichert markiert. ':''}${first||final?'Fehlversuche sperren die nächste Prüfung für 15, 30, 45 … Sekunden.':''}</p>
    ${first||final?`<button class="submit-btn" id="verify" data-action="${first?'clear':'submit'}">${first?'DREI VERDÄCHTIGE ENTLASTEN':'ABSCHLUSSBERICHT EINREICHEN'}</button>`:'<button class="primary" data-ui="archive">Zur Sperrakte</button>'}</div>
    ${recovery(t)}`;
}
function archive(t) {
  return `<section class="panel narrow stack"><div class="row"><span class="eyebrow">Phase II · Beweisstück 09</span><span class="seal" aria-hidden="true">09</span></div>
    <h1>Versiegeltes Zutrittsarchiv</h1>
    ${t.opened?`<strong class="stamp">ZUGRIFF GEWÄHRT – AKTENSPERRE AUFGEHOBEN</strong>
    <p>Die Identität der beiden Hauptverdächtigen wurde bestätigt. Das bislang zurückgehaltene Zutrittsprotokoll konnte erfolgreich entschlüsselt werden.</p>
    <div class="sheet"><span class="mini-title">Vertraulicher Ermittlungsvermerk</span><p class="dossier-text">${e(t.clue)}</p></div>
    <p>Die letzte Spur liegt nun offen. Kombiniert diesen Hinweis mit euren bisherigen Erkenntnissen und rekonstruiert den vollständigen Tathergang.</p>
    <button class="submit-btn" data-action="report" ${busy?'disabled':''}>ZUM ABSCHLUSSBERICHT</button>`:
    `<p>Drei Personen konnten zweifelsfrei entlastet werden. Zwei Hauptverdächtige verbleiben. Die Sonderkommission hat gute Nachrichten – zumindest für drei der fünf Beteiligten.</p>
    <p class="suspects">Hauptverdächtige · ${t.suspects.map(e).join(' &amp; ')}</p>
    <div class="sheet"><span class="mini-title">Kuvert 03</span><p class="dossier-text">Öffnet das versiegelte Kuvert und scannt den QR-Code mit eurer Handykamera.</p></div>
    <details id="manual"><summary>Kuvertcode von Hand eingeben</summary><form class="form-stack" data-form="open"><label>Code aus Kuvert 03<input name="code" required autocomplete="off" placeholder="Vier Blöcke mit je vier Zeichen"></label>
      <button class="secondary" id="verify">Zutrittsdaten entschlüsseln</button></form></details>
    <p id="archive-lock" class="muted"></p>`}
    <div><button class="text-btn" data-ui="board">Ermittlungsboard ansehen</button></div></section>${recovery(t)}`;
}
function result(t) {
  const score=t.score;
  return `<section class="panel narrow stack result"><span class="eyebrow">Ergebnis · Akte VK–1512/26</span>
    <h1>${t.finished!==null?'Fall aufgeklärt.':'Ermittlungszeit beendet.'}</h1>
    <p>${t.finished!==null?'Euer vollständiger Abschlussbericht ist um '+hour(t.finished)+' Uhr eingelangt. Ihr wart das '+score.place+'. Team mit einer richtigen Abgabe.':'Die zuletzt am Server gespeicherten Zuordnungen sind ausgewertet.'}</p>
    <div class="score"><div><strong>${score.base}</strong>Grundpunkte</div><div><strong>+${score.bonus}</strong>Tempobonus</div><div class="total"><strong>${score.total} / 8</strong>Gesamtpunkte</div></div>
    <details id="result-board"><summary>Eingegangenen Ermittlungsstand ansehen</summary>${cards(t,true)}</details></section>${recovery(t)}`;
}
function render() {
  if (!state) return;
  const t=state.team;
  const markup=!t?login():teamHead(t)+(t.score?result(t):state.round.status==='waiting'?waiting(t):
    t.phase===2 && !showBoard?archive(t):boardView(t));
  if (markup!==lastMarkup) {
    const opened=Array.from(app.querySelectorAll('details[open]')).map(d=>d.id);
    // Preserve form input and focus when only buttons or a remote board update change.
    const fields=new Map(Array.from(app.querySelectorAll('form')).map(f=>[f.dataset.form,formData(f)]));
    const active=document.activeElement, focus=active?.dataset.room!==undefined?
      '[data-room="'+active.dataset.room+'"][data-col="'+active.dataset.col+'"]':null;
    app.innerHTML=markup;lastMarkup=markup;
    for (const id of opened) { const el=document.getElementById(id); if (el) el.open=true; }
    for (const f of app.querySelectorAll('form')) for (const [k,v] of Object.entries(fields.get(f.dataset.form)||{}))
      if (f.elements[k]) f.elements[k].value=v;
    if (focus) $(focus)?.focus({preventScroll:true});
  }
  tick();
}
function tick() {
  if (!state) return;
  const t=state.team, clock=$('#clock');
  if (clock) clock.textContent=ticker(state.round);
  const saved=$('#save-state');
  if (saved) saved.textContent=!online?'Verbindung unterbrochen':draft?'Wird gespeichert …':'Gespeichert ✓';
  if (!t) return;
  const left=Math.max(0,Math.ceil((t.until-now())/1000)),verify=$('#verify');
  if (verify) {
    const ready=t.phase===1?currentMarks().length===3:t.phase===3?complete(currentBoard())===5:true;
    verify.disabled=busy || !mutable() || left>0 || !ready || !online;
    verify.textContent=left?'Prüfsperre · '+timeText(left*1000):
      t.phase===1?'DREI VERDÄCHTIGE ENTLASTEN':t.phase===3?'ABSCHLUSSBERICHT EINREICHEN':'Zutrittsdaten entschlüsseln';
  }
  if ($('#archive-lock')) $('#archive-lock').textContent=left?'Nächster Versuch in '+left+' Sekunden.':'';
  if (state.round.status==='running' && now()>=state.round.end) {
    for (const el of app.querySelectorAll('select,input[data-col],button[data-action]')) el.disabled=true;
    if (online) poll();
  }
}
app.addEventListener('change',ev=>{
  const el=ev.target;
  if (el.dataset.room!==undefined) editBoard(Number(el.dataset.room),el.dataset.col,el.type==='checkbox'?el.checked:el.value);
});
app.addEventListener('submit',ev=>{
  ev.preventDefault(); const f=ev.target, action=f.dataset.form, data=formData(f);
  queue(()=>perform(action,data));
});
app.addEventListener('click',ev=>{
  const b=ev.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.action) queue(()=>perform(b.dataset.action));
  if (b.dataset.ui==='resume') { resume=!resume; notify(''); render(); }
  if (['board','archive'].includes(b.dataset.ui)) { showBoard=b.dataset.ui==='board'; render(); window.scrollTo(0,0); }
});
try {
  token=localStorage.getItem(STORE+'identity');
  if (!/^[a-f0-9]{64}$/.test(token || '')) {
    token=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
    localStorage.setItem(STORE+'identity',token);
  }
  const link=new URLSearchParams(location.hash.slice(1));
  if (link.has('beweis09')) {
    sessionStorage.setItem(STORE+'seal',link.get('beweis09').slice(0,128));
    history.replaceState(null,'',location.pathname+location.search);
  }
  window.addEventListener('online',poll);
  window.addEventListener('pageshow',poll);
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) poll();});
  setInterval(()=>{if (!document.hidden) poll();},2300);setInterval(tick,250);poll();
} catch {
  app.textContent='Für eure Teamakte muss dieser Browser Website-Daten speichern dürfen. Öffnet die Spieladresse in eurem normalen Browser.';
}
