import { useEffect, useRef, useState } from 'react'
import { rpc, portrait, nameOf, type State } from './lib'

type Props = { st: State; setSt: (s: State) => void; toast: (t: string, bad?: boolean) => void }

export function Progress({ st }: { st: State }) {
  return (
    <div className="flex gap-1 md:gap-2 px-3 py-2 overflow-x-auto">
      {[1, 2, 3, 4, 5, 6].map(n => {
        const d = st.done.find(x => x.n === n)
        const room = st.room.find(x => x.n === n)
        const cur = n === st.stage
        const cls = d?.status === 'solved' ? 'bg-ok text-night border-ok'
          : d ? 'bg-blue text-night border-blue'
          : room?.first_solver ? 'border-amber text-amber'
          : cur ? 'border-ink' : 'border-white/20 text-muted'
        return (
          <div key={n} className="flex-1 min-w-16 flex flex-col items-center gap-1 text-center">
            <div className={`w-8 h-8 rounded-full border-2 grid place-items-center font-mono text-sm font-semibold ${cls} ${cur && !d ? 'animate-pulse' : ''}`}>{n}</div>
            <span className="text-[11px] leading-tight text-muted line-clamp-2">
              {d ? d.answer_label : room?.first_solver ? `Cracked by ${room.first_solver}` : ''}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export default function Interrogation({ st, setSt, toast }: Props) {
  const cur = st.current
  const [speaker, setSpeaker] = useState('prod')
  const [typing, setTyping] = useState<{ id: string; n: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState<{ key: string; text: string } | null>(null)
  const [banner, setBanner] = useState<{ text: string; good: boolean } | null>(null)
  const [coolUntil, setCoolUntil] = useState(0)
  const order = useRef<string[]>([])
  const logEnd = useRef<HTMLDivElement>(null)

  const typingQ = cur?.questions.find(q => q.id === typing?.id)
  useEffect(() => {
    if (!typing || !typingQ?.answer || typing.n >= typingQ.answer.length) return
    const t = setTimeout(() => setTyping({ ...typing, n: typing.n + 1 }), 30)
    return () => clearTimeout(t)
  }, [typing, typingQ])
  useEffect(() => { logEnd.current?.scrollIntoView({ block: 'nearest' }) }, [typing?.id, typing?.n])

  async function ask(id: string, character: string) {
    setBusy(true)
    try {
      const r = await rpc<{ answer: string; state: State }>('ask', { p_question_id: id })
      order.current.push(id)
      setSpeaker(character)
      setTyping({ id, n: 0 })
      setSt(r.state)
    } catch (e) { toast((e as Error).message, true) } finally { setBusy(false) }
  }

  // Hold the next stage behind a short banner so the player sees the result.
  function advance(text: string, next: State) {
    setBanner({ text, good: true })
    setTimeout(() => { setBanner(null); setTyping(null); setSpeaker('prod'); setSt(next) }, 1800)
  }

  async function guess(key: string) {
    setBusy(true)
    try {
      const r = await rpc<{ correct: boolean; points: number; first: boolean; state: State }>('guess', { p_option_key: key })
      if (r.correct) advance(`+${r.points}${r.first ? ' · first in the room' : ''}`, r.state)
      else {
        setFlash({ key, text: r.points < 0 ? `−${Math.abs(r.points)}` : '−25' })
        setCoolUntil(Date.now() + 3000)
        setTimeout(() => setFlash(null), 900)
        setTimeout(() => setCoolUntil(0), 3000)
        setSt(r.state)
      }
    } catch (e) { toast((e as Error).message, true) } finally { setBusy(false) }
  }

  async function reveal() {
    setBusy(true)
    try {
      const r = await rpc<{ answer_label: string; state: State }>('reveal_stage')
      advance(`Revealed: ${r.answer_label}`, r.state)
    } catch (e) { toast((e as Error).message, true) } finally { setBusy(false) }
  }

  if (!cur) {
    return (
      <div className="md:grid md:grid-cols-2 flex-1">
        <img src={portrait(st.accused ? 'prod' : speaker)} alt="" className="w-full h-[40vh] md:h-full object-cover object-top" />
        <div className="p-6 md:p-10 flex flex-col justify-center gap-4">
          <h2 className="text-3xl font-extrabold">{st.accused ? 'Accusation sealed.' : 'All six facts locked. Make your accusation.'}</h2>
          {st.accused && <p className="text-muted">The truth comes out when the case closes.</p>}
          <ul className="space-y-2">
            {st.done.map(d => (
              <li key={d.n} className="bg-panel rounded-lg p-3">
                <p className="text-sm text-muted">{d.n}. {d.prompt}</p>
                <p className={d.status === 'solved' ? 'text-ok' : 'text-blue'}>{d.answer_label}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    )
  }

  const asked = cur.questions.filter(q => q.answer).sort((a, b) => order.current.indexOf(a.id) - order.current.indexOf(b.id))
  const locked = cur.questions_left <= 0
  const cooling = coolUntil > Date.now()
  const blocked = busy || !!banner

  return (
    <div className="md:grid md:grid-cols-2 flex-1 min-h-0">
      <div className="relative h-[40vh] md:h-auto">
        <img src={portrait(speaker)} alt={nameOf(st, speaker)} className="absolute inset-0 w-full h-full object-cover object-top" />
        <span className="absolute bottom-4 left-4 bg-night/80 px-3 py-1 rounded font-semibold">{nameOf(st, speaker)}</span>
      </div>
      <div className="flex flex-col gap-4 p-4 md:p-6 md:overflow-y-auto">
        <section>
          <p className="font-mono text-xs text-muted">STAGE {cur.n} / 6</p>
          <p className="whitespace-pre-line text-muted mt-1">{cur.intro}</p>
          <p className="text-xl font-semibold mt-2">{cur.prompt}</p>
        </section>

        <section className="order-2 md:order-4 relative">
          <div className="grid grid-cols-2 gap-2">
            {cur.options.map(o => {
              const tried = cur.tried.includes(o.key)
              return (
                <button key={o.key} disabled={tried || blocked || cooling} onClick={() => guess(o.key)}
                  className={`relative text-left rounded-lg px-3 py-2 border transition ${tried ? 'border-bad/40 text-muted line-through' : 'border-white/15 bg-panel hover:border-ok'} ${flash?.key === o.key ? 'shake border-bad' : ''} disabled:cursor-not-allowed`}>
                  {o.label}
                  {flash?.key === o.key && <span className="absolute right-2 top-1 text-bad font-mono font-semibold no-underline">{flash.text}</span>}
                </button>
              )
            })}
          </div>
          {cur.cracked_by && (
            <button disabled={blocked} onClick={reveal} className="mt-2 text-sm text-amber underline">
              Cracked by {cur.cracked_by}. Reveal for 0 points
            </button>
          )}
          {banner && <div className="absolute inset-0 grid place-items-center bg-night/90 rounded-lg text-2xl font-extrabold text-ok">{banner.text}</div>}
        </section>

        <section className="order-3 bg-panel rounded-lg p-3 max-h-60 overflow-y-auto font-mono text-sm space-y-3"
          onClick={() => typing && typingQ?.answer && setTyping({ ...typing, n: typingQ.answer.length })}>
          {!asked.length && <p className="text-muted">Ask up to three questions. Choose well.</p>}
          {asked.map(q => (
            <div key={q.id}>
              <p className="text-muted">You → {nameOf(st, q.character)}: {q.question}</p>
              <p>{nameOf(st, q.character)}: {q.id === typing?.id ? q.answer!.slice(0, typing.n) : q.answer}</p>
            </div>
          ))}
          <div ref={logEnd} />
        </section>

        <section className="order-4 md:order-3">
          <p className="font-mono text-xs text-muted mb-2">QUESTIONS LEFT: {cur.questions_left}</p>
          <div className="flex flex-col gap-1.5">
            {cur.questions.map(q => (
              <button key={q.id} disabled={!!q.answer || locked || blocked} onClick={() => ask(q.id, q.character)}
                className="text-left text-sm rounded-lg px-3 py-2 bg-panel border border-white/10 hover:border-ink disabled:opacity-40 disabled:hover:border-white/10">
                <span className="font-semibold">Ask {nameOf(st, q.character)}:</span> {q.question}
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}

export function Accuse({ st, setSt, toast, onClose }: Props & { onClose: () => void }) {
  const [pick, setPick] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ sealed: boolean; correct: boolean | null; verdict: string | null } | null>(null)

  async function go() {
    setBusy(true)
    try {
      const r = await rpc<{ sealed: boolean; correct: boolean | null; verdict: string | null; state: State }>('accuse', { p_suspect_key: pick })
      setResult(r)
      setSt(r.state)
    } catch (e) { toast((e as Error).message, true) } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 z-40 bg-night/90 grid place-items-center p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-panel rounded-xl p-5 max-w-4xl w-full" onClick={e => e.stopPropagation()}>
        {result ? (
          <div className="text-center space-y-3 py-6">
            {result.sealed ? (
              <p className="text-2xl font-extrabold">Accusation sealed. The truth comes out when the case closes.</p>
            ) : (
              <p className={`text-2xl font-extrabold whitespace-pre-line ${result.correct ? 'text-ok' : 'text-bad'}`}>{result.verdict}</p>
            )}
            <button onClick={onClose} className="mt-4 px-5 py-2 rounded-lg border border-white/20">Close</button>
          </div>
        ) : (
          <>
            <h2 className="text-2xl font-extrabold mb-4">Who dropped Prod?</h2>
            <div className="grid grid-cols-3 md:grid-cols-5 gap-3">
              {st.suspects.map(s => (
                <button key={s.key} onClick={() => setPick(s.key)}
                  className={`relative rounded-lg overflow-hidden border-2 ${pick === s.key ? 'border-bad' : 'border-transparent hover:border-white/30'}`}>
                  <img src={portrait(s.key)} alt={s.name} className="w-full aspect-[3/4] object-cover" />
                  <span className="absolute bottom-1 left-1 right-1 bg-night/80 rounded text-sm font-semibold py-0.5">{s.name}</span>
                </button>
              ))}
            </div>
            {pick && (
              <div className="mt-4 flex flex-col md:flex-row md:items-center gap-3 justify-between">
                <p>Accuse <b>{nameOf(st, pick)}</b>? This ends your investigation. You can't change it.</p>
                <div className="flex gap-2">
                  <button onClick={() => setPick(null)} className="px-4 py-2 rounded-lg border border-white/20">Cancel</button>
                  <button disabled={busy} onClick={go} className="px-4 py-2 rounded-lg bg-bad text-night font-semibold">Accuse</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
