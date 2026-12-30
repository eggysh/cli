#!/usr/bin/env node
/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CHECK_ONLY = process.argv.includes('--check')

const INTERNAL_REPO_HEADER_RE =
  /^(#!(?:[^\r\n]*)\r?\n)?\/\*\*\r?\n \* Copyright \(c\) \d{4} Eggy\r?\n \* @author Muhammad Rendra <https:\/\/github\.com\/mnrendra>\r?\n \* @license (?:MIT|PROPRIETARY)\r?\n \*\/\r?\n/

const TEMPLATE_EXTS = new Set(['.ts', '.tsx', '.mjs'])
const EXCLUDED_FILES = new Set(['ambient.d.ts', 'tsconfig.json'])

function findTemplateSourceDir(repoRoot) {
  for (const rel of ['templates/backoffice', 'src/blueprints/templates/backoffice']) {
    const candidate = join(repoRoot, rel)
    if (existsSync(candidate)) return candidate
  }
  throw new Error(`Missing Backoffice template directory under ${repoRoot}`)
}

function collectTemplates(dir, prefix = '', out = {}) {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  )
  for (const ent of entries) {
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name
    const full = join(dir, ent.name)
    if (ent.isDirectory()) {
      collectTemplates(full, rel, out)
      continue
    }
    if (!ent.isFile()) continue
    if (EXCLUDED_FILES.has(ent.name) || ent.name.endsWith('.d.ts')) continue
    if (!TEMPLATE_EXTS.has(extname(ent.name).toLowerCase())) continue
    const raw = readFileSync(full, 'utf8')
    out[`apps/backoffice/${rel}`] = raw.replace(INTERNAL_REPO_HEADER_RE, '$1')
  }
  return out
}

const srcDir = findTemplateSourceDir(REPO_ROOT)
const manifest = collectTemplates(srcDir)
const sortedKeys = Object.keys(manifest).sort()
if (sortedKeys.length === 0) {
  throw new Error(`Backoffice template directory '${srcDir}' contains zero template files.`)
}
const ordered = {}
for (const key of sortedKeys) {
  ordered[key] = manifest[key]
}
const serialized = `${JSON.stringify(ordered, null, 2)}\n`
const outPath = join(REPO_ROOT, 'dist', 'blueprints', 'backoffice-templates.json')

if (CHECK_ONLY) {
  if (!existsSync(outPath)) {
    console.error(`Missing packed Backoffice manifest: ${outPath}`)
    process.exit(1)
  }
  const existing = readFileSync(outPath, 'utf8')
  if (existing !== serialized) {
    console.error(`Packed Backoffice manifest drift detected in ${outPath}`)
    process.exit(1)
  }
  console.log(`Verified zero-dep Backoffice template manifest (${sortedKeys.length} files).`)
} else {
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, serialized, 'utf8')
  console.log(`Packed zero-dep Backoffice template manifest (${sortedKeys.length} files) -> dist/blueprints/backoffice-templates.json`)
}
