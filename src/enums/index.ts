/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Single Source of Truth for All Public Eggy Product & Ecosystem Enums (`@eggysh/core/enums`).
 *
 * Implements Rules A + B combined:
 *  - Rule A: Modern ECMAScript / Node 24 `erasableSyntaxOnly` `as const` Readonly Tuple +
 *    Derived Union Type (`(typeof TUPLE)[number]`) + zero-allocation `isEnumValue` guard.
 *    Never uses the legacy TypeScript `enum` runtime object syntax.
 *  - Rule B: Centralizes all public product, GitFlow, architecture, `shadcn/ui`, OAuth/MFA,
 *    3rd-party integration, 4-stage distribution, and RBAC enums here, while keeping private
 *    internal SaaS security constants isolated inside `@eggysh/platform`.
 */

export * from './gitflow.js'
export * from './architecture.js'
export * from './shadcn.js'
export * from './integrations.js'
export * from './distribution.js'
export * from './rbac.js'

/**
 * Type-safe runtime enum membership guard for any `as const` string tuple.
 */
export function isEnumValue<const T extends readonly string[]>(
  tuple: T,
  value: unknown
): value is T[number] {
  return typeof value === 'string' && (tuple as readonly string[]).includes(value)
}

/**
 * Coerces an unknown input to a valid enum member of `tuple`, falling back to `fallback`.
 */
export function coerceEnumValue<const T extends readonly string[]>(
  tuple: T,
  value: unknown,
  fallback: T[number]
): T[number] {
  return isEnumValue(tuple, value) ? value : fallback
}
