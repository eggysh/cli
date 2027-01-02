/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
export function buildProvisionAuthMfaScriptMjs(repoName = 'app'): string {
  const brandTitle =
    repoName
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ') || 'App'

  return `#!/usr/bin/env node
/**
 * Eggy Zero-Touch Automated 2FA & Passkey Provisioner (\`${repoName}\` — Node 24+).
 *
 * Run once after scaffolding or before deploying:
 *   node scripts/provision-auth-mfa.mjs
 *
 * 100% automated with zero external API keys required for 2FA & Passkeys:
 *  - Auto-generates & persists 256-bit \`AUTH_SECRET\` (sessions + OAuth PKCE state)
 *  - Auto-generates & persists independent 256-bit \`ENCRYPTION_MASTER_KEY\`
 *    (AES-256-GCM TOTP envelope encryption + keyed HMAC-SHA256 10 recovery codes)
 *  - Auto-derives \`TOTP_ISSUER\` & \`WEBAUTHN_RP_NAME\`
 *  - Auto-derives \`WEBAUTHN_RP_ID\` & \`WEBAUTHN_RELATED_ORIGINS\` (\`GET /.well-known/webauthn\`)
 *    when \`APP_URL\` / \`NEXT_PUBLIC_APP_URL\` uses a custom HTTPS domain
 *  - Prints 1-click official console URLs ONLY for optional external tokens
 *    (Cloudflare Turnstile & OAuth providers) if not yet configured
 */
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import { resolve } from "node:path";

const ENV_PATH = resolve(process.cwd(), ".env");
const DEFAULT_BRAND = ${JSON.stringify(brandTitle)};
const PLACEHOLDER_RE = /^(?:replace[-_]|change[-_]|your[-_]|example|placeholder|xxx)/i;
const MULTI_LABEL_PUBLIC_SUFFIXES = new Set([
  "co.uk", "org.uk", "gov.uk", "ac.uk", "co.id", "ac.id", "or.id", "go.id", "web.id", "my.id",
  "com.au", "net.au", "org.au", "co.jp", "ne.jp", "or.jp", "com.sg", "com.br", "co.in", "co.nz", "co.za", "com.mx",
  "vercel.app", "pages.dev", "workers.dev", "netlify.app", "github.io", "gitlab.io", "onrender.com",
  "railway.app", "up.railway.app", "fly.dev", "herokuapp.com", "azurewebsites.net", "cloudfront.net",
  "web.app", "firebaseapp.com", "ngrok-free.app", "ngrok.app", "sslip.io", "nip.io"
]);

function isSharedMultiTenantHostingHost(h) {
  for (const sfx of [
    ".vercel.app", ".pages.dev", ".workers.dev", ".netlify.app", ".github.io", ".gitlab.io",
    ".onrender.com", ".railway.app", ".fly.dev", ".herokuapp.com", ".azurewebsites.net",
    ".cloudfront.net", ".web.app", ".firebaseapp.com", ".ngrok-free.app", ".ngrok.app",
    ".sslip.io", ".nip.io"
  ]) {
    if (h.endsWith(sfx) || h === sfx.slice(1)) return true;
  }
  return false;
}

const OPTIONAL_EXTERNAL_TOKEN_LINKS = [
  ["NEXT_PUBLIC_TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY", "Cloudflare Turnstile Anti-Bot (Free Unlimited)", "https://dash.cloudflare.com/?to=/:account/turnstile"],
  ["GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET", "GitHub OAuth 2.0 + PKCE", "https://github.com/settings/developers"],
  ["GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET", "Google OIDC / OAuth 2.0 + PKCE", "https://console.cloud.google.com/apis/credentials"],
];

function formatDotEnvValue(rawVal) {
  const clean = String(rawVal ?? "").replace(/[\\r\\n\\0]+/g, "").trim();
  if (!clean) return "";
  if (/[\\s#"']/.test(clean)) {
    return \`"\${clean.replace(/\\\\/g, "\\\\\\\\").replace(/"/g, '\\\\"')}"\`;
  }
  return clean;
}

function writePrivateDotEnv(filePath, content) {
  writeFileSync(filePath, content, { encoding: "utf8", mode: 0o600 });
  try { chmodSync(filePath, 0o600); } catch {}
}

function parseDotEnv(content) {
  const map = new Map();
  for (const rawLine of content.split(/\\r?\\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    map.set(key, val);
  }
  return map;
}

function upsertDotEnvValues(originalContent, updates) {
  let lines = originalContent ? originalContent.split(/\\r?\\n/) : [];
  const remaining = new Map(Object.entries(updates));
  lines = lines.map((line) => {
    const match = /^\\s*([A-Z0-9_]+)\\s*=/.exec(line);
    if (match && remaining.has(match[1])) {
      const val = formatDotEnvValue(remaining.get(match[1]));
      remaining.delete(match[1]);
      return \`\${match[1]}=\${val}\`;
    }
    return line;
  });
  for (const [k, v] of remaining.entries()) {
    lines.push(\`\${k}=\${formatDotEnvValue(v)}\`);
  }
  return lines.join("\\n").replace(/\\n*$/, "\\n");
}

function isUsableSecret(val) {
  const t = String(val || "").trim();
  return t.length >= 32 && !PLACEHOLDER_RE.test(t);
}

function main() {
  const rawEnvFile = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8") : "";
  const fileVars = parseDotEnv(rawEnvFile);
  const getVar = (k) => (process.env[k] || fileVars.get(k) || "").trim();

  const updates = {};
  const summary = [];

  if (!isUsableSecret(getVar("AUTH_SECRET"))) {
    updates.AUTH_SECRET = randomBytes(32).toString("base64url");
    summary.push("AUTH_SECRET: auto-generated 256-bit cryptographic session & PKCE secret");
  }
  if (!isUsableSecret(getVar("ENCRYPTION_MASTER_KEY"))) {
    updates.ENCRYPTION_MASTER_KEY = randomBytes(32).toString("base64url");
    summary.push("ENCRYPTION_MASTER_KEY: auto-generated independent 256-bit AES-256-GCM & HMAC-SHA256 recovery key");
  }

  const brand = getVar("TOTP_ISSUER") || getVar("WEBAUTHN_RP_NAME") || getVar("APP_NAME") || DEFAULT_BRAND;
  if (!getVar("TOTP_ISSUER")) {
    updates.TOTP_ISSUER = brand;
    summary.push(\`TOTP_ISSUER: auto-configured "\${brand}" for Authenticator QR codes\`);
  }
  if (!getVar("WEBAUTHN_RP_NAME")) {
    updates.WEBAUTHN_RP_NAME = brand;
    summary.push(\`WEBAUTHN_RP_NAME: auto-configured "\${brand}" for Passkeys\`);
  }

  const appUrl = getVar("APP_URL") || getVar("NEXT_PUBLIC_APP_URL");
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      const host = parsed.hostname.replace(/^\\[|\\]$/g, "").toLowerCase().replace(/\\.$/, "");
      if (
        parsed.protocol === "https:" &&
        host !== "localhost" &&
        !host.endsWith(".localhost") &&
        !isSharedMultiTenantHostingHost(host) &&
        isIP(host) === 0 &&
        /^[a-z0-9.-]+\\.[a-z]{2,}$/i.test(host)
      ) {
        const stripped = host.replace(/^(?:www|app)\\./, "");
        const rootRpId =
          stripped.includes(".") &&
          !MULTI_LABEL_PUBLIC_SUFFIXES.has(stripped) &&
          !isSharedMultiTenantHostingHost(stripped)
            ? stripped
            : MULTI_LABEL_PUBLIC_SUFFIXES.has(host)
              ? ""
              : host;
        if (rootRpId && (!getVar("WEBAUTHN_RP_ID") || PLACEHOLDER_RE.test(getVar("WEBAUTHN_RP_ID")))) {
          updates.WEBAUTHN_RP_ID = rootRpId;
          summary.push(\`WEBAUTHN_RP_ID: auto-bound "\${rootRpId}"\`);
        }
        if (rootRpId && (!getVar("WEBAUTHN_RELATED_ORIGINS") || PLACEHOLDER_RE.test(getVar("WEBAUTHN_RELATED_ORIGINS")))) {
          const origins = Array.from(new Set([\`https://\${rootRpId}\`, \`https://www.\${rootRpId}\`, \`https://app.\${rootRpId}\`, parsed.origin]))
            .slice(0, 5)
            .join(",");
          updates.WEBAUTHN_RELATED_ORIGINS = origins;
          summary.push(\`WEBAUTHN_RELATED_ORIGINS: auto-configured GET /.well-known/webauthn (\${origins})\`);
        }
      }
    } catch {
      // Dynamic hostname resolution handles localhost & preview URLs automatically
    }
  }

  if (Object.keys(updates).length > 0) {
    writePrivateDotEnv(ENV_PATH, upsertDotEnvValues(rawEnvFile, updates));
    console.log("[eggy] Zero-Touch 2FA & Passkeys Provisioning Complete:");
    for (const item of summary) {
      console.log(\`  ✓ \${item}\`);
    }
    console.log("  ℹ Sync generated secrets privately to hosting providers via 'eggy vercel env set' / eggy/SECRET_ENV_POLICY.md (never readable encrypted or NEXT_PUBLIC_*).");
  } else {
    if (existsSync(ENV_PATH)) { try { chmodSync(ENV_PATH, 0o600); } catch {} }
    console.log("[eggy] Passkeys (WebAuthn/FIDO2) & 2FA Authenticator (RFC 6238 TOTP + 10 Recovery Codes) are already 100% provisioned.");
  }

  const missingOptional = OPTIONAL_EXTERNAL_TOKEN_LINKS.filter(([keys]) => {
    const v = getVar(keys.split("/")[0].trim());
    return !v || PLACEHOLDER_RE.test(v);
  });
  if (missingOptional.length > 0) {
    console.log("\\nOptional external tokens (only if you enable Anti-Bot or Social OAuth):");
    for (const [keys, desc, url] of missingOptional) {
      console.log(\`  • \${keys} (\${desc}): \${url}\`);
    }
  }
}

try {
  main();
} catch (err) {
  console.error("[eggy] Auth/MFA provisioning failed:", err instanceof Error ? err.message.slice(0, 200) : "Unknown error");
  process.exitCode = 1;
}
`
}

export function buildProvisionMessagingScriptMjs(repoName = 'app'): string {
  const brandTitle =
    repoName
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ') || 'App'

  return `#!/usr/bin/env node
/**
 * Eggy Zero-Manual-ID Automated Phone Channels Provisioner (\`${repoName}\` — Node 24+).
 *
 * Paste ONLY the raw tokens that cannot be fetched automatically into \`.env\`
 * (plus your WhatsApp number in \`WHATSAPP_PUBLIC_NUMBER\` if your Meta account owns multiple numbers),
 * then run:
 *   node scripts/provision-messaging.mjs
 *
 * Automatically discovers/creates and writes back into \`.env\`:
 *  - Meta WhatsApp: \`WHATSAPP_PHONE_NUMBER_ID\`, \`WHATSAPP_PUBLIC_NUMBER\`, \`WHATSAPP_WEBHOOK_VERIFY_TOKEN\`
 *  - Twilio Global SMS & Verify: \`TWILIO_VERIFY_SERVICE_SID\` (\`VA...\`) & \`TWILIO_FROM_NUMBER\`
 *  - Telegram Bot (@BotFather): \`TELEGRAM_BOT_USERNAME\`, \`TELEGRAM_WEBHOOK_SECRET\`, & HTTPS \`setWebhook\`
 *  - Telegram Gateway & Zenziva (+62): live zero-cost credential verification
 *  - Custom Webhook: \`MESSAGING_WEBHOOK_SECRET\` (\`whsec_...\`)
 */
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import { resolve } from "node:path";

const ENV_PATH = resolve(process.cwd(), ".env");
const BRAND_NAME = process.env.APP_NAME || ${JSON.stringify(brandTitle)};
const PLACEHOLDER_RE = /^(?:replace[-_]|change[-_]|your[-_]|example|placeholder|xxx)/i;
const TELEGRAM_BOT_TOKEN_RE = /^\\d{5,16}:[A-Za-z0-9_-]{20,128}$/;

const OFFICIAL_TOKEN_LINKS = [
  ["WHATSAPP_ACCESS_TOKEN", "Meta WhatsApp System User Token", "https://business.facebook.com/settings/system-users"],
  ["TELEGRAM_BOT_TOKEN", "Telegram @BotFather Token (Free Forever)", "https://t.me/BotFather"],
  ["TELEGRAM_GATEWAY_TOKEN", "Telegram Gateway Phone OTP Token (Free Self-Test)", "https://gateway.telegram.org/account/api"],
  ["TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN", "Twilio Global Verify & SMS (>200 Countries)", "https://console.twilio.com"],
  ["ZENZIVA_USERKEY / ZENZIVA_PASSKEY", "Zenziva Indonesia Direct-Bind (+62)", "https://console.zenziva.net"],
];

function formatDotEnvValue(rawVal) {
  const clean = String(rawVal ?? "").replace(/[\\r\\n\\0]+/g, "").trim();
  if (!clean) return "";
  if (/[\\s#"']/.test(clean)) {
    return \`"\${clean.replace(/\\\\/g, "\\\\\\\\").replace(/"/g, '\\\\"')}"\`;
  }
  return clean;
}

function writePrivateDotEnv(filePath, content) {
  writeFileSync(filePath, content, { encoding: "utf8", mode: 0o600 });
  try { chmodSync(filePath, 0o600); } catch {}
}

function parseDotEnv(content) {
  const map = new Map();
  for (const rawLine of content.split(/\\r?\\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    map.set(key, val);
  }
  return map;
}

function upsertDotEnvValues(originalContent, updates) {
  let lines = originalContent ? originalContent.split(/\\r?\\n/) : [];
  const remaining = new Map(Object.entries(updates));
  lines = lines.map((line) => {
    const match = /^\\s*([A-Z0-9_]+)\\s*=/.exec(line);
    if (match && remaining.has(match[1])) {
      const val = formatDotEnvValue(remaining.get(match[1]));
      remaining.delete(match[1]);
      return \`\${match[1]}=\${val}\`;
    }
    return line;
  });
  for (const [k, v] of remaining.entries()) {
    lines.push(\`\${k}=\${formatDotEnvValue(v)}\`);
  }
  return lines.join("\\n").replace(/\\n*$/, "\\n");
}

function isPrivateHost(hostname) {
  const h = String(hostname || "").trim().toLowerCase().replace(/^\\[|\\]$/g, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.includes("%")) {
    return true;
  }
  if (isIP(h) === 4) {
    const [a = 0, b = 0] = h.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  if (isIP(h) === 6) {
    return h === "::1" || h === "::" || h.startsWith("::ffff:127.") || h.startsWith("::ffff:10.") || h.startsWith("::ffff:169.254.") || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80");
  }
  return false;
}

async function main() {
  const rawEnvFile = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8") : "";
  const fileVars = parseDotEnv(rawEnvFile);
  const getVar = (k) => {
    const raw = (process.env[k] || fileVars.get(k) || "").trim();
    return raw && !PLACEHOLDER_RE.test(raw) ? raw : "";
  };

  const updates = {};
  const summary = [];

  // 1. Meta WhatsApp Cloud API
  const waToken = getVar("WHATSAPP_ACCESS_TOKEN");
  if (waToken) {
    if (!getVar("WHATSAPP_WEBHOOK_VERIFY_TOKEN")) {
      updates.WHATSAPP_WEBHOOK_VERIFY_TOKEN = \`eggy_wa_\${randomBytes(24).toString("base64url")}\`;
      summary.push("WhatsApp: auto-generated WHATSAPP_WEBHOOK_VERIFY_TOKEN");
    }
    if (!getVar("WHATSAPP_PHONE_NUMBER_ID")) {
      const headers = { Authorization: \`Bearer \${waToken}\`, Accept: "application/json" };
      const wabaIds = new Set();
      const dbg = await fetch(
        \`https://graph.facebook.com/v22.0/debug_token?input_token=\${encodeURIComponent(waToken)}\`,
        { headers, redirect: "error", signal: AbortSignal.timeout(10_000) }
      ).catch(() => null);
      if (dbg?.ok) {
        const j = await dbg.json().catch(() => ({}));
        for (const gs of j?.data?.granular_scopes || []) {
          if (gs?.scope && /whatsapp_business/i.test(gs.scope)) {
            for (const tid of gs.target_ids || []) {
              if (/^\\d+$/.test(String(tid))) wabaIds.add(String(tid));
            }
          }
        }
      }
      if (wabaIds.size === 0) {
        const biz = await fetch(
          "https://graph.facebook.com/v22.0/me/businesses?fields=owned_whatsapp_business_accounts{id},client_whatsapp_business_accounts{id}",
          { headers, redirect: "error", signal: AbortSignal.timeout(10_000) }
        ).catch(() => null);
        if (biz?.ok) {
          const j = await biz.json().catch(() => ({}));
          for (const b of j?.data || []) {
            for (const w of [...(b?.owned_whatsapp_business_accounts?.data || []), ...(b?.client_whatsapp_business_accounts?.data || [])]) {
              if (w?.id) wabaIds.add(String(w.id));
            }
          }
        }
      }
      const phones = [];
      for (const wabaId of wabaIds) {
        if (!/^\\d{5,32}$/.test(String(wabaId))) continue;
        const r = await fetch(
          \`https://graph.facebook.com/v22.0/\${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name\`,
          { headers, redirect: "error", signal: AbortSignal.timeout(10_000) }
        ).catch(() => null);
        if (r?.ok) {
          const j = await r.json().catch(() => ({}));
          for (const p of j?.data || []) {
            if (p?.id) phones.push(p);
          }
        }
      }
      const wantedDigits = getVar("WHATSAPP_PUBLIC_NUMBER").replace(/\\D+/g, "").replace(/^0+/, "");
      const chosen = wantedDigits
        ? phones.find((p) => String(p.display_phone_number || "").replace(/\\D+/g, "").endsWith(wantedDigits))
        : phones.find((p) => !String(p.display_phone_number || "").replace(/\\D+/g, "").startsWith("1555")) || phones[0];
      if (chosen?.id) {
        updates.WHATSAPP_PHONE_NUMBER_ID = String(chosen.id);
        const cleanDigits = String(chosen.display_phone_number || "").replace(/\\D+/g, "");
        if (cleanDigits && !getVar("WHATSAPP_PUBLIC_NUMBER")) {
          updates.WHATSAPP_PUBLIC_NUMBER = \`+\${cleanDigits}\`;
        }
        summary.push(\`WhatsApp: auto-discovered WHATSAPP_PHONE_NUMBER_ID=\${chosen.id} (\${chosen.verified_name || chosen.display_phone_number || "verified"})\`);
      }
    }
  }

  // 2. Twilio Global Verify & SMS
  const twSid = getVar("TWILIO_ACCOUNT_SID");
  const twTok = getVar("TWILIO_AUTH_TOKEN");
  if (twSid && twTok && !getVar("TWILIO_VERIFY_SERVICE_SID")) {
    const basic = Buffer.from(\`\${twSid}:\${twTok}\`, "utf8").toString("base64");
    const headers = { Authorization: \`Basic \${basic}\`, Accept: "application/json" };
    let vaSid = "";
    const listRes = await fetch("https://verify.twilio.com/v2/Services?PageSize=20", {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (listRes?.ok) {
      const j = await listRes.json().catch(() => ({}));
      vaSid = (j?.services || []).find((s) => String(s?.sid || "").startsWith("VA"))?.sid || "";
    }
    if (!vaSid) {
      const createRes = await fetch("https://verify.twilio.com/v2/Services", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ FriendlyName: \`\${BRAND_NAME} Security\`, CodeLength: "6" }).toString(),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      if (createRes?.ok) {
        const j = await createRes.json().catch(() => ({}));
        if (String(j?.sid || "").startsWith("VA")) vaSid = j.sid;
      }
    }
    if (vaSid) {
      updates.TWILIO_VERIFY_SERVICE_SID = vaSid;
      if (!getVar("SMS_PROVIDER")) updates.SMS_PROVIDER = "twilio";
      summary.push(\`Twilio: auto-provisioned TWILIO_VERIFY_SERVICE_SID=\${vaSid}\`);
    }
  }

  // 3. Zenziva Indonesia (+62)
  const zenUser = getVar("ZENZIVA_USERKEY");
  const zenPass = getVar("ZENZIVA_PASSKEY");
  if (zenUser && zenPass) {
    const qs = new URLSearchParams({ userkey: zenUser, passkey: zenPass });
    const zRes = await fetch(\`https://console.zenziva.net/api/balance/?\${qs.toString()}\`, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (zRes?.ok) {
      const j = await zRes.json().catch(() => ({}));
      if (String(j?.status ?? "") !== "0" && !/invalid|salah|gagal|unauthorized/i.test(String(j?.text || ""))) {
        if (!getVar("SMS_PROVIDER")) updates.SMS_PROVIDER = "zenziva";
        summary.push(\`Zenziva (+62): verified live balance (\${j?.balance || j?.credit || "OK"})\`);
      } else {
        summary.push("Zenziva (+62): REJECTED userkey/passkey — check https://console.zenziva.net");
      }
    }
  }

  // 4. Telegram Bot (@BotFather)
  const tgBotToken = getVar("TELEGRAM_BOT_TOKEN");
  if (tgBotToken && TELEGRAM_BOT_TOKEN_RE.test(tgBotToken)) {
    const meRes = await fetch(\`https://api.telegram.org/bot\${tgBotToken}/getMe\`, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (meRes?.ok) {
      const j = await meRes.json().catch(() => ({}));
      if (j?.ok && j?.result?.username && !getVar("TELEGRAM_BOT_USERNAME")) {
        updates.TELEGRAM_BOT_USERNAME = j.result.username;
        summary.push(\`Telegram Bot: auto-detected @\${j.result.username}\`);
      }
    }
    const existingSecret = getVar("TELEGRAM_WEBHOOK_SECRET");
    const candidateSecret = existingSecret || randomBytes(24).toString("base64url");
    const appUrl = getVar("APP_URL") || getVar("NEXT_PUBLIC_APP_URL");
    let isPublicHttps = false;
    let publicOrigin = "";
    if (appUrl.startsWith("https://")) {
      try {
        const parsed = new URL(appUrl);
        if (!isPrivateHost(parsed.hostname)) {
          isPublicHttps = true;
          publicOrigin = parsed.origin;
        }
      } catch {
        // Keep localhost polling active
      }
    }
    if (isPublicHttps) {
      const whRes = await fetch(\`https://api.telegram.org/bot\${tgBotToken}/setWebhook\`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          url: \`\${publicOrigin}/webhooks/telegram\`,
          secret_token: candidateSecret,
          allowed_updates: ["message"],
        }),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      const whJson = whRes ? await whRes.json().catch(() => ({})) : {};
      if (whRes?.ok && whJson?.ok === true) {
        if (!existingSecret) updates.TELEGRAM_WEBHOOK_SECRET = candidateSecret;
        summary.push(\`Telegram Bot: registered HTTPS webhook \${publicOrigin}/webhooks/telegram\`);
      }
    } else if (!existingSecret) {
      updates.TELEGRAM_WEBHOOK_SECRET = candidateSecret;
    }
  }

  // 5. Telegram Gateway API
  const tgGwToken = getVar("TELEGRAM_GATEWAY_TOKEN") || getVar("TELEGRAM_GATEWAY_ACCESS_TOKEN");
  if (tgGwToken) {
    const gwRes = await fetch("https://gatewayapi.telegram.org/sendVerificationMessage", {
      method: "POST",
      headers: { Authorization: \`Bearer \${tgGwToken}\`, "Content-Type": "application/json", Accept: "application/json" },
      body: "{}",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    const j = gwRes ? await gwRes.json().catch(() => ({})) : {};
    if (j?.ok || /PHONE_NUMBER/i.test(String(j?.error || ""))) {
      summary.push("Telegram Gateway API: verified zero-cost OTP token");
    }
  }

  // 6. Custom Signed Webhook
  if (getVar("MESSAGING_WEBHOOK_URL") && !getVar("MESSAGING_WEBHOOK_SECRET")) {
    updates.MESSAGING_WEBHOOK_SECRET = \`whsec_\${randomBytes(24).toString("base64url")}\`;
    summary.push("Custom Webhook: auto-generated MESSAGING_WEBHOOK_SECRET");
  }

  if (Object.keys(updates).length > 0) {
    const nextContent = upsertDotEnvValues(rawEnvFile, updates);
    writePrivateDotEnv(ENV_PATH, nextContent);
  } else if (existsSync(ENV_PATH)) {
    try { chmodSync(ENV_PATH, 0o600); } catch {}
  }

  if (summary.length === 0) {
    console.log("[eggy] No messaging tokens populated in .env yet (Local Dry-Run Mode active).");
    console.log("[eggy] Paste any token below into .env and re-run \`node scripts/provision-messaging.mjs\`:");
    for (const [envName, desc, url] of OFFICIAL_TOKEN_LINKS) {
      console.log(\`  • \${envName} (\${desc}): \${url}\`);
    }
    return;
  }

  console.log("[eggy] Automated Phone Channels Provisioning Complete:");
  for (const item of summary) {
    console.log(\`  ✓ \${item}\`);
  }
}

main().catch((err) => {
  const safeMsg = err instanceof Error
    ? err.message.replace(/bot\\d+:[A-Za-z0-9_-]+/g, "bot[REDACTED]").replace(/(?:Bearer|Basic)\\s+[A-Za-z0-9._~+/=-]+/gi, "[REDACTED]").slice(0, 200)
    : "Unknown error";
  console.error("[eggy] Messaging provisioning failed:", safeMsg);
  process.exitCode = 1;
});
`
}

export function buildProvisionOAuthScriptMjs(repoName = 'app'): string {
  return `#!/usr/bin/env node
/**
 * Eggy Zero-Touch Automated 14-Provider Social Auth Provisioner (\`${repoName}\` — Node 24+).
 *
 * Paste ONLY the Client ID & Client Secret (or drop Apple's \`AuthKey_<KEY_ID>.p8\` file)
 * into \`.env\`, then run:
 *   node scripts/provision-oauth.mjs
 *
 * 100% automated setup & live verification across all 14 Social Auth Providers:
 *  - Auto-generates 256-bit \`AUTH_SECRET\` & \`ENCRYPTION_MASTER_KEY\` if missing
 *  - Apple Sign In: auto-discovers \`AuthKey_<KEY_ID>.p8\` (or \`APPLE_PRIVATE_KEY_PATH\`),
 *    auto-extracts \`APPLE_KEY_ID\`, writes \`APPLE_PRIVATE_KEY_BASE64\`, and verifies
 *    dynamic runtime \`ES256\` JWT synthesis (never expires after 180 days!)
 *  - Microsoft Entra ID: auto-defaults \`MICROSOFT_TENANT_ID=common\`
 *  - Production Safety: automatically clears stale \`http://localhost...\` \`*_OAUTH_REDIRECT_URI\`
 *    overrides when \`APP_URL\` / \`NEXT_PUBLIC_APP_URL\` uses an HTTPS domain
 *  - Live-verifies populated Client IDs & Client Secrets against provider token endpoints
 *    and prints exact copy-paste Callback URLs + 1-click official Developer Console links
 */
import { createPrivateKey, randomBytes, sign as cryptoSign } from "node:crypto";
import { chmodSync, existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";

const ENV_PATH = resolve(process.cwd(), ".env");
const PLACEHOLDER_RE = /^(?:replace[-_]|change[-_]|your[-_]|example|placeholder|xxx)/i;

const PROVIDERS = [
  { id: "github", label: "GitHub", idKeys: ["GITHUB_OAUTH_CLIENT_ID", "GITHUB_CLIENT_ID"], secretKeys: ["GITHUB_OAUTH_CLIENT_SECRET", "GITHUB_CLIENT_SECRET"], redirectKey: "GITHUB_OAUTH_REDIRECT_URI", tokenUrl: "https://github.com/login/oauth/access_token", authMethod: "json", consoleUrl: "https://github.com/settings/developers" },
  { id: "google", label: "Google", idKeys: ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_CLIENT_ID"], secretKeys: ["GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET"], redirectKey: "GOOGLE_OAUTH_REDIRECT_URI", tokenUrl: "https://oauth2.googleapis.com/token", authMethod: "body", consoleUrl: "https://console.cloud.google.com/apis/credentials" },
  { id: "apple", label: "Apple", idKeys: ["APPLE_OAUTH_CLIENT_ID", "APPLE_CLIENT_ID"], secretKeys: ["APPLE_OAUTH_CLIENT_SECRET", "APPLE_CLIENT_SECRET"], redirectKey: "APPLE_OAUTH_REDIRECT_URI", tokenUrl: "https://appleid.apple.com/auth/token", authMethod: "body", consoleUrl: "https://developer.apple.com/account/resources/identifiers/list/serviceId" },
  { id: "microsoft", label: "Microsoft", idKeys: ["MICROSOFT_OAUTH_CLIENT_ID", "MICROSOFT_CLIENT_ID"], secretKeys: ["MICROSOFT_OAUTH_CLIENT_SECRET", "MICROSOFT_CLIENT_SECRET"], redirectKey: "MICROSOFT_OAUTH_REDIRECT_URI", tokenUrl: "https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token", authMethod: "body", consoleUrl: "https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade" },
  { id: "gitlab", label: "GitLab", idKeys: ["GITLAB_OAUTH_CLIENT_ID", "GITLAB_CLIENT_ID"], secretKeys: ["GITLAB_OAUTH_CLIENT_SECRET", "GITLAB_CLIENT_SECRET"], redirectKey: "GITLAB_OAUTH_REDIRECT_URI", tokenUrl: "https://gitlab.com/oauth/token", authMethod: "body", consoleUrl: "https://gitlab.com/-/user_settings/applications" },
  { id: "bitbucket", label: "Bitbucket", idKeys: ["BITBUCKET_OAUTH_CLIENT_ID", "BITBUCKET_CLIENT_ID"], secretKeys: ["BITBUCKET_OAUTH_CLIENT_SECRET", "BITBUCKET_CLIENT_SECRET"], redirectKey: "BITBUCKET_OAUTH_REDIRECT_URI", tokenUrl: "https://bitbucket.org/site/oauth2/access_token", authMethod: "basic", consoleUrl: "https://support.atlassian.com/bitbucket-cloud/docs/use-oauth-on-bitbucket-cloud/" },
  { id: "slack", label: "Slack", idKeys: ["SLACK_OAUTH_CLIENT_ID", "SLACK_CLIENT_ID"], secretKeys: ["SLACK_OAUTH_CLIENT_SECRET", "SLACK_CLIENT_SECRET"], redirectKey: "SLACK_OAUTH_REDIRECT_URI", tokenUrl: "https://slack.com/api/openid.connect.token", authMethod: "body", consoleUrl: "https://api.slack.com/apps" },
  { id: "discord", label: "Discord", idKeys: ["DISCORD_OAUTH_CLIENT_ID", "DISCORD_CLIENT_ID"], secretKeys: ["DISCORD_OAUTH_CLIENT_SECRET", "DISCORD_CLIENT_SECRET"], redirectKey: "DISCORD_OAUTH_REDIRECT_URI", tokenUrl: "https://discord.com/api/oauth2/token", authMethod: "body", consoleUrl: "https://discord.com/developers/applications" },
  { id: "linkedin", label: "LinkedIn", idKeys: ["LINKEDIN_OAUTH_CLIENT_ID", "LINKEDIN_CLIENT_ID"], secretKeys: ["LINKEDIN_OAUTH_CLIENT_SECRET", "LINKEDIN_CLIENT_SECRET"], redirectKey: "LINKEDIN_OAUTH_REDIRECT_URI", tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken", authMethod: "body", consoleUrl: "https://www.linkedin.com/developers/apps" },
  { id: "meta", label: "Meta (Facebook)", idKeys: ["META_OAUTH_CLIENT_ID", "META_CLIENT_ID", "FACEBOOK_CLIENT_ID"], secretKeys: ["META_OAUTH_CLIENT_SECRET", "META_CLIENT_SECRET", "FACEBOOK_CLIENT_SECRET"], redirectKey: "META_OAUTH_REDIRECT_URI", tokenUrl: "https://graph.facebook.com/v22.0/oauth/access_token", authMethod: "body", consoleUrl: "https://developers.facebook.com/apps/" },
  { id: "x", label: "X (Twitter)", idKeys: ["X_OAUTH_CLIENT_ID", "X_CLIENT_ID", "TWITTER_CLIENT_ID"], secretKeys: ["X_OAUTH_CLIENT_SECRET", "X_CLIENT_SECRET", "TWITTER_CLIENT_SECRET"], redirectKey: "X_OAUTH_REDIRECT_URI", tokenUrl: "https://api.x.com/2/oauth2/token", authMethod: "basic", consoleUrl: "https://developer.x.com/en/portal/dashboard" },
  { id: "amazon", label: "Amazon", idKeys: ["AMAZON_OAUTH_CLIENT_ID", "AMAZON_CLIENT_ID"], secretKeys: ["AMAZON_OAUTH_CLIENT_SECRET", "AMAZON_CLIENT_SECRET"], redirectKey: "AMAZON_OAUTH_REDIRECT_URI", tokenUrl: "https://api.amazon.com/auth/o2/token", authMethod: "body", consoleUrl: "https://developer.amazon.com/loginwithamazon/console/site/lwa/overview.html" },
  { id: "figma", label: "Figma", idKeys: ["FIGMA_OAUTH_CLIENT_ID", "FIGMA_CLIENT_ID"], secretKeys: ["FIGMA_OAUTH_CLIENT_SECRET", "FIGMA_CLIENT_SECRET"], redirectKey: "FIGMA_OAUTH_REDIRECT_URI", tokenUrl: "https://api.figma.com/v1/oauth/token", authMethod: "basic", consoleUrl: "https://www.figma.com/developers/apps" },
  { id: "vercel", label: "Vercel", idKeys: ["VERCEL_OAUTH_CLIENT_ID", "VERCEL_CLIENT_ID"], secretKeys: ["VERCEL_OAUTH_CLIENT_SECRET", "VERCEL_CLIENT_SECRET"], redirectKey: "VERCEL_OAUTH_REDIRECT_URI", tokenUrl: "https://api.vercel.com/login/oauth/token", authMethod: "body", consoleUrl: "https://vercel.com/dashboard" },
];

function parseDotEnv(content) {
  const map = new Map();
  for (const rawLine of content.split(/\\r?\\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    map.set(key, val);
  }
  return map;
}

function formatDotEnvValue(rawVal) {
  const clean = String(rawVal ?? "").replace(/[\\r\\n\\0]+/g, "").trim();
  if (!clean) return "";
  if (/[\\s#"']/.test(clean)) {
    return \`"\${clean.replace(/\\\\/g, "\\\\\\\\").replace(/"/g, '\\\\"')}"\`;
  }
  return clean;
}

function writePrivateDotEnv(filePath, content) {
  writeFileSync(filePath, content, { encoding: "utf8", mode: 0o600 });
  try { chmodSync(filePath, 0o600); } catch {}
}

function upsertDotEnvValues(originalContent, updates) {
  let lines = originalContent ? originalContent.split(/\\r?\\n/) : [];
  const remaining = new Map(Object.entries(updates));
  lines = lines.map((line) => {
    const match = /^\\s*([A-Z0-9_]+)\\s*=/.exec(line);
    if (match && remaining.has(match[1])) {
      const val = formatDotEnvValue(remaining.get(match[1]));
      remaining.delete(match[1]);
      return \`\${match[1]}=\${val}\`;
    }
    return line;
  });
  for (const [k, v] of remaining.entries()) {
    lines.push(\`\${k}=\${formatDotEnvValue(v)}\`);
  }
  return lines.join("\\n").replace(/\\n*$/, "\\n");
}

function isUsableSecret(val) {
  const t = String(val || "").trim();
  return t.length >= 32 && !PLACEHOLDER_RE.test(t);
}

function isSafeRegularP8File(candidatePath) {
  try {
    if (!existsSync(candidatePath)) return false;
    const st = lstatSync(candidatePath);
    return st.isFile() && !st.isSymbolicLink() && st.size > 0 && st.size <= 16_384;
  } catch {
    return false;
  }
}

function validateAppleP256Pem(pem) {
  try {
    const priv = createPrivateKey({ key: pem, format: "pem" });
    return priv.asymmetricKeyType === "ec" && priv.asymmetricKeyDetails?.namedCurve === "prime256v1";
  } catch {
    return false;
  }
}

function discoverAppleP8File(explicitPath) {
  if (explicitPath && !PLACEHOLDER_RE.test(explicitPath)) {
    const resolved = resolve(process.cwd(), explicitPath);
    if (isSafeRegularP8File(resolved)) return resolved;
  }
  for (const dir of [process.cwd(), resolve(process.cwd(), "keys")]) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir)) {
      if (/^AuthKey_[A-Z0-9]{8,12}\\.p8$/i.test(entry)) {
        const candidate = resolve(dir, entry);
        if (isSafeRegularP8File(candidate)) return candidate;
      }
    }
  }
  return null;
}

function synthesizeAppleJwt({ clientId, teamId, keyId, pem }) {
  const nowSec = Math.floor(Date.now() / 1000);
  const priv = createPrivateKey({ key: pem, format: "pem" });
  const header = Buffer.from(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }), "utf8").toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ iss: teamId, iat: nowSec, exp: nowSec + 86400 * 30, aud: "https://appleid.apple.com", sub: clientId }),
    "utf8"
  ).toString("base64url");
  const input = \`\${header}.\${payload}\`;
  const sig = cryptoSign("sha256", Buffer.from(input, "utf8"), { key: priv, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return \`\${input}.\${sig}\`;
}

async function main() {
  const rawEnvFile = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8") : "";
  const fileVars = parseDotEnv(rawEnvFile);
  const updates = {};
  const summary = [];
  const getVar = (k) => (updates[k] !== undefined ? updates[k] : process.env[k] || fileVars.get(k) || "").trim();

  if (!isUsableSecret(getVar("AUTH_SECRET"))) {
    updates.AUTH_SECRET = randomBytes(32).toString("base64url");
    summary.push("AUTH_SECRET: auto-generated 256-bit OAuth PKCE state & session secret");
  }
  if (!isUsableSecret(getVar("ENCRYPTION_MASTER_KEY"))) {
    updates.ENCRYPTION_MASTER_KEY = randomBytes(32).toString("base64url");
    summary.push("ENCRYPTION_MASTER_KEY: auto-generated 256-bit AES-256-GCM at-rest key");
  }

  const rawAppUrl = (getVar("APP_URL") || getVar("NEXT_PUBLIC_APP_URL") || "http://localhost:3000").replace(/\\/+$/, "");
  const isHttpsOrigin = rawAppUrl.startsWith("https://") && !rawAppUrl.includes("localhost") && !rawAppUrl.includes("127.0.0.1");

  const getRealCredential = (k) => {
    const v = getVar(k);
    return v && !PLACEHOLDER_RE.test(v) ? v : "";
  };

  const p8File = discoverAppleP8File(getRealCredential("APPLE_PRIVATE_KEY_PATH"));
  if (p8File && !getRealCredential("APPLE_PRIVATE_KEY_BASE64")) {
    const pem = readFileSync(p8File, "utf8").trim();
    if (pem.includes("BEGIN PRIVATE KEY") && validateAppleP256Pem(pem)) {
      updates.APPLE_PRIVATE_KEY_BASE64 = Buffer.from(pem, "utf8").toString("base64");
      summary.push(\`Apple: auto-encoded \${basename(p8File)} into APPLE_PRIVATE_KEY_BASE64\`);
      const matchKid = /^AuthKey_([A-Z0-9]{8,12})\\.p8$/i.exec(basename(p8File));
      if (matchKid && !getRealCredential("APPLE_KEY_ID")) {
        updates.APPLE_KEY_ID = matchKid[1];
        summary.push(\`Apple: auto-extracted APPLE_KEY_ID=\${matchKid[1]} from filename\`);
      }
    }
  }

  const msClientId = PROVIDERS.find((p) => p.id === "microsoft").idKeys.map(getRealCredential).find(Boolean);
  if (msClientId && !getRealCredential("MICROSOFT_TENANT_ID")) {
    updates.MICROSOFT_TENANT_ID = "common";
    summary.push("Microsoft: auto-configured MICROSOFT_TENANT_ID=common");
  }

  const activeCallbacks = [];
  const unconfigured = [];

  for (const prov of PROVIDERS) {
    const configuredRedir = getVar(prov.redirectKey);
    if (isHttpsOrigin && configuredRedir && /^http:\\/\\/(?:localhost|127\\.0\\.0\\.1)(?::\\d+)?\\//i.test(configuredRedir)) {
      updates[prov.redirectKey] = "";
      summary.push(\`\${prov.label}: cleared stale localhost \${prov.redirectKey} for HTTPS auto-callback\`);
    }

    const clientId = prov.idKeys.map(getRealCredential).find(Boolean) || "";
    let clientSecret = prov.secretKeys.map(getRealCredential).find(Boolean) || "";

    if (prov.id === "apple" && clientId && !clientSecret) {
      const teamId = getRealCredential("APPLE_TEAM_ID");
      const keyId = getRealCredential("APPLE_KEY_ID");
      const b64 = getRealCredential("APPLE_PRIVATE_KEY_BASE64");
      const rawPem = getRealCredential("APPLE_PRIVATE_KEY").replace(/\\\\n/g, "\\n");
      const pem = rawPem.includes("BEGIN PRIVATE KEY") ? rawPem : b64 ? Buffer.from(b64, "base64").toString("utf8").trim() : "";
      if (teamId && keyId && pem.includes("BEGIN PRIVATE KEY")) {
        try {
          clientSecret = synthesizeAppleJwt({ clientId, teamId, keyId, pem });
          summary.push("Apple: verified dynamic runtime ES256 client_secret synthesis (never expires after 180 days)");
        } catch {
          summary.push("Apple: ERROR — invalid ECDSA P-256 private key (.p8)");
        }
      }
    }

    const callbackUrl = \`\${rawAppUrl}/auth/\${prov.id}/callback\`;
    if (!clientId || !clientSecret) {
      unconfigured.push(prov);
      continue;
    }

    activeCallbacks.push([prov.label, callbackUrl]);
    const tokenUrl = prov.tokenUrl.replace("{tenant}", encodeURIComponent(getVar("MICROSOFT_TENANT_ID") || "common"));
    const headers = { Accept: "application/json", "User-Agent": "eggy-oauth-provisioner" };
    let body;
    if (prov.authMethod === "json") {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify({ client_id: clientId, client_secret: clientSecret, code: "eggy_oauth_credential_probe", redirect_uri: callbackUrl });
    } else {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      const form = new URLSearchParams({ grant_type: "authorization_code", code: "eggy_oauth_credential_probe", redirect_uri: callbackUrl });
      if (prov.authMethod === "basic") {
        headers.Authorization = \`Basic \${Buffer.from(\`\${clientId}:\${clientSecret}\`, "utf8").toString("base64")}\`;
      } else {
        form.set("client_id", clientId);
        form.set("client_secret", clientSecret);
      }
      body = form.toString();
    }

    const res = await fetch(tokenUrl, { method: "POST", headers, body, redirect: "error", signal: AbortSignal.timeout(8_000) }).catch(() => null);
    if (res) {
      const json = await res.json().catch(() => ({}));
      const errObj = json?.error && typeof json.error === "object" ? json.error : null;
      const err = String(typeof json?.error === "string" ? json.error : errObj?.message || "").toLowerCase();
      const metaErrCode = typeof errObj?.code === "number" ? errObj.code : 0;
      if (
        res.status === 401 ||
        err === "invalid_client" ||
        err === "invalid_client_id" ||
        err === "bad_client_secret" ||
        err === "incorrect_client_credentials" ||
        err === "unauthorized_client" ||
        metaErrCode === 1 ||
        metaErrCode === 101 ||
        metaErrCode === 190 ||
        /error validating application|invalid appsecret|client secret/i.test(err)
      ) {
        summary.push(\`\${prov.label}: REJECTED Client ID / Secret (\${err || \`HTTP \${res.status}\`}) — check \${prov.consoleUrl}\`);
      } else {
        summary.push(\`\${prov.label}: verified live OAuth credentials (\${callbackUrl})\`);
      }
    } else {
      summary.push(\`\${prov.label}: configured (\${callbackUrl})\`);
    }
  }

  if (Object.keys(updates).length > 0) {
    writePrivateDotEnv(ENV_PATH, upsertDotEnvValues(rawEnvFile, updates));
  } else if (existsSync(ENV_PATH)) {
    try { chmodSync(ENV_PATH, 0o600); } catch {}
  }

  console.log("[eggy] Automated Social Auth Providers Provisioning Summary:");
  for (const line of summary) {
    console.log(\`  ✓ \${line}\`);
  }
  console.log("  ℹ Sync OAuth *_CLIENT_SECRET / Apple .p8 privately via 'eggy vercel env set' / eggy/SECRET_ENV_POLICY.md (never NEXT_PUBLIC_*).");
  if (activeCallbacks.length > 0) {
    console.log("\\nAuto-Resolved Callback URLs (paste once in your provider console):");
    for (const [label, cb] of activeCallbacks) {
      console.log(\`  • \${label}: \${cb}\`);
    }
  }
  if (unconfigured.length > 0) {
    console.log("\\nOfficial 1-Click Developer Console Links (for optional providers you enable):");
    for (const prov of unconfigured) {
      const idKey = prov.idKeys[1] || prov.idKeys[0];
      const secKey = prov.id === "apple" ? "APPLE_TEAM_ID + APPLE_KEY_ID + AuthKey_<KID>.p8" : prov.secretKeys[1] || prov.secretKeys[0];
      console.log(\`  • \${prov.label} (\${idKey} + \${secKey}): \${prov.consoleUrl}\`);
    }
  }
}

main().catch((err) => {
  const safeMsg = err instanceof Error
    ? err.message.replace(/(?:Bearer|Basic)\\s+[A-Za-z0-9._~+/=-]+/gi, "[REDACTED]").slice(0, 200)
    : "Unknown error";
  console.error("[eggy] Social Auth provisioning failed:", safeMsg);
  process.exitCode = 1;
});
`
}

export function buildProvisionNotificationsScriptMjs(repoName = 'app'): string {
  const safeBrand = repoName.replace(/[^A-Za-z0-9 _.-]/g, '').trim() || 'App'
  return `#!/usr/bin/env node
/**
 * Zero-Touch Notifications & Realtime Provisioner for ${safeBrand} (Node 24+).
 * Auto-generates ECDSA P-256 W3C Web Push VAPID keys (zero external account)
 * and live-verifies optional Ably Realtime (6M msg/mo) & Pusher Channels (200k msg/day).
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHmac, generateKeyPairSync, randomBytes } from "node:crypto";
import { resolve } from "node:path";

const ABLY_URL = "https://ably.com/accounts/any/apps/any/app_keys";
const PUSHER_URL = "https://dashboard.pusher.com/channels";

function formatDotEnvValue(raw) {
  const s = String(raw ?? "").replace(/[\\r\\n]+/g, " ").trim();
  if (!s) return "";
  return /[\\s#"']/.test(s) ? \`"\${s.replace(/\\\\/g, "\\\\\\\\").replace(/"/g, '\\\\"')}"\` : s;
}

function parseDotEnv(raw) {
  const out = {};
  for (const line of raw.split(/\\r?\\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq <= 0) continue;
    out[t.slice(0, eq).trim()] = t.slice(eq + 1).trim().replace(/^(['"])(.*)\\1$/, "$2");
  }
  return out;
}

function upsertDotEnv(raw, updates) {
  const lines = raw ? raw.split(/\\r?\\n/) : [];
  const rem = new Map(Object.entries(updates));
  const next = lines.map((line) => {
    const m = /^\\s*([A-Za-z_][A-Za-z0-9_]*)\\s*=/.exec(line);
    if (!m || !rem.has(m[1])) return line;
    const v = rem.get(m[1]);
    rem.delete(m[1]);
    return \`\${m[1]}=\${formatDotEnvValue(v)}\`;
  });
  if (rem.size > 0) {
    if (next.length > 0 && next[next.length - 1] !== "") next.push("");
    next.push("# Auto-provisioned by scripts/provision-notifications.mjs");
    for (const [k, v] of rem.entries()) next.push(\`\${k}=\${formatDotEnvValue(v)}\`);
  }
  return next.join("\\n").replace(/\\n*$/, "\\n");
}

async function main() {
  const envPath = resolve(process.cwd(), process.argv[2] || ".env");
  const raw = existsSync(envPath)
    ? readFileSync(envPath, "utf8")
    : existsSync(resolve(process.cwd(), ".env.example"))
      ? readFileSync(resolve(process.cwd(), ".env.example"), "utf8")
      : "";
  const env = parseDotEnv(raw);
  const updates = {};
  const summary = [];

  const validVapid = (() => {
    try {
      const pub = Buffer.from(env.VAPID_PUBLIC_KEY || "", "base64url");
      const priv = Buffer.from(env.VAPID_PRIVATE_KEY || "", "base64url");
      return pub.length === 65 && pub[0] === 0x04 && priv.length === 32;
    } catch {
      return false;
    }
  })();

  if (!validVapid) {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const pubJwk = publicKey.export({ format: "jwk" });
    const privJwk = privateKey.export({ format: "jwk" });
    const pub = Buffer.concat([
      Buffer.from([0x04]),
      Buffer.from(pubJwk.x, "base64url"),
      Buffer.from(pubJwk.y, "base64url"),
    ]).toString("base64url");
    const priv = Buffer.from(privJwk.d, "base64url").toString("base64url");
    updates.VAPID_PUBLIC_KEY = pub;
    updates.NEXT_PUBLIC_VAPID_PUBLIC_KEY = pub;
    updates.VAPID_PRIVATE_KEY = priv;
    summary.push("Auto-generated ECDSA P-256 VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY (W3C Web Push)");
  }

  if (!env.VAPID_SUBJECT) {
    updates.VAPID_SUBJECT = (env.APP_URL || "").startsWith("https://")
      ? env.APP_URL
      : "mailto:security@example.com";
  }

  const ablyMatch = /^([A-Za-z0-9_-]{3,32}\\.[A-Za-z0-9_-]{3,32}):([A-Za-z0-9+/=_-]{16,128})$/.exec(
    (env.ABLY_API_KEY || "").trim()
  );
  if (ablyMatch) {
    const keyName = ablyMatch[1];
    const secret = ablyMatch[2];
    const cap = JSON.stringify({ "eggy-user-probe": ["subscribe"] });
    const ts = Date.now();
    const nonce = randomBytes(16).toString("hex");
    const mac = createHmac("sha256", secret)
      .update([keyName, "60000", cap, "probe", String(ts), nonce, ""].join("\\n"))
      .digest("base64");
    const res = await fetch(\`https://rest.ably.io/keys/\${encodeURIComponent(keyName)}/requestToken\`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ keyName, ttl: 60000, timestamp: ts, capability: cap, clientId: "probe", nonce, mac }),
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    }).catch(() => null);
    summary.push(res?.ok ? \`Verified live Ably Realtime (\${keyName})\` : \`Check ABLY_API_KEY at \${ABLY_URL}\`);
  } else {
    summary.push(\`Optional Ably Realtime (6M msg/mo free): \${ABLY_URL}\`);
  }

  if (env.PUSHER_APP_ID && env.PUSHER_KEY && env.PUSHER_SECRET && !env.PUSHER_CLUSTER) {
    updates.PUSHER_CLUSTER = "ap1";
  }
  if (!ablyMatch && !env.PUSHER_KEY) {
    summary.push(\`Optional Pusher Channels (200k msg/day free): \${PUSHER_URL}\`);
  }

  if (Object.keys(updates).length > 0 || !existsSync(envPath)) {
    writeFileSync(envPath, upsertDotEnv(raw, updates), { encoding: "utf8", mode: 0o600 });
    try { chmodSync(envPath, 0o600); } catch {}
  }
  console.log("[eggy] Notifications & Realtime Provisioning Summary:");
  for (const s of summary) console.log(\`  ✓ \${s}\`);
}

main().catch(() => {
  console.error("[eggy] Notifications provisioning failed.");
  process.exitCode = 1;
});
`
}
