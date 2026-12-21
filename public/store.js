import { SUPABASE_URL as FALLBACK_URL, SUPABASE_ANON_KEY as FALLBACK_KEY } from "./supabase-config.js";

let SUPABASE_URL = FALLBACK_URL;
let SUPABASE_ANON_KEY = FALLBACK_KEY;

try {
  const runtime = await import("./supabase-runtime.js");
  if (runtime.SUPABASE_URL && runtime.SUPABASE_ANON_KEY) {
    SUPABASE_URL = runtime.SUPABASE_URL;
    SUPABASE_ANON_KEY = runtime.SUPABASE_ANON_KEY;
  }
} catch {
  // Sin archivo local, se usan las variables vacías del repositorio.
}
import { apiFetch as localApiFetch, readBrowserGames, readBrowserPrefs } from "./local-api.js";

const SETTINGS_KEY = "cheesbot-settings";
const TUTORIAL_KEY = "cheesbot-tutorial-seen";

let client = null;
let cachedState = {
  maxGames: 10,
  settings: {},
  tutorialSeen: "",
};

function supabaseReady() {
  return !!client;
}

async function currentUserId() {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error("No hay sesión de Supabase");
  return data.user.id;
}

async function listGames() {
  const { data, error } = await client
    .from("games")
    .select("payload, saved_at")
    .order("saved_at", { ascending: false });
  if (error) throw error;
  return (data || []).map((row) => row.payload).filter(Boolean);
}

async function readStateRow() {
  const userId = await currentUserId();
  const { data, error } = await client
    .from("user_state")
    .select("max_games, settings, tutorial_seen")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function writeState(patch) {
  const userId = await currentUserId();
  cachedState = {
    maxGames: patch.maxGames ?? cachedState.maxGames,
    settings: patch.settings ?? cachedState.settings,
    tutorialSeen: patch.tutorialSeen ?? cachedState.tutorialSeen,
  };
  const { error } = await client.from("user_state").upsert({
    user_id: userId,
    max_games: cachedState.maxGames,
    settings: cachedState.settings,
    tutorial_seen: cachedState.tutorialSeen,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
  return cachedState;
}

async function trimGames(maxGames) {
  const games = await listGames();
  const extra = games.slice(maxGames);
  if (extra.length) {
    const { error } = await client.from("games").delete().in("id", extra.map((game) => game.id));
    if (error) throw error;
  }
  return games.slice(0, maxGames);
}

function readLocalSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null") || {};
  } catch {
    return {};
  }
}

function readLocalTutorial() {
  try {
    return localStorage.getItem(TUTORIAL_KEY) || "";
  } catch {
    return "";
  }
}

async function readExistingGames() {
  try {
    const response = await fetch("/api/games");
    const type = response.headers.get("content-type") || "";
    if (response.ok && type.includes("application/json")) {
      const data = await response.json();
      if (Array.isArray(data.games) && data.games.length) return data.games;
    }
  } catch {
    // En Vercel no existe la API de disco.
  }
  return readBrowserGames();
}

async function migrateLocalData() {
  const remoteGames = await listGames();
  if (!remoteGames.length) {
    const existing = await readExistingGames();
    if (existing.length) {
      const userId = await currentUserId();
      const rows = existing.map((game) => ({
        user_id: userId,
        id: String(game.id),
        payload: game,
        saved_at: game.savedAt || new Date().toISOString(),
      }));
      const { error } = await client.from("games").upsert(rows);
      if (error) throw error;
    }
  }

  const row = await readStateRow();
  const localPrefs = readBrowserPrefs();
  const localSettings = readLocalSettings();
  const localTutorial = readLocalTutorial();
  if (!row) {
    await writeState({
      maxGames: localPrefs.maxGames,
      settings: localSettings,
      tutorialSeen: localTutorial,
    });
  } else {
    cachedState = {
      maxGames: [10, 20, 50].includes(Number(row.max_games)) ? Number(row.max_games) : 10,
      settings: row.settings && typeof row.settings === "object" ? row.settings : {},
      tutorialSeen: row.tutorial_seen || "",
    };
  }
  await trimGames(cachedState.maxGames);
}

export async function initStore() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  try {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm");
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const { data } = await client.auth.getSession();
    if (!data.session) {
      const { error } = await client.auth.signInAnonymously();
      if (error) throw error;
    }
    await migrateLocalData();
    return { ...cachedState };
  } catch (error) {
    console.warn("Supabase no está disponible:", error.message || error);
    client = null;
    return null;
  }
}

export async function loadUserState() {
  if (!supabaseReady()) {
    return {
      maxGames: readBrowserPrefs().maxGames,
      settings: readLocalSettings(),
      tutorialSeen: readLocalTutorial(),
    };
  }
  const row = await readStateRow();
  if (row) {
    cachedState = {
      maxGames: [10, 20, 50].includes(Number(row.max_games)) ? Number(row.max_games) : 10,
      settings: row.settings && typeof row.settings === "object" ? row.settings : {},
      tutorialSeen: row.tutorial_seen || "",
    };
  }
  return { ...cachedState };
}

export async function saveUserSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // El tablero sigue usable aunque el navegador bloquee el almacenamiento local.
  }
  if (!supabaseReady()) return;
  await writeState({ settings });
}

export async function saveTutorialSeen(answer) {
  try {
    localStorage.setItem(TUTORIAL_KEY, answer);
  } catch {
    // El recorrido sigue disponible con el botón.
  }
  if (!supabaseReady()) return;
  await writeState({ tutorialSeen: answer });
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

async function supabaseResponse(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const url = path.split("?")[0];
  const body = options.body ? JSON.parse(String(options.body)) : {};

  if (url === "/api/prefs" && method === "GET") {
    const state = await loadUserState();
    return jsonResponse({ maxGames: state.maxGames });
  }

  if (url === "/api/prefs" && method === "PUT") {
    const maxGames = [10, 20, 50].includes(Number(body.maxGames)) ? Number(body.maxGames) : 10;
    await writeState({ maxGames });
    const games = await trimGames(maxGames);
    return jsonResponse({ maxGames, games });
  }

  if (url === "/api/games" && method === "GET") {
    const state = await loadUserState();
    const games = await trimGames(state.maxGames);
    return jsonResponse({ games, maxGames: state.maxGames });
  }

  if (url === "/api/games" && method === "POST") {
    if (!body || typeof body.pgn !== "string" || !body.pgn.trim()) {
      return jsonResponse({ error: "Falta el PGN" }, 400);
    }
    const userId = await currentUserId();
    const { error } = await client.from("games").upsert({
      user_id: userId,
      id: String(body.id),
      payload: body,
      saved_at: body.savedAt || new Date().toISOString(),
    });
    if (error) throw error;
    const state = await loadUserState();
    return jsonResponse({ games: await trimGames(state.maxGames) });
  }

  if (url === "/api/games" && method === "DELETE") {
    const { error } = await client.from("games").delete().neq("id", "");
    if (error) throw error;
    return jsonResponse({ games: [] });
  }

  if (url.startsWith("/api/games/") && method === "DELETE") {
    const id = decodeURIComponent(url.slice("/api/games/".length));
    const { error } = await client.from("games").delete().eq("id", id);
    if (error) throw error;
    const state = await loadUserState();
    return jsonResponse({ games: await trimGames(state.maxGames) });
  }

  if (url.startsWith("/api/games/") && method === "PUT") {
    const id = decodeURIComponent(url.slice("/api/games/".length));
    const games = await listGames();
    const current = games.find((game) => game.id === id);
    if (!current) return jsonResponse({ error: "Partida no encontrada" }, 404);
    const payload = { ...current, ...body, id };
    const userId = await currentUserId();
    const { error } = await client.from("games").upsert({
      user_id: userId,
      id,
      payload,
      saved_at: payload.savedAt || new Date().toISOString(),
    });
    if (error) throw error;
    return jsonResponse({ game: payload });
  }

  return jsonResponse({ error: "No encontrado" }, 404);
}

export async function apiFetch(path, options = {}) {
  if (supabaseReady()) return supabaseResponse(path, options);
  return localApiFetch(path, options);
}
