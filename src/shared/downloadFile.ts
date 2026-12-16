// Hands `text` to the browser as a download named `fileName`, for the browser build,
// which can't write files itself. Where it's saved is up to the browser.
export function downloadTextFile(fileName: string, text: string, type = 'text/plain'): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  // The download has started by now; a moment later the URL is no longer needed.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
