import { useEffect, useRef, useState } from 'react'
import WebApp from '@twa-dev/sdk'
import confetti from 'canvas-confetti'

const WORDS = 'мандарин ялинка олів’є шампанське салют сніговик гірлянда подарунок феєрверк куранти хлопавка бенгальський шуба ікра тост календар мороз сніжинка вечірка мішура іграшка свято північ бажання холодець кутя'.split(' ')
const TASKS = [
  'Покажи останнє фото в галереї', 'Відкрий 5-те фото згори', 'Покажи мем, який тобі скинули останнім',
  'Покажи перше фото за цей місяць', 'Останнє селфі', 'Останній скріншот екрана', 'Фото, зроблене ввечері',
  'Фото з друзями за столом', 'Будь-яке фото їжі', 'Найсмішніше збережене фото', 'Фото з тваринкою',
  'Найкрасивіший краєвид у галереї', 'Фото, де ти в дивній шапці', 'Фото з літа', 'Найстаріше селфі, яке знайдеш за 10 секунд',
  'Фото чогось святкового',
]
export const rnd = (a) => a[Math.floor(Math.random() * a.length)]
export const haptic = (fn) => { try { fn(WebApp.HapticFeedback) } catch {} }
export const notify = (type) => haptic((h) => h.notificationOccurred(type))
export const btn = 'min-h-12 w-full rounded-xl px-3 py-2 font-extrabold disabled:opacity-40 '
export const gold = btn + 'bg-amber-400 text-[#0b192c]'
const red = btn + 'bg-red-600'
export const ghost = btn + 'border border-white/20'
export const card = 'space-y-3 rounded-2xl bg-[#10243d] p-4 text-center'
export const select = 'h-12 w-full rounded-xl bg-[#0b192c] px-3'

// одне нарахування на раунд; напій і мл додає onPlus
export function PlusButton({ id, canEdit, onPlus, label, className = red, onDone }) {
  const [status, setStatus] = useState('')
  if (!canEdit) return null
  return (<>
    <button className={className} disabled={!id || status === 'busy' || status === 'done'} onClick={async () => {
      setStatus('busy')
      const ok = await onPlus(id)
      setStatus(ok ? 'done' : 'error')
      if (ok) onDone?.()
    }}>{status === 'done' ? 'Додано ✓' : label}</button>
    {status === 'error' && <p role="alert" className="text-red-300">Не збереглося. Спробуйте ще раз.</p>}
  </>)
}

export function Backwards({ members, canEdit, onPlus }) {
  const [round, setRound] = useState({ n: 0, word: rnd(WORDS) })
  const [endsAt, setEndsAt] = useState(null)
  const [left, setLeft] = useState(5000)
  const [open, setOpen] = useState(false)
  const [loser, setLoser] = useState('')
  const second = Math.ceil(left / 1000)

  useEffect(() => {
    if (!endsAt) return
    const t = setInterval(() => {
      const rest = Math.max(0, endsAt - Date.now())
      setLeft(rest)
      if (!rest) clearInterval(t)
    }, 100)
    return () => clearInterval(t)
  }, [endsAt])
  useEffect(() => { if (endsAt && second <= 3) haptic((h) => h.selectionChanged()) }, [second])

  const next = () => {
    let word = rnd(WORDS)
    while (word === round.word) word = rnd(WORDS)
    setRound({ n: round.n + 1, word }); setEndsAt(null); setLeft(5000); setOpen(false); setLoser('')
  }

  return (
    <div className={card}>
      {!endsAt ? (<>
        <p>Прочитайте слово навпаки за 5 секунд.</p>
        <button className={gold} onClick={() => setEndsAt(Date.now() + 5000)}>Старт</button>
      </>) : (<>
        <p className="break-words py-4 text-4xl font-extrabold text-amber-300">{round.word.split('').reverse().join('')}</p>
        <div role="progressbar" aria-label="Час" aria-valuenow={second} aria-valuemin="0" aria-valuemax="5" className="h-3 overflow-hidden rounded-full bg-white/10">
          <div className={`h-full ${second <= 2 ? 'bg-red-500' : 'bg-amber-400'}`} style={{ width: `${left / 50}%` }} />
        </div>
        <p>{left ? `${second} с` : '⏰ Час вийшов!'}</p>
        {open ? <p className="text-2xl font-extrabold">{round.word}</p> : <button className={ghost} onClick={() => setOpen(true)}>Показати відповідь</button>}
        {canEdit && (<>
          <select aria-label="Хто не встиг" className={select} value={loser} onChange={(e) => setLoser(e.target.value)}>
            <option value="">Хто не встиг?</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.emoji} {m.name}</option>)}
          </select>
          <PlusButton key={`${round.n}-${loser}`} id={Number(loser)} canEdit onPlus={onPlus} label="+1 цьому учаснику" />
        </>)}
        <button className={gold} onClick={next}>Наступне слово</button>
      </>)}
    </div>
  )
}

export function Photo({ members, canEdit, onPlus }) {
  const [pick, setPick] = useState(null)
  const [spinning, setSpinning] = useState(false)
  const [n, setN] = useState(0)
  const timer = useRef()
  useEffect(() => () => clearInterval(timer.current), [])

  function spin() {
    const people = [...members]
    const winner = rnd(people)
    const task = rnd(TASKS)
    let i = 0
    setSpinning(true); setN((x) => x + 1)
    timer.current = setInterval(() => {
      if (++i < 14) return setPick({ person: people[i % people.length] })
      clearInterval(timer.current)
      setPick({ person: winner, task }); setSpinning(false); notify('success')
    }, 90)
  }

  return (
    <div className={card}>
      {pick && <p className="break-words text-3xl font-extrabold">{pick.person.emoji} {pick.person.name}</p>}
      {pick?.task && (<>
        <p className="text-xl text-amber-300">📸 {pick.task}</p>
        <button className={ghost} onClick={() => setPick(null)}>✅ Показав (без штрафу)</button>
        <PlusButton key={n} id={pick.person.id} canEdit={canEdit} onPlus={onPlus} label="🍷 Не хочу показувати (+1)" />
      </>)}
      <button className={gold} disabled={spinning || !members.length} onClick={spin}>Крутити рулетку</button>
    </div>
  )
}

const draw = () => ({ value: 2 + Math.floor(Math.random() * 13), suit: rnd(['♠', '♥', '♦', '♣']) })
const face = (v) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[v] || v)

export function HiLo({ members, canEdit, onPlus }) {
  const [playerId, setPlayerId] = useState(members[0]?.id)
  const [current, setCurrent] = useState(draw)
  const [streak, setStreak] = useState(0)
  const [status, setStatus] = useState('play') // play | lost | won
  const [message, setMessage] = useState('')
  const [n, setN] = useState(0)
  const [given, setGiven] = useState(false)
  const player = members.find((m) => m.id === playerId) || members[0]
  if (!player) return <p className={card}>Додайте учасників за стіл.</p>

  const choose = (id) => { setPlayerId(id); setStreak(0); setStatus('play'); setMessage('') }
  const resume = () => { setStreak(0); setStatus('play'); setMessage('') }

  function guess(higher) {
    const next = draw()
    setCurrent(next)
    if (next.value === current.value) return setMessage('Нічия, переграємо без штрафу')
    setN(n + 1)
    if (next.value > current.value !== higher) {
      setStatus('lost'); setStreak(0); setMessage('Не вгадали!'); notify('error')
      return
    }
    setStreak(streak + 1); setMessage('Вгадали!')
    if (streak + 1 === 3) {
      setStatus('won'); setGiven(false); notify('success')
      confetti({ particleCount: 140, spread: 90, disableForReducedMotion: true })
    }
  }

  return (
    <div className={`${card} ${status === 'lost' ? '!bg-red-900' : ''}`}>
      <div className="flex gap-2">
        <select aria-label="Гравець" className={select} value={player.id} onChange={(e) => choose(Number(e.target.value))}>
          {members.map((m) => <option key={m.id} value={m.id}>{m.emoji} {m.name}</option>)}
        </select>
        <button className="shrink-0 rounded-xl border border-white/20 px-3" onClick={() => choose(members[(members.indexOf(player) + 1) % members.length].id)}>Наступний гравець</button>
      </div>
      <div className={`mx-auto flex h-40 w-28 flex-col items-center justify-center rounded-2xl bg-white text-5xl font-extrabold ${'♥♦'.includes(current.suit) ? 'text-red-600' : 'text-slate-900'}`}>
        <span>{face(current.value)}</span><span>{current.suit}</span>
      </div>
      <p aria-live="polite">{message} · streak: {streak} / 3</p>
      {status === 'play' && (
        <div className="grid grid-cols-2 gap-2">
          <button className={gold} onClick={() => guess(true)}>⬆️ Більше</button>
          <button className={gold} onClick={() => guess(false)}>⬇️ Менше</button>
        </div>
      )}
      {status === 'lost' && <PlusButton key={n} id={player.id} canEdit={canEdit} onPlus={onPlus} label={`+1 собі (${player.name})`} />}
      {status === 'won' && canEdit && (given ? <p>+1 віддано ✓</p> : (<>
        <p className="text-amber-300">Кому віддати +1?</p>
        {members.map((m) => <PlusButton key={`${n}-${m.id}`} id={m.id} canEdit onPlus={onPlus} className={ghost}
          label={`Віддати +1 → ${m.emoji} ${m.name}`} onDone={() => setGiven(true)} />)}
      </>))}
      {status !== 'play' && <button className={ghost} onClick={resume}>Грати далі</button>}
    </div>
  )
}
