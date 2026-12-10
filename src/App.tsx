import { useCallback, useEffect, useRef, useState } from 'react'
import { rpc, supabase, SOON, portrait, type State } from './lib'

type Toast = { id: number; text: string; bad?: boolean }

let boot: Promise<unknown> | null = null // StrictMode runs effects twice; sign in once
const signIn = () => (boot ??= supabase.auth.getSession().then(async ({ data }) => {
  if (!data.session) { const { error } = await supabase.auth.signInAnonymously(); if (error) throw error }
}))

export const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export default function App() {
  const [st, setSt] = useState<State | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const offset = useRef(0)
  const [now, setNow] = useState(Date.now())

  const toast = useCallback((text: string, bad = false) => {
    const id = Math.random()
    setToasts(t => [...t, { id, text, bad }])
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4000)
  }, [])
  const apply = useCallback((s: State) => { offset.current = Date.parse(s.server_time) - Date.now(); setSt(s) }, [])
  const refresh = useCallback(async () => {
    try { await signIn(); apply(await rpc<State>('get_state')); setErr(null) } catch (e) { boot = null; setErr((e as Error).message) }
  }, [apply])

  useEffect(() => { refresh() }, [refresh])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => { if (err && !st) { const t = setTimeout(refresh, 10000); return () => clearTimeout(t) } }, [err, st, refresh])

  const serverNow = now + offset.current
  const closesAt = st?.closes_at ? Date.parse(st.closes_at) : null
  const closed = !!st && (st.closed || (closesAt !== null && serverNow >= closesAt))

  return (
    <>
      {!st ? (
        <div className="min-h-screen grid place-items-center p-8 text-center">
          <div>
            <h1 className="text-4xl font-extrabold mb-3">Who Dropped Prod?</h1>
            <p className="text-muted">{err ?? 'Opening the case file…'}</p>
          </div>
        </div>
      ) : !st.joined ? (
        <Landing closed={closed} left={closesAt ? closesAt - serverNow : null} onJoined={apply} toast={toast} />
      ) : (
        <div className="p-8">Joined as {st.nickname}. Score {st.score}.</div>
      )}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 items-center pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`px-4 py-2 rounded-lg shadow-lg text-sm ${t.bad ? 'bg-bad text-night' : 'bg-panel text-ink border border-white/10'}`}>{t.text}</div>
        ))}
      </div>
    </>
  )
}

function Landing({ closed, left, onJoined, toast }: { closed: boolean; left: number | null; onJoined: (s: State) => void; toast: (t: string, bad?: boolean) => void }) {
  const [nick, setNick] = useState('')
  const [busy, setBusy] = useState(false)
  async function join(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try { onJoined(await rpc<State>('join_game', { p_nickname: nick.trim() })) } catch (er) { toast((er as Error).message, true) } finally { setBusy(false) }
  }
  return (
    <div className="min-h-screen md:grid md:grid-cols-2">
      <img src={portrait('prod')} alt="Prod" className="w-full h-[40vh] md:h-screen object-cover object-top" />
      <div className="flex flex-col justify-center gap-6 p-6 md:p-12 max-w-xl">
        <h1 className="text-4xl md:text-6xl font-extrabold tracking-tight">Who Dropped Prod?</h1>
        <p className="text-muted text-lg">Prod is dead. Six facts. Five suspects. One accusation.</p>
        {closed ? (
          <span className="self-start px-3 py-1 rounded-full border border-amber text-amber font-mono text-sm">Cold case</span>
        ) : left !== null && (
          <p className="font-mono text-muted">Case closes in <span className="text-ink text-xl">{fmt(left)}</span></p>
        )}
        <form onSubmit={join} className="flex gap-2">
          <input value={nick} onChange={e => setNick(e.target.value)} placeholder="Your nickname" maxLength={20} minLength={2}
            className="flex-1 bg-panel border border-white/10 rounded-lg px-4 py-3 outline-none focus:border-ok" />
          <button disabled={busy || nick.trim().length < 2} className="bg-ok text-night font-semibold rounded-lg px-5 disabled:opacity-50">Take the case</button>
        </form>
      </div>
    </div>
  )
}
