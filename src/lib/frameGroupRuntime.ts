/** Runs inside the sandboxed frame: the box of a group of elements that are placed
 *  freely, what each keeps when the group goes, and how what it holds follows its size.
 *
 *  A group is tried on the live document first, in one go and before anything is painted.
 *  Every element is then where it was, or there is no group. The document is put back in
 *  both cases: the page writes the answer into the saved HTML (src/lib/layers.ts). */
export const FRAME_GROUP_RUNTIME = `
  var GROUP = 'data-doop-group'
  /* a box counts as unmoved under this, in px: what a turned parent costs in rounding */
  var STILL_PX = 0.05
  /* what a rule on "parent > child" or ":first-child" can take away from an element that gets a new parent */
  var KEPT_STYLES = ['display', 'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height',
    'letter-spacing', 'text-align', 'text-transform', 'text-decoration-line', 'white-space', 'visibility', 'opacity',
    'background-color', 'background-image', 'background-size', 'background-position', 'box-shadow', 'filter',
    'mix-blend-mode', 'z-index', 'overflow-x', 'overflow-y', 'object-fit', 'fill', 'stroke', 'stroke-width',
    'transform', 'rotate', 'scale', 'translate', 'box-sizing',
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
    'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
    'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'flex-grow', 'flex-shrink', 'flex-basis', 'align-self', 'order']
  /* a new box shows nothing by itself, whatever the page says of its "div" */
  var BARE_BOX = { 'display': 'block', 'float': 'none', 'box-sizing': 'border-box', 'opacity': '1', 'z-index': 'auto',
    'background-color': 'rgba(0, 0, 0, 0)', 'background-image': 'none', 'box-shadow': 'none', 'filter': 'none',
    'backdrop-filter': 'none', 'clip-path': 'none', 'overflow-x': 'visible', 'overflow-y': 'visible',
    'transform': 'none', 'translate': 'none', 'rotate': 'none', 'scale': 'none',
    'border-top-width': '0px', 'border-right-width': '0px', 'border-bottom-width': '0px', 'border-left-width': '0px',
    'outline-style': 'none', 'min-width': '0px', 'min-height': '0px', 'max-width': 'none', 'max-height': 'none',
    'padding-top': '0px', 'padding-right': '0px', 'padding-bottom': '0px', 'padding-left': '0px',
    'margin-top': '0px', 'margin-right': '0px', 'margin-bottom': '0px', 'margin-left': '0px' }

  /* the browser lays out in 64ths of a px and writes fewer digits than that */
  function layoutPx(value) { return Math.round((parseFloat(value) || 0) * 64) / 64 }
  /* A style is kept in six digits, and what is left of them is cut to a whole 64th: 771.3125px
     would come back one 64th short. So the sixth digit is rounded away from zero, up to
     10,000px, where it is larger than a 64th. */
  function writtenPx(value) {
    var length = layoutPx(value)
    if (Math.abs(length) >= 1e4) return length + 'px'
    var digits = Math.pow(10, 5 - Math.max(0, Math.floor(Math.log10(Math.abs(length) || 1))))
    return (length < 0 ? -1 : 1) * Math.ceil(Math.abs(length) * digits - 1e-6) / digits + 'px'
  }
  function isFree(cs) { return cs.position === 'absolute' || cs.position === 'fixed' }
  function holdsFree(cs) {
    return cs.position !== 'static' || cs.transform !== 'none' || cs.translate !== 'none' || cs.rotate !== 'none'
      || cs.scale !== 'none' || cs.filter !== 'none' || cs.perspective !== 'none'
      || cs.contain.indexOf('paint') !== -1 || cs.contain.indexOf('layout') !== -1 || cs.contain === 'strict' || cs.contain === 'content'
  }
  function edgesOf(cs, axis) {
    var sides = axis === 'x' ? ['Left', 'Right'] : ['Top', 'Bottom']
    return sides.reduce(function (sum, side) {
      return sum + (parseFloat(cs['padding' + side]) || 0) + (parseFloat(cs['border' + side + 'Width']) || 0)
    }, 0)
  }
  function outerSize(cs) {
    var inside = cs.boxSizing === 'border-box'
    return { width: layoutPx(cs.width) + (inside ? 0 : edgesOf(cs, 'x')), height: layoutPx(cs.height) + (inside ? 0 : edgesOf(cs, 'y')) }
  }

  /* "-50% 12px" or "calc(-50% + 12px)" in px, for a box of this size */
  function lengthPx(text, size) {
    var sum = 0
    String(text).replace(/([+-]?) ?([0-9.]+(?:e-?[0-9]+)?)(px|%)/g, function (all, sign, number, unit) {
      sum += (sign === '-' ? -1 : 1) * parseFloat(number) * (unit === '%' ? size / 100 : 1)
      return all
    })
    return sum
  }
  /* what an element's own styles do to its box, from the corner of that box */
  function ownMatrix(cs, size) {
    var origin = cs.transformOrigin.split(' ').map(parseFloat)
    var move = cs.translate === 'none' ? [] : cs.translate.match(/calc[(][^)]*[)]|[^ ]+/g)
    var m = new DOMMatrix().translate(
      origin[0] + (move.length ? lengthPx(move[0], size.width) : 0),
      origin[1] + (move.length > 1 ? lengthPx(move[1], size.height) : 0))
    return m.multiply(turnMatrix(cs)).translate(-origin[0], -origin[1])
  }
  function turnMatrix(cs) {
    var m = new DOMMatrix()
    if (cs.rotate !== 'none') m = m.rotate(parseFloat(cs.rotate) || 0)
    if (cs.scale !== 'none') {
      var scale = cs.scale.split(' ').map(parseFloat)
      m = m.scale(scale[0], scale[1] === undefined ? scale[0] : scale[1])
    }
    return cs.transform === 'none' ? m : m.multiply(new DOMMatrix(cs.transform))
  }
  function pointOn(m, x, y) { return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f } }
  function turnOn(m, x, y) { return { x: m.a * x + m.c * y, y: m.b * x + m.d * y } }

  /* a freely placed element in the px of the box it is placed in: its layout box,
     and the middle and the bounds of what one sees of it */
  function placeOfFree(el) {
    var cs = getComputedStyle(el)
    var size = outerSize(cs)
    var x = cs.left === 'auto' ? el.offsetLeft || 0 : layoutPx(cs.left) + layoutPx(cs.marginLeft)
    var y = cs.top === 'auto' ? el.offsetTop || 0 : layoutPx(cs.top) + layoutPx(cs.marginTop)
    var m = ownMatrix(cs, size)
    var corners = [[0, 0], [size.width, 0], [0, size.height], [size.width, size.height]].map(function (c) { return pointOn(m, c[0], c[1]) })
    var xs = corners.map(function (c) { return c.x }), ys = corners.map(function (c) { return c.y })
    var middle = pointOn(m, size.width / 2, size.height / 2)
    return {
      x: x, y: y, width: size.width, height: size.height, matrix: m,
      middle: { x: x + middle.x, y: y + middle.y },
      left: x + Math.min.apply(null, xs), right: x + Math.max.apply(null, xs),
      top: y + Math.min.apply(null, ys), bottom: y + Math.max.apply(null, ys),
    }
  }

  /* the px of the box that a child of "host" placed this way is placed in, on the screen */
  function placingMatrix(host, position) {
    var probe = document.createElement('div')
    function at(x, y) {
      probe.style.cssText = ('all:initial;position:' + position + ';left:0;top:0;width:0;height:0;translate:' + x + 'px ' + y + 'px')
        .split(';').map(function (d) { return d + '!important' }).join(';')
      var r = probe.getBoundingClientRect()
      return { x: r.left, y: r.top }
    }
    host.appendChild(probe)
    var zero = at(0, 0), right = at(1000, 0), down = at(0, 1000)
    probe.remove()
    return new DOMMatrix([(right.x - zero.x) / 1000, (right.y - zero.y) / 1000,
      (down.x - zero.x) / 1000, (down.y - zero.y) / 1000, zero.x, zero.y])
  }

  /* one try on the live document: what it writes, and how to put everything back */
  function groupTry() {
    var kept = new Map(), written = new Map(), undo = [], scrolls = []
    function keepStyle(el) { if (!kept.has(el)) kept.set(el, el.getAttribute('style')) }
    return {
      put: function (el, name, value) {
        keepStyle(el)
        var important = sheetOutranksInline(el, name, value)
        el.style.setProperty(name, value, important ? 'important' : '')
        if (!written.has(el)) written.set(el, {})
        written.get(el)[name] = important ? value + ' !important' : value
      },
      /* a style for the length of the try alone */
      lend: function (el, name, value) { keepStyle(el); el.style.setProperty(name, value, 'important') },
      onUndo: function (fn) { undo.push(fn) },
      /* what scrolls in it, and what it scrolls in: a box that is gone for a moment can cut them short */
      keepScroll: function (root) {
        var all = Array.prototype.slice.call(root.querySelectorAll('*'))
        for (var up = root; up; up = up.parentElement) all.push(up)
        all.forEach(function (el) {
          if (el.scrollTop || el.scrollLeft) scrolls.push([el, el.scrollLeft, el.scrollTop])
        })
      },
      /* a layer that is hidden is measured where it would show */
      showHidden: function (els) {
        els.forEach(function (el) {
          if (el.hasAttribute('data-doop-hidden')) this.lend(el, 'display', (el.getAttribute('data-doop-display') || 'revert-layer').split(' !')[0])
        }, this)
      },
      written: written,
      end: function () {
        while (undo.length) undo.pop()()
        kept.forEach(function (style, el) {
          if (style === null) el.removeAttribute('style')
          else el.setAttribute('style', style)
        })
        scrolls.forEach(function (s) { s[0].scrollLeft = s[1]; s[0].scrollTop = s[2] })
      },
    }
  }

  /* an animation starts again when its element gets a new parent: it is off while one measures */
  function holdStill(attempt, els) {
    var sheet = new CSSStyleSheet()
    sheet.replaceSync('[data-v-still],[data-v-still] *{animation:none!important;transition:none!important}')
    var before = document.adoptedStyleSheets
    document.adoptedStyleSheets = before.concat(sheet)
    els.forEach(function (el) { el.setAttribute('data-v-still', '') })
    attempt.onUndo(function () {
      els.forEach(function (el) { el.removeAttribute('data-v-still') })
      document.adoptedStyleSheets = before
    })
  }

  /* where everything is, and how what the parent holds looks */
  function lookOf(parent, except) {
    var boxes = Array.prototype.map.call(document.body.querySelectorAll('*'), function (el) {
      var r = el.getBoundingClientRect()
      return [el, r.left, r.top, r.width, r.height]
    })
    var styles = Array.prototype.filter.call(parent.querySelectorAll('*'), function (el) { return el !== except }).map(function (el) {
      var cs = getComputedStyle(el)
      return [el, KEPT_STYLES.map(function (name) { return cs.getPropertyValue(name) })]
    })
    return { boxes: boxes, styles: styles }
  }
  /* in the order of the document, so that a style that is inherited is written once */
  function keepLook(attempt, look, holders) {
    return look.styles.every(function (one) {
      var el = one[0], cs = getComputedStyle(el)
      return KEPT_STYLES.every(function (name, i) {
        if (cs.getPropertyValue(name) === one[1][i]) return true
        if (!holders.some(function (holder) { return holder.contains(el) })) return false
        attempt.put(el, name, one[1][i])
        return cs.getPropertyValue(name) === one[1][i]
      })
    })
  }
  function isUnmoved(look) {
    return look.boxes.every(function (box) {
      var r = box[0].getBoundingClientRect()
      return Math.abs(r.left - box[1]) < STILL_PX && Math.abs(r.top - box[2]) < STILL_PX
        && Math.abs(r.width - box[3]) < STILL_PX && Math.abs(r.height - box[4]) < STILL_PX
    })
  }

  /* what one sees of an element and of what it holds, on the screen; "layersOnly" leaves
     out what is painted under everything that is placed */
  function reachOf(el, layersOnly) {
    var reach = null
    ;[el].concat(Array.prototype.slice.call(el.querySelectorAll('*'))).forEach(function (one) {
      var cs = getComputedStyle(one)
      if (layersOnly && !holdsFree(cs) && cs.opacity === '1' && cs.zIndex === 'auto' && cs.mixBlendMode === 'normal') return
      var r = one.getBoundingClientRect()
      if (!r.width || !r.height) return
      reach = reach ? { left: Math.min(reach.left, r.left), top: Math.min(reach.top, r.top), right: Math.max(reach.right, r.right), bottom: Math.max(reach.bottom, r.bottom) }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    })
    return reach
  }
  function overlap(a, b) {
    return !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  }
  /* where the group goes among its siblings so that nothing passes over or under
     something else: where its first element was, else its last, else nowhere */
  function groupPlace(parent, els, flows) {
    var all = Array.prototype.slice.call(parent.children)
    var first = all.indexOf(els[0]), last = all.indexOf(els[els.length - 1])
    var others = all.slice(0, last).filter(function (el) { return els.indexOf(el) === -1 }).map(function (el) {
      return { at: all.indexOf(el), reach: reachOf(el, true), z: getComputedStyle(el).zIndex }
    }).filter(function (other) { return other.reach })
    var mine = els.map(function (el) {
      return { at: all.indexOf(el), reach: reachOf(el), z: getComputedStyle(el).zIndex, flows: flows.indexOf(el) !== -1 }
    })
    function crosses(place) {
      return others.some(function (other) {
        return mine.some(function (one) {
          if (other.z !== 'auto' && one.z !== 'auto' && +other.z !== +one.z) return false
          /* something in the flow is under all that is placed; in the group it is over what came before */
          var over = one.flows ? false : one.at > other.at
          return over !== (place > other.at) && overlap(one.reach, other.reach)
        })
      })
    }
    if (!crosses(first)) return 'first'
    return !flows.length && !crosses(last) ? 'last' : null
  }

  /* the space around and in an element: a percentage of it is one of the box it is placed in */
  var SPACES = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left']
  /* the size an element had, once the box it is placed in is another one */
  function keepSize(attempt, el, was) {
    var cs = getComputedStyle(el)
    ;['width', 'height'].forEach(function (axis) {
      if (String(was[axis + 'Value']).indexOf('%') !== -1) attempt.put(el, axis, was[axis])
      if (cs.getPropertyValue('max-' + axis).indexOf('%') !== -1) { attempt.put(el, 'max-' + axis, 'none'); attempt.put(el, axis, was[axis]) }
      if (cs.getPropertyValue('min-' + axis).indexOf('%') !== -1) { attempt.put(el, 'min-' + axis, '0px'); attempt.put(el, axis, was[axis]) }
    })
    /* a text on one line stays as wide as its words, whatever is written there later */
    if (HUGS.test(was.widthValue) && !attempt.written.get(el).width) attempt.put(el, 'width', 'max-content')
    ;['width', 'height'].forEach(function (axis) {
      if (Math.abs(parseFloat(cs[axis]) - parseFloat(was[axis])) > 0.01) attempt.put(el, axis, was[axis])
    })
  }
  var HUGS = /^(auto|fit-content|max-content)$/
  function sizeBefore(el) {
    var cs = getComputedStyle(el)
    return { width: writtenPx(cs.width), height: writtenPx(cs.height),
      spaces: SPACES.map(function (name) { return cs.getPropertyValue(name) }),
      widthValue: dimensionValue(el, 'width', cs), heightValue: dimensionValue(el, 'height', cs) }
  }
  /* freely placed with its corner there, in the px of the box it is placed in now */
  function placeAt(attempt, el, position, x, y, size) {
    var cs = getComputedStyle(el)
    attempt.put(el, 'position', position)
    SPACES.forEach(function (name, i) {
      if (cs.getPropertyValue(name) !== size.spaces[i]) attempt.put(el, name, size.spaces[i])
    })
    attempt.put(el, 'right', 'auto')
    attempt.put(el, 'bottom', 'auto')
    attempt.put(el, 'left', writtenPx(x - layoutPx(cs.marginLeft)))
    attempt.put(el, 'top', writtenPx(y - layoutPx(cs.marginTop)))
    keepSize(attempt, el, size)
  }

  /* the freely placed elements under "el" whose place is counted from outside it */
  function escaping(el) {
    if (isFree(getComputedStyle(el))) return []
    if (holdsFree(getComputedStyle(el))) return []
    var out = []
    Array.prototype.forEach.call(el.children, function (child) {
      if (child instanceof SVGElement && !(child instanceof SVGSVGElement)) return
      if (getComputedStyle(child).position === 'absolute') out.push(child)
      else out = out.concat(escaping(child))
    })
    return out
  }
  /* what the page itself does not show has no place to read */
  function isShown(el) { return el.getClientRects().length > 0 }

  function stylesOf(attempt, except) {
    var out = []
    attempt.written.forEach(function (styles, el) { if (el !== except) out.push([el, styles]) })
    return out
  }

  /* the elements named, outermost only, in the order of the document */
  function namedElements(selectors) {
    var els = selectors.map(styleTarget).filter(Boolean)
    if (els.length !== selectors.length) return null
    return els.filter(function (el, i) {
      return els.indexOf(el) === i && !els.some(function (other) { return other !== el && other.contains(el) })
    }).sort(function (a, b) { return a.compareDocumentPosition(b) & 4 ? -1 : 1 })
  }

  /* The styles that give these elements one box with nothing moved. "layout" is what the box
     needs to lay out what follows in the page as its parent does, null where it cannot. The
     answer says what kind of box it is: "flow" when nothing is placed freely, "free", "mixed",
     or "none" when no box leaves the page as it is. */
  function planGroup(selectors, layout) {
    var els = namedElements(selectors)
    var parent = els && els[0] && els[0].parentElement
    if (!parent || els.some(function (el) { return el.parentElement !== parent || el === document.body })) return { kind: 'flow' }
    if (parent instanceof SVGElement) return { kind: 'flow' }
    var free = els.filter(function (el) { return isFree(getComputedStyle(el)) })
    var flows = els.filter(function (el) { return free.indexOf(el) === -1 })
    var loose = flows.reduce(function (all, el) { return all.concat(escaping(el)) }, [])
    if (!free.length && !loose.length) return { kind: 'flow' }
    var fixed = free.filter(function (el) { return getComputedStyle(el).position === 'fixed' })
    if (fixed.length && fixed.length !== els.length) return { kind: 'none' }
    if (flows.length && layout === null) return { kind: 'none' }
    function attemptWith(containing) { return tryGroup(parent, els, free, flows, loose, fixed.length ? 'fixed' : 'absolute', layout, containing) }
    var plan = attemptWith(false)
    /* the margin of a box at the start or the end of its parent goes through the parent and
       moves it: a parent that keeps the margins of what it holds stays where it is */
    if (plan.kind === 'none' && flows.length && getComputedStyle(parent).display === 'block') plan = attemptWith(true)
    return plan
  }

  function tryGroup(parent, els, free, flows, loose, position, layout, containing) {
    var attempt = groupTry()
    try {
      attempt.keepScroll(parent)
      attempt.showHidden(els.concat(loose))
      holdStill(attempt, els)
      var look = lookOf(parent)
      var at = groupPlace(parent, els, flows)
      if (!at) return { kind: 'none' }
      var movers = free.concat(loose.filter(isShown))
      var before = movers.map(function (el) { return { el: el, place: placeOfFree(el), size: sizeBefore(el) } })
      var from = flows.length ? placingMatrix(parent, 'absolute') : null

      var box = document.createElement('div')
      box.setAttribute('data-v-still', '')
      attempt.onUndo(function () { box.remove() })
      els.forEach(function (el) {
        var next = el.nextSibling
        attempt.onUndo(function () { parent.insertBefore(el, next) })
      })
      /* what comes after an element is put back first, so that each finds its place */
      parent.insertBefore(box, at === 'first' ? els[0] : els[els.length - 1].nextSibling)
      if (flows.length && layout) box.style.cssText = layout
      var bcs = getComputedStyle(box)
      for (var name in BARE_BOX) {
        if (name === 'display' && flows.length && layout) continue
        if (bcs.getPropertyValue(name) === 'auto') continue
        if (bcs.getPropertyValue(name) !== BARE_BOX[name]) attempt.put(box, name, BARE_BOX[name])
      }
      els.forEach(function (el) { box.appendChild(el) })

      if (flows.length) {
        if (containing) attempt.put(parent, 'display', 'flow-root')
        attempt.put(box, 'position', 'relative')
        placeMixed(attempt, parent, box, flows, before, from, look)
      } else {
        var left = layoutPx(Math.min.apply(null, before.map(function (b) { return b.place.left })))
        var top = layoutPx(Math.min.apply(null, before.map(function (b) { return b.place.top })))
        attempt.put(box, 'position', position)
        attempt.put(box, 'right', 'auto')
        attempt.put(box, 'bottom', 'auto')
        attempt.put(box, 'left', writtenPx(left))
        attempt.put(box, 'top', writtenPx(top))
        attempt.put(box, 'width', writtenPx(Math.max.apply(null, before.map(function (b) { return b.place.right })) - left))
        attempt.put(box, 'height', writtenPx(Math.max.apply(null, before.map(function (b) { return b.place.bottom })) - top))
        before.forEach(function (b) { placeAt(attempt, b.el, 'absolute', b.place.x - left, b.place.y - top, b.size) })
      }
      if (!keepLook(attempt, look, els) || !isUnmoved(look)) return { kind: 'none' }
      var plan = { kind: flows.length ? 'mixed' : 'free', at: at, style: box.getAttribute('style') || '', styles: stylesOf(attempt, box) }
    } finally {
      attempt.end()
    }
    /* named once every element is back in its place */
    plan.styles = plan.styles.map(function (one) { return { selector: cssPath(one[0]), styles: one[1] } })
    return plan
  }

  /* A box around elements of which some follow each other in the page. It takes their place there,
     and reaches out to those placed freely with a padding that its own margin takes back. */
  function placeMixed(attempt, parent, box, flows, before, from, look) {
    var back = from.inverse()
    function settle() {
      var shift = back.multiply(placingMatrix(box, 'absolute'))
      before.forEach(function (b) { placeAt(attempt, b.el, 'absolute', b.place.x - shift.e, b.place.y - shift.f, b.size) })
      return shift
    }
    var shift = settle()
    var size = outerSize(getComputedStyle(box))
    var over = {
      left: Math.max.apply(null, before.map(function (b) { return shift.e - b.place.left })),
      top: Math.max.apply(null, before.map(function (b) { return shift.f - b.place.top })),
      right: Math.max.apply(null, before.map(function (b) { return b.place.right - shift.e - size.width })),
      bottom: Math.max.apply(null, before.map(function (b) { return b.place.bottom - shift.f - size.height })),
    }
    var margins = {}
    ;['left', 'top', 'right', 'bottom'].forEach(function (side) {
      var reach = layoutPx(over[side])
      if (reach <= STILL_PX) return
      margins[side] = -reach
      attempt.put(box, 'padding-' + side, writtenPx(reach))
      attempt.put(box, 'margin-' + side, writtenPx(-reach))
    })
    /* margins that met through the box no longer do: they are measured, and taken back */
    function gone(el, edge) {
      var was = look.boxes.find(function (b) { return b[0] === el })
      if (!was) return 0
      var r = el.getBoundingClientRect()
      return turnOn(back, r.left - was[1], edge === 'end' ? r.top + r.height - was[2] - was[4] : r.top - was[2]).y
    }
    if (margins.top !== undefined) attempt.put(box, 'margin-top', writtenPx(margins.top - gone(flows[0])))
    if (margins.bottom !== undefined) {
      var after = box.nextElementSibling
      while (after && isFree(getComputedStyle(after))) after = after.nextElementSibling
      attempt.put(box, 'margin-bottom', writtenPx(margins.bottom - (after ? gone(after) : gone(parent, 'end'))))
    }
    settle()
  }

  /* ---- ungrouping ---- */

  /* the turn and the size that a group gave to what it held, written on the element itself */
  function takeTurn(attempt, el, linear) {
    var cs = getComputedStyle(el)
    var m = new DOMMatrix([linear.a, linear.b, linear.c, linear.d, 0, 0]).multiply(turnMatrix(cs))
    var sx = Math.hypot(m.a, m.b), det = m.a * m.d - m.b * m.c
    var plain = cs.transform === 'none' && sx > 0 && Math.abs(m.a * m.c + m.b * m.d) < 1e-6 * sx * sx
    if (!plain) {
      attempt.put(el, 'rotate', 'none')
      attempt.put(el, 'scale', 'none')
      attempt.put(el, 'transform', 'matrix(' + [m.a, m.b, m.c, m.d, m.e, m.f].map(function (n) { return +n.toFixed(6) }).join(', ') + ')')
      return
    }
    var angle = +(Math.atan2(m.b, m.a) * 180 / Math.PI).toFixed(4)
    var scale = [+sx.toFixed(6), +(det / sx).toFixed(6)]
    attempt.put(el, 'rotate', angle ? angle + 'deg' : 'none')
    attempt.put(el, 'scale', scale[0] === 1 && scale[1] === 1 ? 'none' : scale.join(' '))
  }
  function isStraight(m) {
    return Math.abs(m.a - 1) < 1e-6 && Math.abs(m.d - 1) < 1e-6 && Math.abs(m.b) < 1e-6 && Math.abs(m.c) < 1e-6
  }
  function centreOnScreen(el) {
    var r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }

  /* one group gives way to what it holds, each thing where one sees it */
  function ungroupOne(attempt, group) {
    var parent = group.parentElement
    var gcs = getComputedStyle(group)
    var kids = Array.prototype.slice.call(group.children).filter(function (kid) {
      return (kid instanceof HTMLElement || kid instanceof SVGSVGElement) && getComputedStyle(kid).display !== 'none'
    })
    var isPlacer = holdsFree(gcs)
    var free = kids.filter(function (kid) { return isPlacer && getComputedStyle(kid).position === 'absolute' })
    var flows = kids.filter(function (kid) { return !isFree(getComputedStyle(kid)) && getComputedStyle(kid).display !== 'contents' })
    /* what those in the flow hold freely in the group's box, and not in their own */
    var loose = !isPlacer ? [] : kids.reduce(function (all, kid) { return all.concat(escaping(kid)) }, [])
    attempt.showHidden(loose)
    loose = loose.filter(isShown)
    var from = free.length || loose.length ? placingMatrix(group, 'absolute') : null
    var was = free.concat(loose).map(function (el) { return { el: el, place: placeOfFree(el), size: sizeBefore(el), seen: centreOnScreen(el) } })
    var position = gcs.position === 'fixed' ? 'fixed' : 'absolute'
    var z = gcs.zIndex

    /* what somebody did to the whole group by hand is what those in the flow would lose */
    var turn = ownMatrix(gcs, outerSize(gcs))
    var isMoved = !isStraight(turn) || Math.abs(turn.e) > STILL_PX || Math.abs(turn.f) > STILL_PX
      || (gcs.position === 'relative' && (parseFloat(gcs.left) || parseFloat(gcs.top)))
    var carried = isMoved ? flows.map(function (kid) { return { el: kid, seen: centreOnScreen(kid) } }) : []
    if (carried.length) {
      ;['transform', 'translate', 'rotate', 'scale'].forEach(function (name) { attempt.lend(group, name, 'none') })
      if (gcs.position === 'relative') ['left', 'top', 'right', 'bottom'].forEach(function (side) { attempt.lend(group, side, 'auto') })
      carried.forEach(function (c) { c.straight = centreOnScreen(c.el) })
    }

    var nodes = Array.prototype.slice.call(group.childNodes)
    var next = group.nextSibling
    attempt.onUndo(function () {
      parent.insertBefore(group, next)
      nodes.forEach(function (node) { group.appendChild(node) })
    })
    group.replaceWith.apply(group, nodes)

    if (carried.length) {
      var screen = placingMatrix(parent, 'absolute').inverse()
      carried.forEach(function (c) {
        var now = centreOnScreen(c.el)
        var goal = { x: now.x + c.seen.x - c.straight.x, y: now.y + c.seen.y - c.straight.y }
        if (!isStraight(turn)) takeTurn(attempt, c.el, turn)
        moveBy(attempt, c.el, screen, goal)
      })
    }
    if (!was.length) return
    was.forEach(function (w) {
      /* a turn that one in the flow took makes it the box of what it holds */
      var isLoose = w.el.parentElement !== parent
      var placed = isLoose ? 'absolute' : position
      var to = placingMatrix(w.el.parentElement, placed).inverse()
      var map = to.multiply(from)
      if (!isStraight(map)) takeTurn(attempt, w.el, map)
      var goal = pointOn(map, w.place.middle.x, w.place.middle.y)
      var middle = pointOn(ownMatrix(getComputedStyle(w.el), w.place), w.place.width / 2, w.place.height / 2)
      placeAt(attempt, w.el, placed, goal.x - middle.x, goal.y - middle.y, w.size)
      if (z !== 'auto' && getComputedStyle(w.el).zIndex === 'auto') attempt.put(w.el, 'z-index', z)
      var now = centreOnScreen(w.el)
      var off = turnOn(to, w.seen.x - now.x, w.seen.y - now.y)
      if (Math.abs(off.x) < STILL_PX && Math.abs(off.y) < STILL_PX) return
      var cs = getComputedStyle(w.el)
      attempt.put(w.el, 'left', writtenPx(parseFloat(cs.left) + off.x))
      attempt.put(w.el, 'top', writtenPx(parseFloat(cs.top) + off.y))
    })
  }
  function moveBy(attempt, el, screen, goal) {
    var now = centreOnScreen(el)
    var off = turnOn(screen, goal.x - now.x, goal.y - now.y)
    if (Math.abs(off.x) < STILL_PX && Math.abs(off.y) < STILL_PX) return
    var cs = getComputedStyle(el), size = outerSize(cs)
    var move = cs.translate === 'none' ? ['0px', '0px'] : cs.translate.match(/calc[(][^)]*[)]|[^ ]+/g)
    attempt.put(el, 'translate', +(lengthPx(move[0], size.width) + off.x).toFixed(4) + 'px '
      + +(lengthPx(move[1] || '0px', size.height) + off.y).toFixed(4) + 'px')
  }

  function planUngroup(selectors) {
    var groups = namedElements(selectors)
    if (!groups) return null
    var attempt = groupTry(), styles
    try {
      attempt.keepScroll(document.documentElement)
      holdStill(attempt, groups)
      groups.forEach(function (group) {
        if (!(group instanceof HTMLElement) || group === document.body || !group.parentElement) return
        attempt.showHidden(Array.prototype.slice.call(group.children))
        Array.prototype.forEach.call(group.children, function (kid) {
          kid.setAttribute('data-v-still', '')
          attempt.onUndo(function () { kid.removeAttribute('data-v-still') })
        })
        ungroupOne(attempt, group)
      })
      styles = stylesOf(attempt, null)
    } finally {
      attempt.end()
    }
    return styles.map(function (one) { return { selector: cssPath(one[0]), styles: one[1] } })
  }

  /* ---- the size of a group, and what it holds ---- */

  /* what a group of freely placed elements holds, as it is when one takes hold of its corner */
  function heldBy(group) {
    if (!group.hasAttribute(GROUP)) return null
    var size = roomOf(group)
    if (!size.width || !size.height) return null
    return {
      el: group, width: size.width, height: size.height,
      kids: Array.prototype.filter.call(group.children, function (kid) {
        var cs = getComputedStyle(kid)
        return (kid instanceof HTMLElement || kid instanceof SVGSVGElement) && cs.position === 'absolute' && cs.display !== 'none'
      }).map(function (kid) {
        var cs = getComputedStyle(kid), place = placeOfFree(kid), isText = isTextBlock(kid)
        return {
          el: kid, style: kid.getAttribute('style'), place: place, isText: isText, align: cs.textAlign, direction: cs.direction,
          hugs: { width: isText && HUGS.test(dimensionValue(kid, 'width', cs)), height: isText && HUGS.test(dimensionValue(kid, 'height', cs)) },
          angle: Math.atan2(place.matrix.b, place.matrix.a), held: heldBy(kid),
        }
      }),
    }
  }
  /* what a box placed in it is placed in: the group without its border */
  function roomOf(el) {
    var cs = getComputedStyle(el), size = outerSize(cs)
    return {
      width: size.width - (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(cs.borderRightWidth) || 0),
      height: size.height - (parseFloat(cs.borderTopWidth) || 0) - (parseFloat(cs.borderBottomWidth) || 0),
    }
  }

  /* Places and sizes follow the group. The letters of a text never do: one that is as wide as its words
     keeps its box too, and the group stays large enough for it. */
  function followSize(held) {
    var size = roomOf(held.el)
    if (!size.width || !size.height) return
    var sx = size.width / held.width, sy = size.height / held.height
    var need = { width: 0, height: 0 }
    held.kids.forEach(function (kid) {
      if (kid.style === null) kid.el.removeAttribute('style')
      else kid.el.setAttribute('style', kid.style)
      if (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) {
        if (kid.held) followSize(kid.held)
        return
      }
      var cos = Math.cos(kid.angle), sin = Math.sin(kid.angle), place = kid.place, cs = getComputedStyle(kid.el)
      var isInside = cs.boxSizing === 'border-box'
      var next = {
        width: kid.hugs.width ? null : place.width * Math.hypot(cos * sx, sin * sy),
        height: kid.hugs.height ? null : place.height * Math.hypot(sin * sx, cos * sy),
      }
      if (next.width !== null) setFollowed(kid.el, 'width', Math.max(0, next.width - (isInside ? 0 : edgesOf(cs, 'x'))))
      if (next.height !== null) setFollowed(kid.el, 'height', Math.max(0, next.height - (isInside ? 0 : edgesOf(cs, 'y'))))
      var now = outerSize(cs)
      var middle = pointOn(ownMatrix(cs, now), now.width / 2, now.height / 2)
      var goal = { x: place.middle.x * sx, y: place.middle.y * sy }
      /* a side that did not follow: the text stays against the edge its lines start from */
      var turned = Math.abs(sin) > 1e-6
      if (kid.hugs.width && !turned) {
        var end = kid.align === 'right' || kid.align === (kid.direction === 'rtl' ? 'start' : 'end')
        if (end) goal.x = place.right * sx - (place.right - place.middle.x)
        else if (kid.align !== 'center') goal.x = place.left * sx + (place.middle.x - place.left)
      }
      if (kid.hugs.height && !turned) goal.y = place.top * sy + now.height / 2 * Math.abs(place.matrix.d)
      setFollowed(kid.el, 'left', goal.x - middle.x - layoutPx(cs.marginLeft))
      setFollowed(kid.el, 'top', goal.y - middle.y - layoutPx(cs.marginTop))
      if (kid.held) followSize(kid.held)
      if (!kid.isText) return
      var after = placeOfFree(kid.el)
      need = { width: Math.max(need.width, after.right), height: Math.max(need.height, after.bottom) }
    })
    ;['width', 'height'].forEach(function (axis) {
      var lack = need[axis] - size[axis]
      if (lack > STILL_PX) setFollowed(held.el, axis, layoutPx(getComputedStyle(held.el)[axis]) + lack)
    })
  }
  function setFollowed(el, name, value) {
    var css = writtenPx(value)
    el.style.setProperty(name, css, sheetOutranksInline(el, name, css) ? 'important' : '')
  }
  function restoreHeld(held) {
    held.kids.forEach(function (kid) {
      if (kid.style === null) kid.el.removeAttribute('style')
      else kid.el.setAttribute('style', kid.style)
      if (kid.held) restoreHeld(kid.held)
    })
  }
`
