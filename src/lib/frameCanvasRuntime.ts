import { FRAME_SCRIPT_NAMES } from './frameScriptNames'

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
     (gl), and the canvas that a script that is gone gets in its place (ghost). */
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
      watch()
      known = { html: live, script: {}, edited: {}, source: null, drawnBy: [], late: false, gl: null, ghost: null }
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
    morphing = true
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

  /* ---- the life of a script ----
     A life goes from one run to the next: a script that changed, that went, or
     that runs again has ended its life, and the next one has another name. The
     name is written in the call stack of whatever the script does, so we know
     who asks for a canvas, and who asks but is gone. */
  var ranScripts = [] // the lives: { el, name, file, text, gone, refused }
  var livesByName = Object.create(null)
  var scriptCount = 0
  var anyGone = false
  var watching = false // from the first canvas on
  var morphing = false // a render writes on the canvases, no script does
  var askedFor = null // the errand that runs
  var hearing = false // a listener runs
  /* anything else in a script element is data, and stays as it is written */
  var SCRIPT_TYPE = /^(module|(text|application)\\/(x-)?(java|ecma)script|text\\/(javascript1\\.[0-5]|jscript|livescript))?$/i
  function isGone(script) {
    return !script.isConnected || !script.hasAttribute('data-v-ran')
  }
  function lifeOf(script) {
    return ranScripts.find(function (life) { return life.el === script })
  }
  function noteDrawer(known, script) {
    if (known.drawnBy.indexOf(script) === -1) known.drawnBy.push(script)
  }
  /* the lines of the call stack that belong to a script, the nearest first: { life, at } */
  function linesInStack(limit, awaiting) {
    var before = Error.stackTraceLimit
    var prepare = Error.prepareStackTrace
    Error.stackTraceLimit = limit
    Error.prepareStackTrace = undefined
    var stack = String(new Error().stack)
    Error.stackTraceLimit = before
    Error.prepareStackTrace = prepare
    var found = []
    var files = ranScripts.filter(function (life) { return life.file })
    stack.split('\\n').forEach(function (line) {
      /* who awaits what runs: an errand knows it better */
      if (!awaiting && line.indexOf('at async ') !== -1) return
      var name = /doop-script-\\d+/.exec(line)
      /* a file keeps its own name, so only one that is still there counts */
      var life = name ? livesByName[name[0]] : files.find(function (one) { return line.indexOf(one.name + ':') !== -1 })
      if (life) found.push({ life: life, at: line.trim() })
    })
    return found
  }
  function livesIn(lines) {
    return lines.map(function (line) { return line.life }).filter(function (life, i, all) { return all.indexOf(life) === i })
  }

  /* ---- an errand ----
     What a function of one script does for another one that called it, and ends
     later. When the wait is over, the call stack has the function alone and no
     word of who asked. So an errand starts with the first wait, and is there
     again each time that the browser calls back, through every wait that follows.
     { by: the life that asked, place: the lines of the function between that
     life and the wait, through: the lives of these lines, mine: there is none,
     by waits itself, waits: how many are not over } */
  var openAt = Object.create(null) // place -> how many errands wait that started there
  var apart = Object.create(null) // the places where two waited at once: each caller has its own
  /* An await of what is no promise ("await null", a value that was there already)
     tells us nothing, and the errand is lost. It goes on in the same turn of the
     browser, so the last errand is remembered for some microtasks more, unless
     scripts are mixed in there. */
  var recent = null
  var mixed = false
  var hops = 0
  function remember(errand) {
    if (recent && recent.by !== errand.by) mixed = true
    recent = errand
    var hopping = hops > 0
    hops = 12
    if (!hopping) hop()
  }
  function hop() {
    queueMicrotaskFirst.call(window, function () {
      if (--hops) return hop()
      recent = null
      mixed = false
    })
  }
  function errandFor(lives) {
    if (askedFor || !recent || mixed || !lives.length) return askedFor
    return lives.every(function (life) { return recent.through.indexOf(life) !== -1 }) ? recent : null
  }
  function errandNow() {
    if (askedFor && isAlone(askedFor.by)) return askedFor
    return errandOf(linesInStack(10))
  }
  function errandOf(lines) {
    if (!lines.length) return askedFor
    var lives = livesIn(lines)
    var running = document.currentScript && lifeOf(document.currentScript)
    var now = errandFor(lives)
    if (now && now.mine && lives.length === 1 && lives[0] === now.by) return now
    var by = running || lives.find(function (life) { return !worksForOthers(life, now) })
    if (!by && now) return now
    if (!by) by = lives[lives.length - 1]
    var between = []
    for (var i = 0; i < lines.length && lines[i].life !== by; i++) between.push(lines[i].at)
    if (now && now.mine && now.by === by && !between.length) return now
    var errand = { by: by, place: between.join(), mine: !between.length, through: [], waits: 0 }
    for (; i > 0; i--) errand.through.push(lines[i - 1].life)
    if (!errand.mine) {
      openAt[errand.place] = (openAt[errand.place] || 0) + 1
      if (openAt[errand.place] > 1) apart[errand.place] = true
    }
    return errand
  }
  /* the errand's word stays true when the only script that called it is gone */
  function worksForOthers(life, errand) {
    return (!!errand && errand.through.indexOf(life) !== -1) || helps(life)
  }
  function endWait(errand) {
    if (!--errand.waits && !errand.mine) openAt[errand.place]--
  }
  /* the callback, with the errand it belongs to; after says what to do once it ran */
  function carry(callback, errand, after) {
    return function () {
      var before = askedFor
      askedFor = errand
      remember(errand)
      try { return callback.apply(this, arguments) } finally {
        askedFor = before
        if (after) after()
      }
    }
  }
  /* no other script calls it, and it calls none */
  function isAlone(life) {
    return !life.gone && asLongAsNoScriptChanges(life, 'alone', function () {
      return !ranScripts.some(function (one) { return one !== life && (calls(life, one) || calls(one, life)) })
    })
  }
  function asLongAsNoScriptChanges(where, key, find) {
    var now = ranScripts.length + ' ' + scriptCount
    if (where.foundAt !== now) {
      where.foundAt = now
      where.found = Object.create(null)
    }
    if (!(key in where.found)) where.found[key] = find()
    return where.found[key]
  }

  /* answers with the canvas the caller may work on: the one of the page, or
     for a script that is gone one that nobody sees */
  function canvasFor(el, asksContext) {
    var known = canvasSizes.get(el)
    if (!known || morphing) return el
    var script = document.currentScript
    var lives = anyGone || !script ? livesIn(linesInStack(100, !askedFor)) : []
    var drawers = lives.some(function (life) { return life.gone }) ? null
      : script ? (script.hasAttribute('data-v-ran') ? [{ el: script }] : [])
      : drawersOf(el, known, lives)
    if (!drawers) {
      if (!known.ghost) known.ghost = el.cloneNode(false)
      return known.ghost
    }
    if (!script && !lives.length && !askedFor && !known.drawnBy.length && asksContext) known.late = true
    drawers.forEach(function (life) { noteDrawer(known, life.el) })
    return el
  }
  /* The scripts for which this late drawing is made, or nothing when they are
     all gone. A function that another script calls is never one of them alone. */
  function drawersOf(el, known, lives) {
    var errand = errandFor(lives)
    var own = lives.filter(function (life) { return !worksForOthers(life, errand) })
    if (own.length) return own.filter(function (life) { return !(hearing && borrows(life, el, known)) })
    if (!lives.length && !errand) return []
    var by = errand && errand.by
    if (by && by.gone && (errand.mine || apart[errand.place])) return null
    /* it may be one loop, or one load, for all: then it goes on for the others that call the same function */
    var callers = asLongAsNoScriptChanges(errand || lives[0], 'callers', function () {
      return ranScripts.filter(function (life) {
        return life === by || (by ? callsTheSame(by, life) || calls(life, by) : lives.some(function (one) { return calls(life, one) }))
      })
    })
    function named(list) {
      return list.filter(function (life) { return saysCanvas(life, el) })
    }
    if (named(callers).length) return named(callers)
    if (by && !by.gone) return [by]
    var drew = callers.filter(function (life) { return known.drawnBy.indexOf(life.el) !== -1 })
    if (drew.length) return drew
    /* nobody says its name: it may be of any of them that says no canvas at all */
    var free = !(el.id || el.getAttribute('class')) || named(lives).length ? callers
      : named(ranScripts).length ? []
      : callers.filter(function (life) { return !pageCanvases().some(function (one) { return saysCanvas(life, one) }) })
    if (free.length) return free
    return by ? null : known.drawnBy.length ? [] : lives.slice(-1)
  }
  /* its text has the id or a class of the canvas, at the end of a string */
  function saysCanvas(life, el) {
    return [el.id].concat((el.getAttribute('class') || '').split(/\\s+/)).some(function (name) {
      return name && ["'", '"', String.fromCharCode(96)].some(function (quote) { return life.text.indexOf(name + quote) !== -1 })
    })
  }

  /* From the first canvas on: a gone script's timers, frames and listeners do
     not run, and what slips by (a promise, an image, an observer) touches no
     canvas of the page. To read a size stays the browser's own. */
  function watch() {
    if (watching) return
    watching = true
    Object.defineProperty(document, 'doopScript', { value: { names: names, bind: bindNames, held: null } })
    var proto = HTMLCanvasElement.prototype
    ;['getContext', 'transferControlToOffscreen'].forEach(function (name) {
      var asked = proto[name]
      if (asked) proto[name] = function () {
        var canvas = canvasFor(this, true)
        var context = asked.apply(canvas, arguments)
        var known = canvasSizes.get(canvas)
        if (known && context && context.getExtension) known.gl = context
        return context
      }
    })
    ;['setAttribute', 'removeAttribute', 'toggleAttribute', 'remove', 'replaceWith'].forEach(function (name) {
      var asked = proto[name]
      proto[name] = function (attribute) {
        return asked.apply(typeof attribute !== 'string' || /^(width|height|style|class|hidden)$/i.test(attribute) ? canvasFor(this) : this, arguments)
      }
    })
    ;['width', 'height', 'style', 'className', 'classList', 'hidden'].forEach(function (name) {
      var owner = proto
      while (owner && !Object.prototype.hasOwnProperty.call(owner, name)) owner = Object.getPrototypeOf(owner)
      var own = Object.getOwnPropertyDescriptor(owner, name)
      Object.defineProperty(proto, name, {
        configurable: true,
        enumerable: true,
        get: /^(style|classList)$/.test(name) ? function () { return own.get.call(canvasFor(this)) } : own.get,
        set: function (value) { own.set.call(canvasFor(this), value) },
      })
    })
    /* The callback is the nearest script's, and does not run once that one is gone */
    ;[['setTimeout', 'clearTimeout'], ['setInterval', 'clearInterval'], ['requestAnimationFrame', 'cancelAnimationFrame'],
      ['requestIdleCallback', 'cancelIdleCallback'], ['queueMicrotask']].forEach(function (pair) {
      var asked = window[pair[0]]
      var cancel = window[pair[1]]
      var again = pair[0] === 'setInterval'
      /* the id that the page has -> what waits; a timeout and an interval share their ids */
      var waiting = pair[0] === 'requestAnimationFrame' ? frames : pair[0] === 'setInterval' ? timers : pair[0] === 'setTimeout' ? timers : new Map()
      if (!asked) return
      window[pair[0]] = function (callback) {
        var lines = typeof callback === 'function' ? linesInStack(10) : []
        var errand = lines.length ? errandOf(lines) : typeof callback === 'function' ? askedFor : null
        if (!errand) return asked.apply(window, arguments)
        var life = lines.length ? lines[0].life : errand.by
        var id
        function over() {
          if (waiting.delete(id) || !cancel) endWait(errand)
        }
        var args = Array.prototype.slice.call(arguments)
        var run = carry(callback, errand, again ? null : over)
        errand.waits++
        args[0] = function () {
          if (!lines.length || !life.gone) return run.apply(this, arguments)
          if (again) cancel.call(window, id)
          over()
        }
        id = asked.apply(window, args)
        if (cancel) waiting.set(id, { asker: errand.by, at: id, over: over, ask: function () { this.at = asked.call(window, args[0]) } })
        return id
      }
      if (cancel) window[pair[1]] = function (id) {
        var entry = waiting.get(Number(id))
        if (entry) entry.over()
        return cancel.call(window, entry ? entry.at : id)
      }
      if (pair[0] === 'requestAnimationFrame') cancelFrame = cancel
    })
    watchPromises()
    watchCallbacks()
    /* one stand-in for a callback, wherever it listens: it runs while a script that added it is there */
    var standIns = new WeakMap()
    var add = EventTarget.prototype.addEventListener
    var remove = EventTarget.prototype.removeEventListener
    function forget(target, type, run, options) {
      heard = heard.filter(function (one) {
        return one.target !== target || one.type !== type || one.run !== run || captures(one.options) !== captures(options)
      })
    }
    EventTarget.prototype.addEventListener = function (type, callback, options) {
      var target = this || window
      var lines = callback && /^(function|object)$/.test(typeof callback) ? linesInStack(10) : []
      if (!lines.length) return add.apply(this, arguments)
      var life = lines[0].life
      var one = standIns.get(callback)
      if (!one) {
        one = { lives: [], errand: null, run: function (ev) {
          if (one.lives.every(function (each) { return each.gone })) return
          var before = [hearing, askedFor]
          hearing = true
          askedFor = one.errand
          try { return typeof callback === 'function' ? callback.call(this, ev) : callback.handleEvent(ev) } finally {
            hearing = before[0]
            askedFor = before[1]
          }
        } }
        standIns.set(callback, one)
      }
      if (one.lives.indexOf(life) === -1) one.lives.push(life)
      /* the same function for several scripts is one errand, of the first that is there */
      if (!one.errand || one.errand.by.gone) {
        if (one.errand) endWait(one.errand)
        one.errand = errandOf(lines)
        one.errand.waits++
      }
      /* one that listens once, or until a signal, may be over without a word: it keeps its place */
      if ((target === window || target === document) && !(options && (options.once || options.signal))) {
        var known = heard.some(function (each) {
          return each.target === target && each.type === type && each.run === one.run && captures(each.options) === captures(options)
        })
        if (!known) heard.push({
          asker: one.errand.by, target: target, type: type, run: one.run, options: options,
          ask: function () {
            remove.call(target, type, one.run, options)
            add.call(target, type, one.run, options)
          },
        })
      }
      return add.call(this, type, one.run, options)
    }
    EventTarget.prototype.removeEventListener = function (type, callback, options) {
      var one = callback && standIns.get(callback)
      if (one) {
        forget(this || window, type, one.run, options)
        remove.call(this, type, one.run, options)
      }
      return remove.apply(this, arguments)
    }
  }
  function captures(options) {
    return !!(options && typeof options === 'object' ? options.capture : options)
  }

  /* A then carries the errand itself. An await never calls it, but it reads the
     constructor of the promise just before it registers what follows: so one
     reaction of ours goes just before it, and one microtask just after. All
     that reads the constructor for another reason keeps quiet meanwhile: to
     react to a promise is to handle its rejection. */
  function watchPromises() {
    var proto = Promise.prototype
    var then = proto.then
    var soon = queueMicrotaskFirst
    var quiet = false
    var given = Promise
    function quietly(does) {
      return function () {
        var before = quiet
        quiet = true
        try { return does.apply(this, arguments) } finally { quiet = before }
      }
    }
    function put(where, name, value) {
      Object.defineProperty(where, name, { configurable: true, writable: true, enumerable: false, value: value })
    }
    var register = quietly(then)
    put(proto, 'then', function then(ok, no) {
      var errand = typeof ok === 'function' || typeof no === 'function' ? errandNow() : null
      if (!errand) return register.apply(this, arguments)
      function over() { endWait(errand) }
      errand.waits++
      return register.apply(this, [ok, no].map(function (callback) {
        return typeof callback === 'function' ? carry(callback, errand, over) : callback
      }))
    })
    put(proto, 'finally', quietly(proto.finally))
    ;['resolve', 'all', 'allSettled', 'any', 'race'].forEach(function (name) {
      if (Promise[name]) put(Promise, name, quietly(Promise[name]))
    })
    Object.defineProperty(proto, 'constructor', {
      configurable: true,
      enumerable: false,
      get: function () {
        if (quiet || this === proto || !(this instanceof Promise)) return given
        var errand = errandNow()
        if (!errand) return given
        function starts() {
          askedFor = errand
          remember(errand)
          soon.call(window, function () {
            if (askedFor === errand) askedFor = null
            endWait(errand)
          })
        }
        try {
          register.call(this, starts, starts)
          errand.waits++
        } catch (e) { /* it only looks like a promise */ }
        return given
      },
      set: function (value) {
        if (this === proto) given = value
        else Object.defineProperty(this, 'constructor', { configurable: true, writable: true, enumerable: true, value: value })
      },
    })
  }
  /* the other ways to be called back: image.onload and its like, the observers, toBlob */
  function watchCallbacks() {
    var held = new WeakMap() // target -> name -> { callback, run }
    ;['HTMLElement', 'FileReader', 'MessagePort', 'Animation', 'XMLHttpRequestEventTarget', 'XMLHttpRequest', 'WebSocket', 'Worker', 'IDBRequest'].forEach(function (kind) {
      var proto = window[kind] && window[kind].prototype
      if (proto) Object.getOwnPropertyNames(proto).forEach(function (name) {
        var own = Object.getOwnPropertyDescriptor(proto, name)
        if (!/^on/.test(name) || !own.set || !own.configurable) return
        Object.defineProperty(proto, name, {
          configurable: true,
          enumerable: own.enumerable,
          get: function () {
            var run = own.get.call(this)
            var mine = run && held.get(this)
            return mine && mine[name] && mine[name].run === run ? mine[name].callback : run
          },
          set: function (callback) {
            var errand = typeof callback === 'function' ? errandNow() : null
            var all = held.get(this) || {}
            if (all[name]) endWait(all[name].errand)
            delete all[name]
            if (errand) {
              errand.waits++
              all[name] = { callback: callback, errand: errand, run: carry(callback, errand) }
              held.set(this, all)
            }
            own.set.call(this, errand ? all[name].run : callback)
          },
        })
      })
    })
    ;['ResizeObserver', 'IntersectionObserver', 'MutationObserver'].forEach(function (name) {
      if (window[name]) window[name] = new Proxy(window[name], {
        construct: function (made, args, target) {
          var errand = typeof args[0] === 'function' ? errandNow() : null
          if (errand) errand.waits++
          return Reflect.construct(made, errand ? [carry(args[0], errand)].concat(args.slice(1)) : args, target)
        },
      })
    })
    var toBlob = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (callback) {
      var errand = typeof callback === 'function' ? errandNow() : null
      var args = Array.prototype.slice.call(arguments)
      if (errand) {
        errand.waits++
        args[0] = carry(callback, errand, function () { endWait(errand) })
      }
      return toBlob.apply(this, args)
    }
  }

  /* What waits for the next frame, and what listens to the window or the
     document, is called in the order it was asked for: the page's order in a
     fresh load. A script that ran again asked last, so those of the scripts
     after it ask again. */
  var frames = new Map() // the id that the page has -> { asker, at, ask, over }
  var timers = new Map()
  var queueMicrotaskFirst = window.queueMicrotask
  var heard = [] // { asker, target, type, run, options, ask }
  var cancelFrame = null
  function lineUpCallbacks() {
    heard = heard.filter(function (one) { return !one.asker.gone })
    var waiting = Array.from(frames.values())
    var ordered = inOrder(waiting)
    if (ordered) {
      waiting.forEach(function (one) { cancelFrame.call(window, one.at) })
      ordered.forEach(function (one) { one.ask() })
    }
    ordered = inOrder(heard)
    if (!ordered) return
    heard = ordered
    heard.forEach(function (one) { one.ask() })
  }
  /* the same in the page's order, or nothing when they are in it */
  function inOrder(list) {
    var places = list.map(function (one) { return ranScripts.indexOf(one.asker) })
    if (places.every(function (place, i) { return !i || places[i - 1] <= place })) return null
    return list.map(function (_, i) { return i }).sort(function (a, b) { return places[a] - places[b] || a - b }).map(function (i) { return list[i] })
  }

  function waitingScripts() {
    return Array.prototype.filter.call(document.querySelectorAll('script:not([data-v-ran]):not([data-v-boot])'), function (script) {
      return script !== replayScript && !script.src && SCRIPT_TYPE.test((script.getAttribute('type') || '').trim())
    })
  }

  /* When a script changed or went, every canvas it draws in is replaced by the
     one of the HTML, as a fresh load has it: no size to start from twice, no
     scale left on its context, no old loop painting over it. Another script
     that draws in the same canvas has to draw it again, so it runs again, and
     so does one that shares a name with it. When we could not name who draws,
     any script that changed may be the one. */
  function renewCanvases() {
    morphing = false
    if (!watching) ranScripts = ranScripts.filter(function (life) { return !isGone(life.el) })
    if (!watching || !ranScripts.length) return
    var next = waitingScripts()
    var ended = []
    for (;;) {
      var more = ranScripts.filter(function (life) { return isGone(life.el) && ended.indexOf(life) === -1 })
      ended = ended.concat(more)
      more.forEach(function (life) {
        heldCanvases(life).forEach(function (known) { noteDrawer(known, life.el) })
      })
      pageCanvases().forEach(function (el) {
        var known = canvasSizes.get(el)
        if (known.drawnBy.length ? !known.drawnBy.some(isGone) : !known.late || !ended.length) return
        known.drawnBy.forEach(function (script) { script.removeAttribute('data-v-ran') })
        /* a browser keeps about sixteen 3D contexts for all the frames, and takes the oldest away */
        var lose = known.gl && known.gl.getExtension('WEBGL_lose_context')
        if (lose) lose.loseContext()
        var fresh = newCanvas(known.source)
        canvasSizes.get(fresh).ghost = el
        canvasSizes.delete(el)
        el.parentNode.replaceChild(fresh, el)
      })
      ranScripts.forEach(function (life) {
        if (isGone(life.el)) return
        if (ended.some(function (one) { return !one.refused && (sharesName(life, one.text) || writesIn(one, life)) }) ||
          next.some(function (script) {
            return script.compareDocumentPosition(life.el) & 4 && sharesName(life, script.textContent)
          })) life.el.removeAttribute('data-v-ran')
      })
      if (ended.length || next.length) lostValues(ended).forEach(function (one) { one.el.removeAttribute('data-v-ran') })
      if (!ranScripts.some(function (life) { return isGone(life.el) && ended.indexOf(life) === -1 })) break
    }
    if (ended.length || next.length) keepValues()
    if (!ended.length) return
    anyGone = true
    ranScripts = ranScripts.filter(function (life) { return ended.indexOf(life) === -1 })
    ended.forEach(function (life) {
      life.read = readScript(life.text)
      life.gone = true
      life.el = null
      if (!life.refused) forgetNames(life)
      life.text = ''
    })
  }

  /* ---- the names that scripts share ----
     A const, a let or a class of a life that ended stays in the browser, which
     then refuses a script that declares it again. That script runs inside a
     block. Its names are only seen in there, so each of them is put here too,
     and a script that reads one runs inside "with (names)". */
  var names = Object.create(null)
  var guarded = Object.create(null) // the names that a script asks the typeof of
  var ourVars = Object.create(null) // the names that bindNames gave to window
  var handlers = new WeakMap() // an attribute like onclick -> its words, once they run among the names
  var runs = null // the names of the script that starts
  function bindNames(given) {
    for (var name in given) {
      Object.defineProperty(names, name, Object.getOwnPropertyDescriptor(given, name))
      if (runs[name] === 'function') window[name] = given[name]
      /* a var of the page is there already; one inside a function is not */
      else if (runs[name] === 'var' && (ourVars[name] || !Object.getOwnPropertyDescriptor(window, name))) {
        Object.defineProperty(window, name, Object.getOwnPropertyDescriptor(given, name))
        ourVars[name] = true
      }
    }
  }
  function forgetNames(life) {
    var read = readScript(life.text)
    var left = Object.keys(read.puts).filter(function (path) {
      var box = path.split('.')[0]
      var own = Object.getOwnPropertyDescriptor(window, box)
      /* Math and console are the browser's: they are not listed */
      return read.reads[box] && (!own || own.enumerable) && !ranScripts.some(function (one) { return !one.refused && readScript(one.text).puts[path] })
    })
    if (left.length) runHere(left.map(function (path) { return 'try{delete ' + path + '}catch(e){}' }).join(';'))
    Object.keys(read.names).forEach(function (name) {
      if (ranScripts.some(function (one) { return !one.refused && readScript(one.text).names[name] })) return
      var own = Object.getOwnPropertyDescriptor(window, name)
      if (own && read.names[name] !== 'let') {
        if ('value' in own || ourVars[name]) { if (!own.configurable || !delete window[name]) window[name] = undefined }
        else if (/^on/.test(name)) window[name] = null
      }
      if (read.names[name] !== 'set') Object.defineProperty(names, name, {
        configurable: true,
        enumerable: true,
        get: function () {
          var value = window[name]
          if (value === undefined && !guarded[name]) throw new ReferenceError(name + ' is not defined')
          return value
        },
        set: function (value) { window[name] = value },
      })
    })
  }
  /* An onclick="draw(data)" is compiled by the browser, which still sees the
     data of before: the same words run inside "with (names)" take its place.
     The attribute stays as it is written. */
  function bindHandlers() {
    if (!Object.keys(names).length) return
    eachHandler(function (attribute, reads) {
      if (handlers.get(attribute) === attribute.value || !Object.keys(reads).some(function (name) { return name in names })) return
      var run = runHere('document.doopScript.held=function(event){with(document)with(this){' + attribute.value + '\\n}}')
      if (run) attribute.ownerElement[attribute.name] = run
      handlers.set(attribute, attribute.value)
    })
  }
  function eachHandler(give) {
    var all = document.evaluate('//@*[starts-with(name(), "on")]', document, null, 7, null)
    for (var i = 0; i < all.snapshotLength; i++) {
      var attribute = all.snapshotItem(i)
      give(attribute, readScript('function on(event){' + attribute.value + '\\n}').reads)
    }
  }
  function handlersRead(name) {
    var found = false
    eachHandler(function (_, reads) { found = found || !!reads[name] })
    return found
  }
  /* runs a line of ours among the names of the page, and answers with what it held */
  function runHere(line) {
    var script = document.createElement('script')
    script.textContent = 'with(document.doopScript.names){' + line + '}'
    document.documentElement.appendChild(script)
    script.remove()
    var held = document.doopScript.held
    document.doopScript.held = null
    return held
  }
  /* does a living script have to run again after the script that says this?
     Not when both declare the name: it is one place that both fill, and the
     last one of the page wins (see keepValues). */
  function sharesName(life, text) {
    var mine = readScript(life.text)
    var its = readScript(text)
    if (Object.keys(its.puts).some(function (path) {
      var box = path.split('.')[0]
      return mine.gets[path] && (!mine.names[box] || mine.early[box])
    })) return true
    return Object.keys(its.names).some(function (name) {
      if (!mine.names[name]) return mine.reads[name]
      if (mine.names[name] === 'let' || its.names[name] === 'let') return true
      /* it goes on with the value of the other, or only a function of it sets the name, and we cannot tell when */
      return (mine.early[name] && !its.early[name]) || (its.fills[name] && !mine.fills[name] && mine.later[name])
    })
  }

  /* ---- a name that several scripts declare ----
     "var c" in each card is one c, and a script reads the one of the script
     before it. Those that run now do it in the page's order, so a living
     script after them has its value put back when its turn comes. */
  var kept = []
  /* the scripts of the page in its order, those that wait to run too */
  function pageScripts() {
    var all = []
    var waiting = waitingScripts()
    document.querySelectorAll('script').forEach(function (script) {
      var life = lifeOf(script)
      if (waiting.indexOf(script) === -1 && (!life || life.refused)) return
      var read = readScript(life ? life.text : script.textContent)
      var isModule = /^module$/i.test((script.getAttribute('type') || '').trim())
      all.push({ el: script, life: life, runs: isGone(script), read: read, names: isModule ? {} : read.names })
    })
    return all
  }
  function giversOf(page, name) {
    return page.filter(function (one) { return one.names[name] && one.names[name] !== 'let' })
  }
  /* the living scripts whose value the page has lost, and that something still needs */
  function lostValues(ended) {
    var page = pageScripts()
    var lost = []
    page.forEach(function (one, at) {
      if (one.runs) Object.keys(Object.assign({}, one.read.reads, one.read.early)).forEach(function (name) {
        var before = giversOf(page.slice(0, at), name).pop()
        if (before && !before.runs && before !== giversOf(page, name).pop()) lost.push(before)
      })
    })
    ended.forEach(function (life) {
      if (!life.refused) Object.keys(readScript(life.text).names).forEach(function (name) {
        var last = giversOf(page, name).pop()
        if (!last || last.runs || ranScripts.indexOf(last.life) > ranScripts.indexOf(life)) return
        if (page.some(function (one) { return one.read.reads[name] || one.read.later[name] || one.read.early[name] }) || handlersRead(name)) lost.push(last)
      })
    })
    return lost
  }
  /* A script that says c has the c of the last one of the page. When it hears
     a resize and draws again, it does so in the canvas of that one, which
     hears it too: that does not make the canvas its own. */
  function borrows(life, el, known) {
    return Object.keys(readScript(life.text).names).some(function (name) {
      var value = window[name]
      if (value !== el && !(value && typeof value === 'object' && canvasSizes.has(value.canvas) && value.canvas === el)) return false
      return known.drawnBy.some(function (script) {
        var other = lifeOf(script)
        return other && !!readScript(other.text).names[name]
      })
    })
  }
  function keepValues() {
    var page = pageScripts()
    var seen = Object.create(null)
    kept = []
    page.forEach(function (one) {
      if (one.runs) Object.keys(one.names).forEach(function (name) {
        var last = giversOf(page, name).pop()
        if (seen[name] || !last || last.runs) return
        seen[name] = true
        kept.push({ name: name, el: last.el, value: window[name], own: Object.getOwnPropertyDescriptor(window, name), ours: Object.getOwnPropertyDescriptor(names, name) })
      })
    })
  }
  /* before a script runs, the values of the scripts before it; after the last one, all of them */
  function putBackValues(script) {
    kept = kept.filter(function (one) {
      if (script && !(one.el.compareDocumentPosition(script) & 4)) return true
      try {
        /* the script that just ran may hold the name in a block of its own */
        if (one.name in names) names[one.name] = one.value
        if (one.ours) Object.defineProperty(names, one.name, one.ours)
        else delete names[one.name]
        if (one.own && !('value' in one.own)) Object.defineProperty(window, one.name, one.own)
        window[one.name] = one.value
      } catch (e) { /* the page made it read only */ }
    })
  }
  /* what a script put in the list of another one would be there twice */
  function writesIn(life, other) {
    var written = readScript(life.text).writes
    var its = readScript(other.text).names
    return !other.refused && Object.keys(written).some(function (name) { return its[name] })
  }
  /* a helper of the others, as a library is: it draws for the script that calls it */
  function helps(life) {
    return life.file || asLongAsNoScriptChanges(life, 'helps', function () {
      return ranScripts.some(function (one) { return calls(one, life) })
    })
  }
  function callsTheSame(one, other) {
    var mine = one.read || readScript(one.text)
    var its = readScript(other.text)
    return Object.keys(mine.calls).some(function (path) {
      var name = path.split('.')[0]
      if (!its.calls[path]) return false
      var givers = ranScripts.filter(function (life) { return !life.file && (readScript(life.text).names[name] || readScript(life.text).gives[name]) })
      if (givers.length) return givers.some(function (life) { return life !== one && life !== other })
      return ranScripts.some(function (life) { return life.file }) && !isOfBrowser(name)
    })
  }
  /* what a file declares cannot be read: it is what is there and not the browser's */
  function isOfBrowser(name) {
    var own = Object.getOwnPropertyDescriptor(window, name)
    var value = own && own.value
    if (!own) return false
    if (own.get || /^(setTimeout|setInterval|requestAnimationFrame|requestIdleCallback|queueMicrotask|clearTimeout|clearInterval|cancelAnimationFrame|cancelIdleCallback)$/.test(name)) return true
    if (typeof value === 'function') return /\\[native code\\]/.test(Function.prototype.toString.call(value))
    return !!value && typeof value === 'object' && Object.prototype.toString.call(value) !== '[object Object]'
  }
  function calls(life, helper) {
    if (helper.file) return !life.file // we cannot read what a file declares
    var its = readScript(helper.text)
    return life !== helper && Object.keys(readScript(life.text).reads).some(function (name) { return its.names[name] || its.gives[name] })
  }
  /* The canvases that a script has through a name of another one ("const pen =
     canvas.getContext('2d')" there, "pen.fillRect()" here): it draws in them
     and never asks for them. */
  function heldCanvases(life) {
    var shared = Object.keys(readScript(life.text).reads).filter(function (name) {
      return ranScripts.some(function (one) {
        var kind = one !== life && !one.refused && readScript(one.text).names[name]
        return kind && kind !== 'function'
      })
    })
    if (!shared.length) return []
    var held = runHere('document.doopScript.held=[' + shared.map(function (name) {
      return 'function(){return ' + name + '}'
    }).join(',') + ']')
    var found = []
    function look(value) {
      if (!value || typeof value !== 'object') return
      var known = canvasSizes.get(value) || canvasSizes.get(value.canvas)
      if (known) found.push(known)
    }
    ;(held || []).forEach(function (read) {
      try {
        var value = read()
        look(value)
        if (value && typeof value === 'object' && !(value.length > 100) && !value.nodeType) Object.values(value).forEach(look)
      } catch (e) { /* it never got its value */ }
    })
    return found
  }

  ${FRAME_SCRIPT_NAMES}

  /* Puts a script in the page, where an inline one runs at once. When a name it
     declares was taken by a life that ended, it runs again inside a block, and
     if that is refused too (what was const is now var) inside a function. */
  function runScript(old) {
    var text = old.textContent
    var type = (old.getAttribute('type') || '').trim()
    var isScript = SCRIPT_TYPE.test(type)
    var life = { el: old, name: old.src || 'doop-script-' + ++scriptCount, file: !!old.src, text: text, gone: false, refused: false }
    var forms = [text]
    var read = null
    if (watching && isScript && !old.src) {
      livesByName[life.name] = life
      if (Object.keys(names).length) read = readScript(text)
      var shared = read ? Object.keys(names).filter(function (name) { return read.reads[name] || read.names[name] === 'set' }) : []
      if (/^module$/i.test(type)) {
        if (shared.length) forms = ['const {' + shared.join(',') + '}=document.doopScript.names;' + text]
      } else forms = [text, 'block', 'function'].slice(shared.length ? (read.strict ? 2 : 1) : 0)
    }
    putBackValues(old)
    if (isScript) {
      /* in the page's order */
      var at = ranScripts.length
      while (at && old.compareDocumentPosition(ranScripts[at - 1].el) & 4) at--
      ranScripts.splice(at, 0, life)
    }
    var refused
    function onError(ev) {
      if (ev.filename !== life.name || !/already been declared|duplicate variable|redeclaration/i.test(ev.message)) return
      refused = true
      if (!read) read = readScript(text)
      if (forms.length === 1 || isTaken(life, read)) return
      forms[0] = ''
      ev.preventDefault()
      ev.stopImmediatePropagation()
    }
    for (;;) {
      refused = false
      var form = forms[0]
      var script = document.createElement('script')
      for (var j = 0; j < old.attributes.length; j++) script.setAttribute(old.attributes[j].name, old.attributes[j].value)
      script.setAttribute('data-v-ran', '1')
      script.textContent = (form === 'block' || form === 'function' ? wrapScript(text, read, form, shared.length) : form) +
        (livesByName[life.name] ? '\\n//# sourceURL=' + life.name : '')
      life.el = script
      if (read) {
        runs = read.names
        Object.keys(read.guards).forEach(function (name) { guarded[name] = true })
      }
      window.addEventListener('error', onError, true)
      old.parentNode.replaceChild(script, old)
      window.removeEventListener('error', onError, true)
      if (!refused || forms[0] !== '') break
      forms.shift()
      old = script
    }
    if (script.textContent !== text) script.textContent = text
    life.refused = refused
    if (read && form === text && !refused) for (var name in read.names) if (read.names[name] !== 'set') delete names[name]
  }
  /* by a script that is still there, or by the browser: then a fresh load refuses it too */
  function isTaken(life, read) {
    if (['window', 'document', 'location', 'top'].some(function (name) { return read.names[name] })) return true
    return ranScripts.some(function (one) {
      if (one === life || one.refused) return false
      var its = readScript(one.text).names
      return Object.keys(its).some(function (name) {
        var kinds = [its[name], read.names[name]]
        return kinds[1] && kinds.indexOf('let') !== -1 && kinds.indexOf('set') === -1
      })
    })
  }
  function wrapScript(text, read, form, shares) {
    var strict = read.strict ? "'use strict';" : ''
    /* a var goes through a block, up to the page */
    var own = Object.keys(read.names).filter(function (name) {
      if (read.names[name] === 'var' && form === 'block') delete names[name]
      else return read.names[name] !== 'set'
    })
    var body = 'document.doopScript.bind({' + own.map(function (name) {
      return 'get ' + name + '(){return ' + name + '},set ' + name + '(doop$){' + name + '=doop$}'
    }).join(',') + '});' + text + '\\n'
    var inside = shares ? 'with(document.doopScript.names)' : ''
    return form === 'block' ? strict + inside + '{' + body + '}' : inside + '(function(){' + strict + body + '}).call(this)'
  }
`
