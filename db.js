"use strict";
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const cfg = require("./config");
fs.mkdirSync(cfg.dataDir, { recursive: true });
const db = new DatabaseSync(path.join(cfg.dataDir, "campusconnect.db"));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN('student','admin')),
  name TEXT NOT NULL DEFAULT '', department TEXT NOT NULL DEFAULT '', student_id TEXT NOT NULL DEFAULT '',
  email TEXT, year TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL, recovery_hash TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'live', is_guest INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_student_email ON users(email, role, scope) WHERE email IS NOT NULL AND email != '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_admin_staff ON users(student_id, role, scope) WHERE role='admin' AND student_id != '';
CREATE TABLE IF NOT EXISTS issues(
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, category TEXT NOT NULL, location TEXT NOT NULL,
  impact TEXT NOT NULL, urgency TEXT NOT NULL, description TEXT NOT NULL,
  skills TEXT NOT NULL DEFAULT '[]',
  anonymous INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','approved','in_progress','resolved','rejected')),
  scope TEXT NOT NULL DEFAULT 'live', created_at TEXT NOT NULL, updated_at TEXT,
  reviewed_at TEXT, reviewed_by TEXT);
CREATE INDEX IF NOT EXISTS idx_issues_scope_status ON issues(scope, status);
CREATE TABLE IF NOT EXISTS talents(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  headline TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT '', skills TEXT NOT NULL DEFAULT '[]',
  availability TEXT NOT NULL DEFAULT 'Not specified', portfolio TEXT NOT NULL DEFAULT '', updated_at TEXT);
CREATE TABLE IF NOT EXISTS interests(
  id TEXT PRIMARY KEY, issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL,
  UNIQUE(issue_id, user_id));
CREATE TABLE IF NOT EXISTS contributions(
  id TEXT PRIMARY KEY, issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skills TEXT NOT NULL DEFAULT '[]', availability TEXT NOT NULL DEFAULT 'Not specified',
  message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','accepted','rejected')),
  created_at TEXT NOT NULL, reviewed_at TEXT, reviewed_by TEXT,
  UNIQUE(issue_id, user_id));
CREATE INDEX IF NOT EXISTS idx_contributions_issue ON contributions(issue_id);
CREATE INDEX IF NOT EXISTS idx_contributions_user ON contributions(user_id);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(
  id TEXT PRIMARY KEY, action TEXT NOT NULL, detail TEXT, actor TEXT, at TEXT NOT NULL);
`);
// Migrate legacy databases where users had NOT NULL email / table-level UNIQUE(email,role,scope) or issues lacked skills
const usersSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
if (usersSchema && /UNIQUE\s*\(\s*email\s*,\s*role\s*,\s*scope\s*\)/i.test(usersSchema.sql)) {
  db.exec(`
    PRAGMA foreign_keys = OFF;
    BEGIN;
    CREATE TABLE users_new(
      id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN('student','admin')),
      name TEXT NOT NULL DEFAULT '', department TEXT NOT NULL DEFAULT '', student_id TEXT NOT NULL DEFAULT '',
      email TEXT, year TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL, recovery_hash TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'live', is_guest INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    INSERT INTO users_new SELECT id,role,CASE WHEN role='admin' AND is_guest=0 THEN '' ELSE name END,CASE WHEN role='admin' AND is_guest=0 THEN '' ELSE department END,student_id,CASE WHEN role='admin' THEN NULL ELSE email END,CASE WHEN role='admin' THEN '' ELSE year END,password_hash,recovery_hash,scope,is_guest,created_at FROM users;
    DROP TABLE users;
    ALTER TABLE users_new RENAME TO users;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_student_email ON users(email, role, scope) WHERE email IS NOT NULL AND email != '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_admin_staff ON users(student_id, role, scope) WHERE role='admin' AND student_id != '';
    COMMIT;
    PRAGMA foreign_keys = ON;
  `);
}
const issueCols = db.prepare("PRAGMA table_info(issues)").all().map(c => c.name);
if (!issueCols.includes("skills")) {
  db.exec("ALTER TABLE issues ADD COLUMN skills TEXT NOT NULL DEFAULT '[]'");
}
const newId = p => `${p}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
module.exports = { db, newId };
