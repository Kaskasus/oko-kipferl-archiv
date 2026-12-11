import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Game, DURATION } from '../game.mjs';
import { createApp } from '../server.mjs';

const solved=[['Christkind','Vanillekipferl'],['Weihnachtsmann','Lebkuchen'],
  ['Wichtel','Kokosbusserl'],['Krampus','Zimtstern'],['Nikolaus','Spekulatius']];
const three=[['',''],['',''],...solved.slice(2)];
const key=()=>randomBytes(32).toString('hex');
const settings={round:1};
function setup(t,file=':memory:') {
  let now=1800000000000;
  const game=new Game(file,()=>now);
  t.after(()=>game.db.close());
  const team=key();
  function play(action,body={},token=team) {
    return game.play(action,token,{...settings,rev:game.state(token).team?.rev,...body});
  }
  play('join',{name:'Kipferlbande'});
  return {game,team,play,advance:ms=>{now+=ms;},start:()=>game.admin('start',settings)};
}
function cleared(f) {
  f.play('save',{board:three,marks:[4,3,2]});
  return f.play('clear');
}
function report(f) {
  cleared(f);f.play('open',{code:f.game.seal()});f.play('report');
}
function error(status) {return e=>e.status===status;}

test('Teamidentität, normalisierte Namen, Wiederaufnahme und maximal sechs Teams', t=>{
  const f=setup(t);
  const old=f.game.state(f.team).team;
  const other=key();
  assert.throws(()=>f.play('join',{name:'  KIPFERLBANDE '},other),error(409));
  assert.throws(()=>f.play('resume',{name:old.name,code:'unbekannt'},other),error(403));
  const resumed=f.play('resume',{name:old.name,code:old.recovery.toLowerCase()},other);
  assert.equal(resumed.team.id,old.id);
  for (let i=1;i<6;i++) f.play('join',{name:'Team '+i},key());
  assert.throws(()=>f.play('join',{name:'Siebtes Team'},key()),error(409));
  assert.equal(f.play('join',{name:'Kipferlbande'}).team.id,old.id);
});

test('Entlastung prüft alle drei Tripel gemeinsam, Sperren steigen und überleben Neuladen',t=>{
  const f=setup(t);f.start();
  f.play('save',{board:solved,marks:[0,2,3]}); // three correct rooms, but one is not innocent
  const wrong=f.play('clear');
  assert.equal(wrong.team.until-wrong.now,15000);assert.deepEqual(wrong.team.locked,[]);
  assert.equal(wrong.team.score,undefined);
  assert.throws(()=>f.play('clear'),error(429));
  f.advance(15000);
  const mixed=structuredClone(three);
  [mixed[2][1],mixed[4][1]]=[mixed[4][1],mixed[2][1]];
  f.play('save',{board:mixed,marks:[2,3,4]});
  const again=f.play('clear');
  assert.equal(again.notice,wrong.notice);assert.equal(again.team.until-again.now,30000);
  f.play('save',{board:three,marks:[2,3,4]});f.advance(30000);
  const good=f.play('clear');
  assert.deepEqual(good.team.locked,[2,3,4]);
  assert.deepEqual(good.team.suspects,['Christkind','Weihnachtsmann']);
  assert.throws(()=>f.play('save',{board:mixed,marks:[2,3,4]}),error(409));
});

test('Kuvertcode, Phasensprünge und gesperrte Daten',t=>{
  const f=setup(t);f.start();
  assert.throws(()=>f.play('open',{code:f.game.seal()}),error(409));
  assert.throws(()=>f.play('report'),error(409));assert.throws(()=>f.play('submit'),error(400));
  const two=cleared(f);
  assert.equal(two.team.clue,undefined);
  const locked=f.play('open',{code:'falsch'});assert.equal(locked.team.clue,undefined);
  f.advance(15000);const open=f.play('open',{code:f.game.seal()});
  assert.match(open.team.clue,/weder in der Küche noch im Archiv/);
  assert.equal(f.play('report').team.phase,3);
  assert.equal(JSON.stringify(f.game.state(key())).includes('Christkind'),false);
});

test('Gemeinsamer Start, abgelaufene Runde und Teilpunkte aus allen drei Phasen',t=>{
  const f=setup(t);
  assert.throws(()=>f.play('save',{board:three,marks:[]}),error(409));
  f.start();
  assert.throws(()=>f.game.admin('start',settings),error(409));
  const teams=[f.team,key(),key(),key()];
  for (const [i,k] of teams.entries()) {
    if (i) f.play('join',{name:'Spur '+i},k);
    const board=structuredClone(solved);
    if (i===0) board[0]=['Christkind',''];
    f.play('save',{board,marks:[2,3,4]},k);
    if (i===1 || i===2) f.play('clear',{},k);
    if (i===2) {f.play('open',{code:f.game.seal()},k);f.play('report',{},k);}
  }
  f.advance(DURATION);
  for (const [i,k] of teams.entries()) {
    const s=f.game.state(k);
    assert.equal(s.round.status,'ended');assert.equal(s.team.score.base,i===0?4:5);
    assert.equal(s.team.score.bonus,0);assert.equal(s.team.score.place,null);
    assert.throws(()=>f.play('save',{board:solved,marks:[]},k),error(409));
    assert.throws(()=>f.play('submit',{},k),error(409));
  }
  assert.equal(f.game.adminState().teams.filter(t=>t.rank===1).length,3);
  const corrected=f.game.admin('correct',{...settings,id:1,base:2,reason:'Spielleitungsentscheid'});
  assert.equal(corrected.teams.find(t=>t.id===1).score.base,2);
  assert.equal(f.game.state(f.team).team.score.total,2);
});

test('Keine doppelten Einträge, unvollständigen Markierungen oder veralteten Schreibvorgänge',t=>{
  const f=setup(t);f.start();
  const dup=structuredClone(solved);dup[0][1]=dup[1][1];
  assert.throws(()=>f.play('save',{board:dup,marks:[]}),error(400));
  assert.throws(()=>f.play('save',{board:three,marks:[0]}),error(400));
  const old=f.game.state(f.team).team.rev;
  f.play('save',{board:three,marks:[2,3,4]});
  assert.throws(()=>f.play('save',{rev:old,board:solved,marks:[]}),error(409));
  assert.deepEqual(f.game.state(f.team).team.board,three);
});

test('Fehler im Abschlussbericht geben keine Teilwertung preis, die Abgabe ist idempotent',t=>{
  const f=setup(t);f.start();report(f);
  const wrong=structuredClone(solved);
  [wrong[0],wrong[1]]=[wrong[1],wrong[0]];
  f.play('save',{board:wrong,marks:[2,3,4]});
  const rejected=f.play('submit');
  assert.equal(rejected.team.score,undefined);assert.equal(rejected.team.finished,null);
  assert.throws(()=>f.play('submit'),error(429));f.advance(15000);
  f.play('save',{board:solved,marks:[2,3,4]});
  const ok=f.play('submit');
  assert.deepEqual(ok.team.score,{base:5,bonus:3,total:8,place:1});
  assert.deepEqual(f.play('submit',{rev:0}).team,ok.team);
  assert.throws(()=>f.play('save',{board:wrong,marks:[2,3,4]}),error(409));
});

test('Neustart behält Team, Timer, Fehlversuche und QR-Code; Reset trennt Runden',t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'kipferl-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'fall.sqlite'),f=setup(t,file);f.start();
  f.play('save',{board:solved,marks:[0,1,2]});f.play('clear');
  const before=f.game.state(f.team), seal=f.game.seal();
  const reopened=new Game(file,()=>before.now);
  try {
    assert.deepEqual(reopened.state(f.team),before);
    assert.equal(reopened.seal(),seal);
    reopened.admin('reset',{...settings,confirm:'NEUE RUNDE'});
    assert.equal(reopened.state(f.team).team,null);
    assert.throws(()=>reopened.play('save',f.team,{...settings,rev:0,board:three,marks:[]}),error(409));
    assert.equal(reopened.seal(),seal);assert.equal(reopened.adminState().teams.length,0);
  } finally {reopened.db.close();}
});

test('HTTP: sechs vollständige Ermittlungen, konkurrierende Abgaben, QR und Moderationsschutz',async t=>{
  const game=new Game(':memory:',()=>1800000000000),server=createApp(game,'test-passwort-privat');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(r=>server.close(r));game.db.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  const request=async(route,token,body)=>{
    const res=await fetch(origin+route,{method:body===undefined?'GET':'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:res.status,result:await res.json()};
  };
  const admin=(await request('/api/admin/login','',{password:'test-passwort-privat'})).result.ticket;
  assert.equal((await request('/api/admin/state',key())).status,401);
  assert.equal((await request('/api/admin/qr',key(),{origin})).status,401);
  assert.equal((await fetch(origin+'/game.mjs')).status,404);
  const qr=(await request('/api/admin/qr',admin,{origin})).result;
  assert.match(qr.entrySvg,/<svg/);assert.match(qr.archive,/#beweis09=/);
  const teams=Array.from({length:6},(_,i)=>({key:key(),name:'Team '+i,rev:0}));
  async function step(t,action,body={}) {
    const res=await request('/api/'+action,t.key,{round:1,rev:t.rev,...body});
    assert.equal(res.status,200,JSON.stringify(res.result));t.rev=res.result.team.rev;return res.result;
  }
  await Promise.all(teams.map(t=>step(t,'join',{name:t.name})));
  assert.equal((await request('/api/admin/start',admin,settings)).status,200);
  await Promise.all(teams.map(async t=>{
    await step(t,'save',{board:three,marks:[2,3,4]});await step(t,'clear');
    await step(t,'open',{code:qr.code});await step(t,'report');
    await step(t,'save',{board:solved,marks:[2,3,4]});
  }));
  const finishes=await Promise.all(teams.map(t=>step(t,'submit')));
  assert.deepEqual(finishes.map(s=>s.team.score.total).sort(),[5,5,5,6,7,8]);
  const places=finishes.map(s=>s.team.score.place).sort();assert.deepEqual(places,[1,2,3,4,5,6]);
  const adminState=(await request('/api/admin/state',admin)).result;
  assert.deepEqual(adminState.teams.map(t=>t.score.place),[1,2,3,4,5,6]);
  assert.equal(adminState.teams[0].rank,1);
});

test('Lokaler Entwurf überlebt eine verlorene Speicherantwort und weitere Offline-Eingaben', async ()=>{
  const {reconcileDraft}=await import('../public/draft.mjs');
  const sent={board:three,marks:[2,3,4]};
  const edited={board:solved,marks:[2,3,4]};
  const draft={base:4,...edited,sent};
  const savedThenDisconnected=reconcileDraft(draft,{rev:5,...sent});
  assert.deepEqual(savedThenDisconnected,{draft:{base:5,...edited},conflict:false});
  assert.deepEqual(reconcileDraft(draft,{rev:5,...edited}),{draft:null,conflict:false});
  const neverArrived=reconcileDraft(draft,{rev:4,board:three,marks:[]});
  assert.deepEqual(neverArrived,{draft:{base:4,...edited},conflict:false});
  assert.deepEqual(reconcileDraft(draft,{rev:7,board:three,marks:[]}),{draft:null,conflict:true});
});

test('Teameinstieg und Moderationsansicht liefern alle benötigten Dateien ohne vorzeitigen Hinweis',async t=>{
  const game=new Game(':memory:'), server=createApp(game,'fixture-kennwort');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(r=>server.close(r));game.db.close();});
  const base='http://127.0.0.1:'+server.address().port;
  for (const route of ['/','/index.html','/leitung','/app.js','/draft.mjs','/shared.js','/leitung.js','/stil.css','/akte.webp']) {
    const result=await fetch(base+route);assert.equal(result.status,200,route);
    if (route.endsWith('.webp')) {
      assert.equal(Buffer.from(await result.arrayBuffer()).subarray(8,12).toString(),'WEBP');
    } else {
      const content=await result.text();
      assert.ok(content.length>100,route);
      assert.ok(!content.includes('weder in der Küche noch im Archiv'),route);
      assert.ok(!content.includes(game.seal()),route);
    }
  }
});
