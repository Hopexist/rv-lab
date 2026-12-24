import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Update } from '../worker/protocol.ts'
import { App } from './App.tsx'
import { Desk, type Connect } from './desk.ts'
import { decodeShare } from './share.ts'
import { applySavedTheme } from './useTheme.ts'
import './tokens.css'
import './app.css'

const root = document.getElementById('root')
if (!root) throw new Error('missing #root')

const connect: Connect = (receive, fail) => {
  const worker = new Worker(new URL('../worker/worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<Update>) => { receive(data) }
  worker.onerror = (event) => { fail(event.message || 'The simulator could not start.') }
  return (request) => { worker.postMessage(request) }
}

const fragment = location.hash.slice(1)
const shared = decodeShare(fragment)
applySavedTheme()
createRoot(root).render(
  <StrictMode>
    <App desk={new Desk(connect, shared, fragment && !shared ? 'This link is damaged or incomplete, so this is the example instead.' : '')} />
  </StrictMode>,
)
