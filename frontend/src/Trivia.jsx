import { useEffect, useState } from 'react'
import { card, gold, ghost, select, notify, haptic } from './MoreGames.jsx'

export function Estimate({ names, over, net: { state, me, move } }) {
  const [value, setValue] = useState('')
  if (!state.question) return <p>Питання з’явиться, коли приєднається суперник.</p>
  return (<>
    <p className="text-xl font-extrabold">{state.question}</p>
    {state.answer !== undefined ? (<>
      <p className="text-3xl text-amber-300">Правильно: {state.answer}</p>
      {state.guesses.map((g, i) => <p key={i}>{names[i]}: {g} (відхилення {Math.round(Math.abs(g - state.answer) * 100) / 100})</p>)}
    </>) : state.submitted[me] ? <p>Відповідь зафіксовано, чекаємо суперника…</p> : (
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (value !== '') move({ action: 'submit_guess', guess: Number(value) }) }}>
        <input type="number" step="any" inputMode="decimal" aria-label="Ваше число" className={select} value={value} onChange={(e) => setValue(e.target.value)} />
        <button className={gold} disabled={over || value === ''}>Зафіксувати відповідь</button>
      </form>
    )}
  </>)
}

export function Potato({ names, over, net: { state, me, done, move } }) {
  useEffect(() => { if (state.exploded) notify('error') }, [state.exploded])
  useEffect(() => {
    if (over || done) return
    const t = setInterval(() => haptic((h) => h.impactOccurred('light')), 900)
    return () => clearInterval(t)
  }, [over, done])
  if (state.exploded) return <p className="rounded-xl bg-red-700 py-8 text-4xl font-extrabold">💥 БУМ!</p>
  if (done) return null
  if (!state.question) return <p>Бомба запалиться, коли приєднається суперник.</p>
  return (<>
    <p className={`py-4 text-7xl ${over ? 'opacity-20' : 'animate-pulse'}`}>🧨</p>
    <p className="text-xl font-extrabold">{state.question}</p>
    <button className={gold + (over ? '' : ' animate-pulse')} disabled={over} onClick={() => move({ action: 'pass' })}>Передати хід!</button>
  </>)
}

export function Myth({ members, canEdit, net: { api, tableId, drink } }) {
  const [g, setG] = useState(null)
  const [picked, setPicked] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const base = `tables/${tableId}`
  const send = (body) => api(`${base}/party/myth`, 'POST', body).then((d) => { setG(d); setError('') }).catch((e) => setError(e.message))
  const done = g?.status === 'finished'
  useEffect(() => {
    if (done) return
    send({})
    const t = setInterval(() => send({}), 1500)
    return () => clearInterval(t)
  }, [done])
  if (!g) return <p className={card}>{error || 'Завантаження…'}</p>
  const chosen = picked ?? (done ? members.filter((m) => g.wrong.includes(m.name)).map((m) => m.id) : [])
  async function punish() {
    setBusy(true)
    try { await api(`${base}/games/${g.id}/penalty`, 'POST', { member_ids: chosen, ...drink }); setG({ ...g, awarded: true }) }
    catch (e) { setError(e.message) }
    setBusy(false)
  }
  return (
    <div className={card}>
      <p className="text-xl font-extrabold">{g.q}</p>
      {!done ? (<>
        <div className="grid grid-cols-2 gap-2">
          {[[1, '✅ Правда'], [0, '❌ Фейк']].map(([v, label]) => <button key={v} className={g.vote === v ? gold : ghost} onClick={() => send({ action: 'vote', target: v })}>{label}</button>)}
        </div>
        <p className="text-sm">Проголосувало: {g.voted}</p>
        {canEdit && <button className={ghost} disabled={!g.voted} onClick={() => send({ action: 'reveal' })}>Показати результат</button>}
      </>) : (<>
        <p className="text-2xl text-amber-300">{g.answer ? '✅ Правда' : '❌ Фейк'}</p>
        <p>{g.why}</p>
        <p>Помилилися: {g.wrong.join(', ') || 'ніхто'}</p>
        <p>Вгадали: {g.right.join(', ') || 'ніхто'}</p>
        {canEdit && g.wrong.length > 0 && !g.awarded && (<>
          <p className="text-sm">Кому нарахувати (за столом):</p>
          {members.map((m) => <label key={m.id} className="flex gap-2"><input type="checkbox" checked={chosen.includes(m.id)}
            onChange={() => setPicked(chosen.includes(m.id) ? chosen.filter((x) => x !== m.id) : [...chosen, m.id])} />{m.name}</label>)}
          <button className={gold} disabled={busy || !chosen.length} onClick={punish}>+1 тим, хто помилився</button>
        </>)}
        {g.awarded && <p>+1 за раунд нараховано ✓</p>}
        <button className={ghost} onClick={() => { setPicked(null); send({ action: 'new' }) }}>Наступний раунд</button>
      </>)}
      {error && <p role="alert" className="text-red-300">{error}</p>}
    </div>
  )
}
