import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './app/App'
import { crashEngine, extentsNow } from './state/engine'

// For the engine isolation drill in tests/e2e (the engine refuses a crash unless started for the drill), and where parts
// are: tests check where a tool put them.
;(window as unknown as { simplecadDrill: unknown }).simplecadDrill = { crashEngine, extentsNow }

createRoot(document.getElementById('root')!).render(<App />)
