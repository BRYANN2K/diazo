import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { shownValue, type NumberSlider } from '../../../shared/sliders'
import type { Frame } from '../../../shared/types'
import { useIsMobile } from '@/hooks/use-mobile'
import { backdropTone } from '../../lib/backdrop'
import { isCanvasElement } from '../../lib/drawing'
import { followGrips, type FrameGrip, type FrameGrips as Grips, type GripShape } from '../../lib/frameBridge'
import type { PathPoint, Point } from '../../lib/gripPath'
import { gripUnder } from '../../lib/gripCatch'
import { outlinePath } from '../../lib/gripPlace'
import { pullGrip, type PullMarks } from '../../lib/gripPull'
import { useMyself, WHO_COLOR } from '../../lib/presence'
import { useIsPlaying } from '../../lib/playing'
import { giveSlidersBack, keepSliders, keepSlidersNow, showSliders, useShownSliders } from '../../lib/sliderEdits'
import { closeThread } from '../../lib/openThread'
import { handIsFree, holdInHand, setFollowed, setOverGrip, useSliderHand } from '../../lib/sliderHand'
import { useStore } from '../../lib/store'
import { useSetter } from '../tune/TuneGroup'
import { movingName, useOtherHand, useOtherTexts } from '../tune/use-other-hand'
import { useTuneSliders } from '../tune/use-tune-sliders'
import { IN_PIN_LAYER, PinLayer } from '../PinLayer'
import { GripLabel } from './GripLabel'
import { GripWish } from './GripWish'

/* on-screen px, like the squares of what is picked */
export const px = (size: number) => `calc(${size}px / var(--zoom, 1))`

interface FrameGripsProps {
  frame: Frame
  /** a square is under the hand, or in it: what the frame shows under the pointer gives way */
  onOver: (isOver: boolean) => void
}

/** The squares on the things that the sliders of a picked frame move, and what shows while one pulls them.
 *  The editor draws them over the frame. They are for the pointer: the row in "Tune" is the way in for the
 *  keyboard and for a screen reader. */
export function FrameGrips(props: FrameGripsProps) {
  const isAlone = useStore((s) => s.selectedIds.length === 1)
  const isDrawn = useStore((s) => !!s.streams[props.frame.id])
  const isPlaying = useIsPlaying()
  const isMobile = useIsMobile()
  const { userId } = useMyself()
  if (!isAlone || isDrawn || isPlaying || isMobile || !userId) return null
  return <PulledThings {...props} by={userId} />
}

interface Shown {
  slider: NumberSlider
  grip: FrameGrip & { at: Point }
}

function PulledThings({ frame, onOver, by }: FrameGripsProps & { by: string }) {
  const all = useTuneSliders(frame)
  /* a colour, a choice, a switch and a word have their row alone */
  const sliders = useMemo(() => all.filter((slider) => slider.kind === 'number'), [all])
  const own = useShownSliders((s) => s.shown[frame.id])
  const others = useOtherTexts(sliders.map((slider) => ({ frameId: frame.id, slider })))
  const texts = Object.fromEntries(
    sliders.map((slider, at) => [slider.variable, own?.[slider.variable] ?? others[at] ?? slider.text]),
  )
  const names = sliders.map(({ variable }) => variable).join(' ')
  const [grips, setGrips] = useState<Grips>({})
  const [over, setOver] = useState<string | null>(null)
  const [pulling, setPulling] = useState<(PullMarks & { variable: string }) | null>(null)
  const held = useSliderHand((s) => (s.held?.frameId === frame.id ? s.held.variable : null))
  const seeThrough = useMemo(() => isCanvasElement(frame.html), [frame.html])

  /* the frame says where the things are, for as long as the squares show */
  useEffect(() => {
    if (!names) {
      /* nothing to follow, and the line above the bar waits to hear it */
      setFollowed({ frameId: frame.id, hasGrips: false })
      return
    }
    let hasGrips = false
    return followGrips(frame.id, names.split(' '), (next) => {
      hasGrips ||= Object.values(next).some(({ at, why }) => !!at && !why)
      const { followed } = useSliderHand.getState()
      if (followed?.frameId !== frame.id || followed.hasGrips !== hasGrips) setFollowed({ frameId: frame.id, hasGrips })
      setGrips(next)
    })
  }, [frame.id, names])

  const inHand = pulling?.variable ?? held
  const shown = sliders.flatMap((slider): Shown[] => {
    const grip = grips[slider.variable]
    if (!grip?.at) return []
    /* the one in the hand stays, also past an edge */
    return !grip.why || inHand === slider.variable ? [{ slider, grip: { ...grip, at: grip.at } }] : []
  })

  const latest = useRef({ frame, shown, sliders, texts, onOver, by })
  const pull = useRef<{ variable: string; letGo: () => void } | null>(null)
  const looks = useRef<() => void>(() => {})
  const pointer = useRef<{ clientX: number; clientY: number; target: EventTarget | null } | null>(null)
  useLayoutEffect(() => {
    latest.current = { frame, shown, sliders, texts, onOver, by }
    /* the slider has left the frame under the hand: its value is kept, or a notice says why not */
    const { current } = pull
    if (current && !sliders.some(({ variable }) => variable === current.variable)) current.letGo()
  })

  useLayoutEffect(() => {
    const stage = document.querySelector<HTMLElement>('.stage')
    if (!stage) return
    const caught = (at: { clientX: number; clientY: number; target: EventTarget | null }) =>
      gripUnder(
        at,
        latest.current.frame,
        latest.current.shown.map(({ slider, grip }) => ({ name: slider.variable, at: grip.at })),
      )
    const look = () => {
      if (pull.current) return
      setOver(pointer.current && caught(pointer.current))
    }
    const onMove = (e: PointerEvent) => {
      const isHover = e.pointerType !== 'touch' && !e.buttons
      pointer.current = isHover ? { clientX: e.clientX, clientY: e.clientY, target: e.target } : null
      look()
    }
    const onLeave = () => {
      pointer.current = null
      look()
    }
    const onPress = (e: PointerEvent) => {
      if (pull.current || e.button !== 0 || !e.isPrimary || e.pointerType === 'touch') return
      /* ⌃-click is a right click on a Mac, and with Space held the hand is the canvas's */
      if ((e.ctrlKey && /mac/i.test(navigator.platform)) || useStore.getState().panMode) return
      const variable = caught(e)
      const slider = latest.current.sliders.find((one) => one.variable === variable)
      if (!slider) return
      e.stopPropagation()
      /* on a pin, the press is not the pin's: its thread stays shut, another one closes, and it takes no focus */
      closeThread()
      stage.addEventListener('mousedown', keepFocusOff, { capture: true, once: true })
      keepSlidersNow()
      const target = { frameId: latest.current.frame.id, variable: slider.variable, name: slider.name }
      setOver(slider.variable)
      const letGo = pullGrip(e, {
        stage,
        frame: () => latest.current.frame,
        slider: () => latest.current.sliders.find((one) => one.variable === slider.variable) ?? slider,
        /* what the square shows, also when that is in the hand of somebody else */
        from:
          useShownSliders.getState().shown[target.frameId]?.[slider.variable] ??
          latest.current.texts[slider.variable] ??
          slider.text,
        onMarks: (marks) => setPulling({ ...marks, variable: slider.variable }),
        onShow: (text) => {
          holdInHand(target)
          showSliders([{ ...target, text }])
        },
        onKeep: (text) => {
          handIsFree()
          void keepSliders([{ ...target, text }], latest.current.by)
        },
        onGiveBack: () => {
          handIsFree()
          giveSlidersBack([target])
        },
        onEnd: () => {
          pull.current = null
          setPulling(null)
          setOver(null)
        },
      })
      pull.current = { variable: slider.variable, letGo }
    }
    stage.addEventListener('pointermove', onMove, true)
    stage.addEventListener('pointerleave', onLeave)
    stage.addEventListener('pointerdown', onPress, true)
    const unsubscribe = useStore.subscribe((now, was) => {
      if (now.viewport !== was.viewport) look()
    })
    looks.current = look
    return () => {
      stage.removeEventListener('pointermove', onMove, true)
      stage.removeEventListener('pointerleave', onLeave)
      stage.removeEventListener('pointerdown', onPress, true)
      unsubscribe()
      /* the frame is deleted, locked, drawn by an agent or let go under the hand */
      pull.current?.letGo()
    }
  }, [])
  /* a thing that moves by itself comes under a still pointer, or leaves it */
  useLayoutEffect(() => looks.current(), [grips])

  const isOver = !!over || !!pulling
  useLayoutEffect(() => {
    if (!isOver) return
    latest.current.onOver(true)
    setOverGrip(true)
    const cursor = document.createElement('style')
    cursor.textContent = '.stage, .stage * { cursor: default !important; }'
    document.head.append(cursor)
    return () => {
      cursor.remove()
      latest.current.onOver(false)
      setOverGrip(false)
    }
  }, [isOver])

  const named = shown.find(({ slider }) => slider.variable === (pulling?.variable ?? over))
  const tone = ({ grip }: Shown) => backdropTone(grip.backdrop, { seeThrough, box: grip.box ?? undefined, frame })
  return (
    <div data-frame-grips="" aria-hidden className="pointer-events-none absolute inset-0 z-[6]">
      {pulling && named && (
        <div data-backdrop={tone(named)}>
          {pulling.outline && <LeftOutline shape={pulling.outline} />}
          {pulling.path.length > 1 && <PathLine path={pulling.path} />}
        </div>
      )}
      {/* under every square of one's own */}
      {shown.map(
        ({ slider, grip }) =>
          slider.ask && (
            <GripWish
              key={slider.variable}
              frame={frame}
              slider={slider}
              ask={slider.ask}
              backdrop={tone({ slider, grip })}
              isQuiet={!!pulling || named?.slider.variable === slider.variable}
            />
          ),
      )}
      <OverPins frame={frame}>
        {shown.map((one) => (
          <Grip
            key={one.slider.variable}
            frameId={frame.id}
            slider={one.slider}
            text={texts[one.slider.variable] ?? one.slider.text}
            isOwn={own?.[one.slider.variable] !== undefined}
            at={one.grip.at}
            backdrop={tone(one)}
            hasRing={one === named || held === one.slider.variable}
          />
        ))}
      </OverPins>
      {named && (
        <GripLabel
          frame={frame}
          at={named.grip.at}
          name={named.slider.name}
          value={shownValue(named.slider, texts[named.slider.variable] ?? named.slider.text)}
        />
      )}
    </div>
  )
}

/** The box of the frame in the layer of the pins: a square is over a closed pin, whose own
 *  layer is over every frame, and under an open one. */
function OverPins({ frame, children }: { frame: Frame; children: ReactNode }) {
  const layer = useContext(PinLayer)
  if (!layer) return null
  const { x, y, width, height, rotation } = frame
  return createPortal(
    <div
      aria-hidden
      data-grip-squares=""
      className="pointer-events-none absolute"
      style={{
        left: x,
        top: y,
        width,
        height,
        transform: rotation ? `rotate(${rotation}deg)` : undefined,
        zIndex: IN_PIN_LAYER.grips,
      }}
    >
      {children}
    </div>,
    layer,
  )
}

/** The keyboard is the canvas's after a press on a square, whatever is under it. */
function keepFocusOff(e: Event) {
  e.preventDefault()
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

/** One square, 11px at every zoom, in the colour that it has in its row. */
function Grip({
  frameId,
  slider,
  text,
  isOwn,
  at,
  backdrop,
  hasRing,
}: {
  frameId: string
  slider: NumberSlider
  text: string
  /** the value is under one's own hand, or on its way from it */
  isOwn: boolean
  at: Point
  backdrop: 'light' | 'dark' | undefined
  hasRing: boolean
}) {
  const other = useOtherHand(frameId, slider, !isOwn)
  const { who } = useSetter(frameId, slider, text, undefined, other)
  return (
    <div
      data-grip={slider.variable}
      data-grip-who={who ?? 'left'}
      data-backdrop={backdrop}
      className="absolute box-border border-solid border-on-mark forced-color-adjust-none"
      style={{
        left: at.x,
        top: at.y,
        width: px(11),
        height: px(11),
        borderWidth: px(1),
        transform: 'translate(-50%, -50%)',
        background: who ? WHO_COLOR[who] : 'white',
        boxShadow: hasRing || movingName(other) ? `0 0 0 ${px(2)} var(--trace)` : undefined,
      }}
    />
  )
}

/** Where the thing can go, as thin at every zoom. */
function PathLine({ path }: { path: readonly PathPoint[] }) {
  return (
    <svg className="absolute inset-0 size-full overflow-visible">
      <polyline
        data-grip-path=""
        points={path.map(({ x, y }) => `${x},${y}`).join(' ')}
        fill="none"
        stroke="var(--trace)"
        style={{ strokeWidth: px(1.25), strokeDasharray: `${px(1.5)} ${px(2.5)}` }}
      />
    </svg>
  )
}

/** Where the agent had left the thing: its box, with its round corners. */
export function LeftOutline({ shape }: { shape: GripShape }) {
  return (
    <svg className="absolute inset-0 size-full overflow-visible">
      <path
        data-grip-outline=""
        d={outlinePath(shape)}
        transform={`translate(${shape.x} ${shape.y}) rotate(${shape.turn})`}
        fill="none"
        stroke="var(--trace)"
        strokeOpacity={0.6}
        style={{ strokeWidth: px(1), strokeDasharray: `${px(3)} ${px(2)}` }}
      />
    </svg>
  )
}
