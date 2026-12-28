/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import {
  EGGY_PRIMARY_PROJECT_TYPES,
  EGGY_PROJECT_TYPES,
  SHADCN_BASE_COLORS,
  SHADCN_BASES,
  SHADCN_CHART_COLORS,
  SHADCN_FONT_HEADINGS,
  SHADCN_FONTS,
  SHADCN_ICON_LIBRARIES,
  SHADCN_MENU_ACCENTS,
  SHADCN_MENU_COLORS,
  SHADCN_RADII,
  SHADCN_STYLES,
  SHADCN_TEMPLATES,
  SHADCN_THEMES,
  type EggyPrimaryProjectType,
  type EggyProjectType,
  type ShadcnBase,
  type ShadcnBaseColor,
  type ShadcnChartColor,
  type ShadcnFont,
  type ShadcnFontHeading,
  type ShadcnIconLibrary,
  type ShadcnMenuAccent,
  type ShadcnMenuColor,
  type ShadcnRadius,
  type ShadcnStyle,
  type ShadcnTemplate,
  type ShadcnTheme,
} from './enums/index.js'
import { GitOpsError } from './gitops.js'

/**
 * Official `shadcn` preset enumerables, strict Base62 bitpack encoder/decoder
 * (100% compatible with `@shadcn/registry` v1 `a...` and v2 `b...` preset codes),
 * and strict UI Design System scaffolding generators for `web-frontend` repositories.
 */

export {
  EGGY_PRIMARY_PROJECT_TYPES,
  EGGY_PROJECT_TYPES,
  SHADCN_BASE_COLORS,
  SHADCN_BASES,
  SHADCN_CHART_COLORS,
  SHADCN_FONT_HEADINGS,
  SHADCN_FONTS,
  SHADCN_ICON_LIBRARIES,
  SHADCN_MENU_ACCENTS,
  SHADCN_MENU_COLORS,
  SHADCN_RADII,
  SHADCN_STYLES,
  SHADCN_TEMPLATES,
  SHADCN_THEMES,
  type EggyPrimaryProjectType,
  type EggyProjectType,
  type ShadcnBase,
  type ShadcnBaseColor,
  type ShadcnChartColor,
  type ShadcnFont,
  type ShadcnFontHeading,
  type ShadcnIconLibrary,
  type ShadcnMenuAccent,
  type ShadcnMenuColor,
  type ShadcnRadius,
  type ShadcnStyle,
  type ShadcnTemplate,
  type ShadcnTheme,
}

export function projectHasWebFrontend(projectType: EggyProjectType): boolean {
  return (
    projectType === 'web-frontend' ||
    projectType === 'frontend' ||
    projectType === 'fullstack' ||
    projectType === 'mobile' ||
    projectType === 'desktop'
  )
}

export function projectHasBackend(projectType: EggyProjectType): boolean {
  return (
    projectType === 'backend' ||
    projectType === 'fullstack' ||
    projectType === 'mobile' ||
    projectType === 'desktop'
  )
}

export function projectPublishesNpmPackage(projectType: EggyProjectType): boolean {
  return projectType === 'npm-library' || projectType === 'cli'
}

export function projectPublishesDockerImage(projectType: EggyProjectType): boolean {
  return projectType === 'docker'
}

export function projectPublishesGitHubApp(projectType: EggyProjectType): boolean {
  return projectType === 'github-app'
}

export function projectPublishesGitHubAction(projectType: EggyProjectType): boolean {
  return projectType === 'github-action'
}

export function projectPublishesGitHubMarketplace(projectType: EggyProjectType): boolean {
  return projectType === 'github-app' || projectType === 'github-action'
}

export const DEFAULT_SHADCN_PRESET_CODE = 'b44FiwNyC'

const V1_CHART_COLOR_MAP: Partial<Record<ShadcnTheme, ShadcnChartColor>> = {
  neutral: 'blue',
  stone: 'lime',
  zinc: 'amber',
  mauve: 'emerald',
  olive: 'violet',
  mist: 'rose',
  taupe: 'cyan'
}

export const NAMED_SHADCN_PRESETS: Record<
  ShadcnStyle,
  {
    style: ShadcnStyle
    baseColor: ShadcnBaseColor
    theme: ShadcnTheme
    chartColor: ShadcnChartColor
    iconLibrary: ShadcnIconLibrary
    font: ShadcnFont
    fontHeading: ShadcnFontHeading
    menuAccent: ShadcnMenuAccent
    menuColor: ShadcnMenuColor
    radius: ShadcnRadius
  }
> = {
  nova: {
    style: 'nova',
    baseColor: 'neutral',
    theme: 'neutral',
    chartColor: 'neutral',
    iconLibrary: 'lucide',
    font: 'geist',
    fontHeading: 'inherit',
    menuAccent: 'subtle',
    menuColor: 'default',
    radius: 'default'
  },
  vega: {
    style: 'vega',
    baseColor: 'neutral',
    theme: 'neutral',
    chartColor: 'neutral',
    iconLibrary: 'lucide',
    font: 'inter',
    fontHeading: 'inherit',
    menuAccent: 'subtle',
    menuColor: 'default',
    radius: 'default'
  },
  maia: {
    style: 'maia',
    baseColor: 'neutral',
    theme: 'neutral',
    chartColor: 'neutral',
    iconLibrary: 'hugeicons',
    font: 'figtree',
    fontHeading: 'inherit',
    menuAccent: 'subtle',
    menuColor: 'default',
    radius: 'default'
  },
  lyra: {
    style: 'lyra',
    baseColor: 'neutral',
    theme: 'neutral',
    chartColor: 'neutral',
    iconLibrary: 'phosphor',
    font: 'jetbrains-mono',
    fontHeading: 'inherit',
    menuAccent: 'subtle',
    menuColor: 'default',
    radius: 'default'
  },
  mira: {
    style: 'mira',
    baseColor: 'neutral',
    theme: 'neutral',
    chartColor: 'neutral',
    iconLibrary: 'hugeicons',
    font: 'inter',
    fontHeading: 'inherit',
    menuAccent: 'subtle',
    menuColor: 'default',
    radius: 'default'
  },
  luma: {
    style: 'luma',
    baseColor: 'neutral',
    theme: 'neutral',
    chartColor: 'neutral',
    iconLibrary: 'lucide',
    font: 'inter',
    fontHeading: 'inherit',
    menuAccent: 'subtle',
    menuColor: 'default',
    radius: 'default'
  },
  sera: {
    style: 'sera',
    baseColor: 'taupe',
    theme: 'taupe',
    chartColor: 'taupe',
    iconLibrary: 'lucide',
    font: 'noto-sans',
    fontHeading: 'playfair-display',
    menuAccent: 'subtle',
    menuColor: 'default',
    radius: 'default'
  },
  rhea: {
    style: 'rhea',
    baseColor: 'neutral',
    theme: 'neutral',
    chartColor: 'neutral',
    iconLibrary: 'lucide',
    font: 'inter',
    fontHeading: 'inherit',
    menuAccent: 'subtle',
    menuColor: 'default',
    radius: 'default'
  }
}

interface PresetFieldSpec {
  key:
    | 'menuColor'
    | 'menuAccent'
    | 'radius'
    | 'font'
    | 'iconLibrary'
    | 'theme'
    | 'baseColor'
    | 'style'
    | 'chartColor'
    | 'fontHeading'
  values: readonly string[]
  bits: number
}

const V1_PRESET_FIELDS: readonly PresetFieldSpec[] = [
  { key: 'menuColor', values: SHADCN_MENU_COLORS, bits: 3 },
  { key: 'menuAccent', values: SHADCN_MENU_ACCENTS, bits: 3 },
  { key: 'radius', values: SHADCN_RADII, bits: 4 },
  { key: 'font', values: SHADCN_FONTS, bits: 6 },
  { key: 'iconLibrary', values: SHADCN_ICON_LIBRARIES, bits: 6 },
  { key: 'theme', values: SHADCN_THEMES, bits: 6 },
  { key: 'baseColor', values: SHADCN_BASE_COLORS, bits: 6 },
  { key: 'style', values: SHADCN_STYLES, bits: 6 }
]

const V2_PRESET_FIELDS: readonly PresetFieldSpec[] = [
  ...V1_PRESET_FIELDS,
  { key: 'chartColor', values: SHADCN_CHART_COLORS, bits: 6 },
  { key: 'fontHeading', values: SHADCN_FONT_HEADINGS, bits: 5 }
]

const BASE62_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

export interface DecodedShadcnPreset {
  presetCode: string
  style: ShadcnStyle
  baseColor: ShadcnBaseColor
  theme: ShadcnTheme
  chartColor: ShadcnChartColor
  iconLibrary: ShadcnIconLibrary
  font: ShadcnFont
  fontHeading: ShadcnFontHeading
  resolvedHeading: ShadcnFont
  radius: ShadcnRadius
  menuAccent: ShadcnMenuAccent
  menuColor: ShadcnMenuColor
}

export interface ShadcnUiConfiguration {
  presetCode: string
  style: ShadcnStyle
  base: ShadcnBase
  baseColor: ShadcnBaseColor
  theme: ShadcnTheme
  chartColor: ShadcnChartColor
  heading: ShadcnFontHeading
  font: ShadcnFont
  iconLibrary: ShadcnIconLibrary
  radius: ShadcnRadius
  menuColor: ShadcnMenuColor
  menuAccent: ShadcnMenuAccent
  template: ShadcnTemplate
  monorepo: boolean
  pointer: boolean
  rtl: boolean
}

function toBase62BigInt(num: bigint): string {
  if (num === 0n) return '0'
  let out = ''
  let n = num
  while (n > 0n) {
    out = BASE62_ALPHABET[Number(n % 62n)]! + out
    n /= 62n
  }
  return out
}

function fromBase62BigInt(str: string): bigint | null {
  if (!str) return null
  let total = 0n
  for (let i = 0; i < str.length; i += 1) {
    const idx = BASE62_ALPHABET.indexOf(str[i]!)
    if (idx === -1) return null
    total = total * 62n + BigInt(idx)
  }
  return total
}

function assertEnumValue<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  label: string
): T {
  const clean = String(raw ?? '').trim().toLowerCase()
  const found = allowed.find((v) => v === clean)
  if (!found) {
    throw new GitOpsError(
      `Invalid shadcn ${label} '${String(raw)}'. Allowed values: ${allowed.join(', ')}.`
    )
  }
  return found
}

export function validateProjectType(raw: unknown): EggyProjectType {
  const clean = String(raw ?? '').trim().toLowerCase()
  if (clean === 'general' || clean === 'default') {
    return 'general'
  }
  if (clean === 'web-frontend' || clean === 'web') {
    return 'web-frontend'
  }
  if (clean === 'frontend') {
    return 'frontend'
  }
  if (clean === 'backend' || clean === 'api' || clean === 'nestjs' || clean === 'server') {
    return 'backend'
  }
  if (clean === 'fullstack' || clean === 'full-stack') {
    return 'fullstack'
  }
  if (clean === 'mobile' || clean === 'expo' || clean === 'react-native') {
    return 'mobile'
  }
  if (clean === 'desktop' || clean === 'tauri') {
    return 'desktop'
  }
  if (clean === 'cli') {
    return 'cli'
  }
  if (clean === 'npm-library' || clean === 'npm' || clean === 'library' || clean === 'package') {
    return 'npm-library'
  }
  if (clean === 'docker' || clean === 'docker-image' || clean === 'container' || clean === 'oci') {
    return 'docker'
  }
  if (clean === 'github-app' || clean === 'gh-app' || clean === 'githubapp') {
    return 'github-app'
  }
  if (
    clean === 'github-action' ||
    clean === 'gh-action' ||
    clean === 'githubaction' ||
    clean === 'action'
  ) {
    return 'github-action'
  }
  throw new GitOpsError(
    `Invalid project type '${String(raw)}'. Allowed values: ${EGGY_PROJECT_TYPES.join(', ')}.`
  )
}

export function validateProjectTypeInput(raw: unknown): EggyProjectType {
  try {
    return validateProjectType(raw)
  } catch {
    throw new GitOpsError(
      `Invalid --project-type '${String(raw)}'. Allowed values: ${EGGY_PROJECT_TYPES.join(', ')}.`
    )
  }
}

export function encodeShadcnPresetToken(input: {
  style: ShadcnStyle
  baseColor: ShadcnBaseColor
  theme: ShadcnTheme
  chartColor: ShadcnChartColor
  iconLibrary: ShadcnIconLibrary
  font: ShadcnFont
  heading: ShadcnFontHeading
  radius: ShadcnRadius
  menuAccent: ShadcnMenuAccent
  menuColor: ShadcnMenuColor
}): string {
  const normalizedHeading: ShadcnFontHeading =
    input.heading === input.font ? 'inherit' : input.heading

  const record: Record<PresetFieldSpec['key'], string> = {
    menuColor: assertEnumValue(input.menuColor, SHADCN_MENU_COLORS, 'menu'),
    menuAccent: assertEnumValue(input.menuAccent, SHADCN_MENU_ACCENTS, 'menuAccent'),
    radius: assertEnumValue(input.radius, SHADCN_RADII, 'radius'),
    font: assertEnumValue(input.font, SHADCN_FONTS, 'font'),
    iconLibrary: assertEnumValue(input.iconLibrary, SHADCN_ICON_LIBRARIES, 'iconLibrary'),
    theme: assertEnumValue(input.theme, SHADCN_THEMES, 'theme'),
    baseColor: assertEnumValue(input.baseColor, SHADCN_BASE_COLORS, 'baseColor'),
    style: assertEnumValue(input.style, SHADCN_STYLES, 'style'),
    chartColor: assertEnumValue(input.chartColor, SHADCN_CHART_COLORS, 'chartColor'),
    fontHeading: assertEnumValue(normalizedHeading, SHADCN_FONT_HEADINGS, 'heading')
  }

  let packed = 0n
  let shift = 0n
  for (const field of V2_PRESET_FIELDS) {
    const idx = field.values.indexOf(record[field.key])
    if (idx < 0) {
      throw new GitOpsError(`Invalid value for shadcn field '${field.key}'.`)
    }
    packed += BigInt(idx) << shift
    shift += BigInt(field.bits)
  }

  return `b${toBase62BigInt(packed)}`
}

export function isShadcnPresetTokenFormat(raw: string): boolean {
  const trimmed = String(raw ?? '').trim()
  if (trimmed.length < 2 || trimmed.length > 10) return false
  const version = trimmed[0]
  if (version !== 'a' && version !== 'b') return false
  for (let i = 1; i < trimmed.length; i += 1) {
    if (!BASE62_ALPHABET.includes(trimmed[i]!)) return false
  }
  return true
}

/**
 * Decode and strictly validate an official `shadcn` preset token (`b...` v2, `a...` v1,
 * or official named preset `nova`/`vega`/`maia`/`lyra`/`mira`/`luma`/`sera`/`rhea`).
 * Rejects any token with out-of-range enum indices or trailing non-zero high bits.
 */
export function decodeShadcnPresetToken(rawCode: string): DecodedShadcnPreset {
  const code = String(rawCode ?? '').trim()
  if (!code) {
    throw new GitOpsError('Shadcn preset token must not be empty.')
  }

  const lowerNamed = code.toLowerCase() as ShadcnStyle
  if ((SHADCN_STYLES as readonly string[]).includes(lowerNamed)) {
    const named = NAMED_SHADCN_PRESETS[lowerNamed]
    const canonicalCode = encodeShadcnPresetToken({
      ...named,
      heading: named.fontHeading
    })
    return {
      presetCode: canonicalCode,
      ...named,
      resolvedHeading:
        named.fontHeading === 'inherit' ? named.font : (named.fontHeading as ShadcnFont)
    }
  }

  if (!isShadcnPresetTokenFormat(code)) {
    throw new GitOpsError(
      `Invalid official shadcn preset token '${rawCode}'. Expected a valid Base62 preset code (e.g. '${DEFAULT_SHADCN_PRESET_CODE}') or named style (${SHADCN_STYLES.join(', ')}).`
    )
  }

  const version = code[0]!
  const fields = version === 'a' ? V1_PRESET_FIELDS : V2_PRESET_FIELDS
  const decodedNum = fromBase62BigInt(code.slice(1))
  if (decodedNum === null || decodedNum < 0n) {
    throw new GitOpsError(`Invalid Base62 encoding in shadcn preset token '${rawCode}'.`)
  }

  const extracted: Record<string, string> = {}
  let remaining = decodedNum
  for (const field of fields) {
    const mask = (1n << BigInt(field.bits)) - 1n
    const idx = Number(remaining & mask)
    if (idx < 0 || idx >= field.values.length) {
      throw new GitOpsError(
        `Invalid shadcn preset token '${rawCode}': decoded '${field.key}' index ${idx} is outside official shadcn range.`
      )
    }
    extracted[field.key] = field.values[idx]!
    remaining >>= BigInt(field.bits)
  }

  if (remaining !== 0n) {
    throw new GitOpsError(
      `Invalid shadcn preset token '${rawCode}': contains unrecognized high-order bits.`
    )
  }

  const theme = extracted.theme as ShadcnTheme
  const font = extracted.font as ShadcnFont
  const chartColor: ShadcnChartColor =
    version === 'a'
      ? (V1_CHART_COLOR_MAP[theme] ?? theme)
      : (extracted.chartColor as ShadcnChartColor)
  const fontHeading: ShadcnFontHeading =
    version === 'a' ? 'inherit' : (extracted.fontHeading as ShadcnFontHeading)
  const resolvedHeading: ShadcnFont =
    fontHeading === 'inherit' ? font : (fontHeading as ShadcnFont)

  const canonicalCode = encodeShadcnPresetToken({
    style: extracted.style as ShadcnStyle,
    baseColor: extracted.baseColor as ShadcnBaseColor,
    theme,
    chartColor,
    iconLibrary: extracted.iconLibrary as ShadcnIconLibrary,
    font,
    heading: fontHeading,
    radius: extracted.radius as ShadcnRadius,
    menuAccent: extracted.menuAccent as ShadcnMenuAccent,
    menuColor: extracted.menuColor as ShadcnMenuColor
  })

  return {
    presetCode: version === 'b' ? code : canonicalCode,
    style: extracted.style as ShadcnStyle,
    baseColor: extracted.baseColor as ShadcnBaseColor,
    theme,
    chartColor,
    iconLibrary: extracted.iconLibrary as ShadcnIconLibrary,
    font,
    fontHeading,
    resolvedHeading,
    radius: extracted.radius as ShadcnRadius,
    menuAccent: extracted.menuAccent as ShadcnMenuAccent,
    menuColor: extracted.menuColor as ShadcnMenuColor
  }
}

export function createDefaultShadcnConfiguration(): ShadcnUiConfiguration {
  return {
    presetCode: DEFAULT_SHADCN_PRESET_CODE,
    style: 'maia',
    base: 'base',
    baseColor: 'neutral',
    theme: 'pink',
    chartColor: 'pink',
    heading: 'outfit',
    font: 'outfit',
    iconLibrary: 'lucide',
    radius: 'default',
    menuColor: 'default',
    menuAccent: 'subtle',
    template: 'next',
    monorepo: true,
    pointer: true,
    rtl: false
  }
}

export function validateShadcnConfiguration(
  input: Partial<ShadcnUiConfiguration> & { presetToken?: string }
): ShadcnUiConfiguration {
  const defaults = createDefaultShadcnConfiguration()
  let seed: ShadcnUiConfiguration = { ...defaults }

  if (input.presetToken?.trim()) {
    const decoded = decodeShadcnPresetToken(input.presetToken.trim())
    seed = {
      ...seed,
      presetCode: decoded.presetCode,
      style: decoded.style,
      baseColor: decoded.baseColor,
      theme: decoded.theme,
      chartColor: decoded.chartColor,
      heading: decoded.resolvedHeading,
      font: decoded.font,
      iconLibrary: decoded.iconLibrary,
      radius: decoded.radius,
      menuColor: decoded.menuColor,
      menuAccent: decoded.menuAccent
    }
  }

  const style =
    input.style !== undefined ? assertEnumValue(input.style, SHADCN_STYLES, 'style') : seed.style
  const base =
    input.base !== undefined ? assertEnumValue(input.base, SHADCN_BASES, 'base') : seed.base
  const baseColor =
    input.baseColor !== undefined
      ? assertEnumValue(input.baseColor, SHADCN_BASE_COLORS, 'baseColor')
      : seed.baseColor
  const theme =
    input.theme !== undefined ? assertEnumValue(input.theme, SHADCN_THEMES, 'theme') : seed.theme
  const chartColor =
    input.chartColor !== undefined
      ? assertEnumValue(input.chartColor, SHADCN_CHART_COLORS, 'chartColor')
      : seed.chartColor
  const font =
    input.font !== undefined ? assertEnumValue(input.font, SHADCN_FONTS, 'font') : seed.font
  const heading =
    input.heading !== undefined
      ? assertEnumValue(input.heading, SHADCN_FONT_HEADINGS, 'heading')
      : input.font !== undefined && !input.presetToken?.trim()
        ? font
        : seed.heading
  const iconLibrary =
    input.iconLibrary !== undefined
      ? assertEnumValue(input.iconLibrary, SHADCN_ICON_LIBRARIES, 'iconLibrary')
      : seed.iconLibrary
  const radius =
    input.radius !== undefined
      ? assertEnumValue(input.radius, SHADCN_RADII, 'radius')
      : seed.radius
  const menuColor =
    input.menuColor !== undefined
      ? assertEnumValue(input.menuColor, SHADCN_MENU_COLORS, 'menu')
      : seed.menuColor
  const menuAccent =
    input.menuAccent !== undefined
      ? assertEnumValue(input.menuAccent, SHADCN_MENU_ACCENTS, 'menuAccent')
      : seed.menuAccent
  const template =
    input.template !== undefined
      ? assertEnumValue(input.template, SHADCN_TEMPLATES, 'template')
      : seed.template

  const monorepo = input.monorepo !== undefined ? Boolean(input.monorepo) : seed.monorepo
  const pointer = input.pointer !== undefined ? Boolean(input.pointer) : seed.pointer
  const rtl = input.rtl !== undefined ? Boolean(input.rtl) : seed.rtl

  const presetCode = encodeShadcnPresetToken({
    style,
    baseColor,
    theme,
    chartColor,
    iconLibrary,
    font,
    heading,
    radius,
    menuAccent,
    menuColor
  })

  return {
    presetCode,
    style,
    base,
    baseColor,
    theme,
    chartColor,
    heading: heading === 'inherit' ? font : heading,
    font,
    iconLibrary,
    radius,
    menuColor,
    menuAccent,
    template,
    monorepo,
    pointer,
    rtl
  }
}

export function buildShadcnInitCommand(rawCfg: ShadcnUiConfiguration): string {
  const cfg = validateShadcnConfiguration(rawCfg)
  const parts = [
    'pnpm dlx shadcn@latest init',
    `--preset ${cfg.presetCode}`,
    `--template ${cfg.template}`
  ]
  if (cfg.base !== 'base') {
    parts.push(`--base ${cfg.base}`)
  }
  if (cfg.monorepo) {
    parts.push('--monorepo')
  }
  if (cfg.pointer) {
    parts.push('--pointer')
  }
  if (cfg.rtl) {
    parts.push('--rtl')
  }
  return parts.join(' ')
}

const BASE_NPM_PACKAGE: Record<ShadcnBase, string> = {
  base: '@base-ui/react',
  radix: 'radix-ui',
  aria: 'react-aria-components',
  'ui-sdk': '@base-ui/react'
}

const ICON_NPM_PACKAGE: Record<ShadcnIconLibrary, string> = {
  lucide: 'lucide-react',
  hugeicons: '@hugeicons/react',
  tabler: '@tabler/icons-react',
  phosphor: '@phosphor-icons/react',
  remixicon: '@remixicon/react'
}

const RADIUS_REM_MAP: Record<ShadcnRadius, string> = {
  none: '0rem',
  small: '0.45rem',
  medium: '0.5rem',
  default: '0.625rem',
  large: '0.875rem'
}

export function buildDesignSystemMarkdown(rawCfg: ShadcnUiConfiguration): string {
  const cfg = validateShadcnConfiguration(rawCfg)
  const initCmd = buildShadcnInitCommand(cfg)
  const componentsStyle = `${cfg.base}-${cfg.style}`
  const basePkg = BASE_NPM_PACKAGE[cfg.base]
  const iconPkg = ICON_NPM_PACKAGE[cfg.iconLibrary]
  const radiusRem = RADIUS_REM_MAP[cfg.radius]
  const resolvedHeading = cfg.heading === 'inherit' ? cfg.font : cfg.heading
  const addCwdFlag = cfg.monorepo ? ' -c apps/web' : ''
  const appDir = cfg.monorepo ? 'apps/web' : 'src'
  const uiDir = cfg.monorepo ? 'packages/ui' : 'src/components/ui'

  const rtlRow = cfg.rtl
    ? '| **Enable RTL Support** | `true` | `"rtl": true` — use logical CSS utilities (`ps-*`, `pe-*`, `ms-*`, `me-*`, `text-start`, `text-end`) |'
    : '| **Enable RTL Support** | `false` | `"rtl": false` — **zero RTL providers, toggles, `rtl:*` modifiers, or logical RTL class bloat** |'

  const pointerRow = cfg.pointer
    ? '| **Use Pointer on Buttons** | `true` | `button:not(:disabled), [role="button"]:not(:disabled) { cursor: pointer; }` |'
    : '| **Use Pointer on Buttons** | `false` | Default platform button cursor (do not force `cursor: pointer`) |'

  const rtlForbiddenRule = cfg.rtl
    ? `4. **Forbidden Physical LTR Classes (\`enable rtl support = true\`):** Never use \`pl-*\`, \`pr-*\`, \`ml-*\`, \`mr-*\`, \`text-left\`, or \`text-right\` in \`${appDir}/**\`. Always use logical RTL utilities (\`ps-*\`, \`pe-*\`, \`ms-*\`, \`me-*\`, \`text-start\`, \`text-end\`).`
    : `4. **Forbidden RTL Code & Bloat (\`enable rtl support = false\`):** Never set \`"rtl": true\`, never add \`DirectionProvider\` / \`direction.tsx\` / LTR-RTL toggles, and never introduce \`rtl:*\`, \`ltr:*\`, \`ps-*\`, \`pe-*\`, \`ms-*\`, \`me-*\`, \`text-start\`, or \`text-end\` classes. Use standard lean LTR Tailwind utilities (\`pl-*\`, \`pr-*\`, \`ml-*\`, \`mr-*\`, \`left-*\`, \`right-*\`, \`text-left\`, \`text-right\`).`

  return `# UI Design System Specification (Non-Negotiable)

This document defines the **immutable, zero-exception UI Design System** for this repository (\`${appDir}\`${cfg.monorepo ? ` and \`${uiDir}\`` : ''}). Every AI coding agent and human contributor modifying any frontend, component, layout, chart, or stylesheet **MUST** obey every rule in this specification without exception.

---

## 1. Canonical \`shadcn\` Preset (\`${cfg.presetCode}\`)

The UI is permanently locked to the following official \`shadcn\` preset configuration:

\`\`\`sh
${initCmd}
\`\`\`

### Locked Preset Matrix (Zero Deviation Allowed)

| Parameter | Locked Value | Enforced Configuration / Token |
| --- | --- | --- |
| **Preset Token** | \`${cfg.presetCode}\` | Official \`shadcn\` Base62 preset code |
| **Style** | \`${cfg.style}\` (\`${componentsStyle}\`) | \`"style": "${componentsStyle}"\` in \`components.json\` |
| **Base** | \`${cfg.base}\` (\`${basePkg}\`) | All interactive primitives use \`${basePkg}\` |
| **Base Color** | \`${cfg.baseColor}\` | \`"baseColor": "${cfg.baseColor}"\` in \`components.json\` |
| **Theme** | \`${cfg.theme}\` | Semantic \`--primary\` / \`--primary-foreground\` tokens from \`${cfg.theme}\` |
| **Chart Color** | \`${cfg.chartColor}\` | \`--chart-1\` through \`--chart-5\` ramp from \`${cfg.chartColor}\` |
| **Heading** | \`${resolvedHeading}\` | \`--font-heading\` locked to \`${resolvedHeading}\` |
| **Font** | \`${cfg.font}\` | Primary \`--font-sans\` / body font locked to \`${cfg.font}\` |
| **Icon Library** | \`${cfg.iconLibrary}\` (\`${iconPkg}\`) | \`"iconLibrary": "${cfg.iconLibrary}"\`; use \`${iconPkg}\` exclusively |
| **Radius** | \`${cfg.radius}\` (\`${radiusRem}\`) | \`--radius: ${radiusRem}\` with derived radius scale |
| **Menu** | \`${cfg.menuColor}\` | \`"menuColor": "${cfg.menuColor}"\` in \`components.json\` |
| **Menu Accent** | \`${cfg.menuAccent}\` | \`"menuAccent": "${cfg.menuAccent}"\` in \`components.json\` |
| **Template** | \`${cfg.template}\` | Official \`shadcn\` \`${cfg.template}\` application template |
| **Create a Monorepo** | \`${cfg.monorepo}\` | ${cfg.monorepo ? 'Workspace monorepo (`apps/*` + `packages/*`)' : 'Single-package project layout'} |
${pointerRow}
${rtlRow}

Never edit \`components.json\` or global CSS variables to weaken, replace, or drift from any value in the table above.

---

## 2. Mandatory 3-Tier Component Resolution Rule

Whenever you build, modify, or refactor any UI, you **MUST** follow this strict three-step decision hierarchy in order:

### Tier 1 — Official \`shadcn\` Component First (Mandatory)
1. Always check whether an official \`shadcn\` component exists for the UI element.
2. Install missing official \`shadcn\` components via the CLI so they inherit preset \`${cfg.presetCode}\` automatically:
   \`\`\`sh
   pnpm dlx shadcn@latest add <component>${addCwdFlag}
   \`\`\`
3. **Raw HTML interactive elements (\`<button>\`, \`<input>\`, \`<select>\`, \`<textarea>\`, \`<label>\`) are strictly forbidden in application views.** Always use the official \`shadcn\` components (\`<Button>\`, \`<Input>\`, \`<Select>\`, \`<Textarea>\`, \`<Label>\`, \`<Checkbox>\`, \`<Switch>\`, etc.).
4. **Official \`shadcn\` Semantic Toast (\`richColors\`) & Progress Primitives:** Use official \`shadcn\` \`sonner\` (\`<Toaster richColors />\`) bound to OKLCH semantic preset variables in \`globals.css\` (\`toast.success\` -> \`--toast-success-*\`, \`toast.warning\` -> \`--toast-warning-*\`, \`toast.error\` / \`toast.danger\` -> \`--toast-danger-*\` harmonized with \`--destructive\`, inheriting \`--font-sans\` and \`--radius\` in Light and Dark mode) for toast notifications, and \`progress\` (\`<Progress />\`) for route/action loading indicators. Never mutate upstream official \`shadcn\` primitives inside \`${uiDir}\`.${cfg.monorepo ? '\n5. **Monorepo Tailwind v4 Source Scanning:** Declare explicit source-folder `@source` rules (`@source "../../../../apps/*/app/**/*.{ts,tsx}";`, `@source "../../../../apps/*/components/**/*.{ts,tsx}";`, `@source "../../../../apps/*/hooks/**/*.{ts,tsx}";`, `@source "../../../../apps/*/lib/**/*.{ts,tsx}";`) in `packages/ui/src/styles/globals.css` (never unguarded `apps/**/*`, which watches `.next/dev/types/*.ts`).' : ''}

### Tier 2 — Official \`shadcn\` Alternative Composition (Mandatory Fallback)
If \`shadcn\` does not ship an exact 1-to-1 named component for a specific UI need, you **MUST** compose the closest official \`shadcn\` primitives (\`Card\`, \`Badge\`, \`Button\`, \`Alert\`, \`Tabs\`, \`Accordion\`, \`Dialog\`, \`DropdownMenu\`, \`Select\`, \`Tooltip\`, \`ScrollArea\`, \`Separator\`, \`Chart\`, etc.) without overriding preset colors, radii, fonts, or menu behavior.

### Tier 3 — Custom Component Strictly Bound to Preset \`${cfg.presetCode}\` (Last Resort Only)
Only when **neither Tier 1 nor Tier 2** can fulfill the requirement may you create a new reusable primitive in \`${uiDir}\`:
- Built on \`${basePkg}\` primitives + \`class-variance-authority\` (\`cva\`) + \`cn\` + \`data-slot="<slot>"\`.
- Styled **exclusively** with semantic CSS variables (\`bg-background\`, \`bg-card\`, \`bg-popover\`, \`bg-primary\`, \`bg-secondary\`, \`bg-muted\`, \`bg-accent\`, \`bg-destructive\`, \`text-foreground\`, \`text-muted-foreground\`, \`border-border\`, \`ring-ring\`, \`--chart-1..5\`), \`${cfg.font}\` / \`${resolvedHeading}\` typography, \`${iconPkg}\` icons, and \`${componentsStyle}\` geometry.

---

## 3. Strictly Forbidden Anti-Patterns

\`scripts/verify-design-system.mjs\` automatically enforces these invariants in CI and \`.githooks/pre-commit\`:

1. **Forbidden Rival UI / Icon Libraries:** Never install competing UI kits (\`@mui/*\`, \`@chakra-ui/*\`, \`antd\`, \`@mantine/*\`, \`@headlessui/*\`, \`daisyui\`) or non-\`${cfg.iconLibrary}\` icon packs.
2. **Forbidden Hardcoded Color Palettes:** Never use raw Tailwind color palette classes (\`bg-pink-*\`, \`text-emerald-*\`, \`border-blue-*\`, \`bg-zinc-*\`, etc.) in application components; always use semantic preset tokens.
3. **Forbidden Raw Interactive HTML Controls:** Never use raw \`<button>\`, \`<input>\`, \`<select>\`, \`<textarea>\`, or \`<label>\` elements in application views.
${rtlForbiddenRule}
5. **Forbidden Token Drift:** Never alter \`${cfg.font}\` / \`${resolvedHeading}\` fonts, \`--radius: ${radiusRem}\`, \`${cfg.baseColor}\` + \`${cfg.theme}\` / \`${cfg.chartColor}\` tokens, or \`pointer: ${cfg.pointer}\` behavior.

---

## 4. Mandatory Full-Stack UI, Layout, Optical Typography & Interaction Standards

Every scaffolded application (Landing Page, Auth Pages, Dashboard Shell, Profile, and Legal Pages — see \`eggy/FULLSTACK_APP_BLUEPRINT.md\` and \`eggy/scaffolding/fullstack-ui-blocks.tsx\`) **MUST** uphold these production UX standards:

1. **Sticky Header Hygiene — Zero Env Badges, Zero Double Naming & Theme Toggle Placement (\`sticky top-0\`):**
   - Every public/standalone page (Landing Page, \`/login\`, \`/signup\`, \`/forgot\`, \`/reset\`, \`/terms\`, \`/privacy\`, \`not-found.tsx\`, \`error.tsx\`) and every authenticated Dashboard/Backoffice view (\`DashboardPageHeader\` with \`SidebarTrigger\`, \`Breadcrumb\`, contextual actions, and \`MobileRightActivityTrigger\`) **MUST** render a sticky top header (\`sticky top-0 z-20/z-30 border-b bg-background/95 backdrop-blur-sm\`).
   - **Zero Environment / Stage Indicators in Any Header:** NEVER render runtime stage or environment badges (\`local\`, \`dev\`, \`stg\`, \`hot\`, \`prod\`, \`LOCAL\`, \`DEV\`, \`STG\`, \`HOT\`, \`PROD\`) or environment switcher dropdowns anywhere inside a top \`<header>\` (left or right) or beside auth/public brand headers. Runtime stage metadata belongs **exclusively** in the bottom row of the Left \`<SidebarFooter>\` (\`v<version>\` left + lowercase stage right, hidden when collapsed and omitted completely on \`production\`).
   - **Zero Double Naming in Dashboard Header Left (\`Breadcrumb\`):** Whenever a Left \`<Sidebar>\` is present, its top-left \`<SidebarHeader>\` already displays the Brand Mark and Application/Surface Name. Therefore, \`DashboardPageHeader\` \`<Breadcrumb>\` **MUST NEVER** repeat the application/surface name (e.g. never render \`AppName / Overview\` or \`Backoffice / Overview\`) — render only the active view/section title (\`<BreadcrumbPage className="truncate">{title}</BreadcrumbPage>\`, plus optional contextual subtitle on \`@2xl/main:block portrait:hidden\`).
   - **Theme Toggle Placement:** On standalone/public/auth/legal/docs headers without a sidebar account dropdown, keep the target-action Dark/Light Theme Toggle (\`MoonIcon\` / \`SunIcon\`) at the **far right** of the sticky header. Inside authenticated workspace/dashboard/backoffice shells that already have a bottom-left \`<SidebarFooter>\` account dropdown menu, place the Theme Toggle inside that bottom-left account dropdown menu (never duplicating it in \`DashboardPageHeader\`).
2. **Universal Standardized \`SiteLegalFooter\` & Smart \`HistoryBackButton\`:**
   - Every page and boundary (\`Landing\`, \`DashboardShell\`, \`/login\`, \`/signup\`, \`/forgot\`, \`/reset\`, \`/terms\`, \`/privacy\`, \`not-found.tsx\`, \`error.tsx\`, and \`global-error.tsx\`) **MUST** render the standardized \`<SiteLegalFooter />\` supporting \`variant="dashboard" | "standalone"\` (\`bg-background/60 px-4 py-3 md:rounded-b-xl\` inside \`<SidebarInset>\`; \`py-4\` with centered container on standalone pages, plus \`mb-(--eggy-cookie-clearance,0px)\`):
     - Left copyright text: \`© {new Date().getFullYear()} {BrandName}. All rights reserved.\` (with plain em-dash \`— {APP_VERSION}\` when version display is enabled — **never** wrap version in \`<Badge />\` or parentheses, **never** invent custom taglines like \`"Internal staff console."\` or \`"Internal use only."\`, and **never** apply \`select-none\` / \`cursor-default\`).
     - Right \`<nav>\`: clean text-only links (no stray icons or dot separators) including conditional \`Backoffice ({role})\` (for authorized staff on web), sibling surface links (\`Docs\`, \`Support\`, \`Status\`, excluding the current surface and **never** \`Studio\`), \`Terms of Service\` (\`/terms\`), \`Privacy Policy\` (\`/privacy\`), interactive \`Feedback\` modal (\`<FeedbackActionLink />\` posting to \`/api/feedback\`), and \`Cookie\` (\`<CookiePreferencesActionLink />\` reopening \`<CookieConsentDialog fallbackOnly />\`).
   - \`/terms\` and \`/privacy\` **MUST** use \`HistoryBackButton\` (\`router.back()\` when same-origin history exists, falling back to \`/\`) so clicking Back always returns the user to their exact previous page.
3. **Mandatory Collapsible Right Activity Sidebar — Collapsed by Default (\`defaultOpen={false}\`) for Notifications & Chatbox:**
   - Every authenticated workspace, dashboard, or backoffice shell (\`<SidebarProvider>\`) **MUST** wrap \`<SidebarInset>\` with a collapsible Right Activity Sidebar (\`<Sidebar side="right" variant="inset" collapsible="icon">\` inside \`<SidebarProvider defaultOpen={false} cookieName="right_sidebar_state" keyboardShortcut={false}>\`) that starts **collapsed to an icon rail by default (\`defaultOpen={false}\`)**:
     - **Top (\`<SidebarHeader>\`):** **Notifications** trigger (\`BellIcon\` + unread indicator dot/count \`<Badge>\` + \`PanelRightCloseIcon\` collapse button when expanded) opening the Notifications feed/preferences panel.
     - **Middle (\`<SidebarContent>\`):** Empty spacer while collapsed (keeping \`BellIcon\` pinned top and \`BotIcon\` pinned bottom); renders the active Notifications feed or Chatbox panel when expanded.
     - **Bottom (\`<SidebarFooter>\`):** **Chatbox / AI Assistant** trigger (\`BotIcon\` with \`text-primary\` + label + \`<Badge variant="outline">Soon</Badge>\` when chatbox is not yet ready), **mandatory even before the chatbox backend is ready** (clicking opens an interactive AI Chatbox preview / coming-soon card with \`Back to Notifications\`).
     - **Mobile / Portrait Trigger (\`<MobileRightActivityTrigger />\`):** Rendered at the far right of \`DashboardPageHeader\` (\`md:hidden\`) with \`BotIcon\` (\`text-primary\`) and unread count badge (\`99+\` cap) to open the Right Activity Sidebar drawer on narrow screens.
4. **Top-Left Brand Click -> Landing Page (\`100% Mandatory\`), Zero Redundant Sidebar \`Surfaces\` Menus, Clean Left Sidebar Footer, & Strict \`shadcn\` \`variant="inset"\` Backdrop/Radius Integrity:**
   - **Top-Left Brand Always Navigates to Landing Page:** Clicking the top-left full-circle \`BrandMark\` + App/Surface Name in **ANY** left \`<SidebarHeader>\` OR **ANY** standalone/auth/legal/error \`<header>\` **MUST** navigate directly to the Landing Page (\`/surface?to=landing\` or \`resolveStudioLandingNavigationUrl\`, \`tooltip="Back to Landing Page"\`) — NEVER switch an internal tab or trap an authenticated user on the dashboard.
   - **Zero Redundant Sibling-Surface / External Ecosystem Menus in Left \`<Sidebar>\`:** Left \`<SidebarContent>\` is strictly reserved for in-app navigation of the current surface. NEVER add a \`Surfaces\` or \`Ecosystem\` sibling-app link group (\`Docs\`, \`Support\`, \`Status\`) at the bottom of Left \`<SidebarContent>\` because \`<SiteLegalFooter />\` already renders sibling surface links on every page.
   - Sidebar bottom metadata displays \`v<version>\` aligned left and lowercase runtime stage (\`local\`, \`dev\`, \`stg\`, \`hot\`) aligned right without cards, badges, or dot separators — and hides the stage label completely in \`production\`.
   - **Strict \`Sidebar variant="inset"\` Overscroll Backdrop & Corner Radius:** Whenever an app renders \`<Sidebar variant="inset">\`, its root \`app/layout.tsx\` **MUST** declare \`has-data-[variant=inset]:bg-sidebar\` on **both** \`<html>\` and \`<body>\` so macOS/iOS elastic overscroll never exposes a contrasting black/white \`bg-background\` strip behind the inset shell. Never override \`<SidebarInset>\` with \`min-h-svh\`, \`min-h-screen\`, \`rounded-none\`, or \`m-0\` (preserve official \`shadcn\` \`md:peer-data-[variant=inset]:m-2 md:peer-data-[variant=inset]:rounded-xl\`); keep \`md:rounded-t-xl\` on the sticky \`<header>\` inside \`<SidebarInset>\` and \`md:rounded-b-xl\` on \`<SiteLegalFooter variant="dashboard">\`.
5. **${cfg.font === 'outfit' ? '100% Pure `shadcn/ui` Primitives + `Outfit` 1px Optical Baseline (`data-font-sans="outfit"`)' : `100% Pure Untouched \`shadcn/ui\` Default Controls (\`${cfg.font}\`)`}:**
   - ${cfg.font === 'outfit' ? 'Keep `Button`, `Badge`, `TabsTrigger`, `SidebarMenuButton`, `SelectTrigger`, `SelectItem`, and `DropdownMenuItem` **100% faithful to upstream `shadcn/ui`** (never add custom `pt-0 pb-1`, `pt-1.5 pb-2.5`, or `leading-none` padding overrides inside component `.tsx` files). Because Google Font `Outfit` sits ~1px below geometric center inside pills, badges, tabs, and buttons, set `data-font-sans="outfit"` on `<html>` and apply an `@layer utilities` `1px` rule in `globals.css` covering `:is([data-slot="button"], .group\\/button):not([data-size^="icon"]):not([data-variant="link"]):not(.font-mono):not(.h-auto)`, `:is([data-slot="badge"], .group\\/badge):not([data-variant="link"]):not(.font-mono)`, `[data-slot="sidebar-menu-badge"]`, `[data-slot="tabs-trigger"]`, `[data-slot="select-trigger"]`, `[data-slot="sidebar-menu-button"]`, `[data-slot="dropdown-menu-item"]`, and `[data-slot="select-item"]` (plus `--tw-translate-y: 1px; translate: var(--tw-translate-x, 0) var(--tw-translate-y, 1px);` on inline `:is(svg, [data-slot="avatar"]):not(.absolute *)`).' : `Because \`${cfg.font}\` is a non-\`Outfit\` font, keep **100% pure untouched \`shadcn/ui\` default settings** across \`Button\`, \`Badge\`, \`TabsTrigger\`, \`SidebarMenuButton\`, \`SelectTrigger\`, \`DropdownMenuItem\`, and \`globals.css\` — never add \`data-font-sans="outfit"\` or any custom optical vertical baseline/padding overrides.`}
6. **Strict Cursor & Selectable Text Hygiene, Full-Circle Brand/Avatars & Far-Right Standalone Theme Toggle:**
   - Non-clickable / non-action text (headings, paragraphs, descriptions, non-interactive badges, cards, \`BreadcrumbPage\`, sidebar version metadata, and non-toggle form \`<Label>\` / \`<FieldLabel>\` captions) **MUST** remain drag-selectable and copyable with a vertical text I-beam cursor (\`user-select: text\` and \`label { cursor: text; user-select: text; }\` — never apply \`select-none\` or \`cursor-default\` to non-action text or \`Label\`). Only clickable interactive actions (buttons, links, tabs, switches, checkboxes, comboboxes, menu items, and checkbox/switch toggle labels) use \`cursor: pointer\`.
   - Brand logo marks (\`rounded-full bg-primary text-primary-foreground\`), sidebar avatars, enlarged \`size-12\` sidebar profile popover avatars, and \`/profile\` clickable crop/pan/zoom avatars **MUST** be full circles (\`rounded-full\`, using \`p-1.5\` + \`[clip-path:circle(50%)]\` on hoverable circular avatar triggers so hover overlays never clip flat tangent edges).
   - Keep the Dark/Light Theme Toggle at the **far right** of every standalone/public/auth/legal/docs header navbar (and inside the bottom-left sidebar profile dropdown menu on authenticated workspace shells), displaying the **target action icon** (\`MoonIcon\` in light mode = switch to dark; \`SunIcon\` in dark mode = switch to light).
7. **System-Wide Synchronous Double-Submit Lock, Granular Per-Action Disabled Scoping, Optimistic Toggle Rollback & Default-Enabled 6-Digit MFA Auto-Verify:**
   - Every \`<Button>\`, \`<form>\`, and \`/auth/*\` OAuth link **MUST** block duplicate clicks/submissions synchronously in \`0ms\` on the **same** control (via capture-phase \`DoubleSubmitGuard\`, \`Button\` Promise \`inFlightRef\`, and per-action \`useRef\`/\`Set\` locks) even during the pre-paint window before React renders the loading state.
   - **Granular Per-Action Disabled Scoping:** When an action enters a loading state, **ONLY** disable controls directly belonging to that specific action (e.g., while verifying a phone OTP code, disable only the 6-digit code input, \`Verify\`, \`Cancel\`, and \`Resend\` — never disable or hide unrelated controls on the same card/page such as \`Routing Preference\`, other delivery channels, notification switches, sibling list items, or other independent operations).
   - **Optimistic Async \`<Switch>\` Toggles with Rollback-Before-Enable:** Every async \`<Switch>\` toggle **MUST** immediately disable ONLY itself AND switch visually to the target state (\`checked = nextChecked\`) as soon as clicked. If the async request fails, it **MUST** revert visually back to \`previousChecked\` **first** while still \`disabled = true\`, wait for the thumb rollback transition (\`~160ms\`) to settle, and **only then** re-enable (\`disabled = false\`).
   - Keep the 2FA \`Verify\` button **enabled by default** (\`disabled={verifying}\`), auto-verify and immediately disable with a loading spinner upon reaching 6 digits, and in Disable 2FA confirmations center both the 6-digit input field (\`mx-auto max-w-xs\`) and the \`Cancel\` + \`Confirm\` buttons (\`justify-center\`).
8. **Horizontal-Scrollable \`<TabsList>\`, Portrait Sidebar Auto-Close & Instant Client-Side View Switching:**
   - Every horizontal \`<TabsList>\` **MUST** remain single-row and horizontally scrollable in portrait/mobile (\`max-w-full justify-start flex-nowrap overflow-x-auto overflow-y-hidden\` with \`shrink-0\` \`<TabsTrigger>\` items) so overflowing tabs never wrap or spill below the tab bar.
   - Clicking any sidebar menu item in portrait mode **MUST** automatically close (\`setOpenMobile(false)\`) or collapse (\`setOpen(false)\`) the sidebar once the target view finishes loading, and dashboard route transitions should switch views instantaneously on the client with a shared SWR snapshot cache (wiped on logout/401) while keeping \`page.tsx\` and \`layout.tsx\` as fast \`React.cache\` Server Component auth guards.
9. **Universal Width & Height Scrollability, Strict \`<CardHeader>\` + \`<CardAction>\`, Multi-Column Form Row Alignment (\`min-h-5\` + \`min-w-0 content-start\`), Flex \`<Label>\` \`<span>\` Hygiene & \`@container\` Queries:**
   - **Universal Width & Height Scrollability (Zero Clipped Content):** Every flex/grid ancestor (\`<SidebarProvider>\`, \`<SidebarInset>\`, \`main\`/content wrapper, \`<CardContent>\`, \`<Tabs>\`, \`<TabsContent>\`, and every single-column \`grid\` using \`grid min-w-0 grid-cols-1\`) **MUST** declare \`min-w-0\` (\`minmax(0, 1fr)\`) so \`<Card>\` (\`overflow-hidden\`) NEVER clips wide children without scrolling. Wrap every \`<Table>\` in \`w-full min-w-0 max-w-full overflow-hidden rounded-xl border\` (so \`[data-slot="table-container"]\` scrolls horizontally cleanly) and every \`<pre>\`/\`<code>\` block in \`w-full min-w-0 max-w-full overflow-x-auto\`. Never apply \`flex-wrap\` to horizontal \`<TabsList>\`. Enforce vertical scrollability on every bounded overlay and split panel: \`max-h-[min(90svh,calc(100vh-2rem))] overflow-y-auto overflow-x-hidden\` on \`<DialogContent>\`, pinned \`<SheetHeader className="shrink-0 border-b">\` + \`min-h-0 flex-1 overflow-y-auto overflow-x-hidden\` body on \`<SheetContent>\` (using \`data-[side=right]:sm:max-w-*\` when widening right sheets), bounded \`max-height\` + \`overflow-y: auto\` on \`[data-slot="popover-content"]\` / \`[data-slot="dropdown-menu-content"]\` / \`[data-slot="select-content"]\`, and \`min-h-0 flex-1 overflow-y-auto\` on sidebar panels.
   - **Strict \`shadcn\` \`<CardHeader>\` + \`<CardAction>\` Composition:** Whenever a card header displays a badge, counter, or action button on the right, render \`<CardTitle>\`, \`<CardDescription>\`, and \`<CardAction>\` as **direct children** of \`<CardHeader>\` (never override \`<CardHeader>\` with \`flex\` or wrap a flex \`<div>\` inside \`<CardHeader>\`).
   - In every multi-column form grid (\`grid-cols-*\` / \`@*:grid-cols-*\`), all sibling \`<Input>\`, \`<SelectTrigger>\`, and \`<InputGroup>\` controls on the same row **MUST** align horizontally at the exact same top Y-coordinate (\`|topA - topB| <= 1px\`). Because \`<Badge>\` has \`h-5\` (\`20px\`) while \`<Label>\` has \`text-sm leading-none\` (\`14px\`), whenever any column in a row renders a \`<Badge>\` (such as \`optional\` or \`Recommended\`) in its label header, **every sibling \`<Label>\` / \`<FieldLabel>\` and label-header wrapper in that row MUST declare \`min-h-5\`**, and every column wrapper MUST declare \`min-w-0 content-start\`.
   - Because \`<Label>\` and \`<FieldLabel>\` use \`flex items-center gap-2\`, never place mixed text/parentheses and inline tags (\`<code>\`, \`<InlineCode>\`, \`<strong>\`, \`<a>\`) directly as multiple flex children of \`<Label>\` — always wrap inline rich prose inside a single \`<span>...</span>\` child and place parenthetical option notes in the helper text beneath the label.
   - Always apply \`w-full min-w-0 *:data-[slot=select-value]:truncate\` on \`<SelectTrigger>\` with \`w-auto min-w-(--anchor-width)\` on \`<SelectContent>\`, bound \`<DialogContent>\` with \`max-h-[min(90svh,calc(100vh-2rem))] overflow-y-auto overflow-x-hidden\`, and prefer Tailwind v4 \`@container\` responsive breakpoints (\`@xl/main:grid-cols-*\`, \`@2xl/main:grid-cols-*\`) inside dashboard shells.
10. **3-Pane Documentation Surface Architecture (Left Main Sidebar + Center Article + Right Scroll Sub-Navigation):**
   - Documentation applications (such as \`docs.eggy.sh\` across \`prod\`, \`stg\`, \`hot\`, \`dev\`, and \`local\`) **MUST** use a strict 3-pane \`shadcn\` shell locked to preset \`${cfg.presetCode}\`:
     - **Left Nav (Main Documentation Navigation):** Official \`shadcn\` \`<Sidebar variant="inset" collapsible="icon">\` with grouped navigation sections, \`⌘K\` Search trigger, portrait/mobile auto-close, and clean footer (\`v<version>\` left + lowercase stage right, hidden on \`prod\`).
     - **Center Pane (\`<SidebarInset className="@container/main ...">\`):** Sticky header with \`<SidebarTrigger />\`, \`<Breadcrumb />\`, Search \`<Dialog />\`, and far-right Dark/Light Theme Toggle (never an environment/stage badge or switcher), plus semantic prose/tables/code cards and \`<SiteLegalFooter />\`.
     - **Right Nav (Sub-Navigation & Smooth Scroll Up / Down):** Sticky \`On this page\` rail (\`<ScrollArea />\`) with reading scroll \`<Progress />\`, live scroll-spy active heading highlight via \`React.useSyncExternalStore\` (never synchronous \`setState\` in \`useEffect\`), URL \`#hash\` synchronization, and dedicated Previous/Next Section + Scroll-to-Top / Scroll-to-Bottom controls.
11. **Backoffice Default Login Hierarchy (Passkey Primary, Google & Email+Password Non-Primary):**
   - Every Backoffice (\`apps/backoffice\`) **MUST ALWAYS** provide **Passkey**, **Google**, and **Email + Password** as its 3 default login methods.
   - **Passkey** MUST be the **#1 top default CTA** styled with **primary button color (\`variant="default"\`)**, while **Google (\`variant="outline"\`)** and the **submit button below Password (\`variant="secondary"\`)** MUST **NEVER** use primary color (\`variant="default"\`).
`
}

export function buildVerifyDesignSystemScript(rawCfg: ShadcnUiConfiguration): string {
  const cfg = validateShadcnConfiguration(rawCfg)
  const componentsStyle = `${cfg.base}-${cfg.style}`
  const iconPkg = ICON_NPM_PACKAGE[cfg.iconLibrary]
  const radiusRem = RADIUS_REM_MAP[cfg.radius]

  const allIconPackages = Object.entries(ICON_NPM_PACKAGE)
    .filter(([key]) => key !== cfg.iconLibrary)
    .map(([, pkg]) => pkg)
  const forbiddenUiPrefixes = [
    '@headlessui/',
    '@mui/',
    '@chakra-ui/',
    '@mantine/',
    ...(cfg.base !== 'radix' ? ['@radix-ui/'] : []),
    ...allIconPackages
  ]

  const componentsPaths = cfg.monorepo
    ? [
        'packages/ui/components.json',
        'apps/web/components.json',
        'apps/backoffice/components.json',
      ]
    : ['components.json']

  return `import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LOCKED_PRESET = ${JSON.stringify({
    presetCode: cfg.presetCode,
    componentsStyle,
    baseColor: cfg.baseColor,
    iconLibrary: cfg.iconLibrary,
    iconPackage: iconPkg,
    radiusRem,
    menuColor: cfg.menuColor,
    menuAccent: cfg.menuAccent,
    monorepo: cfg.monorepo,
    pointer: cfg.pointer,
    rtl: cfg.rtl
  })};
const COMPONENT_JSON_PATHS = ${JSON.stringify(componentsPaths)};
const FORBIDDEN_DEP_PREFIXES = ${JSON.stringify(forbiddenUiPrefixes)};
const FORBIDDEN_DEP_EXACT = new Set(["antd", "daisyui", "react-icons"]);

const errors = [];

function fail(msg) {
  errors.push(msg);
}

function collectFiles(dirPath, ext) {
  const out = [];
  if (!existsSync(dirPath)) return out;
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "dist") continue;
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, ext));
    } else if (entry.name.endsWith(ext)) {
      out.push(full);
    }
  }
  return out;
}

if (!existsSync(join(ROOT_DIR, "eggy/DESIGN_SYSTEM.md"))) {
  fail("Missing required eggy/DESIGN_SYSTEM.md.");
}

for (const lockName of ["package-lock.json", "yarn.lock"]) {
  if (existsSync(join(ROOT_DIR, lockName))) {
    fail(\`\${lockName}: forbidden lockfile; use pnpm exclusively.\`);
  }
}

for (const [docPath, marker] of [
  ["AGENTS.md", "eggy/DESIGN_SYSTEM.md"],
  ["CLAUDE.md", "@eggy/DESIGN_SYSTEM.md"],
  ["GEMINI.md", "@eggy/DESIGN_SYSTEM.md"],
  [".github/copilot-instructions.md", "eggy/DESIGN_SYSTEM.md"],
]) {
  const full = join(ROOT_DIR, docPath);
  if (existsSync(full)) {
    const txt = readFileSync(full, "utf8");
    if (!txt.includes(marker)) {
      fail(\`\${docPath}: must reference '\${marker}'.\`);
    }
  }
}

const presentComponentConfigs = COMPONENT_JSON_PATHS.filter((p) => existsSync(join(ROOT_DIR, p)));
for (const relPath of presentComponentConfigs) {
  const cfg = JSON.parse(readFileSync(join(ROOT_DIR, relPath), "utf8"));
  const checks = [
    ["style", cfg.style, LOCKED_PRESET.componentsStyle],
    ["tailwind.baseColor", cfg.tailwind?.baseColor, LOCKED_PRESET.baseColor],
    ["tailwind.cssVariables", cfg.tailwind?.cssVariables, true],
    ["iconLibrary", cfg.iconLibrary, LOCKED_PRESET.iconLibrary],
    ["rtl", Boolean(cfg.rtl), LOCKED_PRESET.rtl],
    ["menuColor", cfg.menuColor, LOCKED_PRESET.menuColor],
    ["menuAccent", cfg.menuAccent, LOCKED_PRESET.menuAccent],
  ];
  for (const [key, actual, expected] of checks) {
    if (actual !== expected) {
      fail(\`\${relPath}: '\${key}' must be \${JSON.stringify(expected)} (got \${JSON.stringify(actual)}).\`);
    }
  }
}

const cssCandidates = [
  "packages/ui/src/styles/globals.css",
  "src/app/globals.css",
  "app/globals.css",
  "src/index.css",
];
for (const cssRel of cssCandidates) {
  const cssFull = join(ROOT_DIR, cssRel);
  if (!existsSync(cssFull)) continue;
  const css = readFileSync(cssFull, "utf8");
  if (!css.includes(\`--radius: \${LOCKED_PRESET.radiusRem};\`)) {
    fail(\`\${cssRel}: '--radius' must remain '\${LOCKED_PRESET.radiusRem}'.\`);
  }
  if (LOCKED_PRESET.pointer && !css.includes("cursor: pointer;")) {
    fail(\`\${cssRel}: missing pointer cursor rule ('use pointer on buttons = true').\`);
  }
  if (LOCKED_PRESET.monorepo && cssRel === "packages/ui/src/styles/globals.css") {
    if (!css.includes("@source") || !css.includes("apps/")) {
      fail(\`\${cssRel}: must declare Tailwind v4 '@source' scanning workspace 'apps/' templates.\`);
    }
    if (/^@source\\s+["'][^"']*apps\\/(?:\\*\\*|web\\/\\*\\*)\\/\\*\\.\\{ts,tsx\\}["']/m.test(css)) {
      fail(\`\${cssRel}: '@source' must target explicit source folders ('apps/*/app', 'apps/*/components') instead of 'apps/**/*' so '.next/dev/types/*.ts' never triggers HMR reload loops.\`);
    }
  }
}

const pkgCandidates = [
  "package.json",
  "apps/web/package.json",
  "apps/backoffice/package.json",
  "packages/ui/package.json",
];
for (const pkgRel of pkgCandidates) {
  const pkgFull = join(ROOT_DIR, pkgRel);
  if (!existsSync(pkgFull)) continue;
  const pkg = JSON.parse(readFileSync(pkgFull, "utf8"));
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  for (const dep of Object.keys(deps)) {
    if (FORBIDDEN_DEP_EXACT.has(dep) || FORBIDDEN_DEP_PREFIXES.some((p) => dep.startsWith(p))) {
      fail(\`\${pkgRel}: forbidden UI/icon dependency '\${dep}'. See DESIGN_SYSTEM.md.\`);
    }
  }
}

const appDirs = LOCKED_PRESET.monorepo
  ? ["apps/web/app", "apps/web/components", "apps/backoffice/app", "apps/backoffice/components"]
  : ["src/app", "src/components", "app", "components"];
const rawControlRe = /<(button|input|select|textarea|label|table)(?=[\\s/>])/g;
const hardcodedPaletteRe =
  /\\b(?:bg|text|border|ring|fill|stroke)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:\\d{2,3}|950)\\b/g;
const rtlBloatRe =
  /\\b(?:rtl:|ltr:|DirectionProvider|useDirection)|(?:^|[\\s"':])(?:-?(?:ps|pe|ms|me)-\\d|text-(?:start|end)|slide-(?:in-from|out-to)-(?:start|end)-)/m;
const physicalLtrRe = /\\b(?:pl|pr|ml|mr)-\\d|\\btext-(?:left|right)\\b/g;

const insetSidebarAppRoots = new Set();
for (const dirRel of appDirs) {
  for (const fullPath of collectFiles(join(ROOT_DIR, dirRel), ".tsx")) {
    const relPath = relative(ROOT_DIR, fullPath);
    if (relPath.includes("components/ui/")) continue;
    const content = readFileSync(fullPath, "utf8");
    if (content.includes('variant="inset"')) {
      if (relPath.startsWith("apps/backoffice/")) insetSidebarAppRoots.add("apps/backoffice");
      else if (relPath.startsWith("apps/web/")) insetSidebarAppRoots.add("apps/web");
      else insetSidebarAppRoots.add(".");
    }
    const insetTagMatch = content.match(/<SidebarInset\\b[^>]*>/);
    if (insetTagMatch && /\\b(?:min-h-svh|min-h-screen|rounded-none|m-0)\\b/.test(insetTagMatch[0])) {
      fail(\`\${relPath}: <SidebarInset> must not set min-h-svh, min-h-screen, rounded-none, or m-0; preserve official shadcn inset margins and rounded-xl corners. See DESIGN_SYSTEM.md.\`);
    }
    if (insetTagMatch && !/\\bmin-w-0\\b/.test(insetTagMatch[0])) {
      fail(\`\${relPath}: <SidebarInset> must include 'min-w-0' so wide tables and grids scroll instead of clipping. See DESIGN_SYSTEM.md.\`);
    }
    if (/<SidebarGroupLabel\\b[^>]*>\\s*(?:Surfaces|Ecosystem)\\s*<\\/SidebarGroupLabel>/.test(content)) {
      fail(\`\${relPath}: redundant 'Surfaces' / 'Ecosystem' menu group in left <Sidebar> is forbidden because <SiteLegalFooter /> already renders sibling surface links. See DESIGN_SYSTEM.md.\`);
    }
    const tabsListTagRe = /<TabsList\\b[^>]*>/g;
    let tlm;
    while ((tlm = tabsListTagRe.exec(content)) !== null) {
      if (/\\bflex-wrap\\b/.test(tlm[0]) && !/group-data-horizontal\\/tabs:h-auto/.test(tlm[0])) {
        const line = content.slice(0, tlm.index).split("\\n").length;
        fail(\`\${relPath}:\${line}: horizontal <TabsList> must stay single-row scrollable (never plain 'flex-wrap' which clips inside h-9 overflow-y-hidden). See DESIGN_SYSTEM.md.\`);
      }
    }
    const rawMatch = content.match(rawControlRe);
    if (rawMatch) {
      fail(\`\${relPath}: raw HTML control '\${rawMatch[0]}>' is forbidden; use official shadcn components.\`);
    }
    const colorMatch = content.match(hardcodedPaletteRe);
    if (colorMatch) {
      fail(\`\${relPath}: hardcoded Tailwind palette '\${colorMatch[0]}' is forbidden; use semantic preset tokens.\`);
    }
    const labelRe = /<(?:Field)?Label\\b[^>]*>([\\s\\S]*?)<\\/(?:Field)?Label>/g;
    let lm;
    while ((lm = labelRe.exec(content)) !== null) {
      const inner = lm[1].trim().replace(/^<[A-Z][A-Za-z0-9]*Icon\\b[^>]*\\/>\\s*/, "");
      if (/<(?:InlineCode|code|strong|em|b|i|a)\\b/.test(inner) && !/^<span\\b[\\s\\S]*<\\/span>$/.test(inner)) {
        const line = content.slice(0, lm.index).split("\\n").length;
        fail(\`\${relPath}:\${line}: wrap mixed text + inline tags inside '<Label><span>...</span></Label>' to prevent flex-column splitting.\`);
      }
    }
    const headerBlockRe = /<header\\b[\\s\\S]*?<\\/header>/g;
    let hm;
    while ((hm = headerBlockRe.exec(content)) !== null) {
      if (/<Badge\\b[^>]*>\\s*\\{(?:stage|stageLabel|activeStage)\\}\\s*<\\/Badge>/.test(hm[0])) {
        const line = content.slice(0, hm.index).split("\\n").length;
        fail(\`\${relPath}:\${line}: environment/stage <Badge> is forbidden inside <header>; show lowercase stage only in the left <SidebarFooter>. See DESIGN_SYSTEM.md.\`);
      }
    }
    if (!LOCKED_PRESET.rtl) {
      const rtlMatch = content.match(rtlBloatRe);
      if (rtlMatch) {
        fail(\`\${relPath}: RTL code/class '\${rtlMatch[0].trim()}' is forbidden ('enable rtl support = false').\`);
      }
    } else {
      const ltrMatch = content.match(physicalLtrRe);
      if (ltrMatch) {
        fail(\`\${relPath}: physical LTR class '\${ltrMatch[0]}' is forbidden when 'enable rtl support = true'.\`);
      }
    }
  }
}

for (const appRoot of insetSidebarAppRoots) {
  const layoutCandidates =
    appRoot === "."
      ? ["src/app/layout.tsx", "app/layout.tsx"]
      : [\`\${appRoot}/app/layout.tsx\`];
  for (const layoutRel of layoutCandidates) {
    const layoutFull = join(ROOT_DIR, layoutRel);
    if (!existsSync(layoutFull)) continue;
    const layoutSrc = readFileSync(layoutFull, "utf8");
    const insetBgMatches = layoutSrc.match(/has-data-\\[variant=inset\\]:bg-sidebar/g) ?? [];
    if (insetBgMatches.length < 2) {
      fail(\`\${layoutRel}: root <html> and <body> must BOTH include 'has-data-[variant=inset]:bg-sidebar' whenever <Sidebar variant="inset"> is used so overscroll never exposes bg-background.\`);
    }
  }
}

if (!LOCKED_PRESET.rtl && existsSync(join(ROOT_DIR, "packages/ui/src/components/direction.tsx"))) {
  fail("packages/ui/src/components/direction.tsx: must not exist when 'enable rtl support = false'.");
}

if (errors.length > 0) {
  console.error(\`UI Design System preset (\${LOCKED_PRESET.presetCode}) verification failed:\`);
  for (const err of errors) {
    console.error(\`  - \${err}\`);
  }
  process.exit(1);
}

console.log(\`UI Design System preset (\${LOCKED_PRESET.presetCode}) verified cleanly.\`);
`
}

export function buildNextJsBestPracticesMarkdown(rawCfg: ShadcnUiConfiguration): string {
  const cfg = validateShadcnConfiguration(rawCfg)
  const webRoot = cfg.monorepo ? 'apps/web' : '.'
  const appDir = cfg.monorepo ? 'apps/web/app' : 'src/app'
  const customHooksDir = cfg.monorepo ? 'apps/web/hooks' : 'src/hooks'
  const uiPrimitivesDir = cfg.monorepo ? 'packages/ui/src' : 'src/components/ui'

  return `# Next.js App Router Best-Practices Specification (Non-Negotiable)

This document defines the **immutable Next.js App Router architecture, React 19 purity, URL state, and technical SEO specification** for \`${webRoot}\`. Every AI coding agent and human contributor modifying Next.js routes, layouts, hooks, server actions, or components **MUST** obey every rule in this specification and pass \`node scripts/verify-nextjs-best-practices.mjs\`.

---

## 1. Official \`shadcn\` Primitives Preservation vs Custom Next.js Code

1. **Preserve Official \`shadcn\` Primitives Untouched:** Official \`shadcn\` UI primitives and hooks inside \`${uiPrimitivesDir}\` (locked to preset \`${cfg.presetCode}\` in \`DESIGN_SYSTEM.md\`) **MUST** remain faithful to upstream \`shadcn\` registry code without custom Next.js mutations.
2. **Custom Code Follows Next.js Best Practices:** Every custom composition, custom application hook (\`${customHooksDir}/*\`), App Router page, layout, Route Handler, Server Action, and data-access helper in \`${webRoot}\` **MUST** strictly follow all Next.js App Router best practices below.

---

## 2. App Router Thin RSC Shell + Client-Side First Interactive UI Architecture

1. **App Router Exclusively (Zero Pages Router):** Place all routes inside \`${appDir}\`. Legacy \`pages/\` directories and imports from \`next/router\`, \`next/head\`, or \`next/document\` are **strictly forbidden** (use \`next/navigation\`, \`next/headers\`, and the typed Metadata API).
2. **Thin Server Component Shells (\`layout.tsx\` & \`page.tsx\`):** Every \`layout.tsx\` and \`page.tsx\` inside \`${appDir}/**\` **MUST** remain a thin React Server Component (never place \`"use client"\` at the top of \`page.tsx\` or \`layout.tsx\`) focused strictly on typed Metadata/SEO, \`0ms\` \`React.cache\` cookie/session/VPN auth gates (\`?next=\` redirect), and serializable URL \`params\`/\`searchParams\` seed props.
3. **Always Client-Side First for Non-SEO Interactive UI & Highest Performance:** All interactive UI that does not require server-side SEO rendering — dashboards, backoffice consoles, data tables, filters, tabs, forms, modals, sheets, and charts — **MUST** be Client-Side First (\`"use client"\`):
   - Never block SSR TTFB by fetching multi-endpoint backend aggregations on the server for \`noindex\` dashboards or inactive tabs; stream the interactive shell immediately and fetch only the active tab/view on the client with SWR caching, hover/idle prefetching, \`AbortController\`, and targeted single-resource invalidation.
   - Code-split heavy below-the-fold client visualizations, editors, and non-active panels with \`next/dynamic\` + official \`shadcn\` \`<Skeleton>\` fallbacks.
   - Keep search/filter typing and tab switching at \`60fps\` using \`React.useDeferredValue\` and \`React.startTransition\`.

---

## 3. Data Fetching, Request Memoization & Server Boundaries

1. **Per-Request Deduplication (\`React.cache\`) & \`0ms\` Anonymous Fast-Path:** Wrap server-side session, user, and shared metadata loaders in \`cache(...)\` from \`react\` so multiple Server Components in the same render pass share a single upstream call, and immediately return \`null\` (\`0ms\`, zero API/DB/Redis lookup) whenever no session cookie is present so search crawlers and anonymous Landing Page visitors achieve near-static TTFB.
2. **Zero Request Waterfalls:** Await independent async resources (\`searchParams\`, \`params\`, \`cookies()\`, and server queries) concurrently via \`Promise.all([...])\`.
3. **Strict Server Action & \`server-only\` Module Isolation:** Modules marked \`"use server"\` **MUST ONLY** export \`async\` functions. Server-exclusive data-access/session helpers (\`lib/*-server.ts\`) **MUST** include \`import "server-only"\`, and \`"use client"\` components **MUST NEVER** import \`@workspace/core/server\` or \`*-server\` modules.
4. **Hardened Route Handlers & Request Correlation (\`X-Request-Id\`):** Declare \`export const runtime = "nodejs"\` when using Node built-ins, propagate or generate \`X-Request-Id\` across Server Components / Route Handlers to upstream backend calls, enforce \`Cache-Control: no-store\` on authenticated/mutation \`/api/*\` endpoints, and keep credentials, database drivers, and signing secrets strictly on the server.

---

## 4. React 19 Purity & External Browser Subscriptions

1. **No Synchronous \`setState\` Inside \`useEffect\`:** Never synchronize derived React state inside \`useEffect\`. Compute derived values directly during render and trigger state transitions inside user/DOM event handlers.
2. **\`React.useSyncExternalStore\` for Browser APIs:** Custom hooks in \`${customHooksDir}/*\` that read \`window.matchMedia\`, viewport dimensions, or external browser stores **MUST** use \`React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)\` with a deterministic SSR \`getServerSnapshot\` to prevent cascading renders and hydration mismatches.

---

## 5. Shareable URL-Driven State & Auth Redirect Guard

1. **Every Navigation & Interactive Action Updates the URL:** Synchronize active tabs, selected items, filters, accordions, and configurator/form views to URL query/hash parameters (\`searchParams\` + \`window.history.replaceState\` or Next.js router transitions) so users can copy and share the exact view they last saw at any moment.
2. **Authenticated URL Protection with \`?next=\` Return:** When an unauthenticated visitor opens a shared protected URL, redirect on the server to \`/login?next=<encoded-relative-url>\`. Sanitize \`next\` strictly to same-origin relative paths (rejecting \`//\`, \`/\\\\\`, control characters, and auth loops) and restore the exact shared URL immediately after manual or OAuth sign-in.

---

## 6. Technical SEO, SemVer \`v1.0.0\` Launch Gate & Resilience Boundaries

1. **Typed Metadata, Canonical URLs & Fonts in Root \`layout.tsx\`:** Configure \`metadataBase\`, \`alternates.canonical\`, title \`default\`/\`template\`, Open Graph, Twitter cards, \`Viewport\`, and \`next/font\` (\`display: "swap"\` CSS variables) in root \`${appDir}/layout.tsx\`.
2. **SemVer \`v1.0.0\`-Gated Search Indexing & 4-Environment Robots Shield:**
   - Non-production environments (\`dev.*\`, \`stg.*\`, \`hot.*\`, \`preview\`, \`localhost\`, \`*.sslip.io\`) **MUST ALWAYS** emit \`X-Robots-Tag: noindex, nofollow, noarchive, nosnippet\` and \`robots.txt\` \`Disallow: /\` so staging/dev/hotfix hosts never cause duplicate-content penalties.
   - Pre-\`v1.0.0\` (\`0.x.y\` or \`-alpha\`/\`-beta\`/\`-rc\` prereleases on production) **MUST** emit \`X-Robots-Tag: noindex, nofollow\` + \`robots: { index: false, follow: false }\` (while keeping \`/\` readable in \`robots.txt\` so Googlebot reads the \`noindex\` header without caching a 24h \`Disallow: /\` block) and return an empty \`sitemap.ts\` until \`v1.0.0\` launches.
   - Once \`>= v1.0.0\` stable ships on canonical production (\`APP_VERSION >= 1.0.0\`), automatically enable \`index: true, follow: true, max-image-preview: "large", max-snippet: -1, max-video-preview: -1\`, full \`${appDir}/sitemap.ts\`, \`${appDir}/robots.ts\`, \`${appDir}/manifest.ts\`, \`${appDir}/opengraph-image.tsx\`, and XSS-escaped Schema.org JSON-LD (\`replace(/</g, "\\\\u003c")\`) on public landing pages while keeping private/account routes (\`/api/\`, \`/dashboard\`, \`/profile\`, \`/backoffice\`, \`/auth/\`) \`noindex, nofollow\`.
3. **Mandatory App Router Resilience Boundaries:** Always maintain \`${appDir}/not-found.tsx\`, \`${appDir}/error.tsx\`, \`${appDir}/global-error.tsx\`, and route \`loading.tsx\` skeletons built exclusively with official \`shadcn\` components.

---

## 7. Hardened \`next.config.ts\` & Bundle Optimization

1. Enable \`reactStrictMode: true\` and \`poweredByHeader: false\`.
2. Configure \`images: { formats: ["image/avif", "image/webp"], remotePatterns: [...] }\` for vetted OAuth avatar hosts and \`experimental: { optimizePackageImports: [...] }\` for icon/chart packages.
3. Emit defense-in-depth HTTP Security Headers (\`Strict-Transport-Security\`, \`Content-Security-Policy\` without \`'unsafe-eval'\` in production, \`Cross-Origin-Opener-Policy: same-origin\`, \`X-Content-Type-Options: nosniff\`, \`X-Frame-Options: DENY\`, \`X-DNS-Prefetch-Control: off\`, \`Referrer-Policy\`, \`Permissions-Policy\`) and \`no-store\` caching on \`/api/:path*\`.

---

## 8. Deep AI Security Auditing (Vercel Labs Deepsec — Opt-In Pre-Release)

1. **Complement Static Checks with Full-Repo Agentic Auditing:** Next.js App Router apps (\`app/\`, Server Actions, Route Handlers, Middleware) can be audited on-demand before releases using **Vercel Labs Deepsec** (\`vercel-labs/deepsec\`, Apache-2.0) to trace multi-file auth, CSRF, and data-flow risks that static regex SAST cannot see.
2. **Use \`pnpm dlx\` with Mandatory Budget & Duration Guardrails (Zero Per-Commit AI Scans):** On \`pnpm\` repositories, always invoke \`pnpm security:deepsec\` (which executes \`pnpm dlx deepsec init --max-cost-usd 10 --max-duration 30m\`) or \`eggy vercel deepsec\` instead of bare \`npx deepsec init\` (avoids \`EBADDEVENGINES\` and unbounded LLM spend). Never trigger paid AI scans inside \`.githooks/pre-commit\` or unbudgeted CI jobs.
3. **Recommended Phased Pipeline:**
   - **Initialize / Budgeted Resume (from repo root):** \`pnpm security:deepsec\` (\`pnpm dlx deepsec init --max-cost-usd 10 --max-duration 30m\`; re-running resumes cleanly from saved checkpoints while preserving budget & duration caps).
   - **Free Pattern Scan (\`$0\`) inside \`.deepsec/\`:** \`cd .deepsec && pnpm deepsec scan\` (fast local regex/matcher discovery).
   - **False-Positive Validation inside \`.deepsec/\`:** \`cd .deepsec && pnpm deepsec revalidate\`.
   - **Diff-Scoped or Parallel Sandbox Runs inside \`.deepsec/\`:** Use \`--diff-staged\` / \`--diff-working\` / \`--diff\` for targeted branch audits, or \`cd .deepsec && pnpm deepsec sandbox process --sandboxes 10 --concurrency 4\` on Vercel Sandboxes for large monorepos.
   - **Export Actionable Findings inside \`.deepsec/\`:** \`cd .deepsec && pnpm deepsec export --format md-dir --out ./findings\` (writes to \`.deepsec/findings\`).
4. **Strict \`.deepsec/\` Exclusion & Secret Policy:** \`.deepsec/\` stores local vulnerability findings, logs, and AI Gateway credential links — it **MUST** remain in \`.gitignore\` and \`.dockerignore\`, and is fail-closed blocked from Git tracking by \`scripts/verify-security.mjs\` and \`eggy commit\`. Keep all Vercel AI Gateway or LLM keys governed by \`eggy/SECRET_ENV_POLICY.md\`.
`
}

export function buildVerifyNextJsBestPracticesScript(rawCfg: ShadcnUiConfiguration): string {
  const cfg = validateShadcnConfiguration(rawCfg)
  const webRoot = cfg.monorepo ? 'apps/web' : '.'
  const appDirCandidates = cfg.monorepo ? ['apps/web/app', 'apps/backoffice/app'] : ['src/app', 'app']
  const nextConfigCandidates = cfg.monorepo
    ? [
        'apps/web/next.config.ts',
        'apps/web/next.config.mjs',
        'apps/backoffice/next.config.ts',
        'apps/backoffice/next.config.mjs',
      ]
    : ['next.config.ts', 'next.config.mjs']
  const legacyPagesDirs = cfg.monorepo
    ? [
        'apps/web/pages',
        'apps/web/src/pages',
        'apps/backoffice/pages',
        'apps/backoffice/src/pages',
        'pages',
      ]
    : ['src/pages', 'pages']

  return `import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WEB_ROOT = ${JSON.stringify(webRoot)};
const APP_DIR_CANDIDATES = ${JSON.stringify(appDirCandidates)};
const NEXT_CONFIG_CANDIDATES = ${JSON.stringify(nextConfigCandidates)};
const LEGACY_PAGES_DIRS = ${JSON.stringify(legacyPagesDirs)};
const IS_MONOREPO = ${JSON.stringify(cfg.monorepo)};

const errors = [];

function fail(msg) {
  errors.push(msg);
}

function collectSourceFiles(dirPath) {
  const out = [];
  if (!existsSync(dirPath)) return out;
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".next" ||
      entry.name === "dist" ||
      entry.name === ".turbo"
    ) {
      continue;
    }
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\\.(?:ts|tsx|mts|mjs)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

function hasTopDirective(source, directive) {
  const lines = source.split(/\\r?\\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//") || line.startsWith("/*") || line.startsWith("*")) {
      continue;
    }
    return (
      line === \`"\${directive}"\` ||
      line === \`"\${directive}";\` ||
      line === \`'\${directive}'\` ||
      line === \`'\${directive}';\`
    );
  }
  return false;
}

if (!existsSync(join(ROOT_DIR, "eggy/NEXTJS_BEST_PRACTICES.md"))) {
  fail("Missing required eggy/NEXTJS_BEST_PRACTICES.md.");
}

for (const lockName of ["package-lock.json", "yarn.lock"]) {
  if (existsSync(join(ROOT_DIR, lockName))) {
    fail(\`\${lockName}: forbidden lockfile; use pnpm exclusively.\`);
  }
}

const docMarkers = [
  ["AGENTS.md", "eggy/NEXTJS_BEST_PRACTICES.md"],
  ["CLAUDE.md", "@eggy/NEXTJS_BEST_PRACTICES.md"],
  ["GEMINI.md", "@eggy/NEXTJS_BEST_PRACTICES.md"],
  [".github/copilot-instructions.md", "eggy/NEXTJS_BEST_PRACTICES.md"],
  ...(IS_MONOREPO ? [["apps/web/AGENTS.md", "eggy/NEXTJS_BEST_PRACTICES.md"]] : []),
];
for (const [docPath, marker] of docMarkers) {
  const full = join(ROOT_DIR, docPath);
  if (existsSync(full)) {
    const txt = readFileSync(full, "utf8");
    if (!txt.includes(marker)) {
      fail(\`\${docPath}: must reference '\${marker}'.\`);
    }
  }
}

for (const pagesRel of LEGACY_PAGES_DIRS) {
  if (existsSync(join(ROOT_DIR, pagesRel))) {
    fail(\`\${pagesRel}: legacy Pages Router directory is forbidden; use Next.js App Router exclusively.\`);
  }
}

for (const cfgRel of NEXT_CONFIG_CANDIDATES) {
  const cfgFull = join(ROOT_DIR, cfgRel);
  if (!existsSync(cfgFull)) continue;
  const txt = readFileSync(cfgFull, "utf8");
  if (!/reactStrictMode\\s*:\\s*true/.test(txt)) {
    fail(\`\${cfgRel}: must enable 'reactStrictMode: true'.\`);
  }
  if (!/poweredByHeader\\s*:\\s*false/.test(txt)) {
    fail(\`\${cfgRel}: must set 'poweredByHeader: false'.\`);
  }
  if (!txt.includes("Strict-Transport-Security")) {
    fail(\`\${cfgRel}: must configure 'Strict-Transport-Security' security header.\`);
  }
  if (!txt.includes("Content-Security-Policy")) {
    fail(\`\${cfgRel}: must configure 'Content-Security-Policy' security header.\`);
  }
}

const existingAppDirs = APP_DIR_CANDIDATES.filter((rel) => existsSync(join(ROOT_DIR, rel)));
for (const activeAppDirRel of existingAppDirs) {
  const activeAppDirFull = join(ROOT_DIR, activeAppDirRel);
  const rootLayoutFull = join(activeAppDirFull, "layout.tsx");

  if (existsSync(rootLayoutFull)) {
    const layoutTxt = readFileSync(rootLayoutFull, "utf8");
    if (!layoutTxt.includes("metadataBase")) {
      fail(\`\${activeAppDirRel}/layout.tsx: must configure 'metadataBase' for canonical & Open Graph URLs.\`);
    }
    for (const requiredBoundary of [
      "not-found.tsx",
      "error.tsx",
      "global-error.tsx",
      "robots.ts",
      "sitemap.ts",
    ]) {
      if (!existsSync(join(activeAppDirFull, requiredBoundary))) {
        fail(\`\${activeAppDirRel}/\${requiredBoundary}: missing required Next.js App Router resilience/SEO boundary.\`);
      }
    }
  }

  for (const appFile of collectSourceFiles(activeAppDirFull)) {
    const relPath = relative(ROOT_DIR, appFile);
    if (/(?:^|\\/)((?:page|layout)\\.tsx)$/.test(relPath)) {
      const src = readFileSync(appFile, "utf8");
      if (hasTopDirective(src, "use client")) {
        fail(\`\${relPath}: 'page.tsx' and 'layout.tsx' must remain Server Components (move 'use client' to leaf components).\`);
      }
    }
  }
}

if (existingAppDirs.length > 0) {
  const webScanRoots =
    WEB_ROOT === "."
      ? ["src", "app", "components", "hooks", "lib"]
          .map((rel) => join(ROOT_DIR, rel))
          .filter((dir) => existsSync(dir))
      : ["apps/web", "apps/backoffice"]
          .map((rel) => join(ROOT_DIR, rel))
          .filter((dir) => existsSync(dir));
  const scannedFiles = Array.from(
    new Set(webScanRoots.flatMap((root) => collectSourceFiles(root)))
  );
  const legacyNextImportRe = /from\\s+["']next\\/(?:router|head|document)["']/;
  for (const srcFile of scannedFiles) {
    const relPath = relative(ROOT_DIR, srcFile);
    if (relPath.includes("components/ui/") || relPath.startsWith("packages/ui/")) {
      continue;
    }
    const src = readFileSync(srcFile, "utf8");
    const legacyMatch = src.match(legacyNextImportRe);
    if (legacyMatch) {
      fail(\`\${relPath}: forbidden legacy import '\${legacyMatch[0]}'; use Next.js App Router APIs.\`);
    }
    if (hasTopDirective(src, "use client")) {
      if (
        /^\\s*import\\s+(?!type\\b)[^"']*?from\\s+["'](?:@workspace\\/core\\/server|server-only|[^"']*-server(?:\\.[jt]s)?)["']/m.test(
          src
        )
      ) {
        fail(\`\${relPath}: '"use client"' modules must never import server-only modules ('@workspace/core/server' or '*-server').\`);
      }
    }
    if (/\\/lib\\/[^/]+-server\\.ts$/.test(relPath) && !/import\\s+["']server-only["']/.test(src)) {
      fail(\`\${relPath}: server data-access modules ('lib/*-server.ts') must include 'import "server-only"'.\`);
    }
    if (hasTopDirective(src, "use server")) {
      const nonAsyncExportRe = /^export\\s+(?:const|let|var|class|function(?!\\s+async))\\b/m;
      const syncFuncExportRe = /^export\\s+function\\s+/m;
      if (nonAsyncExportRe.test(src) || syncFuncExportRe.test(src)) {
        fail(\`\${relPath}: '"use server"' modules must only export 'async function' Server Actions.\`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error("Next.js App Router best-practices verification failed:");
  for (const err of errors) {
    console.error(\`  - \${err}\`);
  }
  process.exit(1);
}

console.log("Next.js App Router best practices verified cleanly.");
`
}
