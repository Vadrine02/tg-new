import { useEffect, useRef, useState } from 'react'
import WebApp from '@twa-dev/sdk'
import confetti from 'canvas-confetti'
import { Volume2, VolumeX, X } from 'lucide-react'

const TASKS = [
  'Скажи тост за наступний рік', 'Зроби ковток води або шот', 'Вгадай пісню за 5 секунд',
  'Зроби комплімент сусіду праворуч', 'Зобрази Діда Мороза без слів', 'Назви 3 новорічні фільми за 10 секунд',
  'Розкажи найкращу подію свого року', 'Заспівай рядок щедрівки',
]
const COLORS = ['#065f46', '#9f1239', '#b45309']
const DURATION = 3600
const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback } catch { return fallback } }
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }
const haptic = (fn) => { try { fn(WebApp.HapticFeedback) } catch {} }
// точка на колі: кут у градусах за годинниковою стрілкою від верху
const point = (deg, r) => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)]

export default function Wheel({ members, canEdit, onPlus, onClose, storageKey, drinkLabel }) {
  const sorted = () => [...members].sort((a, b) => a.id - b.id) // порядок не залежить від рахунку
  const [frozen, setFrozen] = useState(null) // склад фіксується на час оберту й результату
  const [result, setResult] = useState(null)
  const [spinning, setSpinning] = useState(false)
  const [added, setAdded] = useState('')
  const [sound, setSound] = useState(() => read('wheel-sound', true))
  const [history, setHistory] = useState(() => read(storageKey, []))
  const wheel = useRef(null)
  const angle = useRef(0)
  const frame = useRef(0)
  const audio = useRef(null)
  const soundOn = useRef(sound)
  soundOn.current = sound
  const list = frozen || sorted()
  const step = 360 / list.length

  useEffect(() => () => { cancelAnimationFrame(frame.current); audio.current?.close() }, [])

  function click() {
    const ctx = audio.current
    if (!ctx || !soundOn.current) return
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = 900
    gain.gain.setValueAtTime(0.08, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04)
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.05)
  }

  function spin() {
    const people = sorted()
    if (spinning || people.length < 2) return
    try {
      audio.current ||= new (window.AudioContext || window.webkitAudioContext)()
      audio.current.resume()
    } catch {}
    const size = 360 / people.length
    const index = Math.floor(Math.random() * people.length)
    const target = (360 - (index + 0.15 + Math.random() * 0.7) * size) % 360
    const from = angle.current
    const distance = 5 * 360 + ((target - (from % 360) + 360) % 360)
    setFrozen(people); setResult(null); setAdded(''); setSpinning(true)
    let start, last = -1, lastTick = 0
    const run = (now) => {
      start ??= now
      const t = Math.min(1, (now - start) / DURATION)
      angle.current = from + distance * (1 - (1 - t) ** 3)
      wheel.current.setAttribute('transform', `rotate(${angle.current})`)
      const segment = Math.floor(angle.current / size)
      if (segment !== last && now - lastTick > 60) {
        last = segment; lastTick = now
        click()
        haptic((h) => h.selectionChanged())
      }
      if (t < 1) { frame.current = requestAnimationFrame(run); return }
      const winner = people[index]
      setSpinning(false)
      setResult({ ...winner, task: TASKS[Math.floor(Math.random() * TASKS.length)] })
      setHistory((old) => {
        const next = [{ name: winner.name, emoji: winner.emoji }, ...old].slice(0, 5)
        write(storageKey, next)
        return next
      })
      haptic((h) => h.notificationOccurred('success'))
      confetti({ particleCount: 140, spread: 90, origin: { y: 0.6 }, disableForReducedMotion: true })
    }
    frame.current = requestAnimationFrame(run)
  }

  async function plus() {
    setAdded('saving')
    setAdded((await onPlus(result.id)) ? 'done' : 'error')
  }

  const again = () => { setResult(null); setFrozen(null) }
  const exists = result && members.some((m) => m.id === result.id)

  return (
    <div role="dialog" aria-modal="true" aria-label="Хто п’є?" className="fixed inset-0 z-20 overflow-y-auto bg-[#0b192c]/95 p-4">
      <div className="mx-auto max-w-md text-center">
        <div className="flex items-center justify-between">
          <button aria-label={sound ? 'Вимкнути звук' : 'Увімкнути звук'} className="p-3 text-amber-300"
            onClick={() => { write('wheel-sound', !sound); setSound(!sound) }}>
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          <h2 className="text-2xl font-extrabold text-amber-400">🎡 Хто п’є?</h2>
          <button aria-label="Закрити" onClick={onClose} className="p-3"><X /></button>
        </div>

        {canEdit && <p className="text-sm text-slate-300">Нараховується: {drinkLabel}</p>}
        {list.length < 2 ? (
          <p className="mt-8 text-slate-300">Додайте за стіл щонайменше двох людей, щоб крутити колесо.</p>
        ) : (
          <>
            <svg viewBox="-105 -112 210 217" className="mx-auto mt-2 w-full max-w-xs">
              <g ref={wheel} transform={`rotate(${angle.current})`}>
                {list.map((m, i) => (
                  <g key={m.id}>
                    <path d={`M0 0 L${point(i * step, 100)} A100 100 0 0 1 ${point((i + 1) * step, 100)} Z`}
                      fill={COLORS[i === list.length - 1 && i % 3 === 0 ? 1 : i % 3]} stroke="#fbbf24" />
                    <text transform={`rotate(${(i + 0.5) * step - 90}) translate(58 0)`} textAnchor="middle" dominantBaseline="middle"
                      fill="#fff" fontSize={list.length > 8 ? 12 : 10} fontWeight="800">
                      {m.emoji}{list.length <= 8 && ` ${[...m.name].slice(0, 8).join('')}`}
                    </text>
                  </g>
                ))}
              </g>
              <circle r="12" fill="#fbbf24" />
              <path d="M-9 -111 L9 -111 L0 -91 Z" fill="#fff" stroke="#b45309" />
            </svg>

            {result ? (
              <div aria-live="polite" className="mt-3 rounded-3xl border border-amber-400/50 bg-[#10243d] p-4">
                <p className="text-6xl">{result.emoji}</p>
                <p className="break-words text-2xl font-extrabold">{result.name}</p>
                <p className="mt-2 text-amber-300">{result.task}</p>
                {canEdit && (
                  <button onClick={plus} disabled={!exists || added === 'saving' || added === 'done'}
                    className="mt-4 h-14 w-full rounded-xl bg-red-600 font-extrabold disabled:opacity-40">
                    {added === 'done' ? 'Додано ✓' : '+1 цьому учаснику'}
                  </button>
                )}
                {added === 'error' && <p role="alert" className="mt-2 text-red-300">Не збереглося. Спробуйте ще раз.</p>}
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <button onClick={() => { again(); spin() }} className="h-12 rounded-xl border border-amber-400 text-amber-300">Крутити ще</button>
                  <button onClick={onClose} className="h-12 rounded-xl bg-white/10">Закрити</button>
                </div>
              </div>
            ) : (
              <button onClick={spin} disabled={spinning}
                className="mt-4 h-16 w-full rounded-2xl bg-amber-400 text-xl font-extrabold text-[#0b192c] disabled:opacity-50">
                {spinning ? 'Крутиться…' : 'Крутити!'}
              </button>
            )}
          </>
        )}

        {history.length > 0 && !spinning && (
          <p className="mt-4 text-sm text-slate-400">Останні: {history.map((h) => `${h.emoji} ${h.name}`).join(', ')}</p>
        )}
      </div>
    </div>
  )
}
