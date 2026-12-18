// Outbound delivery. Real providers are used when their keys are set; otherwise
// messages are marked "simulated" so the automation is still visible end to end.
import type { Channel } from "@shared/crm";

export type Delivery = { status: "sent" | "simulated" | "failed"; provider: string; providerMessageId?: string; error?: string };

export type OutgoingMessage = {
  channel: Channel;
  to: string;
  subject?: string | null;
  body: string;
  providerTemplate?: string | null;
  providerParams?: string[];
};

export function providerStatus() {
  return {
    whatsapp: Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
    email: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
    sms: Boolean(process.env.SMS_WEBHOOK_URL),
  };
}

async function sendWhatsApp(msg: OutgoingMessage): Promise<Delivery> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN!;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID!;
  const version = process.env.WHATSAPP_API_VERSION ?? "v21.0";
  const to = msg.to.replace(/\D/g, "");
  // Business-initiated messages outside the 24h window must use an approved template.
  const payload = msg.providerTemplate
    ? {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: msg.providerTemplate,
          language: { code: process.env.WHATSAPP_TEMPLATE_LANG ?? "en" },
          components: msg.providerParams?.length
            ? [{ type: "body", parameters: msg.providerParams.map((text) => ({ type: "text", text: text || "-" })) }]
            : [],
        },
      }
    : { messaging_product: "whatsapp", to, type: "text", text: { body: msg.body, preview_url: true } };
  const res = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string } };
  if (!res.ok) return { status: "failed", provider: "whatsapp_cloud", error: json.error?.message ?? `HTTP ${res.status}` };
  return { status: "sent", provider: "whatsapp_cloud", providerMessageId: json.messages?.[0]?.id };
}

async function sendEmail(msg: OutgoingMessage): Promise<Delivery> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [msg.to], subject: msg.subject ?? "Your property enquiry", text: msg.body }),
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok) return { status: "failed", provider: "resend", error: json.message ?? `HTTP ${res.status}` };
  return { status: "sent", provider: "resend", providerMessageId: json.id };
}

/** Generic SMS: POSTs {to, body} to your gateway (MSG91, Twilio function, etc). */
async function sendSms(msg: OutgoingMessage): Promise<Delivery> {
  const res = await fetch(process.env.SMS_WEBHOOK_URL!, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(process.env.SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${process.env.SMS_WEBHOOK_TOKEN}` } : {}) },
    body: JSON.stringify({ to: msg.to, body: msg.body }),
  });
  if (!res.ok) return { status: "failed", provider: "sms_webhook", error: `HTTP ${res.status}` };
  return { status: "sent", provider: "sms_webhook" };
}

export async function deliver(msg: OutgoingMessage): Promise<Delivery> {
  const ready = providerStatus();
  try {
    if (msg.channel === "whatsapp" && ready.whatsapp) return await sendWhatsApp(msg);
    if (msg.channel === "email" && ready.email) return await sendEmail(msg);
    if (msg.channel === "sms" && ready.sms) return await sendSms(msg);
  } catch (error) {
    return { status: "failed", provider: msg.channel, error: (error as Error).message.slice(0, 480) };
  }
  return { status: "simulated", provider: "simulator" };
}
