import { Pool } from "pg";

export function createPool(databaseUrl: string): Pool {
  return new Pool({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false },
  });
}

const MIGRATION_SQL = `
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

create table if not exists sync_state (
  account text not null,
  mailbox text not null default 'INBOX',
  last_uid integer not null default 0,
  primary key (account, mailbox)
);

-- IMAP UIDs are scoped per-mailbox, so tracking progress across multiple
-- mailboxes (e.g. INBOX and Spam) requires keying on (account, mailbox)
-- rather than account alone. Migrate any pre-existing single-mailbox table.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_name = 'sync_state' and column_name = 'mailbox'
  ) then
    alter table sync_state add column mailbox text not null default 'INBOX';
    alter table sync_state drop constraint sync_state_pkey;
    alter table sync_state add primary key (account, mailbox);
  end if;
end $$;

-- Which mailbox (INBOX vs Spam) captured each email, for the dashboard's
-- per-mailbox breakdown. Nullable since existing rows predate this column.
alter table emails add column if not exists mailbox text;
`;

export async function migrate(pool: Pool): Promise<void> {
  await pool.query(MIGRATION_SQL);
}
