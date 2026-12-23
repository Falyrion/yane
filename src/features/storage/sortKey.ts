// -----------------------------------------------------------------------
// Sort keys: fractional indexes that order siblings (pages in the tree, favourites).
//
// A key is a string; siblings are ordered by comparing their keys code unit by code unit
// (as SQLite compares text), so placing an item between two others only needs a key
// between theirs, and the other items keep theirs. That keeps a move to a single write,
// and two devices that each moved a different page don't clash.
//
// The keys use the digits 0-9, A-Z, a-z, in that (ASCII) order. A key is an integer part,
// whose first character says how long it is ('a' = 2 characters, 'b' = 3, ..., and 'Z' =
// 2, 'Y' = 3, ... for the ones below), followed by an optional fraction with no trailing
// '0'. The first key is 'a0'; keys after it count up ('a1', ..., 'az', 'b00', ...) and
// keys before it count down, so adding at either end keeps keys short. Only a key
// between two neighbours grows a fraction. This is the scheme of David Greenspan's
// "Implementing Fractional Indexing", as used by the fractional-indexing package.
// -----------------------------------------------------------------------

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const ZERO = DIGITS[0]
const LAST = DIGITS[DIGITS.length - 1]

// The smallest integer part there is. Keys below it can't be made shorter, so a key before
// it gets a fraction instead.
const SMALLEST_INTEGER = 'A' + ZERO.repeat(26)

// Compares two sort keys as the database does.
export function compareSortKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function integerLength(head: string): number {
  if (head >= 'a' && head <= 'z') return head.charCodeAt(0) - 'a'.charCodeAt(0) + 2
  if (head >= 'A' && head <= 'Z') return 'Z'.charCodeAt(0) - head.charCodeAt(0) + 2
  throw new Error(`not a sort key: ${head}`)
}

function integerPart(key: string): string {
  const length = integerLength(key[0])
  if (length > key.length) throw new Error(`not a sort key: ${key}`)
  return key.slice(0, length)
}

// Whether `key` is a key this scheme produces. Keys from the database are checked before
// a new one is built from them.
export function isSortKey(key: string): boolean {
  if (!/^[0-9A-Za-z]+$/.test(key) || key === SMALLEST_INTEGER) return false
  try {
    const integer = integerPart(key)
    return !key.slice(integer.length).endsWith(ZERO)
  } catch {
    return false
  }
}

// A fraction between the fractions `a` and `b` (null: no upper bound), a < b.
function midpoint(a: string, b: string | null): string {
  if (b !== null) {
    // The common prefix stays; the midpoint is between what follows it.
    let n = 0
    while ((a[n] ?? ZERO) === b[n]) n++
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n))
  }

  const digitA = a ? DIGITS.indexOf(a[0]) : 0
  const digitB = b !== null ? DIGITS.indexOf(b[0]) : DIGITS.length
  if (digitB - digitA > 1) return DIGITS[Math.round((digitA + digitB) / 2)]
  // Neighbouring digits: b's first digit alone is still above a when b goes on after it;
  // otherwise keep a's digit and look for room further along.
  if (b !== null && b.length > 1) return b.slice(0, 1)
  return DIGITS[digitA] + midpoint(a.slice(1), null)
}

// The next integer part, or null when there is none (after 'zzz...').
function increment(integer: string): string | null {
  const head = integer[0]
  const digits = integer.slice(1).split('')
  for (let i = digits.length - 1; i >= 0; i--) {
    const d = DIGITS.indexOf(digits[i]) + 1
    if (d < DIGITS.length) {
      digits[i] = DIGITS[d]
      return head + digits.join('')
    }
    digits[i] = ZERO
  }
  // Every digit carried over: the integer part gets longer (or, below 'a', shorter).
  if (head === 'Z') return 'a' + ZERO
  if (head === 'z') return null
  const next = String.fromCharCode(head.charCodeAt(0) + 1)
  if (next > 'a') digits.push(ZERO)
  else digits.pop()
  return next + digits.join('')
}

// The previous integer part, or null when there is none (before 'A000...').
function decrement(integer: string): string | null {
  const head = integer[0]
  const digits = integer.slice(1).split('')
  for (let i = digits.length - 1; i >= 0; i--) {
    const d = DIGITS.indexOf(digits[i]) - 1
    if (d >= 0) {
      digits[i] = DIGITS[d]
      return head + digits.join('')
    }
    digits[i] = LAST
  }
  if (head === 'a') return 'Z' + LAST
  if (head === 'A') return null
  const previous = String.fromCharCode(head.charCodeAt(0) - 1)
  if (previous < 'Z') digits.push(LAST)
  else digits.pop()
  return previous + digits.join('')
}

// A key that sorts after `before` and before `after`. Null for either means that end is
// open: (null, null) is the first key, (last, null) goes after the last sibling. Throws
// when a bound isn't a sort key or `before` isn't below `after`.
export function sortKeyBetween(before: string | null, after: string | null): string {
  if (before !== null && !isSortKey(before)) throw new Error(`not a sort key: ${before}`)
  if (after !== null && !isSortKey(after)) throw new Error(`not a sort key: ${after}`)
  if (before !== null && after !== null && before >= after) {
    throw new Error(`sort key ${before} is not below ${after}`)
  }

  if (before === null) {
    if (after === null) return 'a' + ZERO
    const integer = integerPart(after)
    const fraction = after.slice(integer.length)
    if (integer === SMALLEST_INTEGER) return integer + midpoint('', fraction)
    if (integer < after) return integer
    const previous = decrement(integer)
    if (previous === null) throw new Error('no sort key is left before ' + after)
    return previous
  }

  const integer = integerPart(before)
  const fraction = before.slice(integer.length)
  if (after === null) {
    const next = increment(integer)
    return next ?? integer + midpoint(fraction, null)
  }

  const afterInteger = integerPart(after)
  if (integer === afterInteger) return integer + midpoint(fraction, after.slice(integer.length))
  const next = increment(integer)
  if (next === null) throw new Error('no sort key is left after ' + before)
  return next < after ? next : integer + midpoint(fraction, null)
}
