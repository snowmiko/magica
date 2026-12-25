import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openDatabase } from '../src/db/database.ts'

test('upgrading 001 to 002 preserves project members and attachments', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tw-upgrade-'))
  const path = join(dir, 'teamwork.db')
  try {
    const legacy = new DatabaseSync(path)
    legacy.exec(readFileSync(new URL('../src/db/migrations/001_init.sql', import.meta.url), 'utf8'))
    legacy.exec("INSERT INTO dsh_teamwork_account(account_id, account_token) VALUES('upgrade-user', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')")
    legacy.exec("INSERT INTO dsh_teamwork_project(name, created_by) VALUES('upgrade-project', 'upgrade-user')")
    legacy.exec("INSERT INTO dsh_teamwork_project_member(project_id, account_id, role) VALUES(1, 'upgrade-user', 'owner')")
    legacy.exec("INSERT INTO dsh_teamwork_issue_attachment(target_type, target_id, file_id, role) VALUES('issue', 'issue-1', 'file-1', 'assigner')")
    legacy.close()

    const upgraded = openDatabase({ path })
    try {
      assert.equal(upgraded.userVersion, 2)
      const member = upgraded.db.prepare('SELECT member_kind AS memberKind FROM dsh_teamwork_project_member').get() as { memberKind: string }
      assert.equal(member.memberKind, 'human')
      const attachment = upgraded.db.prepare('SELECT target_type AS targetType FROM dsh_teamwork_issue_attachment').get() as { targetType: string }
      assert.equal(attachment.targetType, 'issue')
      const tables = upgraded.db.prepare("SELECT count(*) AS c FROM sqlite_master WHERE type='table' AND name LIKE 'dsh_teamwork_%'").get() as { c: number }
      assert.equal(tables.c, 13)
    } finally {
      upgraded.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
