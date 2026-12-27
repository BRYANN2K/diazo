import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactElement,
  type RefObject,
} from 'react'
import type { TaggedPiece } from '../lib/nameTags'
import { WHO_COLOR } from '../lib/presence'
import { cn } from '../lib/utils'
import { useControlScale } from './ui/control-scale'
import { Input } from './ui/input'
import { composerTextClass, Textarea, textareaVariants } from './ui/textarea'

/* The names in the words of a comment, drawn as tags: in the words one reads, and in a field,
   where the tags are a layer behind it (src/lib/nameTags.ts says which name has which colour). */

const isSpace = (letter: string | undefined) => letter === undefined || /\s/.test(letter)

/** The words, each name on the colour of who it is. No letter has another place for it. */
export function NameTags({ pieces }: { pieces: readonly TaggedPiece[] }) {
  return pieces.map(({ text, who }, i) =>
    who ? (
      <span
        key={i}
        data-mention={who}
        className="name-tag"
        style={
          {
            '--name-ground': WHO_COLOR[who],
            /* never under the comma or the bracket beside it */
            '--name-before': isSpace(pieces[i - 1]?.text.at(-1)) ? '2px' : '0px',
            '--name-after': isSpace(pieces[i + 1]?.text[0]) ? '2px' : '0px',
          } as CSSProperties
        }
      >
        {text}
      </span>
    ) : (
      text
    ),
  )
}

type Field = HTMLTextAreaElement | HTMLInputElement

/** All the letters of a field, behind it, at the same places. The letters of the field itself
 *  are not seen then: those of a name are black, and a field has one colour for all of its own. */
function Behind({
  fieldRef,
  pieces,
  isComposing,
  className,
}: {
  fieldRef: RefObject<Field | null>
  pieces: readonly TaggedPiece[]
  isComposing: boolean
  className: string
}) {
  const layer = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const field = fieldRef.current
    const el = layer.current
    if (!field || !el) return
    const follow = () => {
      el.style.top = `${field.offsetTop}px`
      el.style.height = `${field.offsetHeight}px`
      /* a scroll bar that takes room takes it from the words */
      el.style.setProperty('--scroll-bar', `${field.offsetWidth - field.clientWidth}px`)
      el.scrollTo({ left: field.scrollLeft, top: field.scrollTop })
    }
    follow()
    const resized = new ResizeObserver(follow)
    resized.observe(field)
    field.addEventListener('scroll', follow)
    return () => {
      resized.disconnect()
      field.removeEventListener('scroll', follow)
    }
  }, [fieldRef, pieces])

  return (
    <div
      ref={layer}
      aria-hidden
      data-names-behind=""
      className={cn(
        className,
        'pointer-events-none absolute inset-x-0 overflow-hidden shadow-none select-none forced-colors:hidden',
        /* the field shakes and fades with its words */
        isComposing && 'dark:invisible',
        'group-has-disabled/named:opacity-60 group-has-aria-invalid/named:animate-[field-shake_300ms_var(--ease-out)]',
      )}
    >
      {/* a last line that is empty has its height too, and the caret its room */}
      <div className="mr-(--scroll-bar) pr-px after:content-['\200b']">
        <NameTags pieces={pieces} />
      </div>
    </div>
  )
}

/** The field keeps its place in the page when the first name comes, and with it the keyboard. */
function Named({
  layer,
  className,
  children,
}: {
  layer: ReactElement | false
  className?: string | false
  children: ReactElement
}) {
  return (
    <div className={cn('group/named relative', className)}>
      {layer}
      {children}
    </div>
  )
}

/** The class of the field over its layer. While one composes letters, the browser marks them in
 *  its own way: the field shows its own then, and in the dark, where they are light, no tag. */
const overLayer = (isComposing: boolean) => cn('relative bg-transparent', !isComposing && 'letters-behind')

function useComposing() {
  const [isComposing, setIsComposing] = useState(false)
  const on = { onCompositionStart: () => setIsComposing(true), onCompositionEnd: () => setIsComposing(false) }
  return { isComposing, on }
}

const hasName = (pieces: readonly TaggedPiece[]) => pieces.some((piece) => piece.who)

interface NamedProps<F extends Field> {
  fieldRef: RefObject<F | null>
  /** its value, cut into names and words */
  pieces: readonly TaggedPiece[]
}

/** A `Textarea` that shows the names in it as tags. */
export function NamedTextarea({
  fieldRef,
  pieces,
  className,
  ...props
}: NamedProps<HTMLTextAreaElement> & Omit<ComponentProps<typeof Textarea>, 'ref' | 'variant'>) {
  const scale = useControlScale()
  const isNamed = hasName(pieces)
  const { isComposing, on } = useComposing()
  return (
    <Named
      layer={
        isNamed && (
          <Behind
            fieldRef={fieldRef}
            pieces={pieces}
            isComposing={isComposing}
            className={cn(textareaVariants({ scale }), className, 'break-words whitespace-pre-wrap')}
          />
        )
      }
    >
      <Textarea ref={fieldRef} className={cn(className, isNamed && overLayer(isComposing))} {...props} {...on} />
    </Named>
  )
}

/** The same for the one line of a row's own field, 28px tall. */
export function NamedInput({
  fieldRef,
  pieces,
  className,
  ...props
}: NamedProps<HTMLInputElement> & Omit<ComponentProps<typeof Input>, 'ref' | 'variant' | 'inputSize'>) {
  const isNamed = hasName(pieces)
  const { isComposing, on } = useComposing()
  return (
    <Named
      className={isNamed && 'rounded-row bg-paper'}
      layer={
        isNamed && (
          <Behind
            fieldRef={fieldRef}
            pieces={pieces}
            isComposing={isComposing}
            className={cn(
              composerTextClass /* one line stands in its field by the height of its letters, and is cut before its edge */,
              '[line-height:normal]! mx-1.5 flex items-center px-0.5 whitespace-pre text-ink',
            )}
          />
        )
      }
    >
      <Input
        ref={fieldRef}
        inputSize="sm"
        className={cn(className, isNamed && overLayer(isComposing))}
        {...props}
        {...on}
      />
    </Named>
  )
}
