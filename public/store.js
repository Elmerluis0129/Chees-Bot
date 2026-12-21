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

import { browserApiFetch, readBrowserGames, readBrowserPrefs } from "./local-api.js";

const SETTINGS_KEY = "cheesbot-settings";
const TUTORIAL_KEY = "cheesbot-tutorial-seen";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let client = null;
let cloud = false;
let account = null;
let cachedState = {
  maxGames: 10,
  settings: {},
  tutorialSeen: "",
};

function cloudReady() {
  return cloud && !!client && !!account;
}

function isRealUser(user) {
  return !!user && user.is_anonymous !== true;
}

function accountFromUser(user) {
  if (!isRealUser(user)) return null;
  return {
    id: user.id,
    email: user.email || "",
    provider: user.app_metadata?.provider || "email",
  };
}

function cleanEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function assertCredentials(email, password) {
  const clean = cleanEmail(email);
  if (!EMAIL_RE.test(clean) || clean.length > 120) {
    throw new Error("Escribe un correo válido.");
  }
  if (typeof password !== "string" || password.length < 8 || password.length > 72) {
    throw new Error("La contraseña debe tener entre 8 y 72 caracteres.");
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new Error("La contraseña debe incluir letras y números.");
  }
  return clean;
}

function safeGameId(id) {
  const value = String(id || "");
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(value)) throw new Error("Identificador de partida inválido");
  return value;
}

async function currentUserId() {
  const { data, error } = await client.auth.getUser();
  if (error || !isRealUser(data.user)) throw new Error("Inicia sesión para usar la base de datos");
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
    const { error } = await client.from("games").delete().in("id", extra.map((game) => safeGameId(game.id)));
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

function localState() {
  cachedState = {
    maxGames: readBrowserPrefs().maxGames,
    settings: readLocalSettings(),
    tutorialSeen: readLocalTutorial(),
  };
  return { ...cachedState, account: null, cloud: false };
}

async function readExistingGames() {
  const browserGames = readBrowserGames();
  if (browserGames.length) return browserGames;
  if (location.hostname !== "localhost" && location.hostname !== "127.0.0.1") return [];
  try {
    const response = await fetch("/api/games");
    const type = response.headers.get("content-type") || "";
    if (response.ok && type.includes("application/json")) {
      const data = await response.json();
      if (Array.isArray(data.games)) return data.games;
    }
  } catch {
    // Si el servidor local no responde, el invitado sigue con el navegador.
  }
  return [];
}

async function migrateBrowserData() {
  const remoteGames = await listGames();
  if (!remoteGames.length) {
    const existing = await readExistingGames();
    if (existing.length) {
      const userId = await currentUserId();
      const rows = existing
        .filter((game) => game && typeof game.pgn === "string" && game.pgn.trim())
        .map((game) => ({
          user_id: userId,
          id: safeGameId(game.id),
          payload: game,
          saved_at: game.savedAt || new Date().toISOString(),
        }));
      if (rows.length) {
        const { error } = await client.from("games").upsert(rows);
        if (error) throw error;
      }
    }
  }

  const row = await readStateRow();
  if (!row) {
    await writeState({
      maxGames: readBrowserPrefs().maxGames,
      settings: readLocalSettings(),
      tutorialSeen: readLocalTutorial(),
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

async function seedBrowserFromLocalServer() {
  if (location.hostname !== "localhost" && location.hostname !== "127.0.0.1") return;
  if (readBrowserGames().length) return;
  const existing = await readExistingGames();
  for (const game of existing) {
    if (game?.pgn) browserApiFetch("/api/games", { method: "POST", body: JSON.stringify(game) });
  }
}

async function ensureClient() {
  if (client || !SUPABASE_URL || !SUPABASE_ANON_KEY) return client;
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm");
  client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: "pkce",
    },
  });
  return client;
}

async function activateSession(user) {
  account = accountFromUser(user);
  cloud = !!account;
  if (!cloud) return localState();
  await migrateBrowserData();
  return { ...cachedState, account, cloud: true };
}

export function getAccount() {
  return account;
}

export function usesCloudStorage() {
  return cloudReady();
}

export async function initStore() {
  try {
    await ensureClient();
    if (!client) {
      await seedBrowserFromLocalServer();
      return localState();
    }
    const { data } = await client.auth.getSession();
    const user = data.session?.user;
    if (user && !isRealUser(user)) {
      await client.auth.signOut();
    }
    if (isRealUser(user)) return activateSession(user);
    await seedBrowserFromLocalServer();
    return localState();
  } catch (error) {
    console.warn("No se pudo abrir la sesión:", error.message || error);
    cloud = false;
    account = null;
    await seedBrowserFromLocalServer();
    return localState();
  }
}

export async function signUpWithEmail(email, password) {
  await ensureClient();
  if (!client) throw new Error("El registro no está disponible ahora.");
  const clean = assertCredentials(email, password);
  const { data, error } = await client.auth.signUp({
    email: clean,
    password,
    options: { emailRedirectTo: location.origin },
  });
  if (error) throw new Error(error.message || "No se pudo crear la cuenta.");
  if (data.session?.user && isRealUser(data.session.user)) {
    return activateSession(data.session.user);
  }
  return { pendingConfirmation: true, account: null, cloud: false };
}

export async function signInWithEmail(email, password) {
  await ensureClient();
  if (!client) throw new Error("El inicio de sesión no está disponible ahora.");
  const clean = assertCredentials(email, password);
  const { data, error } = await client.auth.signInWithPassword({ email: clean, password });
  if (error) throw new Error("Correo o contraseña incorrectos.");
  if (!isRealUser(data.user)) throw new Error("Esta cuenta no puede guardar en la base de datos.");
  return activateSession(data.user);
}

async function googleEnabled() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_ANON_KEY },
    });
    if (!response.ok) return false;
    const settings = await response.json();
    return settings?.external?.google === true;
  } catch {
    return false;
  }
}

export async function signInWithGoogle() {
  await ensureClient();
  if (!client) throw new Error("El inicio con Google no está disponible ahora.");
  if (!(await googleEnabled())) {
    throw new Error("El acceso con Google todavía no está activado. Mientras tanto puedes crear una cuenta con correo.");
  }
  const { error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.origin },
  });
  if (error) throw new Error("No se pudo entrar con Google.");
}

export async function signOutAccount() {
  if (client) await client.auth.signOut();
  cloud = false;
  account = null;
  return localState();
}

export async function loadUserState() {
  if (!cloudReady()) return localState();
  const row = await readStateRow();
  if (row) {
    cachedState = {
      maxGames: [10, 20, 50].includes(Number(row.max_games)) ? Number(row.max_games) : 10,
      settings: row.settings && typeof row.settings === "object" ? row.settings : {},
      tutorialSeen: row.tutorial_seen || "",
    };
  }
  return { ...cachedState, account, cloud: true };
}

export async function saveUserSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // El tablero sigue usable aunque el navegador bloquee el almacenamiento local.
  }
  if (!cloudReady()) return;
  await writeState({ settings });
}

export async function saveTutorialSeen(answer) {
  try {
    localStorage.setItem(TUTORIAL_KEY, answer);
  } catch {
    // El recorrido sigue disponible con el botón.
  }
  if (!cloudReady()) return;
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
      id: safeGameId(body.id),
      payload: body,
      saved_at: body.savedAt || new Date().toISOString(),
    });
    if (error) throw error;
    const state = await loadUserState();
    return jsonResponse({ games: await trimGames(state.maxGames) });
  }

  if (url === "/api/games" && method === "DELETE") {
    const userId = await currentUserId();
    const { error } = await client.from("games").delete().eq("user_id", userId);
    if (error) throw error;
    return jsonResponse({ games: [] });
  }

  if (url.startsWith("/api/games/") && method === "DELETE") {
    const id = safeGameId(decodeURIComponent(url.slice("/api/games/".length)));
    const { error } = await client.from("games").delete().eq("id", id);
    if (error) throw error;
    const state = await loadUserState();
    return jsonResponse({ games: await trimGames(state.maxGames) });
  }

  if (url.startsWith("/api/games/") && method === "PUT") {
    const id = safeGameId(decodeURIComponent(url.slice("/api/games/".length)));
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
  if (cloudReady()) return supabaseResponse(path, options);
  return browserApiFetch(path, options);
}
