import "dotenv/config";
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { detectImapSettings } from "./providers";

const CONFIG_PATH = path.join(__dirname, "..", "config.json");

export interface MailAccount {
  id: string;
  label: string;
  email: string;
  password: string;
  imapHost: string;
  imapPort: number;
  databaseId: string | null;
  enabled: boolean;
}

export interface DatabaseConnection {
  id: string;
  label: string;
  databaseUrl: string;
}

interface Store {
  accounts: MailAccount[];
  databases: DatabaseConnection[];
}

export interface NewAccount {
  label: string;
  email: string;
  password: string;
  imapHost?: string;
  imapPort?: number;
  databaseId: string | null;
}

/**
 * Fills in the IMAP server: an explicit host wins, otherwise it is detected
 * from the address's domain. Throws if neither is available.
 */
export function resolveImapServer(
  email: string,
  imapHost?: string,
  imapPort?: number
): { imapHost: string; imapPort: number } {
  const detected = detectImapSettings(email);
  const host = imapHost?.trim() || detected?.host;
  if (!host) {
    throw new Error(
      `Can't detect the IMAP server for ${email}. Enter it explicitly (e.g. imap.yourdomain.com).`
    );
  }
  return { imapHost: host, imapPort: imapPort || detected?.port || 993 };
}

// First run: seed from .env so a single account can be set up without the panel.
function seedFromEnv(): Store {
  const store: Store = { accounts: [], databases: [] };
  const { EMAIL_ADDRESS, EMAIL_PASSWORD, IMAP_HOST, IMAP_PORT, DATABASE_URL } = process.env;

  let databaseId: string | null = null;
  if (DATABASE_URL) {
    const database: DatabaseConnection = {
      id: crypto.randomUUID(),
      label: "Default",
      databaseUrl: DATABASE_URL,
    };
    store.databases.push(database);
    databaseId = database.id;
  }

  if (EMAIL_ADDRESS && EMAIL_PASSWORD) {
    store.accounts.push({
      id: crypto.randomUUID(),
      label: EMAIL_ADDRESS,
      email: EMAIL_ADDRESS,
      password: EMAIL_PASSWORD,
      ...resolveImapServer(EMAIL_ADDRESS, IMAP_HOST, IMAP_PORT ? Number(IMAP_PORT) : undefined),
      databaseId,
      enabled: true,
    });
  }

  return store;
}

function load(): Store {
  if (!fs.existsSync(CONFIG_PATH)) {
    const store = seedFromEnv();
    save(store);
    return store;
  }
  return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf-8"));
}

function save(store: Store): void {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(store, null, 2), { mode: 0o600 });
}

export function listAccounts(): MailAccount[] {
  return load().accounts;
}

export function listDatabases(): DatabaseConnection[] {
  return load().databases;
}

export function getAccount(id: string): MailAccount | undefined {
  return load().accounts.find((a) => a.id === id);
}

export function getDatabase(id: string): DatabaseConnection | undefined {
  return load().databases.find((d) => d.id === id);
}

// Every account that should be polled: enabled, with a database assigned.
export function listActiveAccounts(): MailAccount[] {
  return load().accounts.filter((a) => a.enabled && a.databaseId);
}

export function addAccount(input: NewAccount): MailAccount {
  const store = load();
  const account: MailAccount = {
    id: crypto.randomUUID(),
    label: input.label,
    email: input.email,
    password: input.password,
    ...resolveImapServer(input.email, input.imapHost, input.imapPort),
    databaseId: input.databaseId,
    enabled: true,
  };
  store.accounts.push(account);
  save(store);
  return account;
}

export function addDatabase(label: string, databaseUrl: string): DatabaseConnection {
  const store = load();
  const database: DatabaseConnection = { id: crypto.randomUUID(), label, databaseUrl };
  store.databases.push(database);
  save(store);
  return database;
}

export function setAccountDatabase(accountId: string, databaseId: string): void {
  const store = load();
  const account = store.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error(`No such account: ${accountId}`);
  if (!store.databases.some((d) => d.id === databaseId)) {
    throw new Error(`No such database: ${databaseId}`);
  }
  account.databaseId = databaseId;
  save(store);
}

export function setAccountEnabled(accountId: string, enabled: boolean): void {
  const store = load();
  const account = store.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error(`No such account: ${accountId}`);
  account.enabled = enabled;
  save(store);
}
