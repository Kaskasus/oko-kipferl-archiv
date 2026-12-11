import {$,escape as e,formatCode,hour,notify,api,ticker,formData} from './shared.js';
const app=$('#app');
let ticket=sessionStorage.getItem('kipferl.admin')||'', state, qr, working=false, polling=false;
const call=(action,body) => api('admin/'+action,ticket,body);
const statusText={waiting:'Wartet auf den Start',running:'Ermittlungen laufen',ended:'Runde beendet'};
function login() {
  state=null;qr=null;
  app.innerHTML=`<section class="panel narrow stack"><span class="eyebrow">Geschützter Zugang</span><h1>Spielleitung</h1>
    <p>Hier registrierte Teams einsehen, die gemeinsame Ermittlungszeit starten und den Punktestand auswerten.</p>
    <form id="login" class="form-stack"><label>Kennwort der Spielleitung<input name="password" type="password" autocomplete="current-password" required></label>
    <button class="primary">Anmelden</button></form></section>`;
}
function dashboard() {
  app.innerHTML=`<section class="board-head"><span class="eyebrow">Akte VK–1512/26 · Moderation</span>
    <div class="topline"><h1>Spielleitung</h1><button class="secondary" data-act="logout">Abmelden</button></div></section>
  <section class="panel stack"><div class="row"><div><h2 id="round-status"></h2><p id="team-count" class="muted"></p></div>
    <div class="clock">Ermittlungszeit<b id="clock"></b></div></div><div class="actions">
    <button id="start" class="primary" data-act="start">15-Minuten-Runde starten</button>
    <button class="secondary" data-act="showqr">QR-Karten vorbereiten</button></div></section>
  <section class="panel"><div class="row"><h2>Live-Auswertung</h2><small id="fresh"></small></div>
    <div class="table-scroll" tabindex="0" aria-label="Rangtabelle, horizontal scrollbar">
    <table><thead><tr>${['Rang','Team','Räume','Phase','Vollständige Abgabe','Grundpunkte','Tempo','Gesamt'].map(v=>'<th scope="col">'+v+'</th>').join('')}</tr></thead><tbody id="ranking"></tbody></table></div>
    <p class="help">„Räume“ zählt vollständige Eingaben. Grundpunkte zählen richtige Zuordnungen. Die Teamansicht zeigt die Punkte erst bei Fallabschluss oder Zeitablauf.</p></section>
  <section id="qr-area" class="panel stack" hidden><h2>QR-Karten für die Spieltische</h2>
    <form class="form-stack" id="qr-form"><label>Spieladresse, die alle Handys erreichen<input name="origin" type="url" required></label><div><button class="secondary">Karten erzeugen</button></div></form>
    <p class="muted" id="qr-note"></p><div class="qr-grid" id="qr-cards"></div></section>
  <section class="panel"><h2>Rundenverwaltung</h2><div class="admin-forms">
    <details><summary>Teamcode für einen Gerätewechsel nachschlagen</summary><div id="codes"></div></details>
    <details id="correction"><summary>Grundpunkte nach Rundenende berichtigen</summary><form class="form-stack" id="correct"><label>Team<select name="id"></select></label>
    <label>Grundpunkte<select name="base"><option value="">Automatische Wertung</option>${[0,1,2,3,4,5].map(i=>'<option>'+i+'</option>').join('')}</select></label>
    <label>Begründung<input name="reason" maxlength="160" required></label><button class="secondary">Berichtigung speichern</button></form><p id="corrections" class="help"></p></details>
    <details><summary>Runde zurücksetzen</summary><form class="form-stack" id="reset"><p>Es beginnt eine leere Anmeldeliste. Die bisherigen Ergebnisse verschwinden aus der Live-Ansicht. Beide gedruckten QR-Karten bleiben gültig.</p>
    <label>Zur Bestätigung NEUE RUNDE eingeben<input name="confirm" required autocomplete="off"></label><button class="secondary">Neue Runde vorbereiten</button></form></details>
  </div></section>`;
  $('#qr-form').elements.origin.value=location.origin;
}
function draw(next) {
  const first=!state || next.round.id!==state.round.id; state=next;
  if (first) dashboard();
  $('#round-status').textContent=statusText[state.round.status];
  $('#team-count').textContent=state.teams.length+' von 6 Teams registriert · Runde '+state.round.id;
  $('#start').disabled=state.round.status!=='waiting' || working;
  $('#fresh').textContent='Stand '+hour(state.now);
  $('#clock').textContent=ticker(state.round);
  $('#ranking').innerHTML=state.teams.length?state.teams.map(t=>{
    const phase=t.finished!==null?'Abgeschlossen':t.phase===1?'I · Entlastung':t.phase===3?'III · Bericht':t.opened?'II · Protokoll offen':'II · Sperrakte';
    return `<tr><td>${t.rank}</td><th scope="row">${e(t.name)}</th><td>${t.progress} / 5</td><td>${phase}</td>
      <td>${t.finished!==null?hour(t.finished)+' · #'+t.score.place:'Ausständig'}</td><td>${t.score.base} / 5</td>
      <td>+${t.score.bonus}</td><td><strong>${t.score.total} / 8</strong></td></tr>`;}).join(''):
    '<tr><td colspan="8">Sobald sich das erste Team registriert, erscheint es hier.</td></tr>';
  $('#codes').innerHTML=state.teams.map(t=>'<p>'+e(t.name)+' · <code>'+formatCode(t.recovery)+'</code></p>').join('') || '<p>Noch keine Teams registriert.</p>';
  const list=$('#correct').elements.id, options=state.teams.map(t=>`<option value="${t.id}">${e(t.name)}</option>`).join('');
  if (list.dataset.options!==options) {const prev=list.value;list.innerHTML=options;list.dataset.options=options;if ([...list.options].some(o=>o.value===prev)) list.value=prev;}
  $('#correction').hidden=state.round.status!=='ended' || !state.teams.length;
  $('#corrections').textContent=state.teams.filter(t=>t.reason).map(t=>t.name+' · '+(t.adjustment??'automatisch')+' ('+t.reason+')').join(' | ');
}
async function refresh() {
  if (!ticket || working || polling) return;
  polling=true;
  const previous=ticket;
  try {const next=await call('state');if (ticket===previous && !working) draw(next);}
  catch (err) {
    if (err.status===401 && ticket===previous) {ticket='';sessionStorage.removeItem('kipferl.admin');login();}
    notify(err.message,true);
  } finally {polling=false;}
}
function showQr(result) {
  qr=result;
  const image=svg=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  const local=['localhost','127.0.0.1','[::1]'].includes(new URL(qr.entry).hostname);
  $('#qr-note').textContent=local?'Diese Adresse führt auf jedem Handy zum Handy selbst. Trage vor dem Drucken die LAN- oder HTTPS-Adresse des Spielservers ein.':'Die Karte für Kuvert 03 in jedes der sechs versiegelten Kuverts legen.';
  $('#qr-cards').innerHTML=[['entry','Ermittlungsauftrag','Team registrieren',qr.entrySvg,qr.entry],
    ['archive','Kuvert 03 · Beweisstück 09','Versiegeltes Zutrittsarchiv',qr.archiveSvg,'Kuvertcode · '+formatCode(qr.code)]].map(
    ([id,kicker,title,svg,caption])=>`<article id="qr-${id}" class="qr-card"><p class="mini-title">${kicker}</p><h3>${title}</h3>
      <img alt="QR-Code für ${title}" src="${image(svg)}"><small>${e(caption)}</small>
      <button data-print="${id}" ${local?'disabled':''}>Diese Karte drucken</button></article>`).join('');
}
async function action(work) {
  if (working) return;working=true;notify('');
  try {await work();} catch (err) {notify(err.message,true);if (err.status===401) {ticket='';sessionStorage.removeItem('kipferl.admin');login();}}
  finally {working=false;if (state) $('#start').disabled=state.round.status!=='waiting';}
}
app.addEventListener('submit',ev=>{
  ev.preventDefault();const f=ev.target, data=formData(f);
  action(async()=>{
    if (f.id==='login') {
      const result=await call('login',data);ticket=result.ticket;sessionStorage.setItem('kipferl.admin',ticket);
      draw(await call('state'));
    } else if (f.id==='qr-form') showQr(await call('qr',data));
    else if (f.id==='reset') {draw(await call('reset',{...data,round:state.round.id}));notify('Neue Runde vorbereitet.');}
    else if (f.id==='correct') {
      draw(await call('correct',{round:state.round.id,id:Number(data.id),base:data.base===''?null:Number(data.base),reason:data.reason}));
      notify('Berichtigung gespeichert.');f.elements.reason.value='';
    }
  });
});
app.addEventListener('click',ev=>{
  const b=ev.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.print) {document.body.classList.remove('print-entry','print-archive');document.body.classList.add('print-'+b.dataset.print);window.print();}
  if (b.dataset.act==='start') action(async()=>{draw(await call('start',{round:state.round.id}));notify('Die gemeinsame Ermittlungszeit läuft.');});
  if (b.dataset.act==='logout') action(async()=>{await call('logout',{});ticket='';sessionStorage.removeItem('kipferl.admin');login();});
  if (b.dataset.act==='showqr') action(async()=>{
    $('#qr-area').hidden=false;$('#qr-area').scrollIntoView();
    if (!$('#qr-cards').children.length) showQr(await call('qr',{origin:$('#qr-form').elements.origin.value}));
  });
});
if (ticket) refresh();else login();
setInterval(()=>{if (!document.hidden) refresh();},2200);
setInterval(()=>{if (state && $('#clock')) $('#clock').textContent=ticker(state.round);},250);
