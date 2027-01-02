/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];

function fail(msg) {
  errors.push(msg);
}

for (const reqFile of [
  "eggy/README.md",
  "eggy/GITFLOW_STRICT.md",
  "eggy/AI_AUTOPILOT.md",
  "eggy/PRODUCTION_READINESS.md",
  "eggy/SECRET_ENV_POLICY.md",
  "eggy/THIRD_PARTY_STACK.md",
  "eggy/FEATURES_SETUP.md",
  "eggy/scaffolding/integrations-blueprint.ts",
  "eggy/scaffolding/playwright.config.ts",
  "scripts/verify-security.mjs",
  "eslint.config.mjs",
  "SECURITY.md",
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".github/CODEOWNERS",
  ".github/dependabot.yml",
  ".github/copilot-instructions.md",
  ".githooks/pre-commit",
  ".githooks/pre-push",
  ".githooks/pre-merge-commit",
  ".githooks/reference-transaction",
]) {
  if (!existsSync(join(ROOT_DIR, reqFile))) {
    fail(`Missing required GitHub/production governance file: ${reqFile}`);
  }
}

for (const [docPath, marker] of [
  ["AGENTS.md", "eggy/GITFLOW_STRICT.md"],
  ["AGENTS.md", "eggy/PRODUCTION_READINESS.md"],
  ["AGENTS.md", "eggy/SECRET_ENV_POLICY.md"],
  ["AGENTS.md", "eggy/AI_AUTOPILOT.md"],
  ["AGENTS.md", "eggy commit"],
  ["eggy/GITFLOW_STRICT.md", "eggy commit"],
  ["eggy/AI_AUTOPILOT.md", "eggy commit"],
  ["CLAUDE.md", "eggy/GITFLOW_STRICT.md"],
  ["CLAUDE.md", "eggy/PRODUCTION_READINESS.md"],
  ["CLAUDE.md", "eggy/SECRET_ENV_POLICY.md"],
  ["CLAUDE.md", "eggy/AI_AUTOPILOT.md"],
  ["GEMINI.md", "eggy/GITFLOW_STRICT.md"],
  ["GEMINI.md", "eggy/PRODUCTION_READINESS.md"],
  ["GEMINI.md", "eggy/SECRET_ENV_POLICY.md"],
  ["GEMINI.md", "eggy/AI_AUTOPILOT.md"],
  [".github/copilot-instructions.md", "eggy/GITFLOW_STRICT.md"],
  [".github/copilot-instructions.md", "eggy/PRODUCTION_READINESS.md"],
  [".github/copilot-instructions.md", "eggy/SECRET_ENV_POLICY.md"],
  [".github/copilot-instructions.md", "eggy commit"],
]) {
  const full = join(ROOT_DIR, docPath);
  if (existsSync(full)) {
    const txt = readFileSync(full, "utf8");
    if (!txt.includes(marker)) {
      fail(`${docPath}: must reference '${marker}'.`);
    }
  }
}

const codeownersFull = join(ROOT_DIR, ".github/CODEOWNERS");
if (existsSync(codeownersFull)) {
  const co = readFileSync(codeownersFull, "utf8");
  for (const protectedEntry of [
    "/.github/",
    "/.githooks/",
    "/eggy/",
    "/SECURITY.md",
    "/eggy/PRODUCTION_READINESS.md",
    "/scripts/verify-production-readiness.mjs",
    "/scripts/verify-security.mjs",
    "/eslint.config.mjs",
  ]) {
    if (!co.includes(protectedEntry)) {
      fail(`.github/CODEOWNERS: must protect '${protectedEntry}'.`);
    }
  }
}

for (const lockName of ["package-lock.json", "yarn.lock"]) {
  if (existsSync(join(ROOT_DIR, lockName))) {
    fail(`${lockName}: forbidden lockfile; use pnpm exclusively.`);
  }
}

const workflowsDir = join(ROOT_DIR, ".github/workflows");
if (!existsSync(join(workflowsDir, "ci.yml"))) {
  fail("Missing required .github/workflows/ci.yml.");
}
if (!existsSync(join(workflowsDir, "codeql.yml"))) {
  fail("Missing required .github/workflows/codeql.yml for automated SAST scanning.");
}

if (existsSync(workflowsDir)) {
  const workflowFiles = readdirSync(workflowsDir).filter(
    (name) => name.endsWith(".yml") || name.endsWith(".yaml")
  );

  const usesLineRe = /^\s*(?:-\s*)?uses:\s*([^\s#]+)/gm;
  const pinnedShaRe = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+@[0-9a-f]{40}$/;
  const unsafeExprInRunRe =
    /run:\s*(?:\|[\s\S]*?(?=\n\s*-\s|\n\S|$)|[^\n]*)\$\{\{\s*github\.(?:head_ref|event\.(?:issue|pull_request|comment|discussion|commits|head_commit)\b[^}]*)\}\}/m;

  for (const wfName of workflowFiles) {
    const relWf = `.github/workflows/${wfName}`;
    const wfTxt = readFileSync(join(workflowsDir, wfName), "utf8");

    if (!/^permissions:/m.test(wfTxt)) {
      fail(`${relWf}: must declare top-level 'permissions:' for least-privilege GITHUB_TOKEN.`);
    }
    if (!/\btimeout-minutes:\s*\d+/m.test(wfTxt)) {
      fail(`${relWf}: jobs must set explicit 'timeout-minutes:'.`);
    }

    let match;
    while ((match = usesLineRe.exec(wfTxt)) !== null) {
      const actionRef = match[1].replace(/^["']|["']$/g, "");
      if (actionRef.startsWith("./")) continue;
      if (!pinnedShaRe.test(actionRef) || /@0{40}$/.test(actionRef)) {
        fail(
          `${relWf}: unpinned or placeholder GitHub Action '${actionRef}'; pin every external action to a valid 40-char commit SHA.`
        );
      }
    }

    const checkoutCount = (wfTxt.match(/uses:\s*actions\/checkout@/g) || []).length;
    const persistFalseCount = (wfTxt.match(/persist-credentials:\s*false\b/g) || []).length;
    if (checkoutCount > 0 && persistFalseCount < checkoutCount) {
      fail(`${relWf}: every 'actions/checkout' step must set 'persist-credentials: false'.`);
    }

    if (unsafeExprInRunRe.test(wfTxt)) {
      fail(
        `${relWf}: untrusted GitHub event expression interpolated directly inside 'run:'; pass via 'env:' instead.`
      );
    }
  }
}


// Internal Eggy Copyright, Author Attribution, & Zero-Exposed-Email Verification (eggy/COPYRIGHT_AND_AUTHOR.md)
{
  const copyrightSpec = join(ROOT_DIR, "eggy/COPYRIGHT_AND_AUTHOR.md");
  if (!existsSync(copyrightSpec)) {
    fail("Missing required internal governance spec: eggy/COPYRIGHT_AND_AUTHOR.md");
  }
  const legalSpec = join(ROOT_DIR, "eggy/LEGAL_COMPLIANCE.md");
  if (!existsSync(legalSpec)) {
    fail("Missing required internal governance spec: eggy/LEGAL_COMPLIANCE.md");
  }
  const latestVersionSpec = join(ROOT_DIR, "eggy/EGGYSH_LATEST_VERSION_POLICY.md");
  if (!existsSync(latestVersionSpec)) {
    fail("Missing required internal governance spec: eggy/EGGYSH_LATEST_VERSION_POLICY.md");
  }
  for (const [docRel, marker] of [
    ["AGENTS.md", "eggy/COPYRIGHT_AND_AUTHOR.md"],
    ["CLAUDE.md", "eggy/COPYRIGHT_AND_AUTHOR.md"],
    ["GEMINI.md", "eggy/COPYRIGHT_AND_AUTHOR.md"],
    [".github/copilot-instructions.md", "eggy/COPYRIGHT_AND_AUTHOR.md"],
    ["AGENTS.md", "eggy/LEGAL_COMPLIANCE.md"],
    ["CLAUDE.md", "eggy/LEGAL_COMPLIANCE.md"],
    ["GEMINI.md", "eggy/LEGAL_COMPLIANCE.md"],
    [".github/copilot-instructions.md", "eggy/LEGAL_COMPLIANCE.md"],
    ["AGENTS.md", "eggy/EGGYSH_LATEST_VERSION_POLICY.md"],
    ["CLAUDE.md", "eggy/EGGYSH_LATEST_VERSION_POLICY.md"],
    ["GEMINI.md", "eggy/EGGYSH_LATEST_VERSION_POLICY.md"],
    [".github/copilot-instructions.md", "eggy/EGGYSH_LATEST_VERSION_POLICY.md"],
  ]) {
    const docFull = join(ROOT_DIR, docRel);
    if (existsSync(docFull) && !readFileSync(docFull, "utf8").includes(marker)) {
      fail(`${docRel}: must reference '${marker}'.`);
    }
  }

  const dependabotFull = join(ROOT_DIR, ".github/dependabot.yml");
  if (existsSync(dependabotFull)) {
    const depTxt = readFileSync(dependabotFull, "utf8");
    if (
      !/cooldown:[\s\S]*?exclude:/m.test(depTxt) ||
      !depTxt.includes('"eggysh/*"') ||
      !depTxt.includes('"@eggysh/*"') ||
      !/^\s+eggysh:\s*$/m.test(depTxt) ||
      !depTxt.includes("exclude-patterns:")
    ) {
      fail('.github/dependabot.yml: must exclude "eggysh/*" and "@eggysh/*" from cooldown and isolate them in dedicated eggysh groups (see eggy/EGGYSH_LATEST_VERSION_POLICY.md).');
    }
  }

  const pkgJsonFull = join(ROOT_DIR, "package.json");
  if (existsSync(pkgJsonFull)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgJsonFull, "utf8"));
      for (const section of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
        const map = pkg?.[section];
        if (!map || typeof map !== "object") continue;
        for (const [depName, depVer] of Object.entries(map)) {
          if (!depName.startsWith("@eggysh/")) continue;
          const verStr = String(depVer ?? "").trim();
          if (verStr === "workspace:*" || verStr === "latest") continue;
          if (/^[~^>=<\s]*0\.[0-2]\./.test(verStr) || /-/.test(verStr)) {
            fail(`package.json (${section}.${depName}): '${verStr}' is stale or pre-release; official @eggysh/* dependencies must track the latest stable version.`);
          }
        }
      }
    } catch {
      fail("package.json: invalid JSON.");
    }
  }

  const templatesPath = join(ROOT_DIR, "src/templates.ts");
  if (existsSync(templatesPath) && existsSync(workflowsDir)) {
    const templatesTxt = readFileSync(templatesPath, "utf8");
    const pinMatch = templatesTxt.match(/GITOPS_REF\s*=\s*'(eggysh\/gitops@[0-9a-f]{40}\s*#\s*v[^']+)'/);
    const expectedGitopsRef = pinMatch?.[1] ?? null;
    if (expectedGitopsRef) {
      const usesGitopsLineRe = /uses:\s*(eggysh\/gitops@[^\r\n]+)/g;
      for (const wfName of readdirSync(workflowsDir).filter((n) => n.endsWith(".yml") || n.endsWith(".yaml"))) {
        const wfTxt = readFileSync(join(workflowsDir, wfName), "utf8");
        let m;
        while ((m = usesGitopsLineRe.exec(wfTxt)) !== null) {
          if (m[1].trim() !== expectedGitopsRef) {
            fail(`.github/workflows/${wfName}: eggysh/gitops ref '${m[1].trim()}' must match latest canonical '${expectedGitopsRef}' (see eggy/EGGYSH_LATEST_VERSION_POLICY.md).`);
          }
        }
      }
    }
  }

  const skipDirs = new Set([".git", "node_modules", ".next", "dist", "coverage", ".turbo", ".test-build", "out", "build", "target"]);
  const headerExts = new Set([".ts", ".tsx", ".mjs", ".js", ".mts", ".cts", ".rs", ".css"]);
  const FORBIDDEN_IDENTITY_SHA256 = new Set([
    "e2d8226c3718b7bc4eddd04c2db55dc823f218e8953f92fdecf90990f8289e49",
    "f6b4e8865fb2bbb23ac48a2353c3b909ef011e171f87333f42751b8c7664a378",
  ]);
  const sha256Hex = (value) => createHash("sha256").update(value, "utf8").digest("hex");
  const forbiddenIdentityRe = {
    test(rawText) {
      const lower = String(rawText ?? "").toLowerCase();
      const candidates = new Set();
      const words = lower.match(/[a-z0-9]+/g) || [];
      for (let i = 0; i < words.length; i += 1) {
        if (words[i].length >= 12) candidates.add(words[i]);
        if (i + 2 < words.length) {
          candidates.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
          candidates.add(`${words[i]}${words[i + 1]}${words[i + 2]}`);
        }
      }
      for (const m of lower.matchAll(/([a-z0-9._%+-]{6,40})@[a-z0-9.-]+/g)) {
        if (m[1]) {
          candidates.add(m[1]);
          candidates.add(m[1].replace(/[^a-z0-9]/g, ""));
        }
      }
      for (const cand of candidates) {
        if (FORBIDDEN_IDENTITY_SHA256.has(sha256Hex(cand))) return true;
      }
      return false;
    },
  };

  function verifyCopyrightWalk(dir, relPrefix = "") {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (skipDirs.has(ent.name)) continue;
      const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        if (rel === "apps/api/src/generated" || rel.startsWith("apps/api/src/generated/")) continue;
        verifyCopyrightWalk(full, rel);
        continue;
      }
      if (!ent.isFile()) continue;
      if (ent.name.startsWith(".env") && !ent.name.endsWith(".example")) continue;
      if (ent.name === "pnpm-lock.yaml" || ent.name.endsWith(".d.ts")) continue;

      const dot = ent.name.lastIndexOf(".");
      const ext = dot > 0 ? ent.name.slice(dot).toLowerCase() : "";
      const isExcludedUi =
        rel.startsWith("packages/ui/src/components/") ||
        rel.startsWith("src/components/ui/") ||
        rel.startsWith("apps/api/prisma/migrations/");

      let text;
      try {
        const buf = readFileSync(full);
        if (buf.includes(0)) continue;
        text = buf.toString("utf8");
      } catch {
        continue;
      }

      if (forbiddenIdentityRe.test(text)) {
        fail(`${rel}: contains forbidden full legal name or personal email (see eggy/COPYRIGHT_AND_AUTHOR.md).`);
      }

      if (!isExcludedUi && headerExts.has(ext)) {
        const head = text.slice(0, 600);
        const hasAuthorUrl = /(?:^|[\s<(])https:\/\/github\.com\/mnrendra(?:[\s>)]|$)/m.test(head);
        if (
          !head.includes("Copyright (c)") ||
          !head.includes("Eggy") ||
          !head.includes("Muhammad Rendra") ||
          !hasAuthorUrl
        ) {
          fail(`${rel}: missing required Eggy copyright and Muhammad Rendra author header (see eggy/COPYRIGHT_AND_AUTHOR.md).`);
        }
      }
    }
  }
  verifyCopyrightWalk(ROOT_DIR);
}

if (errors.length > 0) {
  console.error("GitHub & Production Readiness verification failed:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log("GitHub & Production Readiness best practices verified cleanly.");
