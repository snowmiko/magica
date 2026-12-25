-- dsh-teamwork · 002_ultra_discussions.sql
-- Ultra discussion groups: assistant directory, discussion, members, events,
-- project-member assistant fields, and the attachment discussion_event target.

ALTER TABLE dsh_teamwork_project_member
  ADD COLUMN member_kind TEXT NOT NULL DEFAULT 'human'
    CHECK (member_kind IN ('human','assistant'));
ALTER TABLE dsh_teamwork_project_member ADD COLUMN summary TEXT;
ALTER TABLE dsh_teamwork_project_member ADD COLUMN capabilities TEXT;
CREATE INDEX idx_tw_member_kind ON dsh_teamwork_project_member(project_id, member_kind);

CREATE TABLE dsh_teamwork_assistant (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  assistant_id TEXT NOT NULL,
  account_id   TEXT NOT NULL,
  instance     TEXT NOT NULL,
  name         TEXT NOT NULL,
  template_id  TEXT NOT NULL,
  plugin_name  TEXT,
  status       TEXT NOT NULL DEFAULT 'active',
  last_seen_at TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT ck_tw_assistant_status CHECK (status IN ('active','inactive')),
  CONSTRAINT ck_tw_assistant_name   CHECK (length(trim(name)) BETWEEN 1 AND 200)
);
CREATE UNIQUE INDEX uk_tw_assistant_id       ON dsh_teamwork_assistant(assistant_id);
CREATE INDEX        idx_tw_assistant_acct    ON dsh_teamwork_assistant(account_id);
CREATE INDEX        idx_tw_assistant_instance ON dsh_teamwork_assistant(instance);
CREATE INDEX        idx_tw_assistant_status  ON dsh_teamwork_assistant(account_id, status);

CREATE TABLE dsh_teamwork_discussion (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  discussion_id TEXT NOT NULL,
  project_id    INTEGER NOT NULL,
  name          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',
  created_by    TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  closed_at     TEXT,
  CONSTRAINT ck_tw_discussion_status CHECK (status IN ('pending','ready','active','closed')),
  CONSTRAINT ck_tw_discussion_name   CHECK (length(trim(name)) BETWEEN 1 AND 100),
  CONSTRAINT ck_tw_discussion_closed CHECK (
       (status = 'closed' AND closed_at IS NOT NULL)
    OR (status <> 'closed' AND closed_at IS NULL)
  )
);
CREATE UNIQUE INDEX uk_tw_discussion_id       ON dsh_teamwork_discussion(discussion_id);
CREATE INDEX        idx_tw_discussion_project ON dsh_teamwork_discussion(project_id, status);
CREATE INDEX        idx_tw_discussion_updated ON dsh_teamwork_discussion(updated_at DESC);

CREATE TABLE dsh_teamwork_discussion_member (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  discussion_id  TEXT NOT NULL,
  member_kind    TEXT NOT NULL,
  account_id     TEXT NOT NULL,
  role           TEXT NOT NULL,
  responsibility TEXT NOT NULL,
  status         TEXT,
  instance       TEXT,
  track_id       TEXT,
  last_error     TEXT,
  ready_at       TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT ck_tw_discussion_member_kind CHECK (member_kind IN ('human','assistant')),
  CONSTRAINT ck_tw_discussion_member_role CHECK (role IN ('human','ultraimp','sceneimp')),
  CONSTRAINT ck_tw_discussion_member_responsibility CHECK (length(trim(responsibility)) >= 1),
  CONSTRAINT ck_tw_discussion_member_shape CHECK (
       (member_kind = 'human' AND role = 'human'
          AND status IS NULL AND instance IS NULL AND track_id IS NULL
          AND last_error IS NULL AND ready_at IS NULL)
    OR (member_kind = 'assistant' AND role IN ('ultraimp','sceneimp')
          AND status IN ('pending','ready','failed','left')
          AND (status <> 'ready'
               OR (instance IS NOT NULL AND track_id IS NOT NULL AND ready_at IS NOT NULL)))
  )
);
CREATE UNIQUE INDEX uk_tw_discussion_member        ON dsh_teamwork_discussion_member(discussion_id, account_id);
CREATE UNIQUE INDEX uk_tw_discussion_member_leader ON dsh_teamwork_discussion_member(discussion_id)
  WHERE role = 'ultraimp';
CREATE INDEX        idx_tw_discussion_member_acct  ON dsh_teamwork_discussion_member(account_id, member_kind, status);
CREATE INDEX        idx_tw_discussion_member_group ON dsh_teamwork_discussion_member(discussion_id, status);

CREATE TABLE dsh_teamwork_discussion_event (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id      TEXT NOT NULL,
  discussion_id TEXT NOT NULL,
  event_type    TEXT NOT NULL,
  author        TEXT,
  author_type   TEXT,
  receiver      TEXT NOT NULL,
  receiver_type TEXT NOT NULL,
  content       TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT ck_tw_discussion_event_type CHECK (event_type IN ('message','track.create','track.retire')),
  CONSTRAINT ck_tw_discussion_event_author_type CHECK (author_type IS NULL OR author_type IN ('assistant','human')),
  CONSTRAINT ck_tw_discussion_event_receiver_type CHECK (receiver_type IN ('assistant','human')),
  CONSTRAINT ck_tw_discussion_event_shape CHECK (
       (event_type = 'message' AND author IS NOT NULL AND author_type IS NOT NULL
          AND receiver_type IN ('assistant','human'))
    OR (event_type IN ('track.create','track.retire') AND author IS NULL AND author_type IS NULL
          AND receiver_type = 'assistant')
  ),
  CONSTRAINT ck_tw_discussion_event_content CHECK (json_valid(content))
);
CREATE UNIQUE INDEX uk_tw_discussion_event_id              ON dsh_teamwork_discussion_event(event_id);
CREATE INDEX        idx_tw_discussion_event_group          ON dsh_teamwork_discussion_event(discussion_id, id);
CREATE INDEX        idx_tw_discussion_event_receiver       ON dsh_teamwork_discussion_event(receiver_type, receiver, id);
CREATE INDEX        idx_tw_discussion_event_receiver_group ON dsh_teamwork_discussion_event(receiver_type, receiver, discussion_id, id);

-- Attachment target_type gains 'discussion_event': SQLite cannot alter a CHECK,
-- so rebuild the table and recreate its indexes.
ALTER TABLE dsh_teamwork_issue_attachment RENAME TO dsh_teamwork_issue_attachment_old;
CREATE TABLE dsh_teamwork_issue_attachment (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  file_id     TEXT NOT NULL,
  file_name   TEXT,
  role        TEXT NOT NULL,
  description TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT ck_tw_attachment_target CHECK (target_type IN ('issue','comment','discussion_event')),
  CONSTRAINT ck_tw_attachment_role   CHECK (role IN ('assigner','assignee'))
);
INSERT INTO dsh_teamwork_issue_attachment
  (id, target_type, target_id, file_id, file_name, role, description, created_at, updated_at)
SELECT id, target_type, target_id, file_id, file_name, role, description, created_at, updated_at
  FROM dsh_teamwork_issue_attachment_old;
DROP TABLE dsh_teamwork_issue_attachment_old;
CREATE UNIQUE INDEX uk_tw_attachment             ON dsh_teamwork_issue_attachment(target_type, target_id, file_id);
CREATE INDEX        idx_tw_attachment_target     ON dsh_teamwork_issue_attachment(target_type, target_id);
CREATE INDEX        idx_tw_attachment_target_role ON dsh_teamwork_issue_attachment(target_type, target_id, role);

PRAGMA user_version = 2;
