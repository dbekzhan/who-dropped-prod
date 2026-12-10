import { useEffect, useState } from 'react'
import { rpc, portrait, type Archive, type Board, type CaseFile as CF, type Stats } from './lib'
import BoardView from './Board'

export default function CaseFile({ board, onBack, toast }: { board: Board | null; onBack: () => void; toast: (t: string, bad?: boolean) => void }) {
  const [cf, setCf] = useState<CF | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [arch, setArch] = useState<Archive | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    Promise.all([rpc<CF | null>('case_file'), rpc<Stats | null>('case_stats'), rpc<Archive | null>('case_archive')])
      .then(([a, b, c]) => {
        setCf(a); setStats(b); setArch(c)
        if (!a) setTimeout(() => setTick(t => t + 1), 3000) // server may lag our clock by a moment
      })
      .catch(e => toast((e as Error).message, true))
  }, [tick, toast])

  if (!cf) return <div className="min-h-screen grid place-items-center text-muted">Opening the case file…</div>

  return (
    <div className="max-w-5xl mx-auto p-4 md:p-8 space-y-8">
      <button onClick={onBack} className="text-sm text-muted underline">← Back to the cold case</button>
      {cf.my_verdict && <p className="text-2xl md:text-3xl font-extrabold whitespace-pre-line">{cf.my_verdict}</p>}

      <section className="grid md:grid-cols-[1fr_1.4fr_1fr] gap-4 items-start">
        <figure className="relative">
          <img src={portrait(cf.culprit_key)} alt={cf.culprit_name} className="w-full rounded-xl" />
          <figcaption className="absolute bottom-3 left-3 bg-night/80 px-3 py-1 rounded font-semibold">{cf.culprit_name}</figcaption>
        </figure>
        <p className="whitespace-pre-line leading-relaxed">{cf.reveal_text}</p>
        <img src={portrait('prod-restored')} alt="Prod, restored" className="w-full rounded-xl" />
      </section>
      {cf.epilogue_url && <img src={cf.epilogue_url} alt="Epilogue" className="w-full rounded-xl" />}

      {stats && (
        <section className="bg-panel rounded-xl p-4 grid md:grid-cols-3 gap-4 text-sm">
          <div className="space-y-1">
            <p><span className="text-muted">Detectives:</span> {stats.players}</p>
            <p><span className="text-muted">Finished all six:</span> {stats.finishers}</p>
            {stats.share_correct !== null && <p><span className="text-muted">Accused correctly:</span> {Math.round(stats.share_correct * (stats.share_correct <= 1 ? 100 : 1))}%</p>}
            <p><span className="text-muted">Cold case plays:</span> {stats.cold_plays}</p>
          </div>
          <div>
            <p className="text-muted mb-1">Accusations</p>
            {stats.accusations.map(a => <p key={a.key}>{a.name}: <span className="font-mono">{a.count}</span></p>)}
          </div>
          <div>
            <p className="text-muted mb-1">First solvers / wrong guesses</p>
            {stats.first_solvers.map(f => (
              <p key={f.n} className="font-mono">#{f.n} {f.nickname ?? '—'} <span className="text-muted">({stats.wrong_per_stage.find(w => w.n === f.n)?.count ?? 0} wrong)</span></p>
            ))}
          </div>
        </section>
      )}

      <section className="bg-panel rounded-xl py-3"><BoardView board={board} /></section>

      {arch && (
        <section className="space-y-4">
          <h2 className="text-2xl font-extrabold">The case, stage by stage</h2>
          {arch.map(s => (
            <article key={s.n} className="bg-panel rounded-xl p-4 space-y-2">
              <p className="font-mono text-xs text-muted">STAGE {s.n}{s.first_solver ? ` · first cracked by ${s.first_solver}` : ''}</p>
              <p className="whitespace-pre-line text-muted">{s.intro}</p>
              <p className="font-semibold">{s.prompt}</p>
              <div className="grid grid-cols-2 gap-2">
                {s.options.map(o => <span key={o.key} className={`rounded px-2 py-1 border ${o.key === s.correct_key ? 'border-ok text-ok' : 'border-white/10 text-muted'}`}>{o.label}</span>)}
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">Testimony</summary>
                {s.questions.map(q => (
                  <div key={q.id} className="mt-2 font-mono">
                    <p className="text-muted"><span className="capitalize">{q.character}</span>: {q.question}</p>
                    <p>{q.answer}</p>
                  </div>
                ))}
              </details>
            </article>
          ))}
        </section>
      )}
    </div>
  )
}
