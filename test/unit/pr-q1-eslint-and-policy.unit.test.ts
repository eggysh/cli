/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'

function resolveCliRoot(): string {
  let cur = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(cur, 'package.json'))) return cur
    cur = resolve(cur, '..')
  }
  return process.cwd()
}

const CLI_ROOT = resolveCliRoot()

test('PR-Q1 H-24 & H-26: @eggysh/cli ESLint enforces TypeScript AST rules and eggy/SECRET_ENV_POLICY.md relative link resolves on disk', async () => {
  const eslint = new ESLint({ cwd: CLI_ROOT })

  const badResults = await eslint.lintText(
    [
      'const unusedCliFlag = true',
      'enum DuplicateExit { Ok = 0, Again = 0 }',
      'export const exitVal = DuplicateExit.Ok',
    ].join('\n'),
    { filePath: join(CLI_ROOT, 'src/__eslint_probe__.ts') }
  )
  const ruleIds = new Set((badResults[0]?.messages ?? []).map((m) => m.ruleId))
  assert.ok(ruleIds.has('no-unused-vars'), `Expected no-unused-vars in ${[...ruleIds].join(', ')}`)
  assert.ok(
    ruleIds.has('@typescript-eslint/no-duplicate-enum-values'),
    `Expected @typescript-eslint/no-duplicate-enum-values in ${[...ruleIds].join(', ')}`
  )

  const policy = readFileSync(join(CLI_ROOT, 'eggy/SECRET_ENV_POLICY.md'), 'utf8')
  assert.ok(policy.includes('../src/blueprints/secret-env-policy.ts'))
  assert.ok(!policy.includes('./core/src/blueprints/secret-env-policy.ts'))
  assert.equal(existsSync(resolve(CLI_ROOT, 'eggy', '../src/blueprints/secret-env-policy.ts')), true)
})
