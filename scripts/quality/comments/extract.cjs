// The TypeScript side of comments.py: reads paths from stdin and writes one JSON line per file.
// Offsets are code points, so that Python slices the same text.
const fs = require("node:fs")
const path = require("node:path")

const root = path.resolve(__dirname, "../../..")
let ts
try {
  ts = require(require.resolve("typescript", { paths: [root] }))
} catch {
  process.stderr.write(
    "typescript is not in node_modules: run `just install`\n",
  )
  process.exit(3)
}

const strip = process.argv.includes("--strip")
const K = ts.SyntaxKind
const BREAK_AFTER = new Set([
  K.ReturnKeyword,
  K.ThrowKeyword,
  K.BreakKeyword,
  K.ContinueKeyword,
  K.YieldKeyword,
])
const BREAK_BEFORE = new Set([
  K.PlusPlusToken,
  K.MinusMinusToken,
  K.EqualsGreaterThanToken,
])
const LINE_BREAK = "\u0002"

function codePoints(text) {
  if (!/[\uD800-\uDFFF]/.test(text)) return (i) => i
  const map = new Uint32Array(text.length + 1)
  let cp = 0
  for (let i = 0; i < text.length; i++) {
    map[i] = cp
    const c = text.charCodeAt(i)
    if (!(c >= 0xd800 && c <= 0xdbff)) cp++
  }
  map[text.length] = cp
  return (i) => map[i]
}

function scriptKind(file) {
  if (/\.(tsx|jsx)$/.test(file)) return ts.ScriptKind.TSX
  if (/\.[cm]?ts$/.test(file)) return ts.ScriptKind.TS
  return ts.ScriptKind.JS
}

function leaves(sf, visit) {
  const walk = (n) => {
    if (n.kind >= K.FirstJSDocNode && n.kind <= K.LastJSDocNode) return
    if (n.kind === K.JsxExpression && !n.expression && strip) return
    const kids = n.getChildren(sf)
    if (kids.length === 0) visit(n)
    else kids.forEach(walk)
  }
  walk(sf)
}

// The text React renders: the rules of Babel's cleanJSXElementLiteralChild.
function jsxText(raw) {
  const lines = raw.split(/\r\n|\n|\r/)
  let last = 0
  lines.forEach((line, i) => {
    if (/[^ \t]/.test(line)) last = i
  })
  let out = ""
  lines.forEach((line, i) => {
    let t = line.replace(/\t/g, " ")
    if (i > 0) t = t.replace(/^ +/, "")
    if (i < lines.length - 1) t = t.replace(/ +$/, "")
    if (t) out += i === last ? t : `${t} `
  })
  return out
}

function code(sf, text) {
  const out = []
  let prev
  leaves(sf, (n) => {
    if (n.kind === K.EndOfFileToken) return
    if (n.kind === K.JsxText) {
      const t = jsxText(text.slice(n.pos, n.end))
      if (prev?.kind === K.JsxText) out[out.length - 1] += t
      else out.push(t)
    } else {
      const start = n.getStart(sf)
      const broken =
        prev && /[\n\r\u2028\u2029]/.test(text.slice(prev.end, start))
      if (broken && (BREAK_AFTER.has(prev.kind) || BREAK_BEFORE.has(n.kind)))
        out.push(LINE_BREAK)
      out.push(n.getText(sf))
    }
    prev = n
  })
  return out.filter(Boolean).join("\u0001")
}

for (const file of fs.readFileSync(0, "utf8").split("\n").filter(Boolean)) {
  const text = fs.readFileSync(path.resolve(root, file), "utf8")
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    false,
    scriptKind(file),
  )
  if (strip) {
    process.stdout.write(`${JSON.stringify({ file, code: code(sf, text) })}\n`)
    continue
  }
  const seen = new Map()
  const add = (ranges) => {
    for (const r of ranges ?? []) if (!seen.has(r.pos)) seen.set(r.pos, r)
  }
  const screen = []
  leaves(sf, (n) => {
    if (n.kind === K.JsxText) screen.push(n)
    else add(ts.getLeadingCommentRanges(text, n.pos))
    add(ts.getTrailingCommentRanges(text, n.end))
  })
  const onScreen = (r) => screen.some((n) => r.pos >= n.pos && r.pos < n.end)
  const cp = codePoints(text)
  const comments = [...seen.values()]
    .filter((r) => !onScreen(r))
    .sort((a, b) => a.pos - b.pos)
    .map((r) => [cp(r.pos), cp(r.end)])
  process.stdout.write(`${JSON.stringify({ file, comments })}\n`)
}
