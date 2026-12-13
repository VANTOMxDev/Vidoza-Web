import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Null until VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY are configured. */
export const supabase: SupabaseClient | null =
  url && anonKey ? createClient(url, anonKey) : null

export interface HistoryEntry {
  url: string
  platform: string
  created_at?: string
}

/** Record an analysed link. No-op (returns false) when Supabase is not configured. */
export async function recordHistory(entry: HistoryEntry): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.from('download_history').insert(entry)
  return !error
}

export async function fetchStats(): Promise<{ total: number; byPlatform: Record<string, number> } | null> {
  if (!supabase) return null
  const { data, error } = await supabase.from('download_history').select('platform')
  if (error || !data) return null
  const byPlatform: Record<string, number> = {}
  for (const row of data as { platform: string }[]) {
    byPlatform[row.platform] = (byPlatform[row.platform] ?? 0) + 1
  }
  return { total: data.length, byPlatform }
}
