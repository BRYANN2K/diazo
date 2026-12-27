/**
 * Part of the frame runtime (frameRuntime.ts): where the things that the open comment is
 * about are in this document (src/lib/openAbout.ts asks, src/components/AboutLines.tsx
 * draws). Told once when asked, then each time one of them has moved or changed what is
 * behind it: with nothing open, or nothing that moves, it does nothing. Reads only.
 */
export const FRAME_ABOUT_RUNTIME = `
  /* { things: [way], goes: way }, or null. A way is { byId, path, tag, text }, and
     remembers here what it was last found as */
  var about = null, aboutKey = null, aboutSaid = ''

  function oneBy(selector) {
    try { return document.querySelector(selector) } catch (e) { return null }
  }
  function isLike(el, way) {
    return el.tagName.toLowerCase() === way.tag && saidBy(el) === way.text
  }
  /* By its id, or by its path as long as it is the same thing. New HTML goes into the
     elements that are there, one after the other, so an element may become its neighbour:
     words that a neighbour had mean that ours is gone, or a little further; words that
     nobody had are ours, edited. */
  function findThing(way) {
    var own = way.byId && oneBy(way.byId)
    if (own) way.hadId = true
    if (own || way.hadId || !way.path) return own || null
    var el = oneBy(way.path)
    if (!el || !way.tag) return el
    var row = el.parentElement ? Array.from(el.parentElement.children) : [el]
    var found = isLike(el, way) ? el : row.filter(function (one) { return isLike(one, way) })[0]
    if (!found) {
      if (!way.others || el.tagName.toLowerCase() !== way.tag || way.others.indexOf(saidBy(el)) !== -1) return null
      found = el
      way.text = saidBy(el)
    }
    way.others = row.filter(function (one) { return one !== found }).map(saidBy)
    return found
  }

  function isThere(rect) {
    return rect.width > 0 && rect.height > 0
  }
  function placeOfThing(el) {
    var rect = el && designRect(el)
    if (!rect || !isThere(rect)) return null
    return { rect: rect, rotation: ownRotation(el) || 0, box: renderedBox(el, rect), backdrop: backdropFrom(el.parentElement) }
  }

  /* The middle of the space where a thing goes, as wide as the thing beside it. Null once
     it is there: somebody has moved it. */
  function placeOfMove(mover, goes) {
    var holder = mover && mover.parentElement
    if (!holder) return null
    var under = goes.side === 'under'
    var row = Array.from(holder.children)
      .map(function (el) { return { el: el, box: designRect(el) } })
      .filter(function (one) { return isThere(one.box) && getComputedStyle(one.el).visibility === 'visible' })
      .sort(function (a, b) { return a.box.y + a.box.height / 2 - b.box.y - b.box.height / 2 })
    var beside = goes.end ? (row[under ? row.length - 1 : 0] || {}).el : findThing(goes)
    var at = row.findIndex(function (one) { return one.el === beside })
    if (at < 0 || beside === mover) return null
    var next = row[at + (under ? 1 : -1)]
    if (next && next.el === mover) return null
    var own = row[at].box
    var edge = under ? own.y + own.height : own.y
    var around = parentBounds(beside)
    var far = next ? (under ? next.box.y : next.box.y + next.box.height) : under ? around.y + around.height : around.y
    /* things that overlap leave no space between them */
    var isSpace = under ? far > edge : far < edge
    return { x: own.x, y: isSpace ? (edge + far) / 2 : edge, width: own.width, backdrop: backdropFrom(holder) }
  }

  function tellAbout() {
    if (!about) return
    var found = about.things.map(findThing)
    var at = { things: found.map(placeOfThing), goes: about.goes ? placeOfMove(found[0], about.goes) : null }
    var said = JSON.stringify(at)
    if (said === aboutSaid) return
    aboutSaid = said
    parent.postMessage({ type: 'doop:about-at', key: aboutKey, at: at }, '*')
  }
  function askAbout(asked, key) {
    about = asked && Array.isArray(asked.things) && asked.things.length ? asked : null
    aboutKey = key
    aboutSaid = ''
    tellAbout()
  }
`
