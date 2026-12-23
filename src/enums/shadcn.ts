/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Canonical Public `shadcn/ui` Visual Design System Preset Enums.
 *
 * 100% index-compatible with `@shadcn/registry` v1 (`a...`) and v2 (`b...`) Base62 preset codes.
 * Never reorder existing tuple elements.
 */

export const SHADCN_BASES = ['base', 'radix', 'aria', 'ui-sdk'] as const
export type ShadcnBase = (typeof SHADCN_BASES)[number]

export const SHADCN_STYLES = [
  'nova',
  'vega',
  'maia',
  'lyra',
  'mira',
  'luma',
  'sera',
  'rhea',
] as const
export type ShadcnStyle = (typeof SHADCN_STYLES)[number]

export const SHADCN_BASE_COLORS = [
  'neutral',
  'stone',
  'zinc',
  'gray',
  'mauve',
  'olive',
  'mist',
  'taupe',
] as const
export type ShadcnBaseColor = (typeof SHADCN_BASE_COLORS)[number]

export const SHADCN_THEMES = [
  'neutral',
  'stone',
  'zinc',
  'gray',
  'amber',
  'blue',
  'cyan',
  'emerald',
  'fuchsia',
  'green',
  'indigo',
  'lime',
  'orange',
  'pink',
  'purple',
  'red',
  'rose',
  'sky',
  'teal',
  'violet',
  'yellow',
  'mauve',
  'olive',
  'mist',
  'taupe',
] as const
export type ShadcnTheme = (typeof SHADCN_THEMES)[number]

export const SHADCN_CHART_COLORS = SHADCN_THEMES
export type ShadcnChartColor = (typeof SHADCN_CHART_COLORS)[number]

export const SHADCN_ICON_LIBRARIES = [
  'lucide',
  'hugeicons',
  'tabler',
  'phosphor',
  'remixicon',
] as const
export type ShadcnIconLibrary = (typeof SHADCN_ICON_LIBRARIES)[number]

export const SHADCN_FONTS = [
  'inter',
  'noto-sans',
  'nunito-sans',
  'figtree',
  'roboto',
  'raleway',
  'dm-sans',
  'public-sans',
  'outfit',
  'jetbrains-mono',
  'geist',
  'geist-mono',
  'lora',
  'merriweather',
  'playfair-display',
  'noto-serif',
  'roboto-slab',
  'oxanium',
  'manrope',
  'space-grotesk',
  'montserrat',
  'ibm-plex-sans',
  'source-sans-3',
  'instrument-sans',
  'eb-garamond',
  'instrument-serif',
] as const
export type ShadcnFont = (typeof SHADCN_FONTS)[number]

export const SHADCN_FONT_HEADINGS = ['inherit', ...SHADCN_FONTS] as const
export type ShadcnFontHeading = (typeof SHADCN_FONT_HEADINGS)[number]

export const SHADCN_RADII = [
  'default',
  'none',
  'small',
  'medium',
  'large',
] as const
export type ShadcnRadius = (typeof SHADCN_RADII)[number]

export const SHADCN_MENU_ACCENTS = ['subtle', 'bold'] as const
export type ShadcnMenuAccent = (typeof SHADCN_MENU_ACCENTS)[number]

export const SHADCN_MENU_COLORS = [
  'default',
  'inverted',
  'default-translucent',
  'inverted-translucent',
] as const
export type ShadcnMenuColor = (typeof SHADCN_MENU_COLORS)[number]

export const SHADCN_TEMPLATES = [
  'next',
  'start',
  'vite',
  'react-router',
  'laravel',
  'astro',
] as const
export type ShadcnTemplate = (typeof SHADCN_TEMPLATES)[number]

export const CREATE_DEFAULT_THEMES = ['dark', 'light'] as const
export type EggyCreateDefaultTheme = (typeof CREATE_DEFAULT_THEMES)[number]
