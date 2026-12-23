import "dotenv/config";
import * as fs from "fs";
import * as path from "path";
import express, { Request, Response, NextFunction } from "express";
import { Pool } from "pg";
import { createPool, migrate } from "./db";
import {
  addAccount,
  addDatabase,
  getDatabase,
  listAccounts,
  listDatabases,
  setAccountDatabase,
  setAccountEnabled,
} from "./configStore";

const PORT = process.env.DASHBOARD_PORT ? Number(process.env.DASHBOARD_PORT) : 4000;
const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD;
const POLL_LOG_PATH = path.join(__dirname, "..", "poll.log");

const app = express();
app.use(express.json());

if (DASHBOARD_PASSWORD) {
  app.use((req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (header && header.startsWith("Basic ")) {
      const decoded = Buffer.from(header.slice(6), "base64").toString("utf-8");
      const password = decoded.split(":")[1] ?? "";
      if (password === DASHBOARD_PASSWORD) {
        return next();
      }
    }
    res.set("WWW-Authenticate", 'Basic realm="Unified Inbox"');
    res.status(401).send("Authentication required.");
  });
} else {
  console.warn(
    "WARNING: DASHBOARD_PASSWORD is not set in .env -- the control panel is running without a password."
  );
}

// A fresh pool per request against whichever database is asked for, so
// viewing/switching never depends on server restarts.
async function withPool<T>(databaseId: string, fn: (pool: Pool) => Promise<T>): Promise<T> {
  const database = getDatabase(databaseId);
  if (!database) throw new Error(`No such database: ${databaseId}`);
  const pool = createPool(database.databaseUrl);
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}

function resolveDatabaseId(req: Request): string {
  const requested = typeof req.query.databaseId === "string" ? req.query.databaseId : undefined;
  if (requested) return requested;
  const first = listAccounts().find((a) => a.databaseId)?.databaseId;
  if (first) return first;
  const firstDb = listDatabases()[0]?.id;
  if (firstDb) return firstDb;
  throw new Error("No database configured yet.");
}

app.get("/api/stats", async (req: Request, res: Response) => {
  try {
    const databaseId = resolveDatabaseId(req);
    const stats = await withPool(databaseId, async (pool) => {
      await migrate(pool);
      const [totalResult, byMailboxResult, todayResult] = await Promise.all([
        pool.query<{ total: string }>("select count(*)::int as total from emails"),
        pool.query<{ mailbox: string | null; count: string }>(
          "select coalesce(mailbox, 'unknown') as mailbox, count(*)::int as count from emails group by mailbox"
        ),
        pool.query<{ today: string }>(
          "select count(*)::int as today from emails where created_at >= date_trunc('day', now())"
        ),
      ]);
      return {
        total: totalResult.rows[0]?.total ?? 0,
        byMailbox: byMailboxResult.rows,
        today: todayResult.rows[0]?.today ?? 0,
      };
    });
    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.get("/api/emails", async (req: Request, res: Response) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Number(req.query.offset) || 0;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const databaseId = resolveDatabaseId(req);

    const emails = await withPool(databaseId, async (pool) => {
      if (q) {
        const result = await pool.query(
          `select id, from_addr, subject, sent_at, mailbox,
                  left(coalesce(body_text, ''), 200) as snippet
           from emails
           where subject ilike $1 or from_addr ilike $1
           order by created_at desc
           limit $2 offset $3`,
          [`%${q}%`, limit, offset]
        );
        return result.rows;
      }
      const result = await pool.query(
        `select id, from_addr, subject, sent_at, mailbox,
                left(coalesce(body_text, ''), 200) as snippet
         from emails
         order by created_at desc
         limit $1 offset $2`,
        [limit, offset]
      );
      return result.rows;
    });
    res.json(emails);
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.get("/api/emails/:id", async (req: Request, res: Response) => {
  try {
    const databaseId = resolveDatabaseId(req);
    const email = await withPool(databaseId, async (pool) => {
      const result = await pool.query("select * from emails where id = $1", [req.params.id]);
      return result.rows[0] ?? null;
    });
    if (!email) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(email);
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.get("/api/health", (_req: Request, res: Response) => {
  if (!fs.existsSync(POLL_LOG_PATH)) {
    res.json({ lines: [], lastModified: null });
    return;
  }
  const stat = fs.statSync(POLL_LOG_PATH);
  const content = fs.readFileSync(POLL_LOG_PATH, "utf-8");
  const lines = content.split("\n").filter(Boolean).slice(-50);
  res.json({ lines, lastModified: stat.mtime });
});

app.get("/api/accounts", (_req: Request, res: Response) => {
  const accounts = listAccounts().map((a) => ({ ...a, password: "••••••••" }));
  res.json({ accounts });
});

app.post("/api/accounts", (req: Request, res: Response) => {
  const { label, email, password, imapHost, imapPort, databaseId } = req.body ?? {};
  if (!label || !email || !password) {
    res.status(400).json({ error: "label, email, and password are required." });
    return;
  }
  if (databaseId && !getDatabase(databaseId)) {
    res.status(400).json({ error: `No such database: ${databaseId}` });
    return;
  }
  try {
    const account = addAccount({
      label,
      email,
      password,
      imapHost: imapHost || undefined,
      imapPort: imapPort ? Number(imapPort) : undefined,
      databaseId: databaseId || null,
    });
    res.json({ ...account, password: "••••••••" });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/api/accounts/:id/database", (req: Request, res: Response) => {
  try {
    const { databaseId } = req.body ?? {};
    if (!databaseId) {
      res.status(400).json({ error: "databaseId is required." });
      return;
    }
    setAccountDatabase(req.params.id, databaseId);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: String(err) });
  }
});

app.post("/api/accounts/:id/enabled", (req: Request, res: Response) => {
  try {
    const { enabled } = req.body ?? {};
    if (typeof enabled !== "boolean") {
      res.status(400).json({ error: "enabled (boolean) is required." });
      return;
    }
    setAccountEnabled(req.params.id, enabled);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: String(err) });
  }
});

app.get("/api/databases", (_req: Request, res: Response) => {
  const databases = listDatabases().map((d) => ({ ...d, databaseUrl: redact(d.databaseUrl) }));
  res.json({ databases });
});

app.post("/api/databases", (req: Request, res: Response) => {
  const { label, databaseUrl } = req.body ?? {};
  if (!label || !databaseUrl) {
    res.status(400).json({ error: "label and databaseUrl are required." });
    return;
  }
  const database = addDatabase(label, databaseUrl);
  res.json({ ...database, databaseUrl: redact(database.databaseUrl) });
});

function redact(databaseUrl: string): string {
  try {
    const url = new URL(databaseUrl);
    if (url.password) url.password = "••••••••";
    return url.toString();
  } catch {
    // Never echo back a string we couldn't parse -- it may still contain a
    // real credential (e.g. an unencoded special character in the password).
    return "(invalid connection string -- could not parse)";
  }
}

app.use(express.static(path.join(__dirname, "..", "public")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Unified Inbox control panel listening on port ${PORT}`);
});
