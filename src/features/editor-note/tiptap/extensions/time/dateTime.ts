// The text the slash menu's time and date entries insert, in local time and the same
// in every language.

const pad = (value: number) => String(value).padStart(2, '0')

// "HH:mm", 24-hour.
export function formatTime(now: Date): string {
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`
}

// "DD-MM-YYYY"
export function formatDate(now: Date): string {
  return `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}`
}

// "DD-MM-YYYY HH:mm"
export function formatDateTime(now: Date): string {
  return `${formatDate(now)} ${formatTime(now)}`
}
