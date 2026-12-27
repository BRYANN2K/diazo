import React from 'react'
import ReactDOM from 'react-dom/client'
import './lib/posthog'
import { App } from './App'
import { initDesktopShell } from './lib/desktop'
import { TooltipProvider } from './components/ui/tooltip'
import { UpdateCard } from './components/UpdateCard'
import { initTheme } from './lib/theme'
import { initLocale } from './lib/i18n'
import { installTranslateGuard } from './lib/translateGuard'
import { flushComposerDrafts } from './lib/composerDrafts'
import { holdPageForSliders, sendWaitingSliders } from './lib/sliderEdits'
import './styles.css'

installTranslateGuard()
initDesktopShell()
initTheme()

/* a composer draft inside its debounce window still lands before a reload,
   and when the page is hidden: a desktop quit or a mobile tab kill may
   never fire pagehide */
window.addEventListener('pagehide', flushComposerDrafts)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushComposerDrafts()
})

/* and so does the value of a slider that waits for the last key of an arrow */
window.addEventListener('pagehide', sendWaitingSliders)
window.addEventListener('beforeunload', holdPageForSliders)

/* the language is settled first, so the first paint already speaks it */
void initLocale().then(() =>
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <TooltipProvider>
        <App />
        <UpdateCard />
      </TooltipProvider>
    </React.StrictMode>,
  ),
)
