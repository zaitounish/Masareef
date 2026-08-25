import type { SendVerificationRequestParams } from "next-auth/providers/email";

/**
 * Custom sendVerificationRequest that uses the configured email server
 * to send magic-link sign-in emails.
 *
 * Set these env vars:
 *   EMAIL_SERVER_HOST
 *   EMAIL_SERVER_PORT
 *   EMAIL_SERVER_USER
 *   EMAIL_SERVER_PASSWORD
 *   EMAIL_FROM
 */
import { createTransport } from "nodemailer";

export async function sendVerificationRequest(params: SendVerificationRequestParams) {
  const { identifier, url, provider, theme } = params;
  const { host } = new URL(url);

  // Type assertion to bypass NextAuth's generic string|object type
  const server = provider.server as {
    host: string;
    port: number;
    auth?: { user: string; pass: string };
  };

  console.log("[sendVerificationRequest] Sending magic link to:", identifier);
  console.log("[sendVerificationRequest] Server config:", {
    host: server.host,
    port: server.port,
    user: server.auth?.user,
    from: provider.from,
  });

  // NOTE: You must provide the transport options
  const transport = createTransport({
    ...server,
    secure: Number(server.port) === 465,
  });

  // Verify connection before sending (helps catch config issues early)
  try {
    await transport.verify();
    console.log("[sendVerificationRequest] SMTP connection verified");
  } catch (verifyErr) {
    console.error("[sendVerificationRequest] SMTP verify failed:", verifyErr);
    throw new Error(`SMTP connection failed: ${verifyErr instanceof Error ? verifyErr.message : String(verifyErr)}`);
  }

  const result = await transport.sendMail({
    to: identifier,
    from: provider.from,
    subject: `Sign in to Masareef`,
    text: text({ url, host }),
    html: html({ url, host, theme }),
  });

  console.log("[sendVerificationRequest] Email sent:", result.messageId);

  const failed = result.rejected || [];
  if (failed.length) {
    throw new Error(`Email (${failed.join(", ")}) could not be sent`);
  }
}

function html(params: { url: string; host: string; theme?: unknown }) {
  const { url, host } = params;

  const escapedHost = host.replace(/\./g, "&#8203;.");

  const brandColor = "#c0c1ff";
  const color = {
    background: "#0b1326",
    text: "#dae2fd",
    mainBackground: "#0b1326",
    buttonBackground: brandColor,
    buttonBorder: brandColor,
    buttonText: "#1000a9",
    brandColor,
  };

  return `
<body style="background: ${color.background}; margin: 0; padding: 0;">
  <table width="100%" border="0" cellspacing="20" cellpadding="0"
    style="background: ${color.mainBackground}; max-width: 450px; margin: auto; border-radius: 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
    <tr>
      <td align="center" style="padding: 24px 0 0;">
        <table border="0" cellspacing="0" cellpadding="0">
          <tr>
            <td align="center" style="border-radius: 8px; background: ${color.buttonBackground}; padding: 16px 24px;">
              <h1 style="color: ${color.buttonText}; font-size: 24px; margin: 0; font-weight: 600;">Masareef</h1>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding: 24px 0;">
        <h2 style="color: ${color.text}; font-size: 20px; margin: 0;">Sign in to your account</h2>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding: 0;">
        <table border="0" cellspacing="0" cellpadding="0">
          <tr>
            <td align="center" style="border-radius: 8px; background: ${color.buttonBackground};">
              <a href="${url}" target="_blank"
                style="display: inline-block; padding: 14px 32px; color: ${color.buttonText}; font-size: 16px; font-weight: 700; text-decoration: none; text-transform: uppercase; letter-spacing: 0.05em;">Sign in →</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding: 24px 12px 0; border-top: 1px solid rgba(218, 226, 253, 0.15);">
        <p style="color: ${color.text}; opacity: 0.7; font-size: 13px; margin: 16px 0 8px;">Can't tap the button? Copy this link:</p>
        <a href="${url}"
          style="display: block; padding: 10px 12px; background: rgba(218, 226, 253, 0.08); border-radius: 6px; color: ${color.brandColor}; font-family: 'SF Mono', 'Fira Code', Consolas, Menlo, monospace; font-size: 12px; line-height: 1.5; word-break: break-all; -webkit-user-select: all; user-select: all; text-decoration: underline;">${url}</a>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding: 20px 0 0;">
        <p style="color: ${color.text}; opacity: 0.6; font-size: 13px; line-height: 1.4;">
          If you didn't request this email, you can safely ignore it.
        </p>
      </td>
    </tr>
  </table>
</body>`;
}

function text({ url, host }: { url: string; host: string }) {
  return `Sign in to Masareef (${host})\n${url}\n\nIf you didn't request this email, you can safely ignore it.`;
}