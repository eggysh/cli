#!/usr/bin/env node
/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { execFileSync } from "node:child_process";
import { lstatSync, realpathSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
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

export function resolveSafeCompiledTestTargets(rawArgs, defaultPatterns) {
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
    if (!afterDoubleDash && arg === "--emit-override") {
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
    const cleanRel = isAbsolute(arg) ? relative(ROOT_DIR, arg) : arg.replace(/^\.\//, "");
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

function cleanOwnedTestBuildDir(outDirFull) {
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

function parseRunnerOptions(argv) {
  let project = "tsconfig.json";
  let emitOverride = false;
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
    } else if (arg === "--default" && argv[i + 1]) {
      defaults.push(argv[i + 1]);
      i += 1;
    }
  }
  return { project, emitOverride, defaults };
}

function main() {
  const argv = process.argv.slice(2);
  const { project, emitOverride, defaults } = parseRunnerOptions(argv);
  const outDirFull = join(ROOT_DIR, FIXED_OUT_DIR);

  const { targets, forwardedNodeTestFlags } = resolveSafeCompiledTestTargets(argv, defaults);
  const tscBin = join(
    ROOT_DIR,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "tsc.cmd" : "tsc"
  );
  const tscArgs = [
    "-p",
    project,
    ...(emitOverride ? ["--noEmit", "false", "--outDir", FIXED_OUT_DIR] : []),
  ];

  cleanOwnedTestBuildDir(outDirFull);
  try {
    execFileSync(tscBin, tscArgs, { cwd: ROOT_DIR, stdio: "inherit" });
    execFileSync(process.execPath, ["--test", ...forwardedNodeTestFlags, ...targets], {
      cwd: ROOT_DIR,
      stdio: "inherit",
      env: { ...process.env, NODE_ENV: process.env.NODE_ENV || "test" },
    });
  } finally {
    cleanOwnedTestBuildDir(outDirFull);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
