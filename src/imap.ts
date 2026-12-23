import { ImapFlow } from "imapflow";

export interface FetchedMessage {
  uid: number;
  source: Buffer;
}

export interface ImapLogin {
  host: string;
  port: number;
  user: string;
  password: string;
}

export async function connect(login: ImapLogin): Promise<ImapFlow> {
  const client = new ImapFlow({
    host: login.host,
    port: login.port,
    // 993 is TLS from the start; 143 starts plain and is upgraded via
    // STARTTLS, which ImapFlow does automatically when the server offers it.
    secure: login.port !== 143,
    auth: {
      user: login.user,
      pass: login.password,
    },
    logger: false,
  });
  try {
    await client.connect();
    return client;
  } catch (err) {
    // On auth/connect failure, ImapFlow can leave its socket open, which
    // keeps the Node process alive indefinitely -- close it before rethrowing.
    client.close();
    throw err;
  }
}

/**
 * Finds a mailbox by its special-use flag (e.g. "\\Junk" for Spam) rather than
 * a hardcoded path, since folder names differ between providers and languages
 * ("[Gmail]/Spam", "Junk", "Junk Email", "Bulk", ...).
 */
export async function findMailboxBySpecialUse(
  client: ImapFlow,
  specialUse: string
): Promise<string | null> {
  const list = await client.list();
  const match = list.find((m) => m.specialUse === specialUse);
  return match ? match.path : null;
}

/**
 * Returns new messages with uid > lastUid in the given mailbox, and the
 * mailbox's current uidNext (used to establish a baseline on first run
 * without importing mailbox history).
 */
export async function fetchNewMessages(
  client: ImapFlow,
  mailboxPath: string,
  lastUid: number
): Promise<{ messages: FetchedMessage[]; uidNext: number }> {
  const lock = await client.getMailboxLock(mailboxPath);
  try {
    const uidNext = client.mailbox && "uidNext" in client.mailbox ? client.mailbox.uidNext : 1;

    if (lastUid === 0) {
      // First run: establish baseline, don't backfill the whole mailbox.
      return { messages: [], uidNext };
    }

    if (lastUid + 1 >= uidNext) {
      // Nothing new. IMAP UID ranges like "N:*" where N exceeds the highest
      // existing UID get normalized by the server and re-match the last
      // message instead of returning empty, so this must be checked first.
      return { messages: [], uidNext };
    }

    const uids = await client.search({ uid: `${lastUid + 1}:*` }, { uid: true });
    if (!uids || uids.length === 0) {
      return { messages: [], uidNext };
    }

    const messages: FetchedMessage[] = [];
    for await (const msg of client.fetch(uids, { source: true, uid: true }, { uid: true })) {
      if (msg.source) {
        messages.push({ uid: msg.uid, source: msg.source });
      }
    }
    return { messages, uidNext };
  } finally {
    lock.release();
  }
}
