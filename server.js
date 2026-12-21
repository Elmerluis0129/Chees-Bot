const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT) || 3780;
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, "public");
const ENGINE_DIR = "C:\\Users\\elmer\\Downloads\\stockfish-windows-x86-64-universal\\stockfish";
const ENGINE_PATH = path.join(ENGINE_DIR, "stockfish-windows-x86-64-universal.exe");
const CHESS_JS = path.join(ROOT, "node_modules", "chess.js", "dist", "esm", "chess.js");
const DATA_DIR = path.join(ROOT, "data");
const GAMES_FILE = path.join(DATA_DIR, "games.json");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

function sendFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(err.code === "ENOENT" ? 404 : 500);
      res.end(err.code === "ENOENT" ? "No encontrado" : "Error interno");
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(data);
  });
}

function readGames() {
  try {
    const parsed = JSON.parse(fs.readFileSync(GAMES_FILE, "utf8"));
    return Array.isArray(parsed.games) ? parsed.games : [];
  } catch {
    return [];
  }
}

const PREFS_FILE = path.join(DATA_DIR, "prefs.json");

function readMaxGames() {
  try {
    const parsed = JSON.parse(fs.readFileSync(PREFS_FILE, "utf8"));
    const max = Number(parsed.maxGames);
    return [10, 20, 50].includes(max) ? max : 10;
  } catch {
    return 10;
  }
}

function writeMaxGames(maxGames) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PREFS_FILE, JSON.stringify({ maxGames }, null, 2));
}

function writeGames(games) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(GAMES_FILE, JSON.stringify({ games: games.slice(0, readMaxGames()) }, null, 2));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

const server = http.createServer(async (req, res) => {
  const url = decodeURIComponent((req.url || "/").split("?")[0]);

  if (url === "/api/prefs" && req.method === "GET") {
    sendJson(res, 200, { maxGames: readMaxGames() });
    return;
  }

  if (url === "/api/prefs" && req.method === "PUT") {
    try {
      const body = JSON.parse(await readBody(req));
      const maxGames = [10, 20, 50].includes(Number(body.maxGames)) ? Number(body.maxGames) : 10;
      writeMaxGames(maxGames);
      writeGames(readGames());
      sendJson(res, 200, { maxGames, games: readGames() });
    } catch {
      sendJson(res, 400, { error: "No se pudo guardar el límite" });
    }
    return;
  }

  if (url === "/api/games" && req.method === "GET") {
    sendJson(res, 200, { games: readGames(), maxGames: readMaxGames() });
    return;
  }

  if (url === "/api/games" && req.method === "POST") {
    try {
      const game = JSON.parse(await readBody(req));
      if (!game || typeof game.pgn !== "string" || !game.pgn.trim()) {
        sendJson(res, 400, { error: "Falta el PGN" });
        return;
      }
      const games = readGames().filter((item) => item.id !== game.id);
      games.unshift(game);
      writeGames(games);
      sendJson(res, 200, { games: readGames() });
    } catch {
      sendJson(res, 400, { error: "No se pudo guardar la partida" });
    }
    return;
  }

  if (url === "/api/games" && req.method === "DELETE") {
    writeGames([]);
    sendJson(res, 200, { games: [] });
    return;
  }

  if (url.startsWith("/api/games/") && req.method === "DELETE") {
    try {
      const id = url.slice("/api/games/".length);
      const games = readGames().filter((item) => item.id !== id);
      writeGames(games);
      sendJson(res, 200, { games: readGames() });
    } catch {
      sendJson(res, 400, { error: "No se pudo borrar la partida" });
    }
    return;
  }

  if (url.startsWith("/api/games/") && req.method === "PUT") {
    try {
      const id = url.slice("/api/games/".length);
      const patch = JSON.parse(await readBody(req));
      const games = readGames();
      const index = games.findIndex((item) => item.id === id);
      if (index < 0) {
        sendJson(res, 404, { error: "Partida no encontrada" });
        return;
      }
      games[index] = { ...games[index], ...patch, id };
      writeGames(games);
      sendJson(res, 200, { game: games[index] });
    } catch {
      sendJson(res, 400, { error: "No se pudo actualizar la partida" });
    }
    return;
  }

  if (url === "/vendor/chess.js") {
    sendFile(res, CHESS_JS);
    return;
  }

  const relative = url === "/" ? "/index.html" : url === "/privacidad" ? "/privacidad.html" : url === "/terminos" ? "/terminos.html" : url;
  const filePath = path.normalize(path.join(PUBLIC, relative));
  if (!filePath.startsWith(PUBLIC)) {
    res.writeHead(403);
    res.end("Prohibido");
    return;
  }
  sendFile(res, filePath);
});

class UciEngine {
  constructor(exePath, cwd) {
    this.exePath = exePath;
    this.cwd = cwd;
    this.proc = null;
    this.buffer = "";
    this.waiters = [];
    this.listeners = new Set();
    this.ready = false;
    this.searching = false;
    this.stopping = false;
    this.name = "CheesBot";
  }

  onLine(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(line) {
    for (const fn of this.listeners) fn(line);
    this.waiters = this.waiters.filter((waiter) => {
      if (waiter.match(line)) {
        waiter.resolve(line);
        return false;
      }
      return true;
    });
  }

  start() {
    if (!fs.existsSync(this.exePath)) {
      throw new Error(`No se encontró el motor en ${this.exePath}`);
    }

    this.proc = spawn(this.exePath, [], {
      cwd: this.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", (chunk) => {
      this.buffer += chunk;
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop();
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) this.emit(trimmed);
      }
    });

    this.proc.stderr.setEncoding("utf8");
    this.proc.stderr.on("data", (chunk) => {
      const text = String(chunk).trim();
      if (text) console.error("[CheesBot]", text);
    });

    this.proc.on("exit", (code) => {
      this.ready = false;
      this.searching = false;
      this.emit(`engine-exit ${code}`);
      console.error(`CheesBot terminó con código ${code}`);
      if (!this.stopping) {
        this.init()
          .then(() => console.log(`Motor reiniciado: ${this.name}`))
          .catch((err) => console.error("No se pudo reiniciar CheesBot:", err.message));
      }
    });
  }

  send(cmd) {
    if (!this.proc || !this.proc.stdin.writable) {
      throw new Error("El motor no está disponible");
    }
    this.proc.stdin.write(cmd + "\n");
  }

  waitFor(predicate, timeoutMs = 15000) {
    const match = typeof predicate === "string" ? (line) => line === predicate || line.startsWith(predicate) : predicate;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        reject(new Error("El motor no respondió a tiempo"));
      }, timeoutMs);
      const waiter = {
        match,
        resolve: (line) => {
          clearTimeout(timer);
          resolve(line);
        },
      };
      this.waiters.push(waiter);
    });
  }

  async init() {
    this.start();
    const uciDone = this.waitFor("uciok");
    const named = this.waitFor((line) => line.startsWith("id name "));
    this.send("uci");
    const idLine = await named;
    this.name = "CheesBot";
    await uciDone;
    this.send("setoption name Threads value 4");
    this.send("setoption name Hash value 128");
    const ready = this.waitFor("readyok");
    this.send("isready");
    await ready;
    this.ready = true;
  }

  async newGame() {
    if (this.searching) await this.stop();
    this.send("ucinewgame");
    const ready = this.waitFor("readyok");
    this.send("isready");
    await ready;
  }

  async stop() {
    if (!this.searching) return null;
    const stopped = this.waitFor((l) => l.startsWith("bestmove "), 20000);
    this.send("stop");
    const line = await stopped;
    this.searching = false;
    return line;
  }

  async search({ moves = [], fen = null, movetime = 1000, depth = null }, onInfo) {
    if (this.searching) await this.stop();

    const positionCmd = fen
      ? `position fen ${fen}${moves.length ? " moves " + moves.join(" ") : ""}`
      : `position startpos${moves.length ? " moves " + moves.join(" ") : ""}`;

    this.send(positionCmd);

    const goParts = ["go"];
    if (depth) goParts.push(`depth ${depth}`);
    if (movetime) goParts.push(`movetime ${Math.max(50, movetime)}`);
    if (goParts.length === 1) goParts.push("movetime 1000");
    const goCmd = goParts.join(" ");
    this.searching = true;

    const result = new Promise((resolve, reject) => {
      const off = this.onLine((line) => {
        if (line.startsWith("info ") && onInfo) onInfo(parseInfo(line));
        if (line.startsWith("bestmove ")) {
          off();
          this.searching = false;
          const parts = line.split(/\s+/);
          resolve({ bestmove: parts[1], ponder: parts[3] || null });
        }
        if (line.startsWith("engine-exit")) {
          off();
          this.searching = false;
          reject(new Error("El motor se cerró durante la búsqueda"));
        }
      });
    });

    this.send(goCmd);
    return result;
  }
}

function parseInfo(line) {
  const info = { raw: line };
  const depth = line.match(/\bdepth (\d+)/);
  const scoreCp = line.match(/\bscore cp (-?\d+)/);
  const scoreMate = line.match(/\bscore mate (-?\d+)/);
  const nodes = line.match(/\bnodes (\d+)/);
  const nps = line.match(/\bnps (\d+)/);
  const time = line.match(/\btime (\d+)/);
  const multipv = line.match(/\bmultipv (\d+)/);
  const pv = line.match(/\bpv (.+)$/);

  if (depth) info.depth = Number(depth[1]);
  if (scoreCp) info.score = Number(scoreCp[1]);
  if (scoreMate) info.mate = Number(scoreMate[1]);
  if (nodes) info.nodes = Number(nodes[1]);
  if (nps) info.nps = Number(nps[1]);
  if (time) info.time = Number(time[1]);
  if (multipv) info.multipv = Number(multipv[1]);
  if (pv) info.pv = pv[1].trim().split(/\s+/);
  return info;
}

const engine = new UciEngine(ENGINE_PATH, ENGINE_DIR);
const wss = new WebSocketServer({ server });

let engineQueue = Promise.resolve();

function enqueue(task) {
  const run = engineQueue.then(task, task);
  engineQueue = run.catch(() => {});
  return run;
}

wss.on("connection", (ws) => {
  ws.send(JSON.stringify({
    type: "ready",
    name: "CheesBot",
    engineReady: engine.ready,
  }));

  ws.on("message", (raw) => {
    let preview;
    try {
      preview = JSON.parse(String(raw));
    } catch {
      ws.send(JSON.stringify({ type: "error", message: "Mensaje inválido" }));
      return;
    }

    if (preview.type === "stop") {
      engine.stop()
        .then((line) => ws.send(JSON.stringify({ type: "stopped", line })))
        .catch((err) => ws.send(JSON.stringify({ type: "error", message: err.message || String(err) })));
      return;
    }

    enqueue(() => handleMessage(ws, preview));
  });
});

async function handleMessage(ws, msg) {
  try {
    if (msg.type === "newgame") {
      await engine.newGame();
      ws.send(JSON.stringify({ type: "newgame-ok" }));
      return;
    }

    if (msg.type === "config") {
      if (engine.searching) await engine.stop();
      if (msg.threads) engine.send(`setoption name Threads value ${Number(msg.threads)}`);
      if (msg.hash) engine.send(`setoption name Hash value ${Number(msg.hash)}`);
      engine.send("isready");
      await engine.waitFor("readyok");
      ws.send(JSON.stringify({ type: "config-ok" }));
      return;
    }

    if (msg.type === "search") {
      const searchId = msg.searchId;
      if (msg.threads) {
        engine.send(`setoption name Threads value ${Number(msg.threads)}`);
      }
      const result = await engine.search(
        {
          moves: Array.isArray(msg.moves) ? msg.moves : [],
          fen: msg.fen || null,
          movetime: msg.movetime,
          depth: msg.depth,
        },
        (info) => {
          if (info.multipv && info.multipv !== 1) return;
          ws.send(JSON.stringify({ type: "info", searchId, ...info }));
        }
      );
      ws.send(JSON.stringify({ type: "bestmove", searchId, ...result }));
    }
  } catch (err) {
    ws.send(JSON.stringify({ type: "error", message: err.message || String(err) }));
  }
}

async function main() {
  try {
    await engine.init();
    console.log(`Motor listo: ${engine.name}`);
  } catch (err) {
    console.error("No se pudo iniciar CheesBot:", err.message);
    process.exit(1);
  }

  server.listen(PORT, "127.0.0.1", () => {
    console.log(`Interfaz lista en http://127.0.0.1:${PORT}`);
  });
}

process.on("SIGINT", () => {
  engine.stopping = true;
  try { engine.send("quit"); } catch {}
  process.exit(0);
});

main();
