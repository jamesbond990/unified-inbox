export interface ImapSettings {
  host: string;
  port: number;
}

// IMAP servers for common consumer providers, matched on the address's domain.
// Custom domains (Google Workspace, Microsoft 365, cPanel/hosting mail, etc.)
// aren't guessable, so for those the server must be entered explicitly.
const KNOWN_PROVIDERS: Array<{ domains: RegExp; settings: ImapSettings }> = [
  { domains: /^(gmail|googlemail)\.com$/, settings: { host: "imap.gmail.com", port: 993 } },
  { domains: /^(outlook|hotmail|live|msn)\.[a-z.]+$/, settings: { host: "outlook.office365.com", port: 993 } },
  { domains: /^(yahoo|ymail)\.[a-z.]+$/, settings: { host: "imap.mail.yahoo.com", port: 993 } },
  { domains: /^(icloud|me|mac)\.com$/, settings: { host: "imap.mail.me.com", port: 993 } },
  { domains: /^aol\.com$/, settings: { host: "imap.aol.com", port: 993 } },
  { domains: /^zoho(mail)?\.[a-z.]+$/, settings: { host: "imap.zoho.com", port: 993 } },
  { domains: /^gmx\.[a-z.]+$/, settings: { host: "imap.gmx.com", port: 993 } },
  { domains: /^fastmail\.(com|fm)$/, settings: { host: "imap.fastmail.com", port: 993 } },
  { domains: /^yandex\.[a-z.]+$/, settings: { host: "imap.yandex.com", port: 993 } },
];

export function detectImapSettings(email: string): ImapSettings | null {
  const domain = email.split("@")[1]?.trim().toLowerCase();
  if (!domain) return null;
  return KNOWN_PROVIDERS.find((p) => p.domains.test(domain))?.settings ?? null;
}
