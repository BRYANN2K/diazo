/* Throwaway. Tells the trial what is on the screen, and does the few clicks it asks for inside the page. */
localStorage.setItem('doop-locale', 'en')
localStorage.setItem('doop-theme', 'light')
localStorage.setItem('doop:onboarding', '{"dismissed":true}')
if (self === top) {
  const field = () => document.querySelector('[data-pan-node] textarea')
  const button = (within, words) => [...document.querySelectorAll(`${within} button`)].find((b) => b.textContent.trim() === words)
  let last = ''
  let when = 0
  const tell = () => {
    const save = button('header', 'Save')
    const text = JSON.stringify({
      path: location.pathname,
      words: field()?.value ?? null,
      typing: document.hasFocus() && document.activeElement === field(),
      saveLit: !!save && !save.disabled,
      questions: document.querySelectorAll('[role="dialog"]').length,
      answers: [...document.querySelectorAll('[role="dialog"] button')].map((b) => b.textContent.trim()).filter(Boolean),
      card: !!document.querySelector('#update-card-title'),
      shellAsks: globalThis.__DIAZO_PAGE_HOLD__ === true,
    })
    if (text === last && Date.now() - when < 1000) return
    last = text
    when = Date.now()
    fetch('/__trial/state', { method: 'POST', body: text }).catch(() => {})
  }
  setInterval(tell, 100)
  const obey = async () => {
    const next = await (await fetch('/__trial/next')).json()
    if (!next) return
    if (next.press) button(next.within ?? '[role="dialog"]', next.press)?.click()
    if (next.focus) {
      field()?.focus()
      field()?.setSelectionRange(field().value.length, field().value.length)
    }
    /* the event that the shell sends when an update is downloaded */
    if (next.update) await globalThis.__TAURI__.event.emit('update-ready', { version: '9.9.9', current: '0.16.0' })
  }
  setInterval(() => void obey().catch((error) => console.error('trial', error)), 200)
}
