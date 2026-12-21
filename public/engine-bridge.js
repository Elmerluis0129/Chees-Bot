const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 3;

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

export function usesBrowserEngine() {
  return location.hostname !== "localhost" && location.hostname !== "127.0.0.1";
}

export function createBrowserEngine() {
  const listeners = { open: [], message: [], close: [], error: [] };
  const waiters = [];
  let name = "CheesBot";
  let searching = false;
  let currentSearchId = null;
  let queue = Promise.resolve();
  let worker = null;

  const socket = {
    readyState: CONNECTING,
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    send(raw) {
      handle(JSON.parse(String(raw)));
    },
    close() {
      socket.readyState = CLOSED;
      try { worker?.terminate(); } catch {}
      emit("close", {});
    },
  };

  function emit(type, event) {
    for (const fn of listeners[type] || []) fn(event);
  }

  function reply(payload) {
    emit("message", { data: JSON.stringify(payload) });
  }

  function waitFor(predicate, timeoutMs = 20000) {
    const match = typeof predicate === "string"
      ? (line) => line === predicate || line.startsWith(predicate)
      : predicate;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = waiters.indexOf(waiter);
        if (index >= 0) waiters.splice(index, 1);
        reject(new Error("El motor no respondió a tiempo"));
      }, timeoutMs);
      const waiter = {
        match,
        resolve(line) {
          clearTimeout(timer);
          resolve(line);
        },
      };
      waiters.push(waiter);
    });
  }

  function onLine(line) {
    if (line.startsWith("id name ")) name = line.slice(8);
    for (const waiter of [...waiters]) {
      if (waiter.match(line)) {
        const index = waiters.indexOf(waiter);
        if (index >= 0) waiters.splice(index, 1);
        waiter.resolve(line);
      }
    }
    if (searching && line.startsWith("info ") && currentSearchId != null) {
      const info = parseInfo(line);
      if (!info.multipv || info.multipv === 1) {
        reply({ type: "info", searchId: currentSearchId, ...info });
      }
    }
  }

  worker = new Worker("/engine/cheesbot-engine.js");
  worker.onmessage = (event) => {
    const line = String(event.data || "").trim();
    if (line) onLine(line);
  };
  worker.onerror = () => {
    reply({ type: "error", message: "No se pudo cargar CheesBot en el navegador" });
  };

  async function init() {
    const uciDone = waitFor("uciok", 30000);
    const named = waitFor((line) => line.startsWith("id name "), 30000);
    worker.postMessage("uci");
    await named;
    await uciDone;
    worker.postMessage("setoption name Hash value 32");
    const ready = waitFor("readyok", 30000);
    worker.postMessage("isready");
    await ready;
    socket.readyState = OPEN;
    emit("open", {});
    reply({ type: "ready", name, engineReady: true });
  }

  init().catch((err) => {
    reply({ type: "ready", name, engineReady: false });
    reply({ type: "error", message: err.message || String(err) });
  });

  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  async function stopSearch() {
    if (!searching) return null;
    const stopped = waitFor((line) => line.startsWith("bestmove "), 20000);
    worker.postMessage("stop");
    const line = await stopped;
    searching = false;
    return line;
  }

  function handle(msg) {
    if (msg.type === "stop") {
      stopSearch()
        .then((line) => reply({ type: "stopped", line }))
        .catch((err) => reply({ type: "error", message: err.message || String(err) }));
      return;
    }

    enqueue(async () => {
      try {
        if (msg.type === "newgame") {
          if (searching) await stopSearch();
          worker.postMessage("ucinewgame");
          const ready = waitFor("readyok");
          worker.postMessage("isready");
          await ready;
          reply({ type: "newgame-ok" });
          return;
        }

        if (msg.type === "config") {
          reply({ type: "config-ok" });
          return;
        }

        if (msg.type === "search") {
          if (searching) await stopSearch();
          const searchId = msg.searchId;
          currentSearchId = searchId;
          const moves = Array.isArray(msg.moves) ? msg.moves : [];
          const positionCmd = msg.fen
            ? `position fen ${msg.fen}${moves.length ? " moves " + moves.join(" ") : ""}`
            : `position startpos${moves.length ? " moves " + moves.join(" ") : ""}`;
          worker.postMessage(positionCmd);

          const goParts = ["go"];
          if (msg.depth) goParts.push(`depth ${msg.depth}`);
          if (msg.movetime) goParts.push(`movetime ${Math.max(50, msg.movetime)}`);
          if (goParts.length === 1) goParts.push("movetime 1000");

          searching = true;
          const best = waitFor((line) => line.startsWith("bestmove "), 60000);
          worker.postMessage(goParts.join(" "));
          const line = await best;
          searching = false;
          const parts = line.split(/\s+/);
          reply({ type: "bestmove", searchId, bestmove: parts[1], ponder: parts[3] || null });
        }
      } catch (err) {
        searching = false;
        reply({ type: "error", message: err.message || String(err) });
      }
    });
  }

  return socket;
}
