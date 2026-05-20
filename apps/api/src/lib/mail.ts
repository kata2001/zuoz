import nodemailer from "nodemailer";

type MailConfig = {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
  requireTls: boolean;
  ignoreTls: boolean;
};

type PasswordResetMailInput = {
  to: string;
  loginName: string;
  resetUrl: string;
  expiresAt: Date;
};

let cachedConfig: MailConfig | null | undefined;
let cachedTransport:
  | ReturnType<typeof nodemailer.createTransport>
  | null
  | undefined;

export function loadMailConfig() {
  if (cachedConfig !== undefined) {
    return cachedConfig;
  }

  const host = process.env.SMTP_HOST?.trim();
  const from = process.env.SMTP_FROM?.trim();

  if (!host || !from) {
    cachedConfig = null;
    return cachedConfig;
  }

  const port = normalizePort(process.env.SMTP_PORT);
  const secure = normalizeSecure(process.env.SMTP_SECURE, port);

  cachedConfig = {
    host,
    port,
    secure,
    user: process.env.SMTP_USER?.trim() || undefined,
    pass: process.env.SMTP_PASS?.trim() || undefined,
    from,
    requireTls: normalizeBoolean(process.env.SMTP_REQUIRE_TLS, !secure),
    ignoreTls: normalizeBoolean(process.env.SMTP_IGNORE_TLS, false)
  };

  return cachedConfig;
}

export function isMailConfigured() {
  return loadMailConfig() !== null;
}

export async function sendPasswordResetMail(input: PasswordResetMailInput) {
  const expiresAtLabel = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Bangkok"
  }).format(input.expiresAt);

  const html = [
    `<p>Hello ${escapeHtml(input.loginName)},</p>`,
    "<p>We received a password reset request for your account.</p>",
    `<p><a href=\"${escapeHtml(input.resetUrl)}\">Reset your password</a></p>`,
    `<p>This link expires at ${escapeHtml(expiresAtLabel)}.</p>`,
    "<p>If you did not request this, you can ignore this email.</p>"
  ].join("");

  const text = [
    `Hello ${input.loginName},`,
    "",
    "We received a password reset request for your account.",
    `Reset your password: ${input.resetUrl}`,
    `This link expires at ${expiresAtLabel}.`,
    "",
    "If you did not request this, you can ignore this email."
  ].join("\n");

  return sendMail({
    to: input.to,
    subject: "Reset your password",
    html,
    text
  });
}

export async function sendMail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}) {
  const config = loadMailConfig();

  if (!config) {
    throw new Error("MAIL_NOT_CONFIGURED");
  }

  const transport = getTransport(config);

  return transport.sendMail({
    from: config.from,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html
  });
}

function getTransport(config: MailConfig) {
  if (!cachedTransport) {
    cachedTransport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      requireTLS: config.requireTls,
      ignoreTLS: config.ignoreTls,
      auth:
        config.user || config.pass
          ? {
              user: config.user,
              pass: config.pass
            }
          : undefined
    });
  }

  return cachedTransport;
}

function normalizePort(value?: string) {
  const port = Number(value);

  if (Number.isFinite(port) && port > 0) {
    return port;
  }

  return 587;
}

function normalizeSecure(value: string | undefined, port: number) {
  if (value !== undefined && value.trim() !== "") {
    return normalizeBoolean(value, false);
  }

  return port === 465;
}

function normalizeBoolean(value: string | undefined, fallback: boolean) {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");
}
