import { fetchJsonSafe } from './auth';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';
import { AnimalId, BiomeId, GameMode } from '../types/game';

const FEEDBACK_STORAGE_KEY = 'wild_pakistan_feedback_v1';
const FEEDBACK_META_KEY = 'wild_pakistan_feedback_prompt_v1';
export const FEEDBACK_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000; // 1 month

export type FeedbackCategory =
  | 'Gameplay & Controls'
  | '3D Graphics & Biomes'
  | 'Jungle Expedition'
  | 'Sound & Audio'
  | 'Bug Report'
  | 'Feature Request';

export const FEEDBACK_CATEGORIES: FeedbackCategory[] = [
  'Gameplay & Controls',
  '3D Graphics & Biomes',
  'Jungle Expedition',
  'Sound & Audio',
  'Bug Report',
  'Feature Request',
];

export interface PlayerFeedbackEntry {
  id: string;
  createdAtIso: string;
  playerName: string;
  userEmail?: string;
  rating: number;
  category: FeedbackCategory;
  mode: GameMode;
  animalId: AnimalId;
  biomeId: BiomeId;
  round: number;
  score: number;
  victory: boolean;
  comment: string;
  sheetSynced?: boolean;
  spreadsheetId?: string;
}

export interface SubmitFeedbackResult {
  savedToSupabase: boolean;
  savedToServer: boolean;
  savedToGoogleSheet: boolean;
  note?: string;
}

export function buildFeedbackEntry(params: {
  playerName: string;
  userEmail?: string;
  rating: number;
  category: FeedbackCategory;
  mode: GameMode;
  animalId: AnimalId;
  biomeId: BiomeId;
  round: number;
  score: number;
  victory: boolean;
  comment: string;
}): PlayerFeedbackEntry {
  const clampedRating = Math.min(5, Math.max(1, Math.round(params.rating || 5)));
  return {
    id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAtIso: new Date().toISOString(),
    playerName: params.playerName.trim().slice(0, 32) || 'Ranger',
    userEmail: params.userEmail?.trim().slice(0, 80) || undefined,
    rating: clampedRating,
    category: params.category,
    mode: params.mode,
    animalId: params.animalId,
    biomeId: params.biomeId,
    round: Math.max(1, Math.round(params.round || 1)),
    score: Math.max(0, Math.round(params.score || 0)),
    victory: Boolean(params.victory),
    comment: params.comment.trim().slice(0, 1200),
  };
}

export function loadLocalFeedback(): PlayerFeedbackEntry[] {
  try {
    const raw = localStorage.getItem(FEEDBACK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PlayerFeedbackEntry[]) : [];
  } catch {
    return [];
  }
}

function saveLocalFeedback(entry: PlayerFeedbackEntry): void {
  const list = [entry, ...loadLocalFeedback()].slice(0, 40);
  try {
    localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

function normalizePlayerKey(playerKey?: string): string {
  const clean = (playerKey || '').trim().toLowerCase();
  return clean || 'default_player';
}

function loadFeedbackMetaMap(): Record<string, number> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(FEEDBACK_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function recordFeedbackSubmitted(playerKey?: string, nowMs = Date.now()): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const map = loadFeedbackMetaMap();
    map[normalizePlayerKey(playerKey)] = nowMs;
    localStorage.setItem(FEEDBACK_META_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getFeedbackLastSubmittedAt(playerKey?: string): number | null {
  const map = loadFeedbackMetaMap();
  const key = normalizePlayerKey(playerKey);
  if (typeof map[key] === 'number' && Number.isFinite(map[key])) {
    return map[key];
  }
  const entries = loadLocalFeedback();
  const matched = entries.find((e) => {
    const emailMatch = e.userEmail && e.userEmail.trim().toLowerCase() === key;
    const nameMatch = e.playerName.trim().toLowerCase() === key;
    return emailMatch || nameMatch || key === 'default_player';
  });
  if (matched) {
    const ts = Date.parse(matched.createdAtIso);
    return Number.isFinite(ts) ? ts : null;
  }
  return null;
}

/**
 * Feedback prompt policy:
 * - New player who has never submitted feedback: prompt until they submit.
 * - Returning player who submitted within the last 30 days (1 month): never auto-prompt.
 * - Returning player after 1 month has passed: prompt randomly (~35% chance).
 */
export function shouldPromptForFeedback(
  playerKey?: string,
  nowMs = Date.now(),
  randomRoll = Math.random(),
): boolean {
  const lastSubmittedAt = getFeedbackLastSubmittedAt(playerKey);
  if (lastSubmittedAt === null) {
    return true;
  }
  if (nowMs - lastSubmittedAt < FEEDBACK_COOLDOWN_MS) {
    return false;
  }
  return randomRoll < 0.35;
}

export async function submitPlayerFeedback(
  entry: PlayerFeedbackEntry,
): Promise<SubmitFeedbackResult> {
  let savedToSupabase = false;
  let savedToServer = false;
  let savedToGoogleSheet = false;

  const envWebhook =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_SHEETS_WEBHOOK_URL || '').trim()
      : '';
  const envSheetId =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_FEEDBACK_SHEET_ID || '').trim()
      : '';

  // 1. Direct Google Apps Script Webhook (works from both static GitHub Pages & local dev without OAuth popups!)
  if (envWebhook) {
    try {
      // Apps Script Web Apps accept text/plain POST cleanly without triggering CORS preflight rejection
      const whRes = await fetch(envWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(entry),
      });
      if (whRes.ok || whRes.type === 'opaque') {
        savedToGoogleSheet = true;
      }
    } catch {
      // Try Express server webhook below if available
    }
  }

  const enriched: PlayerFeedbackEntry = {
    ...entry,
    sheetSynced: savedToGoogleSheet,
    spreadsheetId: envSheetId || undefined,
  };
  saveLocalFeedback(enriched);

  // 2. Supabase database persistence (public.player_feedback)
  const sb = getSupabaseClient();
  if (sb && isSupabaseConfigured) {
    try {
      const { error } = await sb.from('player_feedback').upsert(
        {
          id: enriched.id,
          player_name: enriched.playerName,
          user_email: enriched.userEmail ?? null,
          rating: enriched.rating,
          category: enriched.category,
          mode: enriched.mode,
          animal_id: enriched.animalId,
          biome_id: enriched.biomeId,
          score: enriched.score,
          round: enriched.round,
          victory: enriched.victory,
          comment: enriched.comment,
          sheet_synced: Boolean(enriched.sheetSynced),
          spreadsheet_id: enriched.spreadsheetId ?? null,
        },
        { onConflict: 'id' },
      );
      if (!error) savedToSupabase = true;
    } catch {
      // ignore cleanly
    }
  }

  // 3. Express backend fallback (safely skips static GitHub Pages 404 HTML)
  const apiRes = await fetchJsonSafe<{
    syncedSupabase?: boolean;
    syncedSheetWebhook?: boolean;
  }>('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(enriched),
  });
  if (apiRes.ok && apiRes.data) {
    savedToServer = true;
    if (apiRes.data.syncedSupabase) savedToSupabase = true;
    if (apiRes.data.syncedSheetWebhook) savedToGoogleSheet = true;
  }

  return {
    savedToSupabase,
    savedToServer,
    savedToGoogleSheet,
  };
}
