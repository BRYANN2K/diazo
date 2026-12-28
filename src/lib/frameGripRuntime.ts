/**
 * The things that a slider moves, measured inside the sandboxed frame (spliced
 * into FRAME_BOOTSTRAP's scope, after the sliders). An element names its slider
 * with `data-doop-grip` (docs/sliders.md). The page asks for them while it shows
 * their squares, and nothing is looked at the rest of the time.
 */
export const FRAME_GRIP_RUNTIME = `
  /* a square that moved by less than this is not sent */
  var GRIP_STEP = 0.5
  var GRIP_PLACES = 30
  /* how long the values may be tried before the browser is given back */
  var GRIP_TRIAL_MS = 120

  var gripNames = []
  var gripTimer = 0
  var gripSent = null

  function gripElements() {
    return Array.prototype.slice.call(document.querySelectorAll('[data-doop-grip]'))
  }

  /* what makes an element the one that places the absolute elements in it, and the fixed ones */
  function placesFixed(cs) {
    return cs.transform !== 'none' || cs.translate !== 'none' || cs.rotate !== 'none' || cs.scale !== 'none' ||
      cs.perspective !== 'none' || cs.filter !== 'none' || /paint|layout|strict|content/.test(cs.contain) ||
      /transform|perspective|filter/.test(cs.willChange)
  }

  /* the turn and the scale of an element with those of all that holds it */
  function wholeMatrix(el) {
    var m = new DOMMatrix()
    for (var node = el; node && node.nodeType === 1; node = node.parentElement) {
      var cs = getComputedStyle(node)
      var own = new DOMMatrix()
      if (cs.rotate !== 'none' && /^-?[\\d.]+deg$/.test(cs.rotate)) own.rotateSelf(parseFloat(cs.rotate))
      if (cs.scale !== 'none') {
        var s = cs.scale.split(/\\s+/).map(parseFloat)
        own.scaleSelf(s[0], s[1] === undefined ? s[0] : s[1])
      }
      if (cs.transform !== 'none') own.multiplySelf(new DOMMatrix(cs.transform))
      m = own.multiplySelf(m)
    }
    return m
  }

  /* whether a point of the frame is inside a box that cuts what it holds. The
     middle of the bounds is the middle of the box, whatever its turn. */
  function isInside(box, at) {
    var r = box.getBoundingClientRect()
    var w = box.offsetWidth === undefined ? box.clientWidth : box.offsetWidth
    var h = box.offsetHeight === undefined ? box.clientHeight : box.offsetHeight
    if (!w || !h) return at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom && r.width > 0 && r.height > 0
    var m = wholeMatrix(box)
    var x = at.x - (r.left + r.width / 2)
    var y = at.y - (r.top + r.height / 2)
    if (Math.abs(m.b) < 1e-6 && Math.abs(m.c) < 1e-6) {
      x = x * w / (r.width || 1)
      y = y * h / (r.height || 1)
      if (m.a < 0) x = -x
      if (m.d < 0) y = -y
    } else {
      var det = m.a * m.d - m.b * m.c
      if (!det) return false
      var turned = x
      x = (m.d * x - m.c * y) / det
      y = (m.a * y - m.b * turned) / det
    }
    x += w / 2 - (box.clientLeft || 0)
    y += h / 2 - (box.clientTop || 0)
    var cs = getComputedStyle(box)
    var isAll = /paint|strict|content/.test(cs.contain)
    var cutsX = isAll || cs.overflowX !== 'visible'
    var cutsY = isAll || cs.overflowY !== 'visible'
    return (!cutsX || (x >= 0 && x <= box.clientWidth)) && (!cutsY || (y >= 0 && y <= box.clientHeight))
  }

  /* the body gives its overflow to the window, unless the root has one of its own */
  function isCutBox(node, cs) {
    if (node === document.documentElement) return false
    if (node === document.body && getComputedStyle(document.documentElement).overflowX === 'visible') return false
    if (cs.display === 'contents' || cs.display === 'inline') return false
    return cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || /paint|strict|content/.test(cs.contain)
  }

  /* why one does not see it: 'hidden', 'cut', or nothing */
  function gripTrouble(el, at) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility !== 'visible') return 'hidden'
    var cut = at.x < 0 || at.y < 0 || at.x > innerWidth || at.y > innerHeight
    /* an absolute element is not cut by the boxes between it and the one that places it */
    var position = 'static'
    for (var node = el; node && node.nodeType === 1; node = node.parentElement) {
      var cs = getComputedStyle(node)
      if (cs.display === 'none' || parseFloat(cs.opacity) === 0) return 'hidden'
      if (node !== el) {
        var places = position === 'static' || position === 'relative' || position === 'sticky' ||
          placesFixed(cs) || (position === 'absolute' && cs.position !== 'static')
        if (!places) continue
        if (!cut && isCutBox(node, cs) && !isInside(node, at)) cut = true
      }
      position = cs.position
    }
    return cut ? 'cut' : ''
  }

  function middleOf(el) {
    var r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }

  /* the first element drawn that names each slider, and why there is none */
  function lookAtGrips() {
    var looks = {}
    gripElements().forEach(function (el) {
      var name = el.getAttribute('data-doop-grip').trim()
      var known = looks[name]
      if (known && known.why !== 'hidden') return
      if (gripNames.indexOf(name) === -1) {
        looks[name] = { at: null, why: 'unknown' }
        return
      }
      var at = middleOf(el)
      var why = gripTrouble(el, at)
      looks[name] = { el: el, at: why === 'hidden' ? null : at, why: why }
    })
    return looks
  }

  function gripsMessage(looks) {
    var grips = {}
    for (var name in looks) {
      var look = looks[name]
      grips[name] = {
        at: look.at,
        box: look.at ? designRect(look.el) : null,
        why: look.why,
        backdrop: look.at ? backdropFrom(look.el.parentElement) : null,
      }
    }
    return grips
  }

  function gripsMoved(looks) {
    if (!gripSent) return true
    for (var gone in gripSent) if (!(gone in looks)) return true
    for (var name in looks) {
      var was = gripSent[name], now = looks[name]
      if (!was || was.why !== now.why || !was.at !== !now.at) return true
      if (now.at && Math.max(Math.abs(was.at.x - now.at.x), Math.abs(was.at.y - now.at.y)) >= GRIP_STEP) return true
    }
    return false
  }

  /* one look at each drawing of the browser, and a message only when one has moved */
  function watchGrips() {
    gripTimer = requestAnimationFrame(watchGrips)
    var looks = lookAtGrips()
    if (!gripsMoved(looks)) return
    gripSent = looks
    parent.postMessage({ type: 'doop:grips-moved', grips: gripsMessage(looks) }, '*')
  }

  function setGripWatch(names) {
    cancelAnimationFrame(gripTimer)
    gripTimer = 0
    gripNames = names
    gripSent = null
    if (!names.length) return {}
    gripSent = lookAtGrips()
    gripTimer = requestAnimationFrame(watchGrips)
    return gripsMessage(gripSent)
  }

  /* a length of a corner, in px: a percentage is of the box */
  function cornerPx(text, size) {
    var n = parseFloat(text) || 0
    return /%$/.test(text) ? n * size / 100 : n
  }

  /* the box of a thing as one sees it: its middle, its size before its turn, its
     turn in degrees, and its four corners from the top left, clockwise */
  function shapeOf(el) {
    var r = el.getBoundingClientRect()
    var m = wholeMatrix(el)
    var w = el.offsetWidth, h = el.offsetHeight
    var corners = null
    if (w === undefined && el.getBBox && el.getScreenCTM && el.getScreenCTM()) {
      m = el.getScreenCTM()
      var b = el.getBBox()
      w = b.width
      h = b.height
      if (/^(circle|ellipse)$/i.test(el.tagName)) corners = [0, 0, 0, 0].map(function () { return [w / 2, h / 2] })
    }
    var sx = Math.hypot(m.a, m.b), sy = Math.hypot(m.c, m.d)
    if (!corners) {
      var cs = getComputedStyle(el)
      corners = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius]
        .map(function (text) {
          var two = text.split(' ')
          return [cornerPx(two[0], w), cornerPx(two[1] || two[0], h)]
        })
    }
    /* corners that are longer than a side share it, as CSS does */
    var fit = Math.min(1,
      w / (corners[0][0] + corners[1][0] || 1), w / (corners[2][0] + corners[3][0] || 1),
      h / (corners[1][1] + corners[2][1] || 1), h / (corners[3][1] + corners[0][1] || 1))
    var isTurned = Math.abs(m.b) > 1e-6 || Math.abs(m.c) > 1e-6
    return {
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
      width: isTurned ? w * sx : r.width,
      height: isTurned ? h * sy : r.height,
      turn: Math.atan2(m.b, m.a) * 180 / Math.PI,
      corners: corners.map(function (c) { return [c[0] * fit * sx, c[1] * fit * sy] }),
    }
  }

  /* Where a thing can go: its slider takes each value, in the order they come, and
     the thing is measured, all before the browser paints. The transitions are off
     meanwhile, and the value of now comes back to the letter. The first values
     are the ones that count most: a slow frame stops after them. */
  function tryGrip(name, values, left) {
    var look = lookAtGrips()[name]
    if (!look || !look.at) return null
    var el = look.el
    var shown = tuned
    var places = []
    var outline = null
    var still = new CSSStyleSheet()
    still.replaceSync('@layer doop-still{*,*::before,*::after{transition:none!important}}')
    document.adoptedStyleSheets = document.adoptedStyleSheets.concat(still)
    var place = function (value) {
      if (!el.isConnected || gripTrouble(el, middleOf(el)) === 'hidden') return
      var at = middleOf(el)
      places.push({ value: value, x: at.x, y: at.y })
    }
    var since = performance.now()
    try {
      /* where it is once it has arrived, when a transition is on its way */
      place(tuneTexts()[name])
      for (var i = 0; i < values.length && i < GRIP_PLACES && performance.now() - since < GRIP_TRIAL_MS; i++) {
        var next = {}
        for (var other in shown) next[other] = shown[other]
        next[name] = values[i]
        showTunes(next)
        place(values[i])
        if (values[i] === left && el.isConnected) outline = shapeOf(el)
      }
    } finally {
      showTunes(shown)
      /* read with the transitions still off, so none starts from the last value tried */
      if (el.isConnected) el.getBoundingClientRect()
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(function (s) { return s !== still })
      if (el.isConnected) el.getBoundingClientRect()
    }
    return { places: places, outline: outline, ms: performance.now() - since }
  }
`
