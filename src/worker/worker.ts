import { createHandler, type Request } from './protocol.ts'

const handle = createHandler(
  (update) => { postMessage(update) },
  (callback) => { setTimeout(callback, 0) },
  () => performance.now(),
)

addEventListener('message', (event: MessageEvent<Request>) => { handle(event.data) })
