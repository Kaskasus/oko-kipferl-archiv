import http from 'node:http';
import path from 'node:path';
import { networkInterfaces } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import QRCode from './vendor/QRCode/index.js';
import { Game, GameError, check, equal, ROOMS, PEOPLE, SWEETS } from './game.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
// Explicit allowlist keeps the game keys, moderation data and test fixtures off the web.
const publicFiles = {
  '/':['index.html','text/html'], '/index.html':['index.html','text/html'],
  '/leitung':['leitung.html','text/html'], '/app.js':['app.js','text/javascript'],
  '/leitung.js':['leitung.js','text/javascript'], '/shared.js':['shared.js','text/javascript'],
  '/draft.mjs':['draft.mjs','text/javascript'], '/akte.webp':['akte.webp','image/webp'], '/stil.css':['stil.css','text/css']
};
function qrSvg(data) {
  const qr = new QRCode(-1,0); // Error correction M
  qr.addData(data); qr.make();
  const n = qr.getModuleCount();
  const dots = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++)
    if (qr.isDark(y,x)) dots.push('M'+(x+4)+' '+(y+4)+'h1v1h-1z');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n+8} ${n+8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="${dots.join('')}"/></svg>`;
}
async function readJson(req) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json',415,'JSON-Anfrage erwartet.');
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= 16384,413,'Anfrage ist zu groß.');
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new GameError(400,'Anfrage konnte nicht gelesen werden.'); }
  check(body && typeof body === 'object' && !Array.isArray(body),400,'Ungültige Eingabe.');
  return body;
}
export function createApp(game, password) {
  const admins = new Map(), attempts = new Map();
  const server = http.createServer(async (req,res) => {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    const send = (status,data) => {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url,'http://localhost'), route = url.pathname;
      if (req.method === 'GET' && Object.hasOwn(publicFiles,route)) {
        const [file,type] = publicFiles[route];
        const data = readFileSync(file === 'index.html' ? path.join(root,file) : path.join(root,'public',file));
        res.writeHead(200,{'Content-Type':type}); res.end(data); return;
      }
      check(route.startsWith('/api/'),404,'Seite nicht gefunden.');
      const token = (req.headers.authorization || '').replace(/^Bearer /,'');
      const body = req.method === 'POST' ? await readJson(req) : {};
      if (route === '/api/admin/login' && req.method === 'POST') {
        const now = Date.now(), ip = req.socket.remoteAddress;
        for (const [k,v] of attempts) if (v.until <= now) attempts.delete(k);
        const attempt = attempts.get(ip) || {n:0,until:now+60000};
        check(attempt.n < 8,429,'Zu viele Anmeldeversuche. Bitte eine Minute warten.');
        if (!equal(password,body.password)) {
          attempt.n++; attempts.set(ip,attempt); throw new GameError(403,'Das Kennwort passt nicht.');
        }
        attempts.delete(ip);
        for (const [k,v] of admins) if (v <= now) admins.delete(k);
        const ticket = randomBytes(32).toString('hex');
        admins.set(ticket,now+12*3600000);
        send(200,{ticket}); return;
      }
      if (route.startsWith('/api/admin/')) {
        check((admins.get(token) ?? 0) > Date.now(),401,'Bitte bei der Spielleitung anmelden.');
        const action = route.slice('/api/admin/'.length);
        if (action === 'state' && req.method === 'GET') return send(200,game.adminState());
        check(req.method === 'POST',405,'POST erwartet.');
        if (action === 'logout') { admins.delete(token); return send(200,{}); }
        if (action === 'qr') {
          let address;
          try { address = new URL(body.origin); } catch { throw new GameError(400,'Bitte die vollständige Spieladresse eingeben.'); }
          check(['http:','https:'].includes(address.protocol) && address.pathname === '/' && !address.username && !address.password &&
            !address.search && !address.hash && address.origin.length < 400,400,'Bitte nur die öffentliche Basisadresse eingeben.');
          const entry = address.origin+'/', code = game.seal(), archive = entry+'#beweis09='+code;
          return send(200,{entry,archive,code,entrySvg:qrSvg(entry),archiveSvg:qrSvg(archive)});
        }
        return send(200,game.admin(action,body));
      }
      if (route === '/api/state' && req.method === 'GET')
        return send(200,{...game.state(token),catalog:{rooms:ROOMS,people:PEOPLE,sweets:SWEETS}});
      check(req.method === 'POST',405,'POST erwartet.');
      check(['join','resume','save','clear','open','report','submit'].includes(route.slice(5)),404,'Unbekannte Aktion.');
      send(200,game.play(route.slice(5),token,body));
    } catch (error) {
      if (!(error instanceof GameError)) console.error(error);
      send(error.status || 500,{error:error.status ? error.message : 'Speichern derzeit nicht möglich. Bitte erneut versuchen.'});
    }
  });
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const dir = path.resolve(process.env.DATA_DIR || path.join(root,'daten'));
  mkdirSync(dir,{recursive:true, mode:0o700});
  const file = path.join(dir,'spielleitung.txt');
  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    try { writeFileSync(file,randomBytes(15).toString('base64url'),{flag:'wx',mode:0o600}); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
    password = readFileSync(file,'utf8').trim();
  }
  if (password.length < 12) throw new Error('Das Kennwort der Spielleitung braucht mindestens 12 Zeichen.');
  const game = new Game(path.join(dir,'kipferl.sqlite'));
  const server = createApp(game,password);
  const port = Number(process.env.PORT || 8080);
  server.listen(port,process.env.HOST || '0.0.0.0',() => {
    console.log('SOKO K.I.P.F.E.R.L.  |  Akte Vanillekipferl');
    console.log('Spielleitung auf diesem Gerät: http://localhost:'+port+'/leitung');
    try {
      for (const list of Object.values(networkInterfaces())) for (const address of list || [])
        if (address.family === 'IPv4' && !address.internal) console.log('Spieladresse im lokalen Netz: http://'+address.address+':'+port+'/');
    } catch { console.log('Für die Handys die LAN-Adresse oder öffentliche Spieladresse verwenden.'); }
    console.log(process.env.ADMIN_PASSWORD ? 'Spielleitungskennwort aus ADMIN_PASSWORD.' : 'Spielleitungskennwort in '+file);
  });
}
