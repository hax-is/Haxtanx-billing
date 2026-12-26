import { createHash } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";

type Provider = "mcb" | "kotak";
type ParsedSms = {
  amount: number | null;
  currency: "PKR" | "INR";
  transactionId: string | null;
  senderName: string | null;
  senderBank: string | null;
  occurredAt: string | null;
};

function parseSms(provider: Provider, raw: string): ParsedSms {
  const currency = provider === "mcb" ? "PKR" : "INR";
  const amountMatch = raw.match(/(?:PKR|INR|Rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i)
    ?? raw.match(/(?:received|credited|payment of)\s*(?:PKR|INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i);

  const transactionMatch = raw.match(/(?:tx\s*id|transaction\s*(?:id|no|number)|reference\s*(?:id|no|number)?|ref(?:erence)?|utr|rrn|upi\s*ref(?:erence)?)\s*[:#\-]?\s*([A-Z0-9-]{6,})/i);

  let senderName: string | null = null;
  let senderBank: string | null = null;

  if (provider === "mcb") {
    // Example: "received from Muhammad Hamza SadaPay in your MCB A/C..."
    const segment = raw.match(/received\s+from\s+(.+?)\s+in\s+your\s+MCB\b/i)?.[1]?.trim();
    if (segment) {
      const knownSenderBanks = [
        "SadaPay", "NayaPay", "JazzCash", "Easypaisa",
        "Habib Bank Ltd", "HBL", "UBL", "Meezan Bank",
        "Bank Alfalah", "Allied Bank", "Bank of Punjab",
      ];
      const lowerSegment = segment.toLowerCase();
      const bank = knownSenderBanks.find((name) =>
        lowerSegment.endsWith(` ${name.toLowerCase()}`)
      );
      if (bank) {
        senderBank = bank;
        senderName = segment.slice(0, segment.length - bank.length).trim();
      } else {
        senderName = segment;
      }
    }
  } else {
    // Example: "from MOHIT DALAL on 24-12-26.UPI Ref:..."
    senderName = raw.match(/\bfrom\s+(.+?)\s+on\s+\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/i)?.[1]?.trim() ?? null;
  }

  if (!senderName) {
    const genericSender = raw.match(/(?:from|sender|paid by)\s*[:\-]?\s*([A-Z][A-Z .'-]{2,50}?)(?=\s+(?:on|at|via|ref|utr|rrn|txn|transaction)\b|[,.;\n]|$)/i);
    senderName = genericSender?.[1]?.trim() ?? null;
  }

  const dateMatch = raw.match(/\b(\d{1,2}[-/]\d{1,2}[-/]\d{2,4}(?:[ T]+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?)\b/i);
  return {
    amount: amountMatch ? Number(amountMatch[1].replace(/,/g, "")) : null,
    currency,
    transactionId: transactionMatch?.[1] ?? null,
    senderName,
    senderBank,
    occurredAt: dateMatch?.[1] ?? null,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }

  const provider = req.query.provider;
  if (provider !== "mcb" && provider !== "kotak") {
    return res.status(404).json({ error: "unsupported_provider" });
  }

  const secret = process.env.BANK_SMS_WEBHOOK_SECRET;
  const authorization = req.headers.authorization;
  if (!secret || authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ error: "unauthorized" });
  }

  const payload = typeof req.body === "string" ? { body: req.body } : req.body;
  const rawSms = typeof payload?.body === "string" ? payload.body
    : typeof payload?.sms === "string" ? payload.sms : null;
  if (!rawSms || rawSms.length > 10000) {
    return res.status(400).json({ error: "invalid_sms_body" });
  }

  const parsed = parseSms(provider as Provider, rawSms);
  const fingerprint = createHash("sha256").update(`${provider}\n${rawSms}`).digest("hex");
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return res.status(503).json({ error: "storage_not_configured" });
  }

  const insert = await fetch(`${supabaseUrl.replace(/\/$/, "")}/rest/v1/bank_sms_events`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      provider,
      transaction_id: parsed.transactionId,
      sender_name: parsed.senderName,
      sender_bank: parsed.senderBank,
      amount: parsed.amount,
      currency: parsed.currency,
      occurred_at_text: parsed.occurredAt,
      raw_sms: rawSms,
      sms_fingerprint: fingerprint,
      status: "needs_review",
    }),
  });

  if (insert.status === 409) {
    return res.status(200).json({ status: "duplicate", transactionId: parsed.transactionId });
  }
  if (!insert.ok) {
    const detail = await insert.text();
    if (insert.status === 400 && /duplicate key|unique constraint/i.test(detail)) {
      return res.status(200).json({ status: "duplicate", transactionId: parsed.transactionId });
    }
    console.error("Bank SMS persistence failed", insert.status, detail);
    return res.status(502).json({ error: "storage_error" });
  }

  return res.status(202).json({
    status: "needs_review",
    provider,
    ...parsed,
    message: "SMS stored for review; no invoice was automatically marked as paid.",
  });
}
