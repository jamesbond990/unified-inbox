-- Reference copy of the schema applied automatically by src/db.ts on startup.

create table if not exists emails (
  id bigserial primary key,
  message_id text unique not null,
  uid integer not null,
  from_addr text,
  to_addr text,
  subject text,
  sent_at timestamptz,
  body_text text,
  body_html text,
  created_at timestamptz not null default now()
);

-- Keyed on (account, mailbox) since IMAP UIDs are scoped per-mailbox --
-- INBOX and Spam each need their own progress bookmark.
create table if not exists sync_state (
  account text not null,
  mailbox text not null default 'INBOX',
  last_uid integer not null default 0,
  primary key (account, mailbox)
);
