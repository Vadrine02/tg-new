import { useEffect, useState } from 'react'
import confetti from 'canvas-confetti'
import { PlusButton, card, gold, ghost, select, haptic, notify } from './MoreGames.jsx'

const HANDS = { rock: '✊', paper: '✋', scissors: '✌️' }

export function Rps({ names, over, net: { state, me, play } }) {
  return (<>
    <p className="text-xl font-extrabold">{names[0]} {state.score[0]} : {state.score[1]} {names[1]}</p>
    {state.last && <p className="text-3xl">{HANDS[state.last[0]]} проти {HANDS[state.last[1]]}</p>}
    <div className="grid grid-cols-3 gap-2">
      {Object.entries(HANDS).map(([k, v]) => <button key={k} aria-label={k} className={ghost + ' text-4xl'} disabled={over || state.picked[me]} onClick={() => play(k)}>{v}</button>)}
    </div>
    {state.picked[me] && <p>Вибір зроблено, чекаємо суперника…</p>}
  </>)
}

export function Revolver({ over, net: { state, done, play } }) {
  const [spin, setSpin] = useState(false)
  useEffect(() => { if (done) notify('error') }, [done])
  return (<>
    <p className={`rounded-xl py-6 text-6xl ${done ? 'bg-red-700' : ''}`}><span className={`inline-block ${spin ? 'animate-spin' : ''}`}>{done ? '💥' : '🔫'}</span></p>
    <p>{done ? 'БУМ!' : state.shots ? `Клац! Пронесло (${state.shots} з 6)` : 'Шість слотів, один патрон'}</p>
    {!done && <button className={gold} disabled={over || spin} onClick={() => {
      setSpin(true); haptic((h) => h.impactOccurred('medium'))
      setTimeout(() => { setSpin(false); play('') }, 800)
    }}>Крутнути барабан і натиснути</button>}
  </>)
}

export function MathRace({ over, net: { state, play } }) {
  if (!state.options) return <p>Приклад з’явиться, коли приєднається суперник.</p>
  return (<>
    <p className="text-4xl font-extrabold">{state.text}</p>
    <div className="grid grid-cols-2 gap-2">
      {state.options.map((x) => <button key={x} className={x === state.answer ? gold : ghost} disabled={over} onClick={() => play(String(x))}>{x}</button>)}
    </div>
  </>)
}

export function Party({ kind, members, canEdit, net: { api, tableId, drink } }) {
  const [g, setG] = useState(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now())
  const send = (body) => api(`tables/${tableId}/party/${kind}`, 'POST', body)
    .then((d) => { setG(d); setError('') }).catch((e) => setError(e.message))
  useEffect(() => {
    send({})
    const t = setInterval(() => { setNow(Date.now()); send({}) }, 1500)
    return () => clearInterval(t)
  }, [])
  if (!g) return <p className={card}>{error || 'Завантаження…'}</p>
  const done = g.status === 'finished'
  const left = Math.max(0, g.endsAt - Math.floor(now / 1000))
  const award = (id) => api(`tables/${tableId}/games/${g.id}/award`, 'POST', { member_id: id, ...drink })
    .then(() => true).catch((e) => { setError(e.message); return false })
  return (
    <div className={card}>
      {kind === 'vote' ? <p className="text-xl font-extrabold">{g.q}</p> : (<>
        {g.cards && <p className="text-lg">💼 {g.cards[0]}<br />✨ {g.cards[1]}</p>}
        <p className="text-3xl tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</p>
        <p>Кого НЕ беремо в 2027?</p>
      </>)}
      {!done && members.map((m) => <button key={m.id} className={g.vote === m.id ? gold : ghost} onClick={() => send({ action: 'vote', target: m.id })}>{m.emoji} {m.name}</button>)}
      <p className="text-sm text-slate-300">Проголосувало: {g.voted}</p>
      {!done && <button className={ghost} disabled={!g.voted} onClick={() => send({ action: 'reveal' })}>Показати результат</button>}
      {done && members.filter((m) => g.leaders.includes(m.id)).map((m) => (<div key={`${g.id}-${m.id}`} className="space-y-2">
        <p className="text-2xl font-extrabold text-amber-300">{m.emoji} {m.name}</p>
        {g.awarded ? <p>+1 за цей раунд нараховано ✓</p> : <PlusButton id={m.id} canEdit={canEdit} onPlus={award} label="+1 цьому учаснику" />}
      </div>))}
      {done && <button className={gold} onClick={() => send({ action: 'new' })}>Новий раунд</button>}
      {error && <p role="alert" className="text-red-300">{error}</p>}
    </div>
  )
}

const newCode = () => [...'0123456789'].sort(() => Math.random() - 0.5).slice(0, 4).join('')
export function Safe({ members, canEdit, onPlus }) {
  const [code, setCode] = useState(newCode)
  const [guess, setGuess] = useState('')
  const [log, setLog] = useState([])
  const [winner, setWinner] = useState('')
  const won = log[0]?.value === code
  const player = members.length ? members[log.length % members.length] : null
  function submit(e) {
    e.preventDefault()
    if (guess.length !== 4) return
    setLog([{ value: guess, who: player?.name }, ...log]); setGuess(''); haptic((h) => h.impactOccurred('light'))
    if (guess === code) { setWinner(player?.id || ''); confetti({ disableForReducedMotion: true }) }
  }
  return (
    <div className={card}>
      <p>Код із 4 різних цифр. {!won && player && `Хід: ${player.name}`}</p>
      {!won && <form onSubmit={submit} className="space-y-2">
        <input inputMode="numeric" aria-label="Ваш код" className={select + ' text-center text-2xl'} value={guess} onChange={(e) => setGuess(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        <button className={gold} disabled={guess.length !== 4}>Перевірити</button>
      </form>}
      {won && (<>
        <p className="text-2xl">🎉 Сейф відкрито!</p>
        {canEdit && <select aria-label="Кому віддати +1" className={select} value={winner} onChange={(e) => setWinner(Number(e.target.value))}>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>}
        <PlusButton key={`${code}-${winner}`} id={winner} canEdit={canEdit} onPlus={onPlus} label="Віддати +1" />
        <button className={ghost} onClick={() => { setCode(newCode()); setLog([]) }}>Новий код</button>
      </>)}
      {log.map((row, i) => (
        <div key={log.length - i} className="flex items-center justify-center gap-2">
          {[...row.value].map((d, j) => <span key={j} className={`w-10 rounded-lg py-2 text-xl ${code[j] === d ? 'bg-emerald-600' : code.includes(d) ? 'bg-amber-500' : 'bg-slate-600'}`}>{d}</span>)}
          <small>{row.who}</small>
        </div>
      ))}
    </div>
  )
}

export function Coin({ members, canEdit, onPlus }) {
  const [flip, setFlip] = useState({ n: 0, turns: 0, busy: false })
  const [id, setId] = useState('')
  const heads = flip.turns % 360 === 0
  function toss() {
    const half = 10 + (Math.random() < 0.5 ? 0 : 1)
    setFlip({ n: flip.n + 1, turns: flip.turns + half * 180, busy: true })
    setTimeout(() => { setFlip((f) => ({ ...f, busy: false })); notify('success') }, 1100)
  }
  return (
    <div className={card}>
      <div className="mx-auto flex h-36 w-36 items-center justify-center rounded-full border-8 border-amber-600 bg-amber-400 text-6xl" style={{ transform: `rotateY(${flip.turns}deg)`, transition: 'transform 1.1s ease-out' }}>{heads ? '🦅' : '🪙'}</div>
      <p className="text-2xl font-extrabold">{flip.busy ? '…' : flip.n ? (heads ? 'Орел' : 'Решка') : 'Підкиньте монету'}</p>
      <button className={gold} disabled={flip.busy} onClick={toss}>Підкинути</button>
      {canEdit && <select aria-label="Кому +1" className={select} value={id} onChange={(e) => setId(e.target.value)}>
        <option value="">Кому +1?</option>
        {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>}
      <PlusButton key={`${flip.n}-${id}`} id={Number(id)} canEdit={canEdit} onPlus={onPlus} label="+1" />
    </div>
  )
}
