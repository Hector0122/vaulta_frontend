// Runs in the hidden scanner window: decodes each photo; the engine itself runs in the main process.
// The main window says start/pause; this reports progress back.
import { FACE_DETECT_MAX_SIDE } from '../../shared/crop'
import { runScan, type DetectedFace, type PendingPhoto } from '../../shared/scan'
import { errorText } from './api'

async function detect(photo: PendingPhoto): Promise<DetectedFace[]> {
  const bitmap = await createImageBitmap(new Blob([await window.api.fetchImage(photo.url)]))
  const scale = Math.min(1, FACE_DETECT_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()

  // Boxes come back in these ≤1024 px coordinates, the ones the server and faceCrop use.
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return window.api.detectFaces({ data: img.data, width: img.width, height: img.height })
}

let running = false
let stop = false

async function start(): Promise<void> {
  if (running) return
  running = true
  stop = false
  let counts = { done: 0, faces: 0, failed: 0 }
  window.api.scanReport({ state: 'running', ...counts })
  try {
    await window.api.prepareFaceEngine()
    counts = await runScan({
      pending: (cursor) =>
        window.api.request('GET', `/faces/pending?take=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`),
      detect,
      ingest: (results) => window.api.request('POST', '/faces/ingest', { results }),
      onProgress: (c) => window.api.scanReport({ state: 'running', ...(counts = c) }),
      stopped: () => stop
    })
    window.api.scanReport({ state: stop ? 'paused' : 'idle', ...counts })
  } catch (e) {
    window.api.scanReport({ state: 'error', ...counts, error: errorText(e) })
  } finally {
    running = false
  }
}

window.api.onScanControl((cmd) => {
  if (cmd === 'start') void start()
  else stop = true
})
