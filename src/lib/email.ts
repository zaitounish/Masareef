import { cookies } from "next/headers";
import { createTransport } from "nodemailer";
import type { SendVerificationRequestParams } from "next-auth/providers/email";
import { createEmailCode } from "@/lib/email-code";

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendVerificationRequest({
  identifier,
  url,
  provider,
}: SendVerificationRequestParams) {
  const address = identifier.trim().toLowerCase();
  const code = await createEmailCode(address);
  const formatted = `${code.slice(0, 3)} ${code.slice(3)}`;
  const en = (await cookies()).get("masareef-language")?.value === "en";
  const title = en ? "Sign in to Masareef" : "تسجيل الدخول إلى مصاريف";
  const instructions = en
    ? "Use the 6-digit code in the app, or open this link to open your account."
    : "اكتب الكود المكوّن من ٦ أرقام جوه التطبيق، أو افتح الرابط ده عشان تفتح حسابك.";
  const codeLabel = en ? "Sign-in code" : "كود الدخول";
  const expiry = en
    ? "Valid for 15 minutes (single use)."
    : "صالح لمدة ١٥ دقيقة (للاستخدام مرة واحدة).";
  const ignore = en
    ? "If you did not request this email, you can ignore it."
    : "لو ما طلبتش الرسالة دي، تقدر تتجاهلها.";
  const safe = escapeHtml(url);
  const server = provider.server as {
    host: string;
    port: number;
    auth: { user: string; pass: string };
  };
  const transport = createTransport({
    ...server,
    secure: Number(server.port) === 465,
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    const result = await transport.sendMail({
      from: provider.from,
      to: address,
      subject: title,
      text: `${instructions}\n\n${codeLabel}: ${code}\n${expiry}\n\n${url}\n\n${ignore}`,
      html: `<div dir="${en ? "ltr" : "rtl"}" lang="${en ? "en" : "ar-EG"}" style="background:#F7F4EB;color:#202B36;padding:32px;font:16px/1.6 Arial,sans-serif"><div style="max-width:440px;margin:auto"><h1 style="font-size:26px">مصاريف · Masareef</h1><p>${instructions}</p><div style="margin:18px 0;padding:16px 20px;background:#FFFDF8;border:1px solid #D8D1C2;border-radius:10px;text-align:center"><div style="font-size:12px;color:#5D6975;margin-bottom:6px">${codeLabel}</div><div dir="ltr" style="font-family:monospace;font-size:28px;font-weight:700;letter-spacing:6px;color:#202B36">${formatted}</div><div style="font-size:12px;color:#5D6975;margin-top:6px">${expiry}</div></div><p><a href="${safe}" style="background:#254B8D;color:white;padding:10px 18px;display:inline-block;border-radius:6px;text-decoration:none">${title}</a></p><p><a href="${safe}" style="word-break:break-all;color:#254B8D">${safe}</a></p><p>${ignore}</p></div></div>`,
    });
    if (result.rejected.length) throw new Error("Mail delivery was rejected.");
  } finally {
    transport.close();
  }
}

export async function sendReminderDigestEmail({
  to,
  language,
  subject,
  html,
  text,
}: {
  to: string;
  language: string;
  subject: string;
  html: string;
  text: string;
}) {
  const host = process.env.EMAIL_SERVER_HOST?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!host || !from) {
    throw new Error("Email server is not configured.");
  }
  const port = Number(process.env.EMAIL_SERVER_PORT || 587);
  const user = process.env.EMAIL_SERVER_USER?.trim();
  const pass = process.env.EMAIL_SERVER_PASSWORD;
  const en = language === "en";
  const address = to.trim().toLowerCase();
  const wrappedHtml = html.includes("background:#F7F4EB")
    ? html
    : `<div dir="${en ? "ltr" : "rtl"}" lang="${en ? "en" : "ar-EG"}" style="background:#F7F4EB;color:#202B36;padding:32px;font:16px/1.6 Arial,sans-serif"><div style="max-width:520px;margin:auto;background:#FFFDF8;border:1px solid #D8D1C2;border-radius:10px;padding:24px"><h1 style="font-size:24px;margin-top:0">مصاريف · Masareef</h1><h2 style="font-size:18px;margin:0 0 12px;color:#254B8D">${escapeHtml(subject)}</h2>${html}</div></div>`;

  const transport = createTransport({
    host,
    port,
    secure: port === 465,
    ...(user ? { auth: { user, pass: pass ?? "" } } : {}),
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    const result = await transport.sendMail({
      from,
      to: address,
      subject,
      text,
      html: wrappedHtml,
    });
    if (result.rejected.length) throw new Error("Mail delivery was rejected.");
  } finally {
    transport.close();
  }
}
