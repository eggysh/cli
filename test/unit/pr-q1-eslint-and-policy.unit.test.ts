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

test('PR-Q1 H-24 & H-26: @eggysh/cli ESLint enforces TypeScript AST rules across .ts/.tsx and eggy/SECRET_ENV_POLICY.md relative link resolves on disk', async () => {
  const eslint = new ESLint({ cwd: CLI_ROOT })

  const badResults = await eslint.lintText(
    [
      'const unusedCliFlag = true',
      'enum DuplicateExit { Unset, Ok = 0, NegOne = -1, NegDup = -1, Str = "x", Tpl = `x` }',
      'const maybeCfg: { sub?: { flag?: string } } = {}',
      'const rawStr: string | null = "ok"',
      'export const extraBang = rawStr!!',
      'export const optBang = maybeCfg?.sub?.flag!',
      'export const litCast = "cli" as "cli"',
      'export const numCast = 7 as 7',
      'export const exitVal = DuplicateExit.Ok',
    ].join('\n'),
    { filePath: join(CLI_ROOT, 'src/__eslint_probe__.ts') }
  )
  const messages = badResults[0]?.messages ?? []
  const ruleIds = new Set(messages.map((m) => m.ruleId))
  assert.ok(ruleIds.has('no-unused-vars'))
  assert.ok(ruleIds.has('@typescript-eslint/no-duplicate-enum-values'))
  assert.equal(
    messages.filter((m) => m.ruleId === '@typescript-eslint/no-duplicate-enum-values').length,
    2
  )
  assert.ok(ruleIds.has('@typescript-eslint/no-extra-non-null-assertion'))
  assert.ok(ruleIds.has('@typescript-eslint/no-non-null-asserted-optional-chain'))
  assert.ok(ruleIds.has('@typescript-eslint/prefer-as-const'))

  const cleanTs = await eslint.lintText(
    [
      'import type { EggyProjectType } from "./enums/index.js"',
      'const cliDefaults = { json: false }',
      'namespace CliNs { export interface Runner { ok: boolean } }',
      'interface BaseOpts { cwd: string }',
      'interface SubOpts extends BaseOpts { kind: EggyProjectType }',
      'const makeDynBase = () => class {}',
      'class BaseCmd {}',
      'class PushCmd extends BaseCmd implements CliNs.Runner {',
      '  ok = true',
      '  constructor(public readonly code: number, public readonly exitCode = 0) { super() }',
      '}',
      'class DynCmd extends makeDynBase() {}',
      'type DefaultsShape = typeof cliDefaults',
      'function runCmd(_opts: SubOpts, _d: DefaultsShape): PushCmd {',
      '  void DynCmd',
      '  return new PushCmd(0)',
      '}',
      'export { runCmd }',
    ].join('\n'),
    { filePath: join(CLI_ROOT, 'src/__eslint_clean_probe__.ts') }
  )
  assert.deepEqual(cleanTs[0]?.messages ?? [], [])

  const cleanTsx = await eslint.lintText(
    [
      'function CliStatusBadge() { return null }',
      'const CliWidgets = { Row: () => null }',
      'export function CliView() {',
      '  return <span><CliStatusBadge /><CliWidgets.Row /></span>',
      '}',
    ].join('\n'),
    { filePath: join(CLI_ROOT, 'templates/backoffice/__eslint_tsx_probe__.tsx') }
  )
  assert.deepEqual(cleanTsx[0]?.messages ?? [], [])

  const policy = readFileSync(join(CLI_ROOT, 'eggy/SECRET_ENV_POLICY.md'), 'utf8')
  assert.ok(policy.includes('../src/blueprints/secret-env-policy.ts'))
  assert.ok(!policy.includes('./core/src/blueprints/secret-env-policy.ts'))
  assert.equal(existsSync(resolve(CLI_ROOT, 'eggy', '../src/blueprints/secret-env-policy.ts')), true)

  const prYml = readFileSync(join(CLI_ROOT, '.github/workflows/pr.yml'), 'utf8')
  assert.match(prYml, /eggysh\/gitops@63eaf6b43676872642694ee259d6188c3e43b8f1 # v0\.5\.10/)
  assert.match(prYml, /ready_for_review,\s*converted_to_draft/)
  assert.match(prYml, /\/production/)
  assert.match(prYml, /\/sync-dev/)
  assert.match(prYml, /mode:\s*pr-merge\s+use-oidc:\s*"true"/)
  assert.doesNotMatch(prYml, /pull_request\.merged\s*==\s*true/)

  const { createDefaultUserConfiguration, generateAllConfigurationArtifacts } = await import(
    '../../src/scaffolding.js'
  )
  const unifiedCfg = createDefaultUserConfiguration('npm-library')
  unifiedCfg.workflowMode = 'unified-action'
  const unifiedArtifacts = generateAllConfigurationArtifacts(unifiedCfg)
  const scaffoldIssueYml =
    unifiedArtifacts.find((a) => a.path === '.github/workflows/issue.yml')?.content ?? ''
  const scaffoldPrYml =
    unifiedArtifacts.find((a) => a.path === '.github/workflows/pr.yml')?.content ?? ''
  assert.ok(scaffoldIssueYml.includes('github-token: ${{ github.token }}'))
  assert.ok(
    scaffoldPrYml
      .slice(scaffoldPrYml.indexOf('  validate:'), scaffoldPrYml.indexOf('  merge-release:'))
      .includes('github-token: ${{ github.token }}')
  )
  assert.ok(
    scaffoldPrYml
      .slice(scaffoldPrYml.indexOf('  close-linked-issue:'))
      .includes('github-token: ${{ github.token }}')
  )

  const splitCfg = createDefaultUserConfiguration('npm-library')
  splitCfg.workflowMode = 'split-actions'
  const splitPrYml =
    generateAllConfigurationArtifacts(splitCfg).find((a) => a.path === '.github/workflows/pr.yml')
      ?.content ?? ''
  const splitMergeSection = splitPrYml.slice(
    splitPrYml.indexOf('  merge-release:'),
    splitPrYml.indexOf('  close-linked-issue:')
  )
  assert.match(splitMergeSection, /uses:\s*eggysh\/gitops@[0-9a-f]{40}\s*#\s*v0\.5\.10/)
  assert.doesNotMatch(splitMergeSection, /mnrendra\/eggy-gitops@/)
  assert.ok(splitMergeSection.includes('use-oidc: "false"'))
  assert.ok(splitMergeSection.includes('github-token: ${{ steps.token.outputs.token }}'))
})
