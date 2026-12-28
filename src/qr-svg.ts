/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Zero-dependency first-party ISO/IEC 18004 QR Code SVG generator (Byte mode, ECC Level L, Versions 1..10).
 * Keeps TOTP `otpauth://` secrets 100% private (never sent to external QR rendering servers).
 */

interface QrVersionSpec {
  version: number
  totalCodewords: number
  ecCodewordsPerBlock: number
  group1Blocks: number
  group1DataCodewords: number
  group2Blocks: number
  group2DataCodewords: number
  alignmentCenters: readonly number[]
}

const QR_VERSION_SPECS_L: readonly QrVersionSpec[] = [
  {
    version: 1,
    totalCodewords: 26,
    ecCodewordsPerBlock: 7,
    group1Blocks: 1,
    group1DataCodewords: 19,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [],
  },
  {
    version: 2,
    totalCodewords: 44,
    ecCodewordsPerBlock: 10,
    group1Blocks: 1,
    group1DataCodewords: 34,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 18],
  },
  {
    version: 3,
    totalCodewords: 70,
    ecCodewordsPerBlock: 15,
    group1Blocks: 1,
    group1DataCodewords: 55,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 22],
  },
  {
    version: 4,
    totalCodewords: 100,
    ecCodewordsPerBlock: 20,
    group1Blocks: 1,
    group1DataCodewords: 80,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 26],
  },
  {
    version: 5,
    totalCodewords: 134,
    ecCodewordsPerBlock: 26,
    group1Blocks: 1,
    group1DataCodewords: 108,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 30],
  },
  {
    version: 6,
    totalCodewords: 172,
    ecCodewordsPerBlock: 18,
    group1Blocks: 2,
    group1DataCodewords: 68,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 34],
  },
  {
    version: 7,
    totalCodewords: 196,
    ecCodewordsPerBlock: 20,
    group1Blocks: 2,
    group1DataCodewords: 78,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 22, 38],
  },
  {
    version: 8,
    totalCodewords: 242,
    ecCodewordsPerBlock: 24,
    group1Blocks: 2,
    group1DataCodewords: 97,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 24, 42],
  },
  {
    version: 9,
    totalCodewords: 292,
    ecCodewordsPerBlock: 30,
    group1Blocks: 2,
    group1DataCodewords: 116,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 26, 46],
  },
  {
    version: 10,
    totalCodewords: 346,
    ecCodewordsPerBlock: 18,
    group1Blocks: 2,
    group1DataCodewords: 68,
    group2Blocks: 2,
    group2DataCodewords: 69,
    alignmentCenters: [6, 28, 50],
  },
  {
    version: 11,
    totalCodewords: 404,
    ecCodewordsPerBlock: 20,
    group1Blocks: 4,
    group1DataCodewords: 81,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 30, 54],
  },
  {
    version: 12,
    totalCodewords: 466,
    ecCodewordsPerBlock: 24,
    group1Blocks: 2,
    group1DataCodewords: 92,
    group2Blocks: 2,
    group2DataCodewords: 93,
    alignmentCenters: [6, 32, 58],
  },
  {
    version: 13,
    totalCodewords: 532,
    ecCodewordsPerBlock: 26,
    group1Blocks: 4,
    group1DataCodewords: 107,
    group2Blocks: 0,
    group2DataCodewords: 0,
    alignmentCenters: [6, 34, 62],
  },
  {
    version: 14,
    totalCodewords: 581,
    ecCodewordsPerBlock: 30,
    group1Blocks: 3,
    group1DataCodewords: 115,
    group2Blocks: 1,
    group2DataCodewords: 116,
    alignmentCenters: [6, 26, 46, 66],
  },
  {
    version: 15,
    totalCodewords: 655,
    ecCodewordsPerBlock: 22,
    group1Blocks: 5,
    group1DataCodewords: 87,
    group2Blocks: 1,
    group2DataCodewords: 88,
    alignmentCenters: [6, 26, 48, 70],
  },
]

const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)

;(function initGaloisField() {
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) {
      x ^= 0x11d
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]!
  }
})()

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!
}

const rsGeneratorCache = new Map<number, Uint8Array>()

function buildReedSolomonGenerator(degree: number): Uint8Array {
  const cached = rsGeneratorCache.get(degree)
  if (cached) return cached
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1)
    const root = GF_EXP[i]!
    for (let j = 0; j < poly.length; j++) {
      next[j]! ^= poly[j]!
      next[j + 1]! ^= gfMul(poly[j]!, root)
    }
    poly = next
  }
  rsGeneratorCache.set(degree, poly)
  return poly
}

function computeReedSolomonRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = buildReedSolomonGenerator(ecLen)
  const rem = new Uint8Array(ecLen)
  for (let i = 0; i < data.length; i++) {
    const factor = data[i]! ^ rem[0]!
    rem.copyWithin(0, 1)
    rem[ecLen - 1] = 0
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j]! ^= gfMul(gen[j + 1]!, factor)
      }
    }
  }
  return rem
}

function selectVersionSpec(byteLength: number): QrVersionSpec {
  for (const spec of QR_VERSION_SPECS_L) {
    const totalDataCodewords =
      spec.group1Blocks * spec.group1DataCodewords +
      spec.group2Blocks * spec.group2DataCodewords
    const countBits = spec.version <= 9 ? 8 : 16
    const maxBytes = Math.floor((totalDataCodewords * 8 - 4 - countBits) / 8)
    if (byteLength <= maxBytes) {
      return spec
    }
  }
  throw new Error(`QR payload length (${byteLength} bytes) exceeds Version 15 capacity (520 bytes).`)
}

function encodeDataCodewords(payload: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const totalDataCodewords =
    spec.group1Blocks * spec.group1DataCodewords +
    spec.group2Blocks * spec.group2DataCodewords
  const totalBitsCapacity = totalDataCodewords * 8
  const bits: number[] = []

  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1)
    }
  }

  // Byte mode indicator = 0100
  pushBits(0b0100, 4)
  pushBits(payload.length, spec.version <= 9 ? 8 : 16)
  for (const byte of payload) {
    pushBits(byte, 8)
  }

  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, totalBitsCapacity - bits.length)
  pushBits(0, terminatorLen)

  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0)
  }

  const codewords = new Uint8Array(totalDataCodewords)
  const filledBytes = bits.length / 8
  for (let i = 0; i < filledBytes; i++) {
    let b = 0
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i * 8 + j]!
    }
    codewords[i] = b
  }

  const padBytes = [0xec, 0x11]
  for (let i = filledBytes; i < totalDataCodewords; i++) {
    codewords[i] = padBytes[(i - filledBytes) % 2]!
  }

  return codewords
}

function interleaveBlocks(dataCodewords: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []
  let offset = 0

  for (let i = 0; i < spec.group1Blocks; i++) {
    const slice = dataCodewords.subarray(offset, offset + spec.group1DataCodewords)
    offset += spec.group1DataCodewords
    dataBlocks.push(slice)
    ecBlocks.push(computeReedSolomonRemainder(slice, spec.ecCodewordsPerBlock))
  }
  for (let i = 0; i < spec.group2Blocks; i++) {
    const slice = dataCodewords.subarray(offset, offset + spec.group2DataCodewords)
    offset += spec.group2DataCodewords
    dataBlocks.push(slice)
    ecBlocks.push(computeReedSolomonRemainder(slice, spec.ecCodewordsPerBlock))
  }

  const out = new Uint8Array(spec.totalCodewords)
  let outIdx = 0
  const maxDataLen = Math.max(spec.group1DataCodewords, spec.group2DataCodewords)

  for (let col = 0; col < maxDataLen; col++) {
    for (const block of dataBlocks) {
      if (col < block.length) {
        out[outIdx++] = block[col]!
      }
    }
  }
  for (let col = 0; col < spec.ecCodewordsPerBlock; col++) {
    for (const block of ecBlocks) {
      out[outIdx++] = block[col]!
    }
  }
  return out
}

function computeFormatBitsLevelL(mask: number): number {
  // ECC Level L = 01 (1)
  const data = (0b01 << 3) | (mask & 0b111)
  let rem = data << 10
  for (let bit = 14; bit >= 10; bit--) {
    if ((rem >>> bit) & 1) {
      rem ^= 0x537 << (bit - 10)
    }
  }
  return ((data << 10) | rem) ^ 0x5412
}

function computeVersionBits(version: number): number {
  let rem = version << 12
  for (let bit = 17; bit >= 12; bit--) {
    if ((rem >>> bit) & 1) {
      rem ^= 0x1f25 << (bit - 12)
    }
  }
  return (version << 12) | rem
}

function shouldFlipMask(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0
    case 1:
      return r % 2 === 0
    case 2:
      return c % 3 === 0
    case 3:
      return (r + c) % 3 === 0
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    default:
      return false
  }
}

function computeMaskPenalty(modules: Uint8Array, size: number): number {
  let penalty = 0

  // Rule 1: 5+ consecutive same-color modules in row/col
  for (let r = 0; r < size; r++) {
    let runColor = modules[r * size]!
    let runLen = 1
    for (let c = 1; c < size; c++) {
      const cell = modules[r * size + c]!
      if (cell === runColor) {
        runLen++
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5)
        runColor = cell
        runLen = 1
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5)
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[c]!
    let runLen = 1
    for (let r = 1; r < size; r++) {
      const cell = modules[r * size + c]!
      if (cell === runColor) {
        runLen++
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5)
        runColor = cell
        runLen = 1
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5)
  }

  // Rule 2: 2x2 solid blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c]!
      if (
        v === modules[r * size + c + 1] &&
        v === modules[(r + 1) * size + c] &&
        v === modules[(r + 1) * size + c + 1]
      ) {
        penalty += 3
      }
    }
  }

  return penalty
}

export function encodeQrCodeMatrix(text: string): {
  size: number
  version: number
  modules: boolean[][]
} {
  const bytes = new TextEncoder().encode(text)
  const spec = selectVersionSpec(bytes.length)
  const size = 17 + spec.version * 4
  const dataCodewords = encodeDataCodewords(bytes, spec)
  const allCodewords = interleaveBlocks(dataCodewords, spec)

  const baseModules = new Uint8Array(size * size)
  const isFunction = new Uint8Array(size * size)

  const setFunctionModule = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return
    baseModules[r * size + c] = dark ? 1 : 0
    isFunction[r * size + c] = 1
  }

  // 1. Finder patterns (7x7) + 1-module white separator
  const drawFinder = (topR: number, leftC: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr
        const c = leftC + dc
        if (r < 0 || r >= size || c < 0 || c >= size) continue
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
        setFunctionModule(r, c, inOuter && (onBorder || inCore))
      }
    }
  }
  drawFinder(0, 0)
  drawFinder(0, size - 7)
  drawFinder(size - 7, 0)

  // 2. Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunctionModule(6, i, i % 2 === 0)
    setFunctionModule(i, 6, i % 2 === 0)
  }

  // 3. Alignment patterns (5x5)
  const centers = spec.alignmentCenters
  const lastCenter = centers[centers.length - 1]
  for (const cr of centers) {
    for (const cc of centers) {
      if (
        (cr === 6 && cc === 6) ||
        (cr === 6 && cc === lastCenter) ||
        (cr === lastCenter && cc === 6)
      ) {
        continue
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1
          setFunctionModule(cr + dr, cc + dc, dark)
        }
      }
    }
  }

  // 4. Dark module + Reserve format information areas
  setFunctionModule(size - 8, 8, true)
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      if (!isFunction[8 * size + i]) setFunctionModule(8, i, false)
      if (!isFunction[i * size + 8]) setFunctionModule(i, 8, false)
    }
  }
  for (let i = 0; i < 8; i++) {
    if (!isFunction[8 * size + (size - 1 - i)]) setFunctionModule(8, size - 1 - i, false)
    if (i < 7 && !isFunction[(size - 1 - i) * size + 8]) {
      setFunctionModule(size - 1 - i, 8, false)
    }
  }

  // 5. Version information (Version >= 7)
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version)
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1
      const a = Math.floor(i / 3)
      const b = size - 11 + (i % 3)
      setFunctionModule(a, b, dark)
      setFunctionModule(b, a, dark)
    }
  }

  // 6. Zig-zag codeword placement
  let bitIdx = 0
  const totalBits = allCodewords.length * 8
  let upward = true
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step
      for (let dx = 0; dx < 2; dx++) {
        const c = rightCol - dx
        if (isFunction[r * size + c]) continue
        let dark = false
        if (bitIdx < totalBits) {
          const byte = allCodewords[bitIdx >>> 3]!
          dark = ((byte >>> (7 - (bitIdx & 7))) & 1) === 1
          bitIdx++
        }
        baseModules[r * size + c] = dark ? 1 : 0
      }
    }
    upward = !upward
  }

  const writeFormatBits = (buf: Uint8Array, mask: number) => {
    const fmt = computeFormatBitsLevelL(mask)
    const getBit = (i: number) => (fmt >>> i) & 1

    // Copy 1 (around top-left finder):
    // Vertical col = 8, rows 0..5, 7, 8 -> bits 0..7
    for (let i = 0; i <= 5; i++) {
      buf[i * size + 8] = getBit(i)
    }
    buf[7 * size + 8] = getBit(6)
    buf[8 * size + 8] = getBit(7)
    // Horizontal row = 8, cols 7, 5..0 -> bits 8..14
    buf[8 * size + 7] = getBit(8)
    for (let i = 9; i < 15; i++) {
      buf[8 * size + (14 - i)] = getBit(i)
    }

    // Copy 2 (top-right horizontal + bottom-left vertical):
    // Horizontal row = 8, cols (size - 1)..(size - 8) -> bits 0..7
    for (let i = 0; i < 8; i++) {
      buf[8 * size + (size - 1 - i)] = getBit(i)
    }
    // Vertical col = 8, rows (size - 7)..(size - 1) -> bits 8..14
    for (let i = 8; i < 15; i++) {
      buf[(size - 15 + i) * size + 8] = getBit(i)
    }
  }

  // 7. Evaluate all 8 masks and pick lowest penalty
  let bestMask = 0
  let bestPenalty = Number.POSITIVE_INFINITY
  let bestBuffer = new Uint8Array(baseModules)

  for (let mask = 0; mask < 8; mask++) {
    const candidate = new Uint8Array(baseModules)
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r * size + c] && shouldFlipMask(mask, r, c)) {
          candidate[r * size + c]! ^= 1
        }
      }
    }
    writeFormatBits(candidate, mask)
    const penalty = computeMaskPenalty(candidate, size)
    if (penalty < bestPenalty) {
      bestPenalty = penalty
      bestMask = mask
      bestBuffer = candidate
    }
  }
  void bestMask

  const modules: boolean[][] = []
  for (let r = 0; r < size; r++) {
    const row: boolean[] = []
    for (let c = 0; c < size; c++) {
      row.push(bestBuffer[r * size + c] === 1)
    }
    modules.push(row)
  }

  return { size, version: spec.version, modules }
}

const SAFE_QR_SVG_COLOR_RE =
  /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla|oklch)\([0-9.,%\s/+-]{1,64}\)|[a-zA-Z]{3,24}|currentColor|transparent)$/

function sanitizeQrSvgColor(raw: string | undefined, fallback: string): string {
  const candidate = String(raw ?? '').trim()
  return SAFE_QR_SVG_COLOR_RE.test(candidate) ? candidate : fallback
}

export function renderQrCodeSvg(
  text: string,
  options?: {
    marginModules?: number
    darkColor?: string
    lightColor?: string
    pixelSize?: number
  }
): string {
  const { size, modules } = encodeQrCodeMatrix(text)
  const rawMargin = options?.marginModules ?? 4
  const margin = Number.isFinite(rawMargin)
    ? Math.max(0, Math.min(32, Math.floor(rawMargin)))
    : 4
  const dark = sanitizeQrSvgColor(options?.darkColor, '#09090b')
  const light = sanitizeQrSvgColor(options?.lightColor, '#ffffff')
  const viewSize = size + margin * 2
  const rawPx = options?.pixelSize ?? 220
  const px = Number.isFinite(rawPx)
    ? Math.max(32, Math.min(2048, Math.floor(rawPx)))
    : 220

  const pathParts: string[] = []
  for (let r = 0; r < size; r++) {
    const row = modules[r]!
    for (let c = 0; c < size; c++) {
      if (row[c]) {
        pathParts.push(`M${c + margin},${r + margin}h1v1h-1z`)
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="Authenticator QR Code"><rect width="100%" height="100%" fill="${light}"/><path d="${pathParts.join('')}" fill="${dark}"/></svg>`
}
