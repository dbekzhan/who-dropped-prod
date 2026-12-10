import type { Board, Row } from './lib'

function Line({ r, closed }: { r: Row; closed: boolean }) {
  const tone = closed && r.verdict === 'correct' ? 'text-ok' : closed && r.verdict === 'wrong' ? 'text-bad' : ''
  return (
    <div className={`grid grid-cols-[2rem_1fr_3rem_3.5rem_1.5rem] gap-2 px-3 py-1.5 font-mono text-sm rounded ${r.is_me ? 'bg-white/10' : ''} ${tone}`}>
      <span className="text-muted">{r.rank}</span>
      <span className="truncate">{r.nickname}</span>
      <span>{r.stages_done}/6</span>
      <span className="text-right">{r.points}</span>
      <span title={closed ? r.verdict ?? 'no accusation' : r.sealed ? 'accusation sealed' : ''}>
        {closed ? (r.verdict === 'correct' ? '✓' : r.verdict === 'wrong' ? '✗' : '') : r.sealed ? '■' : ''}
      </span>
    </div>
  )
}

export default function BoardView({ board }: { board: Board | null }) {
  if (!board) return <p className="text-muted p-3 text-sm">Loading board…</p>
  const me = board.rows.find(r => r.is_me)
  return (
    <div id="board">
      <h2 className="font-extrabold text-lg px-3 mb-2">{board.closed ? 'Final board' : 'Leaderboard'}</h2>
      <div className="grid grid-cols-[2rem_1fr_3rem_3.5rem_1.5rem] gap-2 px-3 text-xs text-muted uppercase mb-1">
        <span>#</span><span>Detective</span><span>Facts</span><span className="text-right">Pts</span><span />
      </div>
      {me && <div className="border-b border-white/10 mb-1 pb-1"><Line r={me} closed={board.closed} /></div>}
      {board.rows.map(r => <Line key={r.nickname} r={r} closed={board.closed} />)}
      {!board.rows.length && <p className="text-muted px-3 text-sm">No detectives yet.</p>}
    </div>
  )
}
