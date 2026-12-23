# Unified Inbox

**One place for all your team's email, from any provider, without sharing a single mailbox password.**

Unified Inbox collects mail from any number of email accounts (Gmail, Yahoo, iCloud, Zoho, Fastmail, your own company domain, or any other IMAP mailbox) into one database, and shows it in a single password-protected control panel.

Mailbox passwords stay on the server. Team members sign in to the panel and read the mail; they never log in to the mailboxes themselves.

## Why

Shared addresses such as support, sales, billing or notifications are often handled by passing the mailbox password around. That gives every person full control of the account: they can send as it, change its settings, or lock everyone else out. Taking access away later means changing the password for everyone.

Unified Inbox separates *reading the mail* from *owning the mailbox*:

- An administrator connects each mailbox once.
- A poller copies new messages from **Inbox** and **Spam** into Postgres.
- Staff use the control panel to browse, search and open messages from every connected account.

## Works with any email provider

Unified Inbox uses standard **IMAP**, so it isn't tied to one provider. Mix and match accounts from different providers in the same panel.

| Provider | Server | Notes |
|---|---|---|
| Gmail / Google Workspace | auto-detected for `@gmail.com` | Use an [app password](https://support.google.com/accounts/answer/185833). Workspace domains: enter `imap.gmail.com` |
| Yahoo Mail | auto-detected | Use an app password |
| iCloud Mail | auto-detected | Use an app-specific password |
| Zoho, Fastmail, GMX, AOL, Yandex | auto-detected | Enable IMAP in the provider's settings |
| Your own domain (cPanel, Plesk, any mail host) | enter it, e.g. `mail.yourdomain.com` | Any server that supports IMAP over TLS |
| Outlook, Hotmail, Microsoft 365 | `outlook.office365.com` | Microsoft now requires OAuth sign-in for IMAP and rejects password login. OAuth support is on the roadmap |

For known consumer domains the IMAP server is detected automatically from the email address. For anything else, enter the server and port when adding the account.

Spam is found by the standard IMAP `\Junk` flag, so it works whatever the provider calls the folder (`[Gmail]/Spam`, `Junk`, `Bulk`, ...). If a server doesn't mark a spam folder, only the Inbox is collected.

## Features

- **Any IMAP provider.** Many accounts, many providers, one panel.
- **Multiple databases.** Send each account to its own Postgres database, or share one.
- **Incremental sync.** Progress is tracked per account and mailbox by IMAP UID. The first run sets a starting point instead of importing years of history.
- **Safe writes.** Messages and sync progress are saved in a single transaction, so a crash can't skip mail. Duplicates are ignored by `Message-ID`.
- **Readable bodies.** Plain text is derived from the HTML part, because many HTML emails ship a near-empty text part.
- **Control panel.** Stats (total, today, inbox, spam), search by subject or sender, full message view, poller health log, and account and database management.
- **Credential hygiene.** Mailbox and database passwords are masked in every API response.

## Architecture

```
 Mailboxes (any IMAP provider) ──IMAP/TLS──▶ Poller (src/index.ts) ──▶ Postgres
                                                                         │
 Team members ──HTTP + password──▶ Control panel (src/server.ts) ◀───────┘
```

| File | Role |
|---|---|
| `src/index.ts` | Poller entry point: one pass over every enabled account |
| `src/imap.ts` | IMAP connection, spam-folder lookup, incremental fetch |
| `src/providers.ts` | IMAP server auto-detection for common providers |
| `src/parse.ts` | MIME parsing and HTML-to-text conversion |
| `src/store.ts` | Transactional insert and sync-state tracking |
| `src/db.ts` | Connection pool and automatic schema migration |
| `src/configStore.ts` | Mail accounts and databases, stored in `config.json` |
| `src/server.ts` | Express API and static control panel |
| `public/` | Control panel UI (vanilla JS, no build step) |
| `sql/schema.sql` | Reference copy of the schema |

**Tech stack:** TypeScript, Node.js, Express, ImapFlow, mailparser, PostgreSQL.

## Getting started

### Requirements

- Node.js 18 or later
- A PostgreSQL database (local or hosted)
- For each mailbox: IMAP enabled, and a password or app password

### Setup

```bash
npm install
cp .env.example .env      # set DASHBOARD_PASSWORD, and optionally a first account
npm run build
```

The database schema is created automatically on first connection.

### Run the control panel

```bash
npm run server            # or: npm run server:dev
```

Open `http://localhost:4000` and sign in with `DASHBOARD_PASSWORD` (any username). Add a database on the **Databases** tab, then your mailboxes on the **Mail Accounts** tab.

### Run the poller

The poller does one pass and exits, so schedule it:

```bash
# cron, every 5 minutes
*/5 * * * * cd /path/to/unified-inbox && node dist/index.js >> poll.log 2>&1
```

On Windows, use Task Scheduler. The panel's **Poller health** section shows the last lines of `poll.log`.

## Configuration

| Variable | Purpose |
|---|---|
| `DASHBOARD_PASSWORD` | Password for the control panel. **Always set this.** |
| `DASHBOARD_PORT` | Port for the control panel (default `4000`) |
| `EMAIL_ADDRESS`, `EMAIL_PASSWORD`, `IMAP_HOST`, `IMAP_PORT`, `DATABASE_URL` | Optional. Used only to create `config.json` on the first run |

Mail accounts and databases are then stored in `config.json`, which is git-ignored.

## Security notes

- `config.json` holds mailbox passwords and database URLs in plain text. Keep it on the server only and restrict who can read it.
- The panel uses HTTP Basic auth with one shared password. Put it behind HTTPS (a reverse proxy) if it is reachable from outside your network.
- Postgres connections use TLS without certificate verification, for compatibility with hosted providers. Enable verification if your provider supports it.
- Anyone with the panel password can read every stored message, so give it only to people who should see that mail.

## Roadmap

- OAuth sign-in for Microsoft (Outlook, Hotmail, Microsoft 365) and Google
- Per-user logins and per-account permissions in the panel
- Encrypting stored mailbox passwords

## Credits

The control panel uses the [Inter](https://rsms.me/inter/) typeface (SIL Open Font License).

## License

[MIT](LICENSE)
