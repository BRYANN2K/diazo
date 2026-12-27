/**
 * The DOM side of the frame checks (shared/frameChecks.ts): measurements the
 * headless renderer takes inside the frame's page.
 *
 * Shipped as SOURCE STRINGS, like shared/slopCollect.ts, because they run in
 * a page that cannot import modules — server/frameChecks.ts hands them to
 * page.evaluate. Keep them self-contained ES5: no imports, no module-scope
 * helpers, no template literals, no arrow functions.
 *
 * - collectViewportChecks(): overflow, clipped text, tap targets and text
 *   contrast at the current viewport width
 * - collectLayoutProblems(width, height): at the frame's own size, content
 *   past its edge, text cut off by its box, and text or controls overlapping
 *   Both take one more argument, for the trial of the sliders
 *   (server/sliderTrial.ts): only what it counts, with the lines of each text
 *   on a phone, and which element is the title. The checks leave it out.
 * - doopFocusSetup(): list the tabbable elements and remember how each one
 *   paints unfocused
 * - doopFocusStep(): after a real Tab key press, describe where focus landed
 *   and whether anything visible changed
 */
import type { FocusableInfo, FocusStep, ViewportSnapshot } from './frameChecks.ts'

/* the selector, label and visibility helpers both collectors need; inlined
   into each function body so every function stays self-contained */
const HELPERS = `
  function selectorFor(el) {
    var doopId = el.getAttribute('data-doop-id')
    if (doopId) return '[data-doop-id="' + doopId + '"]'
    if (el.id && el.id.length < 80) return '#' + el.id
    var parts = []
    var node = el
    while (node && node !== document.body && parts.length < 7) {
      var tag = node.tagName.toLowerCase()
      var parent = node.parentElement
      if (!parent) { parts.unshift(tag); break }
      var same = []
      for (var i = 0; i < parent.children.length; i++) {
        if (parent.children[i].tagName === node.tagName) same.push(parent.children[i])
      }
      parts.unshift(tag + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(node) + 1) + ')' : ''))
      node = parent
    }
    return 'body > ' + parts.join(' > ')
  }
  function num(v, d) { var n = parseFloat(v); return isFinite(n) ? n : (d || 0) }
  function labelOf(el) {
    var t = el.getAttribute('aria-label') || (el.innerText || '').replace(/\\s+/g, ' ').trim() ||
      el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('placeholder') || ''
    if (!t && el.querySelector) {
      var img = el.querySelector('img[alt]')
      if (img) t = img.getAttribute('alt') || ''
    }
    return t.length > 40 ? t.slice(0, 39) + '…' : t
  }
  function shown(el, st, rect) {
    if (st.display === 'none' || st.visibility === 'hidden' || num(st.opacity, 1) === 0) return false
    if (rect.width < 1 || rect.height < 1) return false
    if (el.closest && el.closest('[aria-hidden="true"],[inert]')) return false
    return true
  }
  function titleOf() { return document.querySelector('h1') }
  function rectOf(r) {
    return { x: r.left + (window.scrollX || 0), y: r.top + (window.scrollY || 0), w: r.width, h: r.height }
  }
`

/** `function collectViewportChecks() { … }` as source. */
export const VIEWPORT_CHECKS_SOURCE = `function collectViewportChecks(inTrial) {
  ${HELPERS}
  var MAX_ELEMENTS = 1500
  var TAP_TAGS = /^(button|a|input|select|textarea|summary)$/
  var TAP_ROLES = /^(button|link|menuitem|tab|checkbox|radio|switch|option)$/
  var htmlEl = document.documentElement
  var vw = htmlEl.clientWidth
  function clipsX(st) { return st.overflowX !== 'visible' }
  function ownText(el) {
    var n = 0
    for (var i = 0; i < el.childNodes.length; i++) {
      var c = el.childNodes[i]
      if (c.nodeType === 3) n += (c.nodeValue || '').replace(/\\s+/g, '').length
    }
    return n
  }
  function hasAlpha(color) {
    var m = /rgba\\([^)]*,\\s*([\\d.]+)%?\\s*\\)/.exec(color || '')
    return m ? parseFloat(m[1]) > 0 : !!color && color !== 'transparent'
  }
  /* the first painted backdrop behind the element, or null when a gradient,
     image or filter in the chain makes a solid colour a guess */
  function backdropOf(el) {
    var node = el
    var hops = 0
    while (node && hops < 16) {
      var st = getComputedStyle(node)
      if ((st.backgroundImage || 'none') !== 'none') return null
      if ((st.filter || 'none') !== 'none' || (st.backdropFilter || 'none') !== 'none') return null
      var bg = st.backgroundColor || ''
      if (bg && hasAlpha(bg)) return bg
      node = node.parentElement
      hops++
    }
    return 'rgb(255, 255, 255)'
  }
  /* an element cut off or scrolled by an ancestor (other than html/body)
     cannot make the page overflow; html/body overflow-x:hidden hides it */
  function overflowContext(el) {
    var node = el.parentElement
    while (node && node !== document.body && node !== htmlEl) {
      if (clipsX(getComputedStyle(node))) return 'contained'
      node = node.parentElement
    }
    if (clipsX(getComputedStyle(document.body)) || clipsX(getComputedStyle(htmlEl))) return 'hidden'
    return 'page'
  }
  function inlineLink(el, st) {
    if (el.tagName !== 'A' || st.display !== 'inline') return false
    var p = el.parentElement
    if (!p) return false
    var own = (el.innerText || '').length
    var around = (p.innerText || '').length
    return around > own + 10
  }
  function rowOf(el, tag, r) {
    var row = { selector: selectorFor(el), tag: tag, rect: rectOf(r) }
    var id = el.getAttribute('data-doop-id')
    if (id) row.elementId = id
    var label = labelOf(el)
    if (label) row.label = label
    if (inTrial && title && el.contains(title)) row.title = true
    return row
  }
  /* how far the lines of its text go to the right, past the box that holds them */
  function textRight(el) {
    var right = 0
    var range = document.createRange()
    for (var i = 0; i < el.childNodes.length; i++) {
      var c = el.childNodes[i]
      if (c.nodeType !== 3 || !(c.nodeValue || '').replace(/\\s+/g, '')) continue
      range.selectNodeContents(c)
      var rs = range.getClientRects()
      for (var j = 0; j < rs.length; j++) if (rs[j].width > 0) right = Math.max(right, rs[j].right)
    }
    return right
  }
  var title = inTrial ? titleOf() : null
  var out = []
  var truncated = false
  var all = document.body ? document.body.querySelectorAll('*') : []
  for (var i = 0; i < all.length; i++) {
    if (out.length >= MAX_ELEMENTS) { truncated = true; break }
    var el = all[i]
    var tag = el.tagName.toLowerCase()
    if (/^(script|style|template|noscript|br|wbr|head|meta|link|title)$/.test(tag)) continue
    var st = getComputedStyle(el)
    var r = el.getBoundingClientRect()
    if (!shown(el, st, r)) continue
    var row = null
    /* overflow: the outermost element past the right edge */
    if (r.right > vw + 1 && st.position !== 'fixed') {
      var pr = el.parentElement && el.parentElement !== document.body ? el.parentElement.getBoundingClientRect() : null
      if (!pr || pr.right <= vw + 1) {
        var ctx = overflowContext(el)
        if (ctx !== 'contained') {
          (row = row || rowOf(el, tag, r)).overflowPx = r.right - vw
          if (ctx === 'hidden') row.overflowHidden = true
        }
      }
    }
    if (inTrial) {
      /* a word too long for its box runs past the screen, and its box does not */
      if (!row && st.position !== 'fixed' && !clipsX(st) && ownText(el) > 0) {
        var end = textRight(el)
        var held = end > vw + 1 && r.right <= vw + 1 ? overflowContext(el) : 'contained'
        if (held !== 'contained') {
          row = rowOf(el, tag, r)
          row.overflowPx = end - vw
          if (held === 'hidden') row.overflowHidden = true
        }
      }
      if (row) out.push(row)
      continue
    }
    var text = ownText(el)
    /* clipped text: the box hides part of its own text */
    if (text > 0) {
      var hideX = st.overflowX === 'hidden' || st.overflowX === 'clip'
      var hideY = st.overflowY === 'hidden' || st.overflowY === 'clip'
      var intentional = st.textOverflow === 'ellipsis' || (st.webkitLineClamp && st.webkitLineClamp !== 'none')
      if (hideX && el.scrollWidth > el.clientWidth + 1) {
        (row = row || rowOf(el, tag, r)).clip = { axis: 'x', hiddenPx: el.scrollWidth - el.clientWidth, intentional: !!intentional }
      } else if (hideY && el.scrollHeight > el.clientHeight + 1) {
        (row = row || rowOf(el, tag, r)).clip = { axis: 'y', hiddenPx: el.scrollHeight - el.clientHeight, intentional: !!intentional }
      }
      var bg = backdropOf(el)
      if (bg) {
        (row = row || rowOf(el, tag, r)).contrast = { color: st.color, bg: bg, fontSizePx: num(st.fontSize), fontWeight: num(st.fontWeight, 400) }
      }
    }
    /* tap targets: a control's hit area, its wrapping label's when it has one */
    var role = el.getAttribute('role') || ''
    var tappable = (TAP_TAGS.test(tag) || TAP_ROLES.test(role)) && !el.disabled &&
      !(tag === 'a' && !el.hasAttribute('href')) && !(tag === 'input' && el.type === 'hidden')
    if (tappable && !inlineLink(el, st)) {
      var hit = r
      var label = el.closest ? el.closest('label') : null
      if (label && label !== el) {
        var lr = label.getBoundingClientRect()
        if (lr.width * lr.height > hit.width * hit.height) hit = lr
      }
      (row = row || rowOf(el, tag, r)).tap = { w: hit.width, h: hit.height }
    }
    if (row) out.push(row)
  }
  return {
    width: window.innerWidth,
    clientWidth: vw,
    scrollWidth: Math.max(htmlEl.scrollWidth, document.body ? document.body.scrollWidth : 0),
    elements: out,
    truncated: truncated,
  }
}`

/** `function collectLayoutProblems(frameWidth, frameHeight) { … }` as source:
 *  the layout faults a reviewer would flag at the frame's own size, each
 *  measured on what clipping ancestors leave visible. */
export const LAYOUT_PROBLEMS_SOURCE = `function collectLayoutProblems(frameWidth, frameHeight, trial) {
  ${HELPERS}
  /* a trial compares two lists, so it needs them whole */
  var MAX_PROBLEMS = trial ? 1000 : 40
  var title = trial ? titleOf() : null
  var MAX_OVERLAP_ITEMS = 400
  var MEDIA = /^(img|svg|video|canvas|picture|iframe)$/
  var CONTROL = /^(button|input|textarea|select)$/
  var problems = []
  var count = 0
  function report(problem) {
    count++
    if (problems.length < MAX_PROBLEMS) problems.push(problem)
  }
  function ownText(el) {
    for (var i = 0; i < el.childNodes.length; i++) {
      var c = el.childNodes[i]
      if (c.nodeType === 3 && (c.nodeValue || '').replace(/\\s+/g, '')) return true
    }
    return false
  }
  function named(el) {
    var row = { selector: selectorFor(el), tag: el.tagName.toLowerCase() }
    var id = el.getAttribute('data-doop-id')
    if (id) row.elementId = id
    var label = labelOf(el)
    if (label) row.label = label
    if (title && el.contains(title)) row.title = true
    return row
  }
  function box(left, top, right, bottom) {
    return { left: left, top: top, right: right, bottom: bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
  }
  function clipsAny(st) { return st.overflowX !== 'visible' || st.overflowY !== 'visible' }
  /* what is left of an element's box once every clipping ancestor has cut it */
  function shownRect(el) {
    var r = el.getBoundingClientRect()
    var left = r.left, top = r.top, right = r.right, bottom = r.bottom
    for (var node = el.parentElement; node; node = node.parentElement) {
      if (!clipsAny(getComputedStyle(node))) continue
      var c = node.getBoundingClientRect()
      left = Math.max(left, c.left)
      top = Math.max(top, c.top)
      right = Math.min(right, c.right)
      bottom = Math.min(bottom, c.bottom)
    }
    return box(left, top, right, bottom)
  }
  /* the line boxes of an element's own text, or its box for a control */
  function linesOf(el) {
    var out = []
    if (!CONTROL.test(el.tagName.toLowerCase())) {
      var range = document.createRange()
      for (var i = 0; i < el.childNodes.length; i++) {
        var c = el.childNodes[i]
        if (c.nodeType !== 3 || !(c.nodeValue || '').replace(/\\s+/g, '')) continue
        range.selectNodeContents(c)
        var rs = range.getClientRects()
        for (var j = 0; j < rs.length; j++) if (rs[j].width > 0 && rs[j].height > 0) out.push(rs[j])
      }
    }
    if (!out.length) out.push(el.getBoundingClientRect())
    return out
  }
  function sx() { return window.scrollX || 0 }
  function sy() { return window.scrollY || 0 }
  function rectFor(b) {
    return { x: Math.round(b.left + sx()), y: Math.round(b.top + sy()), w: Math.round(b.width), h: Math.round(b.height) }
  }

  var all = []
  var nodes = document.body ? document.body.querySelectorAll('*') : []
  for (var i = 0; i < nodes.length && all.length < 3000; i++) {
    var el = nodes[i]
    var tag = el.tagName.toLowerCase()
    if (/^(script|style|template|noscript|br|wbr|head|meta|link|title|option)$/.test(tag)) continue
    if (!shown(el, getComputedStyle(el), el.getBoundingClientRect())) continue
    all.push(el)
  }
  /* what a reader notices: text, controls and pictures */
  var texts = []
  var readable = []
  var leaves = []
  for (var k = 0; k < all.length; k++) {
    var node = all[k]
    var t = node.tagName.toLowerCase()
    var text = ownText(node)
    if (text) texts.push(node)
    if (text || CONTROL.test(t)) readable.push(node)
    if (text || CONTROL.test(t) || MEDIA.test(t)) leaves.push(node)
  }

  /* past the left or right edge: each element, since each is its own fix;
     past the bottom: one line for the lot, led by the topmost element it cuts */
  var below = null
  var belowCount = 0
  var lowest = 0
  for (var a = 0; trial !== 'phone' && a < leaves.length; a++) {
    var leaf = leaves[a]
    var b = shownRect(leaf)
    if (b.width < 1 || b.height < 1) continue
    var x = b.left + sx()
    var y = b.top + sy()
    var past = {}
    var off = false
    if (x < -1) { past.left = Math.round(-x); off = true }
    if (x + b.width > frameWidth + 1) { past.right = Math.round(x + b.width - frameWidth); off = true }
    if (off) {
      var row = named(leaf)
      row.type = 'off-frame'
      row.rect = rectFor(b)
      row.past = past
      report(row)
    }
    if (y + b.height > frameHeight + 1) {
      belowCount++
      lowest = Math.max(lowest, y + b.height)
      if (!below || y < below.y) below = { el: leaf, b: b, y: y }
    }
  }
  if (below) {
    var low = named(below.el)
    low.type = 'off-frame'
    low.rect = rectFor(below.b)
    low.past = { bottom: Math.round(lowest - frameHeight) }
    low.below = belowCount
    report(low)
  }

  /* text its own box cuts off; a picture a rounded card crops is meant to be */
  for (var m = 0; m < all.length; m++) {
    var boxEl = all[m]
    var st = getComputedStyle(boxEl)
    if (!clipsAny(st)) continue
    if (/^(auto|scroll)$/.test(st.overflowX) || /^(auto|scroll)$/.test(st.overflowY)) continue
    var bounds = boxEl.getBoundingClientRect()
    var cut = false
    var cutText = null
    for (var n = 0; n < texts.length && (!cut || trial); n++) {
      var te = texts[n]
      if (te !== boxEl && !boxEl.contains(te)) continue
      var known = cut
      cut = false
      if (te === boxEl && (te.scrollWidth > te.clientWidth + 1 || te.scrollHeight > te.clientHeight + 1)) cut = true
      var lines = linesOf(te)
      for (var q = 0; q < lines.length && !cut; q++) {
        var l = lines[q]
        if (l.right > bounds.right + 1 || l.bottom > bounds.bottom + 1 || l.left < bounds.left - 1 || l.top < bounds.top - 1)
          cut = true
      }
      /* the title before any other text that this box cuts. A box that holds it is not the title here: it is
         named by the text that is cut */
      var isTitle = !!title && title.contains(te)
      if (cut && trial && (!cutText || (isTitle && !cutText.title))) {
        cutText = named(te)
        cutText.title = isTitle
      }
      cut = cut || known
    }
    if (!cut) continue
    var clipped = named(boxEl)
    clipped.type = 'clipped'
    clipped.rect = rectFor(bounds)
    if (st.textOverflow === 'ellipsis') clipped.ellipsis = true
    if (cutText) clipped.cut = cutText
    report(clipped)
  }

  /* text and controls on top of each other: each line box of wrapped text,
     not the box round all its lines, which covers whatever sits beside them */
  var sized = []
  for (var r = 0; trial !== 'phone' && r < readable.length && sized.length < MAX_OVERLAP_ITEMS; r++) {
    var item = readable[r]
    var shownBox = shownRect(item)
    if (shownBox.width < 1 || shownBox.height < 1) continue
    var raw = linesOf(item)
    var cutLines = []
    for (var z = 0; z < raw.length; z++) {
      var line = box(
        Math.max(raw[z].left, shownBox.left),
        Math.max(raw[z].top, shownBox.top),
        Math.min(raw[z].right, shownBox.right),
        Math.min(raw[z].bottom, shownBox.bottom)
      )
      if (line.width > 0 && line.height > 0) cutLines.push(line)
    }
    if (cutLines.length) sized.push({ el: item, shown: shownBox, lines: cutLines })
  }
  function overlapOf(one, two) {
    for (var u = 0; u < one.length; u++) {
      for (var v = 0; v < two.length; v++) {
        var w = Math.min(one[u].right, two[v].right) - Math.max(one[u].left, two[v].left)
        var h = Math.min(one[u].bottom, two[v].bottom) - Math.max(one[u].top, two[v].top)
        /* a few px is a tight line height or a hairline, not an overlap */
        if (w > 4 && h > 4) return { w: Math.round(w), h: Math.round(h) }
      }
    }
    return null
  }
  for (var p1 = 0; p1 < sized.length; p1++) {
    for (var p2 = p1 + 1; p2 < sized.length; p2++) {
      var first = sized[p1]
      var second = sized[p2]
      if (first.el.contains(second.el) || second.el.contains(first.el)) continue
      var hit = overlapOf(first.lines, second.lines)
      if (!hit) continue
      var over = named(first.el)
      over.type = 'overlap'
      over.rect = rectFor(first.shown)
      over.other = named(second.el)
      over.overlap = hit
      report(over)
    }
  }
  return { width: frameWidth, height: frameHeight, problems: problems, problemCount: count }
}`

/* how an element paints: everything a focus style usually changes, on the
   element and its ::before / ::after */
const SIGNATURE = `
  function paintOf(el) {
    var parts = []
    var targets = [getComputedStyle(el), getComputedStyle(el, '::before'), getComputedStyle(el, '::after')]
    for (var i = 0; i < targets.length; i++) {
      var s = targets[i]
      parts.push(
        s.outlineStyle === 'none' ? 'none' : s.outlineStyle + ' ' + s.outlineWidth + ' ' + s.outlineColor,
        s.boxShadow, s.borderTopColor, s.borderRightColor, s.borderBottomColor, s.borderLeftColor,
        s.borderTopWidth, s.backgroundColor, s.backgroundImage, s.color, s.textDecorationLine,
        s.opacity, s.transform, i > 0 ? s.content : ''
      )
    }
    return parts.join('|')
  }
`

/** `function doopFocusSetup() { … }` as source: blurs the page, lists the
 *  tabbable elements in DOM order and stores their unfocused paint. */
export const FOCUS_SETUP_SOURCE = `function doopFocusSetup() {
  ${HELPERS}
  ${SIGNATURE}
  var SELECTOR = 'a[href],area[href],button,input,select,textarea,summary,iframe,[tabindex],[contenteditable=""],[contenteditable="true"]'
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur()
  var list = []
  var paints = []
  var info = []
  var nodes = document.querySelectorAll(SELECTOR)
  for (var i = 0; i < nodes.length && list.length < 400; i++) {
    var el = nodes[i]
    if (el.disabled || (el.tagName === 'INPUT' && el.type === 'hidden')) continue
    var ti = el.tabIndex
    if (ti < 0) continue
    var st = getComputedStyle(el)
    if (!shown(el, st, el.getBoundingClientRect())) continue
    list.push(el)
    paints.push(paintOf(el))
    var row = { selector: selectorFor(el), tag: el.tagName.toLowerCase(), tabIndex: ti }
    var id = el.getAttribute('data-doop-id')
    if (id) row.elementId = id
    var label = labelOf(el)
    if (label) row.label = label
    info.push(row)
  }
  window.__doopFocus = { list: list, paints: paints, first: null }
  return info
}`

/** `function doopFocusStep() { … }` as source: where the last Tab press put
 *  focus, or null once focus left the document's elements or came back to
 *  where the walk started. */
export const FOCUS_STEP_SOURCE = `function doopFocusStep() {
  ${HELPERS}
  ${SIGNATURE}
  var state = window.__doopFocus
  var el = document.activeElement
  if (!state || !el || el === document.body || el === document.documentElement) return null
  if (state.first === el) return null
  if (!state.first) state.first = el
  var index = state.list.indexOf(el)
  var visibleChange = true
  if (index > -1) visibleChange = paintOf(el) !== state.paints[index]
  var step = {
    selector: selectorFor(el),
    tag: el.tagName.toLowerCase(),
    rect: rectOf(el.getBoundingClientRect()),
    index: index,
    visibleChange: visibleChange,
  }
  var id = el.getAttribute('data-doop-id')
  if (id) step.elementId = id
  var label = labelOf(el)
  if (label) step.label = label
  return step
}`

/** Expressions for page.evaluate: declaration + call. */
export const VIEWPORT_CHECKS_EXPR = `${VIEWPORT_CHECKS_SOURCE}\n;collectViewportChecks()`
export const FOCUS_SETUP_EXPR = `${FOCUS_SETUP_SOURCE}\n;doopFocusSetup()`
export const FOCUS_STEP_EXPR = `${FOCUS_STEP_SOURCE}\n;doopFocusStep()`

/** The layout pass at a frame's own size, for page.evaluate. */
export function layoutProblemsExpr(width: number, height: number): string {
  return `${LAYOUT_PROBLEMS_SOURCE}\n;collectLayoutProblems(${Math.round(width)}, ${Math.round(height)})`
}

/* typed evaluators for hosts with a DOM at hand (jsdom tests) */
export function collectViewportChecks(): ViewportSnapshot {
  return new Function(`${VIEWPORT_CHECKS_SOURCE}; return collectViewportChecks()`)() as ViewportSnapshot
}
export function focusSetup(): FocusableInfo[] {
  return new Function(`${FOCUS_SETUP_SOURCE}; return doopFocusSetup()`)() as FocusableInfo[]
}
export function focusStep(): FocusStep | null {
  return new Function(`${FOCUS_STEP_SOURCE}; return doopFocusStep()`)() as FocusStep | null
}
