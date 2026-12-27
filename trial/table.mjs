/* One line per file from what play.sh kept. Exit 0 only if usageCapture is red before and every file green after. */
import { readFileSync, writeFileSync } from 'node:fs'
const [out, all, local] = process.argv.slice(2)
const { testResults } = JSON.parse(readFileSync(`${out}/run.json`, 'utf8'))
const read = (pass) => {
  const prefix = { before4: 'strangerBefore4-', before6: 'strangerBefore6-', after: '' }[pass]
  const heard = readFileSync(`${out}/${pass}.stranger`, 'utf8').split('\n')
  return (name) => {
    const isFile = (path) => path.split('/').at(-1) === `${prefix}${name}.test.ts`
    const file = testResults.find((one) => isFile(one.name))
    const tests = file?.assertionResults ?? []
    const count = (status) => tests.filter((one) => one.status === status).length
    const lines = heard.filter((line) => line && isFile(line.split(': ')[1]))
    const has = (word) => lines.filter((line) => line.includes(word)).length
    return {
      green: file?.status === 'passed' && count('passed') > 0 && count('failed') === 0,
      tests: file ? `${count('passed')} passed, ${tests.length - count('passed')} not` : 'did not run',
      taken: has(' taken,'),
      refused: has(' refused by'),
      answered: has(': answered '),
    }
  }
}
const [before4, before6, after] = ['before4', 'before6', 'after'].map(read)
const rows = []
let good = true
for (const name of all.split(' ')) {
  const [was, is] = [before4(name), after(name)]
  const calls = `the stranger got ${was.answered} calls`
  let first = was.green ? 'green' : 'red'
  let why = `127.0.0.1 taken beside it, ${calls}`
  let second = '-'
  if (local.split(' ').includes(name)) {
    const six = before6(name)
    second = `${six.green ? 'green' : 'red'} (${six.tests})`
    if (was.green)
      why = `green with the stranger on 127.0.0.1 because it calls "localhost", ::1 first on a Mac: ${calls} there, ${six.answered} on ::1`
  } else if (was.green) why = was.taken ? calls : `the system refused the stranger ${was.refused} times`
  if (!is.green || (name === 'usageCapture' && was.green)) good = false
  rows.push([name, `${first} (${was.tests})`, second, `${is.green ? 'green' : 'RED'} (${is.tests})`, `${why}. After: refused on 127.0.0.1 ${is.refused} times, ${is.answered} calls to the stranger`])
}
for (const [name, was, six, is, why] of rows)
  console.log(`${name}: before ${was}${six === '-' ? '' : `, before with ::1 ${six}`}, after ${is}. ${why}`)
console.log(good ? 'all right' : 'something is wrong')
const table = [
  ['File', 'Before, stranger on 127.0.0.1', 'Before, stranger on ::1', 'After, stranger on both', 'Why'],
  ['---', '---', '---', '---', '---'],
  ...rows,
]
writeFileSync(`${out}/result.md`, `${table.map((row) => `| ${row.join(' | ')} |`).join('\n')}\n\n${good ? 'all right' : 'something is wrong'}\n`)
process.exit(good ? 0 : 1)
