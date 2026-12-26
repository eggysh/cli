/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];

function fail(msg) {
  errors.push(msg);
}

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "coverage",
  ".turbo",
  ".test-build",
  "out",
  "build",
  "target",
  ".deepsec",
]);

const TEXT_EXTS = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".yml",
  ".yaml",
  ".md",
  ".sh",
  ".css",
]);

const CODE_EXTS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

const FORBIDDEN_SECRET_PATH_RE =
  /(?:^|\/)(\.env[^/]*|[^/]+\.env|\.dev\.vars|master\.key|\.netrc|\.pypirc|\.git-credentials|\.htpasswd|kubeconfig|(?:credentials|auth)\.json|[^/]*(?:service-account|firebase-adminsdk)[^/]*\.json|[^/]*\.(?:pem|key|p8|p12|pfx|keystore|jks|kdbx|ovpn|ppk|tfstate)|id_(?:rsa|dsa|ed25519|ed25519_sk|ecdsa|ecdsa_sk))$/i;
const FORBIDDEN_DEEPSEC_PATH_RE = /(?:^|\/)\.deepsec(?:\/|$)/i;
const ALLOWED_ENV_TEMPLATE_RE = /(?:^|\/)(\.env(?:[._-][^/]+)?|[^/]+\.env)\.(?:example|sample|template|test)$/i;

const HARDCODED_SECRET_RE =
  /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----\s+[A-Za-z0-9+/=]{24,}|"private_key"\s*:\s*"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----(?:\\n|\r?\n)[A-Za-z0-9+/=]{24,}|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|eggy_cli_[A-Za-z0-9_-]{20,}|tskey-(?:auth|client)-[A-Za-z0-9_-]{10,}|AKIA(?!IOSFODNN7EXAMPLE)[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{8,}\/B[A-Z0-9]{8,}\/[A-Za-z0-9]{16,}|(?:sk|rk)_live_[A-Za-z0-9]{20,}|\bre_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}|sk-(?:proj|svcacct)-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36}\b|\bsbp_[a-f0-9]{40}\b)/;
const TROJAN_BIDI_RE = /[\u202A-\u202E\u2066-\u2069]/;
const UNSAFE_EVAL_RE = /\b(?:eval\s*\(|new\s+Function\s*\()/;
const UNSAFE_SHELL_TRUE_RE = /\bshell\s*:\s*true\b/;

function isTestOrVerifierPath(rel) {
  return (
    rel.startsWith("test/") ||
    rel.includes("/test/") ||
    rel.startsWith("scripts/verify-") ||
    /\.(?:test|spec)\.[a-z0-9]+$/i.test(rel)
  );
}

try {
  const trackedRaw = execFileSync("git", ["ls-files", "-z"], {
    cwd: ROOT_DIR,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
  for (const rel of trackedRaw.split("\0")) {
    if (!rel) continue;
    const norm = rel.replace(/\\/g, "/");
    if (FORBIDDEN_DEEPSEC_PATH_RE.test(norm)) {
      fail(`${norm}: local .deepsec/ audit workspace (vulnerability findings & AI Gateway credentials) must never be tracked in Git; add '.deepsec/' to .gitignore.`);
      continue;
    }
    if (FORBIDDEN_SECRET_PATH_RE.test(norm) && !ALLOWED_ENV_TEMPLATE_RE.test(norm)) {
      fail(`${norm}: sensitive credential/private-key file must never be tracked in Git.`);
    }
  }
} catch {
  // Non-git fallback handled by filesystem walk below.
}

function walk(dir, prefix = "") {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
    const full = join(dir, ent.name);
    if (ent.isDirectory()) {
      walk(full, rel);
      continue;
    }
    if (!ent.isFile()) continue;
    if (ent.name === "pnpm-lock.yaml" || ent.name.endsWith(".d.ts")) continue;
    if (FORBIDDEN_SECRET_PATH_RE.test(rel) && !ALLOWED_ENV_TEMPLATE_RE.test(rel)) {
      if (!ent.name.startsWith(".env")) {
        fail(`${rel}: forbidden secret/key file present in repository.`);
      }
      continue;
    }
    const ext = extname(ent.name).toLowerCase();
    if (!TEXT_EXTS.has(ext) && !ent.name.startsWith(".env")) continue;
    let buf;
    try {
      buf = readFileSync(full);
    } catch {
      continue;
    }
    if (buf.length > 5 * 1024 * 1024 || buf.includes(0)) continue;
    const text = buf.toString("utf8");

    if (TROJAN_BIDI_RE.test(text) && !isTestOrVerifierPath(rel)) {
      fail(`${rel}: bidirectional Unicode control character (Trojan Source CVE-2021-42574) detected.`);
    }
    if (!isTestOrVerifierPath(rel) && HARDCODED_SECRET_RE.test(text)) {
      fail(`${rel}: potential hardcoded secret, private key, or API token detected.`);
    }
    if (
      CODE_EXTS.has(ext) &&
      !isTestOrVerifierPath(rel) &&
      !rel.startsWith("eggy/scaffolding/") &&
      !rel.startsWith("src/blueprints/") &&
      !rel.startsWith("src/scaffolds/")
    ) {
      if (UNSAFE_EVAL_RE.test(text)) {
        fail(`${rel}: forbidden dynamic code execution ('eval' or 'new Function') detected.`);
      }
      if (UNSAFE_SHELL_TRUE_RE.test(text) && /child_process/.test(text)) {
        fail(`${rel}: forbidden 'shell: true' subprocess execution detected.`);
      }
    }
  }
}

walk(ROOT_DIR);

if (existsSync(join(ROOT_DIR, ".deepsec"))) {
  const gitignorePath = join(ROOT_DIR, ".gitignore");
  const gitignoreText = existsSync(gitignorePath) ? readFileSync(gitignorePath, "utf8") : "";
  if (!/(?:^|\r?\n)\s*\.deepsec\/?\s*(?:\r?\n|$)/.test(gitignoreText)) {
    fail(".deepsec/ directory exists on disk without '.deepsec/' in .gitignore; add '.deepsec/' to .gitignore immediately.");
  }
}

// Enforce zero runtime npm dependencies in @eggysh/cli
const pkg = JSON.parse(readFileSync(join(ROOT_DIR, "package.json"), "utf8"));
if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
  fail("package.json: @eggysh/cli must maintain zero npm runtime dependencies.");
}
if (existsSync(join(ROOT_DIR, "package-lock.json")) || existsSync(join(ROOT_DIR, "yarn.lock"))) {
  fail("Forbidden lockfile detected; use pnpm exclusively.");
}

if (errors.length > 0) {
  console.error("Security verification failed for @eggysh/cli:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log("Security check verified cleanly (zero security risks detected) for @eggysh/cli.");
