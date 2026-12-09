'use strict';

const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const Budget = require('../../budget.js');
const { EditError, requireEdit } = require('./edit.cjs');
const { originFor } = require('./architect.cjs');
const proposalTtl = 15 * 60 * 1000;

function openStore(filename, editor) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=2500;
    CREATE TABLE IF NOT EXISTS architecture_projects (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, head TEXT NOT NULL, rates TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS architecture_revisions (
      seq INTEGER PRIMARY KEY, project TEXT NOT NULL REFERENCES architecture_projects(id), id TEXT NOT NULL,
      parent TEXT, geometry_hash TEXT NOT NULL, payload TEXT NOT NULL, UNIQUE(project,id),
      FOREIGN KEY(project,parent) REFERENCES architecture_revisions(project,id)
    );
    CREATE TABLE IF NOT EXISTS architecture_origins (
      project TEXT PRIMARY KEY REFERENCES architecture_projects(id), payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS architecture_proposals (
      project TEXT NOT NULL REFERENCES architecture_projects(id), id TEXT PRIMARY KEY,
      base TEXT NOT NULL, command TEXT NOT NULL, predicted TEXT NOT NULL, expires INTEGER NOT NULL,
      FOREIGN KEY(project,base) REFERENCES architecture_revisions(project,id)
    );`);
  const projectRow = db.prepare('SELECT * FROM architecture_projects WHERE id=?');
  const revisions = db.prepare('SELECT id,parent,geometry_hash AS geometryHash FROM architecture_revisions WHERE project=? ORDER BY seq');
  const revisionRow = db.prepare('SELECT payload FROM architecture_revisions WHERE project=? AND id=?');
  const write = db.prepare('INSERT OR IGNORE INTO architecture_revisions(project,id,parent,geometry_hash,payload) VALUES(?,?,?,?,?)');
  const head = db.prepare('UPDATE architecture_projects SET head=? WHERE id=?');
  const clearProposals = db.prepare('DELETE FROM architecture_proposals WHERE project=?');
  function getProject(id) {
    const result = projectRow.get(id);
    requireEdit(result, 'project_not_found', 'Проект не найден.');
    return result;
  }
  function getRevision(project, id) {
    const row = revisionRow.get(project, id);
    requireEdit(row, 'revision_not_found', 'Версия этого проекта не найдена.');
    return JSON.parse(row.payload);
  }
  function transaction(run) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function save(project, version) {
    write.run(project,version.id,version.parent,version.geometryHash,JSON.stringify(version));
  }
  function assertCurrent(id, expected) {
    const p = getProject(id);
    requireEdit(p.head === expected, 'stale_revision', 'Проект уже изменён. Откройте текущую версию и повторите команду.',
      { currentRevision: p.head });
    return p;
  }
  function calculate(id,expected,command) {
    const project=assertCurrent(id,expected);
    return editor.apply(getRevision(id,expected),command,JSON.parse(project.rates));
  }
  function advance(id,next) {
    save(id,next);
    head.run(next.id,id);
    clearProposals.run(id);
    return next;
  }
  return {
    create(name, houseSpec, inputRates = {}, generation=null) {
      requireEdit(typeof name === 'string' && name.trim() && name.length <= 80, 'invalid_name', 'Укажите название проекта до 80 символов.');
      let rates;
      try { rates = Budget.normalize(inputRates); }
      catch (error) { throw new EditError('invalid_budget',error.message); }
      const original = editor.original(houseSpec,rates), id = randomUUID();
      const origin=originFor(original.houseSpec,generation);
      transaction(() => {
        db.prepare('INSERT INTO architecture_projects(id,name,head,rates) VALUES(?,?,?,?)').run(id,name.trim(),original.id,JSON.stringify(rates));
        save(id,original);
        db.prepare('INSERT INTO architecture_origins(project,payload) VALUES(?,?)').run(id,JSON.stringify(origin));
      });
      return id;
    },
    list() {
      return db.prepare('SELECT id,name,head FROM architecture_projects ORDER BY rowid').all();
    },
    read(id) {
      const { head, name } = getProject(id);
      const history=revisions.all(id);
      const saved=db.prepare('SELECT payload FROM architecture_origins WHERE project=?').get(id);
      const origin=saved?JSON.parse(saved.payload):originFor(getRevision(id,history[0].id).houseSpec);
      return { id,name,head,origin,history,revision:getRevision(id,head) };
    },
    current(id,expected) {
      assertCurrent(id,expected);
      return getRevision(id,expected);
    },
    getRevision,
    edit(id, expected, command) {
      const next = calculate(id,expected,command);
      transaction(() => {
        assertCurrent(id,expected);
        advance(id,next);
      });
      return next;
    },
    propose(id,expected,command) {
      const next=calculate(id,expected,command);
      const proposal=randomUUID();
      transaction(() => {
        assertCurrent(id,expected);
        // Only the most recent proposal for a project can be confirmed.
        clearProposals.run(id);
        db.prepare('INSERT INTO architecture_proposals(project,id,base,command,predicted,expires) VALUES(?,?,?,?,?,?)')
          .run(id,proposal,expected,JSON.stringify(next.command),next.id,Date.now()+proposalTtl);
      });
      return {id:proposal,revision:next};
    },
    confirm(id,expected,proposal) {
      return transaction(() => {
        assertCurrent(id,expected);
        const draft=db.prepare('SELECT * FROM architecture_proposals WHERE project=? AND id=?').get(id,proposal);
        requireEdit(draft&&draft.base===expected&&draft.expires>Date.now(),'stale_proposal','Предложение устарело. Получите новый предпросмотр.');
        const next=calculate(id,expected,JSON.parse(draft.command));
        requireEdit(next.id===draft.predicted,'stale_proposal','Результат изменился. Получите новый предпросмотр.');
        return advance(id,next);
      });
    },
    restore(id, expected, target) {
      return transaction(() => {
        assertCurrent(id,expected);
        const revision = getRevision(id,target);
        if(target!==expected) clearProposals.run(id);
        head.run(target,id);
        return revision;
      });
    },
    close() { db.close(); },
  };
}
module.exports = { openStore };
