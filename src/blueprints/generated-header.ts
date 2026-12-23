/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */

export const EGGY_GENERATED_COPYRIGHT_URL = 'https://eggy.sh'

export interface EggyGeneratedHeaderOptions {
  license?: string
  year?: number
}

export interface SpdxLicenseRenderOptions {
  license: string
  copyrightHolder: string
  year?: number
}

const SKIP_EXTENSIONS = new Set([
  '.json',
  '.svg',
  '.png',
  '.ico',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.woff',
  '.woff2',
  '.ttf',
  '.lock',
])

const JS_LIKE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.mjs',
  '.cjs',
  '.js',
  '.mts',
  '.cts',
  '.rs',
  '.go',
  '.java',
  '.kt',
  '.kts',
  '.swift',
  '.dart',
  '.cs',
  '.c',
  '.cpp',
  '.h',
])

const CSS_EXTENSIONS = new Set(['.css', '.scss'])

const HASH_EXTENSIONS = new Set([
  '.yml',
  '.yaml',
  '.toml',
  '.sh',
  '.py',
  '.rb',
])

const HASH_BASENAMES = new Set([
  'Dockerfile',
  '.dockerignore',
  '.gitignore',
  '.editorconfig',
  '.gitattributes',
  '.npmrc',
  '.prettierignore',
  '.env.example',
  'CODEOWNERS',
])

const GITHOOK_BASENAMES = new Set([
  'pre-commit',
  'pre-push',
  'pre-merge-commit',
  'post-checkout',
  'post-merge',
  'reference-transaction',
])

const SPDX_LICENSE_CATALOG: Record<
  string,
  { spdxId: string; title: string; spdxUrl: string; summary: string }
> = {
  mit: {
    spdxId: 'MIT',
    title: 'MIT License',
    spdxUrl: 'https://spdx.org/licenses/MIT.html',
    summary:
      'Permits copying, modification, merging, publication, distribution, sublicensing, and commercial use subject to retaining the copyright and license notice.',
  },
  'apache-2.0': {
    spdxId: 'Apache-2.0',
    title: 'Apache License 2.0',
    spdxUrl: 'https://spdx.org/licenses/Apache-2.0.html',
    summary:
      'Grants permissive copyright and patent licenses subject to notice preservation, modification marking, and trademark non-use rules.',
  },
  'gpl-3.0': {
    spdxId: 'GPL-3.0-only',
    title: 'GNU General Public License v3.0',
    spdxUrl: 'https://spdx.org/licenses/GPL-3.0-only.html',
    summary:
      'Strong copyleft license requiring distributed derivatives and corresponding source code to remain licensed under GPL-3.0-only.',
  },
  'gpl-3.0-only': {
    spdxId: 'GPL-3.0-only',
    title: 'GNU General Public License v3.0',
    spdxUrl: 'https://spdx.org/licenses/GPL-3.0-only.html',
    summary:
      'Strong copyleft license requiring distributed derivatives and corresponding source code to remain licensed under GPL-3.0-only.',
  },
  'mpl-2.0': {
    spdxId: 'MPL-2.0',
    title: 'Mozilla Public License 2.0',
    spdxUrl: 'https://spdx.org/licenses/MPL-2.0.html',
    summary:
      'File-level weak copyleft license permitting combination with proprietary files while keeping modified MPL-covered files under MPL-2.0.',
  },
  'bsd-3-clause': {
    spdxId: 'BSD-3-Clause',
    title: 'BSD 3-Clause License',
    spdxUrl: 'https://spdx.org/licenses/BSD-3-Clause.html',
    summary:
      'Permits source and binary redistribution with copyright retention and prohibits using contributor names for endorsement without written consent.',
  },
  isc: {
    spdxId: 'ISC',
    title: 'ISC License',
    spdxUrl: 'https://spdx.org/licenses/ISC.html',
    summary:
      'Permissive license allowing use, copying, modification, and distribution for any purpose with retention of the copyright and permission notice.',
  },
  unlicense: {
    spdxId: 'Unlicense',
    title: 'The Unlicense',
    spdxUrl: 'https://spdx.org/licenses/Unlicense.html',
    summary:
      'Dedicates the work to the public domain worldwide with an explicit fallback waiver of copyright claims where permitted by law.',
  },
}

/**
 * Normalizes a customer project license identifier for generated file headers
 * and `package.json` manifests without ever coercing proprietary (`none`) repos to MIT.
 */
export function resolveProjectLicenseLabel(license?: string | null): string {
  const raw = String(license ?? '').trim()
  if (!raw) return 'MIT'
  const lower = raw.toLowerCase()
  if (lower === 'none' || lower === 'unlicensed' || lower === 'proprietary') {
    return 'UNLICENSED'
  }
  return raw
}

/**
 * Renders a valid, self-contained SPDX license declaration for customer repositories
 * without asserting Eggy copyright ownership inside the customer's LICENSE file.
 * Returns an empty string when the customer chooses `none` / `UNLICENSED` (proprietary).
 */
export function renderSpdxLicenseContent(options: SpdxLicenseRenderOptions): string {
  const normalized = resolveProjectLicenseLabel(options.license)
  if (normalized === 'UNLICENSED') {
    return ''
  }
  const year = options.year ?? new Date().getUTCFullYear()
  const holder =
    String(options.copyrightHolder ?? '')
      .replace(/[\r\n\x00-\x1f\x7f]+/g, ' ')
      .trim() || 'Repository Owner'
  const entry = SPDX_LICENSE_CATALOG[normalized.toLowerCase()]
  const spdxId = entry?.spdxId ?? normalized
  const title = entry?.title ?? `${spdxId} License`
  const spdxUrl =
    entry?.spdxUrl ?? `https://spdx.org/licenses/${encodeURIComponent(spdxId)}.html`
  const summary =
    entry?.summary ??
    `Use, modification, and redistribution are governed exclusively by the ${spdxId} license.`

  return [
    title,
    `SPDX-License-Identifier: ${spdxId}`,
    '',
    `Copyright (c) ${year} ${holder}`,
    '',
    `This project is licensed by ${holder} under the ${title} (${spdxId}).`,
    summary,
    '',
    `The complete governing legal text of ${spdxId} is incorporated by reference`,
    `and published by the SPDX specification at: ${spdxUrl}`,
    '',
    'Disclaimer: Except where mandatory law provides otherwise, this software is',
    'distributed without express or implied warranties of merchantability, fitness',
    'for a particular purpose, or non-infringement, and the copyright holders bear',
    'no liability for claims or damages arising from its use.',
    '',
  ].join('\n')
}

function getBasename(normPath: string): string {
  const idx = normPath.lastIndexOf('/')
  return idx === -1 ? normPath : normPath.slice(idx + 1)
}

function getExtension(base: string): string {
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return ''
  return base.slice(dot).toLowerCase()
}

function insertAfterLeadingDirectives(
  content: string,
  header: string,
  preserveDockerDirectives = false
): string {
  if (content.startsWith('#!') || content.startsWith('#cloud-config')) {
    const nl = content.indexOf('\n')
    if (nl === -1) return `${content}\n${header}`
    return `${content.slice(0, nl + 1)}${header}${content.slice(nl + 1)}`
  }

  if (preserveDockerDirectives) {
    const lines = content.split('\n')
    let idx = 0
    while (
      idx < lines.length &&
      /^\s*#\s*(?:syntax|escape|check)\s*=/i.test(lines[idx] ?? '')
    ) {
      idx += 1
    }
    if (idx > 0) {
      const prefix = `${lines.slice(0, idx).join('\n')}\n`
      const rest = lines.slice(idx).join('\n')
      return `${prefix}${header}${rest}`
    }
  }

  return `${header}${content}`
}

/**
 * Stamps user-generated / scaffolded files emitted by Eggy with transparent Eggy
 * scaffolding blueprint attribution (`https://eggy.sh`, MIT blueprint engine) while
 * preserving 100% customer ownership of application code, honoring the customer's
 * chosen project license (`UNLICENSED` when `none`), leaving customer `LICENSE`
 * files untouched for SPDX compliance, and preserving shebangs, Dockerfile parser
 * directives, YAML frontmatter, `@file` AI imports, and JSON/SVG/binary integrity.
 */
export function stampEggyGeneratedFileHeader(
  relPath: string,
  content: string,
  options: EggyGeneratedHeaderOptions = {}
): string {
  if (!content) return content

  const normPath = String(relPath ?? '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
  if (!normPath) return content

  const base = getBasename(normPath)
  const ext = getExtension(base)

  // Never alter customer LICENSE files, lockfiles, declarations, migrations, or binary/JSON/SVG assets
  if (
    base === 'LICENSE' ||
    base === 'pnpm-lock.yaml' ||
    base.endsWith('.d.ts') ||
    normPath.includes('/prisma/migrations/') ||
    normPath.startsWith('prisma/migrations/') ||
    SKIP_EXTENSIONS.has(ext)
  ) {
    return content
  }

  const year = options.year ?? 2026
  const licenseLabel = resolveProjectLicenseLabel(options.license)

  // Idempotent guard
  if (
    content.includes(`Eggy (${EGGY_GENERATED_COPYRIGHT_URL})`) &&
    content.includes('Copyright (c)')
  ) {
    return content
  }

  // Markdown files: append HTML comment footer so line-1 `@import` and `---` frontmatter remain at byte 0
  if (ext === '.md') {
    const trimmed = content.trimEnd()
    return `${trimmed}\n\n<!-- Scaffolded with Eggy (${EGGY_GENERATED_COPYRIGHT_URL}) | Blueprint engine Copyright (c) ${year} Eggy (${EGGY_GENERATED_COPYRIGHT_URL}) (MIT License) | Project License: ${licenseLabel} -->\n`
  }

  // Prisma schema
  if (base === 'schema.prisma') {
    const header = [
      `/// Scaffolded with Eggy (${EGGY_GENERATED_COPYRIGHT_URL})`,
      `/// Blueprint engine Copyright (c) ${year} Eggy (${EGGY_GENERATED_COPYRIGHT_URL}) (MIT License).`,
      '/// Project source code belongs to the repository owner.',
      `/// Project License: ${licenseLabel}`,
      '',
    ].join('\n')
    return `${header}${content}`
  }

  // SQL files
  if (ext === '.sql') {
    const header = [
      `-- Scaffolded with Eggy (${EGGY_GENERATED_COPYRIGHT_URL})`,
      `-- Blueprint engine Copyright (c) ${year} Eggy (${EGGY_GENERATED_COPYRIGHT_URL}) (MIT License).`,
      '-- Project source code belongs to the repository owner.',
      `-- Project License: ${licenseLabel}`,
      '',
    ].join('\n')
    return `${header}${content}`
  }

  // CSS / SCSS files
  if (CSS_EXTENSIONS.has(ext)) {
    const header = [
      '/*!',
      ` * Scaffolded with Eggy (${EGGY_GENERATED_COPYRIGHT_URL})`,
      ` * Blueprint engine Copyright (c) ${year} Eggy (${EGGY_GENERATED_COPYRIGHT_URL}) (MIT License).`,
      ' * Project source code belongs to the repository owner.',
      ` * Project License: ${licenseLabel}`,
      ' */',
      '',
    ].join('\n')
    return `${header}${content}`
  }

  // JS / TS / Rust / Go / JVM / C-family source files
  if (JS_LIKE_EXTENSIONS.has(ext)) {
    const header = [
      '/**',
      ` * Scaffolded with Eggy (${EGGY_GENERATED_COPYRIGHT_URL})`,
      ` * Blueprint engine Copyright (c) ${year} Eggy (${EGGY_GENERATED_COPYRIGHT_URL}) (MIT License).`,
      ' * Project source code belongs to the repository owner.',
      ` * @license ${licenseLabel}`,
      ' */',
      '',
    ].join('\n')
    return insertAfterLeadingDirectives(content, header, false)
  }

  // YAML, TOML, Shell, Python, Ruby, Docker, dotfiles, & Git hooks
  const isGitHook =
    (normPath.startsWith('.githooks/') || normPath.includes('/.githooks/')) &&
    GITHOOK_BASENAMES.has(base)
  if (
    HASH_EXTENSIONS.has(ext) ||
    HASH_BASENAMES.has(base) ||
    base.startsWith('Dockerfile.') ||
    isGitHook
  ) {
    const header = [
      `# Scaffolded with Eggy (${EGGY_GENERATED_COPYRIGHT_URL})`,
      `# Blueprint engine Copyright (c) ${year} Eggy (${EGGY_GENERATED_COPYRIGHT_URL}) (MIT License).`,
      '# Project source code belongs to the repository owner.',
      `# Project License: ${licenseLabel}`,
      '',
    ].join('\n')
    return insertAfterLeadingDirectives(
      content,
      header,
      base === 'Dockerfile' || base.startsWith('Dockerfile.')
    )
  }

  return content
}
