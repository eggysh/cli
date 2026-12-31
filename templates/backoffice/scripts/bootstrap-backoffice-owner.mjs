/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto'
import { chmodSync, closeSync, existsSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'

function resolveWorkspaceRoot(startDir) {
  const norm = resolve(startDir)
  if (basename(norm) === 'backoffice' && basename(dirname(norm)) === 'apps') {
    return resolve(norm, '..', '..')
  }
  return norm
}

const ROOT = resolveWorkspaceRoot(process.cwd())
const OWNER_ENV_PATH = join(ROOT, '.env.backoffice-owner.local')
const TOTP_ISSUER = '__EGGY_BO_SITE_NAME__'
const DEFAULT_ORIGIN = '__EGGY_BO_ORIGIN__'

function isLockPidDead(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return false
  } catch (err) {
    return Boolean(err && err.code === 'ESRCH')
  }
}

function acquireExclusiveLockSync(lockPath) {
  const lockToken = `${process.pid}:${Date.now()}:${randomUUID().slice(0, 8)}`
  let acquired = false
  for (let attempt = 0; attempt < 2 && !acquired; attempt += 1) {
    try {
      const fd = openSync(lockPath, 'wx', 0o600)
      try {
        writeFileSync(fd, lockToken, 'utf8')
      } finally {
        closeSync(fd)
      }
      acquired = true
    } catch (lockErr) {
      if (lockErr && lockErr.code === 'EEXIST') {
        let brokeStale = false
        try {
          const st = statSync(lockPath)
          const raw = readFileSync(lockPath, 'utf8').trim()
          const [pidPart, tsPart] = raw.split(':')
          const ownerPid = Number.parseInt(pidPart || '', 10)
          const createdMs = Number.parseInt(tsPart || '', 10)
          const ageMs = Number.isFinite(createdMs) && createdMs > 0 ? Date.now() - createdMs : Date.now() - st.mtimeMs
          const hasValidOwnerPid = Number.isInteger(ownerPid) && ownerPid > 0
          const shouldBreakStaleLock = hasValidOwnerPid ? isLockPidDead(ownerPid) : ageMs > 30000
          if (shouldBreakStaleLock) {
            const stNow = statSync(lockPath)
            if (stNow.ino === st.ino) {
              unlinkSync(lockPath)
              brokeStale = true
            }
          }
        } catch {
          brokeStale = true
        }
        if (brokeStale && attempt === 0) continue
        throw new Error(`Timed out waiting for exclusive lock on ${lockPath}`, { cause: lockErr })
      }
      throw lockErr
    }
  }
  return {
    assertHeld: () => {
      if (!existsSync(lockPath) || readFileSync(lockPath, 'utf8') !== lockToken) {
        throw new Error(`Lost exclusive lock ownership on ${lockPath}`)
      }
    },
    release: () => {
      try {
        if (readFileSync(lockPath, 'utf8') === lockToken) unlinkSync(lockPath)
      } catch {
        // Lock already cleaned up
      }
    },
  }
}

function pickUnbiased(pool) {
  const maxValid = Math.floor(65536 / pool.length) * pool.length
  for (;;) {
    const val = randomBytes(2).readUInt16BE(0)
    if (val < maxValid) return pool[val % pool.length]
  }
}

function randomUnbiasedIndex(upperExclusive) {
  const maxValid = Math.floor(65536 / upperExclusive) * upperExclusive
  for (;;) {
    const val = randomBytes(2).readUInt16BE(0)
    if (val < maxValid) return val % upperExclusive
  }
}

function generateSecurePassword(length = 24) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const lower = 'abcdefghijkmnopqrstuvwxyz'
  const digits = '23456789'
  const all = upper + lower + digits
  const chars = [pickUnbiased(upper), pickUnbiased(lower), pickUnbiased(digits)]
  while (chars.length < length) {
    chars.push(pickUnbiased(all))
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomUnbiasedIndex(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

function buildOwnerSetupFragmentUrl(backofficeUrl, ownerEmail, tempPassword) {
  const cleanBase = String(backofficeUrl || '').trim().replace(/\/+$/, '')
  const params = new URLSearchParams()
  params.set('bo_setup', '1')
  params.set('email', ownerEmail)
  params.set('pw', tempPassword)
  return `${cleanBase}/login#${params.toString()}`
}

function hashPasswordScrypt(password) {
  const saltBuf = randomBytes(16)
  const derived = scryptSync(password, saltBuf, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 32 * 1024 * 1024,
  }).toString('hex')
  return `scrypt$16384$8$1$${saltBuf.toString('hex')}$${derived}`
}

function decodeEscapedDollar(raw) {
  return String(raw || '').replace(/\\\$/g, '$')
}

function formatEnvFileValue(raw) {
  const val = String(raw ?? '').replace(/[\r\n\0]+/g, '')
  if (!/[$#'"\s\\]/.test(val)) return val
  let out = "'"
  for (let i = 0; i < val.length; i += 1) {
    const ch = val[i]
    if (ch === '$') out += '\\$'
    else if (ch === "'") out += "'\\''"
    else out += ch
  }
  return `${out}'`
}

function parseEnvScalarValue(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  const quote = trimmed[0]
  if (quote === '"' || quote === "'") {
    let end = -1
    for (let i = 1; i < trimmed.length; i += 1) {
      if (quote === '"' && trimmed[i] === '\\') {
        i += 1
        continue
      }
      if (trimmed[i] === quote) {
        end = i
        break
      }
    }
    if (end > 0) {
      const rest = trimmed.slice(end + 1).trim()
      if (!rest || rest.startsWith('#')) {
        return decodeEscapedDollar(trimmed.slice(1, end).trim())
      }
    }
    return decodeEscapedDollar(trimmed.replace(/^['"]|['"]$/g, '').trim())
  }
  for (let i = 1; i < trimmed.length; i += 1) {
    if (trimmed[i] === '#' && /\s/.test(trimmed[i - 1])) {
      return decodeEscapedDollar(trimmed.slice(0, i - 1).trim())
    }
  }
  return decodeEscapedDollar(trimmed)
}

function resolveRealWithTail(targetPath) {
  let cur = resolve(targetPath)
  const tail = []
  while (!existsSync(cur)) {
    const parent = dirname(cur)
    if (parent === cur) break
    tail.unshift(basename(cur))
    cur = parent
  }
  const realBase = existsSync(cur) ? realpathSync(cur) : cur
  return tail.length > 0 ? join(realBase, ...tail) : realBase
}

function hasInRepoSymlinkComponent(rootDir, targetPath) {
  const absRoot = resolve(rootDir)
  const absTarget = resolve(targetPath)
  const normSep = (p) => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p)
  const lexRel = normSep(relative(absRoot, absTarget))
  if (!lexRel || lexRel === '.' || lexRel === '..' || lexRel.startsWith('../') || isAbsolute(lexRel)) {
    return false
  }
  let cur = absRoot
  for (const seg of lexRel.split('/')) {
    if (!seg || seg === '.') continue
    cur = join(cur, seg)
    try {
      if (lstatSync(cur).isSymbolicLink()) return true
    } catch {
      break
    }
  }
  return false
}

function assertStaffStoreExcludedFromDockerContext(rootDir, storePath) {
  const dockerfilePath = join(rootDir, 'Dockerfile')
  const dockerignorePath = join(rootDir, '.dockerignore')
  if (!existsSync(dockerfilePath) && !existsSync(dockerignorePath)) return
  const realRoot = resolveRealWithTail(rootDir)
  const realParent = resolveRealWithTail(dirname(storePath))
  const writeDest = join(realParent, basename(storePath))
  const normSep = (p) => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p)
  const rel = normSep(relative(realRoot, writeDest))
  if (rel === '' || rel === '.') {
    throw new Error('BACKOFFICE_STAFF_STORE_PATH must not resolve to the repository root.')
  }
  let leafIsSymlink
  try {
    leafIsSymlink = lstatSync(storePath).isSymbolicLink()
  } catch {
    leafIsSymlink = false
  }
  const isInsideContext = rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel)
  if ((isInsideContext && leafIsSymlink) || hasInRepoSymlinkComponent(rootDir, storePath)) {
    throw new Error(
      'BACKOFFICE_STAFF_STORE_PATH must not traverse or target a symbolic link inside the Docker build context; configure the real path directly.'
    )
  }
  if (!isInsideContext) return
  if (!existsSync(dockerignorePath)) {
    throw new Error(
      `Refusing to write Backoffice staff store inside Docker build context ('${rel}') without a .dockerignore excluding '${rel}' and '${rel}.*'.`
    )
  }
  if (/[\r\n*?[\]\\]/.test(rel) || rel.startsWith('!') || rel.startsWith('#') || rel.trim() !== rel) {
    throw new Error(
      `Refusing to write Backoffice staff store inside Docker build context ('${rel}') because the path cannot be safely excluded in .dockerignore.`
    )
  }
  const rules = readFileSync(dockerignorePath, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
  const isExcludedPair = (exactPat, sidecarPat) => {
    const exactIdx = rules.lastIndexOf(exactPat)
    const sidecarIdx = rules.lastIndexOf(sidecarPat)
    if (exactIdx < 0 || sidecarIdx < 0) return false
    const earliest = Math.min(exactIdx, sidecarIdx)
    for (let i = earliest + 1; i < rules.length; i += 1) {
      if (rules[i].startsWith('!')) return false
    }
    return true
  }
  const covered =
    isExcludedPair(rel, `${rel}.*`) ||
    (basename(rel) === '.eggy-backoffice-staff.json' &&
      (isExcludedPair('**/.eggy-backoffice-staff.json', '**/.eggy-backoffice-staff.json.*') ||
        (rel === '.eggy-backoffice-staff.json' &&
          isExcludedPair('.eggy-backoffice-staff.json', '.eggy-backoffice-staff.json.*'))))
  if (!covered) {
    throw new Error(
      `Refusing to write Backoffice staff store inside Docker build context ('${rel}') because .dockerignore does not exclude '${rel}' and '${rel}.*'.`
    )
  }
}

function readDotEnv(isProdMode = false) {
  const out = {}
  const activeMode = isProdMode || process.env.NODE_ENV === 'production' ? 'production' : 'development'
  const envPaths = [
    join(ROOT, '.env'),
    join(ROOT, 'apps', 'backoffice', '.env'),
    join(ROOT, `.env.${activeMode}`),
    join(ROOT, 'apps', 'backoffice', `.env.${activeMode}`),
    join(ROOT, '.env.local'),
    join(ROOT, 'apps', 'backoffice', '.env.local'),
    join(ROOT, `.env.${activeMode}.local`),
    join(ROOT, 'apps', 'backoffice', `.env.${activeMode}.local`),
  ]
  for (const envPath of envPaths) {
    if (!existsSync(envPath)) continue
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq <= 0) continue
      const rawKey = trimmed.slice(0, eq).trim().replace(/^export\s+/, '')
      out[rawKey] = parseEnvScalarValue(trimmed.slice(eq + 1))
    }
  }
  return out
}

const OWNER_BOOTSTRAP_UPSTASH_LUA = `
local accountsKey = KEYS[1]
local removedKey = KEYS[2]
local revokedBeforeKey = KEYS[3]
local webauthnKey = KEYS[4]
local revokedSidsKey = KEYS[5]
local legacyKey = KEYS[6]
local ownerEmail = string.lower(ARGV[1] or '')
local passwordHash = ARGV[2] or ''
local fallbackTotpHex = ARGV[3] or ''
local totpIssuer = ARGV[4] or 'Backoffice'
local shouldReset = ARGV[5] == '1'
local nowCutoff = ARGV[6] or '0'
local nowIso = ARGV[7] or ''

local function checkType(k, expected)
  if not k or k == '' then return true end
  local t = redis.call('TYPE', k)
  local name = type(t) == 'table' and t['ok'] or t
  return name == 'none' or name == expected
end

if not checkType(accountsKey, 'hash') or not checkType(removedKey, 'set') or not checkType(revokedBeforeKey, 'hash') or not checkType(webauthnKey, 'hash') or not checkType(revokedSidsKey, 'set') or not checkType(legacyKey, 'string') then
  return redis.error_reply('ERR_STAFF_STORE_KEY_TYPE_MISMATCH')
end

local function encodeCleanOwnerRecord(rec)
  local emptySentinel = '__EGGY_EMPTY_ARR_SENTINEL_9f8a7b6c__'
  for _, arrField in ipairs({ 'passkeys', 'recoveryCodeHashes', 'verifiedPhoneChannels' }) do
    if type(rec[arrField]) ~= 'table' or next(rec[arrField]) == nil then
      rec[arrField] = { emptySentinel }
    end
  end
  local encoded = cjson.encode(rec)
  local sentinelJson = cjson.encode({ emptySentinel })
  local escapedPattern = string.gsub(sentinelJson, '([%^%$%(%)%%%.%[%]%*%+%-%?])', '%%%1')
  local cleaned = string.gsub(encoded, escapedPattern, '[]')
  return cleaned
end

if legacyKey and legacyKey ~= '' then
  local legacyRaw = redis.call('GET', legacyKey)
  if legacyRaw and legacyRaw ~= '' then
    local okLeg, legacyData = pcall(cjson.decode, legacyRaw)
    if not okLeg or type(legacyData) ~= 'table' then
      return redis.error_reply('ERR_CORRUPT_LEGACY_STAFF_STATE')
    end
    local rawStaffList = {}
    local isWrapper = type(legacyData['staff']) == 'table' or type(legacyData['removedStaffIds']) == 'table' or type(legacyData['revokedStaffBefore']) == 'table' or type(legacyData['revokedSessionIds']) == 'table' or type(legacyData['webauthnPasskeys']) == 'table'
    if type(legacyData['staff']) == 'table' then
      rawStaffList = legacyData['staff']
    elseif not isWrapper and legacyData[1] ~= nil then
      rawStaffList = legacyData
    elseif not isWrapper and type(legacyData['email']) == 'string' then
      rawStaffList = { legacyData }
    end
    if isWrapper and type(legacyData['removedStaffIds']) == 'table' then
      for _, remId in ipairs(legacyData['removedStaffIds']) do
        if type(remId) == 'string' then
          local trimRem = string.match(remId, '^%s*(.-)%s*$')
          if trimRem ~= '' then redis.call('SADD', removedKey, trimRem) end
        end
      end
    end
    local legReserved = {}
    local legPreExisting = {}
    for _, exId in ipairs(redis.call('HKEYS', accountsKey)) do
      legReserved[exId] = true
      legPreExisting[exId] = true
    end
    for _, remId in ipairs(redis.call('SMEMBERS', removedKey)) do legReserved[remId] = true end
    for _, item in ipairs(rawStaffList) do
      if type(item) == 'table' and type(item['id']) == 'string' then
        local trimmed = string.match(item['id'], '^%s*(.-)%s*$')
        if trimmed ~= '' then legReserved[trimmed] = true end
      end
    end
    local legNext = 1
    local legSeen = {}
    for _, item in ipairs(rawStaffList) do
      if type(item) == 'table' and type(item['email']) == 'string' and item['email'] ~= '' and type(item['passwordHash']) == 'string' and item['passwordHash'] ~= '' then
        local expId = type(item['id']) == 'string' and string.match(item['id'], '^%s*(.-)%s*$') or ''
        local skipItem = expId ~= '' and (redis.call('SISMEMBER', removedKey, expId) == 1 or legPreExisting[expId] == true)
        if not skipItem then
          local chosenId = ''
          if expId ~= '' and not legSeen[expId] then
            chosenId = expId
            legSeen[expId] = true
          else
            while legReserved['bo_staff_' .. tostring(legNext)] do legNext = legNext + 1 end
            chosenId = 'bo_staff_' .. tostring(legNext)
            legNext = legNext + 1
            legReserved[chosenId] = true
          end
          item['id'] = chosenId
          if type(item['role']) ~= 'string' or item['role'] == '' then item['role'] = 'superadmin' end
          if type(item['name']) ~= 'string' or item['name'] == '' then item['name'] = 'Project Owner' end
          if type(item['username']) ~= 'string' or item['username'] == '' then item['username'] = 'owner' end
          if type(item['totpIssuer']) ~= 'string' or item['totpIssuer'] == '' then item['totpIssuer'] = totpIssuer end
          if type(item['sessionVersion']) ~= 'number' or item['sessionVersion'] < 1 then item['sessionVersion'] = 1 end
          if type(item['createdAt']) ~= 'string' or item['createdAt'] == '' then item['createdAt'] = nowIso end
          if redis.call('SISMEMBER', removedKey, chosenId) == 0 and redis.call('HEXISTS', accountsKey, chosenId) == 0 then
            redis.call('HSET', accountsKey, chosenId, encodeCleanOwnerRecord(item))
          end
        end
      end
    end
    if isWrapper and type(legacyData['revokedStaffBefore']) == 'table' then
      for staffId, ts in pairs(legacyData['revokedStaffBefore']) do
        local nextTs = tonumber(ts)
        if type(staffId) == 'string' and staffId ~= '' and nextTs and nextTs > 0 then
          local prevTs = tonumber(redis.call('HGET', revokedBeforeKey, staffId)) or 0
          if nextTs > prevTs then
            redis.call('HSET', revokedBeforeKey, staffId, tostring(nextTs))
          end
        end
      end
    end
    if isWrapper and revokedSidsKey and revokedSidsKey ~= '' and type(legacyData['revokedSessionIds']) == 'table' then
      for _, sid in ipairs(legacyData['revokedSessionIds']) do
        if type(sid) == 'string' and sid ~= '' then
          redis.call('SADD', revokedSidsKey, sid)
        end
      end
    end
    if isWrapper and type(legacyData['webauthnPasskeys']) == 'table' then
      for staffId, list in pairs(legacyData['webauthnPasskeys']) do
        if type(staffId) == 'string' and staffId ~= '' and type(list) == 'table' and next(list) ~= nil and redis.call('SISMEMBER', removedKey, staffId) == 0 and redis.call('HEXISTS', webauthnKey, staffId) == 0 then
          redis.call('HSET', webauthnKey, staffId, cjson.encode(list))
        end
      end
    end
    redis.call('DEL', legacyKey)
  end
end

local allPairs = redis.call('HGETALL', accountsKey)
local usedIds = {}
local anyBootOwner = false
for i = 1, #allPairs, 2 do
  local id = allPairs[i]
  usedIds[id] = true
  if string.match(id, '^bo_owner_%d+$') then anyBootOwner = true end
end
for _, remId in ipairs(redis.call('SMEMBERS', removedKey)) do
  usedIds[remId] = true
  if string.match(remId, '^bo_owner_%d+$') then anyBootOwner = true end
end

local function isOwnerSlot(id, rec)
  if string.match(id, '^bo_owner_%d+$') then return true end
  if anyBootOwner then return false end
  if string.match(id, '^bo_[0-9a-fA-F]+%-') then return false end
  return rec['role'] == 'superadmin'
end

local emailMatchId, emailMatchRec = nil, nil
local slotMatchId, slotMatchRec = nil, nil
local otherSlotCount = 0
local recordsById = {}
for i = 1, #allPairs, 2 do
  local id = allPairs[i]
  if redis.call('SISMEMBER', removedKey, id) == 0 then
    local ok, rec = pcall(cjson.decode, allPairs[i + 1])
    if ok and type(rec) == 'table' then
      rec['id'] = id
      recordsById[id] = rec
      if type(rec['email']) == 'string' and string.lower(rec['email']) == ownerEmail and not emailMatchId then
        emailMatchId, emailMatchRec = id, rec
      end
      if isOwnerSlot(id, rec) then
        if not slotMatchId then slotMatchId, slotMatchRec = id, rec else otherSlotCount = otherSlotCount + 1 end
      end
    end
  end
end

local replaceId = emailMatchId or slotMatchId
local existingOwner = (not shouldReset and replaceId) and recordsById[replaceId] or nil
local preserve = existingOwner ~= nil and isOwnerSlot(replaceId, existingOwner) and otherSlotCount == 0 and string.lower(tostring(existingOwner['email'] or '')) == ownerEmail

local targetId = nil
if preserve then
  targetId = replaceId
elseif not usedIds['bo_owner_01'] and not usedIds['bo_owner_1'] then
  targetId = 'bo_owner_01'
else
  local n = 2
  while usedIds[string.format('bo_owner_%02d', n)] or usedIds['bo_owner_' .. tostring(n)] do
    n = n + 1
  end
  targetId = string.format('bo_owner_%02d', n)
end

if not preserve then
  for id, rec in pairs(recordsById) do
    if id ~= targetId and (id == replaceId or isOwnerSlot(id, rec) or string.lower(tostring(rec['email'] or '')) == ownerEmail) then
      redis.call('HDEL', accountsKey, id)
      redis.call('HDEL', webauthnKey, id)
      redis.call('SADD', removedKey, id)
      redis.call('HSET', revokedBeforeKey, id, nowCutoff)
    end
  end
  redis.call('HDEL', webauthnKey, targetId)
end

local totpHex = (preserve and type(existingOwner['totpSecretHex']) == 'string' and existingOwner['totpSecretHex'] ~= '') and existingOwner['totpSecretHex'] or fallbackTotpHex
local nextVer = (preserve and tonumber(existingOwner['sessionVersion']) or 0) + 1
local ownerRec = {
  id = targetId,
  name = (preserve and existingOwner['name']) or 'Project Owner',
  username = (preserve and existingOwner['username']) or 'owner',
  email = ownerEmail,
  role = 'superadmin',
  passwordHash = passwordHash,
  mustChangePassword = true,
  sessionVersion = nextVer,
  totpEnabled = preserve and existingOwner['totpEnabled'] == true or false,
  totpIssuer = totpIssuer,
  totpSecretHex = totpHex,
  recoveryCodeHashes = (preserve and type(existingOwner['recoveryCodeHashes']) == 'table') and existingOwner['recoveryCodeHashes'] or {},
  passkeys = (preserve and type(existingOwner['passkeys']) == 'table') and existingOwner['passkeys'] or {},
  phoneE164 = (preserve and type(existingOwner['phoneE164']) == 'string') and existingOwner['phoneE164'] or '',
  verifiedPhoneChannels = (preserve and type(existingOwner['verifiedPhoneChannels']) == 'table') and existingOwner['verifiedPhoneChannels'] or {},
  createdAt = (preserve and existingOwner['createdAt']) or nowIso,
  updatedAt = nowIso,
}
local encodedOwner = encodeCleanOwnerRecord(ownerRec)
redis.call('HSET', accountsKey, targetId, encodedOwner)
redis.call('SREM', removedKey, targetId)
return cjson.encode({ id = targetId, totpSecretHex = totpHex, preserved = preserve })
`

function validateUpstashRestUrl(rawUrl) {
  const clean = String(rawUrl ?? '').trim().replace(/\/+$/, '')
  if (!clean) return ''
  let parsed
  try {
    parsed = new URL(clean)
  } catch {
    throw new Error('Invalid UPSTASH_REDIS_REST_URL format.')
  }
  if (parsed.username || parsed.password) {
    throw new Error('UPSTASH_REDIS_REST_URL must not contain embedded URL credentials.')
  }
  const host = parsed.hostname.toLowerCase()
  const allowLoopback =
    process.env.EGGY_ALLOW_LOOPBACK_UPSTASH_FOR_TESTS === '1' &&
    parsed.protocol === 'http:' &&
    (host === '127.0.0.1' || host === 'localhost')
  if (!allowLoopback && (parsed.protocol !== 'https:' || !host.endsWith('.upstash.io'))) {
    throw new Error('UPSTASH_REDIS_REST_URL must use https://*.upstash.io.')
  }
  return clean
}

async function main() {
  const args = process.argv.slice(2)
  const readFlag = (flag) => {
    const idx = args.indexOf(flag)
    return idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--')
      ? args[idx + 1].trim()
      : ''
  }
  const isProduction = args.includes('--production') || args.includes('--prod')
  const shouldReset = args.includes('--reset')
  const dotEnv = readDotEnv(isProduction)
  const rawEnvUpstashUrl = String(
    process.env.UPSTASH_REDIS_REST_URL !== undefined
      ? process.env.UPSTASH_REDIS_REST_URL
      : dotEnv.UPSTASH_REDIS_REST_URL ?? ''
  ).trim()
  const rawEnvUpstashToken = String(
    process.env.UPSTASH_REDIS_REST_TOKEN !== undefined
      ? process.env.UPSTASH_REDIS_REST_TOKEN
      : dotEnv.UPSTASH_REDIS_REST_TOKEN ?? ''
  ).trim()
  const hasUpstashConfig = Boolean(rawEnvUpstashUrl && rawEnvUpstashToken)
  const validatedUpstashUrl = hasUpstashConfig ? validateUpstashRestUrl(rawEnvUpstashUrl) : ''
  if (hasUpstashConfig && !isProduction) {
    throw new Error(
      'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are configured; pass --production to bootstrap Upstash Redis or unset them for local file-backed bootstrap.'
    )
  }
  const rawConfiguredStorePath =
    (process.env.BACKOFFICE_STAFF_STORE_PATH ?? '').trim() ||
    (dotEnv.BACKOFFICE_STAFF_STORE_PATH ?? '').trim() ||
    '.eggy-backoffice-staff.json'
  const STAFF_STORE_PATH = resolve(ROOT, rawConfiguredStorePath)
  if (!hasUpstashConfig) {
    assertStaffStoreExcludedFromDockerContext(ROOT, STAFF_STORE_PATH)
  }
  const configuredEmails = String(
    process.env.BACKOFFICE_OWNER_EMAIL ||
      dotEnv.BACKOFFICE_OWNER_EMAIL ||
      process.env.BACKOFFICE_SUPERADMIN_EMAILS ||
      dotEnv.BACKOFFICE_SUPERADMIN_EMAILS ||
      ''
  )
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  const ownerEmail =
    readFlag('--email').toLowerCase() ||
    configuredEmails[0] ||
    'owner@acme.example'

  const tempPassword = generateSecurePassword(24)
  const passwordHash = hashPasswordScrypt(tempPassword)
  const fallbackTotpSecretHex = randomBytes(20).toString('hex')
  const vpnSecret =
    String(process.env.BACKOFFICE_VPN_HEADER_SECRET || dotEnv.BACKOFFICE_VPN_HEADER_SECRET || '').trim() ||
    randomBytes(32).toString('hex')
  const backofficeUrl =
    readFlag('--backoffice-url') ||
    String(process.env.NEXT_PUBLIC_BACKOFFICE_URL || dotEnv.NEXT_PUBLIC_BACKOFFICE_URL || '').trim() ||
    DEFAULT_ORIGIN

  const writeAtomic0600 = (targetPath, data) => {
    const tmp = `${targetPath}.tmp.${process.pid}.${randomUUID().slice(0, 8)}`
    try {
      writeFileSync(tmp, data, { mode: 0o600 })
      chmodSync(tmp, 0o600)
      renameSync(tmp, targetPath)
      chmodSync(targetPath, 0o600)
    } finally {
      try { if (existsSync(tmp)) unlinkSync(tmp) } catch { /* ignore */ }
    }
  }
  const restoreAtomic0600 = (targetPath, prevRaw) => {
    if (prevRaw === null) {
      try { if (existsSync(targetPath)) unlinkSync(targetPath) } catch { /* ignore */ }
    } else {
      writeAtomic0600(targetPath, prevRaw)
    }
  }
  const buildOwnerEnvPayload = (totpHex) =>
    [
      '# Generated by Eggy Backoffice Owner Bootstrap (chmod 0600, gitignored)',
      '# Delete this file after completing the 4-step Backoffice security onboarding.',
      `BACKOFFICE_URL=${backofficeUrl}`,
      `BACKOFFICE_OWNER_EMAIL=${ownerEmail}`,
      `BACKOFFICE_OWNER_TEMP_PASSWORD=${tempPassword}`,
      `BACKOFFICE_OWNER_PASSWORD_HASH=${passwordHash}`,
      `BACKOFFICE_OWNER_TOTP_SECRET_HEX=${totpHex}`,
      `BACKOFFICE_TOTP_ISSUER=${TOTP_ISSUER}`,
      `BACKOFFICE_VPN_HEADER_SECRET=${vpnSecret}`,
      '',
    ].join('\n')

  const passwordHashDigest = createHash('sha256').update(passwordHash).digest('hex').slice(0, 16)

  if (hasUpstashConfig) {
    const ownerEnvLock = acquireExclusiveLockSync(`${OWNER_ENV_PATH}.lock`)
    try {
      const prevOwnerEnvRaw = existsSync(OWNER_ENV_PATH) ? readFileSync(OWNER_ENV_PATH, 'utf8') : null
      writeAtomic0600(OWNER_ENV_PATH, buildOwnerEnvPayload(fallbackTotpSecretHex))
      const nowIso = new Date().toISOString()
      let evalRes
      try {
        evalRes = await fetch(validatedUpstashUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${rawEnvUpstashToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([
            'EVAL',
            OWNER_BOOTSTRAP_UPSTASH_LUA,
            '6',
            'bo:staff:accounts',
            'bo:staff:removed_ids',
            'bo:staff:revoked_before',
            'bo:staff:webauthn_passkeys',
            'bo:staff:revoked_sids',
            'bo:staff_state',
            ownerEmail,
            passwordHash,
            fallbackTotpSecretHex,
            TOTP_ISSUER,
            shouldReset ? '1' : '0',
            String(Date.now()),
            nowIso,
          ]),
          redirect: 'error',
          signal: AbortSignal.timeout(8_000),
        })
      } catch (netErr) {
        throw new Error(
          `Upstash Redis bootstrap response lost after staging .env.backoffice-owner.local (${netErr instanceof Error ? netErr.message : String(netErr)}); inspect .env.backoffice-owner.local or re-run --production.`,
          { cause: netErr }
        )
      }
      const evalJson = await evalRes.json().catch(() => null)
      if (!evalRes.ok || evalJson?.error || typeof evalJson?.result !== 'string') {
        if ((evalRes.status >= 400 && evalRes.status < 500) || Boolean(evalJson?.error)) {
          restoreAtomic0600(OWNER_ENV_PATH, prevOwnerEnvRaw)
        }
        throw new Error(
          `Failed to bootstrap Backoffice owner in Upstash Redis (${evalJson?.error || `HTTP ${evalRes.status}`}).`
        )
      }
      const parsedEval = JSON.parse(evalJson.result)
      const upstashTotpSecretHex = String(parsedEval.totpSecretHex || fallbackTotpSecretHex)
      if (upstashTotpSecretHex !== fallbackTotpSecretHex) {
        ownerEnvLock.assertHeld()
        writeAtomic0600(OWNER_ENV_PATH, buildOwnerEnvPayload(upstashTotpSecretHex))
      }
    } finally {
      try { ownerEnvLock.release() } catch { /* ignore */ }
    }
  } else {
    const staffLock = acquireExclusiveLockSync(`${STAFF_STORE_PATH}.lock`)
    try {
      let existingStaff = []
      let existingRemovedStaffIds = []
      let existingRevokedStaffBefore = {}
      let existingRevokedSessionIds = []
      let existingConsumedMfaChallenges = {}
      let existingConsumedRecoveryReceipts = {}
      let existingUsedPasswordResetJtis = {}
      let existingWebauthnPasskeys = {}
      const usedStaffIds = new Set()

      if (existsSync(STAFF_STORE_PATH)) {
        try {
          const parsed = JSON.parse(readFileSync(STAFF_STORE_PATH, 'utf8'))
          let rawStaff = []
          if (Array.isArray(parsed)) {
            rawStaff = parsed.filter((item) => item && typeof item === 'object')
          } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.staff)) {
            rawStaff = parsed.staff.filter((item) => item && typeof item === 'object')
            if (Array.isArray(parsed.removedStaffIds)) {
              existingRemovedStaffIds = parsed.removedStaffIds.filter((id) => typeof id === 'string' && id)
            }
            if (parsed.revokedStaffBefore && typeof parsed.revokedStaffBefore === 'object') {
              existingRevokedStaffBefore = { ...parsed.revokedStaffBefore }
            }
            if (Array.isArray(parsed.revokedSessionIds)) {
              existingRevokedSessionIds = parsed.revokedSessionIds.filter((sid) => typeof sid === 'string' && sid)
            }
            if (parsed.consumedMfaChallenges && typeof parsed.consumedMfaChallenges === 'object') {
              existingConsumedMfaChallenges = { ...parsed.consumedMfaChallenges }
            }
            if (parsed.consumedRecoveryReceipts && typeof parsed.consumedRecoveryReceipts === 'object') {
              existingConsumedRecoveryReceipts = { ...parsed.consumedRecoveryReceipts }
            }
            if (parsed.usedPasswordResetJtis && typeof parsed.usedPasswordResetJtis === 'object') {
              existingUsedPasswordResetJtis = { ...parsed.usedPasswordResetJtis }
            }
            if (parsed.webauthnPasskeys && typeof parsed.webauthnPasskeys === 'object' && !Array.isArray(parsed.webauthnPasskeys)) {
              existingWebauthnPasskeys = { ...parsed.webauthnPasskeys }
            }
          } else if (parsed && typeof parsed === 'object' && parsed.email) {
            rawStaff = [parsed]
          }
          for (const item of rawStaff) {
            if (typeof item.id === 'string' && item.id.trim()) {
              usedStaffIds.add(item.id.trim())
            }
          }
          for (const id of existingRemovedStaffIds) {
            if (id.trim()) usedStaffIds.add(id.trim())
          }
          let nextGeneratedStaffNum = 1
          existingStaff = rawStaff.map((item) => {
            if (typeof item.id === 'string' && item.id.trim()) return item
            let id = `bo_staff_${nextGeneratedStaffNum}`
            while (usedStaffIds.has(id)) {
              nextGeneratedStaffNum += 1
              id = `bo_staff_${nextGeneratedStaffNum}`
            }
            nextGeneratedStaffNum += 1
            usedStaffIds.add(id)
            return { ...item, id }
          })
        } catch {
          throw new Error(
            'Existing staff store is unreadable. Repair or move .eggy-backoffice-staff.json before bootstrapping.'
          )
        }
      }
      if (Object.keys(existingWebauthnPasskeys).length === 0 && existsSync(`${STAFF_STORE_PATH}.webauthn.json`)) {
        let legacyWa
        try {
          legacyWa = JSON.parse(readFileSync(`${STAFF_STORE_PATH}.webauthn.json`, 'utf8'))
        } catch {
          throw new Error(
            'Existing legacy WebAuthn sidecar is unreadable. Repair or move .eggy-backoffice-staff.json.webauthn.json before bootstrapping.'
          )
        }
        if (!legacyWa || typeof legacyWa !== 'object' || Array.isArray(legacyWa)) {
          throw new Error(
            'Existing legacy WebAuthn sidecar has an invalid format. Repair or move .eggy-backoffice-staff.json.webauthn.json before bootstrapping.'
          )
        }
        existingWebauthnPasskeys = { ...legacyWa }
      }
      if (
        Object.keys(existingConsumedMfaChallenges).length === 0 &&
        Object.keys(existingConsumedRecoveryReceipts).length === 0 &&
        Object.keys(existingUsedPasswordResetJtis).length === 0 &&
        existsSync(`${STAFF_STORE_PATH}.mfa.json`)
      ) {
        let legacyMfa
        try {
          legacyMfa = JSON.parse(readFileSync(`${STAFF_STORE_PATH}.mfa.json`, 'utf8'))
        } catch {
          throw new Error(
            'Existing legacy MFA replay sidecar is unreadable. Repair or move .eggy-backoffice-staff.json.mfa.json before bootstrapping.'
          )
        }
        if (!legacyMfa || typeof legacyMfa !== 'object' || Array.isArray(legacyMfa)) {
          throw new Error(
            'Existing legacy MFA replay sidecar has an invalid format. Repair or move .eggy-backoffice-staff.json.mfa.json before bootstrapping.'
          )
        }
        if (legacyMfa.consumedMfaChallenges && typeof legacyMfa.consumedMfaChallenges === 'object') {
          existingConsumedMfaChallenges = { ...legacyMfa.consumedMfaChallenges }
        }
        if (legacyMfa.consumedRecoveryReceipts && typeof legacyMfa.consumedRecoveryReceipts === 'object') {
          existingConsumedRecoveryReceipts = { ...legacyMfa.consumedRecoveryReceipts }
        }
        if (legacyMfa.usedPasswordResetJtis && typeof legacyMfa.usedPasswordResetJtis === 'object') {
          existingUsedPasswordResetJtis = { ...legacyMfa.usedPasswordResetJtis }
        }
      }

      const emailIdx = existingStaff.findIndex(
        (item) => String(item?.email || '').trim().toLowerCase() === ownerEmail
      )
      const invitedStaffUuidRe = /^bo_[0-9a-f]{8}-[0-9a-f]$/i
      const anyBootstrappedOwnerIdExists = Array.from(usedStaffIds).some((id) =>
        /^bo_owner_\d+$/.test(id)
      )
      const isBootstrappedOwnerSlot = (item) => {
        if (!item) return false
        const itemId = String(item?.id || '').trim()
        if (/^bo_owner_\d+$/.test(itemId)) return true
        if (anyBootstrappedOwnerIdExists) return false
        if (invitedStaffUuidRe.test(itemId)) return false
        return item?.role === 'superadmin'
      }
      const ownerSlotIdx = existingStaff.findIndex((item) => isBootstrappedOwnerSlot(item))
      const replaceIdx = emailIdx >= 0 ? emailIdx : ownerSlotIdx
      const existingOwner = !shouldReset && replaceIdx >= 0 ? existingStaff[replaceIdx] : null
      const hasOtherBootstrappedOwner = existingStaff.some(
        (item, idx) => idx !== replaceIdx && isBootstrappedOwnerSlot(item)
      )
      const isAlreadyBootstrappedOwner = isBootstrappedOwnerSlot(existingOwner)

      const preserveOwnerIdentity =
        !shouldReset &&
        isAlreadyBootstrappedOwner &&
        !hasOtherBootstrappedOwner &&
        String(existingOwner?.email || '').trim().toLowerCase() === ownerEmail

      const totpSecretHex =
        (preserveOwnerIdentity &&
          typeof existingOwner?.totpSecretHex === 'string' &&
          existingOwner.totpSecretHex) ||
        fallbackTotpSecretHex

      const fallbackOwnerId = (() => {
        if (!usedStaffIds.has('bo_owner_01') && !usedStaffIds.has('bo_owner_1')) return 'bo_owner_01'
        let n = 2
        while (
          usedStaffIds.has(`bo_owner_${String(n).padStart(2, '0')}`) ||
          usedStaffIds.has(`bo_owner_${n}`)
        ) {
          n += 1
        }
        return `bo_owner_${String(n).padStart(2, '0')}`
      })()

      const replacedOwnerId =
        !preserveOwnerIdentity && replaceIdx >= 0 && existingStaff[replaceIdx]?.id
          ? String(existingStaff[replaceIdx].id).trim()
          : ''
      const priorOwnerIds = !preserveOwnerIdentity
        ? existingStaff
            .filter(
              (item, idx) =>
                idx !== replaceIdx &&
                (isBootstrappedOwnerSlot(item) ||
                  String(item?.email || '').trim().toLowerCase() === ownerEmail)
            )
            .map((item) => String(item?.id || '').trim())
            .filter(Boolean)
        : []
      const nextSessionVersion =
        (preserveOwnerIdentity && typeof existingOwner?.sessionVersion === 'number'
          ? existingOwner.sessionVersion
          : 0) + 1
      const record = {
        id: (preserveOwnerIdentity && existingOwner?.id) || fallbackOwnerId,
        name: (preserveOwnerIdentity && existingOwner?.name) || 'Project Owner',
        username: (preserveOwnerIdentity && existingOwner?.username) || 'owner',
        email: ownerEmail,
        role: 'superadmin',
        passwordHash,
        mustChangePassword: true,
        sessionVersion: nextSessionVersion,
        totpEnabled: preserveOwnerIdentity && Boolean(existingOwner?.totpEnabled),
        totpIssuer: TOTP_ISSUER,
        totpSecretHex,
        recoveryCodeHashes:
          preserveOwnerIdentity && Array.isArray(existingOwner?.recoveryCodeHashes)
            ? existingOwner.recoveryCodeHashes
            : [],
        passkeys:
          preserveOwnerIdentity && Array.isArray(existingOwner?.passkeys)
            ? existingOwner.passkeys
            : [],
        phoneE164: (preserveOwnerIdentity && existingOwner?.phoneE164) || '',
        verifiedPhoneChannels:
          preserveOwnerIdentity && Array.isArray(existingOwner?.verifiedPhoneChannels)
            ? existingOwner.verifiedPhoneChannels
            : [],
        createdAt: (preserveOwnerIdentity && existingOwner?.createdAt) || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }

      const retiredOwnerIds = Array.from(
        new Set([...(replacedOwnerId ? [replacedOwnerId] : []), ...priorOwnerIds].filter((id) => id !== record.id))
      )
      const nowCutoff = Date.now()
      if (!preserveOwnerIdentity && retiredOwnerIds.length > 0) {
        for (const retiredId of retiredOwnerIds) {
          existingRevokedStaffBefore = {
            ...existingRevokedStaffBefore,
            [retiredId]: nowCutoff,
          }
        }
      }

      const envPayload = [
        '# Generated by Eggy Backoffice Owner Bootstrap (chmod 0600, gitignored)',
        '# Delete this file after completing the 4-step Backoffice security onboarding.',
        `BACKOFFICE_URL=${formatEnvFileValue(backofficeUrl)}`,
        `BACKOFFICE_OWNER_EMAIL=${formatEnvFileValue(ownerEmail)}`,
        `BACKOFFICE_OWNER_TEMP_PASSWORD=${formatEnvFileValue(tempPassword)}`,
        `BACKOFFICE_OWNER_PASSWORD_HASH=${formatEnvFileValue(passwordHash)}`,
        `BACKOFFICE_OWNER_TOTP_SECRET_HEX=${formatEnvFileValue(totpSecretHex)}`,
        `BACKOFFICE_TOTP_ISSUER=${formatEnvFileValue(TOTP_ISSUER)}`,
        `BACKOFFICE_VPN_HEADER_SECRET=${formatEnvFileValue(vpnSecret)}`,
        '',
      ].join('\n')

      const retiredSet = new Set(retiredOwnerIds)
      const nextStaff = [...existingStaff]
      if (replaceIdx >= 0) nextStaff[replaceIdx] = record
      else nextStaff.unshift(record)
      const filteredNextStaff = nextStaff.filter((item) => !retiredSet.has(String(item?.id || '')))
      const nextRemoved = existingRemovedStaffIds.filter((id) => id !== record.id)
      for (const retiredId of retiredOwnerIds) {
        if (!nextRemoved.includes(retiredId)) {
          nextRemoved.push(retiredId)
        }
      }
      const nextReceipts = {}
      for (const [chalId, rec] of Object.entries(existingConsumedRecoveryReceipts)) {
        if (!rec || typeof rec !== 'object') continue
        if (retiredSet.has(String(rec.staffId || ''))) continue
        if (!preserveOwnerIdentity && rec.staffId === record.id) continue
        nextReceipts[chalId] = rec
      }
      const nextWebauthnPasskeys = { ...existingWebauthnPasskeys }
      if (!preserveOwnerIdentity) {
        delete nextWebauthnPasskeys[record.id]
        for (const retiredId of retiredOwnerIds) {
          delete nextWebauthnPasskeys[retiredId]
        }
      }
      const finalSnapshot = {
        staff: filteredNextStaff,
        removedStaffIds: nextRemoved,
        revokedStaffBefore: existingRevokedStaffBefore,
        revokedSessionIds: existingRevokedSessionIds,
        consumedMfaChallenges: existingConsumedMfaChallenges,
        consumedRecoveryReceipts: nextReceipts,
        usedPasswordResetJtis: existingUsedPasswordResetJtis,
        webauthnPasskeys: nextWebauthnPasskeys,
      }

      const prevOwnerEnvRaw = existsSync(OWNER_ENV_PATH) ? readFileSync(OWNER_ENV_PATH, 'utf8') : null
      staffLock.assertHeld()
      writeAtomic0600(OWNER_ENV_PATH, envPayload)
      try {
        staffLock.assertHeld()
        writeAtomic0600(STAFF_STORE_PATH, `${JSON.stringify(finalSnapshot, null, 2)}\n`)
      } catch (storeErr) {
        restoreAtomic0600(OWNER_ENV_PATH, prevOwnerEnvRaw)
        throw storeErr
      }
    } finally {
      try { staffLock.release() } catch { /* ignore */ }
    }
  }

  const resendKey = String(process.env.RESEND_API_KEY || dotEnv.RESEND_API_KEY || '').trim()
  const resendFrom = String(
    process.env.RESEND_FROM_EMAIL ||
      dotEnv.RESEND_FROM_EMAIL ||
      process.env.AUTH_EMAIL_FROM ||
      dotEnv.AUTH_EMAIL_FROM ||
      ''
  ).trim()
  let emailSent = false
  const escapeHtml = (raw) =>
    String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')

  const buildOwnerEmailHtml = () => {
    const cleanBackofficeUrl = backofficeUrl.replace(/\/+$/, '')
    const loginUrl = `${cleanBackofficeUrl}/login`
    const setupLoginUrl = buildOwnerSetupFragmentUrl(cleanBackofficeUrl, ownerEmail, tempPassword)
    const safeLoginUrl = escapeHtml(loginUrl)
    const safeSetupLoginUrl = escapeHtml(setupLoginUrl)
    const safeEmail = escapeHtml(ownerEmail)
    const safePassword = escapeHtml(tempPassword)
    const safeIssuer = escapeHtml(TOTP_ISSUER)
    const year = new Date().getUTCFullYear()
    const steps = [
      ['1', 'Change Your Temporary Password', 'Replace the Eggy-generated initial password immediately after your first sign-in.'],
      ['2', 'Configure 3-Channel Phone OTP', 'Verify SMS, WhatsApp, and Telegram for multi-channel security & recovery alerts.'],
      ['3', 'Enable Backoffice 2FA / MFA', `Scan the <strong>&ldquo;${safeIssuer}&rdquo;</strong> Authenticator QR code (100% isolated from end-user Dashboard 2FA) and save all 10 backup recovery codes.`],
      ['4', 'Register a Passkey (Primary Default Login)', 'Add Touch ID, Face ID, Windows Hello, or a hardware security key for 1-tap primary sign-in.'],
    ]
    const stepsHtml = steps
      .map(
        ([num, title, desc], idx) =>
          `<tr><td style="vertical-align:top;width:36px;padding:${idx === 0 ? '0' : '12px'} 12px 0 0;"><div style="width:26px;height:26px;border-radius:9999px;background-color:#fdf2f7;border:1px solid #f5bfd4;color:#da1b61;font-size:12px;font-weight:700;line-height:26px;text-align:center;">${num}</div></td><td style="vertical-align:top;padding:${idx === 0 ? '0' : '12px'} 0 0 0;"><p style="margin:0 0 2px;font-size:13px;font-weight:600;color:#171717;line-height:1.4;">${title}</p><p style="margin:0;font-size:12px;color:#525252;line-height:1.55;">${desc}</p></td></tr>`
      )
      .join('')
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeIssuer} — First-Time Owner Access</title>
  </head>
  <body style="margin:0;padding:0;background-color:#fafafa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#171717;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#fafafa;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e5e5e5;border-radius:16px;overflow:hidden;">
            <tr><td style="height:4px;background-color:#da1b61;font-size:0;line-height:0;">&nbsp;</td></tr>
            <tr>
              <td style="padding:28px 28px 24px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px;border-bottom:1px solid #f0f0f0;padding-bottom:16px;">
                  <tr>
                    <td style="vertical-align:middle;">
                      <p style="margin:0;font-size:18px;font-weight:700;color:#171717;line-height:1.2;">${safeIssuer}</p>
                      <p style="margin:4px 0 0;font-size:11px;font-weight:600;letter-spacing:0.02em;color:#da1b61;line-height:1.2;">First-Time Owner Access &middot; Isolated Staff Auth</p>
                    </td>
                    <td align="right" style="vertical-align:middle;padding-left:12px;">
                      <span style="display:inline-block;padding:4px 10px;border-radius:9999px;background-color:#fdf2f7;border:1px solid #f5bfd4;color:#b81452;font-size:11px;font-weight:700;white-space:nowrap;">Action Required</span>
                    </td>
                  </tr>
                </table>
                <h1 style="margin:0 0 10px;font-size:21px;font-weight:700;line-height:1.3;color:#171717;">Welcome to your isolated Backoffice</h1>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#525252;">Your fresh <strong>Superadmin Owner</strong> account is ready. Backoffice sessions, Passkeys, and 2FA/MFA are <strong>100% isolated</strong> from end-user Dashboard accounts even when using the same email.</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px;background-color:#fafafa;border:1px solid #e5e5e5;border-radius:12px;">
                  <tr>
                    <td style="padding:18px 20px;">
                      <p style="margin:0 0 12px;font-size:12px;font-weight:700;color:#737373;">First-Time Owner Credentials</p>
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                        <tr><td style="padding:5px 0;font-size:12px;color:#737373;width:130px;">Login URL</td><td style="padding:5px 0;font-size:13px;font-weight:600;word-break:break-all;"><a href="${safeLoginUrl}" style="color:#da1b61;text-decoration:none;">${safeLoginUrl}</a></td></tr>
                        <tr><td style="padding:5px 0;font-size:12px;color:#737373;width:130px;">Owner Email</td><td style="padding:5px 0;font-size:13px;font-weight:600;color:#171717;word-break:break-all;">${safeEmail}</td></tr>
                        <tr><td style="padding:5px 0;font-size:12px;color:#737373;width:130px;">Username</td><td style="padding:5px 0;font-size:13px;font-weight:600;color:#171717;">owner</td></tr>
                      </table>
                      <div style="margin:14px 0 0;padding:12px 14px;background-color:#fff5f8;border:1px solid #f5bfd4;border-radius:10px;">
                        <p style="margin:0 0 4px;font-size:12px;font-weight:600;color:#b81452;">Temporary Generated Password (Single-Session Setup)</p>
                        <code style="display:block;margin:6px 0 0;padding:10px 12px;background-color:#ffffff;border:1px dashed #f5bfd4;border-radius:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:16px;font-weight:700;letter-spacing:0.04em;color:#171717;word-break:break-all;-webkit-user-select:all;user-select:all;cursor:pointer;">${safePassword}</code>
                        <p style="margin:8px 0 10px;font-size:11px;line-height:1.45;color:#737373;">Click password once to select all (&#8984;C / Ctrl+C), or open pre-filled login with 1-click Copy:</p>
                        <a href="${safeSetupLoginUrl}" style="display:inline-block;padding:8px 14px;background-color:#ffffff;border:1px solid #da1b61;color:#da1b61;text-decoration:none;font-size:12px;font-weight:700;border-radius:9999px;">Copy Password &amp; Auto-Fill Login &rarr;</a>
                      </div>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 22px;"><a href="${safeSetupLoginUrl}" style="display:inline-block;padding:12px 24px;background-color:#da1b61;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;border-radius:9999px;">Sign in to Backoffice &rarr;</a></p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:12px;">
                  <tr>
                    <td style="padding:14px 16px;">
                      <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#92400e;">Zero-Trust VPN Gate Active</p>
                      <p style="margin:0;font-size:12px;line-height:1.55;color:#78350f;">Connect your <strong>Tailscale</strong> (recommended) or <strong>WireGuard</strong> VPN tunnel before opening Backoffice. Public non-VPN requests fail closed with <strong>HTTP 403</strong>.</p>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 12px;font-size:12px;font-weight:700;color:#404040;">Recommended 4-Step Security Setup</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${stepsHtml}</table>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0 0;border-top:1px solid #f0f0f0;padding-top:16px;">
                  <tr><td style="font-size:11px;line-height:1.6;color:#737373;">Security tip: Delete local <code style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background-color:#f5f5f5;padding:1px 5px;border-radius:4px;">.env.backoffice-owner.local</code> after completing all 4 steps.<br />&copy; ${year} ${safeIssuer} &middot; Isolated Zero-Trust Security Notification</td></tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
  }

  if (resendKey && resendFrom && ownerEmail.includes('@') && !ownerEmail.endsWith('.example')) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resendFrom,
        to: [ownerEmail],
        subject: `[Action Required] ${TOTP_ISSUER} — First-Time Owner Access & 4-Step Security Setup`,
        headers: {
          Importance: 'high',
          Priority: 'urgent',
          'X-Priority': '1 (Highest)',
          'X-MSMail-Priority': 'High',
          'X-Entity-Ref-ID': randomUUID(),
        },
        tags: [
          { name: 'category', value: 'backoffice_owner_bootstrap' },
          { name: 'importance', value: 'high' },
        ],
        html: buildOwnerEmailHtml(),
        text: [
          `${TOTP_ISSUER} — First-Time Owner Access (Isolated Staff Auth)`,
          '================================================================',
          '',
          `Your isolated ${TOTP_ISSUER} superadmin account has been provisioned.`,
          'Backoffice auth, Passkeys, and 2FA/MFA are 100% isolated from end-user Dashboard accounts.',
          '',
          `• Login URL (VPN Required) : ${backofficeUrl.replace(/\/+$/, '')}/login`,
          `• 1-Click Auto-Fill Login  : ${buildOwnerSetupFragmentUrl(backofficeUrl, ownerEmail, tempPassword)}`,
          `• Owner Email              : ${ownerEmail}`,
          '• Username                 : owner',
          `• Temporary Password       : ${tempPassword}`,
          '  (Tip: Double-click the 24-character password to select all without dragging.)',
          '',
          'ZERO-TRUST VPN REQUIREMENT',
          'Connect Tailscale (recommended) or WireGuard before opening Backoffice (public requests return HTTP 403).',
          '',
          'RECOMMENDED 4-STEP SECURITY ONBOARDING (IN ORDER)',
          '1. Change your Eggy-generated temporary password.',
          '2. Configure 3-channel Phone OTP (SMS + WhatsApp + Telegram).',
          `3. Enable 2FA / MFA Authenticator App (QR issuer: "${TOTP_ISSUER}", isolated from end-user Dashboard 2FA) & save 10 backup recovery codes.`,
          '4. Register a Passkey (WebAuthn / FIDO2) for future 1-tap primary default login.',
        ].join('\n'),
      }),
    })
    emailSent = res.ok
  }

  console.log(
    JSON.stringify({
      ok: true,
      mode: isProduction ? 'production' : 'local',
      totpIssuer: TOTP_ISSUER,
      isolatedStore: '.eggy-backoffice-staff.json (chmod 0600)',
      credentialsFile: '.env.backoffice-owner.local (chmod 0600, gitignored)',
      mustChangePassword: true,
      passwordHashDigest,
      emailDelivered: emailSent,
    })
  )
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
