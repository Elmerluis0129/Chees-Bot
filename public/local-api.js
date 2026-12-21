const GAMES_KEY = "cheesbot.games";
const PREFS_KEY = "cheesbot.prefs";

function readMaxGames() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    const max = Number(parsed.maxGames);
    return [10, 20, 50].includes(max) ? max : 10;
  } catch {
    return 10;
  }
}

function writeMaxGames(maxGames) {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ maxGames }));
}

function readGames() {
  try {
    const parsed = JSON.parse(localStorage.getItem(GAMES_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeGames(games) {
  localStorage.setItem(GAMES_KEY, JSON.stringify(games.slice(0, readMaxGames())));
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

function parseBody(options) {
  if (!options?.body) return {};
  return JSON.parse(String(options.body));
}

function localResponse(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const url = path.split("?")[0];

  if (url === "/api/prefs" && method === "GET") {
    return jsonResponse({ maxGames: readMaxGames() });
  }

  if (url === "/api/prefs" && method === "PUT") {
    const body = parseBody(options);
    const maxGames = [10, 20, 50].includes(Number(body.maxGames)) ? Number(body.maxGames) : 10;
    writeMaxGames(maxGames);
    writeGames(readGames());
    return jsonResponse({ maxGames, games: readGames() });
  }

  if (url === "/api/games" && method === "GET") {
    return jsonResponse({ games: readGames(), maxGames: readMaxGames() });
  }

  if (url === "/api/games" && method === "POST") {
    const game = parseBody(options);
    if (!game || typeof game.pgn !== "string" || !game.pgn.trim()) {
      return jsonResponse({ error: "Falta el PGN" }, 400);
    }
    const games = readGames().filter((item) => item.id !== game.id);
    games.unshift(game);
    writeGames(games);
    return jsonResponse({ games: readGames() });
  }

  if (url === "/api/games" && method === "DELETE") {
    writeGames([]);
    return jsonResponse({ games: [] });
  }

  if (url.startsWith("/api/games/") && method === "DELETE") {
    const id = decodeURIComponent(url.slice("/api/games/".length));
    writeGames(readGames().filter((item) => item.id !== id));
    return jsonResponse({ games: readGames() });
  }

  if (url.startsWith("/api/games/") && method === "PUT") {
    const id = decodeURIComponent(url.slice("/api/games/".length));
    const patch = parseBody(options);
    const games = readGames();
    const index = games.findIndex((item) => item.id === id);
    if (index < 0) return jsonResponse({ error: "Partida no encontrada" }, 404);
    games[index] = { ...games[index], ...patch, id };
    writeGames(games);
    return jsonResponse({ game: games[index] });
  }

  return jsonResponse({ error: "No encontrado" }, 404);
}

export function readBrowserGames() {
  return readGames();
}

export function readBrowserPrefs() {
  return { maxGames: readMaxGames() };
}

export function browserApiFetch(path, options = {}) {
  return localResponse(path, options);
}

export async function apiFetch(path, options = {}) {
  try {
    const response = await fetch(path, options);
    const type = response.headers.get("content-type") || "";
    if (response.ok && type.includes("application/json")) return response;
  } catch {
    // En Vercel no hay API de disco: las partidas quedan en este navegador.
  }
  return localResponse(path, options);
}
