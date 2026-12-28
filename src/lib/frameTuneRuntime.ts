/**
 * Sliders inside the sandboxed frame (spliced into FRAME_BOOTSTRAP's scope).
 * A value that only shows is in an adopted sheet, which no save, copy or new
 * HTML touches; a kept one is in the slider's own `<style>`. A script hears
 * both as `doop:tune` on `document` (docs/sliders.md).
 */
export const FRAME_TUNE_RUNTIME = `
  var vTuneSheet = null
  /* the values that only show, by variable */
  var tuned = {}
  var SLIDER_CSS = /^\\s*:root\\s*\\{\\s*([^\\s:;{}]+)\\s*:\\s*([\\s\\S]*?)\\s*;?\\s*\\}\\s*$/i

  function eachSlider(visit) {
    document.querySelectorAll('style[data-doop-slider]').forEach(function (el) {
      var css = SLIDER_CSS.exec(el.textContent)
      if (css) visit(el, css[1], css[2])
    })
  }

  /* the text each variable has now, the value that shows before the kept one */
  function tuneTexts() {
    var texts = {}
    eachSlider(function (el, name, text) { if (!(name in texts)) texts[name] = text })
    for (var name in tuned) texts[name] = tuned[name]
    return texts
  }

  function tellTune(name, value) {
    document.dispatchEvent(new CustomEvent('doop:tune', { detail: { name: name, value: value } }))
  }

  /* after a new document, a slider that has just come is not told: the script
     that came with it has read it. One that shows a value is always told: the
     new document took away what the script had drawn from it. */
  function tellTunes(before, rendered) {
    var now = tuneTexts()
    for (var name in now) {
      var isNew = !(name in before)
      if (rendered ? name in tuned || (!isNew && before[name] !== now[name]) : before[name] !== now[name]) tellTune(name, now[name])
    }
  }

  function showTunes(values) {
    var before = tuneTexts()
    if (!vTuneSheet) {
      vTuneSheet = new CSSStyleSheet()
      vTuneSheet.replaceSync(':root{}')
    }
    var style = vTuneSheet.cssRules[0].style
    for (var old in tuned) if (!(old in values)) style.removeProperty(old)
    tuned = {}
    for (var name in values) {
      tuned[name] = String(values[name])
      style.setProperty(name, tuned[name])
    }
    var isOn = document.adoptedStyleSheets.indexOf(vTuneSheet) !== -1
    var wanted = Object.keys(tuned).length > 0
    if (wanted && !isOn) document.adoptedStyleSheets = document.adoptedStyleSheets.concat(vTuneSheet)
    if (!wanted && isOn) document.adoptedStyleSheets = document.adoptedStyleSheets.filter(function (s) { return s !== vTuneSheet })
    tellTunes(before, false)
  }

  /* The document read as it is saved, for a picture of it: a value that only
     shows is off meanwhile, and the scripts are told, because what they draw
     from it is in the picture too. Nothing is painted in between. */
  function asSaved(read) {
    var values = tuned
    if (!Object.keys(values).length) return read()
    showTunes({})
    try { return read() } finally { showTunes(values) }
  }

  function isOfKind(el, kind) {
    for (var attr in kind) if (el.getAttribute(attr) !== kind[attr]) return false
    return true
  }

  /* only what differs is touched, so nothing else in the document moves. While a
     text is edited the document may be older: a slider that has another kind
     there is another slider, and does not get the value */
  function writeTunes(sliders, heard) {
    var before = tuneTexts()
    var allThere = true
    sliders.forEach(function (slider) {
      var target = null
      eachSlider(function (el, name) {
        if (target || name !== slider.variable || el.getAttribute('data-doop-slider').trim() !== slider.name) return
        if (isOfKind(el, slider.kind)) target = el
      })
      if (!target) { allThere = false; return }
      if (target.textContent !== slider.css) target.textContent = slider.css
      for (var attr in slider.stamps) {
        var stamp = slider.stamps[attr]
        if (stamp === null) target.removeAttribute(attr)
        else if (target.getAttribute(attr) !== stamp) target.setAttribute(attr, stamp)
      }
    })
    if (Array.isArray(heard)) heard.forEach(function (name) { delete before[name] })
    tellTunes(before, false)
    return allThere
  }
`
