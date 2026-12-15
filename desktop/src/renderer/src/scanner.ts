// Runs in the hidden scanner window. The main window says start/pause; this reports progress back.
import * as faceapi from '@vladmandic/face-api'
import { FACE_DETECT_MAX_SIDE } from '../../shared/crop'
import { runScan, type ConfirmedPerson, type DetectedFace, type PendingPhoto } from '../../shared/scan'
import { errorText } from './api'

// Keep in sync with backend/src/faces/face-detect.mjs: boxes and encodings must match what the server produced.
const FACE_INPUT_SIZE = 608
const FACE_MIN_SCORE = 0.2

let models: Promise<void> | null = null
function loadModels(): Promise<void> {
  return (models ??= (async () => {
    // TensorFlow.js picks WebGL (the GPU) by itself in a browser window.
    await faceapi.nets.tinyFaceDetector.loadFromUri('./models')
    await faceapi.nets.faceLandmark68Net.loadFromUri('./models')
    await faceapi.nets.faceRecognitionNet.loadFromUri('./models')
  })())
}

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

  const found = await faceapi
    .detectAllFaces(canvas, new faceapi.TinyFaceDetectorOptions({ inputSize: FACE_INPUT_SIZE, scoreThreshold: FACE_MIN_SCORE }))
    .withFaceLandmarks()
    .withFaceDescriptors()
  return found.map((d) => ({
    encoding: Array.from(d.descriptor),
    boxX: d.detection.box.x,
    boxY: d.detection.box.y,
    boxWidth: d.detection.box.width,
    boxHeight: d.detection.box.height
  }))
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
    await loadModels()
    counts = await runScan({
      people: async () => (await window.api.request<{ people: ConfirmedPerson[] }>('GET', '/faces/confirmed-encodings')).people,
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
