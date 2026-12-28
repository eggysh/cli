/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Client-safe & isomorphic types, ITU-T E.164 phone validators, country dial-code
 * intelligence, anti-AIT (SMS Pumping) high-risk prefix rules, and Geo-Smart
 * routing helpers for Eggy Studio and `eggy create` Full-Stack Scaffolding.
 */

import {
  MESSAGING_CHANNELS,
  MESSAGING_PURPOSES,
  MESSAGING_ROUTING_STRATEGIES,
  SMS_GATEWAY_PROVIDERS,
  TELEGRAM_GATEWAY_PROVIDERS,
  WHATSAPP_GATEWAY_PROVIDERS,
  type MessagingChannel,
  type MessagingChannelPreference,
  type MessagingPurpose,
  type MessagingRoutingStrategy,
  type SmsGatewayProvider,
  type TelegramGatewayProvider,
  type WhatsAppGatewayProvider,
} from './enums/index.js'

export {
  MESSAGING_CHANNELS,
  MESSAGING_PURPOSES,
  MESSAGING_ROUTING_STRATEGIES,
  SMS_GATEWAY_PROVIDERS,
  TELEGRAM_GATEWAY_PROVIDERS,
  WHATSAPP_GATEWAY_PROVIDERS,
  type MessagingChannel,
  type MessagingChannelPreference,
  type MessagingPurpose,
  type MessagingRoutingStrategy,
  type SmsGatewayProvider,
  type TelegramGatewayProvider,
  type WhatsAppGatewayProvider,
}

export interface PhoneCountryDescriptor {
  iso2: string
  name: string
  dialCode: string
  defaultChannel: MessagingChannel
  sampleNational: string
}

/**
 * Comprehensive global & regional ITU-T E.164 country dial-code catalog strictly sorted
 * alphabetically A -> Z by country `name` for searchable UI selectors and Geo-Smart routing.
 * Any valid ITU-T E.164 number outside this table is also accepted globally.
 */
export const COMMON_PHONE_COUNTRIES: readonly PhoneCountryDescriptor[] = (
  [
  { iso2: 'AF', name: 'Afghanistan', dialCode: '+93', defaultChannel: 'whatsapp', sampleNational: '70 123 4567' },
  { iso2: 'AL', name: 'Albania', dialCode: '+355', defaultChannel: 'whatsapp', sampleNational: '67 212 3456' },
  { iso2: 'DZ', name: 'Algeria', dialCode: '+213', defaultChannel: 'whatsapp', sampleNational: '551 23 45 67' },
  { iso2: 'AR', name: 'Argentina', dialCode: '+54', defaultChannel: 'whatsapp', sampleNational: '9 11 2345 6789' },
  { iso2: 'AM', name: 'Armenia', dialCode: '+374', defaultChannel: 'whatsapp', sampleNational: '77 123456' },
  { iso2: 'AU', name: 'Australia', dialCode: '+61', defaultChannel: 'sms', sampleNational: '412 345 678' },
  { iso2: 'AT', name: 'Austria', dialCode: '+43', defaultChannel: 'whatsapp', sampleNational: '664 123456' },
  { iso2: 'AZ', name: 'Azerbaijan', dialCode: '+994', defaultChannel: 'whatsapp', sampleNational: '40 123 45 67' },
  { iso2: 'BH', name: 'Bahrain', dialCode: '+973', defaultChannel: 'whatsapp', sampleNational: '3600 1234' },
  { iso2: 'BD', name: 'Bangladesh', dialCode: '+880', defaultChannel: 'whatsapp', sampleNational: '1812 345678' },
  { iso2: 'BE', name: 'Belgium', dialCode: '+32', defaultChannel: 'whatsapp', sampleNational: '470 12 34 56' },
  { iso2: 'BO', name: 'Bolivia', dialCode: '+591', defaultChannel: 'whatsapp', sampleNational: '71234567' },
  { iso2: 'BA', name: 'Bosnia and Herzegovina', dialCode: '+387', defaultChannel: 'whatsapp', sampleNational: '61 123 456' },
  { iso2: 'BR', name: 'Brazil', dialCode: '+55', defaultChannel: 'whatsapp', sampleNational: '11 91234 5678' },
  { iso2: 'BN', name: 'Brunei', dialCode: '+673', defaultChannel: 'whatsapp', sampleNational: '712 3456' },
  { iso2: 'BG', name: 'Bulgaria', dialCode: '+359', defaultChannel: 'whatsapp', sampleNational: '88 123 4567' },
  { iso2: 'KH', name: 'Cambodia', dialCode: '+855', defaultChannel: 'whatsapp', sampleNational: '91 234 567' },
  { iso2: 'CM', name: 'Cameroon', dialCode: '+237', defaultChannel: 'whatsapp', sampleNational: '6 71 23 45 67' },
  { iso2: 'CA', name: 'Canada', dialCode: '+1', defaultChannel: 'sms', sampleNational: '416 555 0199' },
  { iso2: 'CL', name: 'Chile', dialCode: '+56', defaultChannel: 'whatsapp', sampleNational: '9 6123 4567' },
  { iso2: 'CN', name: 'China', dialCode: '+86', defaultChannel: 'sms', sampleNational: '131 2345 6789' },
  { iso2: 'CO', name: 'Colombia', dialCode: '+57', defaultChannel: 'whatsapp', sampleNational: '300 1234567' },
  { iso2: 'CR', name: 'Costa Rica', dialCode: '+506', defaultChannel: 'whatsapp', sampleNational: '8312 3456' },
  { iso2: 'HR', name: 'Croatia', dialCode: '+385', defaultChannel: 'whatsapp', sampleNational: '91 234 5678' },
  { iso2: 'CY', name: 'Cyprus', dialCode: '+357', defaultChannel: 'whatsapp', sampleNational: '96 123456' },
  { iso2: 'CZ', name: 'Czechia', dialCode: '+420', defaultChannel: 'whatsapp', sampleNational: '601 123 456' },
  { iso2: 'DK', name: 'Denmark', dialCode: '+45', defaultChannel: 'whatsapp', sampleNational: '32 12 34 56' },
  { iso2: 'DO', name: 'Dominican Republic', dialCode: '+1809', defaultChannel: 'whatsapp', sampleNational: '234 5678' },
  { iso2: 'EC', name: 'Ecuador', dialCode: '+593', defaultChannel: 'whatsapp', sampleNational: '99 123 4567' },
  { iso2: 'EG', name: 'Egypt', dialCode: '+20', defaultChannel: 'whatsapp', sampleNational: '100 123 4567' },
  { iso2: 'SV', name: 'El Salvador', dialCode: '+503', defaultChannel: 'whatsapp', sampleNational: '7012 3456' },
  { iso2: 'EE', name: 'Estonia', dialCode: '+372', defaultChannel: 'whatsapp', sampleNational: '5123 4567' },
  { iso2: 'ET', name: 'Ethiopia', dialCode: '+251', defaultChannel: 'whatsapp', sampleNational: '91 123 4567' },
  { iso2: 'FI', name: 'Finland', dialCode: '+358', defaultChannel: 'whatsapp', sampleNational: '41 2345678' },
  { iso2: 'FR', name: 'France', dialCode: '+33', defaultChannel: 'whatsapp', sampleNational: '6 12 34 56 78' },
  { iso2: 'GE', name: 'Georgia', dialCode: '+995', defaultChannel: 'whatsapp', sampleNational: '555 12 34 56' },
  { iso2: 'DE', name: 'Germany', dialCode: '+49', defaultChannel: 'whatsapp', sampleNational: '1512 3456789' },
  { iso2: 'GH', name: 'Ghana', dialCode: '+233', defaultChannel: 'whatsapp', sampleNational: '23 123 4567' },
  { iso2: 'GR', name: 'Greece', dialCode: '+30', defaultChannel: 'whatsapp', sampleNational: '691 234 5678' },
  { iso2: 'GT', name: 'Guatemala', dialCode: '+502', defaultChannel: 'whatsapp', sampleNational: '5123 4567' },
  { iso2: 'HK', name: 'Hong Kong', dialCode: '+852', defaultChannel: 'whatsapp', sampleNational: '5123 4567' },
  { iso2: 'HU', name: 'Hungary', dialCode: '+36', defaultChannel: 'whatsapp', sampleNational: '20 123 4567' },
  { iso2: 'IS', name: 'Iceland', dialCode: '+354', defaultChannel: 'whatsapp', sampleNational: '611 1234' },
  { iso2: 'IN', name: 'India', dialCode: '+91', defaultChannel: 'whatsapp', sampleNational: '98765 43210' },
  { iso2: 'ID', name: 'Indonesia', dialCode: '+62', defaultChannel: 'whatsapp', sampleNational: '812 3456 7890' },
  { iso2: 'IE', name: 'Ireland', dialCode: '+353', defaultChannel: 'whatsapp', sampleNational: '85 012 3456' },
  { iso2: 'IL', name: 'Israel', dialCode: '+972', defaultChannel: 'whatsapp', sampleNational: '50 123 4567' },
  { iso2: 'IT', name: 'Italy', dialCode: '+39', defaultChannel: 'whatsapp', sampleNational: '312 345 6789' },
  { iso2: 'JM', name: 'Jamaica', dialCode: '+1876', defaultChannel: 'whatsapp', sampleNational: '210 1234' },
  { iso2: 'JP', name: 'Japan', dialCode: '+81', defaultChannel: 'sms', sampleNational: '90 1234 5678' },
  { iso2: 'JO', name: 'Jordan', dialCode: '+962', defaultChannel: 'whatsapp', sampleNational: '7 9012 3456' },
  { iso2: 'KZ', name: 'Kazakhstan', dialCode: '+7', defaultChannel: 'whatsapp', sampleNational: '771 000 9998' },
  { iso2: 'KE', name: 'Kenya', dialCode: '+254', defaultChannel: 'whatsapp', sampleNational: '712 123456' },
  { iso2: 'KW', name: 'Kuwait', dialCode: '+965', defaultChannel: 'whatsapp', sampleNational: '500 12345' },
  { iso2: 'LA', name: 'Laos', dialCode: '+856', defaultChannel: 'whatsapp', sampleNational: '20 23 123 456' },
  { iso2: 'LV', name: 'Latvia', dialCode: '+371', defaultChannel: 'whatsapp', sampleNational: '21 234 567' },
  { iso2: 'LB', name: 'Lebanon', dialCode: '+961', defaultChannel: 'whatsapp', sampleNational: '71 123 456' },
  { iso2: 'LT', name: 'Lithuania', dialCode: '+370', defaultChannel: 'whatsapp', sampleNational: '612 34567' },
  { iso2: 'LU', name: 'Luxembourg', dialCode: '+352', defaultChannel: 'whatsapp', sampleNational: '628 123 456' },
  { iso2: 'MO', name: 'Macau', dialCode: '+853', defaultChannel: 'whatsapp', sampleNational: '6612 3456' },
  { iso2: 'MY', name: 'Malaysia', dialCode: '+60', defaultChannel: 'whatsapp', sampleNational: '12 345 6789' },
  { iso2: 'MV', name: 'Maldives', dialCode: '+960', defaultChannel: 'whatsapp', sampleNational: '771 2345' },
  { iso2: 'MT', name: 'Malta', dialCode: '+356', defaultChannel: 'whatsapp', sampleNational: '9696 1234' },
  { iso2: 'MX', name: 'Mexico', dialCode: '+52', defaultChannel: 'whatsapp', sampleNational: '55 1234 5678' },
  { iso2: 'MN', name: 'Mongolia', dialCode: '+976', defaultChannel: 'whatsapp', sampleNational: '8812 3456' },
  { iso2: 'MA', name: 'Morocco', dialCode: '+212', defaultChannel: 'whatsapp', sampleNational: '650 123456' },
  { iso2: 'MM', name: 'Myanmar', dialCode: '+95', defaultChannel: 'whatsapp', sampleNational: '9 212 3456' },
  { iso2: 'NP', name: 'Nepal', dialCode: '+977', defaultChannel: 'whatsapp', sampleNational: '984 1234567' },
  { iso2: 'NL', name: 'Netherlands', dialCode: '+31', defaultChannel: 'whatsapp', sampleNational: '6 12345678' },
  { iso2: 'NZ', name: 'New Zealand', dialCode: '+64', defaultChannel: 'sms', sampleNational: '21 123 4567' },
  { iso2: 'NG', name: 'Nigeria', dialCode: '+234', defaultChannel: 'whatsapp', sampleNational: '802 123 4567' },
  { iso2: 'NO', name: 'Norway', dialCode: '+47', defaultChannel: 'whatsapp', sampleNational: '406 12 345' },
  { iso2: 'OM', name: 'Oman', dialCode: '+968', defaultChannel: 'whatsapp', sampleNational: '9212 3456' },
  { iso2: 'PK', name: 'Pakistan', dialCode: '+92', defaultChannel: 'whatsapp', sampleNational: '301 2345678' },
  { iso2: 'PA', name: 'Panama', dialCode: '+507', defaultChannel: 'whatsapp', sampleNational: '6123 4567' },
  { iso2: 'PY', name: 'Paraguay', dialCode: '+595', defaultChannel: 'whatsapp', sampleNational: '961 456789' },
  { iso2: 'PE', name: 'Peru', dialCode: '+51', defaultChannel: 'whatsapp', sampleNational: '912 345 678' },
  { iso2: 'PH', name: 'Philippines', dialCode: '+63', defaultChannel: 'whatsapp', sampleNational: '917 123 4567' },
  { iso2: 'PL', name: 'Poland', dialCode: '+48', defaultChannel: 'whatsapp', sampleNational: '512 345 678' },
  { iso2: 'PT', name: 'Portugal', dialCode: '+351', defaultChannel: 'whatsapp', sampleNational: '912 345 678' },
  { iso2: 'QA', name: 'Qatar', dialCode: '+974', defaultChannel: 'whatsapp', sampleNational: '3312 3456' },
  { iso2: 'RO', name: 'Romania', dialCode: '+40', defaultChannel: 'whatsapp', sampleNational: '712 034 567' },
  { iso2: 'RU', name: 'Russia', dialCode: '+7', defaultChannel: 'whatsapp', sampleNational: '912 345 6789' },
  { iso2: 'RW', name: 'Rwanda', dialCode: '+250', defaultChannel: 'whatsapp', sampleNational: '720 123 456' },
  { iso2: 'SA', name: 'Saudi Arabia', dialCode: '+966', defaultChannel: 'whatsapp', sampleNational: '50 123 4567' },
  { iso2: 'RS', name: 'Serbia', dialCode: '+381', defaultChannel: 'whatsapp', sampleNational: '60 1234567' },
  { iso2: 'SG', name: 'Singapore', dialCode: '+65', defaultChannel: 'whatsapp', sampleNational: '8123 4567' },
  { iso2: 'SK', name: 'Slovakia', dialCode: '+421', defaultChannel: 'whatsapp', sampleNational: '912 123 456' },
  { iso2: 'SI', name: 'Slovenia', dialCode: '+386', defaultChannel: 'whatsapp', sampleNational: '31 234 567' },
  { iso2: 'ZA', name: 'South Africa', dialCode: '+27', defaultChannel: 'whatsapp', sampleNational: '82 123 4567' },
  { iso2: 'KR', name: 'South Korea', dialCode: '+82', defaultChannel: 'sms', sampleNational: '10 1234 5678' },
  { iso2: 'ES', name: 'Spain', dialCode: '+34', defaultChannel: 'whatsapp', sampleNational: '612 34 56 78' },
  { iso2: 'LK', name: 'Sri Lanka', dialCode: '+94', defaultChannel: 'whatsapp', sampleNational: '71 234 5678' },
  { iso2: 'SE', name: 'Sweden', dialCode: '+46', defaultChannel: 'whatsapp', sampleNational: '70 123 45 67' },
  { iso2: 'CH', name: 'Switzerland', dialCode: '+41', defaultChannel: 'whatsapp', sampleNational: '78 123 45 67' },
  { iso2: 'TW', name: 'Taiwan', dialCode: '+886', defaultChannel: 'sms', sampleNational: '912 345 678' },
  { iso2: 'TZ', name: 'Tanzania', dialCode: '+255', defaultChannel: 'whatsapp', sampleNational: '621 234 567' },
  { iso2: 'TH', name: 'Thailand', dialCode: '+66', defaultChannel: 'whatsapp', sampleNational: '81 234 5678' },
  { iso2: 'TL', name: 'Timor-Leste', dialCode: '+670', defaultChannel: 'whatsapp', sampleNational: '7721 2345' },
  { iso2: 'TN', name: 'Tunisia', dialCode: '+216', defaultChannel: 'whatsapp', sampleNational: '20 123 456' },
  { iso2: 'TR', name: 'Turkey', dialCode: '+90', defaultChannel: 'whatsapp', sampleNational: '501 234 5678' },
  { iso2: 'UA', name: 'Ukraine', dialCode: '+380', defaultChannel: 'whatsapp', sampleNational: '50 123 4567' },
  { iso2: 'AE', name: 'United Arab Emirates', dialCode: '+971', defaultChannel: 'whatsapp', sampleNational: '50 123 4567' },
  { iso2: 'GB', name: 'United Kingdom', dialCode: '+44', defaultChannel: 'whatsapp', sampleNational: '7700 900123' },
  { iso2: 'US', name: 'United States', dialCode: '+1', defaultChannel: 'sms', sampleNational: '415 555 2671' },
  { iso2: 'UY', name: 'Uruguay', dialCode: '+598', defaultChannel: 'whatsapp', sampleNational: '94 231 234' },
  { iso2: 'UZ', name: 'Uzbekistan', dialCode: '+998', defaultChannel: 'whatsapp', sampleNational: '91 234 56 78' },
  { iso2: 'VE', name: 'Venezuela', dialCode: '+58', defaultChannel: 'whatsapp', sampleNational: '412 1234567' },
  { iso2: 'VN', name: 'Vietnam', dialCode: '+84', defaultChannel: 'whatsapp', sampleNational: '91 234 56 78' },
  { iso2: 'ZM', name: 'Zambia', dialCode: '+260', defaultChannel: 'whatsapp', sampleNational: '95 5123456' },
  { iso2: 'ZW', name: 'Zimbabwe', dialCode: '+263', defaultChannel: 'whatsapp', sampleNational: '71 234 5678' },
] satisfies PhoneCountryDescriptor[]
).sort((a, b) => a.name.localeCompare(b.name, 'en'))

const PRIMARY_ISO_FOR_SHARED_DIAL: Readonly<Record<string, string>> = {
  '+1': 'US',
  '+7': 'RU',
  '+44': 'GB',
  '+61': 'AU',
}

const COUNTRIES_BY_LONGEST_DIAL = [...COMMON_PHONE_COUNTRIES].sort((a, b) => {
  if (b.dialCode.length !== a.dialCode.length) {
    return b.dialCode.length - a.dialCode.length
  }
  const preferredIso = PRIMARY_ISO_FOR_SHARED_DIAL[a.dialCode]
  if (preferredIso) {
    if (a.iso2 === preferredIso && b.iso2 !== preferredIso) return -1
    if (b.iso2 === preferredIso && a.iso2 !== preferredIso) return 1
  }
  return a.name.localeCompare(b.name, 'en')
})

/**
 * Filters `COMMON_PHONE_COUNTRIES` by country name, ISO-2 code, or dial code
 * (with or without leading `+`), preserving strict A -> Z alphabetical order by country name.
 */
export function filterPhoneCountries(
  query: string,
  countries: readonly PhoneCountryDescriptor[] = COMMON_PHONE_COUNTRIES
): PhoneCountryDescriptor[] {
  const sorted = [...countries].sort((a, b) => a.name.localeCompare(b.name, 'en'))
  const clean = query.trim().toLowerCase()
  if (!clean) return sorted

  const digitsQuery = clean.replace(/^[+0]+/, '').replace(/[\s().-]+/g, '')
  return sorted.filter((c) => {
    const nameLower = c.name.toLowerCase()
    const isoLower = c.iso2.toLowerCase()
    const dialLower = c.dialCode.toLowerCase()
    const dialDigits = c.dialCode.slice(1)
    if (nameLower.includes(clean) || isoLower.includes(clean) || dialLower.includes(clean)) {
      return true
    }
    if (digitsQuery.length > 0 && /^\d+$/.test(digitsQuery) && dialDigits.includes(digitsQuery)) {
      return true
    }
    return false
  })
}

/**
 * Satellite, non-geographic, and international premium-rate service (IPRS) prefixes
 * frequently abused in Artificially Inflated Traffic (AIT / SMS Pumping) attacks.
 * Blocked by default unless explicitly overridden via `MESSAGING_BLOCKED_PREFIXES`.
 */
export const DEFAULT_AIT_BLOCKED_DIAL_PREFIXES = [
  '+870', // Inmarsat SNAC
  '+881', // Global Mobile Satellite System (GMSS)
  '+882', // International Networks
  '+883', // International Networks
  '+888', // Telecommunications for Disaster Relief / unassigned high-risk
  '+979', // International Premium Rate Service (IPRS)
] as const

/**
 * Regions where SMS has higher primary OTP reach than WhatsApp.
 * All other global regions default to WhatsApp-first with automatic SMS failover.
 */
export const SMS_FIRST_DIAL_PREFIXES = [
  '+1',   // US / Canada
  '+81',  // Japan
  '+82',  // South Korea
  '+61',  // Australia
  '+64',  // New Zealand
  '+886', // Taiwan
] as const

const E164_PHONE_RE = /^\+[1-9]\d{6,14}$/
const ASCII_CONTROL_RE = /[\u0000-\u001F\u007F]/
const UNICODE_BIDI_AND_ZW_RE = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g
const UNICODE_SPACE_RE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+/g
const UNICODE_DASH_RE = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]+/g

/**
 * Strips invisible copy-paste Unicode formatting marks (e.g. WhatsApp & iOS Contacts LTR/RTL wrappers),
 * converts fullwidth digits/plus to ASCII, and normalizes Unicode spaces & dashes.
 */
export function sanitizePhoneTextArtifacts(raw: string): string {
  return raw
    .replace(UNICODE_BIDI_AND_ZW_RE, '')
    .replace(/[\uFF10-\uFF19]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\uFF0B/g, '+')
    .replace(UNICODE_SPACE_RE, ' ')
    .replace(UNICODE_DASH_RE, '-')
}

export type PhoneValidationResult =
  | {
      ok: true
      e164: string
      country: PhoneCountryDescriptor | null
      dialCode: string
    }
  | {
      ok: false
      error: string
    }

/**
 * Normalizes human-formatted international phone input (e.g. `+62 812-3456-7890`,
 * `+1 (415) 555-2671`, `0044 7700 900123`) into canonical ITU-T E.164 (`+6281234567890`).
 */
export function normalizePhoneE164(raw: string): string {
  let trimmed = sanitizePhoneTextArtifacts(raw).trim()
  if (!trimmed) return ''
  // Convert international `00` call prefix to `+`
  if (trimmed.startsWith('00')) {
    trimmed = '+' + trimmed.slice(2)
  }
  const hasPlus = trimmed.startsWith('+')
  const digitsOnly = trimmed.replace(/[\s()./-]+/g, '').replace(/^\+/, '')
  return hasPlus ? `+${digitsOnly}` : digitsOnly
}

export function detectPhoneCountryDescriptor(
  e164: string
): PhoneCountryDescriptor | null {
  for (const entry of COUNTRIES_BY_LONGEST_DIAL) {
    if (e164.startsWith(entry.dialCode)) {
      return entry
    }
  }
  return null
}

/**
 * Extracts the matched dial code (from known descriptors or generic 1-3 digit prefix).
 */
export function extractPhoneDialCode(e164: string): string {
  const known = detectPhoneCountryDescriptor(e164)
  if (known) return known.dialCode
  const fallbackMatch = /^\+([1-9]\d{0,2})/.exec(e164)
  return fallbackMatch ? `+${fallbackMatch[1]}` : '+'
}

export function validatePhoneE164Input(raw: unknown): PhoneValidationResult {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Enter your phone number.' }
  }
  if (ASCII_CONTROL_RE.test(raw)) {
    return { ok: false, error: 'Phone number contains invalid characters.' }
  }
  const normalized = normalizePhoneE164(raw)
  if (!normalized) {
    return { ok: false, error: 'Enter your phone number.' }
  }
  if (!normalized.startsWith('+')) {
    return {
      ok: false,
      error: 'Include the country dial code starting with + (for example, +1 or +62).',
    }
  }
  if (!E164_PHONE_RE.test(normalized)) {
    return {
      ok: false,
      error: 'Enter a valid mobile phone number.',
    }
  }
  for (const blocked of DEFAULT_AIT_BLOCKED_DIAL_PREFIXES) {
    if (normalized.startsWith(blocked)) {
      return {
        ok: false,
        error: 'This non-geographic or premium-rate phone prefix is not supported for verification.',
      }
    }
  }
  const country = detectPhoneCountryDescriptor(normalized)
  return {
    ok: true,
    e164: normalized,
    country,
    dialCode: country ? country.dialCode : extractPhoneDialCode(normalized),
  }
}

const NO_TRUNK_ZERO_COUNTRIES = new Set<string>([
  'US',
  'CA',
  'DO',
  'JM',
  'IT',
  'SG',
  'HK',
  'MO',
  'BN',
  'NO',
  'DK',
  'ES',
  'PT',
  'PL',
  'CZ',
  'GR',
  'CY',
  'MT',
  'IS',
  'LU',
  'EE',
  'LV',
  'LT',
  'KW',
  'QA',
  'BH',
  'OM',
  'MV',
  'UY',
  'CR',
  'PA',
  'GT',
  'SV',
  'BO',
  'TL',
  'RU',
  'KZ',
])

const COUNTRY_SUBSCRIBER_BOUNDS: Readonly<Record<string, readonly [number, number]>> = {
  US: [10, 10],
  CA: [10, 10],
  DO: [7, 7],
  JM: [7, 7],
  ID: [8, 12],
  MY: [8, 10],
  SG: [8, 8],
  HK: [8, 8],
  MO: [8, 8],
  BN: [7, 7],
  PH: [10, 10],
  TH: [8, 9],
  VN: [9, 10],
  IN: [10, 10],
  PK: [10, 10],
  BD: [10, 10],
  CN: [11, 11],
  JP: [9, 10],
  KR: [9, 10],
  TW: [9, 9],
  AU: [9, 9],
  NZ: [8, 10],
  GB: [9, 10],
  DE: [8, 12],
  AT: [8, 12],
  FR: [9, 9],
  NL: [9, 9],
  BE: [9, 9],
  CH: [9, 9],
  ES: [9, 9],
  PT: [9, 9],
  IT: [8, 11],
  PL: [9, 9],
  CZ: [9, 9],
  SE: [7, 10],
  NO: [8, 8],
  DK: [8, 8],
  FI: [6, 10],
  HU: [8, 9],
  RU: [10, 10],
  KZ: [10, 10],
  TR: [10, 10],
  UA: [9, 9],
  SA: [9, 9],
  AE: [9, 9],
  IL: [8, 9],
  EG: [10, 10],
  ZA: [9, 9],
  NG: [10, 10],
  KE: [9, 9],
  BR: [10, 11],
  MX: [10, 10],
  AR: [10, 11],
  CO: [10, 10],
  CL: [9, 9],
  PE: [9, 9],
}

export function findPhoneCountryDescriptor(options: {
  countryIso?: string | null
  dialCode?: string | null
}): PhoneCountryDescriptor | null {
  const iso = options.countryIso?.trim().toUpperCase()
  if (iso) {
    const byIso = COMMON_PHONE_COUNTRIES.find((c) => c.iso2 === iso)
    if (byIso) return byIso
  }
  const dialRaw = options.dialCode?.trim()
  if (dialRaw) {
    const dial = dialRaw.startsWith('+') ? dialRaw : `+${dialRaw}`
    const preferredIso = PRIMARY_ISO_FOR_SHARED_DIAL[dial]
    if (preferredIso) {
      const primary = COMMON_PHONE_COUNTRIES.find((c) => c.iso2 === preferredIso)
      if (primary) return primary
    }
    const byDial = COMMON_PHONE_COUNTRIES.find((c) => c.dialCode === dial)
    if (byDial) return byDial
  }
  return null
}

export function getCountryNationalLengthBounds(country: PhoneCountryDescriptor): {
  minDigits: number
  maxDigits: number
  usesDomesticTrunkZero: boolean
} {
  const sampleLen = country.sampleNational.replace(/\D+/g, '').length
  const dialDigitsLen = country.dialCode.length - 1
  const explicit = COUNTRY_SUBSCRIBER_BOUNDS[country.iso2]
  const minDigits = explicit ? explicit[0] : Math.max(6, sampleLen - 1)
  const maxDigits = explicit
    ? explicit[1]
    : Math.min(15 - dialDigitsLen, Math.max(sampleLen + 1, minDigits))
  const usesDomesticTrunkZero = !NO_TRUNK_ZERO_COUNTRIES.has(country.iso2)
  return { minDigits, maxDigits, usesDomesticTrunkZero }
}

/**
 * Formats national phone digits cleanly according to the selected country's grouping pattern,
 * supporting BOTH trunk-prefixed input (e.g. `0812 3456 7890` in Indonesia, `07700 900123` in UK,
 * `8 912 345 6789` in Russia, `06 20 123 4567` in Hungary) and trunkless input (`812 3456 7890`).
 */
export function formatNationalPhoneInput(
  rawNational: string,
  country: PhoneCountryDescriptor | null
): string {
  const digits = rawNational.replace(/\D+/g, '').slice(0, 15)
  if (!digits || !country) return digits

  const baseGroups = country.sampleNational
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/\D+/g, '').length)
    .filter((len) => len > 0)

  if (baseGroups.length === 0) return digits

  let groups = [...baseGroups]
  if (country.iso2 === 'HU' && digits.startsWith('06')) {
    groups = [2, ...baseGroups]
  } else if ((country.iso2 === 'RU' || country.iso2 === 'KZ') && digits.startsWith('8')) {
    groups = [1, ...baseGroups]
  } else if (country.iso2 !== 'IT' && digits.startsWith('0')) {
    groups[0] = (groups[0] ?? 3) + 1
  }

  const chunks: string[] = []
  let cursor = 0
  for (let i = 0; i < groups.length && cursor < digits.length; i++) {
    const size = groups[i]!
    if (i === groups.length - 1) {
      chunks.push(digits.slice(cursor))
      cursor = digits.length
    } else {
      chunks.push(digits.slice(cursor, cursor + size))
      cursor += size
    }
  }
  if (cursor < digits.length) {
    chunks.push(digits.slice(cursor))
  }
  return chunks.join(' ')
}

export function getCountryPhonePlaceholder(
  country: PhoneCountryDescriptor | null
): string {
  if (!country) return '415 555 2671'
  return country.sampleNational
}

function stripCountryAndTrunkToSubscriberDigits(
  rawDigits: string,
  country: PhoneCountryDescriptor
): string {
  let digits = rawDigits.replace(/\D+/g, '')
  if (!digits) return ''

  const dialDigits = country.dialCode.slice(1)
  const { minDigits, maxDigits } = getCountryNationalLengthBounds(country)

  if (country.iso2 === 'HU') {
    if (digits.startsWith('36') && digits.length > maxDigits && digits.length - 2 >= minDigits) {
      digits = digits.slice(2)
    }
    if (digits.startsWith('06') && digits.length - 2 >= minDigits) {
      return digits.slice(2)
    }
    if (digits.startsWith('0') && digits.length - 1 >= minDigits) {
      return digits.slice(1)
    }
    return digits
  }

  if (country.iso2 === 'RU' || country.iso2 === 'KZ') {
    if ((digits.startsWith('8') || digits.startsWith('7')) && digits.length === 11) {
      return digits.slice(1)
    }
    return digits
  }

  if (country.iso2 === 'IT') {
    if (
      digits.startsWith('39') &&
      !digits.startsWith('390') &&
      digits.length > maxDigits &&
      digits.length - 2 >= minDigits
    ) {
      return digits.slice(2)
    }
    return digits
  }

  if (country.dialCode === '+1') {
    if (digits.startsWith('1') && digits.length === 11) {
      return digits.slice(1)
    }
    if (digits.startsWith('0') && digits.length > minDigits) {
      return digits.slice(1)
    }
    return digits
  }

  // Standard countries: accept leading domestic trunk `0` (e.g. `0812...`), trunkless (`812...`),
  // or pasted country dial prefix without `+` (`62812...`, `62-812-345-6789`, or `620812...`).
  if (digits.startsWith('0')) {
    return digits.replace(/^0/, '')
  }

  const unambiguousCountryMobilePrefix =
    (country.iso2 === 'ID' && digits.startsWith('628') && digits.length >= 10) ||
    (country.iso2 === 'MY' && digits.startsWith('601') && digits.length >= 10) ||
    (country.iso2 === 'GB' && digits.startsWith('447') && digits.length >= 11) ||
    (country.iso2 === 'DE' && digits.startsWith('491') && digits.length >= 11)

  if (
    digits.startsWith(dialDigits) &&
    digits.length - dialDigits.length >= minDigits &&
    (digits.length > maxDigits || unambiguousCountryMobilePrefix)
  ) {
    let afterDial = digits.slice(dialDigits.length)
    if (afterDial.startsWith('0') && afterDial.length - 1 >= minDigits) {
      afterDial = afterDial.slice(1)
    }
    return afterDial
  }

  return digits
}

/**
 * Extracts clean national subscriber digits (e.g. `0812 3456 7890` or `0812-3456-7890`
 * or `+62 0812-3456-7890` -> `81234567890`) and detects any embedded international `+` country code.
 */
export function extractNormalizedNationalSubscriber(
  rawInput: string,
  options?: {
    countryIso?: string | null
    dialCode?: string | null
  }
): {
  subscriberDigits: string
  detectedCountry: PhoneCountryDescriptor | null
} {
  const cleaned = sanitizePhoneTextArtifacts(rawInput).trim()
  const selectedCountry = findPhoneCountryDescriptor({
    countryIso: options?.countryIso,
    dialCode: options?.dialCode,
  })
  if (!cleaned) {
    return { subscriberDigits: '', detectedCountry: selectedCountry }
  }

  if (cleaned.startsWith('+') || cleaned.startsWith('00')) {
    const withPlus = cleaned.startsWith('00') ? `+${cleaned.slice(2)}` : cleaned
    const compact = `+${withPlus.replace(/[^\d]+/g, '')}`
    const matchedCountry =
      selectedCountry && compact.startsWith(selectedCountry.dialCode)
        ? selectedCountry
        : detectPhoneCountryDescriptor(compact)
    if (matchedCountry) {
      const afterDial = compact.slice(matchedCountry.dialCode.length)
      return {
        subscriberDigits: stripCountryAndTrunkToSubscriberDigits(
          afterDial,
          matchedCountry
        ).slice(0, 15),
        detectedCountry: matchedCountry,
      }
    }
    return {
      subscriberDigits: compact.replace(/^\+/, '').slice(0, 15),
      detectedCountry: selectedCountry,
    }
  }

  if (selectedCountry) {
    return {
      subscriberDigits: stripCountryAndTrunkToSubscriberDigits(
        cleaned,
        selectedCountry
      ).slice(0, 15),
      detectedCountry: selectedCountry,
    }
  }

  return {
    subscriberDigits: cleaned.replace(/\D+/g, '').replace(/^0/, '').slice(0, 15),
    detectedCountry: null,
  }
}

const TIMEZONE_TO_COUNTRY_ISO: Readonly<Record<string, string>> = {
  'Asia/Jakarta': 'ID',
  'Asia/Pontianak': 'ID',
  'Asia/Makassar': 'ID',
  'Asia/Ujung_Pandang': 'ID',
  'Asia/Jayapura': 'ID',
  'Asia/Singapore': 'SG',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Kuching': 'MY',
  'Asia/Brunei': 'BN',
  'Asia/Manila': 'PH',
  'Asia/Bangkok': 'TH',
  'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Saigon': 'VN',
  'Asia/Phnom_Penh': 'KH',
  'Asia/Vientiane': 'LA',
  'Asia/Yangon': 'MM',
  'Asia/Rangoon': 'MM',
  'Asia/Dili': 'TL',
  'Asia/Tokyo': 'JP',
  'Asia/Seoul': 'KR',
  'Asia/Taipei': 'TW',
  'Asia/Hong_Kong': 'HK',
  'Asia/Macau': 'MO',
  'Asia/Shanghai': 'CN',
  'Asia/Chongqing': 'CN',
  'Asia/Urumqi': 'CN',
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Karachi': 'PK',
  'Asia/Dhaka': 'BD',
  'Asia/Colombo': 'LK',
  'Asia/Kathmandu': 'NP',
  'Asia/Katmandu': 'NP',
  'Asia/Tashkent': 'UZ',
  'Asia/Baku': 'AZ',
  'Asia/Tbilisi': 'GE',
  'Asia/Yerevan': 'AM',
  'Asia/Dubai': 'AE',
  'Asia/Riyadh': 'SA',
  'Asia/Qatar': 'QA',
  'Asia/Kuwait': 'KW',
  'Asia/Bahrain': 'BH',
  'Asia/Muscat': 'OM',
  'Asia/Jerusalem': 'IL',
  'Asia/Amman': 'JO',
  'Asia/Beirut': 'LB',
  'Europe/Istanbul': 'TR',
  'Europe/London': 'GB',
  'Europe/Dublin': 'IE',
  'Europe/Berlin': 'DE',
  'Europe/Vienna': 'AT',
  'Europe/Zurich': 'CH',
  'Europe/Paris': 'FR',
  'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE',
  'Europe/Luxembourg': 'LU',
  'Europe/Madrid': 'ES',
  'Europe/Lisbon': 'PT',
  'Europe/Rome': 'IT',
  'Europe/Warsaw': 'PL',
  'Europe/Prague': 'CZ',
  'Europe/Bratislava': 'SK',
  'Europe/Budapest': 'HU',
  'Europe/Bucharest': 'RO',
  'Europe/Sofia': 'BG',
  'Europe/Athens': 'GR',
  'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO',
  'Europe/Copenhagen': 'DK',
  'Europe/Helsinki': 'FI',
  'Europe/Tallinn': 'EE',
  'Europe/Riga': 'LV',
  'Europe/Vilnius': 'LT',
  'Europe/Kyiv': 'UA',
  'Europe/Kiev': 'UA',
  'Europe/Moscow': 'RU',
  'Asia/Almaty': 'KZ',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'Australia/Brisbane': 'AU',
  'Australia/Perth': 'AU',
  'Australia/Adelaide': 'AU',
  'Australia/Darwin': 'AU',
  'Australia/Hobart': 'AU',
  'Pacific/Auckland': 'NZ',
  'Pacific/Honolulu': 'US',
  'Africa/Cairo': 'EG',
  'Africa/Johannesburg': 'ZA',
  'Africa/Lagos': 'NG',
  'Africa/Nairobi': 'KE',
  'Africa/Casablanca': 'MA',
  'Africa/Accra': 'GH',
  'Africa/Addis_Ababa': 'ET',
  'Africa/Dar_es_Salaam': 'TZ',
  'Africa/Algiers': 'DZ',
  'Africa/Tunis': 'TN',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Edmonton': 'CA',
  'America/Winnipeg': 'CA',
  'America/Halifax': 'CA',
  'America/Sao_Paulo': 'BR',
  'America/Mexico_City': 'MX',
  'America/Argentina/Buenos_Aires': 'AR',
  'America/Bogota': 'CO',
  'America/Santiago': 'CL',
  'America/Lima': 'PE',
  'America/Montevideo': 'UY',
  'America/Guayaquil': 'EC',
  'America/Caracas': 'VE',
  'America/Panama': 'PA',
  'America/Costa_Rica': 'CR',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Anchorage': 'US',
  'America/Detroit': 'US',
  'America/Indiana/Indianapolis': 'US',
  'America/Kentucky/Louisville': 'US',
  'US/Eastern': 'US',
  'US/Central': 'US',
  'US/Mountain': 'US',
  'US/Pacific': 'US',
  'Europe/Belfast': 'GB',
}

const LANGUAGE_TO_COUNTRY_ISO: Readonly<Record<string, string>> = {
  id: 'ID',
  ms: 'MY',
  ja: 'JP',
  ko: 'KR',
  vi: 'VN',
  th: 'TH',
  tl: 'PH',
  fil: 'PH',
  hi: 'IN',
  tr: 'TR',
  pl: 'PL',
  nl: 'NL',
  sv: 'SE',
  no: 'NO',
  nb: 'NO',
  da: 'DK',
  fi: 'FI',
  cs: 'CZ',
  hu: 'HU',
  ro: 'RO',
  uk: 'UA',
}

/**
 * Best-effort client-side country detector from browser IANA timezone & BCP-47 locale
 * (used strictly after hydration so SSR remains 100% deterministic).
 */
export function detectCountryFromTimezoneOrLocale(options: {
  timeZone?: string | null
  locale?: string | null
  locales?: readonly string[] | null
}): PhoneCountryDescriptor | null {
  const tz = options.timeZone?.trim()
  if (tz && TIMEZONE_TO_COUNTRY_ISO[tz]) {
    const found = findPhoneCountryDescriptor({ countryIso: TIMEZONE_TO_COUNTRY_ISO[tz] })
    if (found) return found
  }
  const candidateLocales: string[] = []
  if (options.locale?.trim()) {
    candidateLocales.push(options.locale.trim())
  }
  if (Array.isArray(options.locales)) {
    for (const entry of options.locales) {
      const trimmedEntry = typeof entry === 'string' ? entry.trim() : ''
      if (trimmedEntry && !candidateLocales.includes(trimmedEntry)) {
        candidateLocales.push(trimmedEntry)
      }
    }
  }
  // BCP-47 private-use-only tags (`x-...`) carry no standardized region/language meaning (RFC 5646 §2.2.7).
  const regionCandidateLocales = candidateLocales.filter((loc) => !/^x(?:[-_]|$)/i.test(loc))
  // Pass 1: explicit ISO-3166-1 alpha-2 region subtag (ignoring BCP-47 singleton extensions like `-u-`, `-x-`, `-t-`)
  for (const loc of regionCandidateLocales) {
    const parts = loc.replace(/_/g, '-').split('-')
    const extIdx = parts.findIndex((p, idx) => idx > 0 && p.length === 1)
    const coreParts = extIdx > 0 ? parts.slice(0, extIdx) : parts
    for (let i = 1; i < coreParts.length; i += 1) {
      const region = coreParts[i]!.toUpperCase()
      if (/^[A-Z]{2}$/.test(region)) {
        const byRegion = findPhoneCountryDescriptor({ countryIso: region })
        if (byRegion) return byRegion
      }
    }
  }
  // Pass 2: primary language subtag fallback (e.g. `id` -> `ID`, `ja` -> `JP`)
  for (const loc of regionCandidateLocales) {
    const parts = loc.replace(/_/g, '-').split('-')
    const lang = parts[0]?.toLowerCase()
    if (lang && LANGUAGE_TO_COUNTRY_ISO[lang]) {
      const byLang = findPhoneCountryDescriptor({ countryIso: LANGUAGE_TO_COUNTRY_ISO[lang] })
      if (byLang) return byLang
    }
  }
  return null
}

function buildFriendlyCountryPhoneError(country: PhoneCountryDescriptor): string {
  const { usesDomesticTrunkZero } = getCountryNationalLengthBounds(country)
  const sampleDigits = country.sampleNational.replace(/\D+/g, '')
  const example = usesDomesticTrunkZero
    ? formatNationalPhoneInput(`0${sampleDigits}`, country)
    : country.sampleNational
  return `Enter a valid phone number for ${country.name} (for example, ${example}).`
}

/**
 * Country-aware national & international phone parser:
 * Accepts domestic numbers with leading trunk prefix (`0812 3456 7890`, `07700 900123`, `8 912 345 6789`),
 * trunkless national numbers (`812 3456 7890`, `415 555 2671`), or full international `+` / `00` numbers,
 * returning canonical ITU-T E.164 (`+6281234567890`) with plain-language human validation errors.
 */
export function resolvePhoneInputWithCountry(
  raw: unknown,
  options?: {
    countryIso?: string | null
    dialCode?: string | null
  }
): PhoneValidationResult {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Enter your phone number.' }
  }
  if (ASCII_CONTROL_RE.test(raw)) {
    return { ok: false, error: 'Phone number contains invalid characters.' }
  }

  let trimmed = sanitizePhoneTextArtifacts(raw).trim()
  if (!trimmed) {
    return { ok: false, error: 'Enter your phone number.' }
  }

  const selectedCountry = findPhoneCountryDescriptor({
    countryIso: options?.countryIso,
    dialCode: options?.dialCode,
  })

  // Handle explicit international `+` or `00` prefix (e.g. pasted `+62 812-3456-7890` or `+62 0812-3456-7890`)
  if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
    if (trimmed.startsWith('00')) {
      trimmed = '+' + trimmed.slice(2)
    }
    const compact = `+${trimmed.replace(/[^\d]+/g, '')}`
    if (compact === '+' || (selectedCountry && compact === selectedCountry.dialCode)) {
      return { ok: false, error: 'Enter your phone number.' }
    }

    for (const blocked of DEFAULT_AIT_BLOCKED_DIAL_PREFIXES) {
      if (compact.startsWith(blocked)) {
        return {
          ok: false,
          error: 'This non-geographic or premium-rate phone prefix is not supported for verification.',
        }
      }
    }

    const matchedCountry =
      selectedCountry && compact.startsWith(selectedCountry.dialCode)
        ? selectedCountry
        : detectPhoneCountryDescriptor(compact)

    if (matchedCountry) {
      const rawAfterDial = compact.slice(matchedCountry.dialCode.length)
      const subscriber = stripCountryAndTrunkToSubscriberDigits(rawAfterDial, matchedCountry)
      const { minDigits, maxDigits } = getCountryNationalLengthBounds(matchedCountry)
      if (subscriber.length < minDigits || subscriber.length > maxDigits) {
        return { ok: false, error: buildFriendlyCountryPhoneError(matchedCountry) }
      }
      const canonical = `${matchedCountry.dialCode}${subscriber}`
      if (!E164_PHONE_RE.test(canonical)) {
        return { ok: false, error: buildFriendlyCountryPhoneError(matchedCountry) }
      }
      return {
        ok: true,
        e164: canonical,
        country: matchedCountry,
        dialCode: matchedCountry.dialCode,
      }
    }

    return validatePhoneE164Input(compact)
  }

  // National phone input without leading `+`
  if (!selectedCountry) {
    const rawDial = options?.dialCode?.trim()
    if (rawDial && /^\+\d{1,4}$/.test(rawDial)) {
      const digits = trimmed.replace(/\D+/g, '').replace(/^0/, '')
      if (!digits) {
        return { ok: false, error: 'Enter your phone number.' }
      }
      return validatePhoneE164Input(`${rawDial}${digits}`)
    }
    return validatePhoneE164Input(trimmed)
  }

  const subscriber = stripCountryAndTrunkToSubscriberDigits(trimmed, selectedCountry)
  if (!subscriber) {
    return { ok: false, error: 'Enter your phone number.' }
  }

  const { minDigits, maxDigits } = getCountryNationalLengthBounds(selectedCountry)
  if (subscriber.length < minDigits || subscriber.length > maxDigits) {
    return { ok: false, error: buildFriendlyCountryPhoneError(selectedCountry) }
  }

  const canonical = `${selectedCountry.dialCode}${subscriber}`
  const validated = validatePhoneE164Input(canonical)
  if (!validated.ok) return validated
  return {
    ok: true,
    e164: validated.e164,
    country: selectedCountry,
    dialCode: selectedCountry.dialCode,
  }
}

/**
 * Masks an E.164 phone number for safe display in UI, API responses, and audit logs
 * (e.g. `+6281234567890` -> `+62 •••• 7890`, `+14155552671` -> `+1 •••• 2671`).
 */
export function maskPhoneE164(e164: string | null | undefined): string | null {
  if (!e164 || typeof e164 !== 'string') return null
  const clean = normalizePhoneE164(e164)
  if (!E164_PHONE_RE.test(clean)) return null
  const dial = extractPhoneDialCode(clean)
  const national = clean.slice(dial.length)
  if (national.length <= 4) {
    return `${dial} ••${national.slice(-2)}`
  }
  const lastFour = national.slice(-4)
  return `${dial} •••• ${lastFour}`
}

/**
 * Builds an official `https://wa.me/<digits>?text=...` deep-link URL from an E.164 phone number.
 * Returns `null` if the input is empty or not a valid E.164 number.
 */
export function buildWhatsAppChatDeepLink(
  publicPhoneE164: string | null | undefined,
  prefillText = 'Hi'
): string | null {
  if (!publicPhoneE164 || typeof publicPhoneE164 !== 'string') return null
  const validated = validatePhoneE164Input(publicPhoneE164)
  if (!validated.ok) return null
  const digits = validated.e164.replace(/^\+/, '')
  const cleanText = prefillText.replace(/[\x00-\x1F\x7F]+/g, ' ').trim()
  return cleanText
    ? `https://wa.me/${digits}?text=${encodeURIComponent(cleanText)}`
    : `https://wa.me/${digits}`
}

/**
 * Normalizes a Telegram Bot or Sender username (`@EggySecurityBot`, `https://t.me/EggySecurityBot`)
 * into a validated bare username (`EggySecurityBot`), or `null` if invalid.
 */
export function normalizeTelegramBotUsername(
  raw: string | null | undefined
): string | null {
  if (!raw || typeof raw !== 'string') return null
  let stripped = raw.trim()
  const lower0 = stripped.toLowerCase()
  if (lower0.startsWith('https://')) {
    stripped = stripped.slice(8)
  } else if (lower0.startsWith('http://')) {
    stripped = stripped.slice(7)
  }
  if (stripped.toLowerCase().startsWith('www.')) {
    stripped = stripped.slice(4)
  }
  const lowerHost = stripped.toLowerCase()
  if (lowerHost.startsWith('t.me/')) {
    stripped = stripped.slice(5)
  } else if (lowerHost.startsWith('telegram.me/')) {
    stripped = stripped.slice(12)
  }
  let cutIdx = stripped.length
  for (const sep of ['/', '?', '#']) {
    const idx = stripped.indexOf(sep)
    if (idx >= 0 && idx < cutIdx) cutIdx = idx
  }
  stripped = stripped.slice(0, cutIdx)
  while (stripped.startsWith('@')) {
    stripped = stripped.slice(1)
  }
  stripped = stripped.trim()
  if (!/^[A-Za-z][A-Za-z0-9_]{2,63}$/.test(stripped)) {
    return null
  }
  return stripped
}

/**
 * Builds an official `https://t.me/<BotUsername>` or `https://t.me/<BotUsername>?start=<param>`
 * deep-link URL. Enforces Telegram's `[A-Za-z0-9_-]{1,64}` deep-link `start` parameter rules.
 */
export function buildTelegramBotDeepLink(
  botUsername: string | null | undefined,
  startParam?: string | null
): string | null {
  const cleanBot = normalizeTelegramBotUsername(botUsername)
  if (!cleanBot) return null
  if (startParam !== undefined && startParam !== null && startParam !== '') {
    const cleanParam = String(startParam).trim()
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(cleanParam)) {
      return null
    }
    return `https://t.me/${cleanBot}?start=${cleanParam}`
  }
  return `https://t.me/${cleanBot}`
}

/**
 * Resolves the ordered channel cascade (`['whatsapp', 'sms']`, `['sms', 'whatsapp']`,
 * or `['telegram', 'whatsapp', 'sms']`) given a routing strategy, recipient E.164 phone number,
 * and user channel preference.
 */
export function resolveMessagingChannelCascade(options: {
  phoneE164: string
  strategy?: MessagingRoutingStrategy
  preferredChannel?: MessagingChannelPreference
}): MessagingChannel[] {
  const pref = options.preferredChannel ?? 'auto'
  if (pref === 'whatsapp') return ['whatsapp', 'sms']
  if (pref === 'sms') return ['sms', 'whatsapp']
  if (pref === 'telegram') return ['telegram', 'whatsapp', 'sms']

  const strategy = options.strategy ?? 'geo-smart'
  if (strategy === 'whatsapp-first') return ['whatsapp', 'sms']
  if (strategy === 'sms-first') return ['sms', 'whatsapp']

  // geo-smart: SMS-first for US/CA/JP/KR/AU/NZ/TW; WhatsApp-first everywhere else
  const isSmsFirstRegion = SMS_FIRST_DIAL_PREFIXES.some((prefix) =>
    options.phoneE164.startsWith(prefix)
  )
  return isSmsFirstRegion ? ['sms', 'whatsapp'] : ['whatsapp', 'sms']
}

export const PHONE_VERIFICATION_CHANNELS = [
  'whatsapp',
  'telegram',
  'sms',
] as const satisfies readonly MessagingChannel[]

export interface StoredUserPhoneSecurity {
  phoneE164: string
  verifiedAt: string
  verifiedChannels?: Partial<Record<MessagingChannel, string>>
  preferredChannel: MessagingChannelPreference
  backupMfaEnabled: boolean
  securityAlertsEnabled: boolean
  gitopsAlertsEnabled: boolean
  telegramChatId?: string | null
  telegramUsername?: string | null
  telegramLinkedAt?: string | null
  updatedAt: string
}

export interface PublicPhoneSecurityStatus {
  verified: boolean
  phoneMasked: string | null
  countryIso: string | null
  dialCode: string | null
  verifiedAt: string | null
  verifiedChannels?: MessagingChannel[]
  verifiedChannelTimestamps?: Partial<Record<MessagingChannel, string>>
  preferredChannel: MessagingChannelPreference
  backupMfaEnabled: boolean
  securityAlertsEnabled: boolean
  gitopsAlertsEnabled: boolean
  gatewayReady: boolean
  dryRunMode: boolean
  availableChannels: MessagingChannel[]
  recommendedChannel: MessagingChannel
  whatsappPublicNumber?: string | null
  whatsappChatUrl?: string | null
  telegramLinked?: boolean
  telegramBotLinked?: boolean
  telegramUsername?: string | null
  telegramLinkedAt?: string | null
  telegramBotConfigured?: boolean
  telegramGatewayConfigured?: boolean
  telegramBotUsername?: string | null
  telegramBotUrl?: string | null
}

export interface UpdatePhonePreferencesInput {
  preferredChannel?: MessagingChannelPreference
  backupMfaEnabled?: boolean
  securityAlertsEnabled?: boolean
  gitopsAlertsEnabled?: boolean
}
