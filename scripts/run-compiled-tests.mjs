#!/usr/bin/env node
/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT_DIR = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const FIXED_OUT_DIR = ".test-build";
const NODE_TEST_VALUE_FLAGS = new Set([
  "--test-name-pattern",
  "--test-skip-pattern",
  "--test-concurrency",
  "--test-timeout",
  "--test-reporter",
  "--test-reporter-destination",
  "--test-shard",
  "--test-global-setup",
  "--conditions",
  "-C",
  "--import",
  "--require",
  "-r",
]);

function resolveVerifiedPackageDir(cwd = process.cwd()) {
  const pkgDir = realpathSync(resolve(cwd));
  const rel = relative(ROOT_DIR, pkgDir);
  if (rel.startsWith("..") || rel.includes(`..${sep}`)) {
    throw new Error(`Working directory '${cwd}' is outside repository root '${ROOT_DIR}'.`);
  }
  return pkgDir;
}

const STEM_TO_TEST_FILES = {
  "branch-hygiene": ["test/stash-hygiene.test.ts", "test/task.test.ts"],
  "cli-help-catalog": ["test/cli.test.ts", "test/unit/all-cli-modules.unit.test.ts"],
  cloud: ["test/parity-and-cloud.test.ts", "test/auth.test.ts"],
  daemon: ["test/ops-and-daemon.test.ts"],
  github: ["test/push.test.ts", "test/release.test.ts", "test/create.test.ts"],
  ops: ["test/ops-and-daemon.test.ts", "test/step-019-rollback-workflows-and-tags.test.ts"],
  "reviewer-adapter": ["test/unit/wave15-multi-reviewer-gate.unit.test.ts", "test/push.test.ts"],
  "runnable-project": [
    "test/create.test.ts",
    "test/unit/wave15-scaffolds-and-md-reform.unit.test.ts",
    "test/integration/runnable-project-compile-lint.integration.test.ts",
  ],
  templates: ["test/create.test.ts", "test/ops-and-daemon.test.ts"],
};

export function resolveChangedTestTargets(pkgDir, defaultPatterns, runGit = execFileSync) {
  const out = new Set(defaultPatterns);
  const changedPaths = new Set();
  const collectLines = (args) => {
    try {
      const raw = runGit("git", args, {
        cwd: pkgDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      for (const line of String(raw || "").split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed) changedPaths.add(trimmed.replace(/\\/g, "/"));
      }
    } catch {
      // Offline or detached ref fallback keeps defaultPatterns intact.
    }
  };
  collectLines(["diff", "--name-only", "origin/dev...HEAD"]);
  collectLines(["diff", "--name-only", "HEAD"]);
  collectLines(["ls-files", "--others", "--exclude-standard"]);

  for (const rel of changedPaths) {
    if (/^test\/.+\.test\.ts$/i.test(rel) && existsSync(join(pkgDir, rel))) {
      if (rel.startsWith("test/unit/") && out.has(`${FIXED_OUT_DIR}/test/unit/*.test.js`)) {
        continue;
      }
      out.add(`${FIXED_OUT_DIR}/${rel.replace(/\.ts$/i, ".js")}`);
      continue;
    }
    if (rel.startsWith("src/") && rel.endsWith(".ts")) {
      const stem = basename(rel, ".ts");
      const candidateTests = [
        `test/${stem}.test.ts`,
        ...(Object.hasOwn(STEM_TO_TEST_FILES, stem) ? STEM_TO_TEST_FILES[stem] : []),
      ];
      for (const testRel of candidateTests) {
        if (existsSync(join(pkgDir, testRel))) {
          out.add(`${FIXED_OUT_DIR}/${testRel.replace(/\.ts$/i, ".js")}`);
        }
      }
    }
  }
  return [...out];
}

export function resolveSafeCompiledTestTargets(rawArgs, defaultPatterns, baseDir = ROOT_DIR) {
  const verifiedBase = resolveVerifiedPackageDir(baseDir);
  const userFilters = [];
  const forwardedNodeTestFlags = [];
  let afterDoubleDash = false;

  for (let i = 0; i < rawArgs.length; i += 1) {
    const arg = String(rawArgs[i] ?? "");
    if (!afterDoubleDash && arg === "--") {
      afterDoubleDash = true;
      continue;
    }
    if (!afterDoubleDash && (arg === "--default" || arg === "--project") && i + 1 < rawArgs.length) {
      i += 1;
      continue;
    }
    if (!afterDoubleDash && (arg === "--emit-override" || arg === "--clean" || arg === "--changed")) {
      continue;
    }
    if (!afterDoubleDash && (arg === "--out-dir" || arg.startsWith("--out-dir="))) {
      throw new Error("Custom --out-dir is forbidden; test compilation is locked to '.test-build'.");
    }
    if (arg.trim().length === 0) {
      throw new Error("Refusing empty test target argument (prevents node --test empty-path scan).");
    }
    if (arg.startsWith("-")) {
      forwardedNodeTestFlags.push(arg);
      if (NODE_TEST_VALUE_FLAGS.has(arg)) {
        if (i + 1 >= rawArgs.length || String(rawArgs[i + 1] ?? "").trim().length === 0) {
          throw new Error(`Missing value for forwarded Node test flag '${arg}'.`);
        }
        forwardedNodeTestFlags.push(String(rawArgs[i + 1]));
        i += 1;
      }
      continue;
    }
    const cleanRel = isAbsolute(arg) ? relative(verifiedBase, arg) : arg.replace(/^\.\//, "");
    const normalizedRel = cleanRel.split("\\").join("/");
    if (
      !normalizedRel ||
      normalizedRel === ".." ||
      normalizedRel.startsWith("../") ||
      normalizedRel.includes("/../")
    ) {
      throw new Error(`Test target '${arg}' resolves outside repository root.`);
    }
    const mapped = normalizedRel.startsWith(`${FIXED_OUT_DIR}/`)
      ? normalizedRel
      : `${FIXED_OUT_DIR}/${normalizedRel.replace(/\.(?:[cm]?ts|tsx)$/i, ".js")}`;
    userFilters.push(mapped);
  }

  const targets = userFilters.length > 0 ? userFilters : defaultPatterns;
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new Error("No compiled test targets configured.");
  }
  return { targets, forwardedNodeTestFlags };
}

export function cleanOwnedTestBuildDir(outDirFull) {
  try {
    const st = lstatSync(outDirFull);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to remove symlinked '${FIXED_OUT_DIR}'.`);
    }
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      return;
    }
    throw err;
  }
  rmSync(outDirFull, { recursive: true, force: true });
}

export function pruneStaleCompiledTestArtifacts(outDirFull, pkgDir) {
  try {
    const st = lstatSync(outDirFull);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to use symlinked '${FIXED_OUT_DIR}'.`);
    }
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      return;
    }
    throw err;
  }
  const walk = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
        if (readdirSync(full).length === 0) rmSync(full, { recursive: true, force: true });
        continue;
      }
      if (!ent.isFile() || ent.name === "tsconfig.tsbuildinfo") continue;
      const rel = relative(outDirFull, full).replace(/\.js(?:\.map)?$/, "");
      const hasSrc = [".ts", ".tsx", ".mts", ".cts", ".js", ".mjs"].some((ext) =>
        existsSync(join(pkgDir, `${rel}${ext}`))
      );
      if (!hasSrc) {
        rmSync(full, { force: true });
      }
    }
  };
  walk(outDirFull);
}

export function parseRunnerOptions(argv) {
  let project = "tsconfig.test.json";
  let emitOverride = false;
  let clean = false;
  let changed = false;
  const defaults = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") break;
    if (arg === "--out-dir" || arg.startsWith("--out-dir=")) {
      throw new Error("Custom --out-dir is forbidden; test compilation is locked to '.test-build'.");
    }
    if (arg === "--project" && argv[i + 1]) {
      project = argv[i + 1];
      i += 1;
    } else if (arg === "--emit-override") {
      emitOverride = true;
    } else if (arg === "--clean") {
      clean = true;
    } else if (arg === "--changed") {
      changed = true;
    } else if (arg === "--default" && argv[i + 1]) {
      defaults.push(argv[i + 1]);
      i += 1;
    }
  }
  return { project, emitOverride, clean, changed, defaults };
}

export function resolveTscEntrypoint(pkgDir) {
  const localTscJs = join(pkgDir, "node_modules", "typescript", "bin", "tsc");
  if (existsSync(localTscJs)) return localTscJs;
  return join(ROOT_DIR, "node_modules", "typescript", "bin", "tsc");
}

export function runCompiledTests({
  cwd = process.cwd(),
  argv = process.argv.slice(2),
  runExec = execFileSync,
} = {}) {
  const pkgDir = resolveVerifiedPackageDir(cwd);
  const { project, clean, changed, defaults } = parseRunnerOptions(argv);
  const outDirFull = join(pkgDir, FIXED_OUT_DIR);
  const effectiveDefaults = changed ? resolveChangedTestTargets(pkgDir, defaults, runExec) : defaults;

  const { targets, forwardedNodeTestFlags } = resolveSafeCompiledTestTargets(argv, effectiveDefaults, pkgDir);
  for (let i = 0; i < forwardedNodeTestFlags.length; i += 1) {
    const flag = forwardedNodeTestFlags[i];
    const dest =
      flag === "--test-reporter-destination"
        ? forwardedNodeTestFlags[i + 1]
        : flag.startsWith("--test-reporter-destination=")
          ? flag.slice("--test-reporter-destination=".length)
          : "";
    if (dest && dest !== "stdout" && dest !== "stderr") {
      mkdirSync(dirname(resolve(pkgDir, dest)), { recursive: true });
    }
  }

  const tscJs = resolveTscEntrypoint(pkgDir);
  const tscArgs = [
    tscJs,
    "-p",
    project,
    "--noEmit",
    "false",
    "--incremental",
    "--tsBuildInfoFile",
    join(FIXED_OUT_DIR, "tsconfig.tsbuildinfo"),
    "--outDir",
    FIXED_OUT_DIR,
  ];

  if (clean) {
    cleanOwnedTestBuildDir(outDirFull);
  } else {
    pruneStaleCompiledTestArtifacts(outDirFull, pkgDir);
  }
  runExec(process.execPath, tscArgs, { cwd: pkgDir, stdio: "inherit" });
  pruneStaleCompiledTestArtifacts(outDirFull, pkgDir);
  runExec(process.execPath, ["--enable-source-maps", "--test", ...forwardedNodeTestFlags, ...targets], {
    cwd: pkgDir,
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: process.env.NODE_ENV || "test" },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCompiledTests();
}
