import { useEffect, useState } from 'react'
import { Chess } from 'chess.js'
import { PlusButton, card, gold, ghost, select, haptic, notify } from './MoreGames.jsx'
import { initial, captures, steps, mustTake, canMove, play } from './checkers.js'

const tap = () => haptic((h) => h.impactOccurred('light'))
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]

// side: 0 — ходить першим, 1 — другим; onEnd(переможець 0 | 1 | null)
export function TicTacToe({ names, onEnd, over, net }) {
  const [own, setB] = useState(Array(9).fill(null))
  const b = net ? net.state.board : own
  const turn = b.filter((x) => x !== null).length % 2
  const line = LINES.find((l) => b[l[0]] !== null && l.every((i) => b[i] === b[l[0]]))
  function move(i) {
    const next = b.map((x, j) => (j === i ? turn : x))
    const won = LINES.some((l) => l.every((j) => next[j] === turn))
    tap()
    if (net) return net.send({ board: next }, { finished: won || next.every((x) => x !== null), draw: !won })
    setB(next)
    if (won) onEnd(turn)
    else if (next.every((x) => x !== null)) onEnd(null)
  }
  return (<>
    <p>Хід: {names[turn]} ({turn ? '⭕' : '❌'})</p>
    <div className="grid grid-cols-3 gap-2">
      {b.map((x, i) => (
        <button key={i} aria-label={`Клітинка ${i + 1}`} disabled={over || x !== null} onClick={() => move(i)}
          className={`aspect-square rounded-xl text-4xl ${line?.includes(i) ? 'bg-emerald-700' : 'bg-white/10'}`}>{x === null ? '' : x ? '⭕' : '❌'}</button>
      ))}
    </div>
  </>)
}

function Board({ cell }) {
  return (
    <div className="grid aspect-square w-full grid-cols-8 grid-rows-[repeat(8,minmax(0,1fr))] overflow-hidden rounded-lg border border-amber-400">
      {Array.from({ length: 64 }, (_, i) => {
        const { label, content, on, mark, click } = cell(i)
        return (
          <button key={i} aria-label={label} onClick={click}
            className={`relative flex items-center justify-center text-3xl leading-none !transform-none ${on ? 'bg-amber-500' : (Math.floor(i / 8) + i) % 2 ? 'bg-emerald-800' : 'bg-amber-100'}`}>
            {content}{mark && <span className="absolute h-3 w-3 rounded-full bg-red-500/80" />}
          </button>
        )
      })}
    </div>
  )
}

export function Checkers({ names, onEnd, over, net }) {
  const [own, setS] = useState(() => ({ b: initial(), turn: 0, dead: [], chain: null }))
  const s = net ? net.state : own
  const [sel, setSel] = useState(null)
  const forced = mustTake(s.b, s.turn)
  const from = s.chain ?? sel
  const legal = from === null || !s.b[from] ? [] : forced || s.chain !== null ? captures(s.b, from, s.dead) : steps(s.b, from)
  function click(i) {
    if (over) return
    const m = legal.find((x) => x.to === i)
    if (!m) { if (s.chain === null && s.b[i]?.c === s.turn) setSel(i); return }
    const next = play(s, from, m)
    setSel(null); tap()
    if (net) return net.send(next, { finished: next.chain === null && !canMove(next.b, next.turn), keep_turn: next.chain !== null })
    setS(next)
    if (next.chain === null && !canMove(next.b, next.turn)) onEnd(s.turn)
  }
  return (<>
    <p>Хід: {names[s.turn]} ({s.turn ? 'чорні' : 'білі'}){forced && ' · треба бити!'}</p>
    <Board cell={(i) => {
      const p = s.b[i]
      return { label: `${'abcdefgh'[i % 8]}${8 - Math.floor(i / 8)}`, on: i === from, mark: legal.some((x) => x.to === i), click: () => click(i),
        content: p && <span className={`flex h-4/5 w-4/5 items-center justify-center rounded-full border-2 text-lg ${p.c ? 'border-slate-500 bg-slate-900 text-amber-400' : 'border-slate-400 bg-white text-red-600'} ${s.dead.includes(i) ? 'opacity-30' : ''}`}>{p.k ? '♛' : ''}</span> }
    }} />
  </>)
}

const GLYPH = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' }
export function ChessGame({ names, onEnd, over, timed, active, net }) {
  const [own] = useState(() => new Chess())
  const game = net ? new Chess(net.state.fen) : own
  const [, setMoves] = useState(0)
  const [sel, setSel] = useState(null)
  const [promo, setPromo] = useState('q')
  const [time, setTime] = useState([180000, 180000])
  const [paused, setPaused] = useState(false)
  const turn = game.turn() === 'w' ? 0 : 1
  const legal = sel ? game.moves({ square: sel, verbose: true }) : []
  const board = game.board().flat()

  useEffect(() => {
    if (!timed || over || paused || !active) return
    let last = Date.now()
    const t = setInterval(() => {
      const now = Date.now(), spent = now - last
      last = now
      setTime((v) => v.map((x, i) => (i === turn ? Math.max(0, x - spent) : x)))
    }, 200)
    return () => clearInterval(t)
  }, [turn, over, paused, active])
  useEffect(() => { if (timed && !over && time[turn] === 0) onEnd(1 - turn) }, [time])

  function click(square) {
    if (over || paused) return
    if (!legal.some((m) => m.to === square)) return setSel(game.get(square)?.color === game.turn() ? square : null)
    game.move({ from: sel, to: square, promotion: promo })
    setSel(null); setMoves((n) => n + 1); tap()
    if (net) return net.send({ fen: game.fen() }, { finished: game.isGameOver(), draw: !game.isCheckmate() })
    if (game.isCheckmate()) onEnd(turn)
    else if (game.isDraw()) onEnd(null)
  }
  const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, '0')}`
  return (<>
    <p>Хід: {names[turn]} ({turn ? 'чорні' : 'білі'}){game.inCheck() && ' · шах!'}</p>
    {timed && <div className="flex items-center justify-between tabular-nums"><span>⬜ {clock(time[0])}</span>
      <button className="rounded-lg border border-white/20 px-3 py-1" onClick={() => setPaused(!paused)}>{paused ? 'Далі' : 'Пауза'}</button>
      <span>⬛ {clock(time[1])}</span></div>}
    <Board cell={(i) => {
      const square = 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8)), p = board[i]
      return { label: square, on: square === sel, mark: legal.some((m) => m.to === square), click: () => click(square),
        content: p && <span style={{ color: p.color === 'w' ? '#fff' : '#111', textShadow: p.color === 'w' ? '0 0 3px #000' : '0 0 2px #fff' }}>{GLYPH[p.type] + '\uFE0E'}</span> }
    }} />
    <label className="flex items-center gap-2 text-sm">Перетворення пішака:
      <select className={select} value={promo} onChange={(e) => setPromo(e.target.value)}>
        <option value="q">Ферзь</option><option value="r">Тура</option><option value="b">Слон</option><option value="n">Кінь</option>
      </select>
    </label>
  </>)
}

const TYPES = { ttt: TicTacToe, checkers: Checkers, chess: ChessGame }
export function Duel({ type, members, canEdit, onPlus, active }) {
  const [ids, setIds] = useState(['', ''])
  const [match, setMatch] = useState(null)
  const [result, setResult] = useState(null)
  const [show, setShow] = useState(false)
  const [timed, setTimed] = useState(false)
  const Game = TYPES[type]
  const person = (id) => members.find((m) => m.id === Number(id))
  const begin = (players) => {
    setResult(null)
    setMatch((old) => ({ n: (old?.n || 0) + 1, players: players.map(({ id, name }) => ({ id, name })) }))
  }
  const end = (winner) => { setResult({ winner }); setShow(true); notify(winner === null ? 'warning' : 'success') }

  if (!match) return (
    <div className={card}>
      {[0, 1].map((n) => (
        <select key={n} aria-label={`Гравець ${n + 1}`} className={select} value={ids[n]} onChange={(e) => setIds(ids.map((x, i) => (i === n ? e.target.value : x)))}>
          <option value="">Гравець {n + 1}</option>
          {members.filter((m) => String(m.id) !== ids[1 - n]).map((m) => <option key={m.id} value={m.id}>{m.emoji} {m.name}</option>)}
        </select>
      ))}
      {type === 'chess' && <label className="flex justify-center gap-2"><input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} /> Бліц, 3 хв на гравця</label>}
      {members.length < 2 && <p>Потрібно щонайменше двоє за столом.</p>}
      <button className={gold} disabled={!person(ids[0]) || !person(ids[1])} onClick={() => begin(ids.map(person))}>Почати партію</button>
    </div>
  )

  const names = match.players.map((p) => p.name)
  const loser = result && result.winner !== null ? match.players[1 - result.winner] : null
  return (
    <div className={card}>
      <Game key={match.n} names={names} onEnd={end} over={!!result} timed={timed} active={active} />
      {result ? <button className={gold} onClick={() => setShow(true)}>Результат</button> : (
        <div className="grid grid-cols-2 gap-2">
          <button className={ghost} onClick={() => end(null)}>🤝 Нічия</button>
          <button className={ghost} onClick={() => setMatch(null)}>Скасувати партію</button>
        </div>
      )}
      {result && (
        <div role="dialog" aria-label="Результат" hidden={!show} className="fixed inset-0 z-30 overflow-y-auto bg-black/80 p-4 pt-24">
          <div className={card + ' mx-auto max-w-sm'}>
            <p className="text-2xl font-extrabold text-amber-300">{loser ? `🏆 Переміг(ла) ${names[result.winner]}` : '🤝 Нічия'}</p>
            {loser && <PlusButton key={match.n} id={loser.id} canEdit={canEdit} onPlus={onPlus} label={`+1 переможеному (${loser.name})`} />}
            <button className={gold} onClick={() => begin([...match.players].reverse())}>Реванш</button>
            <button className={ghost} onClick={() => { setResult(null); setMatch(null) }}>Нові гравці</button>
            <button className={ghost} onClick={() => setShow(false)}>Подивитися дошку</button>
          </div>
        </div>
      )}
    </div>
  )
}
