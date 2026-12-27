/* Throwaway. Tells the trial what is on the screen, and does the few clicks it asks for inside the page. */
localStorage.setItem('doop-locale', 'en')
localStorage.setItem('doop-theme', 'light')
localStorage.setItem('doop:onboarding', '{"dismissed":true}')
if (self === top) {
  const seen = (selector) => {
    const el = document.querySelector(selector)
    if (!el || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return null
    const { left, right, width } = el.getBoundingClientRect()
    return width > 40 && left < innerWidth - 20 && right > 20 ? el : null
  }
  let last = ''
  const tell = () => {
    const column = seen('[data-right-column]')
    const state = {
      path: location.pathname,
      width: innerWidth,
      bar: !!seen('[data-editor-bar]'),
      left: !!seen('[data-layers-panel]'),
      right: column ? column.getAttribute('data-right-column') || 'open' : 'closed',
      tab: seen('[data-right-panel] [role="tab"][aria-selected="true"]')?.textContent ?? null,
      appMenu: globalThis.__DOOP_APP_MENU__ === true,
    }
    const text = JSON.stringify(state)
    if (text === last) return
    last = text
    void fetch('/__trial/state', { method: 'POST', body: text })
  }
  setInterval(tell, 100)
  setInterval(async () => {
    const next = await (await fetch('/__trial/next')).json()
    if (!next) return
    last = ''
    if (next.click) document.querySelector(next.click)?.click()
    if (next.reload) location.reload()
  }, 250)
}
