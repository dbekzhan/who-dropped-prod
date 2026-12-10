import { useCallback, useEffect, useRef, useState } from 'react'
import { rpc, supabase, portrait, type Board, type State } from './lib'
import Interrogation, { Accuse, Progress } from './Game'
import BoardView from './Board'
import CaseFile from './CaseFile'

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

  const [board, setBoard] = useState<Board | null>(null)
  const [showBoard, setShowBoard] = useState(() => window.innerWidth >= 1024)
  const [accusing, setAccusing] = useState(false)
  const [view, setView] = useState<'main' | 'case'>('main')
  const [curtain, setCurtain] = useState(false)
  const [live, setLive] = useState(false)
  const loadBoard = useCallback(() => rpc<Board>('leaderboard').then(setBoard).catch(() => {}), [])

  // Realtime pings -> refetch, at most once per 2 s.
  const last = useRef(0)
  const pending = useRef<number | null>(null)
  const bump = useCallback(() => {
    if (pending.current) return
    const wait = Math.max(0, last.current + 2000 - Date.now())
    pending.current = window.setTimeout(() => { pending.current = null; last.current = Date.now(); loadBoard(); refresh() }, wait)
  }, [loadBoard, refresh])

  const ready = !!st
  useEffect(() => {
    if (!ready) return
    loadBoard()
    let ch: ReturnType<typeof supabase.channel> | null = null
    let dead = false
    ;(async () => {
      await supabase.realtime.setAuth()
      if (dead) return
      ch = supabase.channel('case', { config: { private: true } })
        .on('broadcast', { event: '*' }, ({ payload }) => {
          const p = payload as { nickname: string; kind: string; stage: number | null }
          toast(p.kind === 'solve' ? `${p.nickname} cracked stage ${p.stage}` : `${p.nickname} made an accusation`)
          bump()
        })
        .subscribe(status => setLive(status === 'SUBSCRIBED'))
    })().catch(() => setLive(false))
    return () => { dead = true; if (ch) supabase.removeChannel(ch) }
  }, [ready, loadBoard, bump, toast])
  useEffect(() => {
    if (!ready || live) return
    const t = setInterval(loadBoard, 5000)
    return () => clearInterval(t)
  }, [ready, live, loadBoard])

  // Countdown hits zero on an open page: curtain, then the case file.
  const wasOpen = useRef<boolean | null>(null)
  useEffect(() => {
    if (!ready) return
    if (closed && wasOpen.current) {
      setAccusing(false)
      setCurtain(true)
      setTimeout(() => { setCurtain(false); setView('case'); refresh(); loadBoard() }, 2000)
    }
    wasOpen.current = !closed
  }, [closed, ready, refresh, loadBoard])

  return (
    <>
      {!st ? (
        <div className="min-h-screen grid place-items-center p-8 text-center">
          <div>
            <h1 className="text-4xl font-extrabold mb-3">Who Dropped Prod?</h1>
            <p className="text-muted">{err ?? 'Opening the case file…'}</p>
          </div>
        </div>
      ) : curtain ? (
        <div className="fixed inset-0 z-50 bg-black grid place-items-center text-3xl md:text-5xl font-extrabold">The case is closed.</div>
      ) : view === 'case' ? (
        <CaseFile board={board} onBack={() => setView('main')} toast={toast} />
      ) : !st.joined ? (
        <Landing closed={closed} left={closesAt ? closesAt - serverNow : null} onJoined={apply} toast={toast} openCase={() => setView('case')} />
      ) : (
        <div className={`min-h-screen md:h-screen flex flex-col ${showBoard ? 'lg:pr-80' : ''}`}>
          <header className="flex items-center gap-3 px-4 py-2 border-b border-white/10 bg-night">
            <h1 className="font-extrabold hidden sm:block">Who Dropped Prod?</h1>
            <span className="font-mono text-sm text-muted truncate">{st.nickname} · {st.score} pts</span>
            <span className="font-mono text-sm text-muted ml-auto">{closed ? 'cold case' : closesAt ? fmt(closesAt - serverNow) : ''}</span>
            <button onClick={() => setShowBoard(b => !b)} className="text-sm px-3 py-1.5 rounded-lg border border-white/20">Board</button>
            {st.accused
              ? <span className="text-sm text-muted">Accused</span>
              : <button onClick={() => setAccusing(true)} className="text-sm px-3 py-1.5 rounded-lg bg-bad text-night font-semibold">Accuse</button>}
          </header>
          {closed && (
            <div className="bg-amber/15 text-amber text-sm px-4 py-2 flex gap-3">
              <span>Case closed. You're playing a cold case, and scores are off.</span>
              <button onClick={() => setView('case')} className="underline">Case file</button>
            </div>
          )}
          <Progress st={st} />
          <Interrogation key={st.stage} st={st} setSt={apply} toast={toast} />
          {showBoard && (
            <aside className="fixed inset-0 lg:inset-auto lg:top-0 lg:right-0 lg:bottom-0 lg:w-80 z-30 bg-panel border-l border-white/10 overflow-y-auto py-3">
              <button onClick={() => setShowBoard(false)} className="float-right mr-3 text-muted text-sm">Close</button>
              <BoardView board={board} />
            </aside>
          )}
          {accusing && <Accuse st={st} setSt={apply} toast={toast} onClose={() => setAccusing(false)} />}
        </div>
      )}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 items-center pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`px-4 py-2 rounded-lg shadow-lg text-sm ${t.bad ? 'bg-bad text-night' : 'bg-panel text-ink border border-white/10'}`}>{t.text}</div>
        ))}
      </div>
    </>
  )
}

function Landing({ closed, left, onJoined, toast, openCase }: { closed: boolean; left: number | null; onJoined: (s: State) => void; toast: (t: string, bad?: boolean) => void; openCase: () => void }) {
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
        <div className="space-y-3 text-[15px] leading-relaxed text-ink/90">
          <p>Ppalli Labs, 14th floor, the night before Demo Day. Investors arrive at 09:00. At 03:12 your pager goes off: Prod, the production database, has stopped answering. Four years on the job, never missed a query.</p>
          <p>You're the on-call engineer. Question five suspects, some of them human. In each of six stages you can ask three of six questions, then lock in one fact about the night. Wrong guesses cost points; the first in the room to crack a stage gets a bonus.</p>
          <p>When you're sure, make one accusation. It stays sealed until the case closes, then everyone learns who dropped Prod.</p>
        </div>
        {closed ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="px-3 py-1 rounded-full border border-amber text-amber font-mono text-sm">Cold case</span>
            <button onClick={openCase} className="underline">Case file</button>
            <button onClick={() => { openCase(); setTimeout(() => document.getElementById('board')?.scrollIntoView(), 300) }} className="underline">Final board</button>
          </div>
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
