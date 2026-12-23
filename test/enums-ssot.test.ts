/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as CliEnums from '../src/enums/index.js'

describe('@eggysh/cli Single Source of Truth enums parity', () => {
  it('exposes pure readonly string tuples and runtime type guards without TS enum bloat', () => {
    assert.equal(CliEnums.isEnumValue(CliEnums.EGGY_PRIMARY_PROJECT_TYPES, 'fullstack'), true)
    assert.equal(CliEnums.isEnumValue(CliEnums.EGGY_PRIMARY_PROJECT_TYPES, 'github-action'), true)
    assert.equal(CliEnums.isEnumValue(CliEnums.EGGY_PRIMARY_PROJECT_TYPES, 'invalid'), false)
    assert.equal(CliEnums.coerceEnumValue(CliEnums.RUNTIME_STAGE_IDS, 'hot', 'dev'), 'hot')
    assert.equal(CliEnums.coerceEnumValue(CliEnums.RUNTIME_STAGE_IDS, 'nope', 'dev'), 'dev')
    assert.equal(CliEnums.CLI_BACKEND_DATABASES.includes('redis'), true)
    assert.equal(CliEnums.BACKEND_DATABASES.includes('postgres'), true)

    for (const [key, val] of Object.entries(CliEnums)) {
      if (key === 'isEnumValue' || key === 'coerceEnumValue') {
        assert.equal(typeof val, 'function')
        continue
      }
      assert.equal(Array.isArray(val), true, `Expected ${key} to be an array tuple`)
    }
  })
})
