import { useEffect, useState } from 'react'
import { ghost, haptic, notify } from './MoreGames.jsx'

export function ClickDuel({ over, net: { state, done, move, api, path, put } }) {
  const [go, setGo] = useState(state.phase === 'go')
  useEffect(() => { if (state.phase === 'go') setGo(true) }, [state.phase])
  useEffect(() => {
    if (over || done || go) return
    let alive = true
    api(`${path}/signal`).then((g) => { if (alive) { put(g); if (g.state.phase === 'go') setGo(true) } }).catch(() => {})
    return () => { alive = false }
  }, [over, done, go])
  useEffect(() => { if (go && !done) haptic((h) => h.impactOccurred('heavy')) }, [go])
  if (done) return <p className="text-2xl font-extrabold">{state.reason === 'false_start' ? 'Фальстарт!' : state.reaction_ms != null ? `Реакція: ${state.reaction_ms} мс` : 'Дуель скасовано'}</p>
  if (state.phase !== 'go' && over) return <p>Зона з’явиться, коли приєднається суперник.</p>
  return (
    <button disabled={over} onPointerDown={() => move({ action: 'tap' })} onClick={(e) => e.detail === 0 && move({ action: 'tap' })}
      className={`h-72 w-full rounded-2xl text-5xl font-extrabold !transform-none ${go ? 'bg-emerald-500' : 'bg-red-700'}`}>{go ? 'ТИСНИ!' : 'ЧЕКАЙ…'}</button>
  )
}

export function Jenga({ names, over, net: { state, done, move } }) {
  useEffect(() => { if (state.fell) notify('error') }, [state.fell])
  const shaky = state.stability !== 'стійка'
  return (<>
    <p>Хід {Math.min(state.turns + 1, 10)} / 10 · вежа {state.fell ? 'впала' : state.stability}</p>
    <p className="text-sm">{names[0]}: {state.scores[0]} · {names[1]}: {state.scores[1]}</p>
    {state.fell ? <p className="rounded-xl bg-red-700 py-8 text-3xl font-extrabold">💥 Вежа впала!</p> : (
      <div aria-hidden="true" className={`mx-auto flex w-32 flex-col-reverse gap-1 ${state.stability === 'на межі' ? 'animate-pulse' : ''}`}
        style={{ transform: `rotate(${state.stability === 'на межі' ? 6 : shaky ? 3 : 0}deg)`, transformOrigin: 'bottom' }}>
        {Array.from({ length: 10 }, (_, i) => <div key={i} className={`grid h-4 grid-cols-3 gap-0.5 ${i < 10 - state.turns ? '' : 'opacity-60'}`}>
          {[0, 1, 2].map((j) => <span key={j} className={`rounded-sm bg-amber-600 ${i < state.turns && j === i % 3 ? 'invisible' : ''}`} />)}
        </div>)}
      </div>
    )}
    {!done && [['safe', '🟢 Безпечний (+1)'], ['risky', '🟡 Ризиковий (+2)'], ['fragile', '🔴 Крихкий (+3)']].map(([k, label]) => (
      <button key={k} className={ghost} disabled={over} onClick={() => move({ action: 'pull_block', block_type: k })}>{label}</button>
    ))}
  </>)
}

export function FastSort({ over, net: { state, done, move } }) {
  const [picked, setPicked] = useState([])
  const [wrong, setWrong] = useState(false)
  if (!state.numbers) return <p>Числа з’являться, коли приєднається суперник.</p>
  const sorted = [...state.numbers].sort((a, b) => a - b)
  function tap(n) {
    if (n !== sorted[picked.length]) {
      setPicked([]); setWrong(true); notify('error')
      return setTimeout(() => setWrong(false), 300)
    }
    const next = [...picked, n]
    setPicked(next); haptic((h) => h.impactOccurred('light'))
    if (next.length === sorted.length) move({ action: 'submit_sorted', numbers: next })
  }
  return (<>
    <p>Від найменшого. Зібрано: {picked.length} / {sorted.length}</p>
    <div className={`grid grid-cols-2 gap-2 rounded-xl p-2 ${wrong ? 'bg-red-700' : ''}`}>
      {state.numbers.map((n) => <button key={n} disabled={over || done || picked.includes(n)} onClick={() => tap(n)}
        className={`h-20 rounded-xl text-3xl font-extrabold ${picked.includes(n) ? 'bg-emerald-700' : 'bg-amber-400 text-[#0b192c]'}`}>{n}</button>)}
    </div>
    {!done && picked.length === sorted.length && <button className={ghost} disabled={over} onClick={() => move({ action: 'submit_sorted', numbers: picked })}>Надіслати ще раз</button>}
  </>)
}
