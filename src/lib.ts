import { createClient } from '@supabase/supabase-js'

// Public values (anon/publishable); fallback so a build can never ship without them.
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL || 'https://ormfjvtjwrzczffqmfpi.supabase.co',
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_gPPCgZgfl-TwXzq0E5QW6Q_0Yo0CazT',
)

export const SOON = 'Case opens soon. Check back in a few minutes.'

export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) {
    if (error.code === 'PGRST202' || /could not find the function|does not exist/i.test(error.message)) throw new Error(SOON)
    throw new Error(error.message)
  }
  return data as T
}

export type Opt = { key: string; label: string }
export type Question = { id: string; character: string; question: string; answer: string | null }
export type RoomStage = { n: number; first_solver: string | null; first_solved_at: string | null }
export type State = {
  joined: boolean; nickname: string | null; score: number; accused: boolean
  stage: number; finished: boolean
  current: null | {
    n: number; intro: string; prompt: string; options: Opt[]; tried: string[]
    questions: Question[]; questions_left: number; cracked_by: string | null
  }
  done: { n: number; prompt: string; answer_label: string; status: 'solved' | 'revealed'; points: number }[]
  room: RoomStage[]
  suspects: { key: string; name: string }[]
  opens_at: string | null; closes_at: string | null; server_time: string; closed: boolean
}
export type Row = { rank: number; nickname: string; stages_done: number; points: number; sealed: boolean; verdict: 'correct' | 'wrong' | null; is_me: boolean }
export type Board = { closed: boolean; closes_at: string; rows: Row[] }
export type CaseFile = { culprit_key: string; culprit_name: string; reveal_text: string; my_verdict: string | null; epilogue_url: string | null }
export type Stats = {
  players: number; finishers: number; accusations: { key: string; name: string; count: number }[]
  share_correct: number | null; wrong_per_stage: { n: number; count: number }[]
  first_solvers: { n: number; nickname: string | null; at: string | null }[]; cold_plays: number
}
export type Archive = {
  n: number; intro: string; prompt: string; options: Opt[]; correct_key: string; answer_label: string
  first_solver: string | null; first_solved_at: string | null
  questions: { id: string; character: string; question: string; answer: string }[]
}[]

export const portrait = (key: string) => `/portraits/${key}.webp`

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const nameOf = (st: State, key: string) => st.suspects.find(s => s.key === key)?.name ?? cap(key)
