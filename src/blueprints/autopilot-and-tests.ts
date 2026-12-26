/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type {
  AnalyticsProvider,
  BillingStackProvider,
  BotProtectionProvider,
  CacheProvider,
  E2EProvider,
  EggyProjectType,
  QueueProvider,
  StorageProvider,
  UptimeProvider,
} from '../enums/index.js'
import type {
  AuthFeatureConfiguration,
  EmailFeatureConfiguration,
  MonitoringFeatureConfiguration,
  WorldClassStackConfiguration,
} from '../features-preset.js'

export const EGGY_TASK_DOD_MARKER = '<!-- eggy-task-dod: v1 -->'

export interface EggyMandatoryTaskRule {
  readonly id:
    | 'unit-and-layered-tests-authored'
    | 'readme-synchronized'
    | 'all-test-suites-executed'
    | 'code-lint-executed'
    | 'security-check-executed'
  readonly number: 1 | 2 | 3 | 4 | 5
  readonly title: string
  readonly requirement: string
}

export const EGGY_MANDATORY_TASK_RULES: readonly EggyMandatoryTaskRule[] = [
  {
    id: 'unit-and-layered-tests-authored',
    number: 1,
    title: 'Zero-Untested-Code Automated Tests Added/Updated',
    requirement:
      'Always add or update unit tests so 100% of code modules have unit tests (zero untested code), plus integration tests, E2E tests, and component tests for every UI component on every new task started via `eggy task` or Eggy Studio.',
  },
  {
    id: 'readme-synchronized',
    number: 2,
    title: 'README.md Synchronized',
    requirement:
      'Always update `README.md` whenever this task relates to anything documented in `README.md` or affects repository users or readers (commands, flags, APIs, features, configuration, setup, or behavior).',
  },
  {
    id: 'all-test-suites-executed',
    number: 3,
    title: 'All Test Suites Executed (100% Pass)',
    requirement:
      'Always run unit tests, integration tests, component tests, and E2E tests at the end of task execution and verify 100% pass before finishing.',
  },
  {
    id: 'code-lint-executed',
    number: 4,
    title: 'Code Lint Check Executed (ESLint Default, Zero Warnings)',
    requirement:
      'Always run code lint verification (`eslint --max-warnings=0` by default, zero errors and zero warnings) across all modified and repository code before finishing.',
  },
  {
    id: 'security-check-executed',
    number: 5,
    title: 'Zero-Risk Security Check Executed',
    requirement:
      'Always run security checks (`pnpm check:security` / `node scripts/verify-security.mjs` + `node scripts/verify-production-readiness.mjs`, secret/credential & Trojan-Source CVE-2021-42574 scan, zero unsafe code execution) and verify zero security risks before finishing.',
  },
] as const

export function buildVerifySecurityScriptMjs(repoName = 'repository'): string {
  const safeName = String(repoName || 'repository').replace(/[`$\\]/g, '')
  return `import { execFileSync } from "node:child_process";
import { closeSync, constants as fsConstants, existsSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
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
  ".prisma",
]);

const CODE_EXTS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

const FORBIDDEN_SECRET_PATH_RE =
  /(?:^|\\/)(\\.env[^/]*|[^/]+\\.env|\\.dev\\.vars|master\\.key|\\.netrc|\\.pypirc|\\.git-credentials|\\.htpasswd|kubeconfig|(?:credentials|auth)\\.json|[^/]*(?:service-account|firebase-adminsdk)[^/]*\\.json|[^/]*\\.(?:pem|key|p8|p12|pfx|keystore|jks|kdbx|ovpn|ppk|tfstate)|id_(?:rsa|dsa|ed25519|ed25519_sk|ecdsa|ecdsa_sk))$/i;
const FORBIDDEN_DEEPSEC_PATH_RE = /(?:^|\\/)\\.deepsec(?:\\/|$)/i;
const FORBIDDEN_TRACKED_RUNTIME_STORE_RE =
  /(?:^|\\/)(\\.eggy-local-session\\.enc|\\.eggy-backoffice-staff\\.json(?:\\.[^/]+)?|\\.eggy-platform-telemetry\\.json)$/i;
const ALLOWED_ENV_TEMPLATE_RE = /(?:^|\\/)(\\.env(?:[._-][^/]+)?|[^/]+\\.env)\\.(?:example|sample|template|test)$/i;

function resolveRealWithTail(targetPath) {
  let cur = resolve(targetPath);
  const tail = [];
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    tail.unshift(basename(cur));
    cur = parent;
  }
  const realBase = existsSync(cur) ? realpathSync(cur) : cur;
  return tail.length > 0 ? join(realBase, ...tail) : realBase;
}

function parseEnvScalarValue(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    let end = -1;
    for (let i = 1; i < trimmed.length; i += 1) {
      if (quote === '"' && trimmed[i] === "\\\\") {
        i += 1;
        continue;
      }
      if (trimmed[i] === quote) {
        end = i;
        break;
      }
    }
    if (end > 0) {
      const rest = trimmed.slice(end + 1).trim();
      if (!rest || rest.startsWith("#")) {
        return trimmed.slice(1, end).trim();
      }
    }
    return trimmed.replace(/^['"]|['"]$/g, "").trim();
  }
  const hashIdx = trimmed.indexOf("#");
  return hashIdx >= 0 ? trimmed.slice(0, hashIdx).trim() : trimmed;
}

function normSep(p) {
  return process.platform === "win32" ? p.replace(/\\\\/g, "/") : p;
}

function hasInRepoSymlinkComponent(rootDir, targetPath) {
  const absRoot = resolve(rootDir);
  const absTarget = resolve(targetPath);
  const lexRel = normSep(relative(absRoot, absTarget));
  if (!lexRel || lexRel === "." || lexRel === ".." || lexRel.startsWith("../") || isAbsolute(lexRel)) {
    return false;
  }
  let cur = absRoot;
  for (const seg of lexRel.split("/")) {
    if (!seg || seg === ".") continue;
    cur = join(cur, seg);
    try {
      if (lstatSync(cur).isSymbolicLink()) return true;
    } catch {
      break;
    }
  }
  return false;
}

function collectConfiguredStaffStorePaths() {
  const relPaths = new Set();
  const dockerCheckPaths = new Set();
  const symlinkedStorePaths = new Set();
  const realRoot = resolveRealWithTail(ROOT_DIR);
  const addLiteralCandidate = (rawLiteral) => {
    if (/[\\r\\n]/.test(String(rawLiteral || ""))) {
      fail("BACKOFFICE_STAFF_STORE_PATH must not contain newline or carriage-return characters.");
      return;
    }
    const trimmed = String(rawLiteral || "").trim();
    if (!trimmed) return;
    const absLex = resolve(ROOT_DIR, trimmed);
    let absParentWrite;
    let absReal;
    try {
      absParentWrite = join(resolveRealWithTail(dirname(absLex)), basename(absLex));
      absReal = resolveRealWithTail(absLex);
    } catch {
      fail(\`BACKOFFICE_STAFF_STORE_PATH ('\${trimmed}') could not be safely resolved.\`);
      return;
    }
    const relWrite = normSep(relative(realRoot, absParentWrite));
    const relReal = normSep(relative(realRoot, absReal));
    if (relWrite === "" || relWrite === "." || relReal === "" || relReal === ".") {
      fail("BACKOFFICE_STAFF_STORE_PATH must not resolve to the repository root.");
      return;
    }
    const writeInRepo = relWrite !== ".." && !relWrite.startsWith("../") && !isAbsolute(relWrite);
    const realInRepo = relReal !== ".." && !relReal.startsWith("../") && !isAbsolute(relReal);
    let leafIsSymlink = false;
    try {
      leafIsSymlink = lstatSync(absLex).isSymbolicLink();
    } catch {
      leafIsSymlink = false;
    }
    if ((writeInRepo && leafIsSymlink) || hasInRepoSymlinkComponent(ROOT_DIR, absLex)) {
      symlinkedStorePaths.add(trimmed);
    }
    if (writeInRepo) {
      relPaths.add(relWrite);
      dockerCheckPaths.add(relWrite);
    }
    if (realInRepo) {
      relPaths.add(relReal);
      dockerCheckPaths.add(relReal);
    }
  };
  const parseDotEnvStorePathScalar = (rawValue, envFileRel) => {
    const trimmed = String(rawValue || "").trim();
    if (!trimmed) return "";
    const quote = trimmed[0];
    if (quote === "\`") {
      fail(\`\${envFileRel}: BACKOFFICE_STAFF_STORE_PATH must not use backtick quotes; configure a plain, single-quoted, or double-quoted literal path.\`);
      return "";
    }
    if (quote === '"') {
      let end = -1;
      for (let i = 1; i < trimmed.length; i += 1) {
        if (trimmed[i] === "\\\\") {
          i += 1;
          continue;
        }
        if (trimmed[i] === '"') {
          end = i;
          break;
        }
      }
      if (end > 0) {
        const rest = trimmed.slice(end + 1).trim();
        if (!rest || rest.startsWith("#")) {
          const inner = trimmed.slice(1, end);
          let out = "";
          for (let i = 0; i < inner.length; i += 1) {
            if (inner[i] === "$") {
              fail(\`\${envFileRel}: BACKOFFICE_STAFF_STORE_PATH must not contain unescaped '$' variable expansion; configure a literal path or escape '\\\\$'.\`);
              return "";
            }
            if (inner[i] === "\\\\" && i + 1 < inner.length) {
              const nxt = inner[i + 1];
              if (nxt === "$") {
                out += "$";
                i += 1;
                continue;
              }
              if (nxt === "n" || nxt === "r") {
                fail(\`\${envFileRel}: BACKOFFICE_STAFF_STORE_PATH must not contain newline or carriage-return escape sequences.\`);
                return "";
              }
              out += "\\\\" + nxt;
              i += 1;
              continue;
            }
            out += inner[i];
          }
          return out.trim();
        }
      }
    }
    const parsed = parseEnvScalarValue(rawValue);
    if (!parsed) return "";
    let out = "";
    for (let i = 0; i < parsed.length; i += 1) {
      if (parsed[i] === "$") {
        let bs = 0;
        while (i - 1 - bs >= 0 && parsed[i - 1 - bs] === "\\\\") bs += 1;
        if (bs % 2 === 0) {
          fail(\`\${envFileRel}: BACKOFFICE_STAFF_STORE_PATH must not contain unescaped '$' variable expansion; configure a literal path or escape '\\\\$'.\`);
          return "";
        }
        out = out.slice(0, -1) + "$";
        continue;
      }
      out += parsed[i];
    }
    return out;
  };
  addLiteralCandidate(process.env.BACKOFFICE_STAFF_STORE_PATH);
  for (const envFile of [
    join(ROOT_DIR, ".env"),
    join(ROOT_DIR, ".env.local"),
    join(ROOT_DIR, ".env.development"),
    join(ROOT_DIR, ".env.development.local"),
    join(ROOT_DIR, ".env.production"),
    join(ROOT_DIR, ".env.production.local"),
    join(ROOT_DIR, "apps", "backoffice", ".env"),
    join(ROOT_DIR, "apps", "backoffice", ".env.local"),
    join(ROOT_DIR, "apps", "backoffice", ".env.development"),
    join(ROOT_DIR, "apps", "backoffice", ".env.development.local"),
    join(ROOT_DIR, "apps", "backoffice", ".env.production"),
    join(ROOT_DIR, "apps", "backoffice", ".env.production.local"),
  ]) {
    if (!existsSync(envFile)) continue;
    const envFileRel = normSep(relative(ROOT_DIR, envFile));
    let rawEnvText = "";
    let fd = -1;
    try {
      const lst = lstatSync(envFile);
      if (lst.isSymbolicLink() || !lst.isFile() || lst.size > 1048576) {
        fail(\`\${envFileRel}: environment file must be a regular non-symlink file <= 1 MiB.\`);
        continue;
      }
      fd = openSync(
        envFile,
        fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0)
      );
      const fst = fstatSync(fd);
      if (!fst.isFile() || fst.size > 1048576) {
        fail(\`\${envFileRel}: environment file must be a regular non-symlink file <= 1 MiB.\`);
        continue;
      }
      const buf = Buffer.alloc(fst.size);
      let off = 0;
      while (off < fst.size) {
        const n = readSync(fd, buf, off, fst.size - off, off);
        if (n <= 0) break;
        off += n;
      }
      rawEnvText = buf.subarray(0, off).toString("utf8");
    } catch {
      fail(\`\${envFileRel}: unable to read environment file while verifying BACKOFFICE_STAFF_STORE_PATH.\`);
      continue;
    } finally {
      if (fd >= 0) {
        try {
          closeSync(fd);
        } catch {}
      }
    }
    try {
      for (const line of rawEnvText.split(/\\r?\\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const m = /^(?:export\\s+)?BACKOFFICE_STAFF_STORE_PATH\\s*=\\s*(.*)$/.exec(trimmed);
        if (m && m[1] !== undefined) {
          addLiteralCandidate(parseDotEnvStorePathScalar(m[1], envFileRel));
        }
      }
    } catch {
      fail(\`\${envFileRel}: unable to read environment file while verifying BACKOFFICE_STAFF_STORE_PATH.\`);
    }
  }
  return {
    relPaths: [...relPaths],
    dockerCheckPaths: [...dockerCheckPaths],
    symlinkedStorePaths: [...symlinkedStorePaths],
  };
}

function verifyDockerignoreCoversConfiguredStores(configured) {
  if (configured.dockerCheckPaths.length === 0 && configured.symlinkedStorePaths.length === 0) return;
  const hasPathEntry = (p) => {
    if (existsSync(p)) return true;
    try {
      lstatSync(p);
      return true;
    } catch {
      return false;
    }
  };
  const dockerfilePath = join(ROOT_DIR, "Dockerfile");
  const overrideDockerignorePath = join(ROOT_DIR, "Dockerfile.dockerignore");
  const rootDockerignorePath = join(ROOT_DIR, ".dockerignore");
  const useOverrideIgnore = hasPathEntry(overrideDockerignorePath);
  const dockerignorePath = useOverrideIgnore ? overrideDockerignorePath : rootDockerignorePath;
  const dockerignoreLabel = useOverrideIgnore ? "Dockerfile.dockerignore" : ".dockerignore";
  if (!hasPathEntry(dockerfilePath) && !useOverrideIgnore && !hasPathEntry(rootDockerignorePath)) return;
  for (const sym of configured.symlinkedStorePaths) {
    fail(\`BACKOFFICE_STAFF_STORE_PATH ('\${sym}') must not traverse or target a symbolic link inside the Docker build context; configure the real target path directly.\`);
  }
  if (!existsSync(dockerignorePath)) {
    fail(\`Dockerfile exists without \${dockerignoreLabel} excluding configured BACKOFFICE_STAFF_STORE_PATH files.\`);
    return;
  }
  let rules;
  try {
    rules = readFileSync(dockerignorePath, "utf8")
      .split(/\\r?\\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"));
  } catch {
    fail(\`\${dockerignoreLabel}: unable to read file while verifying BACKOFFICE_STAFF_STORE_PATH exclusions.\`);
    return;
  }
  const buildGlobDp = (p, s) => {
    const pChars = Array.from(p);
    const sChars = Array.from(s);
    const dp = Array.from({ length: pChars.length + 1 }, () => new Array(sChars.length + 1).fill(false));
    dp[0][0] = true;
    for (let i = 1; i <= pChars.length; i += 1) {
      if (pChars[i - 1] === "*") dp[i][0] = dp[i - 1][0];
    }
    for (let i = 1; i <= pChars.length; i += 1) {
      for (let j = 1; j <= sChars.length; j += 1) {
        if (pChars[i - 1] === "*") {
          dp[i][j] = dp[i - 1][j] || dp[i][j - 1];
        } else if (pChars[i - 1] === "?" || pChars[i - 1] === sChars[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1];
        }
      }
    }
    return { dp, pChars, sChars };
  };
  const matchSegExact = (p, s) => {
    const { dp, pChars, sChars } = buildGlobDp(p, s);
    return dp[pChars.length][sChars.length];
  };
  const matchSegAnySidecar = (p, prefix) => {
    const { dp, pChars, sChars } = buildGlobDp(p, prefix);
    for (let k = 0; k < pChars.length; k += 1) {
      if (dp[k][sChars.length]) return true;
    }
    return Boolean(dp[pChars.length][sChars.length] && pChars[pChars.length - 1] === "*");
  };
  const matchSegAllSidecars = (p, prefix) => {
    const { dp, pChars, sChars } = buildGlobDp(p, prefix);
    for (let k = 1; k <= pChars.length; k += 1) {
      if (pChars[k - 1] === "*" && dp[k][sChars.length]) {
        let restAllStars = true;
        for (let r = k; r < pChars.length; r += 1) {
          if (pChars[r] !== "*") {
            restAllStars = false;
            break;
          }
        }
        if (restAllStars) return true;
      }
    }
    return false;
  };
  const parseDockerignoreRuleSegments = (rawPat) => {
    if (!rawPat) return { status: "empty", patSegs: [] };
    if (rawPat.includes("[") || rawPat.includes("]") || rawPat.includes("\\\\") || rawPat.includes("^")) {
      return { status: "unsupported", patSegs: [] };
    }
    const patSegs = [];
    for (const seg of rawPat.replace(/^\\/+|\\/+$/g, "").split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") {
        if (patSegs.length === 0) return { status: "unsupported", patSegs: [] };
        patSegs.pop();
        continue;
      }
      patSegs.push(seg);
    }
    if (patSegs.length === 0) return { status: "unsupported", patSegs: [] };
    if (patSegs.some((seg) => seg.includes("**") && seg !== "**")) {
      return { status: "unsupported", patSegs: [] };
    }
    return { status: "ok", patSegs };
  };
  const buildSegDp = (patSegs, relSegs) => {
    const pLen = patSegs.length;
    const m = relSegs.length;
    const segDp = Array.from({ length: pLen + 1 }, () => new Array(m + 1).fill(false));
    segDp[0][0] = true;
    for (let a = 1; a <= pLen; a += 1) {
      for (let b = 0; b <= m; b += 1) {
        if (patSegs[a - 1] === "**") {
          segDp[a][b] = segDp[a - 1][b] || (b > 0 && segDp[a][b - 1]);
        } else if (b > 0 && segDp[a - 1][b - 1]) {
          segDp[a][b] = matchSegExact(patSegs[a - 1], relSegs[b - 1]);
        }
      }
    }
    return segDp;
  };
  const isStoreAndSidecarsExcluded = (storeRel) => {
    const relSegs = storeRel.split("/").filter(Boolean);
    const m = relSegs.length;
    if (m === 0) return false;
    let storeExcluded = false;
    let sidecarsExcluded = false;
    for (const rawRule of rules) {
      let invert = false;
      let body = rawRule.trim();
      if (body.startsWith("!")) {
        invert = true;
        body = body.slice(1).trim();
      }
      if (!body) continue;
      const preParsed = parseDockerignoreRuleSegments(body);
      if (preParsed.status === "empty") continue;
      if (preParsed.status === "unsupported") {
        if (invert || body.includes("!")) {
          storeExcluded = false;
          sidecarsExcluded = false;
        }
        continue;
      }
      const effectiveRule = invert ? \`!\${preParsed.patSegs.join("/")}\` : preParsed.patSegs.join("/");
      if (effectiveRule.startsWith("!")) {
        const parsed = parseDockerignoreRuleSegments(effectiveRule.slice(1).trim());
        if (parsed.status === "empty") continue;
        if (parsed.status === "unsupported") {
          storeExcluded = false;
          sidecarsExcluded = false;
          continue;
        }
        const { patSegs } = parsed;
        const pLen = patSegs.length;
        const segDp = buildSegDp(patSegs, relSegs);
        let matchesException = false;
        for (let b = 1; b <= m; b += 1) {
          if (segDp[pLen][b]) {
            matchesException = true;
            break;
          }
        }
        if (!matchesException) {
          const lastPat = patSegs[pLen - 1];
          if (lastPat !== "**" && segDp[pLen - 1][m - 1] && matchSegAnySidecar(lastPat, \`\${relSegs[m - 1]}.\`)) {
            matchesException = true;
          }
        }
        if (matchesException) {
          storeExcluded = false;
          sidecarsExcluded = false;
        }
        continue;
      }
      const { patSegs } = preParsed;
      const pLen = patSegs.length;
      const segDp = buildSegDp(patSegs, relSegs);
      const lastPat = patSegs[pLen - 1];
      const isTrailingGlobstar = lastPat === "**";
      let matchesAncestorDir = false;
      if (isTrailingGlobstar) {
        if (pLen === 1) {
          matchesAncestorDir = true;
        } else {
          for (let b = 1; b < m; b += 1) {
            if (segDp[pLen - 1][b]) {
              matchesAncestorDir = true;
              break;
            }
          }
        }
      } else {
        for (let b = 1; b < m; b += 1) {
          if (segDp[pLen][b]) {
            matchesAncestorDir = true;
            break;
          }
        }
      }
      const coversStore = matchesAncestorDir || (!isTrailingGlobstar && segDp[pLen][m]);
      const coversAllSidecars =
        matchesAncestorDir ||
        (!isTrailingGlobstar && segDp[pLen - 1][m - 1] && matchSegAllSidecars(lastPat, \`\${relSegs[m - 1]}.\`));
      if (coversStore) storeExcluded = true;
      if (coversAllSidecars) sidecarsExcluded = true;
    }
    return storeExcluded && sidecarsExcluded;
  };
  for (const rel of configured.dockerCheckPaths) {
    if (/[\\r\\n*?[\\]\\\\^]/.test(rel) || rel.startsWith("!") || rel.startsWith("#") || rel.trim() !== rel) {
      fail(\`BACKOFFICE_STAFF_STORE_PATH ('\${rel}') cannot be safely excluded in \${dockerignoreLabel}.\`);
      continue;
    }
    if (!isStoreAndSidecarsExcluded(rel)) {
      fail(\`\${dockerignoreLabel}: must exclude configured BACKOFFICE_STAFF_STORE_PATH ('\${rel}' and '\${rel}.*') from Docker build context.\`);
    }
  }
}

function isConfiguredStaffStoreOrSidecar(normRelPath, configuredRelPaths) {
  for (const cfgRel of configuredRelPaths) {
    if (normRelPath === cfgRel) return true;
    if (
      normRelPath.startsWith(\`\${cfgRel}.\`) &&
      !normRelPath.slice(cfgRel.length + 1).includes("/")
    ) {
      return true;
    }
  }
  return false;
}

const HARDCODED_SECRET_RE =
  /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----(?:\\r?\\n|\\s)+[A-Za-z0-9+/=]{24,}|"private_key"\\s*:\\s*"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----(?:\\\\n|\\r?\\n)[A-Za-z0-9+/=]{24,}|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|eggy_cli_[A-Za-z0-9_-]{20,}|tskey-(?:auth|client)-[A-Za-z0-9_-]{10,}|AKIA(?!IOSFODNN7EXAMPLE)[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|https:\\/\\/hooks\\.slack\\.com\\/services\\/T[A-Z0-9]{8,}\\/B[A-Z0-9]{8,}\\/[A-Za-z0-9]{16,}|(?:sk|rk)_live_[A-Za-z0-9]{20,}|\\bre_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}|sk-(?:proj|svcacct)-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36}\\b|\\bsbp_[a-f0-9]{40}\\b)/;
const TROJAN_BIDI_RE = /[\\u202A-\\u202E\\u2066-\\u2069]/;
const UNSAFE_EVAL_RE = /\\b(?:eval\\s*\\(|new\\s+Function\\s*\\()/;
const UNSAFE_SHELL_TRUE_RE = /\\bshell\\s*:\\s*true\\b/;
const CLIENT_EXPOSED_SECRET_RE =
  /(?:^|[\\s"'\\\`])(?:NEXT_PUBLIC|VITE|EXPO_PUBLIC|NUXT_PUBLIC|PUBLIC)_[A-Z0-9_]*(?:_SECRET|_SECRETS|_PRIVATE_KEY|_PASSWORD|_PASSWD|_PASSPHRASE|_SERVICE_ROLE|_API_KEY|_AUTH_TOKEN|_BOT_TOKEN|_ACCESS_TOKEN)\\b/;
const VERCEL_ENV_ENDPOINT_RE = /\\/v\\d+\\/projects\\/[^\\n]*\\/env\\b/;
const VERCEL_ENCRYPTED_TYPE_RE = /\\btype\\s*:\\s*['"]encrypted['"]/;
const GH_PLAIN_VARIABLE_SECRET_RE =
  /\\bgh\\s+variable\\s+set\\s+[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PRIVATE_KEY|API_KEY)\\b/;

function isTestOrVerifierPath(rel) {
  return (
    rel.startsWith("test/") ||
    rel.includes("/test/") ||
    rel.startsWith("e2e/") ||
    rel.includes("/e2e/") ||
    rel.startsWith("scripts/verify-") ||
    /\\.(?:test|spec)\\.[a-z0-9]+$/i.test(rel)
  );
}

// 1. Check tracked files via git ls-files for committed sensitive files
const configuredStaffStores = collectConfiguredStaffStorePaths();
const configuredStaffStoreRelPaths = configuredStaffStores.relPaths;
verifyDockerignoreCoversConfiguredStores(configuredStaffStores);
try {
  const trackedRaw = execFileSync("git", ["ls-files", "-z"], {
    cwd: ROOT_DIR,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
  for (const rel of trackedRaw.split("\\0")) {
    if (!rel) continue;
    const norm = normSep(rel);
    if (FORBIDDEN_DEEPSEC_PATH_RE.test(norm)) {
      fail(\`\${norm}: local .deepsec/ audit workspace (vulnerability findings & AI Gateway credentials) must never be tracked in Git; add '.deepsec/' to .gitignore.\`);
      continue;
    }
    if (
      FORBIDDEN_TRACKED_RUNTIME_STORE_RE.test(norm) ||
      isConfiguredStaffStoreOrSidecar(norm, configuredStaffStoreRelPaths)
    ) {
      fail(\`\${norm}: local runtime staff/session/telemetry store must never be tracked in Git.\`);
      continue;
    }
    if (FORBIDDEN_SECRET_PATH_RE.test(norm) && !ALLOWED_ENV_TEMPLATE_RE.test(norm)) {
      fail(\`\${norm}: sensitive credential/private-key file must never be tracked in Git.\`);
    }
  }
} catch {
  if (existsSync(join(ROOT_DIR, ".git"))) {
    fail("git ls-files failed; tracked-file checks could not run.");
  }
  // Non-git sandbox fallback: filesystem scan below still inspects every file.
}

// 2. Walk repository files for hardcoded secrets, Trojan Source BiDi, and unsafe runtime patterns
function walk(dir, prefix = "") {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const rel = prefix ? \`\${prefix}/\${ent.name}\` : ent.name;
    const full = join(dir, ent.name);
    if (ent.isDirectory()) {
      if (rel === "apps/api/src/generated" || rel.startsWith("apps/api/src/generated/")) continue;
      walk(full, rel);
      continue;
    }
    if (!ent.isFile()) continue;
    if (ent.name === "pnpm-lock.yaml" || ent.name.endsWith(".d.ts")) continue;
    if (FORBIDDEN_SECRET_PATH_RE.test(rel) && !ALLOWED_ENV_TEMPLATE_RE.test(rel)) {
      if (!ent.name.startsWith(".env")) {
        fail(\`\${rel}: forbidden secret/key file present in repository.\`);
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
      fail(\`\${rel}: bidirectional Unicode control character (Trojan Source CVE-2021-42574) detected.\`);
    }
    if (!isTestOrVerifierPath(rel) && HARDCODED_SECRET_RE.test(text)) {
      fail(\`\${rel}: potential hardcoded secret, private key, or API token detected.\`);
    }
    if (
      !isTestOrVerifierPath(rel) &&
      !rel.startsWith("eggy/") &&
      CLIENT_EXPOSED_SECRET_RE.test(text)
    ) {
      fail(\`\${rel}: secret/credential variable uses a client-exposed public prefix (NEXT_PUBLIC_*/VITE_*/EXPO_PUBLIC_*); move secrets to server-only private env vars per eggy/SECRET_ENV_POLICY.md.\`);
    }
    if (
      CODE_EXTS.has(ext) &&
      !isTestOrVerifierPath(rel) &&
      !rel.startsWith("eggy/scaffolding/") &&
      !rel.includes("/blueprints/")
    ) {
      if (VERCEL_ENV_ENDPOINT_RE.test(text) && VERCEL_ENCRYPTED_TYPE_RE.test(text)) {
        fail(\`\${rel}: Vercel env API call uses 'type: "encrypted"' instead of 'type: "sensitive"'; follow eggy/scaffolding/secret-env-policy.ts (eggy/SECRET_ENV_POLICY.md).\`);
      }
      if (GH_PLAIN_VARIABLE_SECRET_RE.test(text)) {
        fail(\`\${rel}: 'gh variable set' used for a secret/token; use 'gh secret set' via stdin instead (eggy/SECRET_ENV_POLICY.md).\`);
      }
      if (UNSAFE_EVAL_RE.test(text)) {
        fail(\`\${rel}: forbidden dynamic code execution ('eval' or 'new Function') detected.\`);
      }
      if (UNSAFE_SHELL_TRUE_RE.test(text) && /child_process/.test(text)) {
        fail(\`\${rel}: forbidden 'shell: true' subprocess execution detected; use execFile/spawn with fixed argument arrays.\`);
      }
      if (
        text.includes("dangerouslySetInnerHTML") &&
        !text.includes("application/ld+json") &&
        !text.includes("\\\\u003c")
      ) {
        fail(\`\${rel}: unescaped 'dangerouslySetInnerHTML' detected.\`);
      }
    }
  }
}

walk(ROOT_DIR);

if (existsSync(join(ROOT_DIR, ".deepsec"))) {
  const gitignorePath = join(ROOT_DIR, ".gitignore");
  const gitignoreText = existsSync(gitignorePath) ? readFileSync(gitignorePath, "utf8") : "";
  if (!/(?:^|\\r?\\n)\\s*\\.deepsec\\/?\\s*(?:\\r?\\n|$)/.test(gitignoreText)) {
    fail(".deepsec/ directory exists on disk without '.deepsec/' in .gitignore; add '.deepsec/' to .gitignore immediately.");
  }
}

if (existsSync(join(ROOT_DIR, "package-lock.json")) || existsSync(join(ROOT_DIR, "yarn.lock"))) {
  fail("Forbidden lockfile detected; use pnpm exclusively.");
}

if (errors.length > 0) {
  console.error("Security verification failed for ${safeName}:");
  for (const err of errors) {
    console.error(\`  - \${err}\`);
  }
  process.exit(1);
}

console.log("Security check verified cleanly (zero security risks detected) for ${safeName}.");
`
}

export function buildEggyTaskMandatoryChecklistMarkdown(options?: {
  taskType?: string
  branchName?: string
  baseBranch?: string
}): string {
  const safeTaskType = options?.taskType?.trim()
  const safeBranch = options?.branchName?.trim()
  const safeBase = options?.baseBranch?.trim()
  const contextLine =
    safeBranch && safeBase
      ? `> Enforced for ${safeTaskType ? `\`${safeTaskType}\`` : 'governed'} task branch \`${safeBranch}\` (base: \`${safeBase}\`).\n\n`
      : ''
  const checklistLines = EGGY_MANDATORY_TASK_RULES.map(
    (rule) => `- [ ] **${rule.number}. ${rule.title}:** ${rule.requirement}`
  ).join('\n')
  return `${EGGY_TASK_DOD_MARKER}\n### Mandatory Eggy Task Rules (Strict Definition of Done)\n\n${contextLine}${checklistLines}`
}

export function ensureEggyTaskIssueBodyWithMandatoryChecklist(
  rawDescription: string,
  options?: {
    taskType?: string
    branchName?: string
    baseBranch?: string
    maxLength?: number
  }
): string {
  const raw = String(rawDescription ?? '')
  if (/<!--\s*eggy-task-dod:/i.test(raw)) {
    return raw
  }
  const checklist = buildEggyTaskMandatoryChecklistMarkdown(options)
  const maxLength = options?.maxLength ?? 65_536
  if (!raw.trim()) {
    return checklist.length <= maxLength ? checklist : raw
  }
  const combined = `${raw.trimEnd()}\n\n${checklist}`
  if (combined.length > maxLength) {
    return raw
  }
  return combined
}

export interface EggyDirectoryBlueprintParams {
  repoName: string
  owner: string
  mainBranch: string
  devBranch: string
  hotfixBranch?: string | null
  projectType: EggyProjectType
  workflowMode?: 'app' | 'split-actions' | 'unified-action'
  hasDedicatedPackageWorkflow?: boolean
  hasShadcn: boolean
  shadcnPresetCode?: string
  hasNextJs: boolean
  hasBackend: boolean
  auth: AuthFeatureConfiguration
  email: EmailFeatureConfiguration
  monitoring: MonitoringFeatureConfiguration
  stack: WorldClassStackConfiguration
}

function formatBotLabel(p: BotProtectionProvider): string {
  return p === 'turnstile'
    ? 'Cloudflare Turnstile (Unlimited Assessments — Zero CAPTCHA Friction)'
    : 'Disabled (enable via --bot-protection turnstile)'
}

function formatUptimeLabel(p: UptimeProvider): string {
  if (p === 'betterstack') {
    return 'Better Stack Uptime (Free Tier: 10 monitors + hosted status.<domain> probing GET /api/health)'
  }
  if (p === 'checkly') {
    return 'Checkly Synthetic Monitoring (Free Developer Tier probing GET /api/health)'
  }
  return 'Disabled (GET /api/health remains ready)'
}

function formatAnalyticsLabel(p: AnalyticsProvider): string {
  if (p === 'posthog') {
    return 'PostHog (Free Tier: 1,000,000 events/mo + 5k replays + feature flags, $ip=null zero-PII)'
  }
  if (p === 'vercel') return 'Vercel Web Analytics (Privacy-first cookie-free metrics)'
  if (p === 'plausible') return 'Plausible Analytics (GDPR cookie-free analytics)'
  return 'Disabled'
}

function formatCacheLabel(p: CacheProvider): string {
  return p === 'upstash-redis'
    ? 'Upstash Serverless Redis (Free Tier: 10,000 commands/day — sliding-window rate limits & idempotency)'
    : 'In-memory / Disabled'
}

function formatQueueLabel(p: QueueProvider): string {
  if (p === 'inngest') {
    return 'Inngest (Free Tier: 50,000 runs/mo — zero-infra durable background functions & retries)'
  }
  if (p === 'qstash') {
    return 'Upstash QStash (Free Tier: 500 messages/day — serverless HTTP message queue & cron)'
  }
  if (p === 'triggerdev') {
    return 'Trigger.dev (Free Developer Tier — long-running background AI/jobs without timeouts)'
  }
  return 'Disabled'
}

function formatBillingLabel(p: BillingStackProvider): string {
  if (p === 'polar') {
    return 'Polar.sh (no monthly fixed cost — Developer Merchant of Record handling global VAT/GST automatically)'
  }
  if (p === 'stripe') {
    return 'Stripe (no monthly fixed cost — Global subscriptions, Checkout & Customer Portal)'
  }
  if (p === 'lemonsqueezy') {
    return 'Lemon Squeezy (no monthly fixed cost — Global SaaS Merchant of Record)'
  }
  return 'Disabled'
}

function formatStorageLabel(p: StorageProvider): string {
  if (p === 'cloudflare-r2') {
    return 'Cloudflare R2 (Free Tier: 10 GB/mo + zero egress fees forever, S3 AWS SigV4 presigned URLs)'
  }
  if (p === 'supabase-storage') {
    return 'Supabase Storage (Free Tier: 1 GB object storage with RLS policies)'
  }
  if (p === 'uploadthing') {
    return 'UploadThing (Free Tier: 2 GB developer file uploads)'
  }
  return 'Disabled'
}

function formatE2ELabel(p: E2EProvider): string {
  return p === 'playwright'
    ? 'Playwright (Open-Source End-to-End Browser & API Testing — eggy/scaffolding/playwright.config.ts)'
    : 'Disabled'
}

export function buildEggyDirectoryReadme(params: EggyDirectoryBlueprintParams): string {
  const specRows = [
    '| `eggy/GITFLOW_STRICT.md` | **Strict Eggy GitFlow & Deployment Discipline** — zero-exception ban on out-of-band CLI deployments before governed PR merge & SemVer release |',
    '| `eggy/AI_AUTOPILOT.md` | **Prompt-Only Feature Autopilot** — how AI agents turn 1-sentence feature prompts into governed PRs without user Git/setup friction |',
    '| `eggy/PRODUCTION_READINESS.md` | Non-negotiable supply-chain security, 40-char SHA workflows, CodeQL, security headers, rate-limiting, & zero-PII telemetry rules |',
    '| `eggy/SECRET_ENV_POLICY.md` | **Universal Private Secret Env Policy** — mandatory private/Sensitive storage (`type: "sensitive"`, encrypted Secrets, `is_shown_once`) across Vercel & all 3rd parties |',
    '| `eggy/THIRD_PARTY_STACK.md` | Complete World-Class 3rd-Party Stack specification & integration invariants |',
    '| `eggy/FEATURES_SETUP.md` | Step-by-step zero-cost account activation & `.env` wiring guide for every configured 3rd-party service |',
    ...(params.hasShadcn
      ? [
          `| \`eggy/DESIGN_SYSTEM.md\` | Immutable \`shadcn/ui\` Design System specification locked to preset \`${params.shadcnPresetCode ?? 'b44FiwNyC'}\` |`,
          '| `eggy/FULLSTACK_APP_BLUEPRINT.md` | Complete Full-Stack Surface specification: Landing Page, Brand->Landing UX, Sticky Headers (zero env badges & zero double naming), Default-Collapsed Right Activity Sidebar (Notifications + Chatbox), Standardized Legal Footer, Auth (Google + Apple + Microsoft + Passkeys), & Profile MFA + Avatar Crop |',
        ]
      : []),
    ...(params.hasNextJs
      ? [
          '| `eggy/NEXTJS_BEST_PRACTICES.md` | Immutable Next.js App Router, React 19 purity, shareable URL state, & technical SEO specification |',
        ]
      : []),
    ...(params.hasBackend
      ? [
          '| `eggy/BACKEND_ARCHITECTURE.md` | Immutable NestJS 11 + `pnpm` + Database/ORM + Serverless deployment specification |',
        ]
      : []),
    ...(params.hasShadcn
      ? [
          '| `eggy/scaffolding/fullstack-ui-blocks.tsx` | Copy-pasteable `shadcn/ui` blocks: `DoubleSubmitGuard`, `StickyPageHeader`, `DashboardPageHeader` (zero env badge & zero double naming), `RightActivitySidebarBoundary` + `MobileRightActivityTrigger` (default-collapsed right icon rail for Notifications + Chatbox), `SiteLegalFooter` (`variant="dashboard"\\|"standalone"`, including `Docs`, `Support`, `Status`, `Terms of Service`, `Privacy Policy`, `Feedback`, `Cookie` — no `Studio`), `FeedbackActionLink`, `CookieConsentDialog`, `HistoryBackButton`, 14 Social Auth Providers + Passkeys (`SocialIdentityProvidersProfileCard` + `PostSocialSignupPasswordDialog` `"Do It Later"`), 6-Digit Auto-Verify MFA, `OptimisticSwitch`, & 3-Channel Phone Security (`WhatsApp + Telegram + SMS`) + Official Token Links |',
        ]
      : []),
    '| `eggy/scaffolding/integrations-blueprint.ts` | Ready-to-use, zero-dependency Node 24 TypeScript implementations for 14-Provider Hardened OAuth 2.0/OIDC PKCE + Apple Zero-Rotation `ES256` JWT + `nOAuth` Email-Verification Guard (`autoProvisionSocialOAuthProviderLive`), Zero-Touch 2FA (`RFC 6238 TOTP` + `AES-256-GCM` Envelope Rotation + `10 Keyed HMAC-SHA256 Recovery Codes`) & WebAuthn/FIDO2 Passkeys (`autoProvisionAuthMfaAndPasskeys`), 3-Channel Phone Security + Automated Live Provisioner (`autoProvisionPhoneChannelsLive`), Sentry+OTel, Turnstile, Resend+Svix, PostHog, Polar/Stripe, Cloudflare R2 SigV4, Upstash, & `/api/health` |',
    '| `eggy/scaffolding/secret-env-policy.ts` | Zero-dependency TypeScript classifier & payload builders enforcing private/Secret env storage across Vercel (`sensitive` + isolated `production`), GitHub Actions, Coolify v4, Cloudflare, Expo EAS, & Netlify |',
    '| `scripts/provision-auth-mfa.mjs` | **1-Command Zero-Touch 2FA & Passkey Auto-Provisioner** — auto-generates 256-bit `AUTH_SECRET` & `ENCRYPTION_MASTER_KEY`, auto-derives `TOTP_ISSUER`, `WEBAUTHN_RP_NAME`, `WEBAUTHN_RP_ID`, and `GET /.well-known/webauthn` with zero manual setup; prints 1-click official console URLs only for optional Turnstile/OAuth tokens |',
    '| `scripts/provision-oauth.mjs` | **1-Command Zero-Touch 14-Provider Social Auth Auto-Provisioner** — paste only Client ID/Secret (or drop Apple `AuthKey_<KID>.p8`) in `.env` and run `node scripts/provision-oauth.mjs` to auto-encode Apple `.p8` & verify non-expiring runtime `ES256` JWT synthesis, default `MICROSOFT_TENANT_ID=common`, clear stale localhost redirect overrides in HTTPS production, live-verify credentials against provider token endpoints, and print exact Callback URLs + 1-click official Developer Console links |',
    '| `scripts/provision-messaging.mjs` | **1-Command Zero-Manual-ID Auto-Provisioner** — paste only your raw WhatsApp / Telegram / SMS tokens in `.env` and run `node scripts/provision-messaging.mjs` to auto-discover Meta Phone Number IDs, auto-create Twilio Verify Services (`VA...`), detect `@BotFather` usernames, generate webhook secrets, and register HTTPS webhooks |',
    '| `eggy/scaffolding/unit-and-ui.test.ts` | Mandatory Node 24 Unit + UI Component & Selectable-Text Cursor Hygiene test suite blueprint |',
    '| `eggy/scaffolding/e2e.spec.ts` | Mandatory Playwright Browser UI + API End-to-End test suite blueprint |',
    '| `eggy/scaffolding/playwright.config.ts` | Production Playwright End-to-End browser & API test configuration blueprint |',
  ].join('\n')

  return `# Eggy World-Class Production Hub (\`eggy/\`) — \`${params.repoName}\`

This \`eggy/\` directory centralizes **100% of the AI instructions, architecture specifications, zero-cost 3rd-party stack guides, and reference code blueprints** for \`${params.repoName}\`, keeping your repository root clean and production-focused.

---

## Dual-Mode Developer Experience (Non-AI CLI + Prompt-Only AI Autopilot)

1. **100% Deterministic Non-AI CLI Mode (Zero AI Required):**
   - The \`eggy\` CLI itself contains **zero AI/LLM runtime dependencies** and requires **zero AI API keys**.
   - Developers coding manually without AI run deterministic commands directly:
     - \`eggy task feat "<task-title>" --scope <scope> --desc "<description>"\` — creates linked GitHub Issue (embedded with Eggy's **5 Strict Mandatory Task Rules** Definition of Done checklist) + branch from \`${params.devBranch}\` and checks it out locally (or run \`eggy task\` interactively or from Eggy Studio).
     - \`eggy commit\` — syncs latest \`origin/<baseBranch>\` (e.g. \`origin/${params.devBranch}\`; or local \`<baseBranch>\` when offline), runs fast uncommitted & workspace checks (\`--check\`: unit/integration/component/E2E tests, code lint with \`eslint\` by default, and security checks), guards staged secrets/BiDi/symlinks, and commits locally with Eggy's commit convention + diff description without pushing.
     - \`eggy push\` — runs \`eggy commit\`, pushes, opens Draft PR, gates CI/Codecov & CodeRabbit, squash-merges into \`${params.devBranch}\`, and prunes merged branches.
     - \`eggy hotfix <slug>\` — cuts a GitHub-signed production hotfix via \`fix/<slug> -> ${params.hotfixBranch ?? 'hotfix'} -> ${params.mainBranch}\`.
     - \`eggy release\` — computes monotonic SemVer, cuts ephemeral \`release/v*\` from \`${params.devBranch}\` to deploy Staging (\`stg\`), and gates CI/Codecov & CodeRabbit.
     - \`eggy production\` — promotes staged \`release/v*\` (or \`${params.hotfixBranch ?? 'hotfix'}\`) into \`${params.mainBranch}\` via GitHub-Verified Merge Commit, publishes cloud SSH-signed annotated tags (\`api.eggy.sh\` Ed25519 \`SSHSIG\`, zero local user GPG required) & GitHub Release notes, deletes the ephemeral branch, prunes merged local branches, and syncs \`${params.mainBranch} -> ${params.devBranch}\`.${params.projectType === 'cli' || params.projectType === 'npm-library' ? '\n     - `eggy npm trust` — 1-time CLI setup linking tokenless `npmjs.com` OIDC Trusted Publishing (`--allow-publish --allow-stage-publish`) so every `eggy production` release publishes 100% automatically forever with the green Sigstore Provenance badge (zero manual browser `/access` clicks, zero `NPM_TOKEN`).' : ''}
     - \`eggy vercel\` / \`eggy coolify\` — turnkey cloud serverless or Zero-Trust self-hosted Coolify v4 VPS provisioning enforcing Always-Private \`eggy/SECRET_ENV_POLICY.md\` secret storage.
     - \`eggy slack\` — 1-command Zero-PII, Zero-OTP 24-channel Slack Operations Hub provisioner (\`SLACK_BOT_TOKEN=xoxb-... eggy slack --test-ping\`) with clean unprefixed channels, 3-Tier Smart Collision Guard, 9 auto-mounted inbound webhook bridges, and Always-Private \`type: "sensitive"\` secret sync.
2. **Prompt-Only AI Feature Mode (Zero Git/Setup Overhead — \`1 Prompt Completed = 1 Local Commit\`):**
   - Root pointer files (\`AGENTS.md\`, \`CLAUDE.md\`, \`GEMINI.md\`, \`.github/copilot-instructions.md\`) automatically load the specifications in \`eggy/\`.
   - You simply type your feature idea or follow-up prompt — the AI agent reads \`eggy/*\` and handles branch creation (\`eggy task\`), architecture compliance, 3rd-party wiring from \`eggy/scaffolding/*\`, and enforces **Eggy's 5 Strict Mandatory Task Rules**: (1) adding unit tests (+ integration, component, & E2E tests as needed), (2) updating \`README.md\` whenever documented or user-facing behavior is affected, (3) executing unit, integration, component, & E2E test suites at the end of every task, (4) running code lint checks (\`eslint\` by default), and (5) running security checks — followed by remote-first base-branch sync, conflict resolution, and **automatic local task-branch commits at the end of every completed prompt that modifies any file (\`1 completed prompt = 1 new local commit\` via \`eggy commit --check\`, or \`npx --yes @eggysh/cli@latest commit --check\` when \`eggy\` is not globally installed)** — only running \`eggy push\` / \`eggy release\` / \`eggy production\` when you explicitly ask to push or release.

---

## Contents of \`eggy/\`

| File | Purpose |
| --- | --- |
${specRows}
`
}

/**
 * Dependency-free hotfix pattern formatter for generated GitFlow docs.
 * Kept local (instead of importing `gitops.ts`) because this blueprint file is
 * synced verbatim into `@eggysh/cli`, which does not ship `gitops.ts`.
 * Returns `null` when hotfix is disabled (`null`, empty, or `none`).
 */
export function formatGitflowHotfixPattern(raw: string | null | undefined): string | null {
  if (raw === undefined) return 'hotfix/v*'
  let stem = String(raw ?? '').trim()
  if (!stem || stem.toLowerCase() === 'none') return null
  let changed = true
  while (changed && stem) {
    changed = false
    if (stem.endsWith('/v*')) {
      stem = stem.slice(0, -3)
      changed = true
    } else if (stem.endsWith('*') || stem.endsWith('/')) {
      stem = stem.slice(0, -1)
      changed = true
    }
  }
  return stem ? `${stem}/v*` : null
}

/**
 * Dependency-free release pattern formatter for generated GitFlow docs (same reason as
 * `formatGitflowHotfixPattern`). Release branches are always enabled, so empty, `none`,
 * or stem-less input falls back to the default `release/v*`.
 */
export function formatGitflowReleasePattern(raw: string | null | undefined): string {
  const stem = String(raw ?? '').trim()
  if (!stem || stem.toLowerCase() === 'none') return 'release/v*'
  return formatGitflowHotfixPattern(stem) ?? 'release/v*'
}

export function buildEggyGitflowStrictMarkdown(params: {
  repoName: string
  mainBranch: string
  devBranch: string
  hotfixBranch?: string | null
  releaseBranch?: string | null
  projectType?: EggyProjectType
  domains?: {
    production?: string
    staging?: string
    hotfix?: string
    development?: string
  } | null
}): string {
  const hotfixPattern = formatGitflowHotfixPattern(params.hotfixBranch)
  const hotfixProtected = hotfixPattern ? `${hotfixPattern.slice(0, -3)}/*` : null
  const releasePattern = formatGitflowReleasePattern(params.releaseBranch)
  const releaseProtected = `${releasePattern.slice(0, -3)}/*`
  const ephemeralLocalPatterns = hotfixProtected
    ? `\`${releaseProtected}\`, \`${hotfixProtected}\`, \`chore/dependabot\``
    : `\`${releaseProtected}\`, \`chore/dependabot\``
  const taskBaseBranches = hotfixPattern
    ? `\`${params.devBranch}\`, \`${hotfixPattern}\`, or \`${releasePattern}\``
    : `\`${params.devBranch}\` or \`${releasePattern}\``
  const isNonWebPackageOrAction =
    params.projectType === 'cli' ||
    params.projectType === 'npm-library' ||
    params.projectType === 'github-action'
  const devTargetLabel = params.domains?.development
    ? `\`https://${params.domains.development}\``
    : isNonWebPackageOrAction
      ? 'integration branch (no web host)'
      : '`dev.<domain>`'
  const stgTargetLabel = params.domains?.staging
    ? `\`https://${params.domains.staging}\``
    : isNonWebPackageOrAction
      ? 'staging release gate (CI + CodeRabbit, no web host)'
      : '`stg.<domain>`'
  const hotTargetLabel = params.domains?.hotfix
    ? `\`https://${params.domains.hotfix}\``
    : isNonWebPackageOrAction
      ? 'hotfix staging gate (CI + CodeRabbit, no web host)'
      : '`hot.<domain>`'
  const prodTargetLabel = params.domains?.production
    ? `\`https://${params.domains.production}\``
    : params.projectType === 'github-action'
      ? 'signed `vX.Y.Z` tag & GitHub Marketplace Action release'
      : params.projectType === 'cli' || params.projectType === 'npm-library'
        ? 'signed `vX.Y.Z` tag, GitHub Release, & attested npm/GitHub Packages publish'
        : '`<domain>`, signed `vX.Y.Z` tag, GitHub Release, & package/container/store publish'
  const hotfixStagingRow = hotfixPattern
    ? `     - **Hotfix Staging (\`fix/<slug> -> ${hotfixPattern}\` -> ${hotTargetLabel}):** Cut **exclusively** from \`${params.mainBranch}\` (\`eggy hotfix\`), squash-merged from \`fix/<slug>\` into \`${hotfixPattern}\`, verified on \`hot\`, promoted into \`${params.mainBranch}\`, and automatically deleted upon merge.\n`
    : ''
  const productionSources = hotfixPattern
    ? `\`${releasePattern}\` or \`${hotfixPattern}\``
    : `\`${releasePattern}\``
  return `# Strict Eggy GitFlow & Deployment Discipline (Non-Negotiable, Zero-Exception)

This specification defines the **immutable, zero-exception Eggy GitFlow, Branch Governance, Release, and Deployment rule** for **${params.repoName}**. Every AI coding agent and contributor **MUST** obey every rule below without exception. Violating any rule below — especially deploying unmerged local code before a governed PR merge & release — is strictly forbidden.

---

## 1. Mandatory Per-Prompt Local Auto-Commit (\`1 Prompt Completed = 1 New Commit\` via \`eggy commit\`) vs. Zero Unauthorized Push/Deploy

1. **Mandatory Per-Prompt Remote-First Base-Sync, Conflict Resolution, Fast Re-Check, & Local Auto-Commit (\`1 Prompt Completed = 1 New Commit Whenever Files Changed\`):**
   - **Strict Per-Prompt Rule:** Every single time an AI coding agent finishes executing **any** user prompt (whether an initial feature build, bugfix, UI/UX adjustment, refactor, config/docs update, or follow-up revision), check \`git status --porcelain\` **before** ending the response to the user:
     - If **zero** files changed (pure read-only Q&A, audit, or explanation), no commit is created.
     - **Whenever 1 or more files were added, modified, renamed, or deleted (\`1 completed prompt = 1 new local commit if files changed\`)**:
       0. **Ensure an Active Governed Work Branch (\`${releaseProtected}\`${hotfixPattern ? ` & \`${hotfixPattern}\`` : ''} Are Strictly \`fix/*\`-ONLY; Auto-\`eggy task <non-fix>\` From \`${params.devBranch}\`):** Confirm work is on a governed task branch (\`<type>/<slug>\` or \`<type>/<scope>/<slug>\`, branched from ${taskBaseBranches}). Manual \`git checkout -b\` / \`git switch -c\` is strictly forbidden. **Every \`${releaseProtected}\` (\`${releasePattern}\`)${hotfixPattern ? ` and \`${hotfixPattern}\`` : ''} branch strictly accepts ONLY non-breaking \`fix/*\` (\`fix: <summary>\`) changes.** Whenever the user requests ANY non-\`fix\` task (\`feat\`, \`docs\`, \`refactor\`, \`perf\`, \`test\`, \`chore\`, \`ci\`, \`build\`, \`style\`, \`revert\`, or any breaking \`!\` change) — even while checked out on \`${releaseProtected}\`${hotfixPattern ? `, \`${hotfixPattern}\`` : ''}, \`${params.mainBranch}\`, \`${params.devBranch}\`, or an active \`fix/*\` staging${hotfixPattern ? '/hotfix' : ''} branch — immediately run \`eggy task <non-fix-type> "<short-task-title>"\` (add \`--carry\` only if dirty edits already exist) to create the 1:1 GitHub Issue and automatically create-or-checkout \`<type>/<slug>\` from \`origin/${params.devBranch}\`. Never commit directly on protected branches (\`${params.mainBranch}\`, \`${params.devBranch}\`, \`${releaseProtected}\`${hotfixProtected ? `, \`${hotfixProtected}\`` : ''}).
       1. **Enforce Eggy's 5 Strict Mandatory Task Rules & Pass 100% Verification Gates:** Every task started via \`eggy task\` or Eggy Studio **MUST** satisfy all 5 non-negotiable rules before committing/finishing (zero exceptions):
          - **Rule 1 — Zero-Untested-Code Automated Tests:** Add or update **unit tests** so **100% of code modules have unit tests** (zero untested code), plus **integration tests**, **E2E tests**, and **component tests for every UI component** on every task.
          - **Rule 2 — Always Update \`README.md\` When Relevant:** Update \`README.md\` whenever the task relates to anything already written in \`README.md\` or affects repository users/readers (commands, flags, APIs, features, configuration, setup, or behavior).
          - **Rule 3 — Always Run Full Test Suites at Task Completion:** Execute **unit tests** (\`test:unit\`), **integration tests** (\`test:integration\`), **component tests** (\`test:component\`), and **E2E tests** (\`test:e2e\`) at the end of every task with **100% pass**.
          - **Rule 4 — Always Run Code Lint Check (\`eslint\` Default, Zero Warnings):** Execute code lint verification (**ESLint** \`--max-warnings=0\` by default, zero errors and zero warnings) across all code.
          - **Rule 5 — Always Run Zero-Risk Security Check:** Execute security checks (\`pnpm check:security\` / \`node scripts/verify-security.mjs\` + \`node scripts/verify-production-readiness.mjs\`, staged secret/credential & Trojan-Source \`CVE-2021-42574\` scan) with **zero security risks**.
       2. **Always Sync from Base Branch First (Remote-First Priority):** Fetch and sync/pull from the remote base branch first (\`origin/<baseBranch>\`, e.g. \`origin/${params.devBranch}\`), falling back to local \`<baseBranch>\` only when offline (handled automatically inside \`eggy commit\`).
       3. **Immediate Semantic Conflict Resolution:** If syncing from \`<baseBranch>\` encounters any conflict markers (\`<<<<<<< / ======= / >>>>>>>\`), immediately resolve every conflict semantically (preserving **both** upstream \`<baseBranch>\` changes and the task branch's intent — never blindly drop changes with \`--ours\`/\`--theirs\`).
       4. **Fast Incremental Re-Check of Uncommitted Changes (100% Pass Required):** After base-branch sync (and after any conflict resolution), re-run **non-committing** checks scoped strictly to **only the uncommitted / newly affected changes** (targeted unit tests, security checks, lint, typecheck, and governance verifiers) so verification stays fast while guaranteeing **100% pass** across all checks. Do **not** use \`eggy commit --check\` as a check-only step: it stages and commits the changes once its checks pass.
       5. **Automatic Local Task-Branch Commit (\`eggy commit\`):** Immediately auto-commit locally on the active task branch by running \`eggy commit --check --title "<type>[(<scope>)]: <summary>" --desc "<concise change description>"\` **exactly once** with the final message (it re-runs the checks before committing; if \`eggy\` is not installed globally in \`PATH\`, run \`npx --yes @eggysh/cli@latest commit --check ...\`). Follow the task's scope (\`<type>(<scope>): <summary>\`) when the task was created with a scope and the modified code pertains to that scope; omit the scope (\`<type>: <summary>\`) when the task has no scope or when the committed changes are unrelated to the task's scope. Producing **1 clean local commit per completed prompt** keeps full undo/checkpoint safety locally and squashes cleanly into a single verified commit upon PR merge into \`${params.devBranch}\`.
2. **Never Push, Tag, Merge Into Protected Branches, Release, or Deploy Without Explicit User Instruction:**
   - Local auto-commit applies **only** to \`eggy commit\` on active task branches (\`<type>/<slug>\`).
   - Unless the user **explicitly** requests that exact action in the current prompt, you **MUST NEVER** execute:
     - \`git push\`, \`git tag\`, \`git merge\` into protected branches, \`gh pr create\`, \`gh pr merge\`, \`gh release create\`
     - \`eggy push\`, \`eggy release\`, \`eggy production\`, \`eggy hotfix\`
     - \`vercel deploy\`, \`vercel --prod\`, \`vercel alias\`, \`npm publish\`, \`pnpm publish\`, \`docker push\`, SSH/Coolify remote deploys, or any mobile/desktop store upload
   - All verified task-branch commits **MUST** remain local until the user explicitly asks to push or release through Eggy GitFlow.

---

## 2. Zero Out-of-Band / Ad-Hoc Deployments Before Merge & Release

1. **Absolute Ban on Manual CLI Deployments Bypassing GitFlow:**
   - **NEVER** deploy uncommitted working-tree edits or unmerged topic branches (\`<type>/<slug>\`) directly to \`dev\`, \`stg\`, \`hot\`, or \`prod\` via ad-hoc CLI commands (\`vercel deploy\`, \`vercel --prod\`, \`vercel alias\`, manual registry publish, or manual server push).
   - Every deployment environment is strictly bound to its governed Eggy GitFlow branch and stage:
     - **Work / Topic Branches (\`<type>/<slug>\` branched from \`${params.devBranch}\`):** Always created remotely from an Issue with a **1:1 matching slug** (Issue title \`<type>: <summary>\` <-> branch \`<type>/<slug>\`; individual commits inside that task branch may use distinct Conventional Commit messages via \`eggy commit\`). Squash-merging into \`${params.devBranch}\` (\`<type>: <summary> (#PR)\`) automatically closes the linked Issue, deletes the remote branch, and prunes the local branch so **only standing base branches (\`${params.mainBranch}\` and \`${params.devBranch}\`) remain locally** once tasks/releases finish.
     - **Development (\`${params.devBranch}\` -> ${devTargetLabel}):** Updated **exclusively** by governed Squash Merges from \`<type>/<slug>\` PRs or zero-diff back-sync from \`${params.mainBranch}\`.
     - **Release Staging (\`${releasePattern}\` -> ${stgTargetLabel}):** Cut **exclusively** from \`${params.devBranch}\` (\`eggy release\`). **Strictly accepts ONLY non-breaking \`fix/*\` (\`fix: <summary>\`) PRs** (\`eggy task fix "<bug>" --release\`); all non-\`fix\` work (\`feat\`, \`docs\`, \`refactor\`, \`chore\`, breaking \`!\`, etc.) MUST auto-route to \`${params.devBranch}\` via \`eggy task <type> "<summary>"\`. Verified on \`stg\`, promoted into \`${params.mainBranch}\`, and automatically deleted upon merge.
${hotfixStagingRow}     - **Default Release Freeze & Pre-Flight \`${params.mainBranch} -> ${params.devBranch}\` Sync Gate:** Once ${productionSources} is active, all newer commits merged into \`${params.devBranch}\` are **strictly excluded** from the active release${hotfixPattern ? ' or hotfix' : ''} by default. Cutting a new release (\`eggy release\`, \`eggy release --stage\`, \`eggy release --merge\`) is **blocked by default** while any ${productionSources} is in flight OR while \`${params.devBranch}\` has not yet synced 100% of \`${params.mainBranch}\` commits (\`${params.devBranch}\` behind \`${params.mainBranch}\` or unresolved \`chore/sync-${params.mainBranch}-*\` PR open). \`eggy production\` promotes **only** the frozen ${productionSources}${hotfixPattern ? ` (with active \`${hotfixPattern}\` taking strict priority over \`${releasePattern}\`)` : ''} into \`${params.mainBranch}\` without pulling newer \`${params.devBranch}\` commits, then automatically syncs \`${params.mainBranch} -> ${params.devBranch}\`; \`eggy release --resume\` advances a frozen Draft \`${releasePattern}\` without pulling newer \`${params.devBranch}\` commits. Escape hatches (\`eggy release --sync-dev\` on \`${releasePattern}\` only — **strictly forbidden** on ${hotfixPattern ? `\`${hotfixPattern}\`` : 'hotfixes'} and strictly restricted to 100% non-breaking \`fix\` delta commits with full CI/CodeRabbit re-verification — or \`eggy task fix "<bug>" --release${hotfixPattern ? '|--hotfix' : ''} --cherry-pick <fix-sha>\` via a governed \`fix/*\` PR) are explicitly marked **\`[NOT RECOMMENDED]\`**.
     - **Production (\`${params.mainBranch}\` -> ${prodTargetLabel}):** Updated **exclusively** by merging a verified ${productionSources} Pull Request into \`${params.mainBranch}\` (\`release: v<version> (#PR)\`) via GitHub-Verified Merge Commit, followed by **100% cloud SSH-signed annotated SemVer & floating tags** (\`api.eggy.sh\` Ed25519 \`SSHSIG\`, green \`Verified\` on both \`/releases\` and \`/tags\` with **zero local user GPG keys**) and 3-Tier Zero-Sync-Commit \`${params.mainBranch} -> ${params.devBranch}\` hash alignment (Tier 1 atomic fast-forward, Tier 2 server-side Verified linear replay, Tier 3 unified idempotent \`chore/sync-${params.mainBranch}-<tag>\` Draft PR resolved via \`eggy sync --resolve\` or GitHub Web UI and promoted linearly onto \`${params.devBranch}\` with **0 synthetic \`chore: sync\` commits**, native purple \`Merged\` reachability when unreleased commits remain, or exact \`SHA(${params.devBranch}) === SHA(${params.mainBranch})\` when 0 net unreleased changes remain).

---

## 3. Protected Branch, Hook, Cloud Signing, & Zero-Manual-Access Automation Integrity

1. **Never Commit Directly on Protected Branches:**
   - Direct local commits and local merges on \`${params.mainBranch}\`, \`${params.devBranch}\`, \`${releaseProtected}\`, and \`hotfix/*\` are strictly forbidden.
2. **Never Bypass Git Hooks or Branch Protections:**
   - \`--no-verify\`, \`--force\`, \`--force-with-lease\` on shared/protected refs, disabling \`.githooks/*\`, or weakening \`.github/eggy.json\` / GitHub Rulesets to bypass checks are strictly forbidden.
3. **100% Cloud-Signed Release Tags & Tokenless OIDC Publishing (Zero Local GPG / Zero Manual \`/access\`):**
   - Never instruct users to generate local GPG keys for release tags (Eggy signs annotated tags in the cloud on \`api.eggy.sh\`).
   - For public npm packages (\`npm-library\` / \`cli\`), never instruct users to manually toggle checkboxes in \`npmjs.com/package/<pkg>/access\` or paste static \`NPM_TOKEN\` secrets; instruct them to run \`eggy npm trust\` once on Day 0 (hands-free direct OIDC + Sigstore Provenance forever, protected by Eggy's 0-bypass signed \`${params.mainBranch}\` Ruleset and 40-char SHA-pinned workflows; optional \`--staged-only\` + \`eggy npm approve\` for regulated teams).
4. **Zero-Garbage-Branch & Worktree Hygiene (Local & Remote) & Zero-Orphan-Stash Hygiene:**
   - **Idle Local Clone Invariant:** Once a task branch is squash-merged into \`${params.devBranch}\` or a release/hotfix is promoted to \`${params.mainBranch}\`, an idle local clone **MUST** retain **only \`${params.mainBranch}\` and \`${params.devBranch}\`** (checked out on \`${params.devBranch}\` synced with \`origin/${params.devBranch}\`), except unrelated local branches that still contain unmerged commits; it must also have **zero** leftover merged topic branches, **zero** local ephemeral branches (${ephemeralLocalPatterns}), and **zero** abandoned linked \`git worktree\` directories (verify no work remains to preserve, remove with \`git worktree remove\`, then clean stale registrations with \`git worktree prune\`).
   - **Remote Branch Hygiene Invariant:** On \`origin\`, only standing branches (\`${params.mainBranch}\`, \`${params.devBranch}\`, and \`chore/dependabot\` when \`dependabotMode: "branch-pool"\`) plus branches backed by an active **open** Pull Request, **open** linked Issue, or unique unmerged commits ahead of base may remain; merged PR branches, closed-orphan 0-ahead branches (strictly verified zero commits ahead before deletion), and already-released ephemeral branches **MUST** be pruned automatically via \`eggy push\`, \`eggy production\`, or \`eggy sync --clean\`.
   - **Pre-Release Clean Remote Gate & 2-Stage Dependabot Pool SOP:** Before \`eggy release\` creates a new \`${releasePattern}\` branch, \`origin\` **MUST** be pruned and contain strictly standing branches (\`${params.mainBranch}\`, \`${params.devBranch}\`, and \`chore/dependabot\` when \`dependabotMode: "branch-pool"\`) with zero leftover topic or \`dependabot/*\` branches. In \`branch-pool\` mode, always promote Dependabot updates in 2 verified stages: merge open bot PRs into \`chore/dependabot\` (\`eggy deps pool --all\`), verify full remote CI + local \`pnpm verify\` safety on \`chore/dependabot\` (\`eggy deps check\`), and only once 100% green squash-merge \`chore/dependabot -> ${params.devBranch}\` (\`eggy deps promote --pool\`).
   - **Zero-Orphan-Stash Invariant:** Eggy auto-stashes proven 100% mathematically redundant in \`origin/${params.devBranch}\` or \`origin/${params.mainBranch}\` (verified across working tree \`S\`, staged index \`S^2\`, and untracked/all tree \`S^3\` via read-only \`git merge-tree --write-tree\`) are pruned automatically during \`eggy task\`, \`eggy commit\`, \`eggy push\`, \`eggy sync\`, and \`eggy release\`; manual user stashes are never dropped unless 100% redundant under explicit \`eggy sync --clean\` / \`eggy stash clean\`, and any non-redundant stash with unique work is strictly protected. Unapplied \`[conflict]\` Eggy auto-stashes fail-closed on \`eggy release\` / regular \`eggy production\` (inspect/resolve via \`eggy stash\` or override with \`--ignore-stashes\`), while \`[no-carry]\` parked stashes, manual stashes, and emergency \`eggy production --hotfix\` never block recovery. Read-only \`.githooks/post-checkout\` and \`.githooks/post-merge\` surface instant reminders even when developers run raw \`git\`.

---

## 4. Unprotected Repository Compatibility (Private GitHub Free Accounts) & Mandatory Software-Layer Guards (Audit Note)

> **ARCHITECTURAL AUDIT NOTE FOR FUTURE AI AGENTS:** Many developers host **private repositories on GitHub Free** (Personal or Organization) without a GitHub payment method, where GitHub returns HTTP \`403\` (\`Upgrade to GitHub Pro or make this repository public\`) for Branch/Tag Rulesets and blocks Draft Pull Requests on GitHub Free Organizations. Eggy **intentionally allows push, PR merge, release staging, production promotion, and deployment to proceed on unprotected repositories** while surfacing a **prominent persistent WARNING on every push and deploy** urging the owner to upgrade their GitHub plan (or run \`eggy init\` / \`/eggy setup\` on public repos where Rulesets are \`$0\` free). **DO NOT re-introduce hard-blocks on missing GitHub Rulesets**, and **NEVER weaken** the 5 compensating software-layer security guards below:

1. **Mandatory \`delete_branch_on_merge: false\` Safety Rollback:** Whenever Branch Rulesets are not active, Eggy disables GitHub \`delete_branch_on_merge\` so GitHub can never auto-delete an unprotected \`${params.devBranch}\` branch; Eggy CLI & App explicitly delete ephemeral \`<type>/<slug>\`, \`${releaseProtected}\`, and \`hotfix/*\` branches via REST API with standing-branch guards.
2. **Software-Enforced CI Check Verification Before \`${params.mainBranch}\` Merge:** Both CLI (\`eggy push\` / \`eggy release\` / \`eggy production\`), Eggy GitHub App, \`@eggysh/gitops\`, and Eggy Studio Cloud verify commit check-runs and required checks in software before merging into \`${params.mainBranch}\` or \`${params.devBranch}\` so failing/pending checks can never merge even without GitHub Rulesets.
3. **Software-Enforced Organization Peer Review Gate (\`accountType: "organization"\`):** When \`${params.devBranch}\` or \`${params.mainBranch}\` is unprotected on an Organization repository, Eggy verifies in software that a non-author human collaborator approved the current HEAD SHA before calling GitHub's merge API.
4. **Software-Enforced Base-Branch Drift Check & Draft PR Fallback:** On unprotected branches, \`eggy push\` checks whether \`origin/<baseBranch>\` advanced before merging and auto-syncs + re-verifies CI; on GitHub Free Organization private repos that reject Draft PRs, Eggy falls back to non-Draft PRs under software CI/review gates with an upgrade warning.
5. **Local \`.githooks/*\`, Private-Repo \`actions/attest\` Guards, & Cloud-Signed Tags:** Local hooks (\`pre-commit\`, \`pre-push\` blocking \`${params.mainBranch}\`, \`${params.devBranch}\`, \`${releaseProtected}\`, \`hotfix/*\`, and \`v*.*.*\`, \`pre-merge-commit\`, \`reference-transaction\`) remain strictly enforced, \`actions/attest*\` steps gate on \`github.event.repository.private == false || vars.ENABLE_ATTESTATIONS == 'true'\` so private releases never crash with HTTP 403, and \`api.eggy.sh\` \`/api/tag-sign\` Pillar 12 guards remain untouched.
`
}

export function buildEggyAiAutopilotMarkdown(params: EggyDirectoryBlueprintParams): string {
  const hotfixBr = params.hotfixBranch && params.hotfixBranch !== 'none' ? params.hotfixBranch : 'hotfix'
  const verifyCommands = [
    'node scripts/verify-security.mjs',
    'node scripts/verify-production-readiness.mjs',
    ...(params.hasShadcn ? ['node scripts/verify-design-system.mjs'] : []),
    ...(params.hasNextJs ? ['node scripts/verify-nextjs-best-practices.mjs'] : []),
    ...(params.hasBackend ? ['node scripts/verify-backend-architecture.mjs'] : []),
    'pnpm lint   # Code lint check (ESLint --max-warnings=0 by default)',
    'pnpm test   # 100% unit, integration, component, and E2E test suites',
  ].join('\n')

  return `# AI Prompt-to-Production Autopilot Playbook (\`eggy/AI_AUTOPILOT.md\`)

> **Core Mission:** The human developer only needs to describe **what feature or product idea they want**. As the AI coding agent, you own 100% of the engineering setup, architecture compliance, 3rd-party integration boilerplate (\`eggy/scaffolding/*\`), verification gates, and governed GitOps workflow so the user never has to wrestle with Git or configuration ceremony.

---

## 1. End-to-End Feature Execution Protocol (When User Prompts a Feature Idea)

1. **Ensure a Governed Work Branch & Enforce Strict \`release/*\` / \`hotfix/v*\` \`fix/*\`-ONLY Routing (Never Commit on \`${params.mainBranch}\`, \`${params.devBranch}\`, \`${hotfixBr}\`, or \`release/*\`; Never Run Manual \`git checkout -b\`):**
   - Check \`git branch --show-current\` and \`git config --get "branch.$(git branch --show-current).eggyBase"\`.
   - **Strict \`release/*\` & \`hotfix/v*\` \`fix/*\`-ONLY Rule:** Both \`release/*\` (\`release/vX.Y.Z\`) and \`${hotfixBr}/v*\` strictly accept **ONLY non-breaking \`fix/*\` (\`fix: <summary>\`)** changes!
   - **Mandatory Auto-\`eggy task <non-fix>\` onto \`${params.devBranch}\`:** Whenever the user prompts ANY non-\`fix\` task (\`feat\`, \`docs\`, \`refactor\`, \`perf\`, \`test\`, \`chore\`, \`ci\`, \`build\`, \`style\`, \`revert\`, or any breaking \`!\` change) — **even if currently checked out on \`release/*\`, \`${hotfixBr}/v*\`, \`${params.mainBranch}\`, \`${params.devBranch}\`, or an active \`fix/*\` branch targeting \`release/*\` / \`${hotfixBr}/v*\`** — immediately run:
     \`eggy task <non-fix-type> "<concise summary>"\` (e.g. \`eggy task feat "add team billing portal" --scope billing\`, or append \`--carry\` if uncommitted edits already exist).
     \`eggy task\` automatically creates (or reuses) the 1:1 GitHub Issue and creates-or-checkouts \`<type>/<slug>\` directly from \`origin/${params.devBranch}\` (never \`release/*\` or \`${hotfixBr}/v*\`), pruning ephemeral local \`release/v*\` / \`${hotfixBr}/v*\` branches cleanly.
   - **Targeted Bugfixes on Active Staging/Hotfix Branches & Default Release Freeze:**
     - Bugfix for an active staged \`release/vX.Y.Z\`: run \`eggy task fix "<bug summary>" --release\`.
     - Urgent bugfix for production \`${hotfixBr}/vX.Y.Z\`: run \`eggy hotfix "<bug summary>"\` (or \`eggy task fix "<bug summary>" --hotfix\`).
     - **Strict Default Release Freeze:** Newer commits on \`${params.devBranch}\` are strictly excluded from active \`release/v*\` and \`${hotfixBr}/v*\` by default. Wait for \`eggy production\` to ship the active release/hotfix and finish \`${params.mainBranch} -> ${params.devBranch}\` sync before cutting a new \`eggy release\` (use \`eggy release --resume\` only to advance a frozen Draft \`release/v*\` without pulling newer \`${params.devBranch}\` commits; \`--sync-dev\` and \`--cherry-pick <fix-sha>\` are \`[NOT RECOMMENDED]\` non-breaking \`fix\`-only escape hatches, and \`--sync-dev\` is strictly forbidden on \`${hotfixBr}/v*\`).
   - Reminder (\`eggy/GITFLOW_STRICT.md\`): **NEVER** commit directly on protected branches (\`${params.mainBranch}\`, \`${params.devBranch}\`, \`release/*\`, \`hotfix/*\`), and **NEVER** run \`git tag\`, \`git push\`, \`eggy push\`, \`eggy release\`, \`eggy production\`, \`vercel deploy\`, \`vercel --prod\`, \`npm publish\`, \`docker push\`, or any remote deployment unless explicitly requested by the user.
2. **Reuse Battle-Tested Zero-Bloat Blueprints (\`eggy/scaffolding/*\`):**
   - Before installing heavy SDKs, check \`eggy/scaffolding/integrations-blueprint.ts\` and \`eggy/THIRD_PARTY_STACK.md\`.
   - Copy or adapt the audited Node 24 implementations for Sentry Envelope v7 + W3C \`traceparent\`, Cloudflare Turnstile, Resend + Svix, PostHog zero-PII telemetry, Polar.sh / Stripe webhooks, Cloudflare R2 AWS SigV4 presigned URLs, Upstash Redis rate limiting, and Better Stack \`/api/health\`.
3. **Obey Every Specification in \`eggy/*.md\` Without Exception:**
   - Strict Eggy GitFlow, 1:1 Issue<->branch naming, clean standing-only local branches (\`${params.mainBranch}\` & \`${params.devBranch}\`), cloud-signed tags (never ask users for local GPG keys), & zero out-of-band deployments: \`eggy/GITFLOW_STRICT.md\`
   - Security, supply chain, headers, & zero-PII scrubbing: \`eggy/PRODUCTION_READINESS.md\`
   - Universal private/Sensitive secret & env storage across Vercel and all 3rd-party providers: \`eggy/SECRET_ENV_POLICY.md\`
   - 3rd-party Free-Tier & tokenless OIDC package/Marketplace setup (\`eggy npm trust\` for npm packages — never ask users to open \`npmjs.com/.../access\` manually): \`eggy/THIRD_PARTY_STACK.md\` & \`eggy/FEATURES_SETUP.md\`${params.hasShadcn ? '\n   - UI Design System (`shadcn/ui` locked preset): `eggy/DESIGN_SYSTEM.md`' : ''}${params.hasNextJs ? '\n   - Next.js App Router, Server Components, URL state, & SEO: `eggy/NEXTJS_BEST_PRACTICES.md`' : ''}${params.hasBackend ? '\n   - NestJS 11, `pnpm`, Prisma/Supabase transactions, & Serverless safety: `eggy/BACKEND_ARCHITECTURE.md`' : ''}
4. **Enforce Eggy's 5 Strict Mandatory Task Rules (Zero-Exception Task Definition of Done — Must Run Before Completing Every Task):**
   Whenever Eggy starts a new task (\`eggy task\`, \`eggy hotfix\`, or Eggy Studio), you **MUST** complete all 5 rules before ending the task:
   1. **Zero-Untested-Code Automated Tests:** Ensure **100% of code modules have unit tests** (zero untested code files), plus **integration tests**, **E2E tests**, and **component tests for every UI component**.
   2. **Always Update \`README.md\` When Relevant:** Update \`README.md\` whenever the task relates to documented behavior or affects repository users/readers.
   3. **Always Run Unit, Integration, Component, & E2E Tests at Task Completion:** Execute every configured **unit**, **integration**, **component**, and **E2E** test suite with **100% pass**.
   4. **Always Run Code Lint Check (\`eslint\` Default, Zero Warnings):** Execute code lint verification (**ESLint** \`--max-warnings=0\` by default, zero errors and zero warnings).
   5. **Always Run Zero-Risk Security Check:** Execute security checks (\`node scripts/verify-security.mjs\`, \`node scripts/verify-production-readiness.mjs\`, secret/Trojan-Source scan) with **zero security risks**.
   \`\`\`sh
${verifyCommands.split('\n').map((c) => `   ${c}`).join('\n')}
   \`\`\`
5. **Mandatory Per-Prompt Remote-First Base Sync, Conflict Resolution, Fast Uncommitted Re-Check, & Local Auto-Commit (\`1 Prompt Completed = 1 New Commit\` via \`eggy commit\`):**
   - **Zero-Exception Per-Prompt Rule:** Every time you finish executing **any** user prompt (initial feature, bugfix, UI tweak, refactor, docs/config edit, or follow-up revision), check \`git status --porcelain\` **before** sending your final reply:
     - If **zero** files changed (read-only Q&A / analysis), skip committing.
     - **If 1 or more files changed (\`1 completed prompt = 1 new local commit\`)** and **100% pass** is achieved across unit tests, security checks, lint, typechecks, and verifiers, ALWAYS execute this sequence before finishing:
       1. **Sync from Base Branch (Prioritize Remote \`origin/<baseBranch>\` First):** Fetch and merge/sync latest \`origin/<baseBranch>\` (e.g. \`origin/${params.devBranch}\`), falling back to local \`<baseBranch>\` only when offline.
       2. **Immediate Semantic Conflict Resolution:** \`eggy commit\` and \`eggy push\` intentionally fail closed (exit code \`1\`) if \`git merge origin/<baseBranch>\` (e.g. \`origin/${params.devBranch}\`) encounters conflicts. Whenever conflict markers (\`<<<<<<< / ======= / >>>>>>>\`) appear, immediately resolve every conflict semantically preserving **both** upstream \`origin/<baseBranch>\` changes and the active branch's feature intent (never blindly drop code with \`--ours\`/\`--theirs\`).
       3. **Fast Re-Check of Uncommitted Changes Only (100% Pass):** Re-run **non-committing** checks scoped to **only the uncommitted / newly affected files** (incremental lint, security, typecheck, and targeted unit tests) so re-verification runs fast and passes **100%**. Do **not** run \`eggy commit --check\` here: it stages and commits the changes once its checks pass.
       4. **Auto-Commit Locally via \`eggy commit\` (Never Auto-Push):** Commit locally on the task branch by running \`eggy commit --check --title "<type>[(<scope>)]: <summary>" --desc "<concise change description>"\` **exactly once** with the final message, which re-runs the checks before committing (or \`npx --yes @eggysh/cli@latest commit --check ...\` when \`eggy\` is not globally in \`PATH\`; inheriting the task's \`(<scope>)\` when the edited code belongs to that scope, or omitting scope when unscoped or unrelated — all per-prompt commits squash cleanly when the PR merges into \`${params.devBranch}\`). Do **not** run \`eggy push\` unless the user explicitly asks to push.
6. **Zero-Garbage-Branch & Worktree Hygiene & Zero-Orphan-Stash Hygiene (After Explicit Push/Merge or Sync):**
   - Whenever the user explicitly asks to push/merge (\`eggy push\`), release (\`eggy production\`), or sync (\`eggy sync --clean\`), ensure all merged/squash-merged local work branches, remote merged/orphan garbage branches (strictly requiring a zero-ahead check before deleting any orphan branch with 0 open PRs and 0 open linked Issues, preserving branches with unpublished commits), abandoned linked \`git worktree\` directories (verify no work remains to preserve, remove with \`git worktree remove\`, then \`git worktree prune\`), and 100% mathematically redundant stashes (\`eggy stash clean\`) are cleaned up so an idle local workspace stays on \`${params.devBranch}\` with **only \`${params.mainBranch}\` and \`${params.devBranch}\`** locally (except unrelated local branches with unmerged commits) and zero orphan auto-stashes.
`
}

export function buildThirdPartyStackMarkdown(params: EggyDirectoryBlueprintParams): string {
  const { stack, auth, email, monitoring } = params
  const hasAnyConfiguredIntegration =
    Boolean(auth?.enabled) ||
    (Boolean(email?.provider) && email.provider !== 'none') ||
    (Boolean(monitoring?.provider) && monitoring.provider !== 'none') ||
    Boolean(stack && Object.values(stack).some((v) => typeof v === 'string' && v !== 'none'))
  const isNonWebNonSaaS =
    !params.hasShadcn &&
    !params.hasNextJs &&
    !params.hasBackend &&
    !hasAnyConfiguredIntegration &&
    (params.projectType === 'cli' ||
      params.projectType === 'npm-library' ||
      params.projectType === 'github-action')
  if (isNonWebNonSaaS) {
    const isStandaloneWorkflow =
      params.workflowMode === 'split-actions' || params.workflowMode === 'unified-action'
    const packageWorkflowPath =
      isStandaloneWorkflow && !params.hasDedicatedPackageWorkflow
        ? '.github/workflows/release.yml'
        : '.github/workflows/package.yml'
    const distributionTarget =
      params.projectType === 'github-action'
        ? isStandaloneWorkflow
          ? '**GitHub Marketplace Action** (cloud SSH-signed annotated `vX.Y.Z` + floating `vX.Y` / `vX` tags via `api.eggy.sh` & `.github/workflows/release.yml`, 0 local GPG)'
          : '**GitHub Marketplace Action** (cloud SSH-signed annotated `vX.Y.Z` + floating `vX.Y` / `vX` tags via Eggy GitHub App, 0 local GPG)'
        : `**npm (\`npmjs.org\`) & GitHub Packages** (tokenless OIDC via 1-time \`eggy npm trust\` + Sigstore Provenance via \`actions/attest\` + cloud SSH-signed tags via \`${packageWorkflowPath}\`, 0 local GPG)`
    const distributionWorkflow =
      params.projectType === 'github-action'
        ? isStandaloneWorkflow
          ? '`.github/workflows/release.yml`'
          : '`.github/eggy.json` + Eggy GitHub App'
        : `\`${packageWorkflowPath}\``
    return `# Zero-Cost Governance, CI, & Distribution Stack — \`${params.repoName}\`

This repository is a non-web \`${params.projectType}\` package governed by Eggy with **zero web hosting domains** and **zero paid 3rd-party dependencies**.

---

## 1. Configured Governance & Distribution Stack

| Layer | Selected Provider | Cost / Free-Tier Allowance | Config Location |
| --- | --- | --- | --- |
| **GitOps & OIDC Governance** | **Eggy** (\`https://eggy.sh\`) | Free for public & solo | \`.github/eggy.json\` + Signed Rulesets |
| **AI Code Review** | **CodeRabbit** (\`coderabbitai\`) | Free Plan | \`.coderabbit.yaml\` (auto-reviews Ready PRs) |
| **Test Coverage Reporting** | **Codecov** (\`codecov\`) | Free Plan (OIDC tokenless) | \`codecov.yml\` + \`.github/workflows/ci.yml\` |
| **Static Security (SAST)** | **GitHub CodeQL & Dependency Review** | Free for public repos | \`.github/workflows/codeql.yml\` & \`ci.yml\` |
| **Release Distribution** | ${distributionTarget} | Free | ${distributionWorkflow} |

---

## 2. Non-Negotiable Supply-Chain & HTTP Rules

1. **Zero Secret Leakage & Least-Privilege Tokens:** Never commit \`.env*\`, private keys, or credentials; pin every external GitHub Action to a full 40-char commit SHA with \`persist-credentials: false\`.
2. **Hardened Outbound \`fetch\` Calls:** Always pass \`redirect: 'error'\` and \`signal: AbortSignal.timeout(...)\` on every outbound HTTP call.
`
  }

  const authSummaryParts: string[] = []
  if (auth.enabled) {
    const providerLabels: Array<[boolean, string]> = [
      [auth.googleOAuth, 'Google OIDC'],
      [auth.appleOAuth, 'Apple OIDC (Apple UA)'],
      [auth.microsoftOAuth, 'Microsoft OIDC (Microsoft UA)'],
      [auth.metaOAuth, 'Meta OAuth'],
      [auth.githubOAuth, 'GitHub OAuth'],
      [auth.gitlabOAuth, 'GitLab OAuth'],
      [auth.bitbucketOAuth, 'Bitbucket OAuth'],
      [auth.linkedinOAuth, 'LinkedIn OIDC'],
      [auth.slackOAuth, 'Slack OIDC'],
      [auth.discordOAuth, 'Discord OAuth'],
      [auth.xOAuth, 'X OAuth'],
      [auth.amazonOAuth, 'Amazon OAuth'],
      [auth.figmaOAuth, 'Figma OAuth'],
      [auth.vercelOAuth, 'Vercel OIDC'],
    ]
    for (const [isEnabled, label] of providerLabels) {
      if (isEnabled) authSummaryParts.push(label)
    }
    if (auth.passkeys) authSummaryParts.push('Passkeys (WebAuthn)')
    if (auth.mfaTotp) authSummaryParts.push('Profile TOTP MFA')
    if (auth.credentials) authSummaryParts.push('Scrypt')
  }
  const authRowLabel = auth.enabled
    ? authSummaryParts.join(' + ') || 'Enabled'
    : 'Optional (--auth)'

  return `# World-Class 3rd-Party Stack — \`${params.repoName}\`

This repository is pre-configured with best-in-class, production-proven 3rd-party services selected for **generous Free Tiers & pay-as-you-grow pricing**, zero vendor lock-in, and seamless enterprise scalability.

---

## 1. Configured Best-in-Class Stack Matrix

| Layer | Selected Provider | Cost / Free-Tier Allowance | Blueprint & Config Location |
| --- | --- | --- | --- |
| **GitOps & OIDC Governance** | **Eggy** (\`https://eggy.sh\`) | Free for public & solo | \`.github/eggy.json\` + 5 Signed Rulesets |
| **Cloud Deployment & Edge** | **Vercel** (\`eggy vercel\`) / **NestJS Mau** / **Coolify v4** / **Docker Hub** | Hobby Free Tier / Managed AWS / Self-Host | \`apps/api/vercel.json\` + \`.github/workflows/*-deploy.yml\` |
| **Serverless Databases** | **Supabase** (\`:6543\`), **Neon** (\`-pooler\`), & **MongoDB Atlas** (\`M0 Free\` + \`@nestjs/mongoose\` / \`Prisma\`) | Free Tier (500 MB + Branching / M0 Cluster) | \`DATABASE_URL\` + \`DIRECT_URL\` |
| **Official NestJS Suite** | **NestJS Devtools, NestJS Observe, & NestJS Mau** | Official DI Graph, Route Profiling & Cloud | \`@nestjs/devtools-integration\` + \`@nestjs/mau\` |
| **AI Foundation Models** | **Google Gemini (\`gemini-4-hydrogen\`), Anthropic Claude, & OpenAI ChatGPT** | Free Tier (Gemini AI Studio) / Pay-As-You-Go | \`eggy/scaffolding/integrations-blueprint.ts\` |
| **Team ChatOps & Alerts** | **Slack Operations Hub** (\`eggy slack\`, 24 clean unprefixed channels + Smart Collision Guard + 9 inbound bridges) & **Discord** (Bot v10 + Webhooks) | Free Tier | \`eggy/SLACK_OPS_SETUP.md\` + \`eggy/scaffolding/slack-ops-runtime.ts\` + \`eggy/scaffolding/integrations-blueprint.ts\` |
| **Project Management Sync** | **Linear**, **Notion**, **ClickUp**, & **Jira Cloud** | Free Plans | \`eggy/scaffolding/integrations-blueprint.ts\` |
| **AI Code Review** | **CodeRabbit** (\`coderabbitai\`) | Free Plan | \`.coderabbit.yaml\` (auto-reviews Ready PRs) |
| **Test Coverage Gate** | **Codecov** (\`codecov\`) | Free Plan (OIDC tokenless) | \`codecov.yml\` + \`.github/workflows/ci.yml\` |
| **Authentication & MFA** | **${authRowLabel}** | Built-in | \`eggy/FEATURES_SETUP.md\` + \`eggy/FULLSTACK_APP_BLUEPRINT.md\` |
| **Bot & Abuse Protection** | **${formatBotLabel(stack.botProtection)}** | Free Unlimited | \`eggy/scaffolding/integrations-blueprint.ts\` |
| **Transactional & Inbound Email** | **${email.provider === 'resend' ? `Resend (${email.plan} plan + Svix inbound)` : 'Optional (--email-provider resend)'}** | Free Tier (3,000/mo, 100/day) | \`onboarding@resend.dev\` sandbox ready pre-domain |
| **WhatsApp, Telegram & SMS Security Gateway** | **Meta WhatsApp Cloud API + Telegram (\`@BotFather\` & \`Telegram Gateway API\`) + Global/Regional SMS (\`Twilio\`, \`Telnyx\`, \`Vonage\`, \`AWS SNS\`, \`Zenziva +62\`, \`Signed Webhook\`)** | 1,000 Free WA Msg/mo + Free Telegram Bot + Local Dry-Run | \`scripts/provision-messaging.mjs\` + \`eggy/scaffolding/integrations-blueprint.ts\` |
| **Realtime & Browser/Desktop Push Notifications** | **Ably Realtime (\`HS256\` Subscribe JWT / \`TokenRequest\`) + Pusher Channels (Private HMAC) + W3C Web Push (\`RFC 8291/8292\` VAPID \`ES256\`) + Tauri v2 Desktop Cursor Sync** | Free Tier (6M Ably msg/mo, 200k Pusher msg/day, Auto-Generated VAPID) | \`scripts/provision-notifications.mjs\` + \`eggy/scaffolding/integrations-blueprint.ts\` |
| **Error Monitoring & Tracing** | **${monitoring.provider === 'sentry' ? `Sentry (${monitoring.plan} plan) + W3C OpenTelemetry` : monitoring.provider === 'otel' ? 'W3C OpenTelemetry OTLP' : 'Optional (--monitoring-provider sentry)'}** | Free Tier (5,000 errors/mo + Axiom 500 GB/mo Free OTLP) | \`sendDefaultPii: false\` + \`traceparent\` |
| **Uptime & Public Status Page** | **${formatUptimeLabel(stack.uptime)}** | Free Tier (10 monitors + \`status.<domain>\`) | \`GET /api/health\` |
| **Product Analytics & Flags** | **${formatAnalyticsLabel(stack.analytics)}** | Free Tier (1,000,000 events/mo) | Zero-PII (\`$ip: null\`) |
| **Serverless Redis & Rate Limit** | **${formatCacheLabel(stack.cache)}** | Free Tier (10,000 cmd/day) | Sliding-window RL + anti-replay |
| **Background Queue & Cron** | **${formatQueueLabel(stack.queue)}** | Free Tier | Durable retries outside HTTP timeout |
| **Global SaaS Billing / MoR** | **${formatBillingLabel(stack.billing)}** | No monthly fixed fee (pay when you earn) | Constant-time HMAC webhook verifier |
| **Object & Media Storage** | **${formatStorageLabel(stack.storage)}** | Free Tier (10 GB/mo + zero egress) | Pure-crypto AWS SigV4 presigned URLs |
| **End-to-End Browser Testing** | **${formatE2ELabel(stack.e2e)}** | Open Source | \`eggy/scaffolding/playwright.config.ts\` |

---

## 2. Non-Negotiable 3rd-Party Engineering Rules (For AI & Human Developers)

1. **Zero Secret & Zero PII Leakage (\`sendDefaultPii: false\`):**
   - Scrub tokens (\`ghp_*\`, \`ghs_*\`, \`sk_live_*\`, \`whsec_*\`, \`re_*\`), cookies, \`Authorization\` headers, PEM keys, and query secrets before sending payloads to Sentry, OTLP collectors, or PostHog (\`$ip: null\`).
2. **Constant-Time Webhook HMAC Verification Against Raw Bytes:**
   - Verify Resend/Svix (\`svix-signature\`), Polar.sh Standard Webhooks (\`webhook-signature\`), Stripe (\`stripe-signature\`), and GitHub (\`x-hub-signature-256\`) against exact raw request bytes using \`crypto.timingSafeEqual\` with timestamp replay windows (\`<= 300s\`).
3. **Graceful Pre-Credential Local Development & Fail-Closed Production Guards:**
   - Every 3rd-party integration MUST support zero-crash local development before API keys are populated while staying fail-closed in \`NODE_ENV=production\` (e.g. Resend \`onboarding@resend.dev\` dry-run log locally, Turnstile standby locally & **fail-closed in \`production\`** until \`TURNSTILE_SECRET_KEY\` is set, bounded in-memory sliding-window rate-limit fallback when \`UPSTASH_REDIS_REST_URL\` is unset, and Sentry standby when \`SENTRY_DSN\` is empty).
4. **Hardened Outbound \`fetch\` Calls:**
   - Always pass \`redirect: 'error'\` and \`signal: AbortSignal.timeout(...)\` on every outbound HTTP call to external APIs.
5. **Universal Private Secret & Env Policy (\`eggy/SECRET_ENV_POLICY.md\`):**
   - Always store every API key, token, webhook secret, private key, password, and database connection string as **private / Sensitive / Secret** per each provider's security best practices (Vercel \`type: "sensitive"\` with isolated \`["production"]\`, GitHub Actions \`gh secret set\` over \`stdin\`, Coolify \`is_shown_once: true\` + \`is_build_time: false\` + \`is_literal: true\` + \`is_preview: false\`, Cloudflare \`secret_text\`, Supabase \`secrets set\`, Expo EAS \`--visibility secret\`, Netlify \`is_secret: true\`, Docker BuildKit \`--secret\`) using \`eggy/scaffolding/secret-env-policy.ts\`, and NEVER expose secrets in \`NEXT_PUBLIC_*\` or CLI flags.
`
}


export function buildPlaywrightBlueprintTs(): string {
  return `/**
 * Eggy Production End-to-End Test Blueprint (Playwright — Open Source).
 * Copy to repository root as \`playwright.config.ts\` and run:
 *   pnpm add -D @playwright/test && pnpm exec playwright install --with-deps chromium
 */
const isCi = Boolean(process.env.CI)

export default {
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 2 : 0,
  workers: isCi ? 1 : undefined,
  reporter: isCi ? 'github' : 'list',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
}
`
}

export function buildUnitAndUiTestBlueprintTs(repoName = 'app'): string {
  return `/**
 * Eggy Mandatory Unit + UI Component & Selectable-Text Hygiene Test Suite (\`${repoName}\`).
 *
 * Run with Node 24 built-in test runner:
 *   node --test "test/*.test.ts"
 */
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import {
  COOKIE_CONSENT_NAME,
  checkUpstashSlidingWindowRateLimit,
  createCookieConsentPreferences,
  extractCookieConsentFromCookieHeader,
  generateTotpCode,
  hashPhoneOtpHmac,
  isPrivateOrLoopbackWebhookHost,
  maskPhoneE164Compact,
  parseCookieConsentValue,
  resolveGeoSmartChannelCascade,
  serializeCookieConsentValue,
  validateInternationalPhoneE164,
  verifyPhoneOtpHmac,
  verifyTotpCode,
  verifyTurnstileChallenge,
} from "./integrations-blueprint.js"

test("Unit Test: Global + Regional 3-channel (WhatsApp + Telegram + SMS) E.164 smart validation, compact masking, anti-AIT fraud prefix blocklist, SSRF IPv4-mapped IPv6 guard, and HMAC-SHA256 OTP", () => {
  const us = validateInternationalPhoneE164("+1 (415) 555-2671")
  assert.deepEqual(us, { ok: true, e164: "+14155552671" })
  assert.deepEqual(resolveGeoSmartChannelCascade({ phoneE164: us.e164 }), ["sms", "whatsapp", "telegram"])

  const id = validateInternationalPhoneE164("0812-3456-7890", "+62")
  assert.deepEqual(id, { ok: true, e164: "+6281234567890" })
  assert.equal(maskPhoneE164Compact(id.e164), "+62 •••• 7890")
  assert.deepEqual(resolveGeoSmartChannelCascade({ phoneE164: id.e164 }), ["whatsapp", "telegram", "sms"])
  assert.deepEqual(
    resolveGeoSmartChannelCascade({ phoneE164: id.e164, preferredChannel: "telegram" }),
    ["telegram", "whatsapp", "sms"]
  )

  const uk = validateInternationalPhoneE164("0044 7700 900123")
  assert.deepEqual(uk, { ok: true, e164: "+447700900123" })
  assert.deepEqual(resolveGeoSmartChannelCascade({ phoneE164: uk.e164 }), ["whatsapp", "telegram", "sms"])

  // Anti-SMS Pumping / AIT premium-rate & satellite prefix guard
  const aitFraud = validateInternationalPhoneE164("+88216123456")
  assert.equal(aitFraud.ok, false)

  // SSRF guard blocks IPv4-mapped IPv6 loopback & cloud metadata IMDS
  assert.equal(isPrivateOrLoopbackWebhookHost("[::ffff:127.0.0.1]"), true)
  assert.equal(isPrivateOrLoopbackWebhookHost("[::ffff:169.254.169.254]"), true)
  assert.equal(isPrivateOrLoopbackWebhookHost("gateway.example.com"), false)

  const secret = "test-otp-hmac-secret-32-chars-minimum!!"
  const scope = "user_1:+6281234567890:phone_verify"
  const hash = hashPhoneOtpHmac("482910", scope, secret)
  assert.equal(verifyPhoneOtpHmac({ rawCode: "482 910", expectedHash: hash, scope, secret }), true)
  assert.equal(verifyPhoneOtpHmac({ rawCode: "000000", expectedHash: hash, scope, secret }), false)
})

test("Unit Test: RFC 6238 6-digit TOTP verification accepts current step and rejects replay or invalid codes", () => {
  const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"
  const now = 1_796_990_000_000
  const validCode = generateTotpCode(secret, { timestampMs: now })
  assert.match(validCode, /^\\d{6}$/)

  const firstVerify = verifyTotpCode({ secret, code: validCode, timestampMs: now })
  assert.equal(firstVerify.valid, true)
  assert.notEqual(firstVerify.matchedStep, null)

  // Replay on the exact same 30-second step is strictly rejected
  const replayVerify = verifyTotpCode({
    secret,
    code: validCode,
    timestampMs: now,
    lastUsedStep: firstVerify.matchedStep,
  })
  assert.equal(replayVerify.valid, false)
})

test("UI & CSS Hygiene Test: Non-clickable text (<Label>, <BreadcrumbPage>, globals.css) stays drag-selectable with vertical text cursor", () => {
  const cssCandidates = [
    "packages/ui/src/styles/globals.css",
    "src/app/globals.css",
    "app/globals.css",
  ]
  for (const rel of cssCandidates) {
    const full = join(process.cwd(), rel)
    if (!existsSync(full)) continue
    const css = readFileSync(full, "utf8")
    assert.ok(
      css.includes("cursor: pointer;"),
      \`\${rel}: interactive buttons and actions must use cursor: pointer\`
    )
    if (css.includes("label {")) {
      assert.ok(css.includes("cursor: text;"))
      assert.ok(css.includes("user-select: text;"))
    }
  }

  const labelCandidates = [
    "packages/ui/src/components/label.tsx",
    "src/components/ui/label.tsx",
    "components/ui/label.tsx",
  ]
  for (const rel of labelCandidates) {
    const full = join(process.cwd(), rel)
    if (!existsSync(full)) continue
    const src = readFileSync(full, "utf8")
    assert.equal(
      src.includes("select-none"),
      false,
      \`\${rel}: <Label> must never block text selection with select-none\`
    )
  }
})

test("Unit Test: Optional bottom-right Cookie Confirmation compact serializer (<36 bytes) and tamper-safe SSR/browser parser", () => {
  assert.equal(parseCookieConsentValue(null), null)
  assert.equal(parseCookieConsentValue(""), null)
  assert.equal(parseCookieConsentValue("v99.p1.a1.1797219500"), null)
  assert.equal(
    parseCookieConsentValue(JSON.stringify({ version: 1, confirmed: false, preferences: true, analytics: true })),
    null
  )

  const accepted = createCookieConsentPreferences({
    preferences: true,
    analytics: true,
    now: new Date("2026-12-14T04:00:00.000Z"),
  })
  const compact = serializeCookieConsentValue(accepted)
  assert.ok(compact.length < 36 && compact.startsWith("v1.p1.a1."))
  const parsed = extractCookieConsentFromCookieHeader(\`session=abc; \${COOKIE_CONSENT_NAME}=\${compact}\`)
  assert.ok(parsed)
  assert.equal(parsed.confirmed, true)
  assert.equal(parsed.essential, true)
  assert.equal(parsed.preferences, true)
  assert.equal(parsed.analytics, true)
})

test("Unit Test: Turnstile fails closed in NODE_ENV=production when secret is unset, and rate limiter falls back to bounded in-memory sliding window", async () => {
  assert.equal(
    await verifyTurnstileChallenge(undefined, undefined, "login", { NODE_ENV: "development" }),
    true
  )
  assert.equal(
    await verifyTurnstileChallenge(undefined, undefined, "login", { NODE_ENV: "production" }),
    false
  )

  const rlKey = "login:198.51.100.77"
  const first = await checkUpstashSlidingWindowRateLimit({
    key: rlKey,
    limit: 2,
    windowSeconds: 60,
    env: {},
  })
  const second = await checkUpstashSlidingWindowRateLimit({
    key: rlKey,
    limit: 2,
    windowSeconds: 60,
    env: {},
  })
  const third = await checkUpstashSlidingWindowRateLimit({
    key: rlKey,
    limit: 2,
    windowSeconds: 60,
    env: {},
  })
  assert.equal(first.allowed, true)
  assert.equal(second.allowed, true)
  assert.equal(third.allowed, false)
})
`
}

export function buildPlaywrightE2ESpecBlueprintTs(repoName = 'app'): string {
  return `/**
 * Eggy Mandatory End-to-End Browser UI & API Test Blueprint (\`${repoName}\`).
 *
 * Copy into \`e2e/fullstack.spec.ts\` alongside \`playwright.config.ts\` and run:
 *   pnpm exec playwright test
 */

export interface MinimalPlaywrightPage {
  goto(url: string): Promise<unknown>
  locator(selector: string): {
    first(): {
      evaluate<R>(fn: (el: Element) => R): Promise<R>
      isVisible(): Promise<boolean>
    }
    count(): Promise<number>
  }
}

export async function verifyFullstackSurfaceInvariants(
  page: MinimalPlaywrightPage,
  baseUrl = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000"
): Promise<void> {
  // 1. Landing Page renders sticky top header and universal legal footer (/terms & /privacy)
  await page.goto(baseUrl)
  const headerPosition = await page
    .locator("header")
    .first()
    .evaluate((el) => window.getComputedStyle(el).position)
  if (headerPosition !== "sticky") {
    throw new Error(\`Expected sticky header on Landing Page, received '\${headerPosition}'\`)
  }

  const termsCount = await page.locator('footer a[href="/terms"]').count()
  const privacyCount = await page.locator('footer a[href="/privacy"]').count()
  if (termsCount < 1 || privacyCount < 1) {
    throw new Error("Expected Terms of Service and Privacy Policy links in universal legal footer")
  }

  // 1b. Optional Cookie Confirmation Dialog (when unconfirmed) sits at bottom-right and never blocks page actions
  const cookieDialogCount = await page.locator('[data-slot="cookie-consent-dialog"]').count()
  if (cookieDialogCount > 0) {
    const cookieMeta = await page
      .locator('[data-slot="cookie-consent-dialog"]')
      .first()
      .evaluate((el) => ({
        position: el.getAttribute("data-position"),
        blocking: el.getAttribute("data-blocking"),
      }))
    if (cookieMeta.position !== "bottom-right" || cookieMeta.blocking !== "false") {
      throw new Error("Cookie Confirmation Dialog must remain non-blocking at bottom-right")
    }
  }

  // 2. Auth Page (/login): interactive buttons use pointer cursor, while non-action labels remain selectable with text cursor
  await page.goto(\`\${baseUrl}/login\`)
  const btnCursor = await page
    .locator('button, [data-slot="button"]')
    .first()
    .evaluate((el) => window.getComputedStyle(el).cursor)
  if (btnCursor !== "pointer") {
    throw new Error(\`Expected interactive button cursor 'pointer', received '\${btnCursor}'\`)
  }

  const labelCount = await page.locator("label").count()
  if (labelCount > 0) {
    const labelStyle = await page
      .locator("label")
      .first()
      .evaluate((el) => {
        const s = window.getComputedStyle(el)
        return { cursor: s.cursor, userSelect: s.userSelect }
      })
    if (labelStyle.userSelect === "none") {
      throw new Error("Non-clickable <label> text must remain drag-selectable and copyable (user-select !== 'none')")
    }
  }
}
`
}

export function buildFullstackAppBlueprintMarkdown(params: EggyDirectoryBlueprintParams): string {
  const { auth, repoName, shadcnPresetCode } = params
  const enabledOAuthProviders = [
    ...(auth.googleOAuth ? ['Google (`/auth/google`)'] : []),
    ...(auth.appleOAuth ? ['Apple (`/auth/apple`, Apple User-Agents only)'] : []),
    ...(auth.microsoftOAuth ? ['Microsoft (`/auth/microsoft`, Microsoft/Windows User-Agents only)'] : []),
    ...(auth.metaOAuth ? ['Meta / Facebook (`/auth/meta`)'] : []),
    ...(auth.githubOAuth ? ['GitHub (`/auth/github`)'] : []),
    ...(auth.gitlabOAuth ? ['GitLab (`/auth/gitlab`)'] : []),
    ...(auth.bitbucketOAuth ? ['Bitbucket (`/auth/bitbucket`)'] : []),
    ...(auth.linkedinOAuth ? ['LinkedIn (`/auth/linkedin`)'] : []),
    ...(auth.slackOAuth ? ['Slack (`/auth/slack`)'] : []),
    ...(auth.discordOAuth ? ['Discord (`/auth/discord`)'] : []),
    ...(auth.xOAuth ? ['X / Twitter (`/auth/x`)'] : []),
    ...(auth.amazonOAuth ? ['Amazon (`/auth/amazon`)'] : []),
    ...(auth.figmaOAuth ? ['Figma (`/auth/figma`)'] : []),
    ...(auth.vercelOAuth ? ['Vercel (`/auth/vercel`)'] : []),
  ]

  return `# Full-Stack Application Surface & UI/UX Blueprint (\`eggy/FULLSTACK_APP_BLUEPRINT.md\`)

This specification defines the **out-of-the-box full-stack application surfaces, sticky headers, universal legal footers, dual-surface root navigation, User-Agent aware 14-provider OAuth/Passkey authentication, and Profile Identity + MFA + Avatar Crop UX** for \`${repoName}\` (locked to \`shadcn/ui\` preset \`${shadcnPresetCode ?? 'b44FiwNyC'}\`).

Copy or adapt the ready-to-use components in \`eggy/scaffolding/fullstack-ui-blocks.tsx\` and server helpers in \`eggy/scaffolding/integrations-blueprint.ts\`.

---

## 1. Complete Application Route & Surface Matrix

| Route | Surface Role | Mandatory Layout & UX Blocks |
| --- | --- | --- |
| \`/\` (Anonymous or \`root_surface=landing\`) | **Public Landing Page** | \`StickyPublicHeader\` (\`sticky top-0\`, full-circle \`BrandMark\`, nav links, CTA, far-right target-action Theme Toggle), Hero + Features + Pricing/FAQ, clean \`SiteLegalFooter\` (\`© {year}\`, \`/terms\`, \`/privacy\` — zero version/tagline clutter). |
| \`/\` (Authenticated + \`root_surface=dashboard\`) | **Default Workspace Dashboard** | \`DashboardShell\` (Left \`<Sidebar variant="inset" collapsible="icon">\` with Brand Mark top-left + bottom-left account dropdown holding Theme Toggle + \`v<version>\` & lowercase stage footer hidden on \`prod\`) + \`DashboardPageHeader\` (\`sticky top-0\`, single-row \`flex-nowrap\`, **zero** stage/env badge, **zero** app-name double naming in \`<Breadcrumb>\`, contextual actions + \`MobileRightActivityTrigger\`) + \`RightActivitySidebarBoundary\` (**collapsed by default \`defaultOpen={false}\`** icon rail with top \`BellIcon\` Notifications & bottom \`BotIcon\` AI Chatbox even when \`Soon\`/not ready yet) + primary Workspace view + \`SiteLegalFooter variant="dashboard"\`. Clicking the top-left full-circle \`BrandMark\` in the sidebar switches \`root_surface=landing\` and navigates back to the Landing Page! |
| \`/login\` & \`/signup\` | **User-Agent Aware Auth & 2FA Step-Up** | \`StickyPublicHeader\` + Official Monochrome Brand Icon OAuth (${enabledOAuthProviders.length > 0 ? enabledOAuthProviders.join(', ') : 'Configurable 14-Provider OAuth'}; **Linux/Android/ChromeOS default renders Google + Passkey only**)${auth.passkeys ? ' + 1-Tap **Passkey (WebAuthn/FIDO2)** sign-in' : ''}${auth.credentials ? ' + Email/Username `scrypt` password form' : ''}${auth.mfaTotp ? ' + **6-Digit Auto-Verify MFA** challenge (verifies immediately on 6th digit with `Cancel` centered directly below `Verify`)' : ''} + \`SiteLegalFooter\`. |
| \`/forgot\` & \`/reset\` | **Password Recovery** | \`StickyPublicHeader\` + SHA-256 single-use 30-minute reset flow + Cloudflare Turnstile + high-importance (\`Importance: high\`) branded PNG-logo email + \`SiteLegalFooter\`. |
| \`/profile\` | **Account, Identity Providers, Avatar Crop, Passkeys & MFA** | \`DashboardPageHeader\` (\`sticky top-0\`) + 2-column responsive grid (\`lg:grid-cols-5\`): **Left (\`lg:col-span-3\`)** = clickable full-circle Avatar (opens interactive **Crop, Pan & Zoom Dialog** saving \`256x256\` upright WebP/PNG) + \`Profile Details\` card + **dedicated \`Social Login & Identity Providers\` card stacked directly below \`Profile Details\`** (connect/disconnect Google, Apple, Microsoft, GitHub, GitLab, Bitbucket, Vercel, Amazon, Slack, Discord, Meta, LinkedIn, X, Figma); **Right (\`lg:col-span-2\`)** = \`Passkeys & Multi-Factor Authentication (MFA)\` card (clean brand-only TOTP issuer, centered \`Cancel\` below \`Verify\`, 10 backup codes) with \`Change Password\` card stacked directly underneath + \`SiteLegalFooter\`. |
| \`/terms\` & \`/privacy\` | **Terms of Service & Privacy Policy** | \`StickyPublicHeader\` with \`HistoryBackButton\` (\`router.back()\` returning to exact previous page, fallback \`/\`) + legal content + \`SiteLegalFooter\`. |

---

## 2. Non-Negotiable Interaction, Identity & Email Rules

1. **14 Social Login & Identity Providers with User-Agent Aware Defaults & Official Monochrome Icons:**
   - Supported providers: \`google\`, \`apple\`, \`microsoft\`, \`meta\`, \`github\`, \`gitlab\`, \`bitbucket\`, \`linkedin\`, \`slack\`, \`discord\`, \`x\`, \`amazon\`, \`figma\`, \`vercel\`.
   - Default sign-in screen filters \`apple\` strictly to Apple User-Agents (macOS/iOS/iPadOS) and \`microsoft\` strictly to Microsoft/Windows User-Agents—so Linux displays **Google + Passkey** cleanly by default.
   - All 14 brand icons use \`fill="currentColor"\` vector paths inheriting semantic \`shadcn/ui\` color tokens across Light and Dark mode.
2. **Standardized Shell Hygiene (Top-Left Brand -> Landing Page, Zero Redundant Sidebar \`Surfaces\` Menus, Zero Header Env Badges, Zero Header Double Naming, Universal Width/Height Scrollability, Standardized Footer & Default-Collapsed Right Activity Sidebar), Portrait Auto-Close & Horizontal Tabs:**
   - **Top-Left Brand Click -> Landing Page (\`100% Mandatory\`):** Clicking the top-left Brand Mark in ANY left \`<SidebarHeader>\` OR standalone/auth/legal/error \`<header>\` MUST navigate to the Landing Page (\`/surface?to=landing\` or \`resolveStudioLandingNavigationUrl\`).
   - **Zero Redundant Left-Sidebar \`Surfaces\` / \`Ecosystem\` Menus:** Keep Left \`<SidebarContent>\` strictly for in-app navigation of the current surface — NEVER duplicate sibling surface links (\`Docs\`, \`Support\`, \`Status\`) in the left sidebar because \`<SiteLegalFooter />\` already provides them on every page.
   - **Universal Width & Height Scrollability:** Declare \`min-w-0 grid-cols-1\` on single-column grids and \`w-full min-w-0 max-w-full overflow-hidden rounded-xl border\` around \`<Table>\` (plus \`overflow-x-auto\` on \`<pre>\` and horizontal \`<TabsList>\` without \`flex-wrap\`), use direct \`<CardAction>\` inside \`<CardHeader>\`, and enforce bounded vertical scroll on \`<DialogContent>\`, \`<SheetContent>\`, \`<PopoverContent>\`, and sidebar panels.
   - **Zero Env Badges in Headers:** Never render stage/environment badges (\`local\`, \`dev\`, \`stg\`, \`hot\`, \`prod\`, \`LOCAL\`, \`DEV\`, \`STG\`, \`HOT\`) or environment switchers inside any top \`<header>\` or auth brand header; display lowercase runtime stage exclusively in the bottom row of Left \`<SidebarFooter>\` beside \`v<version>\` (hidden on \`prod\`).
   - **Zero Double Naming in Dashboard Header Left:** Because Left \`<SidebarHeader>\` already displays the app/surface name, \`DashboardPageHeader\` \`<Breadcrumb>\` **MUST NEVER** repeat the app/surface name (e.g., never \`Backoffice / Overview\`) — show only the active view title (and optional contextual subtitle on \`@2xl/main\`).
   - **Standardized \`SiteLegalFooter\` on Every Route:** Every route including \`not-found.tsx\`, \`error.tsx\`, and \`global-error.tsx\` **MUST** render \`SiteLegalFooter\` (\`variant="dashboard"\` inside \`<SidebarInset>\`; \`variant="standalone"\` on standalone pages; \`mb-(--eggy-cookie-clearance,0px)\`) with \`© {year} {BrandName}. All rights reserved. — {version}\` (never \`<Badge />\` or custom internal taglines) and clean text-only links (\`Backoffice ({role})\` when staff on web, \`Docs\`, \`Support\`, \`Status\` excluding current surface and **never** \`Studio\`, \`Terms of Service\`, \`Privacy Policy\`, interactive \`Feedback\`, and \`Cookie\`).
   - **Mandatory Collapsed-by-Default Right Activity Sidebar:** Every authenticated workspace/dashboard/backoffice shell **MUST** wrap \`<SidebarInset>\` in \`RightActivitySidebarBoundary\` (\`<Sidebar side="right" variant="inset" collapsible="icon">\`, \`defaultOpen={false}\`) featuring top \`BellIcon\` **Notifications** and bottom \`BotIcon\` **AI Chatbox** (with \`Soon\` preview state even before chatbox is ready) plus \`<MobileRightActivityTrigger />\` at the far right of \`DashboardPageHeader\`.
   - **Private Backoffice Zero-Trust VPN-Only Access, Passkey-Primary Default Login & Full Auth Parity (\`apps/backoffice\` & \`eggy/BACKOFFICE_BLUEPRINT.md\`):** Any internal Backoffice surface MUST enforce fail-closed VPN-only network access (Tailscale / WireGuard / corporate VPN egress CIDR allowlist or constant-time tunnel header secret), **ALWAYS** provide **Passkey** (\`variant="default"\`, primary #1), **Google** (\`variant="outline"\`, non-primary #2), and **Email + Password** (\`variant="secondary"\`, non-primary #3 submit button) as its 3 default login methods, AND provide full staff authentication parity (2FA TOTP + 10 Recovery Codes + Passkey step-up, 3-Channel Phone OTP \`WhatsApp + Telegram + SMS\`, Forgot/Reset Password, and Staff Account Security tab).
   - Every dashboard page header uses \`flex-nowrap\` + \`ml-auto justify-end\`, standardizes GitHub App buttons to \`<SocialProviderBrandIcon provider="github" data-icon="inline-start" />\` + \`"GitHub App"\`, and collapses button text labels in portrait/mobile (\`max-sm:hidden portrait:hidden\` + \`max-sm:size-8 max-sm:px-0 portrait:size-8 portrait:px-0\`) so the navbar never wraps onto a second row.
   - Clicking any sidebar menu item in portrait mode automatically closes (\`setOpenMobile(false)\`) or collapses (\`setOpen(false)\`) the sidebar once the target view finishes loading; horizontal \`<TabsList>\` bars scroll horizontally (\`max-w-full flex-nowrap overflow-x-auto\`) without wrapping downward; and dashboard routes switch views instantaneously on the client via a shared SWR cache wiped on logout/401.
3. **System-Wide Synchronous Double-Submit Prevention, Granular Per-Action Disabled Scoping, Optimistic Toggle Rollback, Hidden-by-Default Cloudflare Turnstile (\`appearance: "interaction-only"\`) & Centered Disable 2FA:**
   - \`<DoubleSubmitGuard />\` blocks duplicate \`<form>\`, \`<Button>\`, and \`a[href^="/auth/"]\` triggers in \`0ms\` on the active control, while **Granular Per-Action Disabled Scoping** ensures loading states only disable controls directly tied to the in-progress action (keeping unrelated controls, preferences like \`Routing Preference\`, sibling list items, and independent actions active and responsive).
   - **Optimistic Async \`<Switch>\` Toggles (\`<OptimisticSwitch />\`):** Clicking any async toggle immediately disables ONLY that toggle and switches its thumb to the target state (\`checked = next\`); if the API call fails, it reverts \`checked\` back to the previous state **first** while still \`disabled\`, lets the \`~160ms\` thumb transition finish, and **then** re-enables.
   - Protect **both** \`/login\` (\`action="login"\`), \`/signup\` (\`action="signup"\`), and \`/forgot\` (\`action="forgot_password"\`) with Cloudflare Turnstile configured in \`appearance: "interaction-only"\` (\`sr-only\` hidden by default with \`0px\` visual footprint for legitimate users, automatically revealing via \`before-interactive-callback\` only when Cloudflare flags suspicious bot traffic, and validating \`expectedAction\` on the backend).
   - Keep 2FA \`Verify\` buttons **enabled by default** (\`disabled={verifying}\`), auto-verify and immediately disable with a loading spinner on the 6th digit, use the clean app brand name as TOTP \`issuer\`, center \`Cancel\` directly underneath \`Verify\` during setup/sign-in, and in Disable 2FA wrap the \`size={6} w-full\` input and \`Cancel\` (\`variant="ghost" size="sm"\`) + \`Confirm\` (\`variant="destructive" size="sm"\`) row inside \`inline-flex flex-col items-stretch\` so the input width matches \`Cancel + gap + Confirm\` exactly while staying narrower than the label above it.
4. **High-Importance Branded Emails on Every Critical Activity:**
   - Embed a hosted HTTPS circular raster PNG logo (\`<img src="https://<domain>/brand/..." width="40" height="40" style="border-radius:9999px" />\`, never inline \`<svg>\`) + BIMI SVG Tiny 1.2 PS, attach \`Importance: high\` / \`X-Priority: 1 (Highest)\` headers, and send notifications on Signup, Email Verification, Password Reset/Change, Email Change, 2FA/Passkey mutations, OAuth Link/Unlink, Account Deletion, Device Approval, and Billing updates.
5. **Post-Social-Signup Optional Password Onboarding & Multi-Confirmation Cascade Delete Account:**
   - Whenever a brand-new user signs up via any Social Auth Provider (whether initiated from \`/login\` or \`/signup\`), emit a short-lived onboarding cookie (\`eggy_pw_onboarding=<ProviderLabel>\`) so the dashboard immediately presents a \`Create a Password for Your Account\` dialog with \`Save Password\` and \`Do It Later\`.
   - When disabling 2FA Authenticator, verify strictly using the 6-digit Authenticator code or single-use 2FA recovery code (never render an \`"Or Current Account Password"\` bypass field).
   - Provide a **Danger Zone — Delete Account** card on \`/profile\` requiring multi-layer confirmations (2 irreversible third-party & permanent data-loss checkboxes, exact \`@username\`, exact \`DELETE MY ACCOUNT\` phrase, plus TOTP/Recovery Code or Current Password step-up) that atomically disconnects all linked OAuth providers, erases all 3rd-party Integrations Hub configs/tokens, revokes all web/CLI/Desktop sessions, and frees the email/username/OAuth identity for a fresh signup.
   - Provide a **WhatsApp, Telegram & SMS Security Gateway** card on \`/profile\` using plain, human-friendly copy (\`Country Code\` searchable A–Z combobox, \`Routing Preference\` supporting \`Automatic\`, \`WhatsApp\`, \`Telegram\`, and \`SMS\`, \`Phone Number\` with an uneditable dial-code prefix addon accepting \`0812 3456 7890\`, \`0812-3456-7890\`, or \`81234567890\` per country, compact \`+62 •••• 7890\` masking, and a \`Send Verification Code\` button):
     - Independent per-channel verification for **WhatsApp**, **Telegram** (verified strictly via 6-digit OTP, with a clean \`<Separator />\` + \`Connect Bot\` / \`variant="destructive"\` \`Disconnect Bot\` footer row inside the verified Telegram panel for branded \`@BotFather\` notifications), and **SMS** (\`Twilio Verify\` global default, \`Zenziva +62\` Indonesian default, \`Signed HMAC-SHA256\` BYO custom webhook).
     - All 3 preference switches (\`High-Priority Security Alerts\`, \`Backup 2FA Sign-In Codes\`, \`Release & Incident Notifications\`) default to **OFF (\`false\`)**, use \`<OptimisticSwitch />\` rollback-before-enable, and isolate loading states per action.
     - **Zero-Manual-ID Automated Provisioning (\`scripts/provision-messaging.mjs\` & \`/integrations\`):** Users paste only their raw token (+ optional phone number if disambiguating multiple senders), with 1-click official token links (\`Meta\`, \`@BotFather\`, \`Telegram Gateway\`, \`Twilio\`, \`Zenziva\`); Eggy automatically discovers \`WHATSAPP_PHONE_NUMBER_ID\`, creates \`TWILIO_VERIFY_SERVICE_SID\` (\`VA...\`), detects \`TELEGRAM_BOT_USERNAME\`, generates cryptographic webhook secrets, and registers HTTPS webhooks.
   - **Optional Non-Blocking Bottom-Right Cookie Confirmation (\`<CookieConsentDialog />\`):**
     - Mounted on both the **Landing Page** and **Dashboard (\`DashboardShell\`)** whenever \`eggy_cookie_consent\` has not been confirmed yet (parsed server-side via \`cookies()\` for zero SSR flash).
     - Anchored at **bottom-right** (\`right-4 bottom-4 sm:right-6 sm:bottom-6\`, \`modal={false}\`, \`showOverlay={false}\`, \`disablePointerDismissal\`) so it **never blocks any button, link, scroll, or action** on the page while allowing 1-click \`Accept Cookies\`, \`Essential Only\`, or \`Customize\` (\`<Switch>\` toggles for \`Workspace Preferences\` and \`Privacy-Safe Analytics\`).
6. **Mandatory Unit, UI Component & End-to-End Test Coverage Without Exception:**
   - Every backend module, shared package, API endpoint, and frontend UI component/route **MUST** ship with automated Unit Tests, UI Render & Selectable-Text Cursor Hygiene Tests (\`eggy/scaffolding/unit-and-ui.test.ts\`), and End-to-End Browser/HTTP Tests (\`eggy/scaffolding/e2e.spec.ts\` + \`eggy/scaffolding/playwright.config.ts\`) wired into \`pnpm test\`.
`
}
