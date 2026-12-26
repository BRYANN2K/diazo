/** Runs inside the sandboxed frame: what a render keeps of a page that draws
 * in a <canvas>. Three questions: which size is the script's, which canvas of
 * the new HTML is which canvas on screen, and which script draws in it. */
export const FRAME_CANVAS_RUNTIME = `
  /* A canvas's size belongs to the script that draws in it. Its width and
     height attributes are the pixels it holds (to remove or change one wipes
     the drawing), its inline width and height the box it shows in. The script
     sets them on the element and the frame's HTML knows nothing of it, so a
     render must not clear them as it clears our own marks. Kept for each
     canvas: the sizes the HTML gives (html), what the script made of them
     (script, filed under the HTML's value so that an undo finds it again:
     see scriptSizeKey),
     and what a style edit wrote last (edited), which is not the script's.
     Then its element in the last HTML (source), the scripts that draw in it
     (drawnBy), whether one we could not name does (late), its 3D context
     (gl), and the canvas whose place it took (was). */
  var canvasSizes = new WeakMap()
  function readCanvasSize(el) {
    function css(name) {
      var priority = el.style.getPropertyPriority(name)
      return el.style.getPropertyValue(name) + (priority ? ' !' + priority : '')
    }
    return {
      width: el.getAttribute('width'), height: el.getAttribute('height'),
      cssWidth: css('width'), cssHeight: css('height'),
    }
  }
  function writeCanvasSize(el, part, value) {
    if (part === 'cssWidth' || part === 'cssHeight') {
      var css = value.split(' !')
      el.style.setProperty(part === 'cssWidth' ? 'width' : 'height', css[0], css[1] || '')
      if (!el.getAttribute('style')) el.removeAttribute('style')
    } else if (value === null) el.removeAttribute(part)
    else el.setAttribute(part, value)
  }
  /* An inline size goes with the attribute it was made from: when the HTML
     gives another width, the box the script made of the old one is not the
     HTML's any more. The attribute is filed alone: a new inline size in the
     HTML must not wipe the drawing. */
  function scriptSizeKey(part, html) {
    if (part === 'cssWidth') return part + ' ' + html.width + ' ' + html.cssWidth
    if (part === 'cssHeight') return part + ' ' + html.height + ' ' + html.cssHeight
    return part + ' ' + html[part]
  }
  /* called before anything writes over the sizes a script may have set, and on
     a new canvas before any script has seen it */
  function noteCanvasSize(el) {
    var live = readCanvasSize(el)
    var known = canvasSizes.get(el)
    if (!known) {
      known = { html: live, script: {}, edited: {}, source: null, drawnBy: [], late: false, gl: null, was: null }
      canvasSizes.set(el, known)
    }
    for (var part in live) {
      if (live[part] === known.edited[part]) continue
      var under = scriptSizeKey(part, known.html)
      if (live[part] === known.html[part]) delete known.script[under]
      else known.script[under] = live[part]
    }
    return known
  }
  /* the new HTML's canvas with the sizes the script set, unless the HTML's own changed */
  function keepCanvasSize(from, to) {
    var known = noteCanvasSize(from)
    var before = known.html
    known.html = readCanvasSize(to)
    known.edited = {}
    known.source = to
    var sized = to.cloneNode(false)
    for (var part in known.html) {
      var kept = known.script[scriptSizeKey(part, known.html)]
      if (kept !== undefined) writeCanvasSize(sized, part, kept)
    }
    /* Where the HTML's width or height changed, its number takes the place of
       the inline size the script had made of the old one. Without any, the
       browser would work that side out from the other one and the pixels,
       which may still be the script's: 300 x 110 for a height of 220. */
    ;[['width', 'cssWidth'], ['height', 'cssHeight']].forEach(function (pair) {
      var css = pair[1]
      if (known.html[pair[0]] === before[pair[0]] || known.html[css]) return
      if (known.script[scriptSizeKey(css, known.html)] !== undefined) return
      if (known.script[scriptSizeKey(css, before)]) writeCanvasSize(sized, css, to[pair[0]] + 'px')
    })
    return sized
  }
  /* a document to save has the HTML's sizes and a person's edit of them, never the script's */
  function dropScriptCanvasSizes(root) {
    var copies = root.querySelectorAll('canvas')
    document.querySelectorAll('canvas').forEach(function (el, i) {
      var known = canvasSizes.get(el)
      if (!known) return
      var live = readCanvasSize(el)
      for (var part in live) {
        if (live[part] === known.edited[part]) known.html[part] = live[part]
        else if (live[part] !== known.html[part]) writeCanvasSize(copies[i], part, known.html[part])
      }
    })
  }
  /* the canvases on screen that came from the HTML, in the page's order */
  function pageCanvases() {
    return Array.prototype.filter.call(document.querySelectorAll('canvas'), function (el) { return canvasSizes.has(el) })
  }
  function newCanvas(source) {
    var el = document.importNode(source, true)
    noteCanvasSize(el).source = source
    return el
  }
  /* an edit made in the frame is saved and not rendered again: the document
     it sent is the last HTML from then on */
  function noteEditedHtml(html) {
    var live = document.querySelectorAll('canvas')
    if (!live.length) return
    var sources = new DOMParser().parseFromString(html, 'text/html').querySelectorAll('canvas')
    if (sources.length !== live.length) return
    for (var i = 0; i < live.length; i++) (canvasSizes.get(live[i]) || noteCanvasSize(live[i])).source = sources[i]
  }

  /* ---- which canvas is which ----
     A canvas matched by its place would show the drawing of a neighbour that
     went. So each one of the new HTML finds its own first, and with it the
     boxes around it whose HTML did not change. */
  var ownNodes = null // node of the new HTML -> the live node that it is
  var ownedNodes = null // those live nodes

  /* the same id, or without one no class that says it is another canvas */
  function sameCanvas(a, b) {
    if (a.id || b.id) return a.id === b.id
    if (!a.classList.length || !b.classList.length) return true
    return Array.prototype.some.call(a.classList, function (name) { return b.classList.contains(name) })
  }

  function matchCanvases(doc) {
    ownNodes = ownedNodes = null
    var live = pageCanvases()
    if (!live.length) return
    var next = Array.prototype.slice.call(doc.querySelectorAll('canvas'))
    var sources = live.map(function (el) { return canvasSizes.get(el).source })
    var mine = next.map(function () { return -1 }) // for each new canvas, its index in live
    var free = function (i) { return mine.indexOf(i) === -1 }

    /* pairs the canvases that have the same key, when only one on each side has it */
    function pair(keyOf) {
      function byKey(list, isFree) {
        var found = new Map()
        list.forEach(function (el, i) {
          var key = isFree(i) ? keyOf(el) : null
          if (key) found.set(key, found.has(key) ? -1 : i)
        })
        return found
      }
      var old = byKey(sources, free)
      byKey(next, function (n) { return mine[n] === -1 }).forEach(function (n, key) {
        var i = old.has(key) ? old.get(key) : -1
        if (n !== -1 && i !== -1 && sameCanvas(sources[i], next[n])) mine[n] = i
      })
    }
    /* the same, by what the boxes around a canvas say, from the widest one in */
    function pairByBox(says) {
      var said = new Map()
      var boxes = new Map() // for each canvas: itself, then the boxes around it
      var widest = 0
      sources.concat(next).forEach(function (el) {
        var up = []
        for (var box = el; box && box.nodeName !== 'HTML'; box = box.parentElement) up.push(box)
        boxes.set(el, up)
        widest = Math.max(widest, up.length)
      })
      for (var d = widest - 1; d >= 0 && mine.indexOf(-1) !== -1; d--) {
        pair(function (el) {
          var box = boxes.get(el)[d]
          /* a canvas alone says something by its class only */
          if (!box || (box === el && !el.className)) return null
          if (!said.has(box)) {
            var inside = Array.prototype.slice.call(box.querySelectorAll('canvas'))
            said.set(box, { inside: inside, words: says(box, inside.length) })
          }
          var known = said.get(box)
          return known.words && known.inside.indexOf(el) + ' of ' + known.inside.length + ' ' + known.words
        })
      }
    }
    pair(function (el) { return el.id })
    if (mine.indexOf(-1) !== -1) pairByBox(function (box) { return box.outerHTML })
    if (mine.indexOf(-1) !== -1) pairByBox(function (box) { return box.textContent.trim() })
    /* a card with a script of its own is told by it */
    if (mine.indexOf(-1) !== -1) pairByBox(function (box, canvases) {
      if (canvases !== 1) return null
      return Array.prototype.map.call(box.querySelectorAll('script'), function (script) { return script.textContent }).join('\\n')
    })

    /* nothing tells the others but their order. As many must be left on each
       side, and each between the same two neighbours */
    var left = live.map(function (_, i) { return i }).filter(free)
    var open = next.map(function (_, n) { return n }).filter(function (n) { return mine[n] === -1 })
    if (left.length === open.length) {
      var before = mine.slice()
      left.forEach(function (i, k) {
        var n = open[k]
        for (var a = i - 1; a >= 0 && before.indexOf(a) === -1;) a--
        for (var b = n - 1; b >= 0 && before[b] === -1;) b--
        var sameBefore = a < 0 ? b < 0 : before[b] === a
        for (a = i + 1; a < live.length && before.indexOf(a) === -1;) a++
        for (b = n + 1; b < next.length && before[b] === -1;) b++
        var sameAfter = a === live.length ? b === next.length : before[b] === a
        if (sameBefore && sameAfter && sameCanvas(sources[i], next[n]) &&
          sources[i].className === next[n].className) mine[n] = i
      })
    }

    ownNodes = new Map()
    ownedNodes = new Set()
    next.forEach(function (n, at) {
      if (mine[at] === -1) return
      var f = live[mine[at]]
      var old = sources[mine[at]]
      ownNodes.set(n, f)
      ownedNodes.add(f)
      for (;;) {
        n = n.parentElement
        old = old.parentElement
        f = f.parentElement
        if (!n || !old || !f || n.nodeName === 'BODY' || f.nodeName !== n.nodeName) return
        if (ownNodes.has(n) || ownedNodes.has(f) || !n.isEqualNode(old)) return
        ownNodes.set(n, f)
        ownedNodes.add(f)
      }
    })
    next.forEach(function (n) {
      if (ownNodes.has(n)) canvasSizes.get(ownNodes.get(n)).drawnBy.forEach(function (script) {
        followCanvas(script, ownNodes.get(n), n)
      })
    })
  }

  /* a script goes where its canvas went: seen from it, it is at the same place
     among the scripts that say the same */
  function followCanvas(script, el, n) {
    if (isGone(script) || ownedNodes.has(script)) return
    while (el && n && !el.contains(script)) {
      el = el.parentElement
      n = n.parentElement
    }
    if (!el || !n) return
    function alike(box) {
      return Array.prototype.filter.call(box.querySelectorAll('script'), function (one) { return sameScript(one, script) })
    }
    var own = alike(n)[alike(el).indexOf(script)]
    if (!own || ownNodes.has(own)) return
    ownNodes.set(own, script)
    ownedNodes.add(script)
  }
  function sameScript(a, b) {
    return a.textContent === b.textContent && a.getAttribute('src') === b.getAttribute('src')
  }

  /* Before the children of an element are matched by place: the scripts that
     did not change find their own too (one that only moved must not run
     again), and what has to move is taken out. The longest run already in
     order stays where it is: to move a node restarts its animations. */
  function lineUpChildren(from, to) {
    var scripts = Array.prototype.filter.call(from.children, function (el) { return el.nodeName === 'SCRIPT' && !ownedNodes.has(el) })
    var order = []
    for (var t = to.firstElementChild; t; t = t.nextElementSibling) {
      if (t.nodeName === 'SCRIPT' && !ownNodes.has(t)) {
        for (var s = 0; s < scripts.length; s++) {
          if (!sameScript(scripts[s], t)) continue
          var own = scripts.splice(s, 1)[0]
          ownNodes.set(t, own)
          ownedNodes.add(own)
          break
        }
      }
      var f = ownNodes.get(t)
      if (f && f.parentNode === from) order.push(f)
    }
    var places = new Map()
    for (var i = 0, c = from.firstChild; c; c = c.nextSibling) places.set(c, i++)
    var runs = [] // for each node, the longest run that ends with it
    var best = []
    order.forEach(function (el, k) {
      var run = []
      for (var j = 0; j < k; j++) {
        if (places.get(order[j]) < places.get(el) && runs[j].length > run.length) run = runs[j]
      }
      runs[k] = run.concat(el)
      if (runs[k].length > best.length) best = runs[k]
    })
    places.forEach(function (_, el) {
      if (ownedNodes.has(el) && best.indexOf(el) === -1) from.removeChild(el)
    })
  }

  /* ---- who draws in a canvas ----
     A script asks a canvas for its context, or sets its size, while it runs:
     then it is document.currentScript. One that waits (a timer, a frame, an
     event) is found by its name in the call stack. */
  var ranScripts = [] // { el, name }
  var scriptCount = 0
  var scriptsBefore = new WeakMap() // a changed script -> the one whose place it took
  /* anything else in a script element is data, and stays as it is written */
  var SCRIPT_TYPE = /^(module|(text|application)\\/(x-)?(java|ecma)script|text\\/(javascript1\\.[0-5]|jscript|livescript))?$/i
  function isGone(script) {
    return !script.isConnected || !script.hasAttribute('data-v-ran')
  }
  function noteDrawer(known, script) {
    if (known.drawnBy.indexOf(script) === -1) known.drawnBy.push(script)
  }
  /* answers with the canvas the caller may draw in */
  function noteDrawing(el) {
    var known = canvasSizes.get(el)
    if (!known) return el
    var script = document.currentScript
    if (script) {
      if (script.hasAttribute('data-v-ran')) noteDrawer(known, script)
      return el
    }
    /* once is enough: a page may ask for the context at every frame. But a
       canvas that took the place of another has to know who asks */
    if (!known.was && (known.drawnBy.length || known.late)) return el
    var limit = Error.stackTraceLimit
    Error.stackTraceLimit = 100
    var stack = String(new Error().stack)
    Error.stackTraceLimit = limit
    var found = null
    var foundAt = -1
    ranScripts.forEach(function (ran) {
      var at = stack.lastIndexOf(ran.name + ':')
      if (at > foundAt) { found = ran.el; foundAt = at }
    })
    if (found) noteDrawer(known, found)
    /* a name of ours that is not on the page any more: the loop of a script
       that changed or went still runs, and goes on in the canvas it had */
    else if (stack.indexOf('doop-script-') !== -1) return known.was ? known.was.canvas : el
    else known.late = true
    return el
  }
  ;['getContext', 'transferControlToOffscreen'].forEach(function (name) {
    var asked = HTMLCanvasElement.prototype[name]
    if (!asked) return
    HTMLCanvasElement.prototype[name] = function () {
      var canvas = noteDrawing(this)
      var context = asked.apply(canvas, arguments)
      var known = canvasSizes.get(canvas)
      if (known && context && context.getExtension) known.gl = context
      return context
    }
  })

  /* When a script changed or went, every canvas it draws in is replaced by the
     one of the HTML, as a fresh load has it: no size to start from twice, no
     scale left on its context, no old loop painting over it. Another script
     that draws in the same canvas has to draw it again, so it runs again. When
     we could not name who draws, any script that changed may be the one. */
  var renewed = [] // the new canvases of this render
  function renewCanvases() {
    renewed = []
    if (!ranScripts.some(function (ran) { return isGone(ran.el) })) return
    var left = pageCanvases()
    var found
    do {
      found = left.filter(function (el) {
        var known = canvasSizes.get(el)
        if (known.drawnBy.length) return known.drawnBy.some(isGone)
        return known.late && ranScripts.some(function (ran) { return isGone(ran.el) })
      })
      left = left.filter(function (el) { return found.indexOf(el) === -1 })
      found.forEach(function (el) {
        var known = canvasSizes.get(el)
        var scripts = known.drawnBy.length ? known.drawnBy : ranScripts.map(function (ran) { return ran.el }).filter(isGone)
        scripts.forEach(function (script) { script.removeAttribute('data-v-ran') })
        var fresh = newCanvas(known.source)
        known.was = null
        canvasSizes.get(fresh).was = { canvas: el, scripts: scripts }
        el.parentNode.replaceChild(fresh, el)
        renewed.push(fresh)
      })
    } while (found.length)
  }

  /* A script with a const or a let at its top cannot run twice in one page: the
     name is taken, and not a line of it runs. Its canvas would stay empty, so
     the one it drew before comes back. One that does not come back gives up
     its 3D context: a browser keeps about sixteen of them for all the frames,
     and takes the oldest away. */
  function putBackCanvases(failed) {
    if (failed.length) pageCanvases().forEach(function (el) {
      var known = canvasSizes.get(el)
      if (!known.was || known.drawnBy.length || known.late) return
      var same = known.was.scripts.map(function (script) {
        return failed.find(function (one) {
          return one.old === script || scriptsBefore.get(one.old) === script || one.el.textContent === script.textContent
        })
      })
      if (!same.length || !same.every(Boolean)) return
      var canvas = known.was.canvas
      syncAttrs(canvas, known.source)
      canvasSizes.get(canvas).drawnBy = same.map(function (one) { return one.el })
      el.parentNode.replaceChild(canvas, el)
    })
    renewed.forEach(function (el) {
      var was = canvasSizes.get(el).was
      var gl = canvasSizes.get(was.canvas).gl
      if (!gl || was.canvas.isConnected) return
      was.scripts = [] // nothing to come back to
      var lose = gl.getExtension('WEBGL_lose_context')
      if (lose) lose.loseContext()
    })
    renewed = []
  }

  /* puts a script in the page, where an inline one runs at once, and notes
     what it did. False when it could not run a second time */
  function runScript(old, script) {
    var canvases = pageCanvases()
    var sizes = canvases.map(function (el) { return JSON.stringify(readCanvasSize(el)) })
    var text = script.textContent
    if (SCRIPT_TYPE.test((script.getAttribute('type') || '').trim())) {
      var name = script.src
      if (!name) {
        name = 'doop-script-' + ++scriptCount
        if (canvases.length) script.textContent = text + '\\n//# sourceURL=' + name
      }
      ranScripts.push({ el: script, name: name })
    }
    var ran = true
    function onError(ev) {
      if (/already been declared|duplicate variable|redeclaration/i.test(ev.message)) ran = false
    }
    window.addEventListener('error', onError)
    old.parentNode.replaceChild(script, old)
    window.removeEventListener('error', onError)
    if (script.textContent !== text) script.textContent = text
    canvases.forEach(function (el, i) {
      if (JSON.stringify(readCanvasSize(el)) !== sizes[i]) noteDrawer(canvasSizes.get(el), script)
    })
    return ran
  }
`
