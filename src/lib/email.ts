import { cookies } from "next/headers";
import { createTransport } from "nodemailer";
import type { SendVerificationRequestParams } from "next-auth/providers/email";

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
  const en = (await cookies()).get("masareef-language")?.value === "en";
  const title = en ? "Sign in to Masareef" : "تسجيل الدخول إلى مصاريف";
  const instructions = en
    ? "Use this link to open your account."
    : "استخدم الرابط ده عشان تفتح حسابك.";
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
      text: `${instructions}\n\n${url}\n\n${ignore}`,
      html: `<div dir="${en ? "ltr" : "rtl"}" lang="${en ? "en" : "ar-EG"}" style="background:#F7F4EB;color:#202B36;padding:32px;font:16px/1.6 Arial,sans-serif"><div style="max-width:440px;margin:auto"><h1 style="font-size:26px">مصاريف · Masareef</h1><p>${instructions}</p><p><a href="${safe}" style="background:#254B8D;color:white;padding:10px 18px;display:inline-block;border-radius:4px">${title}</a></p><p><a href="${safe}" style="word-break:break-all;color:#254B8D">${safe}</a></p><p>${ignore}</p></div></div>`,
    });
    if (result.rejected.length) throw new Error("Mail delivery was rejected.");
  } finally {
    transport.close();
  }
}
