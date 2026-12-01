import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import jsQR from 'jsqr'
import QRCode from 'qrcode'

export function RecoveryQr({ code, size = 172 }: { code: string; size?: number }) {
  const { t } = useTranslation()
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!ref.current) return
    setFailed(false)
    QRCode.toCanvas(ref.current, code, {
      width: size,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#111827', light: '#ffffff' },
    }).catch(() => setFailed(true))
  }, [code, size])

  if (failed) return null
  return <canvas ref={ref} className="rounded-lg bg-white p-1.5" aria-label={t('settings.cloudQrLabel')} />
}

export function QrScanner({
  open,
  onClose,
  onCode,
}: {
  open: boolean
  onClose: () => void
  onCode: (text: string) => void
}) {
  const { t } = useTranslation()
  const videoRef = useRef<HTMLVideoElement>(null)
  const onCodeRef = useRef(onCode)
  const [error, setError] = useState(false)

  useEffect(() => {
    onCodeRef.current = onCode
  }, [onCode])

  useEffect(() => {
    if (!open) return
    setError(false)
    let stream: MediaStream | null = null
    let raf = 0
    let stopped = false
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })

    const stop = () => {
      stopped = true
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((track) => track.stop())
      stream = null
    }

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        })
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop())
          stream = null
          return
        }
        const video = videoRef.current
        if (!video || !ctx) {
          setError(true)
          stop()
          return
        }
        video.srcObject = stream
        await video.play()

        const tick = () => {
          if (stopped) return
          const v = videoRef.current
          if (v && v.readyState >= 2 && v.videoWidth > 0) {
            canvas.width = v.videoWidth
            canvas.height = v.videoHeight
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
            const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
            const found = jsQR(image.data, image.width, image.height, {
              inversionAttempts: 'dontInvert',
            })
            const text = found?.data?.trim()
            if (text) {
              stop()
              onCodeRef.current(text)
              return
            }
          }
          raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      } catch {
        if (!stopped) {
          setError(true)
          stop()
        }
      }
    })()

    return stop
  }, [open])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[95] grid place-items-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-sm rounded-2xl border border-line bg-bg p-4 shadow-xl">
        <b className="block text-[13.5px]">{t('settings.cloudScanTitle')}</b>
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{t('settings.cloudScanHint')}</p>
        {error ? (
          <div className="mt-3 rounded-xl border border-line bg-surface-2 p-3 text-[12px] text-danger">
            {t('settings.cloudScanCam')}
          </div>
        ) : (
          <video
            ref={videoRef}
            playsInline
            muted
            className="mt-3 aspect-square w-full rounded-xl bg-black object-cover"
          />
        )}
        <button type="button" className="btn mt-3 w-full" onClick={onClose}>
          {t('settings.cloudScanClose')}
        </button>
      </div>
    </div>
  )
}
