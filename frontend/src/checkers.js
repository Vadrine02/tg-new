// Правила українських шашок. Клітинка: null або { c: 0 білі | 1 чорні, k: дамка }
const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]]
const at = (i, [dr, dc], n) => {
  const r = Math.floor(i / 8) + dr * n, c = (i % 8) + dc * n
  return r >= 0 && r < 8 && c >= 0 && c < 8 ? r * 8 + c : -1
}
export const initial = () => Array.from({ length: 64 }, (_, i) => {
  const r = Math.floor(i / 8)
  return (r + (i % 8)) % 2 && (r < 3 || r > 4) ? { c: r < 3 ? 1 : 0, k: false } : null
})
export function captures(b, i, dead = []) {
  const p = b[i], out = []
  for (const d of DIRS) {
    let n = 1
    if (p.k) while (at(i, d, n) >= 0 && !b[at(i, d, n)]) n++
    const x = at(i, d, n)
    if (x < 0 || !b[x] || b[x].c === p.c || dead.includes(x)) continue
    for (let m = n + 1; at(i, d, m) >= 0 && !b[at(i, d, m)]; m++) {
      out.push({ to: at(i, d, m), take: x })
      if (!p.k) break
    }
  }
  return out
}
export function steps(b, i) {
  const p = b[i], out = []
  for (const d of DIRS) {
    if (!p.k && d[0] !== (p.c ? 1 : -1)) continue
    for (let n = 1; at(i, d, n) >= 0 && !b[at(i, d, n)]; n++) {
      out.push({ to: at(i, d, n) })
      if (!p.k) break
    }
  }
  return out
}
const any = (b, c, fn) => b.some((p, i) => p?.c === c && fn(b, i).length)
export const mustTake = (b, c) => any(b, c, captures)
export const canMove = (b, c) => mustTake(b, c) || any(b, c, steps)
export function play(s, from, move) {
  const b = [...s.b]
  const p = { ...b[from] }
  if (Math.floor(move.to / 8) === (p.c ? 7 : 0)) p.k = true
  b[from] = null
  b[move.to] = p
  if (move.take === undefined) return { b, turn: 1 - s.turn, dead: [], chain: null }
  const dead = [...s.dead, move.take]
  if (captures(b, move.to, dead).length) return { b, turn: s.turn, dead, chain: move.to }
  dead.forEach((x) => { b[x] = null })
  return { b, turn: 1 - s.turn, dead: [], chain: null }
}
