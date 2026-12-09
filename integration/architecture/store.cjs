'use strict';

const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const Budget = require('../../budget.js');
const { EditError, requireEdit } = require('./edit.cjs');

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
    );`);
  const projectRow = db.prepare('SELECT * FROM architecture_projects WHERE id=?');
  const revisions = db.prepare('SELECT id,parent,geometry_hash AS geometryHash FROM architecture_revisions WHERE project=? ORDER BY seq');
  const revisionRow = db.prepare('SELECT payload FROM architecture_revisions WHERE project=? AND id=?');
  const write = db.prepare('INSERT OR IGNORE INTO architecture_revisions(project,id,parent,geometry_hash,payload) VALUES(?,?,?,?,?)');
  const head = db.prepare('UPDATE architecture_projects SET head=? WHERE id=?');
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
  return {
    create(name, houseSpec, inputRates = {}) {
      requireEdit(typeof name === 'string' && name.trim() && name.length <= 80, 'invalid_name', 'Укажите название проекта до 80 символов.');
      let rates;
      try { rates = Budget.normalize(inputRates); }
      catch (error) { throw new EditError('invalid_budget',error.message); }
      const original = editor.original(houseSpec,rates), id = randomUUID();
      transaction(() => {
        db.prepare('INSERT INTO architecture_projects(id,name,head,rates) VALUES(?,?,?,?)').run(id,name.trim(),original.id,JSON.stringify(rates));
        save(id,original);
      });
      return id;
    },
    list() {
      return db.prepare('SELECT id,name,head FROM architecture_projects ORDER BY rowid').all();
    },
    read(id) {
      const { head, name } = getProject(id);
      return { id,name,head,history:revisions.all(id),revision:getRevision(id,head) };
    },
    getRevision,
    edit(id, expected, command) {
      const project = assertCurrent(id,expected);
      const next = editor.apply(getRevision(id,expected),command,JSON.parse(project.rates));
      transaction(() => {
        assertCurrent(id,expected);
        save(id,next);
        head.run(next.id,id);
      });
      return next;
    },
    restore(id, expected, target) {
      return transaction(() => {
        assertCurrent(id,expected);
        const revision = getRevision(id,target);
        head.run(target,id);
        return revision;
      });
    },
    close() { db.close(); },
  };
}
module.exports = { openStore };
