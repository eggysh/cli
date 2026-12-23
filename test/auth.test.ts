/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CliError,
  formatLoginInstructions,
  resolveGhHostname,
  resolveGitHubToken
} from '../src/auth.js'
import { createGitHubClient, normalizeApiUrl, parseTimeoutMs } from '../src/github.js'

const SAMPLE_TOKEN = 'ghp_0123456789abcdefghijABCDEFGHIJ'

test('resolveGitHubToken prioritizes GH_TOKEN, then GITHUB_TOKEN, then gh auth token', () => {
  const fromGhEnv = resolveGitHubToken({
    env: { GH_TOKEN: SAMPLE_TOKEN, GITHUB_TOKEN: 'ghp_secondary0123456789abcdef' },
    readGhCliToken: () => 'gho_cliToken0123456789abcdefghij'
  })
  assert.deepEqual(fromGhEnv, {
    token: SAMPLE_TOKEN,
    source: 'GH_TOKEN',
    hostname: 'github.com'
  })

  const fromGithubEnv = resolveGitHubToken({
    env: { GITHUB_TOKEN: SAMPLE_TOKEN },
    readGhCliToken: () => 'gho_cliToken0123456789abcdefghij'
  })
  assert.deepEqual(fromGithubEnv, {
    token: SAMPLE_TOKEN,
    source: 'GITHUB_TOKEN',
    hostname: 'github.com'
  })

  const fromCli = resolveGitHubToken({
    env: {},
    readGhCliToken: () => 'gho_cliToken0123456789abcdefghij'
  })
  assert.deepEqual(fromCli, {
    token: 'gho_cliToken0123456789abcdefghij',
    source: 'gh-cli',
    hostname: 'github.com'
  })
})

test('resolveGitHubToken provides login instructions when unauthenticated and rejects malformed tokens', () => {
  assert.throws(
    () => resolveGitHubToken({ env: {}, readGhCliToken: () => null }),
    (err: unknown) =>
      err instanceof CliError &&
      /gh auth login --scopes repo,read:org,workflow/.test(err.message)
  )

  assert.match(
    formatLoginInstructions('ghe.example.corp'),
    /gh auth login --hostname ghe\.example\.corp --scopes repo,read:org,workflow/
  )

  assert.throws(
    () => resolveGitHubToken({ env: { GH_TOKEN: 'bad\ntoken' }, readGhCliToken: () => null }),
    CliError
  )

  assert.throws(
    () => resolveGitHubToken({ env: { GH_TOKEN: 'short' }, readGhCliToken: () => null }),
    CliError
  )
})

test('normalizeApiUrl and parseTimeoutMs enforce safe HTTPS bounds', () => {
  assert.equal(normalizeApiUrl('https://api.github.com/'), 'https://api.github.com')
  assert.equal(normalizeApiUrl('https://ghe.example.com/api/v3/'), 'https://ghe.example.com/api/v3')
  assert.equal(normalizeApiUrl('http://127.0.0.1:4000/'), 'http://127.0.0.1:4000')

  for (const invalid of [
    'not-a-url',
    'http://api.github.com',
    'https://user:pass@api.github.com',
    'https://api.github.com?foo=bar',
    'https://api.github.com#frag'
  ]) {
    assert.throws(() => normalizeApiUrl(invalid), CliError, invalid)
  }

  assert.equal(parseTimeoutMs(undefined), 15_000)
  assert.equal(parseTimeoutMs('500'), 1_000)
  assert.equal(parseTimeoutMs('999999'), 120_000)
  assert.throws(() => parseTimeoutMs('abc'), CliError)
})

test('resolveGhHostname isolates github.com tokens from custom GITHUB_API_URL hosts', () => {
  assert.equal(resolveGhHostname(), 'github.com')
  assert.equal(resolveGhHostname('https://api.github.com'), 'github.com')
  assert.equal(resolveGhHostname('http://127.0.0.1:4000'), 'github.com')
  assert.equal(resolveGhHostname('https://ghe.internal.corp/api/v3'), 'ghe.internal.corp')
  assert.equal(resolveGhHostname('https://api.ghe.internal.corp'), 'ghe.internal.corp')

  const requestedHosts: string[] = []
  assert.throws(
    () =>
      resolveGitHubToken({
        env: { GITHUB_API_URL: 'https://ghe.internal.corp/api/v3' },
        readGhCliToken: (host) => {
          requestedHosts.push(host)
          return host === 'github.com' ? SAMPLE_TOKEN : null
        }
      }),
    (err: unknown) =>
      err instanceof CliError &&
      /gh auth login --hostname ghe\.internal\.corp/.test(err.message)
  )
  assert.deepEqual(requestedHosts, ['ghe.internal.corp'])
})

test('createGitHubClient.request rejects authority-confusing API paths', async () => {
  const client = createGitHubClient({ token: SAMPLE_TOKEN })
  for (const badPath of ['', 'user/repos', '//evil.example/steal', '@evil.example/steal']) {
    await assert.rejects(client.request(badPath), CliError, badPath)
  }
})
