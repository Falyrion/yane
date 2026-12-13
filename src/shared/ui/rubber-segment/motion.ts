// ---------------------------------------------------------------------------
// Motion for RubberSegment
// ---------------------------------------------------------------------------
// The small part of the Motion library (motion.dev) the original component uses,
// written out here so the app doesn't need the package: an eased and a springy way
// from one number to another, and a number that can follow them. Values are in
// pixels, times in seconds and velocities in pixels per second.

// A way from one value to another: where it is, and how fast it moves, `time`
// seconds after the start. It has arrived at `duration`.
export interface Path {
  to: number
  duration: number
  at(time: number): { value: number; velocity: number }
}

// Starts fast and slows down (easeOutQuint, the curve known in CSS as
// cubic-bezier(0.23, 1, 0.32, 1)).
export function easeOut(from: number, to: number, duration: number): Path {
  return {
    to,
    duration,
    at(time) {
      const left = 1 - Math.min(1, Math.max(0, time / duration))
      return {
        value: to - (to - from) * left ** 5,
        velocity: ((to - from) * 5 * left ** 4) / duration,
      }
    },
  }
}

// How much of the way a spring may have left at `duration`, where it counts as
// arrived. The value Motion uses.
const SETTLED = 0.001
// ω · duration at which a spring without bounce has SETTLED left: (1 + x) · e^-x = 0.001
const CRITICAL_REACH = 9.2334

// A spring that takes over `velocity`, so a drag or an interrupted movement carries
// on smoothly. `bounce` is 0 for none, and below 1.
export function spring(from: number, to: number, velocity: number, duration: number, bounce = 0): Path {
  const delta = from - to
  const damping = 1 - bounce

  if (damping >= 1) {
    const freq = CRITICAL_REACH / duration
    const c = velocity + freq * delta
    return {
      to,
      duration,
      at(time) {
        const decay = Math.exp(-freq * time)
        return {
          value: to + decay * (delta + c * time),
          velocity: decay * (velocity - freq * c * time),
        }
      },
    }
  }

  const root = Math.sqrt(1 - damping * damping)
  const freq = Math.log(damping / root / SETTLED) / (damping * duration)
  const rate = freq * damping
  const swing = freq * root
  const c = (velocity + rate * delta) / swing
  return {
    to,
    duration,
    at(time) {
      const decay = Math.exp(-rate * time)
      const sin = Math.sin(swing * time)
      const cos = Math.cos(swing * time)
      return {
        value: to + decay * (delta * cos + c * sin),
        velocity: decay * ((c * swing - rate * delta) * cos - (delta * swing + rate * c) * sin),
      }
    },
  }
}

// A number that can be set, or follow a path frame by frame. `onChange` runs after
// every change.
export class MovingValue {
  value = 0
  velocity = 0
  private frame = 0

  constructor(private readonly onChange: () => void) {}

  // Go to `value` at once, ending any movement.
  set(value: number) {
    this.stop()
    this.value = value
    this.onChange()
  }

  // Follow a path to its end, replacing any movement. `onArrive` isn't called when
  // the movement is stopped or replaced on the way.
  follow(path: Path, onArrive?: () => void) {
    this.stop()
    const start = performance.now()
    const step = (now: number) => {
      // A frame's timestamp can lie just before the call that asked for it.
      const time = Math.max(0, (now - start) / 1000)
      if (time >= path.duration) {
        this.set(path.to)
        onArrive?.()
        return
      }
      const { value, velocity } = path.at(time)
      this.value = value
      this.velocity = velocity
      this.frame = requestAnimationFrame(step)
      this.onChange()
    }
    this.frame = requestAnimationFrame(step)
  }

  // Stay where it is.
  stop() {
    cancelAnimationFrame(this.frame)
    this.velocity = 0
  }
}
