import { Pool } from "pg";
import { ImapFlow } from "imapflow";
import { MailAccount, getDatabase, listActiveAccounts } from "./configStore";
import { createPool, migrate } from "./db";
import { connect, fetchNewMessages, findMailboxBySpecialUse } from "./imap";
import { parseMessage } from "./parse";
import { getLastUid, saveResults } from "./store";

async function pollMailbox(
  pool: Pool,
  client: ImapFlow,
  account: string,
  mailbox: string
): Promise<void> {
  const lastUid = await getLastUid(pool, account, mailbox);
  const { messages, uidNext } = await fetchNewMessages(client, mailbox, lastUid);

  if (messages.length === 0) {
    // First run establishes a baseline (uidNext) without backfilling history.
    // Later runs with nothing new just leave last_uid untouched.
    if (lastUid === 0) {
      await saveResults(pool, account, mailbox, [], uidNext - 1);
      console.log(`[${account}] [${mailbox}] Initialized. Starting from uid ${uidNext - 1}; no backfill performed.`);
    } else {
      console.log(`[${account}] [${mailbox}] No new messages.`);
    }
    return;
  }

  const items = [];
  let maxUid = lastUid;
  for (const msg of messages) {
    const parsed = await parseMessage(msg.source, msg.uid);
    items.push({ uid: msg.uid, parsed });
    if (msg.uid > maxUid) maxUid = msg.uid;
  }

  await saveResults(pool, account, mailbox, items, maxUid);
  console.log(`[${account}] [${mailbox}] Processed ${items.length} new message(s), last_uid now ${maxUid}.`);
}

async function pollAccount(account: MailAccount): Promise<void> {
  const database = getDatabase(account.databaseId!);
  if (!database) {
    console.error(`[${account.email}] Skipped: linked database no longer exists.`);
    return;
  }

  const pool = createPool(database.databaseUrl);
  try {
    await migrate(pool);

    const client = await connect({
      host: account.imapHost,
      port: account.imapPort,
      user: account.email,
      password: account.password,
    });
    try {
      // Spam/Junk is located by its IMAP special-use flag, so it works across
      // providers. Servers that don't advertise one just get INBOX polled.
      const spamMailbox = await findMailboxBySpecialUse(client, "\\Junk");
      const mailboxes = spamMailbox ? ["INBOX", spamMailbox] : ["INBOX"];

      for (const mailbox of mailboxes) {
        await pollMailbox(pool, client, account.email, mailbox);
      }
    } finally {
      await client.logout();
    }
  } finally {
    await pool.end();
  }
}

async function run(): Promise<void> {
  const accounts = listActiveAccounts();

  if (accounts.length === 0) {
    console.log("No enabled mail accounts with a linked database. Nothing to poll.");
    return;
  }

  // Sequential, not parallel: keeps IMAP connections well under providers'
  // per-account connection limits, and one account's failure (bad password,
  // IMAP timeout) can't abort the others.
  for (const account of accounts) {
    try {
      await pollAccount(account);
    } catch (err) {
      console.error(`[${account.email}] Poll failed:`, err);
    }
  }
}

run().catch((err) => {
  console.error("Poll failed:", err);
  process.exit(1);
});
