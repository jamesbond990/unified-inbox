import { Pool } from "pg";
import { ParsedEmail } from "./parse";

export interface StoredItem {
  uid: number;
  parsed: ParsedEmail;
}

/**
 * Inserts new emails and advances sync_state.last_uid in a single transaction,
 * so a crash mid-run can't record progress without also recording the mail.
 */
export async function saveResults(
  pool: Pool,
  account: string,
  mailbox: string,
  items: StoredItem[],
  newLastUid: number
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    for (const { uid, parsed } of items) {
      await client.query(
        `insert into emails
           (message_id, uid, mailbox, from_addr, to_addr, subject, sent_at, body_text, body_html)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (message_id) do nothing`,
        [
          parsed.messageId,
          uid,
          mailbox,
          parsed.from,
          parsed.to,
          parsed.subject,
          parsed.sentAt,
          parsed.bodyText,
          parsed.bodyHtml,
        ]
      );
    }

    await client.query(
      `insert into sync_state (account, mailbox, last_uid)
       values ($1, $2, $3)
       on conflict (account, mailbox) do update set last_uid = excluded.last_uid`,
      [account, mailbox, newLastUid]
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function getLastUid(pool: Pool, account: string, mailbox: string): Promise<number> {
  const result = await pool.query<{ last_uid: number }>(
    "select last_uid from sync_state where account = $1 and mailbox = $2",
    [account, mailbox]
  );
  return result.rows[0]?.last_uid ?? 0;
}
