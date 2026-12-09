// How a pen stroke's points are stored: tenths of a unit, each point as its change
// from the one before, as little-endian 16-bit integers in base64. It's still JSON,
// and less than half the size of plain number arrays. The first point is kept apart
// as plain numbers, so moving a stroke only changes `o`.
export interface EncodedPoints {
  o: [number, number]
  d: string
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const LOOKUP = new Uint8Array(128)
for (let i = 0; i < 64; i++) LOOKUP[BASE64.charCodeAt(i)] = i

const MAX_DELTA = 32767 // what a change of one step can be, in tenths

function toBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]
    const b = bytes[i + 1] ?? 0
    const c = bytes[i + 2] ?? 0
    out += BASE64[a >> 2] + BASE64[((a & 3) << 4) | (b >> 4)]
    out += i + 1 < bytes.length ? BASE64[((b & 15) << 2) | (c >> 6)] : '='
    out += i + 2 < bytes.length ? BASE64[c & 63] : '='
  }
  return out
}

function fromBase64(text: string): Uint8Array {
  let length = (text.length / 4) * 3
  if (text.endsWith('==')) length -= 2
  else if (text.endsWith('=')) length -= 1
  const bytes = new Uint8Array(length)
  for (let i = 0, j = 0; i < text.length; i += 4) {
    const a = LOOKUP[text.charCodeAt(i)]
    const b = LOOKUP[text.charCodeAt(i + 1)]
    const c = LOOKUP[text.charCodeAt(i + 2)]
    const d = LOOKUP[text.charCodeAt(i + 3)]
    bytes[j++] = (a << 2) | (b >> 4)
    if (j < length) bytes[j++] = ((b & 15) << 4) | (c >> 2)
    if (j < length) bytes[j++] = ((c & 3) << 6) | d
  }
  return bytes
}

// Takes [x0, y0, x1, y1, ...]. A jump too long for one step becomes several steps
// along the same straight line, so the stroke looks the same with a few more points.
export function encodePoints(points: ArrayLike<number>): EncodedPoints {
  const deltas: number[] = []
  const startX = Math.round(points[0] * 10)
  const startY = Math.round(points[1] * 10)
  let px = startX
  let py = startY
  for (let i = 2; i < points.length; i += 2) {
    const x = Math.round(points[i] * 10)
    const y = Math.round(points[i + 1] * 10)
    const steps = Math.ceil(Math.max(Math.abs(x - px), Math.abs(y - py)) / MAX_DELTA) || 1
    for (let step = 1; step <= steps; step++) {
      const nx = px + Math.round(((x - px) * step) / steps)
      const ny = py + Math.round(((y - py) * step) / steps)
      const prevX = px + Math.round(((x - px) * (step - 1)) / steps)
      const prevY = py + Math.round(((y - py) * (step - 1)) / steps)
      deltas.push(nx - prevX, ny - prevY)
    }
    px = x
    py = y
  }

  const bytes = new Uint8Array(deltas.length * 2)
  for (let i = 0; i < deltas.length; i++) {
    bytes[i * 2] = deltas[i] & 255
    bytes[i * 2 + 1] = (deltas[i] >> 8) & 255
  }
  return { o: [startX / 10, startY / 10], d: toBase64(bytes) }
}

export function decodePoints(encoded: EncodedPoints): Float32Array {
  const bytes = fromBase64(encoded.d)
  const count = bytes.length >> 1
  const out = new Float32Array(count + 2)
  let x = Math.round(encoded.o[0] * 10)
  let y = Math.round(encoded.o[1] * 10)
  out[0] = x / 10
  out[1] = y / 10
  for (let i = 0; i < count; i += 2) {
    // Sign-extend the two 16-bit values.
    x += ((bytes[i * 2] | (bytes[i * 2 + 1] << 8)) << 16) >> 16
    y += ((bytes[i * 2 + 2] | (bytes[i * 2 + 3] << 8)) << 16) >> 16
    out[i + 2] = x / 10
    out[i + 3] = y / 10
  }
  return out
}
