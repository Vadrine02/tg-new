import { useEffect, useRef, useState } from 'react'
import WebApp from '@twa-dev/sdk'
import confetti from 'canvas-confetti'
import Wheel from './Wheel.jsx'
import Games from './Games.jsx'
import { DEFAULT_ABV, DEFAULTS, DRINKS, Picker, Volumes } from './Drinks.jsx'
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
const query = new URLSearchParams(location.search)
const devUser = query.get('user') || '1' // діє лише при DEV_MODE=1
const me = WebApp.initDataUnsafe?.user?.id || devUser
const load = (k) => { try { return JSON.parse(localStorage.getItem(`${me}:${k}`)) } catch { return null } }
const save = (k, v) => { try { localStorage.setItem(`${me}:${k}`, JSON.stringify(v)) } catch {} }

async function api(path, method = 'GET', body) {
  const headers = { 'Content-Type': 'application/json', 'X-Init-Data': WebApp.initData }
  if (!inTg) headers['X-Dev-User-Id'] = devUser
  const res = await fetch(`/api/${path}`, { method, headers, body: body && JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(typeof data.detail === 'string' ? data.detail : 'Помилка сервера'), { status: res.status })
  return data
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

function TableView({ id, back }) {
  const [data, setData] = useState(() => load(id))
  const [offline, setOffline] = useState(false)
  const [link, setLink] = useState('')
  const [wheel, setWheel] = useState(false)
  const [games, setGames] = useState(false)
  const [pick, setPickState] = useState(() => load(`drink:${id}`) || { drink: 'vodka', ml: null })
  const [sortBy, setSortBy] = useState('count')
  const [view, setView] = useState('all')
  const [grams, setGrams] = useState(false)
  const setPick = (p) => { setPickState(p); save(`drink:${id}`, p) }
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null)
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState(EMOJIS[0])
  const version = useRef(0)
  const pending = useRef(0)

  const members = data?.members || []
  const canEdit = !offline && ['owner', 'editor'].includes(data?.role)
  const receive = (d) => { setData(d); save(id, d); setOffline(false) }
  const fail = (e) => {
    if (e.status === 403) { save(id, null); return back() }
    if (!e.status) setOffline(true)
    setError(e.status ? e.message : 'Немає зв’язку. Дані можуть бути застарілими.')
  }

  useEffect(() => {
    const sync = async () => {
      const v = version.current
      try {
        const d = await api(`tables/${id}`)
        if (v === version.current && !pending.current) { receive(d); setError('') }
      } catch (e) { fail(e) }
    }
    sync()
    const timer = setInterval(sync, 3000)
    return () => clearInterval(timer)
  }, [id])

  async function request(path, method, body) {
    version.current++
    pending.current++
    try {
      const d = await api(path, method, body)
      if (pending.current === 1) receive(d)
      return true
    } catch (e) { fail(e); return false } finally { pending.current-- }
  }

  function act(action) {
    buzz(action.type === 'toast' ? 'heavy' : 'light')
    const drink = ['delta', 'toast'].includes(action.type) ? { drink_key: pick.drink, ml } : {}
    return request(`tables/${id}/action`, 'POST', { ...action, ...drink })
  }

  async function invite(role) {
    try {
      const { token } = await api(`tables/${id}/invites`, 'POST', { role })
      const url = data.bot ? `https://t.me/${data.bot}?start=inv_${token}` : `${location.origin}/?invite=${token}&user=2`
      setLink(url)
      if (inTg && data.bot) WebApp.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}`)
    } catch (e) { fail(e) }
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

  const total = members.reduce((s, m) => s + (m.total_count || 0), 0)
  const totalMl = members.reduce((s, m) => s + (m.total_ml || 0), 0)
  const stat = (m, key) => key === 'all'
    ? { count: m.total_count || 0, ml: m.total_ml || 0, pure: m.pure_alcohol_ml || 0 }
    : { count: m.drinks?.[key]?.count || 0, ml: m.drinks?.[key]?.ml || 0, pure: m.drinks?.[key]?.pure_alcohol_ml || 0 }
  const spirit = (ml) => grams ? `${(ml * 0.789).toFixed(1)} г етанолу` : `${ml.toFixed(1)} мл спирту`
  const totalPure = members.reduce((s, m) => s + (m.pure_alcohol_ml || 0), 0)
  const icon = (key) => DRINKS[key].label.split(' ')[0]
  const text = (v) => `${v.count} порц. · ${v.ml} мл`
  const volumes = data?.volumes || DEFAULTS
  const ml = pick.ml ?? volumes[pick.drink]
  const drinkLabel = `${DRINKS[pick.drink].label}, ${ml} мл`
  const ranked = [...members].sort((a, b) => stat(b, view)[sortBy] - stat(a, view)[sortBy] || a.id - b.id)
  return (
    <main className="mx-auto min-h-screen max-w-md px-4 pt-4 pb-36">
      <Snow />
      <button onClick={back} className="relative py-2 text-amber-300">← Мої столи</button>

      <header className="relative text-center">
        <h1 className="text-3xl text-amber-400" style={{ fontFamily: 'Lobster, cursive' }}>{data?.title || 'Завантаження…'}</h1>
        <p className="mt-3 text-7xl font-extrabold tabular-nums">{total}</p>
        <p className="text-slate-300">порцій разом, {(totalMl / 1000).toFixed(2).replace('.', ',')} л<br />Чистий спирт: {spirit(totalPure)}</p>
        {data?.role === 'viewer' && <p className="mt-2 text-sm text-slate-300">👀 Тільки перегляд</p>}
        {data?.role === 'owner' && (
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <button onClick={() => invite('editor')} className="rounded-xl border border-amber-400 p-3 text-amber-300">Запросити (може міняти)</button>
            <button onClick={() => invite('viewer')} className="rounded-xl border border-white/20 p-3">Запросити (тільки перегляд)</button>
          </div>
        )}
        {link && <p className="mt-2 select-all break-all text-xs text-slate-300">{link}</p>}
        {error && <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
      </header>

      <button onClick={() => setWheel(true)} disabled={!data} className="relative mt-4 h-14 w-full rounded-xl border border-amber-400 bg-[#10243d] text-lg font-extrabold text-amber-300 disabled:opacity-40">
        🎡 Хто п’є?
      </button>
      {wheel && <Wheel drinkLabel={drinkLabel} members={members} canEdit={canEdit} storageKey={`${me}:wheel:${id}`} onClose={() => setWheel(false)}
        onPlus={(memberId) => act({ type: 'delta', id: memberId, delta: 1 })} />}

      <button onClick={() => setGames(true)} disabled={!data} className="relative mt-3 h-14 w-full rounded-xl border border-amber-400 bg-[#10243d] text-lg font-extrabold text-amber-300 disabled:opacity-40">
        🎲 Ігри
      </button>
      {games && <Games net={{ api, tableId: id, userId: Number(me), drink: { drink_key: pick.drink, ml } }} drinkLabel={drinkLabel} members={members} canEdit={canEdit} storageKey={`${me}:games:${id}`} onClose={() => setGames(false)}
        onToast={toast} onPlus={(memberId) => act({ type: 'delta', id: memberId, delta: 1 })} />}

      {canEdit && <Picker pick={pick} setPick={setPick} ml={ml} />}
      <Volumes volumes={volumes} abv={data?.abv || DEFAULT_ABV} canEdit={canEdit} onSave={(body) => request(`tables/${id}/drink-volumes`, 'PATCH', body)} />
      <button onClick={() => setGrams(!grams)} className="relative mt-3 w-full rounded-lg bg-white/10 p-2 text-sm">Спирт у: {grams ? 'грамах' : 'мілілітрах'} (змінити)</button>
      <div className="relative mt-4 grid grid-cols-3 gap-2 text-sm">
        {[['count', 'Порції'], ['ml', 'Мілілітри'], ['pure', 'Чистий спирт']].map(([k, label]) => (
          <button key={k} aria-pressed={sortBy === k} onClick={() => setSortBy(k)} className={`rounded-lg p-2 ${sortBy === k ? 'bg-amber-400 text-[#0b192c]' : 'bg-white/10'}`}>{label}</button>
        ))}
      </div>

      <label className="relative mt-2 flex items-center gap-2">
        Рейтинг:
        <select value={view} onChange={(e) => setView(e.target.value)} className="h-11 flex-1 rounded-lg bg-[#10243d] px-3">
          <option value="all">Всі разом</option>
          {Object.entries(DRINKS).map(([k, d]) => <option key={k} value={k}>{d.label}</option>)}
        </select>
      </label>

      <ul className="relative mt-3 space-y-3">
        {ranked.map((m, i) => (
          <li key={m.id} className={`rounded-2xl border p-3 ${i === 0 && stat(m, view)[sortBy] ? 'border-amber-400 bg-[#1b2c3d]' : 'border-white/10 bg-[#10243d]'}`}>
            <div className="flex items-center gap-3">
              <span className="text-4xl">{m.emoji}</span>
              <span className="min-w-0 flex-1 truncate text-lg font-extrabold">
                {sortBy !== 'pure' && stat(m, view)[sortBy] > 0 && ['🥇', '🥈', '🥉'][i]} {m.name}
              </span>
              {canEdit && <button aria-label={`Видалити ${m.name}`} className="p-3 text-slate-400"
                onClick={async () => (await ask(`Видалити ${m.name}?`)) && act({ type: 'delete', id: m.id })}>
                <Trash2 size={18} />
              </button>}
            </div>
            <p className="text-sm text-slate-300">🍾 {spirit(stat(m, 'all').pure)}{view !== 'all' && ` · ${icon(view)} ${spirit(stat(m, view).pure)}`}</p>
            <p className="flex flex-wrap gap-1 text-sm">
              {Object.keys(DRINKS).filter((k) => stat(m, k).count > 0).map((k) => (
                <span key={k} className="rounded-full bg-white/10 px-2 py-1">{icon(k)} {stat(m, k).count} ({stat(m, k).ml} мл)</span>
              ))}
            </p>
            <div className="mt-2 flex items-center gap-3">
              {canEdit && <button aria-label="Мінус одна" disabled={!stat(m, pick.drink).count} onClick={() => act({ type: 'delta', id: m.id, delta: -1 })}
                className="flex h-14 w-16 items-center justify-center rounded-xl bg-white/10 disabled:opacity-30"><Minus /></button>}
              <span className="flex-1 text-center">
                <span key={stat(m, pick.drink).count} className="pop block text-lg font-extrabold tabular-nums text-amber-400">
                  {canEdit ? `${icon(pick.drink)} ${text(stat(m, pick.drink))}` : `${view === 'all' ? '' : icon(view)} ${text(stat(m, view))}`}
                </span>
                {(canEdit || view !== 'all') && <small className="block text-slate-300">Всього: {text(stat(m, 'all'))}</small>}
              </span>
              {canEdit && <button aria-label="Плюс одна чарка" onClick={(e) => plus(m, e)}
                className="flex h-14 w-24 items-center justify-center rounded-xl bg-red-600"><Plus size={30} /></button>}
            </div>
          </li>
        ))}
      </ul>
      {!members.length && <p className="mt-8 text-center text-slate-300">За столом ще порожньо. Додайте першого учасника.</p>}

      {canEdit && <div className="relative mt-4 flex gap-3">
        <button onClick={() => setModal({ add: true })} className="flex h-14 flex-1 items-center justify-center gap-2 rounded-xl border border-amber-400 text-amber-300">
          <UserPlus size={20} /> Додати учасника
        </button>
        <button disabled={!members.some((m) => stat(m, 'all').count || stat(m, 'water').count)} className="flex h-14 items-center gap-2 rounded-xl px-3 text-slate-300 disabled:opacity-30"
          onClick={async () => (await ask('Обнулити всі лічильники?')) && act({ type: 'reset' })}>
          <RotateCcw size={18} /> Скинути застілля
        </button>
      </div>}
      {data?.role === 'owner' && data.users.filter((u) => u.role !== 'owner').map((u) => (
        <div key={u.id} className="relative mt-3 flex items-center gap-2 rounded-xl bg-[#10243d] p-3">
          <span className="min-w-0 flex-1 truncate">{u.name}</span>
          <select aria-label={`Роль: ${u.name}`} value={u.role} className="rounded-lg bg-[#0b192c] p-2"
            onChange={(e) => request(`tables/${id}/users/${u.id}`, 'PATCH', { role: e.target.value })}>
            <option value="editor">може міняти</option>
            <option value="viewer">перегляд</option>
          </select>
          <button className="p-2 text-red-300" onClick={async () => (await ask(`Прибрати ${u.name} зі столу?`)) && request(`tables/${id}/users/${u.id}`, 'DELETE')}>Прибрати</button>
        </div>
      ))}
      <p className="mt-4 text-center text-sm text-slate-400">💧 Між тостами пийте воду й закушуйте</p>
      <p className="mt-2 text-center text-xs text-slate-400">Спирт розраховано орієнтовно за обсягом і міцністю. Це не показник сп’яніння й не дозволяє визначити, чи можна сідати за кермо.</p>

      {canEdit && <div className="fixed inset-x-0 bottom-0 bg-[#0b192c]/90 p-4" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
        <button onClick={toast} disabled={!members.length}
          className="mx-auto flex h-16 w-full max-w-md items-center justify-center gap-2 rounded-2xl bg-amber-400 text-xl font-extrabold text-[#0b192c] disabled:opacity-40">
          <Wine /> Тост! (+1 всім) · {ml} мл
        </button>
      </div>}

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

function Snow() {
  return Array.from({ length: 16 }, (_, i) => (
    <span key={i} className="flake" aria-hidden="true"
      style={{ left: `${(i * 37) % 100}%`, fontSize: 8 + (i % 4) * 4, animationDuration: `${9 + (i % 5) * 2}s`, animationDelay: `-${i}s` }}>❄</span>
  ))
}

export default function App() {
  const [open, setOpen] = useState(Number(query.get('table')) || null)
  const [list, setList] = useState(() => load('list') || [])
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    WebApp.ready()
    WebApp.expand()
    const token = query.get('invite')
    if (token) api(`invites/${token}/accept`, 'POST').then((r) => setOpen(r.id)).catch((e) => setError(e.message))
  }, [])

  useEffect(() => {
    if (!open) api('tables').then((l) => { setList(l); save('list', l) }).catch((e) => setError(e.message))
  }, [open])

  if (open) return <TableView key={open} id={open} back={() => setOpen(null)} />

  async function create(e) {
    e.preventDefault()
    if (!title.trim()) return
    try {
      setOpen((await api('tables', 'POST', { title: title.trim() })).id)
      setTitle('')
    } catch (err) { setError(err.message) }
  }

  return (
    <main className="mx-auto min-h-screen max-w-md px-4 pt-4">
      <Snow />
      <div className="relative">
        <h1 className="text-center text-3xl text-amber-400" style={{ fontFamily: 'Lobster, cursive' }}>Мої столи</h1>
        {error && <p role="alert" className="mt-2 text-center text-red-300">{error}</p>}
        {list.map((t) => (
          <button key={t.id} onClick={() => setOpen(t.id)} className="mt-3 flex w-full justify-between rounded-2xl bg-[#10243d] p-4 text-lg font-extrabold">
            <span className="truncate">🎄 {t.title}</span>
            <span className="text-sm text-slate-400">{{ owner: 'власник', editor: 'може міняти', viewer: 'перегляд' }[t.role]}</span>
          </button>
        ))}
        {!list.length && <p className="mt-6 text-center text-slate-300">Столів ще немає. Створіть свій або відкрийте запрошення.</p>}
        <form onSubmit={create} className="mt-6 space-y-3">
          <input value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} placeholder="Назва столу" aria-label="Назва столу" className="h-14 w-full rounded-xl bg-white/10 px-4" />
          <button className="h-14 w-full rounded-xl bg-red-600 font-extrabold">Створити стіл</button>
        </form>
      </div>
    </main>
  )
}
