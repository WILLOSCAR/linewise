import { useEffect, useRef, useState } from 'preact/hooks'
import { Camera, Check, FileImage, RotateCcw } from 'lucide-preact'
import { Modal } from './controls.tsx'

// On phones use the system rear-camera picker. This preview also gives the
// desktop build a real camera path with an explicit shutter and retake.
export function Capture({
  close,
  accept,
  album,
}: {
  close: () => void
  accept: (f: File) => void
  album: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false),
    [error, setError] = useState('')
  const [shot, review] = useState<{ url: string; photo: File }>()
  useEffect(() => {
    if (shot) return () => URL.revokeObjectURL(shot.url)
    let open = true,
      stream: MediaStream | undefined
    function release() {
      stream?.getTracks().forEach((t) => t.stop())
    }
    const el = video.current!
    const stop = () => {
      open = false
      release()
      el.srcObject = null
    }
    setReady(false)
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        audio: false,
      })
      .then(async (result) => {
        stream = result
        if (!open) {
          release()
          return
        }
        el.srcObject = result
        await el.play()
        if (open) setReady(true)
      })
      .catch(() => {
        release()
        if (open) setError('无法打开相机。可以检查相机权限，或直接从相册选择照片。')
      })
    const hide = () => {
      if (document.hidden && open) {
        stop()
        close()
      }
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', hide)
    }
  }, [shot])
  function take() {
    const el = video.current
    if (!el?.videoWidth) return
    const c = document.createElement('canvas')
    c.width = el.videoWidth
    c.height = el.videoHeight
    c.getContext('2d')!.drawImage(el, 0, 0)
    c.toBlob(
      (blob) => {
        if (!video.current) return
        if (!blob) {
          setError('拍摄失败，请从相册导入。')
          return
        }
        review({
          url: URL.createObjectURL(blob),
          photo: new File([blob], 'wall.jpg', { type: 'image/jpeg' }),
        })
      },
      'image/jpeg',
      0.96,
    )
  }
  return (
    <Modal title={shot ? '使用这张照片？' : '拍摄岩墙'} close={close} extra="camera-preview">
      {shot ? (
        <img src={shot.url} alt="拍摄预览" />
      ) : (
        !error && (
          <div class="live">
            <video muted ref={video} autoPlay playsInline />
            <i />
          </div>
        )
      )}
      <p>{error || '让起点和顶点同时入镜。避免拍到其他攀爬者。'}</p>
      {shot ? (
        <div class="row end">
          <button class="soft" onClick={() => review(undefined)}>
            <RotateCcw />
            重拍
          </button>
          <button class="primary" onClick={() => accept(shot.photo)}>
            <Check />
            使用照片
          </button>
        </div>
      ) : (
        <div class="row end">
          <button class="soft" onClick={album}>
            <FileImage />
            从相册导入
          </button>
          {!error && (
            <button class="primary" onClick={take} disabled={!ready}>
              <Camera />
              拍照
            </button>
          )}
        </div>
      )}
    </Modal>
  )
}
