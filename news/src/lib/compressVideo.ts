const UPLOAD_SOFT_LIMIT = 32 * 1024 * 1024
const MAX_WIDTH = 1280

const pickMime = () => {
  const types = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ]
  for (const type of types) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) return type
  }
  return ''
}

const loadVideo = (file: File) =>
  new Promise<HTMLVideoElement>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'auto'
    video.muted = true
    video.playsInline = true
    video.setAttribute('playsinline', '')
    const fail = () => {
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo leer el video.'))
    }
    video.onloadedmetadata = () => {
      if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration) || video.duration <= 0) {
        fail()
        return
      }
      resolve(video)
    }
    video.onerror = fail
    video.src = url
  })

/**
 * Re-encode oversized uploads in the browser (canvas + MediaRecorder).
 * Used when the original is over ~32 MB so it fits the news upload cap.
 */
export const compressVideoFile = async (
  file: File,
  options?: { targetBytes?: number; maxWidth?: number; onProgress?: (ratio: number) => void },
): Promise<File> => {
  if (!file.type.startsWith('video/')) return file
  const targetBytes = options?.targetBytes || UPLOAD_SOFT_LIMIT
  if (file.size <= targetBytes) return file
  if (typeof MediaRecorder === 'undefined') return file

  const mime = pickMime()
  if (!mime) return file

  let video: HTMLVideoElement
  try {
    video = await loadVideo(file)
  } catch {
    return file
  }

  const srcUrl = video.src
  const duration = Math.max(0.5, Number(video.duration) || 1)
  const maxWidth = options?.maxWidth || MAX_WIDTH
  const scale = Math.min(1, maxWidth / Math.max(1, video.videoWidth))
  const width = Math.max(2, Math.round((video.videoWidth * scale) / 2) * 2)
  const height = Math.max(2, Math.round((video.videoHeight * scale) / 2) * 2)
  const bitsPerSecond = Math.max(
    350_000,
    Math.min(2_800_000, Math.floor((targetBytes * 8 * 0.78) / duration)),
  )

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    URL.revokeObjectURL(srcUrl)
    return file
  }

  const stream = canvas.captureStream(30)
  try {
    const media = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.()
    media?.getAudioTracks().forEach((track) => {
      if (track.readyState === 'live') stream.addTrack(track)
    })
  } catch {
    /* news embeds work without audio */
  }

  const chunks: BlobPart[] = []
  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitsPerSecond })
  } catch {
    URL.revokeObjectURL(srcUrl)
    return file
  }

  const recorded = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data?.size) chunks.push(event.data)
    }
    recorder.onerror = () => reject(new Error('Falló la compresión del video.'))
    recorder.onstop = () => resolve(new Blob(chunks, { type: mime.split(';')[0] || 'video/webm' }))
  })

  video.currentTime = 0
  try {
    await video.play()
  } catch {
    URL.revokeObjectURL(srcUrl)
    return file
  }

  recorder.start(200)
  await new Promise<void>((resolve) => {
    let raf = 0
    const tick = () => {
      if (video.ended || video.paused) {
        options?.onProgress?.(1)
        resolve()
        return
      }
      ctx.drawImage(video, 0, 0, width, height)
      const ratio = duration > 0 ? Math.min(0.99, video.currentTime / duration) : 0
      options?.onProgress?.(ratio)
      raf = window.requestAnimationFrame(tick)
    }
    video.onended = () => {
      window.cancelAnimationFrame(raf)
      options?.onProgress?.(1)
      resolve()
    }
    raf = window.requestAnimationFrame(tick)
    // Safety: never hang longer than duration + 8s
    window.setTimeout(() => {
      window.cancelAnimationFrame(raf)
      try {
        video.pause()
      } catch {
        /* ignore */
      }
      resolve()
    }, Math.ceil(duration * 1000) + 8000)
  })

  try {
    video.pause()
  } catch {
    /* ignore */
  }
  if (recorder.state !== 'inactive') recorder.stop()
  stream.getTracks().forEach((track) => track.stop())
  URL.revokeObjectURL(srcUrl)
  video.removeAttribute('src')
  video.load()

  const blob = await recorded
  if (!blob.size || blob.size >= file.size * 0.98) return file

  const base = String(file.name || 'video').replace(/\.[^.]+$/, '') || 'video'
  const ext = mime.includes('mp4') ? 'mp4' : 'webm'
  return new File([blob], `${base}.${ext}`, {
    type: blob.type || (ext === 'mp4' ? 'video/mp4' : 'video/webm'),
    lastModified: Date.now(),
  })
}

export const NEWS_VIDEO_MAX_BYTES = 80 * 1024 * 1024
export const NEWS_VIDEO_SOFT_BYTES = UPLOAD_SOFT_LIMIT
