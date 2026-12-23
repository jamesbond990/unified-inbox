import { simpleParser } from "mailparser";
import { convert } from "html-to-text";

export interface ParsedEmail {
  messageId: string;
  from: string | null;
  to: string | null;
  subject: string | null;
  sentAt: Date | null;
  bodyText: string | null;
  bodyHtml: string | null;
}

export async function parseMessage(source: Buffer, uid: number): Promise<ParsedEmail> {
  const parsed = await simpleParser(source);
  const html = typeof parsed.html === "string" ? parsed.html : null;

  // Marketing/transactional HTML emails often ship a sparse plain-text
  // fallback (just a disclaimer + tracking link) that omits the actual
  // visible content, which only exists in the HTML part. So when HTML is
  // present, derive the text from it instead of trusting the separate
  // plain-text MIME part; only fall back to that part for text-only mail.
  const bodyText = html ? convert(html, { wordwrap: false }) : parsed.text ?? null;

  return {
    // Fall back to a synthetic id if a message is somehow missing Message-ID.
    messageId: parsed.messageId ?? `uid-${uid}@no-message-id.local`,
    from: parsed.from?.text ?? null,
    to: Array.isArray(parsed.to)
      ? parsed.to.map((addr) => addr.text).join(", ")
      : parsed.to?.text ?? null,
    subject: parsed.subject ?? null,
    sentAt: parsed.date ?? null,
    bodyText,
    bodyHtml: html,
  };
}
