import { useState, type DragEvent } from 'react'

const carriesFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files')

/** Files dropped anywhere on a box attach like pasted ones. Claiming the drag keeps the
 *  canvas, which listens on the window, from making frames of them. `over` while one is
 *  held over the box. */
export function useImageDrop({
  on,
  isBusy,
  onFiles,
}: {
  on: boolean
  isBusy: () => boolean
  onFiles: (files: FileList) => void
}) {
  const [over, setOver] = useState(false)
  if (!on) return { over: false, handlers: {} }
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = isBusy() ? 'none' : 'copy'
        setOver(!isBusy())
      },
      onDragLeave: (e: DragEvent) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setOver(false)
      },
      onDrop: (e: DragEvent) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        setOver(false)
        if (!isBusy()) onFiles(e.dataTransfer.files)
      },
    },
  }
}
