import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/* The merger must know the design system's own `text-*` sizes and `rounded-*`
   shapes (src/styles.css @theme), or it files `text-body` under colours and
   drops the real colour class that sits beside it. */
const TEXT_SCALE = ['micro', 'caption', 'meta', 'label', 'body', 'copy', 'lead', 'heading', 'title', 'display']
/* The faces (src/styles.css @theme). `font-medium` is a weight, so a face
   replaces a face and leaves the weight beside it. */
const FACES = ['ui', 'display', 'hero', 'heading', 'label', 'title']
const RADIUS_SHAPES = [
  'tick',
  'tag',
  'row',
  'control',
  'field',
  'menu',
  'bar',
  'panel',
  'sheet',
  'card',
  'cover',
  'hero',
]
/* The edges of a field and of an outlined button: without them a `shadow-field`
   is taken for the colour of a shadow, and two of them stay. */
const EDGES = [
  'ring',
  'field',
  'field-hover',
  'field-danger',
  'field-focus',
  'field-wrong',
  'panel',
  'bar',
  'pop',
  'modal',
]
/* The materials (src/styles.css) bring their own fill and shadow, but a `bg-*`
   or a `shadow-*` always comes after them in the stylesheet. Without this, a
   glass pill made from a `Pressable` (`bg-transparent`) loses its glass and
   leaves its text on whatever frame is behind it. */
const MATERIALS = ['glass', 'glass-strong', 'glass-panel', 'action-fill', 'on-black']

const twMerge = extendTailwindMerge<'material'>({
  extend: {
    classGroups: {
      'font-family': [{ font: FACES }],
      'font-size': [{ text: TEXT_SCALE }],
      rounded: [{ rounded: RADIUS_SHAPES }],
      shadow: [{ shadow: EDGES }],
      material: MATERIALS,
    },
    conflictingClassGroups: {
      material: ['bg-color', 'shadow', 'shadow-color'],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
