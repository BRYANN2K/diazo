/**
 * Part of the frame runtime (frameRuntime.ts): what the page has to say about the
 * things under a stroke or a click, measured once, in one answer. Each field is one of
 * `StrokeThing` (shared/strokeWords.ts), which says what is lost without it, and
 * src/lib/frameThings.ts reads the answer. Boxes are design px. Reads only: ink never
 * writes the document.
 */
export const FRAME_THINGS_RUNTIME = `
  var THINGS_MOST = 1500
  /* the words of a page have a box each: past this many, a thing goes without */
  var WORDS_MOST = 2000
  var LINES_MOST = 400
  var NOT_THINGS = { SCRIPT: 1, STYLE: 1, HEAD: 1, META: 1, LINK: 1, TITLE: 1, BR: 1, NOSCRIPT: 1, TEMPLATE: 1 }
  var NOT_TEXT = /^(IMG|PICTURE|SVG|VIDEO|CANVAS|IFRAME|OBJECT|EMBED|INPUT|SELECT|TEXTAREA|BUTTON)$/i

  /* what tells an element from another, as hitInfo's snippet does: all of one that
     holds no other, and the start tag of one that does ('...' says it is cut) */
  function inkSnippet(el) {
    var html
    if (!el.firstElementChild) html = el.outerHTML || ''
    else {
      html = '<' + el.tagName.toLowerCase()
      for (var a = 0; a < el.attributes.length; a++) {
        var at = el.attributes[a]
        html += ' ' + at.name + '="' + at.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '"'
      }
      html += '>...'
    }
    return html.length > 400 ? html.slice(0, 397) + '...' : html
  }

  /* one line, 80 letters at most */
  function shortWords(value) {
    return (value || '').replace(/\\s+/g, ' ').trim().slice(0, 80)
  }

  /* the words of an element: innerText is what one reads */
  function saidBy(el) {
    var says = typeof el.innerText === 'string' ? el.innerText : el.textContent
    return shortWords(says || el.getAttribute('alt') || el.getAttribute('aria-label'))
  }

  /* reads many elements, each value once */
  function thingReader() {
    var sx = window.scrollX || 0
    var sy = window.scrollY || 0
    var wordsLeft = WORDS_MOST
    function once(make) {
      var known = new Map()
      return function (key) {
        if (!known.has(key)) known.set(key, make(key))
        return known.get(key)
      }
    }
    function toBox(r) {
      return { x: r.left + sx, y: r.top + sy, width: r.width, height: r.height }
    }
    var boxOf = once(function (el) { return toBox(el.getBoundingClientRect()) })
    var styleOf = once(function (el) { return getComputedStyle(el) })
    var isShown = once(function (el) {
      if (NOT_THINGS[el.tagName]) return false
      var box = boxOf(el)
      if (!(box.width > 0) || !(box.height > 0)) return false
      var cs = styleOf(el)
      return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'
    })
    /* backdropFrom for many elements */
    var groundOf = once(function (node) {
      if (!node || node.nodeType !== 1) return 'open'
      var paint = paintOf(node)
      return paint === undefined ? groundOf(node.parentElement) : paint
    })
    /* the shown elements directly in it; one with no box of its own is what it holds */
    function heldBy(el) {
      var count = 0
      for (var c = el.firstElementChild; c; c = c.nextElementSibling) {
        if (isShown(c)) count++
        else if (!NOT_THINGS[c.tagName] && styleOf(c).display === 'contents') count += heldBy(c)
      }
      return count
    }
    function isInline(el) {
      return el instanceof HTMLElement && !NOT_TEXT.test(el.tagName) && styleOf(el).display === 'inline'
    }
    /* the text nodes in it with nothing but inline elements between */
    var textsOf = once(function (el) {
      var out = []
      if (!(el instanceof HTMLElement) || NOT_TEXT.test(el.tagName) && el.tagName !== 'BUTTON') return out
      for (var c = el.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) { if (/\\S/.test(c.data)) out.push(c) }
        else if (c.nodeType === 1 && isInline(c) && isShown(c)) out = out.concat(textsOf(c))
      }
      return out
    })
    var range = document.createRange()
    var rowsOf = once(function (node) {
      range.selectNodeContents(node)
      return Array.prototype.filter.call(range.getClientRects(), function (r) { return r.width > 0 && r.height > 0 }).map(toBox)
    })
    var wordsOf = once(function (node) {
      var out = []
      var word = /\\S+/g
      for (var m = word.exec(node.data); m; m = word.exec(node.data)) {
        range.setStart(node, m.index)
        range.setEnd(node, m.index + m[0].length)
        out.push({ text: m[0].slice(0, 80), box: toBox(range.getBoundingClientRect()) })
      }
      return out
    })
    function linesOf(el) {
      var out = []
      textsOf(el).forEach(function (node) { out = out.concat(rowsOf(node)) })
      return out.length > LINES_MOST ? undefined : out
    }
    function allWordsOf(el) {
      var texts = textsOf(el)
      var letters = 0
      texts.forEach(function (node) { letters += node.length })
      /* at least a letter and a space each: enough to leave a book alone */
      if (!letters || wordsLeft <= 0 || letters > WORDS_MOST * 12) return undefined
      var out = []
      texts.forEach(function (node) { out = out.concat(wordsOf(node)) })
      wordsLeft -= out.length
      return wordsLeft < 0 ? undefined : out
    }
    function seesThrough(colour) {
      return colour === 'transparent' || /^rgba\\(.*, 0\\)$/.test(colour) || /\\/ 0\\)$/.test(colour)
    }
    /* a background, an edge or a shadow that shows */
    function isDrawn(cs) {
      if (!seesThrough(cs.backgroundColor) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none') return true
      if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 && !seesThrough(cs.outlineColor)) return true
      return ['Top', 'Right', 'Bottom', 'Left'].some(function (side) {
        return parseFloat(cs['border' + side + 'Width']) > 0 && !seesThrough(cs['border' + side + 'Color'])
      })
    }
    /* what a field is called, and never what is in it: somebody may have typed it */
    function labelOf(el, tag) {
      if (!/^(input|textarea|select)$/.test(tag)) return el.getAttribute('aria-label')
      var said = ''
      var label = el.labels && el.labels[0]
      if (label) {
        var walk = document.createTreeWalker(label, NodeFilter.SHOW_TEXT)
        while (walk.nextNode())
          if (!walk.currentNode.parentElement.closest('textarea,select,script,style')) said += walk.currentNode.data
      }
      if (/\\S/.test(said)) return said
      return el.getAttribute('aria-label') || (/^(submit|reset|button)$/.test(el.type) ? el.value : '')
    }
    /* the elements that have each id, which is read as the server reads it */
    function idOf(el) { return (el.getAttribute('data-doop-id') || '').trim() }
    var idsIn = once(function (doc) {
      var all = new Map()
      doc.querySelectorAll('[data-doop-id]').forEach(function (el) {
        var id = idOf(el)
        if (!id) return
        if (!all.has(id)) all.set(id, [])
        all.get(id).push(el)
      })
      return all
    })
    var bareWords = once(function (el) { return saidBy(el).replace(/\\s+/g, '').toLowerCase() })
    /* when several have its id, how many look like it, itself too: the same tag, and the same
       first words, as the server compares them */
    function alikeOf(el) {
      var same = idsIn(document).get(idOf(el)) || []
      if (same.length < 2) return undefined
      var start = bareWords(el).slice(0, 40)
      return same.filter(function (other) {
        return other.tagName === el.tagName && bareWords(other).indexOf(start) === 0
      }).length
    }
    /* parent: its index in the answer. words: also where each of its words is */
    function read(el, parent, words) {
      var cs = styleOf(el)
      var tag = el.tagName.toLowerCase()
      var isPage = el === document.body
      var hasPicture = cs.backgroundImage.indexOf('url(') !== -1 && !el.firstElementChild && !/\\S/.test(el.textContent)
      return {
        parent: parent,
        elementId: el.getAttribute('data-doop-id') || undefined,
        sharesId: (idsIn(document).get(idOf(el)) || []).length > 1 || undefined,
        alike: alikeOf(el),
        selector: cssPath(el),
        tag: tag,
        /* for the page it would be all of it */
        text: isPage ? '' : saidBy(el),
        box: boxOf(el),
        ground: groundOf(el),
        backdrop: groundOf(el.parentElement),
        name: shortWords(el.getAttribute('data-doop-name')) || undefined,
        componentId: el.getAttribute('data-doop-component') || el.getAttribute('data-doop-instance') || undefined,
        role: el.getAttribute('role') || undefined,
        label: shortWords(labelOf(el, tag)) || undefined,
        placeholder: shortWords(el.getAttribute('placeholder')) || undefined,
        inline: isInline(el) || undefined,
        fontSize: parseFloat(cs.fontSize),
        lines: linesOf(el),
        words: words ? allWordsOf(el) : undefined,
        drawn: isDrawn(cs) || undefined,
        picture: hasPicture || undefined,
        fixed: cs.position === 'fixed' || undefined,
        holds: heldBy(el)
      }
    }
    /* the elements in document order, each with the index of its nearest listed ancestor */
    function readAll(list, hasWords) {
      var index = new Map()
      return list.map(function (el, i) {
        var parent = -1
        for (var p = el.parentElement; p; p = p.parentElement) if (index.has(p)) { parent = index.get(p); break }
        index.set(el, i)
        return read(el, parent, hasWords(el))
      })
    }
    return { boxOf: boxOf, isShown: isShown, readAll: readAll }
  }

  function isIn(p, box) {
    return p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height
  }

  /* a title, a link or a button is known by all its lines, wherever they are */
  function isKnownByLines(el) {
    return /^(H[1-6]|A|BUTTON)$/.test(el.tagName) || /^(heading|link|button)$/.test(el.getAttribute('role') || '')
  }

  /* What ink may be about: the page first, then every shown element whose box meets the
     ink's area, in document order. With them the shown children of each thing that holds
     an end of a stroke, ink on them or not: a move is told by the brothers of what moves.
     When there are too many, the ones without ink are left out first. bare: without the
     words one by one, for a whole column of the page. */
  function inkElements(box, ends, bare) {
    if (!document.body) return []
    var reader = thingReader()
    var area = box && typeof box.x === 'number' ? box : null
    var points = Array.isArray(ends) ? ends : []
    function hasInk(el) {
      var b = reader.boxOf(el)
      return !area || !(b.x + b.width < area.x || b.x > area.x + area.width || b.y + b.height < area.y || b.y > area.y + area.height)
    }
    var body = document.body
    var listed = new Set([body])
    var holders = new Set(points.length ? [body] : [])
    var known = new Set()
    var inked = new Set([body])
    var all = body.querySelectorAll('*')
    for (var i = 0; i < all.length && inked.size < THINGS_MOST; i++) {
      var el = all[i]
      if (NOT_THINGS[el.tagName]) continue
      var up = el.parentElement
      while (up && !listed.has(up)) up = up.parentElement
      var ink = hasInk(el)
      if (!ink && !holders.has(up) && !known.has(up)) continue
      if (!reader.isShown(el)) continue
      listed.add(el)
      if (ink) inked.add(el)
      if (known.has(up) || isKnownByLines(el)) known.add(el)
      var own = reader.boxOf(el)
      if (points.some(function (p) { return isIn(p, own) })) holders.add(el)
    }
    var room = THINGS_MOST - inked.size
    var list = Array.from(listed).filter(function (el) { return inked.has(el) || room-- > 0 })
    var things = reader.readAll(list, function (el) { return !bare && el !== body && inked.has(el) })
    /* the excerpt is for the server, to find what carries no id */
    things.forEach(function (thing, n) { if (!thing.elementId && n) thing.snippet = inkSnippet(list[n]) })
    return things
  }

  /* What a click on el is about: what holds it, and what is directly in it. The browser
     says what is on top, so nothing else at that point is in the list. */
  function thingsAround(el, x, y) {
    var reader = thingReader()
    var r = reader.boxOf(el)
    var at = typeof x === 'number'
      ? { x: x + (window.scrollX || 0), y: y + (window.scrollY || 0) }
      : { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    var chain = new Set()
    for (var p = el; p && p !== document.documentElement; p = p.parentElement) chain.add(p)
    var top = Array.from(chain).filter(isKnownByLines).pop()
    var inside = Array.from((top || el).querySelectorAll('*')).filter(function (c) {
      return !chain.has(c) && (top || c.parentElement === el) && reader.isShown(c) && !isIn(at, reader.boxOf(c))
    }).slice(0, 200)
    var list = Array.from(chain).concat(inside).sort(function (a, b) {
      return a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1
    })
    var things = reader.readAll(list, function () { return false })
    things.forEach(function (thing, n) { if (n) thing.snippet = inkSnippet(list[n]) })
    return { at: at, things: things }
  }

  /* hitInfo for something that may get a comment */
  function pickInfo(el, x, y) {
    var info = hitInfo(el)
    info.about = thingsAround(el, x, y)
    return info
  }
`
