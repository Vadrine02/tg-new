import { useEffect, useRef, useState } from 'react'
import WebApp from '@twa-dev/sdk'
import confetti from 'canvas-confetti'
import { Minus, Plus, Trash2, RotateCcw, UserPlus, Share2, Wine } from 'lucide-react'

const EMOJIS = ['🎅', '🤶', '🦌', '☃️', '🎄', '🍾', '🥂', '🧝', '🐧', '🎁']
const TOASTS = [
  'Будьмо! Хай новий рік буде щедрим!',
  'За мир і тих, хто нас захищає!',
  'За здоров’я, бо решту купимо!',
  'Хай збудеться все, що загадали під куранти!',
  'За друзів, з якими тепло навіть без світла!',
  'Щоб гаманець був товстий, а турботи тонкі!',
  'За рідних: тих, хто поруч, і тих, хто далеко!',
]
const inTg = !!WebApp.initData
const room = new URLSearchParams(location.search).get('room') || WebApp.initDataUnsafe?.start_param || 'local'
const KEY = `shots:${room}`
const load = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || [] } catch { return [] }
}
const save = (m) => {
  try { localStorage.setItem(KEY, JSON.stringify(m)) } catch {}
}
const sort = (m) => [...m].sort((a, b) => b.count - a.count || a.id - b.id)

// Та сама логіка, що на сервері, для режиму без бекенду
function localApply(list, a) {
  if (a.type === 'add') return [...list, { id: Date.now(), name: a.name, emoji: a.emoji, count: 0 }]
  if (a.type === 'delete') return list.filter((m) => m.id !== a.id)
  return list.map((m) => {
    if (a.type === 'reset') return { ...m, count: 0 }
    if (a.type === 'toast') return { ...m, count: m.count + 1 }
    return m.id === a.id ? { ...m, count: Math.max(0, m.count + a.delta) } : m
  })
}

async function api(body) {
  const res = await fetch(`/api/rooms/${room}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Init-Data': WebApp.initData },
    body: body && JSON.stringify(body),
  })
  if (!res.ok) throw new Error(res.status)
  return res.json()
}

const ask = (text) => new Promise((done) =>
  inTg && WebApp.isVersionAtLeast('6.2') ? WebApp.showConfirm(text, done) : done(window.confirm(text)))
const buzz = (style = 'light') => WebApp.HapticFeedback?.impactOccurred(style)

function Modal({ children, onClose }) {
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-3xl border border-amber-400/40 bg-[#10243d] p-5" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  )
}

export default function App() {
  const [members, setMembers] = useState(load)
  const [bot, setBot] = useState('')
  const [local, setLocal] = useState(false)
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null)
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState(EMOJIS[0])
  const version = useRef(0)
  const pending = useRef(0)
  const synced = useRef(false)

  const apply = (list) => { setMembers(sort(list)); save(list) }
  const receive = (data) => { synced.current = true; setBot(data.bot); setError(''); apply(data.members) }

  useEffect(() => {
    WebApp.ready()
    WebApp.expand()
    if (inTg && WebApp.isVersionAtLeast('6.1')) {
      WebApp.setHeaderColor('#0b192c')
      WebApp.setBackgroundColor('#0b192c')
    }
  }, [])

  useEffect(() => {
    if (local) return
    const sync = async () => {
      const v = version.current
      try {
        const data = await api()
        if (v === version.current && !pending.current) receive(data)
      } catch {
        // поза Telegram без сервера працюємо лише на цьому пристрої
        if (!inTg && !synced.current) setLocal(true)
        else setError('Немає зв’язку. Показуємо останні збережені дані.')
      }
    }
    sync()
    const timer = setInterval(sync, 3000)
    return () => clearInterval(timer)
  }, [local])

  async function act(action) {
    buzz(action.type === 'toast' ? 'heavy' : 'light')
    if (local) return apply(localApply(members, action))
    version.current++
    pending.current++
    try {
      const data = await api(action)
      if (pending.current === 1) receive(data)
    } catch {
      setError('Не збереглося. Перевірте зв’язок і спробуйте ще раз.')
    } finally {
      pending.current--
    }
  }

  function plus(m, e) {
    const r = e.currentTarget.getBoundingClientRect()
    confetti({ particleCount: 18, spread: 55, startVelocity: 18, scalar: 0.7,
      origin: { x: (r.x + r.width / 2) / innerWidth, y: r.y / innerHeight },
      disableForReducedMotion: true })
    act({ type: 'delta', id: m.id, delta: 1 })
  }

  function toast() {
    confetti({ particleCount: 180, spread: 100, origin: { y: 0.8 }, disableForReducedMotion: true })
    setModal({ toast: TOASTS[Math.floor(Math.random() * TOASTS.length)] })
    act({ type: 'toast' })
  }

  function add(e) {
    e.preventDefault()
    if (!name.trim()) return
    act({ type: 'add', name: name.trim(), emoji })
    setName('')
    setModal(null)
  }

  const total = members.reduce((s, m) => s + m.count, 0)
  const share = () => WebApp.openTelegramLink(
    `https://t.me/share/url?url=${encodeURIComponent(`https://t.me/${bot}?start=${room}`)}&text=${encodeURIComponent('Приєднуйся до застілля 🥂')}`)

  return (
    <main className="mx-auto min-h-screen max-w-md px-4 pt-4 pb-36">
      {Array.from({ length: 16 }, (_, i) => (
        <span key={i} className="flake" aria-hidden="true"
          style={{ left: `${(i * 37) % 100}%`, fontSize: 8 + (i % 4) * 4, animationDuration: `${9 + (i % 5) * 2}s`, animationDelay: `-${i}s` }}>❄</span>
      ))}

      <header className="relative text-center">
        <h1 className="text-3xl text-amber-400" style={{ fontFamily: 'Lobster, cursive' }}>Новорічне застілля</h1>
        <p className="mt-3 text-7xl font-extrabold tabular-nums">{total}</p>
        <p className="text-slate-300">чарок разом, приблизно {(total * 0.05).toFixed(2).replace('.', ',')} л</p>
        {bot && inTg && (
          <button onClick={share} className="mt-2 inline-flex items-center gap-2 p-2 text-amber-300">
            <Share2 size={18} /> Запросити друзів
          </button>
        )}
        {local && <p className="mt-2 text-sm text-slate-400">Дані зберігаються лише на цьому пристрої</p>}
        {error && <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
      </header>

      <ul className="relative mt-5 space-y-3">
        {members.map((m, i) => (
          <li key={m.id} className={`rounded-2xl border p-3 ${i === 0 && m.count ? 'border-amber-400 bg-[#1b2c3d]' : 'border-white/10 bg-[#10243d]'}`}>
            <div className="flex items-center gap-3">
              <span className="text-4xl">{m.emoji}</span>
              <span className="min-w-0 flex-1 truncate text-lg font-extrabold">
                {m.count > 0 && ['🥇', '🥈', '🥉'][i]} {m.name}
              </span>
              <button aria-label={`Видалити ${m.name}`} className="p-3 text-slate-400"
                onClick={async () => (await ask(`Видалити ${m.name}?`)) && act({ type: 'delete', id: m.id })}>
                <Trash2 size={18} />
              </button>
            </div>
            <div className="mt-2 flex items-center gap-3">
              <button aria-label="Мінус одна" disabled={!m.count} onClick={() => act({ type: 'delta', id: m.id, delta: -1 })}
                className="flex h-14 w-16 items-center justify-center rounded-xl bg-white/10 disabled:opacity-30"><Minus /></button>
              <span key={m.count} className="pop flex-1 text-center text-4xl font-extrabold tabular-nums text-amber-400">{m.count}</span>
              <button aria-label="Плюс одна чарка" onClick={(e) => plus(m, e)}
                className="flex h-14 w-24 items-center justify-center rounded-xl bg-red-600"><Plus size={30} /></button>
            </div>
          </li>
        ))}
      </ul>
      {!members.length && <p className="mt-8 text-center text-slate-300">За столом ще порожньо. Додайте першого учасника.</p>}

      <div className="relative mt-4 flex gap-3">
        <button onClick={() => setModal({ add: true })} className="flex h-14 flex-1 items-center justify-center gap-2 rounded-xl border border-amber-400 text-amber-300">
          <UserPlus size={20} /> Додати учасника
        </button>
        <button disabled={!total} className="flex h-14 items-center gap-2 rounded-xl px-3 text-slate-300 disabled:opacity-30"
          onClick={async () => (await ask('Обнулити всі лічильники?')) && act({ type: 'reset' })}>
          <RotateCcw size={18} /> Скинути застілля
        </button>
      </div>
      <p className="mt-4 text-center text-sm text-slate-400">💧 Між тостами пийте воду й закушуйте</p>

      <div className="fixed inset-x-0 bottom-0 bg-[#0b192c]/90 p-4" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
        <button onClick={toast} disabled={!members.length}
          className="mx-auto flex h-16 w-full max-w-md items-center justify-center gap-2 rounded-2xl bg-amber-400 text-xl font-extrabold text-[#0b192c] disabled:opacity-40">
          <Wine /> Тост! (+1 всім)
        </button>
      </div>

      {modal?.toast && (
        <Modal onClose={() => setModal(null)}>
          <p className="text-center text-2xl text-amber-300">🥂 {modal.toast}</p>
          <button onClick={() => setModal(null)} className="mt-5 h-14 w-full rounded-xl bg-red-600 font-extrabold">Будьмо!</button>
        </Modal>
      )}
      {modal?.add && (
        <Modal onClose={() => setModal(null)}>
          <form onSubmit={add}>
            <input autoFocus value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="Ім’я" aria-label="Ім’я"
              className="h-14 w-full rounded-xl bg-white/10 px-4 text-lg" />
            <div className="my-4 grid grid-cols-5 gap-2">
              {EMOJIS.map((x) => (
                <button type="button" key={x} aria-pressed={x === emoji} onClick={() => setEmoji(x)}
                  className={`h-12 rounded-xl text-2xl ${x === emoji ? 'bg-amber-400' : 'bg-white/10'}`}>{x}</button>
              ))}
            </div>
            <button className="h-14 w-full rounded-xl bg-red-600 font-extrabold">Зберегти</button>
          </form>
        </Modal>
      )}
    </main>
  )
}
