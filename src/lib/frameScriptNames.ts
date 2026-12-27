/** Runs inside the sandboxed frame, as a part of the canvas runtime: which
 * names a script shares with the others of its page. readScript(text) answers,
 * for the names of the page alone:
 *
 * - names: what it declares, as let (const and class too), var, function, or
 *   set for x = 1 and window.x = 1;
 * - fills: those of them that its own level gives a value, not a function;
 * - early: what its own level reads before it has given it a value itself:
 *   "var App = App || {}" goes on with the App of another script;
 * - reads: what it reads and does not declare;
 * - later: what is named inside a function;
 * - writes: what it reads and changes, by x.y = 1, x.push(1) or x++;
 * - puts and gets: x.y = 1 and x.y, with the y;
 * - calls: the functions of others that it calls, x() or x.y(), and new x();
 * - consts: where a const of its own level that holds a function is written,
 *   when nothing here tries to change it;
 * - gives: the y of any x.y = 1;
 * - guards: what it asks the typeof of;
 * - strict: it starts with 'use strict'.
 *
 * It follows the scopes, so the same word as a parameter, a key, a text or a
 * name inside a function is not taken for the page's. It leaves out what only
 * a run can tell: window[name], eval, new Function, with, a name made from
 * text, and in which order the functions run. Of a text that it cannot follow
 * it says nothing at all: then no other script runs again because of it. */
export const FRAME_SCRIPT_NAMES = `
  var readTexts = new Map()
  function readScript(text) {
    var read = readTexts.get(text)
    if (read) return read
    if (readTexts.size > 100) readTexts.clear()
    try { read = readTokens(tokensOf(text)) } catch (e) { read = null }
    read = read || { names: {}, reads: {}, later: {}, writes: {}, puts: {}, gets: {}, gives: {}, guards: {}, fills: {}, early: {}, calls: {}, consts: [], strict: false }
    readTexts.set(text, read)
    return read
  }
  var SPACE = /(?:\\s+|\\/\\/.*|\\/\\*[^]*?\\*\\/|<!-{2}.*)+/y
  var WORD = /[\\p{ID_Start}$_#][\\p{ID_Continue}$\\u200c\\u200d]*/uy
  var TEXT = /'(?:[^'\\\\\\n]|\\\\[^])*'|"(?:[^"\\\\\\n]|\\\\[^])*"|\\.?\\d[\\w.]*/y
  var PATTERN = /\\/(?:[^\\/\\\\\\[\\n]|\\\\.|\\[(?:[^\\]\\\\\\n]|\\\\.)*\\])+\\/\\w*/y
  var TEMPLATE = /(?:[^\\x60\\\\$]|\\\\[^]|\\$(?!\\{))*(\\x60|\\$\\{)/y
  var SIGN = /=>|\\.\\.\\.|\\?\\.(?!\\d)|\\+\\+|--|[!=]==?|(?:\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?|[-+*\\/%&|^<>])=?|[^]/y
  /* after one of these comes a value */
  var ASKS = /^(return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await|default|extends)$/
  var RESERVED = /^(arguments|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|export|extends|false|finally|for|function|if|import|in|instanceof|let|new|null|return|super|switch|this|throw|true|try|typeof|var|void|while|with|yield)$/
  function endsValue(token) {
    return token.kind === 'word' ? !ASKS.test(token.v) : token.kind === 'text' || /^([)\\]}]|\\+\\+|--)$/.test(token.v)
  }
  function tokensOf(text) {
    var all = []
    var open = []
    var at = 0
    var line = false
    var found
    function take(re) {
      re.lastIndex = at
      found = re.exec(text)
      if (found) at = re.lastIndex
      return found
    }
    /* the ")" of "if (a)": a value comes after it */
    function isTest(last) {
      return last.v === ')' && last.pair > 0 && /^(if|while|for|with)$/.test(all[last.pair - 1].v)
    }
    function push(kind, v) {
      all.push({ kind: kind, v: v, line: line, up: open.length ? open[open.length - 1] : -1, pair: -1 })
      line = false
    }
    function template() {
      if (!take(TEMPLATE)) throw new Error('open template')
      if (found[1].length === 1) return
      push('sign', '+')
      push('sign', '(')
      all[all.length - 1].template = true
      open.push(all.length - 1)
    }
    while (at < text.length) {
      if (take(SPACE)) {
        if (/[\\n\\r]/.test(found[0])) line = true
        continue
      }
      var last = all[all.length - 1]
      if (take(WORD)) {
        push('word', found[0])
        all[all.length - 1].from = at - found[0].length
      }
      else if (take(TEXT)) push('text', found[0])
      else if (text.charCodeAt(at) === 96) {
        at++
        push('text', '')
        template()
      } else if (text[at] === '/' && (!last || last.v === '}' || !endsValue(last) || isTest(last)) && take(PATTERN)) push('text', '')
      else {
        var sign = take(SIGN)[0]
        if (/^[)\\]}]$/.test(sign)) {
          var from = open.pop()
          var opener = all[from]
          if (!opener || (opener.template ? '}' : { '(': ')', '[': ']', '{': '}' }[opener.v]) !== sign) throw new Error('not closed')
          push('sign', opener.template ? ')' : sign)
          opener.pair = all.length - 1
          all[opener.pair].pair = from
          if (opener.template) template()
        } else {
          push('sign', sign)
          if (/^[([{]$/.test(sign)) open.push(all.length - 1)
        }
      }
    }
    if (open.length) throw new Error('not closed')
    return all
  }
  function readTokens(all) {
    var out = { names: Object.create(null), reads: Object.create(null), later: Object.create(null), writes: Object.create(null), puts: Object.create(null), gets: Object.create(null), gives: Object.create(null), guards: Object.create(null), fills: Object.create(null), early: Object.create(null), calls: Object.create(null), consts: [], strict: false }
    var filledAt = Object.create(null) // name -> the token from which it has a value
    var filledInside = Object.create(null)
    var constants = Object.create(null) // name -> where its const is written
    var none = { kind: '', v: '', up: -1, pair: -1 }
    var starts = new Map() // token -> the scopes that start there
    function tok(i) { return all[i] || none }
    function scope(from, to, inside) {
      var one = { to: to, inside: inside, names: new Set() }
      starts.set(from, (starts.get(from) || []).concat(one))
      return one
    }
    function declare(where, name, kind) {
      if (where) where.names.add(name)
      else if (out.names[name] !== 'let') out.names[name] = kind
    }
    /* the last token of the value that starts at i */
    function valueEnd(i) {
      for (var k = i; k < all.length; k++) {
        var t = all[k]
        if (/^[,;)\\]}]$/.test(t.v) && t.kind === 'sign') return k - 1
        if (k > i && t.line && endsValue(all[k - 1]) && (t.kind === 'text' || (t.kind === 'word' && !/^(in|of|instanceof)$/.test(t.v)))) return k - 1
        if (t.kind === 'sign' && /^[([{]$/.test(t.v)) k = t.pair
      }
      return all.length - 1
    }
    /* gives each name that a declaration or a list of parameters makes; answers where it ends */
    function pattern(i, give) {
      var t = tok(i)
      if (t.kind === 'word') {
        t.made = true
        give(t.v)
        return i + 1
      }
      if (t.kind !== 'sign' || !/^[([{]$/.test(t.v)) return i
      for (var k = i + 1; k < t.pair; k++) {
        if (tok(k).v === ',' || tok(k).v === '...') continue
        if (t.v === '{') {
          if (tok(k).v === '[') k = tok(k).pair + 1
          else if (tok(k + 1).v === ':') all[k++].key = true
          if (tok(k).v === ':') k++
        }
        k = pattern(k, give)
        if (tok(k).v === '=') k = valueEnd(k + 1) + 1
        if (k < t.pair && tok(k).v !== ',') throw new Error('not a pattern')
      }
      return t.pair + 1
    }
    function aroundFunction(i) {
      for (var b = tok(i).up; b !== -1; b = all[b].up) if (all[b].body) return all[b].body
      return null
    }
    function aroundBlock(i) {
      var b = tok(i).up
      if (b === -1) return null
      if (!all[b].block) {
        var to = all[b].pair
        /* for (let …) holds for what it repeats too */
        if (all[b].v === '(') {
          for (to++; to < all.length - 1 && !/^[;)\\]}]$/.test(all[to].v); to++) {
            var block = all[to].v === '{'
            if (/^[([{]$/.test(all[to].v)) to = all[to].pair
            if (block && tok(to + 1).v !== 'else') break
          }
        }
        all[b].block = scope(b, to, false)
      }
      return all[b].block
    }
    function startsStatement(i) {
      var before = tok(i - 1).v === 'async' ? tok(i - 2) : tok(i - 1)
      if (before.kind === 'word') return /^(else|do)$/.test(before.v) || !ASKS.test(before.v)
      return before.kind !== 'sign' || /^([;{})\\]]|\\+\\+|--)$/.test(before.v)
    }
    function method(params, body) {
      all[body].body = scope(params, all[body].pair, true)
      pattern(params, function (name) { all[body].body.names.add(name) })
      return all[body].body
    }
    for (var s = 0; tok(s).kind === 'text'; s += tok(s + 1).v === ';' ? 2 : 1) if (/^.use strict.$/.test(all[s].v)) out.strict = true

    all.forEach(function (t, i) {
      var before = tok(i - 1)
      var after = tok(i + 1)
      if (t.kind === 'word' && (before.v === '.' || before.v === '?.' || t.made || t.key)) return
      if (/^(var|const|let)$/.test(t.v) && (after.kind === 'word' ? t.v !== 'let' || !/^(in|of|instanceof)$/.test(after.v) : /^[[{]$/.test(after.v))) {
        var where = t.v === 'var' ? aroundFunction(i) : aroundBlock(i)
        var k = i
        var isOpen = false
        do {
          var first = k + 1
          if (t.v === 'const') constants[tok(first).v] = t.from
          k = pattern(first, function (name) { declare(where, name, t.v === 'var' ? 'var' : 'let') })
          /* "var { a, b } = it" and "for (var x of all)" give a value too */
          if (tok(first).kind === 'sign' || /^(in|of)$/.test(tok(k).v)) for (var g = first; g < k; g++) all[g].filled = true
          if (tok(k).v === '=') {
            var holds = tok(k + 1)
            if (t.v === 'const' && !where && !isOpen && (/^(function|class|async)$/.test(holds.v) || tok(k + 2).v === '=>' || (holds.v === '(' && tok(holds.pair + 1).v === '=>'))) {
              isOpen = true
              out.consts.push(t.from)
            }
            k = valueEnd(k + 1) + 1
          }
        } while (tok(k).v === ',')
      } else if (t.v === 'function' && t.kind === 'word') {
        var at = after.v === '*' ? i + 2 : i + 1
        var named = tok(at).kind === 'word' ? tok(at++) : null
        if (tok(at).v !== '(' || tok(tok(at).pair + 1).v !== '{') return
        var made = method(at, tok(at).pair + 1)
        if (!named) return
        named.made = named.filled = true
        if (startsStatement(i)) declare(aroundFunction(i), named.v, t.up === -1 ? 'function' : 'var')
        else made.names.add(named.v)
      } else if (t.v === 'class' && t.kind === 'word') {
        for (var c = i + 1; c < all.length && all[c].v !== '{'; c++) if (/^[([]$/.test(all[c].v)) c = all[c].pair
        if (c >= all.length) return
        all[c].members = true
        if (after.kind !== 'word' || after.v === 'extends') return
        after.made = true
        if (startsStatement(i)) declare(aroundBlock(i), after.v, 'let')
        else scope(i, all[c].pair, false).names.add(after.v)
      } else if (t.v === 'catch' && after.v === '(') {
        var caught = scope(i + 1, tok(after.pair + 1).pair, false)
        pattern(i + 1, function (name) { caught.names.add(name) })
      } else if (t.v === '=>') {
        var params = before.v === ')' ? before.pair : i - 1
        if (after.v === '{') method(params, i + 1)
        else {
          var arrow = scope(params, valueEnd(i + 1), true)
          pattern(params, function (name) { arrow.names.add(name) })
        }
      } else if (t.v === '(' && tok(t.pair + 1).v === '{' && !tok(t.pair + 1).body && tok(t.up).v === '{' &&
        (before.v === ']' || before.kind === 'text' || (before.kind === 'word' && !/^(if|for|while|switch|with|catch|function|await)$/.test(before.v)))) {
        before.key = true
        method(i, t.pair + 1)
      }
    })

    var around = []
    all.forEach(function (t, i) {
      while (around.length && around[around.length - 1].to < i) around.pop()
      if (starts.has(i)) around = around.concat(starts.get(i).sort(function (a, b) { return b.to - a.to }))
      if (t.kind !== 'word' || t.key || RESERVED.test(t.v) || t.v[0] === '#') return
      var before = tok(i - 1)
      var after = tok(i + 1)
      var name = t.v
      if (before.v === '.' || before.v === '?.') {
        if (after.v === '=') out.gives[name] = true
        if (!/^(window|self|globalThis)$/.test(tok(i - 2).v) || tok(i - 3).v === '.') return
      } else {
        if (after.v === ':' && /^[{},;)]?$/.test(before.v) && !/^[([]$/.test(tok(t.up).v)) return
        if (tok(t.up).members && (t.line || /^([{};*]|static|get|set|async)$/.test(before.v))) return
        if (around.some(function (one) { return one.names.has(name) })) return
        if (t.made && !out.names[name]) return
        if (name === 'of' && endsValue(before) && !t.line) return
        if (name === 'async' && (after.kind === 'word' || tok(after.pair + 1).v === '=>')) return
        if (before.v === 'typeof') out.guards[name] = true
      }
      if (!t.made && name in constants && /^([+][+]|--|[^=!<>]*=)$/.test(after.v)) out.consts = out.consts.filter(function (at) { return at !== constants[name] })
      if (around.some(function (one) { return one.inside })) {
        out.later[name] = true
        if (after.v === '=') filledInside[name] = true
      } else if (after.v === '=') filledAt[name] = Math.min(valueEnd(i + 2), name in filledAt ? filledAt[name] : Infinity)
      else if (t.filled) filledAt[name] = Math.min(i, name in filledAt ? filledAt[name] : Infinity)
      else if (!t.made && out.names[name] !== 'function' && !(filledAt[name] < i)) out.early[name] = true
      if ((after.v === '.' || after.v === '?.') && !/^(window|self|globalThis)$/.test(name)) out[tok(i + 3).v === '=' ? 'puts' : 'gets'][name + '.' + tok(i + 2).v] = true
      if (out.names[name]) return
      if (after.v === '=') {
        /* "window.x = window.x || {}" goes on with what is there */
        for (var k = i + 2, end = valueEnd(i + 2); k <= end; k++) if (all[k].v === name) break
        if (k > end) out.names[name] = 'set'
      }
      if (out.names[name]) return
      out.reads[name] = true
      var next = i + 1
      var member = ''
      var path = name
      for (;;) {
        if (/^[?]?[.]$/.test(tok(next).v)) path += '.' + (member = tok(next + 1).v)
        else if (tok(next).v !== '[') break
        next = tok(next).v === '[' ? tok(next).pair + 1 : next + 2
      }
      if (tok(next).v === '(') out.calls[path] = true
      if (/^([+][+]|--)$/.test(before.v) || /^([+][+]|--)$/.test(tok(next).v) || /^([-+*%&|^]|<<|>>>?|[*][*]|&&|[|][|]|[?][?]|[/])?=$/.test(tok(next).v) ||
        (tok(next).v === '(' && /^(push|pop|shift|unshift|splice|sort|reverse|fill|set|add|delete|clear)$/.test(member))) out.writes[name] = true
    })
    for (var one in out.names) {
      if (one in filledAt) out.fills[one] = true
      /* "var c; setup(); c.fill()": the function gave it */
      if (filledInside[one]) delete out.early[one]
    }
    return out
  }
`
