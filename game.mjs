import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const ROOMS = ['Amtsstube', 'Küche', 'Archiv', 'Balkon', 'Garderobe'];
export const PEOPLE = ['Christkind', 'Nikolaus', 'Krampus', 'Weihnachtsmann', 'Wichtel'];
export const SWEETS = ['Vanillekipferl', 'Lebkuchen', 'Spekulatius', 'Zimtstern', 'Kokosbusserl'];
const ANSWERS = [[0, 0], [3, 1], [4, 4], [2, 3], [1, 2]]
  .map(([person, sweet]) => [PEOPLE[person], SWEETS[sweet]]);
const INNOCENT = [2, 3, 4];
const CLUE = 'Die abschließende Auswertung der Standortaufzeichnungen bestätigt: Das Christkind hielt sich zum fraglichen Zeitpunkt nachweislich weder in der Küche noch im Archiv auf.';
export const DURATION = 15 * 60 * 1000;
const hash = text => createHash('sha256').update(text).digest();
export const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && timingSafeEqual(hash(a), hash(b));
const secret = () => randomBytes(8).toString('hex').toUpperCase();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const correct = (board, index) => same(board[index], ANSWERS[index]);
const countCorrect = board => board.filter((_, i) => correct(board, i)).length;
const complete = board => board.filter(pair => pair.every(Boolean)).length;
const emptyBoard = () => ROOMS.map(() => ['', '']);

export class GameError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function check(condition, status, message) {
  if (!condition) throw new GameError(status, message);
}
function teamName(raw) {
  check(typeof raw === 'string', 400, 'Bitte gebt einen Teamnamen ein.');
  const name = raw.normalize('NFKC').trim().replace(/\s+/gu, ' ');
  check(name.length > 0 && [...name].length <= 40 && !/[\p{Cc}\p{Cf}]/u.test(name), 400,
    'Der Teamname darf 1 bis 40 sichtbare Zeichen enthalten.');
  return name;
}

export class Game {
  constructor(file, clock = Date.now) {
    this.db = new DatabaseSync(file);
    this.clock = clock;
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS rounds (id INTEGER PRIMARY KEY, start INTEGER);
      CREATE TABLE IF NOT EXISTS teams (
        id INTEGER PRIMARY KEY, round_id INTEGER NOT NULL REFERENCES rounds(id), name TEXT NOT NULL,
        name_key TEXT NOT NULL, recovery TEXT NOT NULL, board TEXT NOT NULL, marks TEXT NOT NULL DEFAULT '[]',
        phase INTEGER NOT NULL DEFAULT 1, opened INTEGER NOT NULL DEFAULT 0, rev INTEGER NOT NULL DEFAULT 0,
        failures INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0,
        finished_us INTEGER, adjustment INTEGER, reason TEXT, UNIQUE(round_id, name_key),
        UNIQUE(round_id, finished_us));
      CREATE TABLE IF NOT EXISTS sessions (key TEXT PRIMARY KEY, team_id INTEGER NOT NULL REFERENCES teams(id));
      INSERT OR IGNORE INTO rounds(id) VALUES (1);`);
    this.db.prepare('INSERT OR IGNORE INTO settings VALUES (?,?)').run('seal', secret());
  }
  one(sql, ...params) { return this.db.prepare(sql).get(...params); }
  run(sql, ...params) { return this.db.prepare(sql).run(...params); }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  round(now) {
    const {id, start} = this.one('SELECT * FROM rounds ORDER BY id DESC LIMIT 1');
    const end = start === null ? null : start + DURATION;
    return {id, start, end, status: end === null ? 'waiting' : now < end ? 'running' : 'ended'};
  }
  identity(token) {
    check(typeof token === 'string' && /^[a-f0-9]{64}$/.test(token), 401, 'Bitte meldet euer Team an.');
    return hash(token).toString('hex');
  }
  team(key, roundId) {
    const row = this.one('SELECT t.* FROM teams t JOIN sessions s ON t.id=s.team_id WHERE s.key=? AND t.round_id=?', key, roundId);
    return row && this.parse(row);
  }
  parse(row) { return {...row, board: JSON.parse(row.board), marks: JSON.parse(row.marks)}; }
  score(t) {
    const place = t.finished_us === null ? null : this.one(
      'SELECT COUNT(*) AS n FROM teams WHERE round_id=? AND finished_us<=?', t.round_id, t.finished_us).n;
    const base = t.adjustment ?? countCorrect(t.board);
    const bonus = place === null ? 0 : Math.max(0, 4 - place);
    return {base, bonus, total: base + bonus, place};
  }
  state(token, now = this.clock()) {
    const round = this.round(now);
    const t = this.team(this.identity(token), round.id);
    let team = null;
    if (t) {
      team = {id:t.id, name:t.name, recovery:t.recovery, rev:t.rev, board:t.board, marks:t.marks,
        phase:t.phase, opened:Boolean(t.opened), locked:t.phase >= 2 ? t.marks : [], until:t.locked_until,
        finished:t.finished_us === null ? null : Math.floor(t.finished_us / 1000)};
      if (t.phase >= 2) team.suspects = PEOPLE.filter(p => !t.marks.some(i => t.board[i][0] === p));
      if (t.opened) team.clue = CLUE;
      if (t.finished_us !== null || round.status === 'ended') team.score = this.score(t);
    }
    return {now, round, team};
  }
  join(key, round, body, resume) {
    if (this.team(key, round.id)) return;
    const name = teamName(body.name);
    const nameKey = name.toLocaleLowerCase('de-AT');
    let t = this.one('SELECT * FROM teams WHERE round_id=? AND name_key=?', round.id, nameKey);
    if (resume) {
      const code = String(body.code ?? '').replace(/[\s-]/g,'').toUpperCase();
      check(t && equal(t.recovery, code), 403, 'Teamname und Teamcode passen nicht zusammen.');
    } else {
      check(round.status !== 'ended', 409, 'Die Runde ist bereits beendet.');
      check(!t, 409, 'Dieser Teamname ist vergeben. Wählt einen anderen Namen oder verwendet euren Teamcode.');
      check(this.one('SELECT COUNT(*) AS n FROM teams WHERE round_id=?', round.id).n < 6, 409, 'Alle sechs Teams sind bereits registriert.');
      const result = this.run('INSERT INTO teams(round_id,name,name_key,recovery,board) VALUES(?,?,?,?,?)',
        round.id,name,nameKey,secret(),JSON.stringify(emptyBoard()));
      t = {id:Number(result.lastInsertRowid)};
    }
    this.run('INSERT OR REPLACE INTO sessions(key,team_id) VALUES(?,?)', key, t.id);
  }
  save(t, body) {
    const {board, marks} = body;
    check(Array.isArray(board) && board.length === 5 && board.every(pair =>
      Array.isArray(pair) && pair.length === 2 && (pair[0] === '' || PEOPLE.includes(pair[0])) &&
      (pair[1] === '' || SWEETS.includes(pair[1]))), 400, 'Die Raumzuordnungen sind unvollständig übertragen worden.');
    for (const column of [0,1]) {
      const used = board.map(pair => pair[column]).filter(Boolean);
      check(new Set(used).size === used.length, 400, 'Jede Person und jede Süßigkeit kann nur einmal zugeordnet werden.');
    }
    check(Array.isArray(marks) && marks.length <= 3 && new Set(marks).size === marks.length &&
      marks.every(i => Number.isInteger(i) && i >= 0 && i < 5 && board[i].every(Boolean)), 400,
      'Markiert bis zu drei vollständig bearbeitete Räume.');
    const ordered = [...marks].sort((a,b) => a-b);
    if (t.phase >= 2) check(same(ordered,t.marks) && t.marks.every(i => same(board[i], t.board[i])),
      409,'Bestätigte Zuordnungen sind bereits versiegelt.');
    if (!same(board,t.board) || !same(ordered,t.marks))
      this.run('UPDATE teams SET board=?, marks=?, rev=rev+1 WHERE id=?', JSON.stringify(board),JSON.stringify(ordered),t.id);
  }
  play(action, token, body) {
    return this.transaction(() => {
      const now = this.clock(), round = this.round(now), key = this.identity(token);
      check(round.id === body.round, 409, 'Die Spielleitung hat eine neue Runde vorbereitet.');
      if (action === 'join' || action === 'resume') this.join(key, round, body, action === 'resume');
      else {
        const t = this.team(key, round.id);
        check(t, 401, 'Eure Teamsitzung gehört zu einer anderen Runde.');
        if (action === 'submit' && t.finished_us !== null) return this.state(token, now);
        check(round.status === 'running', 409, round.status === 'ended' ? 'Die Ermittlungszeit ist abgelaufen.' : 'Die Runde hat noch nicht begonnen.');
        check(t.finished_us === null, 409, 'Der Abschlussbericht wurde bereits angenommen.');
        check(body.rev === t.rev, 409, 'Der Stand hat sich geändert. Der aktuelle Stand wird geladen.');
        if (action === 'save') this.save(t, body);
        else if (action === 'report') {
          check(t.opened && t.phase === 2, 409, 'Öffnet zuerst das versiegelte Zutrittsarchiv.');
          this.run('UPDATE teams SET phase=3, rev=rev+1 WHERE id=?', t.id);
        } else {
          check(now >= t.locked_until, 429, 'Die Prüfsperre ist noch aktiv.');
          let valid = false;
          if (action === 'clear') {
            check(t.phase === 1 && t.marks.length === 3, 400, 'Markiert drei vollständige Zuordnungen.');
            valid = same(t.marks, INNOCENT) && t.marks.every(i => correct(t.board,i));
            if (valid) this.run('UPDATE teams SET phase=2, rev=rev+1 WHERE id=?', t.id);
          } else if (action === 'open') {
            check(t.phase === 2 && !t.opened, 409, 'Das Archiv ist in dieser Phase nicht versiegelt.');
            valid = equal(this.seal(), String(body.code ?? '').replace(/[\s-]/g,'').toUpperCase());
            if (valid) this.run('UPDATE teams SET opened=1, rev=rev+1 WHERE id=?', t.id);
          } else if (action === 'submit') {
            check(t.phase === 3 && t.opened && complete(t.board) === 5, 400, 'Für die Abgabe braucht ihr fünf vollständige Raumzuordnungen und Beweisstück 09.');
            valid = countCorrect(t.board) === 5;
            if (valid) {
              // Resolve submissions in the same millisecond inside the same write transaction.
              const last = this.one('SELECT MAX(finished_us) AS stamp FROM teams WHERE round_id=?', round.id).stamp ?? 0;
              const timestamp = Math.max(now * 1000, last + 1);
              this.run('UPDATE teams SET finished_us=?, rev=rev+1 WHERE id=?', timestamp, t.id);
            }
          } else throw new GameError(404, 'Unbekannte Aktion.');
          if (!valid) {
            const failures = t.failures + 1;
            this.run('UPDATE teams SET failures=?, locked_until=?, rev=rev+1 WHERE id=?',failures,now + 15000*failures,t.id);
            return {...this.state(token, now), notice:'Die Angaben konnten nicht bestätigt werden. Prüft eure Beweisstücke.'};
          }
        }
      }
      return this.state(token, now);
    });
  }
  seal() { return this.one("SELECT value FROM settings WHERE key='seal'").value; }
  adminState(now = this.clock()) {
    const round = this.round(now);
    const teams = this.db.prepare('SELECT * FROM teams WHERE round_id=? ORDER BY id').all(round.id).map(row => {
      const t = this.parse(row);
      return {id:t.id, name:t.name, recovery:t.recovery, progress:complete(t.board), phase:t.phase,
        opened:Boolean(t.opened), finished:t.finished_us === null ? null : Math.floor(t.finished_us/1000),
        score:this.score(t), adjustment:t.adjustment, reason:t.reason};
    }).sort((a,b) => b.score.total - a.score.total || (a.score.place ?? 99) - (b.score.place ?? 99));
    teams.forEach((t,i) => {
      const prev = teams[i-1];
      t.rank = prev && prev.score.total === t.score.total && prev.score.place === t.score.place ? prev.rank : i+1;
    });
    return {now,round,teams};
  }
  admin(action, body) {
    return this.transaction(() => {
      const now = this.clock(), round = this.round(now);
      check(body.round === round.id, 409, 'Die Runde hat sich inzwischen geändert.');
      if (action === 'start') {
        check(round.status === 'waiting', 409, 'Diese Runde wurde bereits gestartet.');
        this.run('UPDATE rounds SET start=? WHERE id=?', now, round.id);
      } else if (action === 'reset') {
        check(body.confirm === 'NEUE RUNDE', 400, 'Zum Zurücksetzen bitte NEUE RUNDE eingeben.');
        this.run('INSERT INTO rounds(start) VALUES(NULL)');
      } else if (action === 'correct') {
        check(round.status === 'ended', 409, 'Punkte können nach Ablauf der Runde berichtigt werden.');
        const {base,reason,id} = body;
        check((base === null || (Number.isInteger(base) && base >= 0 && base <= 5)) &&
          typeof reason === 'string' && reason.trim().length > 0 && reason.length <= 160, 400, 'Bitte Grundpunkte (0–5) und eine kurze Begründung angeben.');
        check(this.run('UPDATE teams SET adjustment=?,reason=? WHERE id=? AND round_id=?',base,reason.trim(),id,round.id).changes === 1,
          404,'Team nicht gefunden.');
      } else throw new GameError(404, 'Unbekannte Aktion.');
      return this.adminState(now);
    });
  }
}
