import { Chess } from "/vendor/chess.js";
import { pieceMarkup, setPieceStyle } from "./pieces.js";
import { openingName } from "./openings.js";
import { MATE_GROUPS, MATE_PUZZLES } from "./mates.js";
import { createBrowserEngine, usesBrowserEngine } from "./engine-bridge.js";
import {
  apiFetch,
  getAccount,
  initStore,
  saveTutorialSeen,
  saveUserSettings,
  signInWithEmail,
  signInWithGoogle,
  signOutAccount,
  signUpWithEmail,
  usesCloudStorage,
} from "./store.js";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const PIECE_ORDER = ["q", "r", "b", "n", "p"];
const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const PIECE_NAME = { p: "peón", n: "caballo", b: "alfil", r: "torre", q: "dama", k: "rey" };
const ANALYSIS_LEVELS = {
  easy: { depth: 8, movetime: 180, threads: 1 },
  medium: { depth: 12, movetime: 320, threads: 2 },
  hard: { depth: 14, movetime: 550, threads: 4 },
  max: { depth: 16, movetime: 800, threads: 4 },
};
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const boardEl = document.getElementById("board");
const moveListEl = document.getElementById("move-list");
const thinkingEl = document.getElementById("thinking");
const promoEl = document.getElementById("promo");
const resignEl = document.getElementById("resign");
const confirmEl = document.getElementById("confirm");
const hintArrowEl = document.getElementById("hint-arrow");
const hintShapeEl = document.getElementById("hint-shape");
const resultEl = document.getElementById("result");
const resultTextEl = document.getElementById("result-text");
const engineStatusEl = document.getElementById("engine-status");
const turnLabelEl = document.getElementById("turn-label");
const fxBannerEl = document.getElementById("fx-banner");
const soundBtn = document.getElementById("btn-sound");
const SETTINGS_KEY = "cheesbot-settings";

function publicEngineText(text) {
  return String(text || "").replaceAll("Stockfish", "CheesBot");
}
const BOARD_THEMES = {
  clasico: { light: "#f6f1e6", dark: "#3f4d47" },
  madera: { light: "#f0d9b5", dark: "#b58863" },
  azul: { light: "#dee3e6", dark: "#8ca2ad" },
  verde: { light: "#ffffdd", dark: "#86a666" },
};

const LEVELS = {
  easy: { label: "Fácil", detail: "Fácil · el motor mira poco y juega rápido", depth: 3, movetime: 250, threads: 1 },
  medium: { label: "Medio", detail: "Medio · el motor piensa con más cuidado", depth: 8, movetime: 900, threads: 2 },
  hard: { label: "Difícil", detail: "Difícil · búsqueda más profunda", depth: 13, movetime: 1800, threads: 4 },
  max: { label: "Máximo", detail: "Máximo · la fuerza completa de CheesBot", depth: 18, movetime: 3500, threads: 4 },
};

const state = {
  chess: new Chess(),
  flipped: false,
  boardTurned: false,
  playerSide: "w",
  mode: "play",
  playLevel: "medium",
  helpLevel: "max",
  helpOverride: false,
  rivalHints: false,
  analysisLevel: "medium",
  level: "medium",
  searchKind: null,
  searchWaiter: null,
  analysisRecords: [],
  analysisQueue: [],
  analysisRunning: false,
  analysisEpoch: 0,
  evalCache: {},
  moveTimes: [],
  turnStartedAt: Date.now(),
  savedGames: [],
  loadedGameId: null,
  pendingLoadedId: null,
  savedGameId: null,
  replay: null,
  muted: false,
  selected: null,
  legalTargets: [],
  lastMove: null,
  hint: null,
  thinking: false,
  searchId: 0,
  pendingPromo: null,
  resignPrompt: false,
  resigned: null,
  startFen: null,
  viewPly: null,
  confirmPrompt: false,
  pendingConfirm: null,
  confirmTimer: 0,
  confirmTick: 0,
  editing: false,
  editBrush: null,
  editSelected: null,
  editSnapshot: null,
  drag: null,
  ws: null,
  engineReady: false,
  lastInfo: null,
  gameOver: false,
  audio: null,
  fxTimer: 0,
  animatingUntil: 0,
  dropFrom: null,
  mateTimer: 0,
  mateStarted: false,
  tutorial: false,
  tutorialAllowMove: false,
  tutorialStep: 0,
  tutorialBackup: null,
  namePrompt: false,
  pendingNameId: null,
  editingSavedId: null,
  selectedSavedIds: [],
  boardTheme: "clasico",
  boardLight: "#f6f1e6",
  boardDark: "#3f4d47",
  swapSquares: false,
  settingsOpen: false,
  pieceStyle: "fantasy",
  showCoords: true,
  timeControl: 0,
  increment: 0,
  clockLeft: { w: 0, b: 0 },
  premove: null,
  premoveFrom: null,
  savedQuery: "",
  volume: 0.7,
  comments: {},
  marks: {},
  arrows: [],
  drawFrom: null,
  lightTheme: false,
  maxGames: 10,
  mateIndex: 0,
  mateMoves: 0,
  mateFails: 0,
  mateRejecting: false,
  mateRejectToken: 0,
  mateHint: null,
  lesson: null,
  lessonTimer: 0,
  mateListIndex: -1,
  agreedDraw: false,
  flagged: null,
  soundMove: "suave",
  soundCheck: "alerta",
  soundMate: "fanfarria",
  soundFlip: "suave",
};

function currentLevel() {
  return LEVELS[state.level] || LEVELS.medium;
}

function unlockAudio() {
  if (!state.audio) state.audio = new (window.AudioContext || window.webkitAudioContext)();
  if (state.audio.state === "suspended") state.audio.resume();
  return state.audio;
}

function tone({ freq, duration = 0.12, type = "triangle", gain = 0.05, slide = 0 }) {
  if (state.muted) return;
  const ctx = unlockAudio();
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), ctx.currentTime + duration);
  const level = Math.max(0, Math.min(1, state.volume ?? 0.7));
  amp.gain.setValueAtTime(gain * level, ctx.currentTime);
  amp.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + duration);
}

function playSound(kind) {
  if (kind === "move" || kind === "capture") {
    const pack = state.soundMove;
    if (kind === "capture") {
      tone({ freq: pack === "grave" ? 140 : 180, duration: 0.14, type: "square", gain: 0.045, slide: -60 });
    }
    if (pack === "madera") tone({ freq: 260, duration: 0.07, type: "square", gain: 0.04 });
    else if (pack === "grave") tone({ freq: 220, duration: 0.1, type: "triangle", gain: 0.05 });
    else if (pack === "cristal") tone({ freq: 980, duration: 0.09, type: "sine", gain: 0.035 });
    else if (pack === "eco") {
      tone({ freq: 420, duration: 0.08, type: "triangle", gain: 0.04 });
      setTimeout(() => tone({ freq: 420, duration: 0.1, type: "triangle", gain: 0.018 }), 90);
    } else tone({ freq: 420, duration: 0.08, type: "triangle", gain: 0.04 });
  }
  if (kind === "check") {
    if (state.soundCheck === "campana") {
      tone({ freq: 880, duration: 0.18, type: "sine", gain: 0.04 });
      setTimeout(() => tone({ freq: 1174, duration: 0.2, type: "sine", gain: 0.03 }), 80);
    } else if (state.soundCheck === "corto") {
      tone({ freq: 740, duration: 0.08, type: "square", gain: 0.035 });
    } else if (state.soundCheck === "sirena") {
      tone({ freq: 520, duration: 0.16, type: "sawtooth", gain: 0.03, slide: 280 });
    } else if (state.soundCheck === "doble") {
      tone({ freq: 700, duration: 0.07, type: "square", gain: 0.03 });
      setTimeout(() => tone({ freq: 700, duration: 0.07, type: "square", gain: 0.03 }), 110);
    } else {
      tone({ freq: 620, duration: 0.12, type: "sawtooth", gain: 0.035 });
      setTimeout(() => tone({ freq: 820, duration: 0.14, type: "sawtooth", gain: 0.03 }), 90);
    }
  }
  if (kind === "end") {
    if (state.soundMate === "grave") {
      tone({ freq: 196, duration: 0.28, type: "triangle", gain: 0.05 });
      setTimeout(() => tone({ freq: 146, duration: 0.36, type: "triangle", gain: 0.045 }), 180);
    } else if (state.soundMate === "corto") {
      tone({ freq: 523, duration: 0.16, type: "triangle", gain: 0.04 });
    } else if (state.soundMate === "organo") {
      tone({ freq: 262, duration: 0.4, type: "sine", gain: 0.04 });
      tone({ freq: 330, duration: 0.4, type: "sine", gain: 0.03 });
      tone({ freq: 392, duration: 0.45, type: "sine", gain: 0.025 });
    } else if (state.soundMate === "suave") {
      tone({ freq: 440, duration: 0.22, type: "sine", gain: 0.035 });
      setTimeout(() => tone({ freq: 554, duration: 0.28, type: "sine", gain: 0.03 }), 160);
    } else {
      tone({ freq: 392, duration: 0.18, type: "triangle", gain: 0.045 });
      setTimeout(() => tone({ freq: 523, duration: 0.22, type: "triangle", gain: 0.04 }), 140);
      setTimeout(() => tone({ freq: 659, duration: 0.28, type: "triangle", gain: 0.035 }), 280);
    }
  }
  if (kind === "flip") {
    if (state.soundFlip === "clic") tone({ freq: 640, duration: 0.05, type: "square", gain: 0.03 });
    else if (state.soundFlip === "grave") tone({ freq: 180, duration: 0.12, type: "triangle", gain: 0.04 });
    else if (state.soundFlip === "golpe") tone({ freq: 120, duration: 0.08, type: "square", gain: 0.04, slide: -40 });
    else tone({ freq: 360, duration: 0.09, type: "sine", gain: 0.035, slide: 80 });
  }
}

function clearMateSequence() {
  clearTimeout(state.mateTimer);
  state.mateTimer = 0;
  state.mateStarted = false;
  boardEl.classList.remove("mate-collapse");
  boardEl.querySelectorAll(".king-shard, .king-dust").forEach((el) => el.remove());
}

function spawnKingDebris(squareEl, color) {
  for (let i = 0; i < 12; i++) {
    const shard = document.createElement("span");
    shard.className = `king-shard ${color}`;
    shard.style.setProperty("--dx", `${(Math.random() - 0.5) * 78}px`);
    shard.style.setProperty("--dy", `${16 + Math.random() * 46}px`);
    shard.style.setProperty("--rot", `${(Math.random() - 0.5) * 280}deg`);
    shard.style.animationDelay = `${520 + Math.random() * 180}ms`;
    squareEl.appendChild(shard);
  }
  for (let i = 0; i < 8; i++) {
    const dust = document.createElement("span");
    dust.className = "king-dust";
    dust.style.setProperty("--dx", `${(Math.random() - 0.5) * 54}px`);
    dust.style.animationDelay = `${480 + Math.random() * 220}ms`;
    squareEl.appendChild(dust);
  }
}

function collapseMatedKing() {
  const mated = state.chess.turn();
  const square = findKingSquareOn(state.chess, mated);
  const squareEl = square ? boardEl.querySelector(`[data-square="${square}"]`) : null;
  const king = squareEl?.querySelector(".piece");
  if (!squareEl || !king) return;
  boardEl.classList.add("mate-collapse");
  if (prefersReducedMotion()) {
    king.classList.add("king-fallen");
    return;
  }
  king.classList.add("king-collapse");
  spawnKingDebris(squareEl, mated);
}

function startMateSequence() {
  if (state.mateStarted) return;
  state.mateStarted = true;
  resultEl.classList.add("hidden");
  afterMoveAnimation(() => {
    if (!state.gameOver || !state.chess.isCheckmate()) return;
    collapseMatedKing();
  });
  state.mateTimer = setTimeout(() => {
    state.mateTimer = 0;
    if (state.gameOver && state.chess.isCheckmate() && !state.resigned && !state.lesson && state.mode !== "mates") {
      resultEl.classList.remove("hidden");
    }
  }, 3000);
}

function showBoardFx(kind) {
  clearTimeout(state.fxTimer);
  boardEl.classList.remove("check-flash", "mate-flash");
  fxBannerEl.classList.add("hidden");
  fxBannerEl.classList.remove("check", "mate");
  if (!kind) return;

  boardEl.classList.add(kind === "mate" ? "mate-flash" : "check-flash");
  const kingSquare = findKingSquare(state.chess.turn());
  const kingEl = kingSquare ? boardEl.querySelector(`[data-square="${kingSquare}"]`) : null;
  if (kingEl) kingEl.classList.add("check-pulse");
  const checked = state.chess.turn() === "w" ? "blancas" : "negras";
  fxBannerEl.textContent = kind === "mate" ? `Jaque mate · ganan las ${checked === "blancas" ? "negras" : "blancas"}` : `Jaque a las ${checked}`;
  fxBannerEl.classList.remove("hidden");
  fxBannerEl.classList.add(kind);
  state.fxTimer = setTimeout(() => {
    boardEl.classList.remove("check-flash", "mate-flash");
    fxBannerEl.classList.add("hidden");
  }, kind === "mate" ? 2800 : 900);
}

function pvToSan(pv) {
  const replay = new Chess(state.chess.fen());
  const out = [];
  for (const uci of pv.slice(0, 10)) {
    const move = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
    if (uci.length > 4) move.promotion = uci[4];
    try {
      const played = replay.move(move);
      if (!played) break;
      out.push(spanishSan(played.san));
    } catch {
      break;
    }
  }
  return out.join("  ");
}

function castleRookMove(played) {
  if (!played?.flags) return null;
  if (played.flags.includes("k")) return played.color === "w" ? { from: "h1", to: "f1" } : { from: "h8", to: "f8" };
  if (played.flags.includes("q")) return played.color === "w" ? { from: "a1", to: "d1" } : { from: "a8", to: "d8" };
  return null;
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function moveDuration(dx, dy) {
  const distance = Math.hypot(dx, dy);
  return Math.round(Math.min(220, Math.max(150, 132 + distance * 0.11)));
}

function animatePiece(from, to, drop) {
  const piece = boardEl.querySelector(`.piece[data-square="${to}"]`);
  const fromSq = boardEl.querySelector(`[data-square="${from}"]`);
  const toSq = boardEl.querySelector(`[data-square="${to}"]`);
  if (!piece || !fromSq || !toSq) return 0;
  if (prefersReducedMotion()) return 0;
  let dx = fromSq.offsetLeft - toSq.offsetLeft;
  let dy = fromSq.offsetTop - toSq.offsetTop;
  if (drop) {
    const rect = piece.getBoundingClientRect();
    dx = drop.x - (rect.left + rect.width / 2);
    dy = drop.y - (rect.top + rect.height / 2);
  }
  const duration = moveDuration(dx, dy);
  piece.classList.add("animating");
  piece.style.willChange = "transform";
  const animation = piece.animate(
    [
      {
        transform: `translate3d(${dx}px, ${dy}px, 0)`,
        filter: "drop-shadow(0 8px 6px rgba(0, 0, 0, 0.32))",
      },
      {
        transform: "translate3d(0, 0, 0)",
        filter: "drop-shadow(0 3px 2px rgba(0, 0, 0, 0.34))",
      },
    ],
    {
      duration,
      easing: "cubic-bezier(0.2, 0.85, 0.25, 1)",
      fill: "forwards",
    }
  );
  animation.onfinish = () => {
    piece.classList.remove("animating");
    piece.style.willChange = "";
    animation.cancel();
  };
  return duration;
}

function capturedSquare(played) {
  if (!played?.captured) return null;
  if (played.flags?.includes("e")) return played.to[0] + played.from[1];
  return played.to;
}

function animateCapture(played) {
  const square = capturedSquare(played);
  if (!square || prefersReducedMotion()) return;
  const squareEl = boardEl.querySelector(`[data-square="${square}"]`);
  if (!squareEl) return;
  const ghost = document.createElement("div");
  ghost.className = "piece capturing";
  ghost.innerHTML = pieceMarkup(played.captured, played.color === "w" ? "b" : "w");
  squareEl.appendChild(ghost);
  ghost.animate(
    [
      { opacity: 1, transform: "scale(1)" },
      { opacity: 0, transform: "scale(0.78)" },
    ],
    { duration: 150, easing: "ease-out", fill: "forwards" }
  );
  setTimeout(() => ghost.remove(), 170);
}

function presentMove(played) {
  render();
  if (!played) return;
  if (played.captured) animateCapture(played);
  const drop = state.dropFrom;
  state.dropFrom = null;
  const duration = animatePiece(played.from, played.to, drop);
  const rook = castleRookMove(played);
  const rookDuration = rook ? animatePiece(rook.from, rook.to) : 0;
  state.animatingUntil = Date.now() + Math.max(duration, rookDuration);

  if (played.captured) playSound("capture");
  else playSound("move");

  if (state.chess.isCheckmate()) {
    playSound("check");
    setTimeout(() => playSound("end"), 160);
    showBoardFx("mate");
  } else if (state.chess.isCheck()) {
    playSound("check");
    showBoardFx("check");
  } else if (state.chess.isGameOver()) {
    playSound("end");
  }
}

function uciMoves() {
  return state.chess.history({ verbose: true }).map((m) => m.from + m.to + (m.promotion || ""));
}

function spanishSan(san) {
  return san
    .replace(/^N/, "C")
    .replace(/^B/, "A")
    .replace(/^R/, "T")
    .replace(/^Q/, "D")
    .replace(/^K/, "R")
    .replace(/=N/, "=C")
    .replace(/=B/, "=A")
    .replace(/=R/, "=T")
    .replace(/=Q/, "=D");
}

function isViewingHistory() {
  return state.viewPly != null;
}

function livePly() {
  return state.chess.history().length;
}

function displayChess() {
  if (!isViewingHistory()) return state.chess;
  const replay = state.startFen ? new Chess(state.startFen) : new Chess();
  const moves = state.chess.history({ verbose: true });
  for (let i = 0; i < state.viewPly; i++) replay.move(moves[i]);
  return replay;
}

function gameInProgress() {
  return state.editing || (!state.gameOver && (livePly() > 0 || !!state.startFen));
}

function setSaveStatus(text) {
  const el = document.getElementById("save-status");
  if (el) el.textContent = text || "";
}

function squareAt(fileIdx, rankIdx) {
  const file = state.flipped ? 7 - fileIdx : fileIdx;
  const rank = state.flipped ? rankIdx + 1 : 8 - rankIdx;
  return FILES[file] + rank;
}

function findKingSquare(color) {
  const board = state.chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const piece = board[r][f];
      if (piece && piece.type === "k" && piece.color === color) {
        return FILES[f] + (8 - r);
      }
    }
  }
  return null;
}

function engineSide() {
  return state.mode === "help" ? state.playerSide : (state.playerSide === "w" ? "b" : "w");
}

function rivalSide() {
  return state.playerSide === "w" ? "b" : "w";
}

function sideName(side) {
  return side === "w" ? "Blancas" : "Negras";
}

function engineToMove() {
  if (state.tutorial || state.editing || state.gameOver || state.lesson) return false;
  if (state.loadedGameId || state.pendingLoadedId || state.replay?.active) return false;
  if (state.mode === "analysis") return false;
  if (state.mode === "help" && state.helpOverride) return false;
  return state.chess.turn() === engineSide();
}

function rivalHintActive() {
  return state.mode === "help"
    && state.rivalHints
    && !state.helpOverride
    && !state.editing
    && !state.gameOver
    && !isViewingHistory()
    && state.chess.turn() === rivalSide();
}

function updateHintButton() {
  const btn = document.getElementById("btn-hint");
  if (!btn) return;
  btn.disabled = state.editing || state.mode !== "play" || state.gameOver || state.thinking;
}

function updateLevelUi() {
  for (const btn of document.querySelectorAll("#level-picker button[data-level]")) {
    btn.classList.toggle("active", btn.dataset.level === state.level);
  }
  const label = document.getElementById("level-label");
  if (label) {
    label.textContent = state.mode === "analysis"
      ? `${currentLevel().label} · CheesBot revisa cada jugada con esta profundidad`
      : currentLevel().detail;
  }
}

function updateSideUi() {
  const help = state.mode === "help";
  const analysis = state.mode === "analysis";
  const sideCaption = document.getElementById("side-caption");
  const playerCaption = document.getElementById("player-side-caption");
  const engineCaption = document.getElementById("engine-side-caption");
  const playerLabel = document.getElementById("player-side-label");
  const engineLabel = document.getElementById("engine-side-label");

  if (sideCaption) sideCaption.textContent = analysis ? "Abajo" : help ? "Me ayuda con" : "Juegas con";
  if (playerCaption) playerCaption.textContent = analysis ? "Blancas" : help ? "Máquina ayuda" : "Tú";
  if (engineCaption) engineCaption.textContent = analysis ? "Negras" : help ? "Rival en esta PC" : "Máquina";
  if (playerLabel) playerLabel.textContent = analysis ? "Mueves ambos" : sideName(state.playerSide);
  if (engineLabel) engineLabel.textContent = analysis ? "CheesBot revisa" : sideName(help ? rivalSide() : engineSide());

  const undoBtn = document.getElementById("btn-undo");
  if (undoBtn) undoBtn.textContent = help ? "Volver atrás" : "Deshacer";

  const rivalRow = document.getElementById("rival-hint-row");
  const rivalNote = document.getElementById("rival-hint-note");
  const rivalBtn = document.getElementById("btn-rival-hint");
  if (rivalRow) rivalRow.classList.toggle("hidden", !help);
  if (rivalNote) rivalNote.classList.toggle("hidden", !help || !state.rivalHints);
  if (rivalBtn) {
    rivalBtn.textContent = state.rivalHints ? "Activada" : "Desactivada";
    rivalBtn.classList.toggle("active", state.rivalHints);
    rivalBtn.disabled = state.editing || state.gameOver;
  }
  const analysisCard = document.getElementById("analysis-card");
  if (analysisCard) analysisCard.classList.toggle("hidden", !analysis);

  for (const btn of document.querySelectorAll("#side-picker button[data-side]")) {
    btn.classList.toggle("active", btn.dataset.side === state.playerSide);
  }
  for (const btn of document.querySelectorAll("#mode-picker button[data-mode]")) {
    btn.classList.toggle("active", btn.dataset.mode === state.mode);
  }
  updateLevelUi();
  updateHintButton();
}

function applyOrientation() {
  state.flipped = (state.playerSide === "b") !== !!state.boardTurned;
}

function toggleBoardFlip() {
  state.boardTurned = !state.boardTurned;
  applyOrientation();
  playSound("flip");
  saveBoardSettings();
  render();
}

function boardChess() {
  return displayChess();
}

function pliesLabel(count) {
  return count === 1 ? "1 jugada" : `${count} jugadas`;
}

function setPlayerSide(side) {
  if (side === state.playerSide) return;
  if (state.tutorial) {
    state.playerSide = side;
    state.boardTurned = false;
    applyOrientation();
    updateSideUi();
    render();
    return;
  }
  requestNewGame(() => {
    state.playerSide = side;
    state.boardTurned = false;
    applyOrientation();
    updateSideUi();
    newGame();
  });
}

function setMode(mode) {
  if (mode === state.mode) return;
  if (state.tutorial) {
    state.mode = mode;
    state.level = mode === "help" ? state.helpLevel : mode === "analysis" ? state.analysisLevel : state.playLevel;
    applyOrientation();
    updateSideUi();
    render();
    return;
  }
  requestNewGame(() => {
    state.mode = mode;
    state.level = mode === "help" ? state.helpLevel : mode === "analysis" ? state.analysisLevel : state.playLevel;
    applyOrientation();
    updateSideUi();
    if (mode === "mates") loadMatePuzzle(0);
    else {
      closeMateLesson(false);
      newGame();
    }
  });
}

function isHumanTurn() {
  if (state.tutorial) {
    return !!state.tutorialAllowMove && !state.editing && !state.gameOver && !isViewingHistory() && state.mode === "play";
  }
  if (state.editing || state.thinking || state.lesson || state.mateRejecting) return false;
  if (isViewingHistory()) {
    if (state.replay?.active && state.replay.playing) return false;
    return true;
  }
  if (state.gameOver) return false;
  if (state.loadedGameId || state.pendingLoadedId || state.replay?.active) return false;
  if (state.mode === "analysis") return true;
  if (state.mode === "help") {
    if (state.helpOverride) return state.chess.turn() === state.playerSide;
    return state.chess.turn() === rivalSide();
  }
  return state.chess.turn() === state.playerSide;
}

function setThinking(on) {
  state.thinking = on;
  if (state.searchKind === "rival") thinkingEl.textContent = "CheesBot está buscando la mejor del rival…";
  else if (state.searchKind === "hint" || state.searchKind === "help") thinkingEl.textContent = "CheesBot está buscando la pista…";
  else thinkingEl.textContent = state.mode === "help" ? "CheesBot está ayudando…" : "CheesBot está pensando…";
  thinkingEl.classList.toggle("hidden", !on);
  updateHintButton();
}

function squareViewCenter(square) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  const fileIdx = state.flipped ? 7 - file : file;
  const rankIdx = state.flipped ? rank - 1 : 8 - rank;
  return { x: fileIdx + 0.5, y: rankIdx + 0.5 };
}

function paintHint() {
  boardEl.querySelectorAll(".square.hint").forEach((el) => el.classList.remove("hint", "rival"));
  hintArrowEl.classList.toggle("rival", state.hint?.kind === "rival");
  if (!state.hint || isViewingHistory() || state.editing) {
    hintArrowEl.classList.add("hidden");
    return;
  }
  for (const square of [state.hint.from, state.hint.to]) {
    const squareEl = boardEl.querySelector(`[data-square="${square}"]`);
    squareEl?.classList.add("hint");
    if (state.hint.kind === "rival") squareEl?.classList.add("rival");
  }
  hintShapeEl.setAttribute("d", hintArrowPath(squareViewCenter(state.hint.from), squareViewCenter(state.hint.to)));
  hintArrowEl.classList.remove("hidden");
}

function hintArrowPath(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const startPad = Math.min(0.3, len * 0.28);
  const tipPad = 0.1;
  const headLen = Math.min(0.46, Math.max(0.34, len * 0.28));
  const headHalf = 0.24;
  const shaftHalf = 0.085;
  const sx = from.x + ux * startPad;
  const sy = from.y + uy * startPad;
  const tipX = to.x - ux * tipPad;
  const tipY = to.y - uy * tipPad;
  const baseX = tipX - ux * headLen;
  const baseY = tipY - uy * headLen;
  const point = (x, y) => `${x.toFixed(3)},${y.toFixed(3)}`;
  return [
    `M${point(sx + px * shaftHalf, sy + py * shaftHalf)}`,
    `L${point(baseX + px * shaftHalf, baseY + py * shaftHalf)}`,
    `L${point(baseX + px * headHalf, baseY + py * headHalf)}`,
    `L${point(tipX, tipY)}`,
    `L${point(baseX - px * headHalf, baseY - py * headHalf)}`,
    `L${point(baseX - px * shaftHalf, baseY - py * shaftHalf)}`,
    `L${point(sx - px * shaftHalf, sy - py * shaftHalf)}`,
    "Z",
  ].join(" ");
}

function setHintFromUci(uci, kind = "own") {
  if (!uci || uci === "(none)") return;
  state.hint = {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci[4] || null,
    kind,
  };
  paintHint();
}

function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = usesBrowserEngine()
    ? createBrowserEngine()
    : new WebSocket(`${proto}://${location.host}`);
  state.ws = ws;

  ws.addEventListener("open", () => {
    engineStatusEl.textContent = "Conectado. Esperando al motor…";
  });

  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === "ready") {
      state.engineReady = !!msg.engineReady;
      engineStatusEl.textContent = msg.engineReady
        ? "CheesBot listo"
        : "El motor no está listo";
      if (engineToMove()) requestEngineMove();
      else if (state.mode === "help" && state.helpOverride) requestHelpAnalysis();
      else maybeRequestRivalHint();
      if (state.mode === "analysis") queueMissingAnalysis();
    }
    if (msg.type === "info" && msg.searchId === state.searchId) {
      state.lastInfo = msg;
      if (state.searchWaiter && state.searchWaiter.searchId === msg.searchId) {
        state.searchWaiter.info = msg;
      }
      if (state.searchKind !== "review" || reviewSearchMatchesDisplay()) renderSearch(msg);
    }
    if (msg.type === "bestmove" && msg.searchId === state.searchId) {
      if (state.searchWaiter && state.searchWaiter.searchId === msg.searchId) {
        const waiter = state.searchWaiter;
        state.searchWaiter = null;
        waiter.resolve({ bestmove: msg.bestmove, info: waiter.info || state.lastInfo });
        return;
      }
      onBestMove(msg.bestmove);
    }
    if (msg.type === "error") {
      setThinking(false);
      if (state.searchWaiter) {
        const waiter = state.searchWaiter;
        state.searchWaiter = null;
        waiter.reject(new Error(msg.message || "Error del motor"));
      }
      engineStatusEl.textContent = msg.message;
    }
  });

  ws.addEventListener("close", () => {
    state.engineReady = false;
    engineStatusEl.textContent = "Desconectado. Reintentando…";
    setTimeout(connect, 1200);
  });
}

function send(payload) {
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(payload));
  }
}

function invalidateSearch() {
  state.searchId += 1;
  state.rivalHintPending = false;
  if (state.searchWaiter) {
    const waiter = state.searchWaiter;
    state.searchWaiter = null;
    waiter.reject(new Error("cancelled"));
  }
}

function requestSearch({ playBest, kind }) {
  if (!state.engineReady || state.gameOver) return;
  invalidateSearch();
  state.playBest = playBest;
  state.searchKind = kind || (playBest ? "play" : "hint");
  state.rivalHintPending = state.searchKind === "rival";
  if (!playBest) {
    state.hint = null;
    paintHint();
  }
  setThinking(true);
  const level = currentLevel();
  send({
    type: "search",
    searchId: state.searchId,
    moves: uciMoves(),
    fen: state.startFen,
    movetime: level.movetime,
    depth: level.depth,
    threads: level.threads,
  });
}

function afterMoveAnimation(next) {
  const wait = Math.max(0, state.animatingUntil - Date.now());
  if (wait > 0) {
    setTimeout(next, wait);
    return;
  }
  next();
}

function requestEngineMove() {
  if (!engineToMove()) return;
  requestSearch({ playBest: true });
}

function requestHelpAnalysis() {
  if (state.mode !== "help" || state.gameOver) return;
  requestSearch({ playBest: false, kind: "help" });
}

function maybeRequestRivalHint() {
  if (!rivalHintActive() || !state.engineReady) return;
  if (state.hint?.kind === "rival") return;
  if (state.searchKind === "rival" && state.rivalHintPending) return;
  state.rivalHintPending = true;
  requestSearch({ playBest: false, kind: "rival" });
}

function onBestMove(bestmove) {
  if (!bestmove || bestmove === "(none)") {
    setThinking(false);
    updateGameOver();
    return;
  }

  if (state.playBest) {
    const searchId = state.searchId;
    afterMoveAnimation(() => {
      if (searchId !== state.searchId || !state.playBest || !engineToMove()) return;
      setThinking(false);
      const played = applyUci(bestmove);
      presentMove(played);
      updateGameOver();
      playQueuedPremove();
      maybeRequestRivalHint();
    });
    return;
  }

  setThinking(false);
  state.rivalHintPending = false;
  if (state.searchKind === "rival") {
    if (rivalHintActive()) setHintFromUci(bestmove, "rival");
    return;
  }
  setHintFromUci(bestmove);
}

function applyUci(uci) {
  const move = {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
  };
  if (uci.length > 4) move.promotion = uci[4];
  const played = state.chess.move(move);
  if (played) {
    state.lastMove = { from: played.from, to: played.to };
    state.selected = null;
    state.legalTargets = [];
    state.hint = null;
    recordMoveTime();
  }
  return played;
}

function isPromotionMove(piece, to) {
  if (!piece || piece.type !== "p") return false;
  return (piece.color === "w" && to[1] === "8") || (piece.color === "b" && to[1] === "1");
}

function isLegalMove(from, to, promotion) {
  return boardChess()
    .moves({ square: from, verbose: true })
    .some((move) => move.to === to && (!promotion || move.promotion === promotion));
}

function prepareVariation() {
  if (!isViewingHistory()) return;
  const ply = state.viewPly || 0;
  if (state.replay?.active) stopReplay();
  if (!state.loadedGameId && !state.savedGameId && state.chess.history().length) {
    saveCurrentGame();
  }
  const moves = state.chess.history({ verbose: true }).slice(0, ply);
  state.chess = state.startFen ? new Chess(state.startFen) : new Chess();
  for (const move of moves) {
    state.chess.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion,
    });
  }
  state.moveTimes = state.moveTimes.slice(0, ply);
  state.analysisRecords = state.analysisRecords.slice(0, ply + 1);
  state.viewPly = null;
  state.loadedGameId = null;
  state.savedGameId = null;
  state.gameOver = false;
  state.resigned = null;
  state.helpOverride = false;
  resultEl.classList.add("hidden");
  clearMateSequence();
  startTurnClock();
  setSaveStatus("Se abrió una variante. La partida original queda guardada.");
}

function canQueuePremove() {
  return state.mode === "play"
    && state.thinking
    && !state.gameOver
    && !state.editing
    && !state.loadedGameId
    && !isViewingHistory()
    && state.chess.turn() !== state.playerSide;
}

function clearPremove() {
  state.premove = null;
  state.premoveFrom = null;
}

function queuePremove(from, to) {
  const piece = state.chess.get(from);
  if (!piece || piece.color !== state.playerSide) return false;
  state.premove = {
    from,
    to,
    promotion: piece.type === "p" && (to[1] === "8" || to[1] === "1") ? "q" : undefined,
  };
  state.premoveFrom = null;
  render();
  return true;
}

function playQueuedPremove() {
  const premove = state.premove;
  clearPremove();
  if (!premove || state.gameOver || state.chess.turn() !== state.playerSide) return;
  tryMove(premove.from, premove.to, premove.promotion);
}

function handlePremoveSquare(square) {
  if (!canQueuePremove()) return false;
  if (state.premoveFrom && square !== state.premoveFrom) {
    queuePremove(state.premoveFrom, square);
    return true;
  }
  const piece = state.chess.get(square);
  if (piece && piece.color === state.playerSide) {
    state.premoveFrom = square;
    state.premove = null;
    render();
    return true;
  }
  clearPremove();
  render();
  return true;
}

function tryMove(from, to, promotion) {
  const piece = boardChess().get(from);
  if (!piece) return false;

  if (isPromotionMove(piece, to) && !promotion) {
    if (!isLegalMove(from, to)) return false;
    state.pendingPromo = { from, to };
    state.selected = null;
    state.legalTargets = [];
    showPromotion(piece.color);
    render();
    return false;
  }

  if (!isLegalMove(from, to, promotion)) return false;
  prepareVariation();

  let played = null;
  try {
    played = state.chess.move({ from, to, promotion: promotion || undefined });
  } catch {
    return false;
  }
  if (!played) return false;

  recordMoveTime();
  state.lastMove = { from, to };
  state.selected = null;
  state.legalTargets = [];
  state.hint = null;
  hidePromotion();
  if (state.mode === "help") state.helpOverride = false;
  presentMove(played);
  updateGameOver();
  const mateAccepted = checkMateTraining();

  if (state.mode === "analysis") queueMissingAnalysis();
  else if (!state.gameOver && mateAccepted !== false) requestEngineMove();
  if (state.tutorial && state.tutorialAllowMove) advanceTutorialAfterMove();
  return true;
}

function showPromotion(color) {
  promoEl.innerHTML = "";
  promoEl.classList.remove("hidden");

  const choices = document.createElement("div");
  choices.className = "promo-choices";
  for (const type of ["q", "r", "b", "n"]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.innerHTML = pieceMarkup(type, color);
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      const pending = state.pendingPromo;
      state.pendingPromo = null;
      if (pending) tryMove(pending.from, pending.to, type);
    });
    choices.appendChild(btn);
  }

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "promo-cancel";
  cancelBtn.textContent = "Cancelar";
  cancelBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    cancelPromotion();
  });

  promoEl.appendChild(choices);
  promoEl.appendChild(cancelBtn);
}

function hidePromotion() {
  state.pendingPromo = null;
  promoEl.classList.add("hidden");
  promoEl.innerHTML = "";
}

function cancelPromotion() {
  if (!state.pendingPromo && promoEl.classList.contains("hidden")) return;
  hidePromotion();
  state.selected = null;
  state.legalTargets = [];
  render();
}

function selectSquare(square) {
  if (state.pendingPromo || state.resignPrompt || state.confirmPrompt || state.namePrompt) return;
  if (!isHumanTurn() || state.thinking) return;
  const chess = boardChess();
  const piece = chess.get(square);

  if (state.selected && state.legalTargets.includes(square)) {
    tryMove(state.selected, square);
    return;
  }

  if (piece && piece.color === chess.turn()) {
    state.selected = square;
    state.legalTargets = chess.moves({ square, verbose: true }).map((m) => m.to);
  } else {
    state.selected = null;
    state.legalTargets = [];
  }
  render();
}

function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function clockTicking(color) {
  return !!state.timeControl
    && !state.gameOver
    && !state.editing
    && !isViewingHistory()
    && !state.loadedGameId
    && !state.replay?.active
    && state.chess.turn() === color;
}

function liveClock(color) {
  if (state.timeControl) {
    let left = state.clockLeft[color] || 0;
    if (clockTicking(color) && state.turnStartedAt) left -= Math.max(0, Date.now() - state.turnStartedAt);
    return Math.max(0, left);
  }
  let total = 0;
  const limit = isViewingHistory() ? (state.viewPly || 0) : state.chess.history().length;
  for (let i = 0; i < limit; i++) {
    const moveColor = i % 2 === 0 ? "w" : "b";
    if (moveColor === color) total += state.moveTimes[i] || 0;
  }
  const ticking = !state.gameOver
    && !state.editing
    && !isViewingHistory()
    && !state.loadedGameId
    && !state.replay?.active
    && state.chess.turn() === color;
  if (ticking && state.turnStartedAt) total += Math.max(0, Date.now() - state.turnStartedAt);
  return total;
}

function renderLiveClocks() {
  const white = document.getElementById("live-clock-w");
  const black = document.getElementById("live-clock-b");
  const format = state.timeControl ? formatClock : formatThink;
  if (white) white.textContent = format(liveClock("w"));
  if (black) black.textContent = format(liveClock("b"));
  white?.closest("div")?.classList.toggle("low-time", !!state.timeControl && liveClock("w") <= 10000);
  black?.closest("div")?.classList.toggle("low-time", !!state.timeControl && liveClock("b") <= 10000);
  checkFlagFall();
}

function resetClocks() {
  const start = Math.max(0, state.timeControl) * 60 * 1000;
  state.clockLeft = { w: start, b: start };
  state.flagged = null;
}

function spendClock() {
  if (!state.timeControl || !state.turnStartedAt) return;
  const side = state.chess.turn() === "w" ? "b" : "w";
  const elapsed = Math.max(0, Date.now() - state.turnStartedAt);
  state.clockLeft[side] = Math.max(0, (state.clockLeft[side] || 0) - elapsed);
  if (state.increment) state.clockLeft[side] += state.increment * 1000;
}

function checkFlagFall() {
  if (!state.timeControl || state.gameOver || state.editing || isViewingHistory() || state.loadedGameId) return;
  const side = state.chess.turn();
  if (liveClock(side) > 0) return;
  state.clockLeft[side] = 0;
  state.flagged = side;
  state.gameOver = true;
  send({ type: "stop" });
  invalidateSearch();
  setThinking(false);
  playSound("end");
  resultTextEl.textContent = side === "w" ? "Se acabó el tiempo de las blancas" : "Se acabó el tiempo de las negras";
  resultEl.classList.remove("hidden");
  render();
  saveCurrentGame();
}

function capturedPieces(chess) {
  const history = chess.history({ verbose: true });
  const capturedByWhite = [];
  const capturedByBlack = [];
  for (const move of history) {
    if (!move.captured) continue;
    if (move.color === "w") capturedByWhite.push(move.captured);
    else capturedByBlack.push(move.captured);
  }
  const order = (list) => PIECE_ORDER.flatMap((type) => list.filter((item) => item === type));
  return { capturedByWhite: order(capturedByWhite), capturedByBlack: order(capturedByBlack) };
}

function materialDiff(chess) {
  let white = 0;
  let black = 0;
  for (const row of chess.board()) {
    for (const piece of row) {
      if (!piece) continue;
      if (piece.color === "w") white += PIECE_VALUE[piece.type];
      else black += PIECE_VALUE[piece.type];
    }
  }
  return white - black;
}

function renderCaptured() {
  const chess = displayChess();
  if (state.editing) {
    document.getElementById("captured-w").innerHTML = "";
    document.getElementById("captured-b").innerHTML = "";
    const diff = materialDiff(chess);
    document.getElementById("material-w").textContent = diff > 0 ? `+${diff}` : "";
    document.getElementById("material-b").textContent = diff < 0 ? `+${Math.abs(diff)}` : "";
    return;
  }
  const { capturedByWhite, capturedByBlack } = capturedPieces(chess);
  const fill = (el, list, color) => {
    el.innerHTML = list.map((type) => `<span class="piece">${pieceMarkup(type, color)}</span>`).join("");
  };
  fill(document.getElementById("captured-w"), capturedByWhite, "b");
  fill(document.getElementById("captured-b"), capturedByBlack, "w");

  const diff = materialDiff(chess);
  document.getElementById("material-w").textContent = diff > 0 ? `+${diff}` : "";
  document.getElementById("material-b").textContent = diff < 0 ? `+${Math.abs(diff)}` : "";
}

function currentViewPly() {
  return isViewingHistory() ? state.viewPly : livePly();
}

function animateReviewStep(ply, reverse) {
  const played = state.chess.history({ verbose: true })[ply - 1];
  if (!played) return;
  if (reverse) {
    animatePiece(played.to, played.from);
    const rook = castleRookMove(played);
    if (rook) animatePiece(rook.to, rook.from);
    playSound("move");
    return;
  }
  if (played.captured) animateCapture(played);
  animatePiece(played.from, played.to);
  const rook = castleRookMove(played);
  if (rook) animatePiece(rook.from, rook.to);
  if (played.captured) playSound("capture");
  else playSound("move");
}

function goToPly(ply) {
  const total = livePly();
  const previous = currentViewPly();
  const next = Math.max(0, Math.min(total, ply));
  send({ type: "stop" });
  invalidateSearch();
  setThinking(false);
  const lockedReview = !!(state.replay?.active || state.loadedGameId);
  state.viewPly = (!lockedReview && next === total) ? null : next;
  state.selected = null;
  state.legalTargets = [];
  if (state.replay?.active) {
    state.replay.playing = false;
    clearTimeout(state.replay.timer);
  }
  render();
  if (state.replay?.active || state.loadedGameId) {
    queueMissingAnalysis();
    renderReplayPanel();
  } else if (!isViewingHistory()) {
    resumeLivePlay();
  }
  if (next === previous + 1) animateReviewStep(next, false);
  else if (next === previous - 1) animateReviewStep(previous, true);
}

function renderMoveProgress() {
  const total = livePly();
  const ply = currentViewPly() || 0;
  const show = total > 0 && (!!state.loadedGameId || !!state.replay?.active || isViewingHistory());
  const box = document.getElementById("move-progress");
  const slider = document.getElementById("move-slider");
  const label = document.getElementById("move-progress-label");
  if (box && slider && label) {
    box.classList.toggle("hidden", !show);
    slider.max = String(total);
    slider.value = String(ply);
    label.textContent = `${ply} / ${total}`;
  }
  const replaySlider = document.getElementById("replay-slider");
  const replayLabel = document.getElementById("replay-progress-label");
  if (replaySlider && replayLabel) {
    replaySlider.max = String(total);
    replaySlider.value = String(state.replay?.active ? (state.viewPly || 0) : ply);
    replayLabel.textContent = `${state.replay?.active ? (state.viewPly || 0) : ply} / ${total}`;
  }
}

function resumeLivePlay() {
  if (state.mode === "analysis") {
    queueMissingAnalysis();
    return;
  }
  if (state.gameOver) return;
  if (engineToMove()) requestEngineMove();
  else if (state.mode === "help" && state.helpOverride) requestHelpAnalysis();
  else maybeRequestRivalHint();
}

function currentOpening() {
  const chess = displayChess();
  return openingName(chess.history());
}

function currentMatePuzzle() {
  return MATE_PUZZLES[state.mateIndex] || MATE_PUZZLES[0];
}

function sideFromFen(fen) {
  return fen.split(" ")[1] === "b" ? "b" : "w";
}

function renderMateList() {
  const list = document.getElementById("mate-list");
  if (!list) return;
  list.innerHTML = "";
  for (const group of MATE_GROUPS) {
    const title = document.createElement("p");
    title.className = "mate-group";
    title.textContent = group.label;
    list.appendChild(title);
    MATE_PUZZLES.forEach((puzzle, index) => {
      if (puzzle.group !== group.id) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mate-item" + (index === state.mateIndex ? " active" : "");
      btn.dataset.mateIndex = String(index);
      btn.textContent = puzzle.name;
      list.appendChild(btn);
    });
  }
  if (state.mateListIndex !== state.mateIndex) {
    state.mateListIndex = state.mateIndex;
    const active = list.querySelector(".mate-item.active");
    if (active) list.scrollTop = Math.max(0, active.offsetTop - list.clientHeight / 2);
  }
}

function renderStudyUi() {
  const openingEl = document.getElementById("opening-label");
  if (openingEl) openingEl.textContent = currentOpening();
  const mates = state.mode === "mates";
  document.getElementById("mate-panel")?.classList.toggle("hidden", !mates);
  const mateEl = document.getElementById("mate-status");
  if (mateEl && mates) {
    const puzzle = currentMatePuzzle();
    mateEl.textContent = puzzle ? `${puzzle.text} · ${state.mateIndex + 1} / ${MATE_PUZZLES.length}` : "";
  }
  if (mates) renderMateList();
  const lessonBox = document.getElementById("mate-lesson");
  if (lessonBox) {
    lessonBox.classList.toggle("hidden", !state.lesson && !state.mateHint);
    if (state.mateHint && !state.lesson) {
      document.getElementById("mate-lesson-kicker").textContent = "Jugada incorrecta";
      document.getElementById("mate-lesson-text").textContent = state.mateHint.text;
      document.getElementById("btn-lesson-prev").classList.add("hidden");
      document.getElementById("btn-lesson-next").classList.add("hidden");
      document.getElementById("btn-lesson-close").classList.add("hidden");
    } else if (state.lesson) {
      const step = state.lesson.steps[state.lesson.index];
      const locked = !!state.lesson.locked;
      document.getElementById("mate-lesson-kicker").textContent = locked
        ? (state.chess.isStalemate() ? "Rey ahogado" : "Jaque mate")
        : `Paso ${state.lesson.index + 1} de ${state.lesson.steps.length}`;
      document.getElementById("mate-lesson-text").textContent = step?.text || "";
      document.getElementById("btn-lesson-prev").classList.toggle("hidden", locked);
      document.getElementById("btn-lesson-next").classList.toggle("hidden", locked);
      document.getElementById("btn-lesson-close").classList.toggle("hidden", locked);
      document.getElementById("btn-lesson-prev").disabled = state.lesson.index <= 0;
      document.getElementById("btn-lesson-next").textContent = state.lesson.index >= state.lesson.steps.length - 1 ? "Terminar" : "Paso siguiente";
    }
  }
  const comment = document.getElementById("move-comment");
  if (comment && document.activeElement !== comment) {
    const ply = currentViewPly();
    comment.value = ply ? (state.comments[ply] || "") : "";
    comment.disabled = !ply;
  }
  paintUserMarks();
}

function paintArrowSvg(svg, arrows, prefix) {
  if (!svg) return;
  if (!arrows.length) {
    svg.innerHTML = "";
    return;
  }
  const colors = { move: "#f0c27a", check: "#e07a6a", cover: "#7ec8e8", user: "#7ec8e8" };
  const markers = [...new Set(arrows.map((arrow) => arrow.kind || "user"))].map((kind) => {
    const color = colors[kind] || colors.user;
    return `<marker id="${prefix}-${kind}" markerWidth="3" markerHeight="3" refX="2" refY="1.5" orient="auto"><path d="M0,0 L3,1.5 L0,3 Z" fill="${color}"></path></marker>`;
  }).join("");
  svg.innerHTML = `<defs>${markers}</defs>` + arrows.map((arrow, index) => {
    const from = squareViewCenter(arrow.from);
    const to = squareViewCenter(arrow.to);
    const kind = arrow.kind || "user";
    const color = colors[kind] || colors.user;
    const overlap = !!arrow.shift;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const shift = overlap ? 0.16 : 0;
    const ox = (-dy / len) * shift;
    const oy = (dx / len) * shift;
    return `<line x1="${from.x + ox}" y1="${from.y + oy}" x2="${to.x + ox}" y2="${to.y + oy}" stroke="${color}" stroke-width="0.18" marker-end="url(#${prefix}-${kind})"></line>`;
  }).join("");
}

function paintUserMarks() {
  boardEl.querySelectorAll(".square.marked").forEach((el) => el.classList.remove("marked"));
  for (const square of Object.keys(state.marks)) {
    boardEl.querySelector(`[data-square="${square}"]`)?.classList.add("marked");
  }
  paintArrowSvg(document.getElementById("user-arrows"), state.lesson ? [] : state.arrows, "user-arrow-head");
  paintLessonArrows();
}

function paintLessonArrows() {
  if (state.mateHint && !state.lesson) {
    paintArrowSvg(document.getElementById("lesson-arrows"), state.mateHint.arrows || [], "lesson-arrow-head");
    return;
  }
  const step = state.lesson?.steps?.[state.lesson.index];
  const arrows = state.lessonHoldArrows ? [] : (step?.arrows || []);
  paintArrowSvg(document.getElementById("lesson-arrows"), arrows, "lesson-arrow-head");
}

function renderStats() {
  const box = document.getElementById("stats-box");
  if (!box) return;
  let wins = 0;
  let losses = 0;
  let draws = 0;
  const openings = {};
  for (const game of state.savedGames) {
    const side = game.playerSide || "w";
    if (game.result === "1/2-1/2") draws += 1;
    else if ((game.result === "1-0" && side === "w") || (game.result === "0-1" && side === "b")) wins += 1;
    else if (game.result === "1-0" || game.result === "0-1") losses += 1;
    const name = openingName((game.moves || []).map((move) => move.san));
    if (name) openings[name] = (openings[name] || 0) + 1;
  }
  const top = Object.entries(openings).sort((a, b) => b[1] - a[1])[0];
  box.textContent = state.savedGames.length
    ? `Ganadas ${wins} · Perdidas ${losses} · Tablas ${draws}${top ? ` · Más jugada: ${top[0]}` : ""}`
    : "";
}

function loadMatePuzzle(index = state.mateIndex) {
  closeMateLesson(false);
  const total = MATE_PUZZLES.length;
  state.mateIndex = ((index % total) + total) % total;
  state.mateMoves = 0;
  state.mateFails = 0;
  state.mateRejecting = false;
  state.mateHint = null;
  state.mateRejectToken += 1;
  const puzzle = currentMatePuzzle();
  state.playerSide = sideFromFen(puzzle.fen);
  applyOrientation();
  applyFen(puzzle.fen);
  resultEl.classList.add("hidden");
  const rematch = document.getElementById("btn-rematch");
  if (rematch) rematch.textContent = "Siguiente mate";
  setSaveStatus(puzzle.kind === "demo" ? `${puzzle.text} Pulsa Explicar con flechas.` : puzzle.text);
}

function opponentAllowsForce(chess, movesLeft, goal) {
  if (goal === "stalemate") return chess.isStalemate();
  if (chess.isCheckmate()) return true;
  if (movesLeft <= 0 || chess.isGameOver()) return false;
  const replies = chess.moves();
  if (!replies.length) return false;
  return replies.every((san) => {
    chess.move(san);
    const ok = solverHasForce(chess, movesLeft, goal);
    chess.undo();
    return ok;
  });
}

function solverHasForce(chess, movesLeft, goal) {
  return chess.moves().some((san) => {
    chess.move(san);
    let ok = false;
    if (goal === "stalemate") ok = chess.isStalemate();
    else if (chess.isCheckmate()) ok = true;
    else if (movesLeft > 1) ok = opponentAllowsForce(chess, movesLeft - 1, goal);
    chess.undo();
    return ok;
  });
}

function positionStillForces(fen, movesLeft, goal) {
  const chess = new Chess();
  chess.load(fen);
  return opponentAllowsForce(chess, movesLeft, goal);
}

function positionBeforeWrongMove() {
  const probe = new Chess();
  probe.load(currentMatePuzzle().fen);
  const moves = state.chess.history({ verbose: true });
  for (const move of moves.slice(0, -1)) probe.move(move);
  return probe;
}

function suggestedMateMove() {
  const probe = positionBeforeWrongMove();
  const puzzle = currentMatePuzzle();
  const goal = puzzle.goal || "mate";
  const remaining = (puzzle.moves || 1) - Math.max(0, state.mateMoves - 1);
  return probe.moves({ verbose: true }).find((move) => {
    probe.move(move);
    let ok = false;
    if (goal === "stalemate") ok = probe.isStalemate();
    else if (probe.isCheckmate()) ok = true;
    else if (remaining > 1) ok = positionStillForces(probe.fen(), remaining - 1, goal);
    probe.undo();
    return ok;
  }) || null;
}

function showWrongMoveHint(played, reason) {
  const suggested = suggestedMateMove();
  const arrows = [];
  const marks = {};
  if (played) {
    arrows.push({ from: played.from, to: played.to, kind: "check", shift: true });
    marks[played.to] = "king";
  }
  if (suggested && (!played || suggested.from !== played.from || suggested.to !== played.to)) {
    arrows.push({ from: suggested.from, to: suggested.to, kind: "move" });
    marks[suggested.to] = "cover";
  }
  const correct = suggested ? ` La flecha dorada marca ${suggested.san}, que sí va hacia la solución.` : "";
  state.mateHint = {
    arrows,
    marks,
    text: `${reason} La flecha roja es tu jugada.${correct} La pieza volverá a su casilla.`,
  };
  setSaveStatus("Jugada incorrecta. Mira las flechas.");
  render();
}

function rejectMateAttempt(reason) {
  state.mateRejecting = true;
  const token = ++state.mateRejectToken;
  afterMoveAnimation(() => {
    if (token !== state.mateRejectToken || state.mode !== "mates") return;
    const played = state.chess.history({ verbose: true }).at(-1);
    showWrongMoveHint(played, reason);
    setTimeout(() => {
      if (token !== state.mateRejectToken || state.mode !== "mates") return;
      state.mateHint = null;
      if (state.chess.history().length) state.chess.undo();
      state.mateMoves = Math.max(0, state.mateMoves - 1);
      state.mateFails += 1;
      state.mateRejecting = false;
      const history = state.chess.history({ verbose: true });
      const last = history[history.length - 1];
      state.lastMove = last ? { from: last.from, to: last.to } : null;
      state.selected = null;
      state.legalTargets = [];
      state.gameOver = false;
      clearMateSequence();
      resultEl.classList.add("hidden");
      if (state.mateFails >= 3) {
        setSaveStatus("Tres intentos. Te explico la solución con flechas.");
        render();
        if (played) animateLessonMove(played, true);
        startMateLesson();
        return;
      }
      setSaveStatus(`${reason} La pieza vuelve a su casilla. Intento ${state.mateFails} de 3.`);
      render();
      if (played) animateLessonMove(played, true);
    }, 2500);
  });
}

function showMateSuccess() {
  stopLessonAutoplay();
  const chess = state.chess;
  const analysis = analyzeKingTrap(chess);
  const king = analysis.kingSquare;
  const squares = new Set([king]);
  for (const arrow of analysis.arrows) squares.add(arrow.from);
  if (chess.isCheck()) {
    for (const from of chess.attackers(king, analysis.winner)) squares.add(from);
  }
  const marks = { ...analysis.marks };
  const arrows = analysis.arrows.slice();
  const attackers = [...squares].filter((square) => square !== king);
  const text = [
    trapSummary(chess, analysis),
    attackers.length ? `Los atacantes ocupan ${attackers.join(", ")}.` : "",
    `El rey está en ${king}. Las flechas señalan esas casillas.`,
  ].filter(Boolean).join(" ");
  state.lesson = {
    locked: true,
    index: 0,
    marks,
    steps: [{
      fen: chess.fen(),
      lastMove: state.lastMove,
      arrows,
      marks,
      text,
    }],
  };
  state.gameOver = true;
  setSaveStatus(chess.isStalemate() ? "Rey ahogado. Mira las flechas." : "Mate correcto. Mira las flechas.");
  render();
}

function checkMateTraining() {
  if (state.mode !== "mates" || state.lesson) return true;
  if (state.chess.turn() === state.playerSide) return true;
  state.mateMoves += 1;
  const puzzle = currentMatePuzzle();
  const limit = puzzle.moves || 1;
  const goal = puzzle.goal || "mate";
  const success = goal === "stalemate" ? state.chess.isStalemate() : state.chess.isCheckmate();
  if (success && state.mateMoves <= limit) {
    showMateSuccess();
    return false;
  }
  const remaining = limit - state.mateMoves;
  if (!success && remaining > 0 && positionStillForces(state.chess.fen(), remaining, goal)) return true;
  rejectMateAttempt(success ? "Eso llega tarde para el límite de jugadas." : "Esa jugada no va hacia la solución.");
  return false;
}

function kingNeighborSquares(square) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  const squares = [];
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (!df && !dr) continue;
      const nextFile = file + df;
      const nextRank = rank + dr;
      if (nextFile < 0 || nextFile > 7 || nextRank < 1 || nextRank > 8) continue;
      squares.push(FILES[nextFile] + nextRank);
    }
  }
  return squares;
}

function pieceLabel(piece) {
  return piece ? PIECE_NAME[piece.type] : "pieza";
}

function ownPiecePhrase(piece) {
  const name = pieceLabel(piece);
  const feminine = piece?.type === "r" || piece?.type === "q";
  return `${feminine ? "propia" : "propio"} ${name}`;
}

function pieceWithArticle(piece, square) {
  const name = pieceLabel(piece);
  const feminine = piece?.type === "r" || piece?.type === "q";
  return `${feminine ? "la" : "el"} ${name} de ${square}`;
}

function snapshotLessonPosition(chess, extra = {}) {
  const history = chess.history({ verbose: true });
  const last = history[history.length - 1];
  return {
    fen: chess.fen(),
    lastMove: last ? { from: last.from, to: last.to } : extra.lastMove || null,
    played: extra.played || null,
    beforeFen: extra.beforeFen || null,
    arrows: extra.arrows || [],
    marks: extra.marks || {},
    text: extra.text || "",
  };
}

function animateLessonMove(played, reverse) {
  if (!played) return 0;
  if (reverse) {
    const duration = animatePiece(played.to, played.from);
    const rook = castleRookMove(played);
    if (rook) animatePiece(rook.to, rook.from);
    if (played.captured) animatePieceAppear(capturedSquare(played));
    playSound("move");
    return duration;
  }
  if (played.captured) animateCapture(played);
  const duration = animatePiece(played.from, played.to);
  const rook = castleRookMove(played);
  if (rook) animatePiece(rook.from, rook.to);
  playSound(played.captured ? "capture" : "move");
  return duration;
}

function animatePieceAppear(square) {
  if (!square || prefersReducedMotion()) return;
  const piece = boardEl.querySelector(`.piece[data-square="${square}"]`);
  if (!piece) return;
  piece.animate(
    [
      { opacity: 0, transform: "scale(0.78)" },
      { opacity: 1, transform: "scale(1)" },
    ],
    { duration: 160, easing: "ease-out" }
  );
}

function mateLineFrom(chess, movesLeft) {
  if (movesLeft <= 0 || chess.isGameOver()) return chess.isCheckmate() ? [] : null;
  for (const move of chess.moves({ verbose: true })) {
    chess.move(move);
    if (chess.isCheckmate()) {
      chess.undo();
      return [move.san];
    }
    if (movesLeft === 1 || chess.isGameOver()) {
      chess.undo();
      continue;
    }
    const replies = chess.moves({ verbose: true });
    let ok = replies.length > 0;
    let sample = null;
    for (const reply of replies) {
      chess.move(reply);
      const rest = mateLineFrom(chess, movesLeft - 1);
      chess.undo();
      if (!rest) {
        ok = false;
        break;
      }
      if (!sample) sample = [reply.san, ...rest];
    }
    chess.undo();
    if (ok && sample) return [move.san, ...sample];
  }
  return null;
}

function findSolutionMove(chess, puzzle) {
  if (puzzle.solve) {
    const probe = new Chess();
    probe.load(chess.fen());
    try {
      const played = probe.move(puzzle.solve);
      if (played) return played;
    } catch { /* La línea guardada no aplica a esta posición. */ }
  }
  const wantMate = puzzle.goal !== "stalemate";
  return chess.moves({ verbose: true }).find((move) => {
    const probe = new Chess();
    probe.load(chess.fen());
    probe.move(move);
    return wantMate ? probe.isCheckmate() : probe.isStalemate();
  }) || null;
}

function coveringAttackers(chess, square, kingSquare, winner) {
  const probe = new Chess();
  probe.load(chess.fen(), { skipValidation: true });
  probe.remove(kingSquare);
  return probe.attackers(square, winner);
}

function probePiece(chess, square, kingSquare) {
  if (square === kingSquare) return null;
  return chess.get(square);
}

const COVER_PRIORITY = { k: 6, q: 5, r: 4, b: 3, n: 2, p: 1 };

function piecePriority(chess, square) {
  return COVER_PRIORITY[chess.get(square)?.type] || 0;
}

function arrowPoints(from, to) {
  return {
    x1: from.charCodeAt(0) - 97,
    y1: Number(from[1]),
    x2: to.charCodeAt(0) - 97,
    y2: Number(to[1]),
  };
}

function arrowsCollide(a, b) {
  const s1 = arrowPoints(a.from, a.to);
  const s2 = arrowPoints(b.from, b.to);
  const cross = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const onSegment = (px, py, qx, qy, rx, ry) => (
    Math.min(px, qx) <= rx && rx <= Math.max(px, qx)
    && Math.min(py, qy) <= ry && ry <= Math.max(py, qy)
  );
  const d1 = cross(s1.x1, s1.y1, s1.x2, s1.y2, s2.x1, s2.y1);
  const d2 = cross(s1.x1, s1.y1, s1.x2, s1.y2, s2.x2, s2.y2);
  const d3 = cross(s2.x1, s2.y1, s2.x2, s2.y2, s1.x1, s1.y1);
  const d4 = cross(s2.x1, s2.y1, s2.x2, s2.y2, s1.x2, s1.y2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  if (d1 === 0 && onSegment(s1.x1, s1.y1, s1.x2, s1.y2, s2.x1, s2.y1)) return true;
  if (d2 === 0 && onSegment(s1.x1, s1.y1, s1.x2, s1.y2, s2.x2, s2.y2)) return true;
  if (d3 === 0 && onSegment(s2.x1, s2.y1, s2.x2, s2.y2, s1.x1, s1.y1)) return true;
  if (d4 === 0 && onSegment(s2.x1, s2.y1, s2.x2, s2.y2, s1.x2, s1.y2)) return true;
  return a.to === b.to || a.from === b.from && a.to === b.to;
}

function chooseCoverArrow(chess, square, attackers, drawn) {
  const best = Math.max(...attackers.map((from) => piecePriority(chess, from)));
  const ranked = attackers.filter((from) => piecePriority(chess, from) === best);
  const open = ranked.find((from) => !drawn.some((arrow) => arrowsCollide({ from, to: square }, arrow)));
  return open || ranked[0];
}

function analyzeKingTrap(chess) {
  const kingColor = chess.turn();
  const winner = kingColor === "w" ? "b" : "w";
  const kingSquare = findKingSquareOn(chess, kingColor);
  const marks = { [kingSquare]: "king" };
  const arrows = [];
  const covered = [];
  const blocked = [];
  const free = [];
  const pending = [];
  if (chess.isCheck()) {
    for (const from of chess.attackers(kingSquare, winner)) {
      arrows.push({ from, to: kingSquare, kind: "check" });
    }
  }
  for (const square of kingNeighborSquares(kingSquare)) {
    const piece = chess.get(square);
    if (piece && piece.color === kingColor) {
      marks[square] = "block";
      blocked.push(`${square} la ocupa su ${ownPiecePhrase(piece)}`);
      continue;
    }
    const attackers = coveringAttackers(chess, square, kingSquare, winner);
    if (attackers.length) {
      marks[square] = "cover";
      pending.push({ square, attackers });
      const names = attackers.map((from) => pieceWithArticle(chess.get(from) || probePiece(chess, from, kingSquare), from));
      covered.push(`${square} la cubre ${names.join(" y ")}`);
      continue;
    }
    if (piece && piece.color !== kingColor) {
      free.push(`${square} tiene una pieza rival que el rey podría capturar`);
    } else if (!piece) {
      free.push(`${square} está libre`);
    }
  }
  pending.sort((a, b) => {
    const bestA = Math.max(...a.attackers.map((from) => piecePriority(chess, from)));
    const bestB = Math.max(...b.attackers.map((from) => piecePriority(chess, from)));
    return bestB - bestA;
  });
  for (const item of pending) {
    const from = chooseCoverArrow(chess, item.square, item.attackers, arrows);
    arrows.push({ from, to: item.square, kind: "cover" });
  }
  return { kingSquare, kingColor, winner, marks, arrows, covered, blocked, free };
}

function trapSummary(chess, analysis) {
  const side = analysis.kingColor === "w" ? "blanco" : "negro";
  if (chess.isCheckmate()) {
    return `Es mate. El rey ${side} está en jaque y no puede ir a ninguna casilla: las salidas están cubiertas o ocupadas por sus propias piezas.`;
  }
  if (chess.isStalemate()) {
    return `Es rey ahogado. El rey ${side} no está en jaque, pero tampoco tiene ninguna jugada legal. Al no poder mover, la partida es tablas.`;
  }
  return "Esta posición todavía no es mate ni ahogado.";
}

function buildMateLesson(puzzle) {
  const steps = [];
  const chess = new Chess();
  const useDemo = Array.isArray(puzzle.demoMoves) && puzzle.demoMoves.length;
  const startFen = useDemo ? (puzzle.demoFen || puzzle.fen) : puzzle.fen;
  chess.load(startFen);
  steps.push(snapshotLessonPosition(chess, {
    text: puzzle.intro || puzzle.text,
  }));

  const playSan = (san, note) => {
    const beforeFen = chess.fen();
    const played = chess.move(san);
    if (!played) return;
    steps.push(snapshotLessonPosition(chess, {
      played,
      beforeFen,
      lastMove: { from: played.from, to: played.to },
      arrows: [{ from: played.from, to: played.to, kind: "move" }],
      text: note || `${played.san}: la flecha marca la jugada. Mira qué casillas ataca y cuáles deja cubiertas.`,
    }));
  };

  if (useDemo) {
    puzzle.demoMoves.forEach((san, index) => playSan(san, puzzle.notes?.[index]));
  } else if (!chess.isGameOver()) {
    if (Array.isArray(puzzle.line) && puzzle.line.length) {
      puzzle.line.forEach((san) => playSan(san));
    } else {
      const solution = findSolutionMove(chess, puzzle);
      if (solution) playSan(solution.san);
      else if (puzzle.goal !== "stalemate") {
        const probe = new Chess();
        probe.load(chess.fen());
        const line = mateLineFrom(probe, puzzle.moves || 1);
        if (line) line.forEach((san) => playSan(san));
      }
    }
  }

  const analysis = analyzeKingTrap(chess);
  const checkers = chess.isCheck()
    ? chess.attackers(analysis.kingSquare, analysis.winner).map((from) => pieceWithArticle(chess.get(from), from))
    : [];
  steps.push(snapshotLessonPosition(chess, {
    arrows: analysis.arrows.filter((arrow) => arrow.kind === "check"),
    marks: { [analysis.kingSquare]: "king" },
    text: chess.isCheck()
      ? `El rey está en jaque por ${checkers.join(" y ")}. Las flechas rojas marcan el ataque.`
      : "El rey no está en jaque. Si además no puede mover ninguna pieza, la posición es ahogado y no mate.",
  }));
  steps.push(snapshotLessonPosition(chess, {
    arrows: analysis.arrows.filter((arrow) => arrow.kind === "cover"),
    marks: analysis.marks,
    text: [
      analysis.covered.length ? `Casillas cubiertas: ${analysis.covered.join("; ")}.` : "",
      analysis.blocked.length ? `Casillas tapadas: ${analysis.blocked.join("; ")}.` : "",
      analysis.free.length ? `Todavía hay salida: ${analysis.free.join("; ")}.` : "El rey no tiene ninguna casilla libre.",
    ].filter(Boolean).join(" "),
  }));
  steps.push(snapshotLessonPosition(chess, {
    arrows: analysis.arrows,
    marks: analysis.marks,
    text: trapSummary(chess, analysis),
  }));

  if (puzzle.contrast) {
    const other = new Chess();
    other.load(puzzle.fen);
    try {
      const played = other.move(puzzle.contrast);
      if (played) {
        const otherAnalysis = analyzeKingTrap(other);
        steps.push(snapshotLessonPosition(other, {
          played,
          beforeFen: puzzle.fen,
          lastMove: { from: played.from, to: played.to },
          arrows: [{ from: played.from, to: played.to, kind: "move" }, ...otherAnalysis.arrows],
          marks: otherAnalysis.marks,
          text: `Comparación: ${played.san}. ${trapSummary(other, otherAnalysis)}`,
        }));
      }
    } catch { /* La comparación es opcional. */ }
  }
  return steps;
}

function lessonTransition(fromIndex, toIndex) {
  if (Math.abs(toIndex - fromIndex) !== 1) return null;
  const moveIndex = Math.max(fromIndex, toIndex);
  const before = state.lesson.steps[moveIndex - 1];
  const moveStep = state.lesson.steps[moveIndex];
  if (!before || !moveStep?.played || moveStep.beforeFen !== before.fen) return null;
  return { played: moveStep.played, reverse: toIndex < fromIndex };
}

function applyLessonStep(index) {
  if (!state.lesson) return;
  const previous = state.lesson.index;
  const next = Math.max(0, Math.min(state.lesson.steps.length - 1, index));
  const step = state.lesson.steps[next];
  const transition = previous === next ? null : lessonTransition(previous, next);
  state.lesson.index = next;
  state.lesson.marks = step.marks || {};
  state.chess = new Chess();
  state.chess.load(step.fen);
  state.startFen = step.fen;
  state.viewPly = null;
  state.selected = null;
  state.legalTargets = [];
  state.lastMove = step.lastMove;
  state.hint = null;
  state.gameOver = state.chess.isGameOver();
  resultEl.classList.add("hidden");
  state.lessonHoldArrows = !!transition;
  render();
  if (!transition) return;
  const duration = animateLessonMove(transition.played, transition.reverse);
  state.animatingUntil = Date.now() + duration;
  setTimeout(() => {
    state.lessonHoldArrows = false;
    paintLessonArrows();
  }, duration);
}

function startMateLesson() {
  if (state.mode !== "mates") return;
  const puzzle = currentMatePuzzle();
  send({ type: "stop" });
  invalidateSearch();
  setThinking(false);
  try {
    const steps = buildMateLesson(puzzle);
    if (!steps.length) throw new Error("empty lesson");
    state.lesson = { steps, index: 0, marks: {}, autoplay: true };
    applyLessonStep(0);
    scheduleLessonAutoplay();
  } catch (error) {
    state.lesson = null;
    setSaveStatus("No se pudo abrir la explicación de este mate.");
    render();
  }
}

function stopLessonAutoplay() {
  clearTimeout(state.lessonTimer);
  state.lessonTimer = 0;
  if (state.lesson) state.lesson.autoplay = false;
}

function scheduleLessonAutoplay() {
  clearTimeout(state.lessonTimer);
  state.lessonTimer = 0;
  if (!state.lesson || state.lesson.locked || !state.lesson.autoplay) return;
  if (state.lesson.index >= state.lesson.steps.length - 1) {
    state.lesson.autoplay = false;
    return;
  }
  state.lessonTimer = setTimeout(() => {
    state.lessonTimer = 0;
    if (!state.lesson?.autoplay) return;
    const next = state.lesson.index + 1;
    if (next >= state.lesson.steps.length) {
      state.lesson.autoplay = false;
      return;
    }
    applyLessonStep(next);
    scheduleLessonAutoplay();
  }, 3000);
}

function closeMateLesson(reload = true) {
  stopLessonAutoplay();
  if (!state.lesson) return;
  state.lesson = null;
  paintLessonArrows();
  if (reload && state.mode === "mates") loadMatePuzzle(state.mateIndex);
}

function stepMateLesson(delta) {
  if (!state.lesson || state.lesson.locked) return;
  stopLessonAutoplay();
  const next = state.lesson.index + delta;
  if (next < 0) return;
  if (next >= state.lesson.steps.length) {
    closeMateLesson(true);
    return;
  }
  applyLessonStep(next);
}

function renderMoves() {
  const fullHistory = state.chess.history();
  const history = fullHistory;
  const currentPly = isViewingHistory() ? state.viewPly : history.length;
  moveListEl.innerHTML = "";
  for (let i = 0; i < history.length; i += 2) {
    const li = document.createElement("li");
    const white = document.createElement("span");
    white.textContent = spanishSan(history[i]);
    white.dataset.ply = String(i + 1);
    if (currentPly === i + 1) white.classList.add("current");
    markAnalyzedMove(white, i + 1);
    if (state.comments[i + 1]) {
      white.classList.add("commented");
      white.title = state.comments[i + 1];
    }
    li.appendChild(white);
    const black = document.createElement("span");
    if (history[i + 1]) {
      black.textContent = spanishSan(history[i + 1]);
      black.dataset.ply = String(i + 2);
      if (currentPly === i + 2) black.classList.add("current");
      markAnalyzedMove(black, i + 2);
      if (state.comments[i + 2]) {
        black.classList.add("commented");
        black.title = state.comments[i + 2];
      }
    }
    li.appendChild(black);
    moveListEl.appendChild(li);
  }
  if (!isViewingHistory()) moveListEl.scrollTop = moveListEl.scrollHeight;
  else {
    const current = moveListEl.querySelector(".current");
    if (current) {
      const listRect = moveListEl.getBoundingClientRect();
      const itemRect = current.getBoundingClientRect();
      if (itemRect.top < listRect.top) moveListEl.scrollTop -= listRect.top - itemRect.top + 8;
      else if (itemRect.bottom > listRect.bottom) moveListEl.scrollTop += itemRect.bottom - listRect.bottom + 8;
    }
  }
  renderMoveProgress();

  const reviewLabel = document.getElementById("review-label");
  const liveBtn = document.getElementById("btn-live");
  if (reviewLabel && liveBtn) {
    reviewLabel.classList.toggle("hidden", !isViewingHistory());
    liveBtn.classList.toggle("hidden", !isViewingHistory());
    if (isViewingHistory()) {
      const total = fullHistory.length;
      reviewLabel.textContent = state.viewPly === 0
        ? "Viendo la posición inicial"
        : `Viendo la jugada ${state.viewPly} de ${total}`;
    }
  }
}

function scoreToWhite(info) {
  if (!info) return 0;
  const stm = state.chess.turn();
  if (info.mate != null) {
    const mate = stm === "w" ? info.mate : -info.mate;
    return mate > 0 ? 10000 : -10000;
  }
  const cp = info.score || 0;
  return stm === "w" ? cp : -cp;
}

function formatEval(info) {
  if (!info) return "—";
  const stm = state.chess.turn();
  if (info.mate != null) {
    const mate = stm === "w" ? info.mate : -info.mate;
    return mate > 0 ? `M${mate}` : `-M${Math.abs(mate)}`;
  }
  const cp = ((stm === "w" ? info.score : -info.score) || 0) / 100;
  return `${cp > 0 ? "+" : ""}${cp.toFixed(2)}`;
}

function renderSearch(info) {
  const evalText = formatEval(info);
  document.getElementById("stat-eval").textContent = evalText;
  document.getElementById("stat-depth").textContent = info.depth ?? "—";
  document.getElementById("stat-nodes").textContent = info.nodes ? info.nodes.toLocaleString("es") : "—";
  document.getElementById("stat-nps").textContent = info.nps ? info.nps.toLocaleString("es") : "—";
  document.getElementById("eval-label").textContent = evalText;

  const whiteScore = scoreToWhite(info);
  const clamped = Math.max(-800, Math.min(800, whiteScore));
  const pct = 50 + (clamped / 800) * 50;
  document.getElementById("eval-fill").style.height = `${pct}%`;

  if (info.pv && info.pv.length) {
    document.getElementById("pv-line").textContent = pvToSan(info.pv) || info.pv.slice(0, 10).join(" ");
  }
}

function updateResignButton() {
  const btn = document.getElementById("btn-resign");
  const drawBtn = document.getElementById("btn-draw");
  if (btn) btn.disabled = state.editing || state.gameOver;
  if (drawBtn) drawBtn.disabled = state.editing || state.gameOver || !!state.loadedGameId;
  const undoBtn = document.getElementById("btn-undo");
  if (undoBtn) undoBtn.disabled = state.editing;
  const setupBtn = document.getElementById("btn-setup");
  if (setupBtn) setupBtn.disabled = state.editing;
}

function showResignResult() {
  const winner = state.resigned === "w" ? "negras" : "blancas";
  const loser = state.resigned === "w" ? "blancas" : "negras";
  resultTextEl.textContent = `Se rinden las ${loser} · ganan las ${winner}`;
  resultEl.classList.remove("hidden");
}

function hideResignPrompt() {
  state.resignPrompt = false;
  resignEl.classList.add("hidden");
}

function openResignPrompt() {
  if (state.gameOver || state.pendingPromo) return;
  state.resignPrompt = true;
  resignEl.classList.remove("hidden");
}

function offerDraw() {
  if (state.gameOver || state.editing || state.tutorial || state.loadedGameId) return;
  openConfirmPrompt("¿Ofrecer tablas?", () => {
    const diff = materialDiff(state.chess);
    const machineSide = engineSide();
    const engineAhead = machineSide === "w" ? diff : -diff;
    if (state.mode === "play" && engineAhead >= 2) {
      setSaveStatus("La máquina rechazó las tablas.");
      return;
    }
    state.agreedDraw = true;
    state.gameOver = true;
    send({ type: "stop" });
    invalidateSearch();
    setThinking(false);
    playSound("end");
    resultTextEl.textContent = "Tablas de común acuerdo";
    resultEl.classList.remove("hidden");
    updateResignButton();
    render();
    saveCurrentGame();
  }, 0, "#game-card");
}

function splitImportedGames(text) {
  const normalized = String(text || "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  const parts = normalized.split(/\n(?=\[Event\s)/).map((part) => part.trim()).filter(Boolean);
  return parts.length ? parts : [normalized];
}

async function importGamesFile(file) {
  let text = "";
  try {
    text = await file.text();
  } catch {
    setSaveStatus("No se pudo leer el archivo.");
    return;
  }
  const pgns = splitImportedGames(text);
  let imported = 0;
  for (const pgn of pgns) {
    const chess = new Chess();
    try {
      chess.loadPgn(pgn);
    } catch {
      continue;
    }
    const history = chess.history({ verbose: true });
    if (!history.length) continue;
    const headers = chess.getHeaders();
    const game = {
      id: `${Date.now()}-${imported}`,
      savedAt: new Date().toISOString(),
      name: headers.Event && headers.Event !== "?" ? headers.Event : "",
      pgn: chess.pgn() || pgn,
      startFen: startFenFromPgn(chess),
      mode: "play",
      playerSide: "w",
      level: state.level,
      result: headers.Result || "*",
      moves: history.map((move, index) => ({
        ply: index + 1,
        san: move.san,
        uci: move.from + move.to + (move.promotion || ""),
        color: move.color,
        thinkMs: 0,
        quality: null,
        qualityLabel: null,
        why: null,
        loss: null,
        bestSan: null,
      })),
    };
    try {
      const response = await apiFetch("/api/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(game),
      });
      const data = await response.json();
      if (Array.isArray(data.games)) state.savedGames = data.games;
      imported += 1;
    } catch {
      break;
    }
  }
  renderSavedGames();
  setSaveStatus(imported === 1 ? "Se importó 1 partida." : imported ? `Se importaron ${imported} partidas.` : "No se encontró ninguna partida válida.");
}

function resign(side) {
  hideResignPrompt();
  send({ type: "stop" });
  invalidateSearch();
  setThinking(false);
  state.resigned = side;
  state.gameOver = true;
  state.selected = null;
  state.legalTargets = [];
  state.hint = null;
  playSound("end");
  showResignResult();
  updateHintButton();
  updateResignButton();
  render();
  saveCurrentGame();
}

function updateGameOver() {
  if (state.resigned) {
    state.gameOver = true;
    resultEl.classList.remove("hidden");
    showResignResult();
    updateHintButton();
    updateResignButton();
    return;
  }
  if (state.agreedDraw || state.flagged) {
    state.gameOver = true;
    resultEl.classList.remove("hidden");
    updateHintButton();
    updateResignButton();
    return;
  }
  state.gameOver = state.chess.isGameOver();
  updateHintButton();
  updateResignButton();
  if (!state.gameOver) {
    clearMateSequence();
    resultEl.classList.add("hidden");
    return;
  }
  if (isViewingHistory() || state.lesson) {
    clearMateSequence();
    resultEl.classList.add("hidden");
    return;
  }

  let text = "Tablas";
  if (state.chess.isCheckmate()) {
    text = state.chess.turn() === "w" ? "Jaque mate · ganan las negras" : "Jaque mate · ganan las blancas";
    resultTextEl.textContent = text;
    const rematch = document.getElementById("btn-rematch");
    if (rematch) rematch.textContent = state.mode === "mates" ? "Siguiente mate" : "Jugar otra vez";
    startMateSequence();
    if (state.mode !== "mates") saveCurrentGame();
    return;
  }
  if (state.mode === "mates") {
    resultEl.classList.add("hidden");
    return;
  }
  if (state.chess.isStalemate()) {
    text = "Ahogado · tablas";
  } else if (state.chess.isDraw()) {
    text = "Tablas";
  }
  resultTextEl.textContent = text;
  resultEl.classList.remove("hidden");
  saveCurrentGame();
}

function render() {
  const chess = displayChess();
  const history = chess.history({ verbose: true });
  const last = history[history.length - 1];
  const lastMove = state.editing ? null : (last ? { from: last.from, to: last.to } : (isViewingHistory() ? null : state.lastMove));
  const checkSquare = !state.editing && chess.isCheck() ? findKingSquareOn(chess, chess.turn()) : null;
  boardEl.innerHTML = "";

  for (let rankIdx = 0; rankIdx < 8; rankIdx++) {
    for (let fileIdx = 0; fileIdx < 8; fileIdx++) {
      const square = squareAt(fileIdx, rankIdx);
      const isLight = (fileIdx + rankIdx) % 2 === 0;
      const sq = document.createElement("div");
      sq.className = `square ${isLight ? "light" : "dark"}`;
      sq.dataset.square = square;

      if (lastMove && (lastMove.from === square || lastMove.to === square)) {
        sq.classList.add("last");
      }
      if (state.selected === square || state.editSelected === square || state.premoveFrom === square) sq.classList.add("selected");
      if (state.premove && (state.premove.from === square || state.premove.to === square)) sq.classList.add("premove");
      if (checkSquare === square) sq.classList.add("check");
      if (state.marks[square]) sq.classList.add("marked");
      if (state.lesson?.marks?.[square]) sq.classList.add(`lesson-${state.lesson.marks[square]}`);
      if (state.mateHint?.marks?.[square]) sq.classList.add(`lesson-${state.mateHint.marks[square]}`);
      if (!isViewingHistory() && state.hint && (state.hint.from === square || state.hint.to === square)) {
        sq.classList.add("hint");
        if (state.hint.kind === "rival") sq.classList.add("rival");
      }

      if (state.showCoords && fileIdx === 0) {
        const rankLabel = document.createElement("span");
        rankLabel.className = "coord rank";
        rankLabel.textContent = square[1];
        sq.appendChild(rankLabel);
      }
      if (state.showCoords && rankIdx === 7) {
        const fileLabel = document.createElement("span");
        fileLabel.className = "coord file";
        fileLabel.textContent = square[0];
        sq.appendChild(fileLabel);
      }

      if (!state.editing && state.legalTargets.includes(square)) {
        const marker = document.createElement("span");
        marker.className = chess.get(square) ? "ring" : "dot";
        sq.appendChild(marker);
      }

      const piece = chess.get(square);
      if (piece) {
        const pieceEl = document.createElement("div");
        pieceEl.className = "piece";
        pieceEl.dataset.square = square;
        pieceEl.innerHTML = pieceMarkup(piece.type, piece.color);
        sq.appendChild(pieceEl);
      }

      boardEl.appendChild(sq);
    }
  }

  const turn = chess.turn() === "w" ? "blancas" : "negras";
  turnLabelEl.textContent = state.editing
    ? `Armando la posición · mueven las ${turn}`
    : state.gameOver && !isViewingHistory()
    ? "La partida terminó"
      : isViewingHistory()
        ? `Revisando · mueven las ${turn}`
        : state.thinking
          ? (state.mode === "help" ? "CheesBot está ayudando…" : "CheesBot está pensando…")
          : state.mode === "help" && state.helpOverride
            ? `Elige tu jugada · ${turn}`
            : state.mode === "help"
              ? (state.rivalHints && state.hint?.kind === "rival"
                ? `Mueve el rival · la flecha marca su mejor jugada`
                : `Mueve el rival · ${turn}`)
              : state.mode === "analysis"
                ? `Analizando · mueven las ${turn}`
                : `Mueven las ${turn}`;

  if (!state.replay?.active && state.moveTimes.length > state.chess.history().length) {
    state.moveTimes.length = state.chess.history().length;
  }
  renderMoves();
  renderStudyUi();
  renderCaptured();
  updateSideUi();
  renderAnalysisPanel();
  renderReplayPanel();
  renderSavedGames();
  renderLiveClocks();
  paintHint();
  if (state.mateStarted && state.chess.isCheckmate() && !isViewingHistory()) {
    const kingSquare = findKingSquareOn(state.chess, state.chess.turn());
    const king = kingSquare ? boardEl.querySelector(`[data-square="${kingSquare}"] .piece`) : null;
    if (king && !king.classList.contains("king-collapse") && !king.classList.contains("king-fallen")) {
      king.classList.add("king-fallen");
    }
  }
}

function findKingSquareOn(chess, color) {
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const piece = board[r][f];
      if (piece && piece.type === "k" && piece.color === color) {
        return FILES[f] + (8 - r);
      }
    }
  }
  return null;
}

function squareFromPoint(x, y) {
  const rect = boardEl.getBoundingClientRect();
  if (x < rect.left || y < rect.top || x > rect.right || y > rect.bottom) return null;
  const fileIdx = Math.min(7, Math.max(0, Math.floor(((x - rect.left) / rect.width) * 8)));
  const rankIdx = Math.min(7, Math.max(0, Math.floor(((y - rect.top) / rect.height) * 8)));
  return squareAt(fileIdx, rankIdx);
}

function onPointerDown(event) {
  if (state.pendingPromo || state.resignPrompt || state.confirmPrompt || state.namePrompt) return;
  const squareEl = event.target.closest("[data-square]");
  if (!squareEl) return;
  const square = squareEl.dataset.square;

  if (state.editing) {
    if (event.button === 2) {
      event.preventDefault();
      removeEditorPiece(square);
      return;
    }
    if (event.button !== 0) return;
    handleEditorPointer(square);
    const pieceEl = boardEl.querySelector(`.piece[data-square="${square}"]`);
    if (pieceEl && state.editBrush !== "erase") {
      state.drag = {
        from: square,
        pieceEl,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
        editor: true,
      };
    }
    return;
  }

  if (event.button !== 0) return;
  if (canQueuePremove()) {
    handlePremoveSquare(square);
    const pieceEl = boardEl.querySelector(`.piece[data-square="${square}"]`);
    if (pieceEl && state.premoveFrom === square) {
      state.drag = {
        from: square,
        pieceEl,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
        premove: true,
      };
    }
    return;
  }
  const chess = boardChess();
  const piece = chess.get(square);

  if (piece && piece.color === chess.turn() && isHumanTurn() && !state.thinking) {
    selectSquare(square);
    const pieceEl = boardEl.querySelector(`.piece[data-square="${square}"]`);
    state.drag = {
      from: square,
      pieceEl,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
  } else {
    selectSquare(square);
  }
}

function onPointerMove(event) {
  if (!state.drag) return;
  const dx = event.clientX - state.drag.startX;
  const dy = event.clientY - state.drag.startY;
  if (!state.drag.moved && Math.hypot(dx, dy) < 6) return;

  if (!state.drag.moved) {
    state.drag.moved = true;
    if (state.drag.palette) {
      const ghost = document.createElement("div");
      ghost.className = "piece dragging";
      ghost.innerHTML = pieceMarkup(state.drag.brush[1], state.drag.brush[0]);
      document.body.appendChild(ghost);
      state.drag.ghost = ghost;
    } else {
      const ghost = state.drag.pieceEl;
      if (ghost) {
        ghost.classList.add("dragging");
        document.body.appendChild(ghost);
      }
      state.drag.ghost = ghost;
    }
  }

  if (state.drag.ghost) placeDragGhost(state.drag.ghost, event.clientX, event.clientY);
}

function placeDragGhost(ghost, x, y) {
  const size = ghost.offsetWidth || 48;
  ghost.style.left = "0px";
  ghost.style.top = "0px";
  ghost.style.transform = `translate3d(${x - size / 2}px, ${y - size / 2}px, 0) scale(1.08)`;
}

function clearDragGhost(drag) {
  if (drag?.ghost) drag.ghost.remove();
  document.querySelectorAll(".piece.dragging").forEach((el) => el.remove());
}

function onPointerUp(event) {
  if (!state.drag) return;
  const drag = state.drag;
  state.drag = null;
  clearDragGhost(drag);

  if (!drag.moved) return;

  let moved = false;
  try {
    const target = squareFromPoint(event.clientX, event.clientY);
    if (drag.palette) {
      if (target && drag.brush) {
        placeEditorPiece(target, drag.brush);
        moved = true;
      }
    } else if (drag.editor) {
      if (target) moved = moveEditorPiece(drag.from, target);
      else {
        removeEditorPiece(drag.from);
        moved = true;
      }
    } else if (drag.premove && target) {
      moved = queuePremove(drag.from, target);
    } else if (target) {
      state.dropFrom = { x: event.clientX, y: event.clientY };
      moved = tryMove(drag.from, target);
      state.dropFrom = null;
    }
  } finally {
    if (!moved) render();
  }
}

function onPointerCancel() {
  if (!state.drag) return;
  const drag = state.drag;
  state.drag = null;
  clearDragGhost(drag);
  render();
}

function hideConfirmPrompt() {
  state.confirmPrompt = false;
  state.pendingConfirm = null;
  clearTimeout(state.confirmTimer);
  clearInterval(state.confirmTick);
  state.confirmTimer = 0;
  state.confirmTick = 0;
  const countdown = document.getElementById("confirm-countdown");
  if (countdown) {
    countdown.textContent = "";
    countdown.classList.add("hidden");
  }
  confirmEl.classList.add("hidden");
}

function openConfirmPrompt(text, action, autoContinueMs = 0, hostSelector = "#save-card") {
  hideConfirmPrompt();
  const host = document.querySelector(hostSelector) || document.getElementById("save-card");
  if (host && confirmEl.parentElement !== host) host.appendChild(confirmEl);
  state.confirmPrompt = true;
  state.pendingConfirm = action;
  document.getElementById("confirm-text").textContent = text;
  confirmEl.classList.remove("hidden");
  if (!autoContinueMs) return;

  const countdown = document.getElementById("confirm-countdown");
  const deadline = Date.now() + autoContinueMs;
  const paintCountdown = () => {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    countdown.textContent = left === 1
      ? "Si no cancelas, continúa en 1 segundo."
      : `Si no cancelas, continúa en ${left} segundos.`;
    countdown.classList.remove("hidden");
  };
  paintCountdown();
  state.confirmTick = setInterval(paintCountdown, 200);
  state.confirmTimer = setTimeout(() => {
    const next = state.pendingConfirm;
    hideConfirmPrompt();
    if (next) next();
  }, autoContinueMs);
}

function requestNewGame(afterConfirm) {
  if (state.tutorial) return;
  const start = () => {
    if (afterConfirm) afterConfirm();
    else newGame();
  };
  if (!gameInProgress()) {
    start();
    return;
  }
  openConfirmPrompt("¿Empezar una partida nueva? Se perderá la partida actual.", start, 5000, "#game-card");
}

function pgnWithComments(pgn, comments, startFen) {
  const chess = startFen ? new Chess(startFen) : new Chess();
  try {
    chess.loadPgn(pgn);
  } catch {
    return pgn;
  }
  const moves = chess.history({ verbose: true });
  const replay = startFen ? new Chess(startFen) : new Chess();
  if (startFen) replay.header("SetUp", "1", "FEN", startFen);
  moves.forEach((move, index) => {
    replay.move(move);
    const comment = comments?.[index + 1];
    if (comment) replay.setComment(comment);
  });
  return replay.pgn();
}

function buildPgn() {
  if (state.startFen) {
    state.chess.header("SetUp", "1", "FEN", state.startFen);
  }
  return pgnWithComments(state.chess.pgn(), state.comments, state.startFen);
}

async function copyPgn() {
  const pgn = buildPgn() || "";
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(pgn);
      setSaveStatus("PGN copiado.");
      return;
    }
  } catch {
    // El navegador puede bloquear el portapapeles; se intenta el respaldo.
  }
  const area = document.createElement("textarea");
  area.value = pgn;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.left = "-9999px";
  document.body.appendChild(area);
  area.select();
  const copied = document.execCommand("copy");
  area.remove();
  setSaveStatus(copied ? "PGN copiado." : "No se pudo copiar el PGN.");
}

function downloadPgn() {
  const blob = new Blob([buildPgn() || ""], { type: "application/x-chess-pgn" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "partida.pgn";
  link.click();
  URL.revokeObjectURL(url);
  setSaveStatus("PGN descargado.");
}

function startFenFromPgn(chess) {
  const fen = chess.getHeaders().FEN || "";
  if (!fen || fen === START_FEN) return null;
  return fen;
}

function parseLoadedGame(text) {
  const asFen = new Chess();
  try {
    asFen.load(text);
    return {
      chess: asFen,
      startFen: asFen.fen() === START_FEN ? null : asFen.fen(),
      kind: "fen",
    };
  } catch {
    // Si no es un FEN, se intenta como PGN.
  }

  const asPgn = new Chess();
  asPgn.loadPgn(text);
  return {
    chess: asPgn,
    startFen: startFenFromPgn(asPgn),
    kind: "pgn",
  };
}

function setSetupStatus(text) {
  const el = document.getElementById("setup-status");
  if (el) el.textContent = text || "";
}

function hideSetup() {
  document.getElementById("setup")?.classList.add("hidden");
}

function leaveEditor() {
  state.editing = false;
  state.editBrush = null;
  state.editSelected = null;
  state.editSnapshot = null;
  hideSetup();
  updateResignButton();
  updateHintButton();
}

function snapshotGame() {
  return {
    startFen: state.startFen,
    moves: state.chess.history({ verbose: true }).map((move) => move.from + move.to + (move.promotion || "")),
    lastMove: state.lastMove,
    gameOver: state.gameOver,
    resigned: state.resigned,
    helpOverride: state.helpOverride,
    moveTimes: state.moveTimes.slice(),
    analysisRecords: state.analysisRecords.slice(),
    savedGameId: state.savedGameId,
    loadedGameId: state.loadedGameId,
  };
}

function restoreSnapshot(snapshot) {
  state.chess = snapshot.startFen ? new Chess(snapshot.startFen) : new Chess();
  for (const uci of snapshot.moves) {
    state.chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4],
    });
  }
  state.startFen = snapshot.startFen;
  state.lastMove = snapshot.lastMove;
  state.gameOver = snapshot.gameOver;
  state.resigned = snapshot.resigned;
  state.helpOverride = snapshot.helpOverride;
  state.moveTimes = Array.isArray(snapshot.moveTimes) ? snapshot.moveTimes.slice() : [];
  state.analysisRecords = Array.isArray(snapshot.analysisRecords) ? snapshot.analysisRecords.slice() : [];
  state.savedGameId = snapshot.savedGameId || null;
  state.loadedGameId = snapshot.loadedGameId || null;
}

function inferCastling() {
  const has = (square, type, color) => {
    const piece = state.chess.get(square);
    return piece && piece.type === type && piece.color === color;
  };
  let rights = "";
  if (has("e1", "k", "w")) {
    if (has("h1", "r", "w")) rights += "K";
    if (has("a1", "r", "w")) rights += "Q";
  }
  if (has("e8", "k", "b")) {
    if (has("h8", "r", "b")) rights += "k";
    if (has("a8", "r", "b")) rights += "q";
  }
  return rights || "-";
}

function buildEditorFen() {
  return `${state.chess.fen().split(" ")[0]} ${state.chess.turn()} ${inferCastling()} - 0 1`;
}

function editorError(fen) {
  const kings = { w: 0, b: 0 };
  for (const row of state.chess.board()) {
    for (const piece of row) {
      if (piece?.type === "k") kings[piece.color] += 1;
    }
  }
  if (kings.w !== 1) return "Hace falta un rey blanco.";
  if (kings.b !== 1) return "Hace falta un rey negro.";
  const ranks = fen.split(" ")[0].split("/");
  if (/[pP]/.test(ranks[0]) || /[pP]/.test(ranks[7])) {
    return "Los peones no pueden estar en la primera ni en la última fila.";
  }
  try {
    const chess = new Chess(fen);
    if (opponentKingInCheck(chess)) {
      return "Esa posición no se puede jugar: el rey que no mueve está en jaque.";
    }
  } catch {
    return "Esa posición no se puede jugar. Revisa si el rey que no mueve está en jaque.";
  }
  return null;
}

function opponentKingInCheck(chess) {
  const opponent = chess.turn() === "w" ? "b" : "w";
  const kingSquare = findKingSquareOn(chess, opponent);
  return !kingSquare || chess.isAttacked(kingSquare, chess.turn());
}

const PIECE_NAMES = { k: "Rey", q: "Dama", r: "Torre", b: "Alfil", n: "Caballo", p: "Peón" };

function paintSetupPalette() {
  const palette = document.getElementById("setup-palette");
  if (!palette) return;
  palette.innerHTML = "";
  for (const color of ["w", "b"]) {
    const row = document.createElement("div");
    row.className = "setup-palette-row";
    const side = document.createElement("span");
    side.className = "setup-side";
    side.textContent = color === "w" ? "Blancas" : "Negras";
    row.appendChild(side);
    for (const type of ["k", "q", "r", "b", "n", "p"]) {
      const brush = `${color}${type}`;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.brush = brush;
      const feminine = type === "q" || type === "r";
      const shade = color === "w" ? (feminine ? "blanca" : "blanco") : (feminine ? "negra" : "negro");
      btn.title = `${PIECE_NAMES[type]} ${shade}`;
      btn.setAttribute("aria-label", btn.title);
      btn.innerHTML = `${pieceMarkup(type, color)}<span>${PIECE_NAMES[type]}</span>`;
      btn.classList.toggle("active", state.editBrush === brush);
      btn.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        state.editBrush = state.editBrush === brush ? null : brush;
        state.editSelected = null;
        if (!state.editBrush) {
          paintSetupPalette();
          render();
          return;
        }
        state.drag = {
          from: null,
          brush,
          startX: event.clientX,
          startY: event.clientY,
          moved: false,
          editor: true,
          palette: true,
        };
        paintSetupPalette();
      });
      row.appendChild(btn);
    }
    palette.appendChild(row);
  }
  const erase = document.createElement("button");
  erase.type = "button";
  erase.className = "setup-erase";
  erase.dataset.brush = "erase";
  erase.textContent = "Quitar";
  erase.classList.toggle("active", state.editBrush === "erase");
  erase.addEventListener("click", () => {
    state.editBrush = state.editBrush === "erase" ? null : "erase";
    state.editSelected = null;
    paintSetupPalette();
    render();
  });
  palette.appendChild(erase);
}

function updateSetupTurnUi() {
  for (const btn of document.querySelectorAll("#setup-turn button[data-turn]")) {
    btn.classList.toggle("active", btn.dataset.turn === state.chess.turn());
  }
}

function placeEditorPiece(square, brush) {
  const color = brush[0];
  const type = brush[1];
  state.chess.remove(square);
  if (!state.chess.put({ type, color }, square)) {
    setSetupStatus(type === "k" ? "Solo puede haber un rey de cada color." : "No se pudo colocar esa pieza.");
    render();
    return;
  }
  setSetupStatus("");
  render();
}

function removeEditorPiece(square) {
  state.chess.remove(square);
  state.editSelected = null;
  setSetupStatus("");
  render();
}

function moveEditorPiece(from, to) {
  if (from === to) return false;
  const piece = state.chess.get(from);
  if (!piece) return false;
  state.chess.remove(from);
  state.chess.remove(to);
  if (!state.chess.put(piece, to)) {
    state.chess.put(piece, from);
    setSetupStatus("Solo puede haber un rey de cada color.");
    render();
    return false;
  }
  state.editSelected = null;
  setSetupStatus("");
  render();
  return true;
}

function handleEditorPointer(square) {
  if (state.editBrush === "erase") {
    removeEditorPiece(square);
    return;
  }
  if (state.editBrush) {
    placeEditorPiece(square, state.editBrush);
    return;
  }
  const piece = state.chess.get(square);
  if (state.editSelected && state.editSelected !== square) {
    moveEditorPiece(state.editSelected, square);
    return;
  }
  state.editSelected = piece ? square : null;
  render();
}

function enterEditor() {
  send({ type: "stop" });
  invalidateSearch();
  setThinking(false);
  state.editSnapshot = snapshotGame();
  const fen = state.chess.fen();
  state.chess = new Chess(fen);
  state.editing = true;
  state.editBrush = null;
  state.editSelected = null;
  state.selected = null;
  state.legalTargets = [];
  state.hint = null;
  state.viewPly = null;
  hidePromotion();
  hideResignPrompt();
  hideConfirmPrompt();
  resultEl.classList.add("hidden");
  document.getElementById("setup").classList.remove("hidden");
  paintSetupPalette();
  updateSetupTurnUi();
  updateResignButton();
  updateHintButton();
  setSetupStatus("");
  render();
}

function cancelEditor() {
  if (!state.editing) return;
  const snapshot = state.editSnapshot;
  leaveEditor();
  if (snapshot) restoreSnapshot(snapshot);
  resultEl.classList.toggle("hidden", !state.gameOver);
  if (state.gameOver && state.resigned) showResignResult();
  else if (state.gameOver) updateGameOver();
  render();
  if (!state.gameOver && engineToMove()) requestEngineMove();
  else if (!state.gameOver && state.mode === "help" && state.helpOverride) requestHelpAnalysis();
  else maybeRequestRivalHint();
  if (state.mode === "analysis") queueMissingAnalysis();
}

async function playEditorPosition() {
  if (!state.editing) return;
  const fen = buildEditorFen();
  const error = editorError(fen);
  if (error) {
    setSetupStatus(error);
    return;
  }
  const snapshot = state.editSnapshot;
  leaveEditor();
  if (snapshot) restoreSnapshot(snapshot);
  const keptOriginal = !!(snapshot && snapshot.moves.length);
  if (keptOriginal && !state.loadedGameId) await saveCurrentGame();
  applyFen(fen);
  setSaveStatus(keptOriginal
    ? "La partida original queda en la lista. La continuación empieza desde la posición armada."
    : "Posición armada.");
}

function applyFen(text) {
  if (!state.loadedGameId) saveCurrentGame();
  let loaded;
  try {
    loaded = parseLoadedGame(text);
  } catch {
    setSaveStatus("Ese FEN o PGN no es válido.");
    return false;
  }

  if (opponentKingInCheck(loaded.chess)) {
    setSaveStatus("Esa posición no se puede jugar: el rey que no mueve está en jaque.");
    return false;
  }

  send({ type: "stop" });
  invalidateSearch();
  resetAnalysis();
  state.chess = loaded.chess;
  state.startFen = loaded.startFen;
  const history = loaded.chess.history({ verbose: true });
  const last = history[history.length - 1];
  const openAtStart = loaded.kind === "pgn" && history.length > 0;
  state.viewPly = openAtStart ? 0 : null;
  state.selected = null;
  state.legalTargets = [];
  state.lastMove = openAtStart ? null : (last ? { from: last.from, to: last.to } : null);
  state.hint = null;
  state.lastInfo = null;
  state.helpOverride = false;
  state.resigned = null;
  state.agreedDraw = false;
  state.flagged = null;
  state.gameOver = false;
  state.loadedGameId = null;
  state.savedGameId = null;
  state.comments = {};
  state.moveTimes = [];
  resetClocks();
  stopReplay();
  startTurnClock();
  applyOrientation();
  setThinking(false);
  hidePromotion();
  hideResignPrompt();
  hideConfirmPrompt();
  resultEl.classList.add("hidden");
  clearMateSequence();
  updateResignButton();
  showBoardFx(null);
  document.getElementById("pv-line").textContent = "La línea principal aparecerá aquí.";
  document.getElementById("eval-fill").style.height = "50%";
  document.getElementById("eval-label").textContent = "0.0";
  send({ type: "newgame" });
  leaveEditor();
  render();
  updateGameOver();
  if (!isViewingHistory()) {
    if (!state.gameOver && engineToMove()) requestEngineMove();
    else maybeRequestRivalHint();
    if (state.mode === "analysis") queueMissingAnalysis();
  }
  setSaveStatus(loaded.kind === "pgn" ? "Partida cargada desde el inicio." : "Posición cargada.");
  return true;
}

function setFenPanelOpen(open) {
  document.getElementById("fen-panel")?.classList.toggle("hidden", !open);
  document.getElementById("btn-load-fen")?.classList.toggle("hidden", open);
  if (open) document.getElementById("fen-input")?.focus();
}

function requestLoadFen() {
  const input = document.getElementById("fen-input");
  const text = input.value.trim();
  if (!text) {
    setSaveStatus("Pega un FEN o un PGN para cargar.");
    return;
  }
  const load = () => {
    if (applyFen(text)) {
      input.value = "";
      setFenPanelOpen(false);
    }
  };
  if (!gameInProgress()) {
    load();
    return;
  }
  openConfirmPrompt("¿Cargar esta partida? Se perderá la partida actual.", load);
}

async function newGame() {
  if (!state.loadedGameId) saveCurrentGame();
  state.lesson = null;
  send({ type: "stop" });
  invalidateSearch();
  resetAnalysis();
  stopReplay();
  state.loadedGameId = null;
  state.savedGameId = null;
  state.comments = {};
  state.moveTimes = [];
  resetClocks();
  startTurnClock();
  state.chess = new Chess();
  state.startFen = null;
  state.viewPly = null;
  state.selected = null;
  state.legalTargets = [];
  state.lastMove = null;
  state.hint = null;
  state.lastInfo = null;
  state.helpOverride = false;
  state.resigned = null;
  state.agreedDraw = false;
  state.flagged = null;
  state.gameOver = false;
  applyOrientation();
  setThinking(false);
  hidePromotion();
  hideResignPrompt();
  hideConfirmPrompt();
  resultEl.classList.add("hidden");
  clearMateSequence();
  updateResignButton();
  setSaveStatus("");
  showBoardFx(null);
  document.getElementById("pv-line").textContent = "La línea principal aparecerá aquí.";
  document.getElementById("eval-fill").style.height = "50%";
  document.getElementById("eval-label").textContent = "0.0";
  send({ type: "newgame" });
  leaveEditor();
  render();
  if (engineToMove()) requestEngineMove();
  else maybeRequestRivalHint();
  if (state.mode === "analysis") queueMissingAnalysis();
}

function undo() {
  if (state.pendingPromo) {
    cancelPromotion();
    return;
  }
  if (state.resignPrompt) {
    hideResignPrompt();
    return;
  }
  if (state.confirmPrompt) {
    hideConfirmPrompt();
    return;
  }
  if (state.editing) {
    cancelEditor();
    return;
  }
  if (isViewingHistory()) {
    goToPly(livePly());
    return;
  }
  if (state.resigned) {
    state.resigned = null;
    state.gameOver = false;
    resultEl.classList.add("hidden");
    updateResignButton();
    render();
    if (engineToMove()) requestEngineMove();
    else if (state.mode === "help" && state.helpOverride) requestHelpAnalysis();
    return;
  }
  const wasThinking = state.thinking;
  send({ type: "stop" });
  invalidateSearch();
  setThinking(false);

  if (state.mode === "help") {
    goBackHelp(wasThinking);
    return;
  }

  if (state.chess.history().length === 0) return;
  state.gameOver = false;
  resultEl.classList.add("hidden");
  clearMateSequence();
  state.chess.undo();
  if (engineToMove() && state.chess.history().length) {
    state.chess.undo();
  }

  const history = state.chess.history({ verbose: true });
  const last = history[history.length - 1];
  state.lastMove = last ? { from: last.from, to: last.to } : null;
  state.selected = null;
  state.legalTargets = [];
  state.hint = null;
  resetAnalysis();
  render();
  if (engineToMove()) requestEngineMove();
  else maybeRequestRivalHint();
  if (state.mode === "analysis") queueMissingAnalysis();
}

function goBackHelp(wasThinking) {
  state.gameOver = false;
  resultEl.classList.add("hidden");
  clearMateSequence();

  if (wasThinking && !state.helpOverride && state.chess.turn() === state.playerSide) {
    state.helpOverride = true;
    const suggested = state.hint || (state.lastInfo?.pv?.[0]
      ? { from: state.lastInfo.pv[0].slice(0, 2), to: state.lastInfo.pv[0].slice(2, 4) }
      : null);
    state.hint = suggested;
    state.selected = null;
    state.legalTargets = [];
    render();
    requestHelpAnalysis();
    return;
  }

  if (state.chess.history().length === 0) {
    state.helpOverride = true;
    render();
    requestHelpAnalysis();
    return;
  }

  const history = state.chess.history({ verbose: true });
  const undone = history[history.length - 1];
  state.chess.undo();

  const nextHistory = state.chess.history({ verbose: true });
  const last = nextHistory[nextHistory.length - 1];
  state.lastMove = last ? { from: last.from, to: last.to } : null;
  state.selected = null;
  state.legalTargets = [];

  if (undone.color === state.playerSide) {
    state.helpOverride = true;
    state.hint = { from: undone.from, to: undone.to };
    render();
    requestHelpAnalysis();
    return;
  }

  state.helpOverride = false;
  state.hint = null;
  render();
  if (engineToMove()) requestEngineMove();
  else maybeRequestRivalHint();
}

function currentBoardSettings() {
  return {
    boardTheme: state.boardTheme,
    boardLight: state.boardLight,
    boardDark: state.boardDark,
    swapSquares: state.swapSquares,
    muted: state.muted,
    boardTurned: state.boardTurned,
    pieceStyle: state.pieceStyle,
    showCoords: state.showCoords,
    timeControl: state.timeControl,
    increment: state.increment,
    volume: state.volume,
    soundMove: state.soundMove,
    soundCheck: state.soundCheck,
    soundMate: state.soundMate,
    soundFlip: state.soundFlip,
    lightTheme: state.lightTheme,
  };
}

function saveBoardSettings() {
  saveUserSettings(currentBoardSettings()).catch(() => {
    // Los colores siguen en pantalla aunque no se puedan guardar.
  });
}

function loadBoardSettings(savedOverride) {
  try {
    const saved = savedOverride && Object.keys(savedOverride).length
      ? savedOverride
      : JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    if (!saved) return;
    if (typeof saved.boardLight === "string") state.boardLight = saved.boardLight;
    if (typeof saved.boardDark === "string") state.boardDark = saved.boardDark;
    if (typeof saved.boardTheme === "string") state.boardTheme = saved.boardTheme;
    state.swapSquares = !!saved.swapSquares;
    state.muted = !!saved.muted;
    state.boardTurned = !!saved.boardTurned;
    if (typeof saved.pieceStyle === "string") state.pieceStyle = saved.pieceStyle;
    if (typeof saved.showCoords === "boolean") state.showCoords = saved.showCoords;
    if (Number.isFinite(saved.timeControl)) state.timeControl = saved.timeControl;
    if (Number.isFinite(saved.increment)) state.increment = saved.increment;
    if (Number.isFinite(saved.volume)) state.volume = saved.volume;
    if (typeof saved.soundMove === "string") state.soundMove = saved.soundMove;
    if (typeof saved.soundCheck === "string") state.soundCheck = saved.soundCheck;
    if (typeof saved.soundMate === "string") state.soundMate = saved.soundMate;
    if (typeof saved.soundFlip === "string") state.soundFlip = saved.soundFlip;
    state.lightTheme = !!saved.lightTheme;
  } catch {
    // Si no hay ajustes guardados, se usan los colores iniciales.
  }
}

function applySavedControls() {
  setPieceStyle(state.pieceStyle);
  applyOrientation();
  resetClocks();
  if (soundBtn) {
    soundBtn.classList.toggle("muted", state.muted);
    soundBtn.textContent = state.muted ? "Silencio" : "Sonido";
  }
  for (const btn of document.querySelectorAll("#piece-styles [data-piece-style]")) {
    btn.classList.toggle("active", btn.dataset.pieceStyle === state.pieceStyle);
  }
  for (const btn of document.querySelectorAll("#time-controls [data-time]")) {
    btn.classList.toggle("active", Number(btn.dataset.time) === state.timeControl);
  }
  for (const btn of document.querySelectorAll("#increment-controls [data-increment]")) {
    btn.classList.toggle("active", Number(btn.dataset.increment) === state.increment);
  }
  const volume = document.getElementById("sound-volume");
  if (volume) volume.value = String(Math.round((state.volume ?? 0.7) * 100));
  const coordsBtn = document.getElementById("btn-coords");
  if (coordsBtn) coordsBtn.textContent = state.showCoords ? "Ocultar coordenadas" : "Mostrar coordenadas";
  const moveSelect = document.getElementById("sound-move");
  const checkSelect = document.getElementById("sound-check");
  const mateSelect = document.getElementById("sound-mate");
  const flipSelect = document.getElementById("sound-flip");
  if (moveSelect) moveSelect.value = state.soundMove;
  if (checkSelect) checkSelect.value = state.soundCheck;
  if (mateSelect) mateSelect.value = state.soundMate;
  if (flipSelect) flipSelect.value = state.soundFlip;
  document.body.classList.toggle("light-theme", state.lightTheme);
  const logoSrc = state.lightTheme ? "ES-claro.svg" : "ES-oscuro.svg";
  const brandLogo = document.getElementById("brand-logo");
  const favicon = document.getElementById("favicon");
  if (brandLogo) brandLogo.src = logoSrc;
  if (favicon) favicon.href = logoSrc;
  const themeBtn = document.getElementById("btn-theme");
  if (themeBtn) themeBtn.textContent = state.lightTheme ? "Tema oscuro" : "Tema claro";
  for (const btn of document.querySelectorAll("#save-limits [data-limit]")) {
    btn.classList.toggle("active", Number(btn.dataset.limit) === state.maxGames);
  }
}

function applyBoardColors() {
  const light = state.swapSquares ? state.boardDark : state.boardLight;
  const dark = state.swapSquares ? state.boardLight : state.boardDark;
  document.documentElement.style.setProperty("--light", light);
  document.documentElement.style.setProperty("--dark", dark);
  const lightInput = document.getElementById("color-light");
  const darkInput = document.getElementById("color-dark");
  if (lightInput) lightInput.value = state.boardLight;
  if (darkInput) darkInput.value = state.boardDark;
  for (const btn of document.querySelectorAll("#board-themes [data-theme]")) {
    btn.classList.toggle("active", btn.dataset.theme === state.boardTheme);
  }
  const swapBtn = document.getElementById("btn-swap-squares");
  if (swapBtn) {
    swapBtn.textContent = state.swapSquares ? "Casillas intercambiadas" : "Intercambiar casillas";
    swapBtn.classList.toggle("active", state.swapSquares);
  }
}

function setSettingsOpen(open) {
  state.settingsOpen = open;
  document.getElementById("settings-panel")?.classList.toggle("hidden", !open);
  document.getElementById("btn-settings")?.classList.toggle("active", open);
}

function setBoardTheme(theme) {
  const colors = BOARD_THEMES[theme];
  if (!colors) return;
  state.boardTheme = theme;
  state.boardLight = colors.light;
  state.boardDark = colors.dark;
  applyBoardColors();
  saveBoardSettings();
}

function bindUi() {
  document.getElementById("btn-settings").addEventListener("click", () => setSettingsOpen(!state.settingsOpen));
  document.getElementById("btn-settings-close").addEventListener("click", () => setSettingsOpen(false));
  document.getElementById("settings-panel").addEventListener("click", (event) => {
    if (event.target.id === "settings-panel") setSettingsOpen(false);
  });
  document.getElementById("board-themes").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-theme]");
    if (btn) setBoardTheme(btn.dataset.theme);
  });
  document.getElementById("color-light").addEventListener("input", (event) => {
    state.boardLight = event.target.value;
    state.boardTheme = "custom";
    applyBoardColors();
    saveBoardSettings();
  });
  document.getElementById("color-dark").addEventListener("input", (event) => {
    state.boardDark = event.target.value;
    state.boardTheme = "custom";
    applyBoardColors();
    saveBoardSettings();
  });
  document.getElementById("btn-swap-squares").addEventListener("click", () => {
    state.swapSquares = !state.swapSquares;
    applyBoardColors();
    saveBoardSettings();
  });
  document.getElementById("piece-styles").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-piece-style]");
    if (!btn) return;
    state.pieceStyle = btn.dataset.pieceStyle;
    setPieceStyle(state.pieceStyle);
    applySavedControls();
    saveBoardSettings();
    render();
  });
  document.getElementById("btn-coords").addEventListener("click", () => {
    state.showCoords = !state.showCoords;
    applySavedControls();
    saveBoardSettings();
    render();
  });
  document.getElementById("time-controls").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-time]");
    if (!btn) return;
    state.timeControl = Number(btn.dataset.time) || 0;
    resetClocks();
    startTurnClock();
    applySavedControls();
    saveBoardSettings();
    renderLiveClocks();
  });
  document.getElementById("increment-controls").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-increment]");
    if (!btn) return;
    state.increment = Number(btn.dataset.increment) || 0;
    applySavedControls();
    saveBoardSettings();
  });
  document.getElementById("sound-volume").addEventListener("input", (event) => {
    state.volume = Math.max(0, Math.min(1, Number(event.target.value) / 100));
    saveBoardSettings();
  });
  document.getElementById("sound-volume").addEventListener("change", () => playSound("move"));
  document.getElementById("saved-search")?.addEventListener("input", (event) => {
    state.savedQuery = event.target.value;
    renderSavedGames();
  });
  document.getElementById("btn-continue-game")?.addEventListener("click", continueLoadedGame);
  document.getElementById("btn-next-mate")?.addEventListener("click", () => loadMatePuzzle(state.mateIndex + 1));
  document.getElementById("btn-prev-mate")?.addEventListener("click", () => loadMatePuzzle(state.mateIndex - 1));
  document.getElementById("btn-explain-mate")?.addEventListener("click", () => startMateLesson());
  document.getElementById("btn-lesson-prev")?.addEventListener("click", () => stepMateLesson(-1));
  document.getElementById("btn-lesson-next")?.addEventListener("click", () => stepMateLesson(1));
  document.getElementById("btn-lesson-close")?.addEventListener("click", () => closeMateLesson(true));
  document.getElementById("mate-list")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-mate-index]");
    if (!btn) return;
    loadMatePuzzle(Number(btn.dataset.mateIndex));
  });
  document.getElementById("btn-clear-marks")?.addEventListener("click", () => {
    state.marks = {};
    state.arrows = [];
    paintUserMarks();
  });
  document.getElementById("move-comment")?.addEventListener("input", (event) => {
    const ply = currentViewPly();
    if (!ply) return;
    const text = event.target.value;
    if (text.trim()) state.comments[ply] = text;
    else delete state.comments[ply];
    scheduleCommentSave();
  });
  document.getElementById("btn-theme")?.addEventListener("click", () => {
    state.lightTheme = !state.lightTheme;
    applySavedControls();
    saveBoardSettings();
  });
  document.getElementById("save-limits")?.addEventListener("click", async (event) => {
    const btn = event.target.closest("button[data-limit]");
    if (!btn) return;
    const response = await apiFetch("/api/prefs", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ maxGames: Number(btn.dataset.limit) }),
    });
    const data = await response.json();
    state.maxGames = data.maxGames || state.maxGames;
    if (Array.isArray(data.games)) state.savedGames = data.games;
    applySavedControls();
    renderSavedGames();
    renderStats();
  });
  for (const [id, key] of [["sound-move", "soundMove"], ["sound-check", "soundCheck"], ["sound-mate", "soundMate"], ["sound-flip", "soundFlip"]]) {
    document.getElementById(id).addEventListener("change", (event) => {
      state[key] = event.target.value;
      saveBoardSettings();
      playSound(key === "soundMove" ? "move" : key === "soundCheck" ? "check" : key === "soundMate" ? "end" : "flip");
    });
  }
  document.getElementById("btn-flip").addEventListener("click", toggleBoardFlip);
  document.getElementById("btn-tutorial").addEventListener("click", () => {
    setSettingsOpen(false);
    startTutorial();
  });
  document.getElementById("btn-tutorial-start").addEventListener("click", () => {
    hideTutorialInvite();
    startTutorial();
  });
  document.getElementById("btn-tutorial-skip").addEventListener("click", hideTutorialInvite);
  document.getElementById("btn-tutorial-cancel").addEventListener("click", () => closeTutorial(false));
  document.getElementById("btn-tutorial-prev").addEventListener("click", prevTutorialStep);
  document.getElementById("btn-tutorial-next").addEventListener("click", nextTutorialStep);
  window.addEventListener("resize", () => {
    if (state.tutorial) placeTutorial();
  });
  window.addEventListener("scroll", () => {
    if (state.tutorial) placeTutorial();
  }, true);
  document.getElementById("btn-new").addEventListener("click", () => requestNewGame());
  const menuBtn = document.getElementById("btn-menu");
  const gameMenu = document.getElementById("game-menu");
  menuBtn?.addEventListener("click", () => {
    const open = gameMenu.classList.toggle("hidden") === false;
    menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
  });
  gameMenu?.addEventListener("click", (event) => {
    const targetId = event.target.closest("[data-menu-target]")?.dataset.menuTarget;
    if (!targetId) return;
    document.getElementById(targetId)?.click();
    gameMenu.classList.add("hidden");
    menuBtn?.setAttribute("aria-expanded", "false");
  });
  document.getElementById("btn-setup").addEventListener("click", enterEditor);
  document.getElementById("btn-setup-clear").addEventListener("click", () => {
    if (!state.editing) return;
    state.chess.clear();
    state.editSelected = null;
    setSetupStatus("");
    render();
  });
  document.getElementById("btn-setup-start").addEventListener("click", () => {
    if (!state.editing) return;
    state.chess.reset();
    state.editSelected = null;
    updateSetupTurnUi();
    setSetupStatus("");
    render();
  });
  document.getElementById("btn-setup-play").addEventListener("click", playEditorPosition);
  document.getElementById("btn-setup-cancel").addEventListener("click", cancelEditor);
  document.getElementById("setup-turn").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-turn]");
    if (!btn || !state.editing) return;
    const fen = `${state.chess.fen().split(" ")[0]} ${btn.dataset.turn} ${inferCastling()} - 0 1`;
    state.chess.load(fen, { skipValidation: true });
    updateSetupTurnUi();
    render();
  });
  document.getElementById("btn-rematch").addEventListener("click", () => {
    if (state.mode === "mates") loadMatePuzzle(state.mateIndex + 1);
    else newGame();
  });
  document.getElementById("btn-undo").addEventListener("click", undo);
  document.getElementById("btn-live").addEventListener("click", () => goToPly(livePly()));
  document.getElementById("btn-copy-pgn").addEventListener("click", copyPgn);
  document.getElementById("btn-download-pgn").addEventListener("click", downloadPgn);
  document.getElementById("btn-load-fen").addEventListener("click", () => setFenPanelOpen(true));
  document.getElementById("btn-fen-close").addEventListener("click", () => setFenPanelOpen(false));
  document.getElementById("fen-input").addEventListener("paste", () => {
    setTimeout(() => requestLoadFen(), 0);
  });
  document.getElementById("saved-games").addEventListener("click", (event) => {
    const check = event.target.closest("input[data-select-id]");
    if (check) {
      toggleSavedSelection(check.dataset.selectId, check.checked);
      return;
    }
    const editBtn = event.target.closest("button[data-edit-id]");
    if (editBtn) {
      state.editingSavedId = state.editingSavedId === editBtn.dataset.editId ? null : editBtn.dataset.editId;
      renderSavedGames();
      return;
    }
    const cancelBtn = event.target.closest("button[data-cancel-edit]");
    if (cancelBtn) {
      state.editingSavedId = null;
      renderSavedGames();
      return;
    }
    const deleteBtn = event.target.closest("button[data-delete-id]");
    if (deleteBtn) {
      requestDeleteGame(deleteBtn.dataset.deleteId);
      return;
    }
    const nameBtn = event.target.closest("button[data-name-id]");
    if (nameBtn) {
      openNamePrompt(nameBtn.dataset.nameId);
      return;
    }
    const btn = event.target.closest("button[data-game-id]");
    if (btn) loadSavedGame(btn.dataset.gameId);
  });
  document.getElementById("btn-export-games")?.addEventListener("click", exportSavedGames);
  document.getElementById("btn-delete-all")?.addEventListener("click", requestDeleteAllGames);
  document.getElementById("btn-name-save")?.addEventListener("click", saveGameName);
  document.getElementById("btn-name-cancel")?.addEventListener("click", hideNamePrompt);
  document.getElementById("name-input")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      saveGameName();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      hideNamePrompt();
    }
  });
  document.getElementById("btn-replay").addEventListener("click", startReplay);
  document.getElementById("btn-replay-toggle").addEventListener("click", toggleReplay);
  document.getElementById("btn-replay-restart").addEventListener("click", startReplay);
  document.getElementById("btn-replay-prev").addEventListener("click", () => stepLoadedMove(-1));
  document.getElementById("btn-replay-next").addEventListener("click", () => stepLoadedMove(1));
  document.getElementById("replay-card").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-speed]");
    if (btn) setReplaySpeed(Number(btn.dataset.speed));
  });
  document.getElementById("btn-confirm-yes").addEventListener("click", () => {
    const action = state.pendingConfirm;
    hideConfirmPrompt();
    if (action) action();
  });
  document.getElementById("btn-confirm-no").addEventListener("click", hideConfirmPrompt);
  confirmEl.addEventListener("click", (event) => {
    if (event.target === confirmEl) hideConfirmPrompt();
  });
  moveListEl.addEventListener("click", (event) => {
    const item = event.target.closest("[data-ply]");
    if (!item) return;
    goToPly(Number(item.dataset.ply));
  });
  for (const id of ["move-slider", "replay-slider"]) {
    document.getElementById(id)?.addEventListener("input", (event) => {
      goToPly(Number(event.target.value));
    });
  }
  document.getElementById("btn-resign").addEventListener("click", openResignPrompt);
  document.getElementById("btn-resign-cancel").addEventListener("click", hideResignPrompt);
  resignEl.addEventListener("click", (event) => {
    if (event.target === resignEl) hideResignPrompt();
    const btn = event.target.closest("button[data-resign]");
    if (btn) resign(btn.dataset.resign);
  });
  document.getElementById("btn-hint").addEventListener("click", () => {
    if (state.mode !== "play" || state.thinking || state.gameOver) return;
    requestSearch({ playBest: false, kind: "hint" });
  });
  document.getElementById("btn-rival-hint").addEventListener("click", () => {
    if (state.mode !== "help" || state.editing) return;
    state.rivalHints = !state.rivalHints;
    state.hint = null;
    state.rivalHintPending = false;
    if (!state.rivalHints) {
      send({ type: "stop" });
      invalidateSearch();
      setThinking(false);
      if (engineToMove()) requestEngineMove();
    } else {
      maybeRequestRivalHint();
    }
    render();
  });
  soundBtn.addEventListener("click", () => {
    state.muted = !state.muted;
    soundBtn.classList.toggle("muted", state.muted);
    soundBtn.textContent = state.muted ? "Silencio" : "Sonido";
    saveBoardSettings();
    if (!state.muted) playSound("move");
  });
  document.getElementById("btn-draw")?.addEventListener("click", offerDraw);
  document.getElementById("btn-import-games")?.addEventListener("click", () => {
    document.getElementById("import-games-file")?.click();
  });
  document.getElementById("import-games-file")?.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) importGamesFile(file);
  });
  document.getElementById("level-picker").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-level]");
    if (!btn) return;
    state.level = btn.dataset.level;
    if (state.mode === "help") {
      state.helpLevel = state.level;
      updateLevelUi();
      if (state.helpOverride) requestHelpAnalysis();
      else if (engineToMove()) requestEngineMove();
      else {
        state.hint = null;
        state.rivalHintPending = false;
        maybeRequestRivalHint();
      }
      return;
    }
    if (state.mode === "analysis") {
      state.analysisLevel = state.level;
      updateLevelUi();
      send({ type: "stop" });
      invalidateSearch();
      resetAnalysis();
      queueMissingAnalysis();
      render();
      return;
    }
    state.playLevel = state.level;
    updateLevelUi();
  });

  document.getElementById("side-picker").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-side]");
    if (!btn) return;
    setPlayerSide(btn.dataset.side);
  });

  document.getElementById("mode-picker").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-mode]");
    if (!btn) return;
    setMode(btn.dataset.mode);
  });

  boardEl.addEventListener("pointerdown", (event) => {
    unlockAudio();
    onPointerDown(event);
  });
  boardEl.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });
  boardEl.addEventListener("pointerdown", (event) => {
    if (event.button !== 2 || state.editing) return;
    const square = event.target.closest("[data-square]")?.dataset.square;
    if (square) state.drawFrom = square;
  });
  window.addEventListener("pointerup", (event) => {
    if (event.button !== 2 || !state.drawFrom) return;
    const square = squareFromPoint(event.clientX, event.clientY);
    if (square && square !== state.drawFrom) {
      state.arrows = state.arrows.filter((arrow) => !(arrow.from === state.drawFrom && arrow.to === square));
      state.arrows.push({ from: state.drawFrom, to: square });
    } else if (square) {
      if (state.marks[square]) delete state.marks[square];
      else state.marks[square] = true;
    }
    state.drawFrom = null;
    paintUserMarks();
  });
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerCancel);

  promoEl.addEventListener("click", (event) => {
    if (event.target === promoEl) cancelPromotion();
  });

  window.addEventListener("keydown", (event) => {
    if (state.pendingPromo) {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelPromotion();
      }
      return;
    }
    if (state.resignPrompt) {
      if (event.key === "Escape") {
        event.preventDefault();
        hideResignPrompt();
      }
      return;
    }
    if (state.confirmPrompt) {
      if (event.key === "Escape") {
        event.preventDefault();
        hideConfirmPrompt();
      }
      return;
    }
    if (state.namePrompt) {
      if (event.key === "Escape") {
        event.preventDefault();
        hideNamePrompt();
      }
      return;
    }
    if (state.settingsOpen && !state.tutorial) {
      if (event.key === "Escape") {
        event.preventDefault();
        setSettingsOpen(false);
      }
      return;
    }
    if (state.editing) {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelEditor();
      }
      return;
    }
    if (state.tutorial) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeTutorial(false);
      } else if (event.key === "ArrowRight" || event.key === "Enter") {
        event.preventDefault();
        nextTutorialStep();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        prevTutorialStep();
      }
      return;
    }
    if (event.target && ["INPUT", "TEXTAREA"].includes(event.target.tagName)) return;
    if (event.key === "n") requestNewGame();
    if (event.key === "u") undo();
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goToPly((isViewingHistory() ? state.viewPly : livePly()) - 1);
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      goToPly((isViewingHistory() ? state.viewPly : livePly()) + 1);
    }
  });
}

function resetAnalysis() {
  state.analysisEpoch += 1;
  state.analysisRecords = [];
  state.analysisQueue = [];
  state.analysisRunning = false;
  state.evalCache = {};
}

function trimAnalysisToLive() {
  const total = livePly();
  state.analysisRecords = state.analysisRecords.slice(0, total + 1);
  state.analysisQueue = [];
}

function markAnalyzedMove(el, ply) {
  const review = state.analysisRecords[ply];
  if (!review) return;
  if (state.replay?.active && review.quality) {
    el.classList.add(`quality-${review.quality}`);
    el.title = `${review.qualityLabel}: ${review.san}`;
    return;
  }
  if (state.mode !== "analysis") return;
  el.classList.add(`grade-${review.grade}`);
  el.title = review.short;
}

function reviewSearchMatchesDisplay() {
  return state.reviewMovesKey === displayedMovesKey();
}

function displayedMovesKey() {
  const chess = displayChess();
  return `${state.startFen || "start"}|${chess.history({ verbose: true }).map(moveUci).join(" ")}`;
}

function moveUci(move) {
  return move.from + move.to + (move.promotion || "");
}

function liveMoves() {
  return state.chess.history({ verbose: true });
}

function chessAtPly(ply) {
  const chess = state.startFen ? new Chess(state.startFen) : new Chess();
  const moves = liveMoves();
  for (let i = 0; i < ply; i++) chess.move(moves[i]);
  return chess;
}

function analysisSettings() {
  return ANALYSIS_LEVELS[state.level] || ANALYSIS_LEVELS.medium;
}

function searchPosition(moves) {
  const terminal = terminalResult(moves);
  if (terminal) return Promise.resolve(terminal);
  const settings = analysisSettings();
  return new Promise((resolve, reject) => {
    if (!state.engineReady) {
      reject(new Error("motor"));
      return;
    }
    invalidateSearch();
    const searchId = state.searchId;
    state.searchKind = "review";
    state.playBest = false;
    state.reviewMovesKey = `${state.startFen || "start"}|${moves.join(" ")}`;
    state.searchWaiter = { searchId, resolve, reject, info: null };
    send({
      type: "search",
      searchId,
      moves,
      fen: state.startFen,
      movetime: settings.movetime,
      depth: settings.depth,
      threads: settings.threads,
    });
  }).then((result) => ({
    bestmove: result.bestmove,
    info: result.info || null,
    sideToMove: chessAtMoves(moves).turn(),
  }));
}

function chessAtMoves(moves) {
  const chess = state.startFen ? new Chess(state.startFen) : new Chess();
  for (const uci of moves) {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  }
  return chess;
}

function terminalResult(moves) {
  const chess = chessAtMoves(moves);
  if (chess.isCheckmate()) {
    return { bestmove: "(none)", info: { terminal: "mate" }, sideToMove: chess.turn() };
  }
  if (chess.isDraw() || chess.isStalemate()) {
    return { bestmove: "(none)", info: { terminal: "draw" }, sideToMove: chess.turn() };
  }
  return null;
}

function cacheKey(moves) {
  return `${state.startFen || "start"}|${moves.join(" ")}|${state.level}`;
}

async function evalMoves(moves) {
  const key = cacheKey(moves);
  if (state.evalCache[key]) return state.evalCache[key];
  const result = await searchPosition(moves);
  state.evalCache[key] = result;
  return result;
}

function reviewActive() {
  return (state.mode === "analysis" || !!state.replay?.active || !!state.loadedGameId) && !state.editing;
}

function reviewingLoadedGame() {
  return !!state.replay?.active || !!state.loadedGameId;
}

function queueMissingAnalysis() {
  if (!reviewActive()) return;
  const total = reviewingLoadedGame() ? (state.viewPly || 0) : livePly();
  for (let ply = 1; ply <= total; ply++) {
    if (!state.analysisRecords[ply] && !state.analysisQueue.includes(ply)) {
      state.analysisQueue.push(ply);
    }
  }
  runAnalysisLoop();
}

async function runAnalysisLoop() {
  if (state.analysisRunning) return;
  state.analysisRunning = true;
  const epoch = state.analysisEpoch;
  let currentPly = 0;
  try {
    while (reviewActive() && epoch === state.analysisEpoch && state.analysisQueue.length) {
      const ply = state.analysisQueue.shift();
      currentPly = ply;
      const limit = reviewingLoadedGame() ? (state.viewPly || 0) : livePly();
      if (!ply || ply > limit || state.analysisRecords[ply]) continue;
      renderAnalysisPanel(`Analizando la jugada ${ply} de ${livePly()}…`);
      if (state.replay?.active) renderReplayPanel(`Analizando ${ply}…`);
      const review = await analyzePly(ply);
      if (epoch !== state.analysisEpoch || ply > livePly()) return;
      state.analysisRecords[ply] = review;
      persistReplayAnalysis();
      render();
    }
  } catch (err) {
    if (epoch === state.analysisEpoch && currentPly && !state.analysisRecords[currentPly]) {
      state.analysisQueue.unshift(currentPly);
    }
    if (err && err.message !== "cancelled" && epoch === state.analysisEpoch) {
      renderAnalysisPanel(state.engineReady ? "No se pudo terminar el análisis." : "Esperando a CheesBot para analizar…");
    }
  } finally {
    if (epoch === state.analysisEpoch) {
      state.analysisRunning = false;
      if (reviewActive() && state.analysisQueue.length) runAnalysisLoop();
      else if (reviewActive()) render();
    }
  }
}

async function analyzePly(ply) {
  const moves = liveMoves().map(moveUci);
  const beforeMoves = moves.slice(0, ply - 1);
  const afterMoves = moves.slice(0, ply);
  const played = liveMoves()[ply - 1];
  const before = await evalMoves(beforeMoves);
  const after = await evalMoves(afterMoves);
  return buildReview(ply, played, before, after, beforeMoves, afterMoves);
}

function scoreUnits(result, side) {
  const info = result?.info;
  const sideToMove = result?.sideToMove;
  if (!info) return 0;
  if (info.terminal === "draw") return 0;
  if (info.terminal === "mate") return sideToMove === side ? -10000 : 10000;
  if (info.mate != null) {
    const mateForSide = sideToMove === side ? info.mate : -info.mate;
    return mateForSide > 0 ? 10000 - mateForSide : -10000 - mateForSide;
  }
  const cp = info.score || 0;
  return sideToMove === side ? cp : -cp;
}

function formatSideEval(result, side) {
  const info = result?.info;
  const sideToMove = result?.sideToMove;
  if (!info) return "sin evaluación";
  if (info.terminal === "draw") return "tablas";
  if (info.terminal === "mate") return sideToMove === side ? "mate en contra" : "mate a favor";
  if (info.mate != null) {
    const mateForSide = sideToMove === side ? info.mate : -info.mate;
    return mateForSide > 0 ? `mate en ${mateForSide}` : `mate en contra en ${Math.abs(mateForSide)}`;
  }
  const pawns = scoreUnits(result, side) / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
}

function sanFromUci(chess, uci) {
  if (!uci || uci === "(none)") return "";
  const copy = new Chess(chess.fen());
  try {
    const played = copy.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4],
    });
    return played ? spanishSan(played.san) : "";
  } catch {
    return "";
  }
}

function threatenedPieces(chess, color) {
  const enemy = color === "w" ? "b" : "w";
  const found = [];
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const piece = chess.board()[rank][file];
      if (!piece || piece.color !== color || piece.type === "k") continue;
      const square = FILES[file] + (8 - rank);
      const attackers = chess.attackers(square, enemy);
      if (!attackers.length) continue;
      const defenders = chess.attackers(square, color);
      let cheapest = 99;
      for (const from of attackers) {
        const attacker = chess.get(from);
        if (attacker) cheapest = Math.min(cheapest, PIECE_VALUE[attacker.type] ?? 0);
      }
      if (!defenders.length || cheapest < (PIECE_VALUE[piece.type] ?? 0)) {
        found.push({ square, type: piece.type, value: PIECE_VALUE[piece.type] ?? 0 });
      }
    }
  }
  return found.sort((a, b) => b.value - a.value);
}

function pvFrom(chess, pv) {
  if (!pv || !pv.length) return "";
  const replay = new Chess(chess.fen());
  const out = [];
  for (const uci of pv.slice(0, 6)) {
    try {
      const played = replay.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4],
      });
      if (!played) break;
      out.push(spanishSan(played.san));
    } catch {
      break;
    }
  }
  return out.join(" ");
}

function buildReview(ply, played, before, after, beforeMoves, afterMoves) {
  const beforeChess = chessAtMoves(beforeMoves);
  const afterChess = chessAtMoves(afterMoves);
  const side = played.color;
  const sideLabel = side === "w" ? "blancas" : "negras";
  const playedSan = spanishSan(played.san);
  const playedUci = moveUci(played);
  const bestUci = before.bestmove && before.bestmove !== "(none)" ? before.bestmove : "";
  const bestSan = sanFromUci(beforeChess, bestUci);
  const beforeScore = scoreUnits(before, side);
  const afterScore = scoreUnits(after, side);
  const loss = Math.max(0, beforeScore - afterScore);
  let grade = "worst";
  if (playedUci === bestUci || loss <= 30) grade = "best";
  else if (loss <= 110) grade = "medium";

  const reasons = [];
  if (afterChess.isCheckmate()) {
    reasons.push(`${playedSan} da jaque mate.`);
  } else if (after.info?.mate != null && scoreUnits(after, side) < -9000) {
    const mateIn = after.info.mate > 0 ? after.info.mate : Math.abs(after.info.mate);
    reasons.push(`Después de ${playedSan} el rival tiene mate en ${mateIn}.`);
  } else if (before.info?.mate != null && beforeScore > 9000 && afterScore < 9000) {
    reasons.push(`Había mate y ${playedSan} lo dejó escapar.`);
  }

  const threatenedAfter = threatenedPieces(afterChess, side);
  const threatenedBefore = threatenedPieces(beforeChess, side);
  const newlyLoose = threatenedAfter.find((piece) => !threatenedBefore.some((old) => old.square === piece.square && old.type === piece.type));
  if (newlyLoose && grade !== "best") {
    reasons.push(`Deja el ${PIECE_NAME[newlyLoose.type]} de ${newlyLoose.square} expuesto.`);
  }

  const enemy = side === "w" ? "b" : "w";
  const looseEnemy = threatenedPieces(beforeChess, enemy)[0];
  if (looseEnemy && bestUci && bestSan && playedUci !== bestUci && grade !== "best") {
    const bestCopy = new Chess(beforeChess.fen());
    try {
      const bestPlayed = bestCopy.move({ from: bestUci.slice(0, 2), to: bestUci.slice(2, 4), promotion: bestUci[4] });
      if (bestPlayed?.captured && !played.captured) {
        reasons.push(`No aprovecha el ${PIECE_NAME[looseEnemy.type]} rival que estaba mal defendido.`);
      }
    } catch {
      // La mejor jugada ya no se puede reconstruir.
    }
  }

  if (played.captured) reasons.push(`Captura un ${PIECE_NAME[played.captured]}.`);
  if (played.san.includes("+") && !afterChess.isCheckmate()) reasons.push("Da jaque.");
  if ((played.piece === "n" || played.piece === "b") && ply <= 16 && ["1", "8"].includes(played.from[1])) {
    reasons.push(`Desarrolla el ${PIECE_NAME[played.piece]}.`);
  }
  if (played.flags?.includes("k") || played.flags?.includes("q")) reasons.push("Pone el rey a salvo con el enroque.");

  const continuation = pvFrom(afterChess, after.info?.pv);
  const lostToMate = afterScore < -9000 && beforeScore > -9000;
  const lossText = lostToMate || loss >= 8000
    ? "La posición pasa a estar perdida por mate"
    : `La evaluación baja unos ${(loss / 100).toFixed(2)} peones`;

  let why = "";
  if (grade === "best") {
    why = `${playedSan} fue la mejor jugada de las ${sideLabel}. `;
    why += playedUci === bestUci
      ? "Coincide con la jugada que CheesBot considera más fuerte en esa posición. "
      : "Queda prácticamente al nivel de la mejor jugada del motor. ";
    if (reasons.length) why += `${reasons.join(" ")} `;
    why += `Para las ${sideLabel}, la evaluación queda en ${formatSideEval(after, side)}.`;
  } else if (grade === "medium") {
    why = `${playedSan} fue una jugada media de las ${sideLabel}. `;
    why += bestSan
      ? `No es un error grave, pero ${bestSan} era más precisa. `
      : "No es un error grave, pero había una continuación más precisa. ";
    why += `${lossText}. `;
    if (reasons.length) why += `${reasons.join(" ")} `;
    if (continuation) why += `Tras esta jugada, CheesBot espera ${continuation}.`;
  } else {
    why = `${playedSan} pudo haber sido de las peores jugadas de las ${sideLabel}. `;
    why += bestSan ? `${bestSan} era claramente superior. ` : "Había una jugada claramente superior. ";
    why += `${lossText}. `;
    if (reasons.length) why += `${reasons.join(" ")} `;
    if (continuation) why += `El rival puede seguir con ${continuation}.`;
  }

  const gradeLabel = grade === "best" ? "Mejor" : grade === "medium" ? "Media" : "Peor";
  const quality = classifyQuality(loss, playedUci === bestUci, played, afterChess);
  return {
    ply,
    color: side,
    grade,
    loss,
    san: playedSan,
    bestSan,
    quality: quality.key,
    qualityLabel: quality.label,
    short: `${gradeLabel}: ${playedSan}`,
    verdict: `${gradeLabel} · ${playedSan}`,
    why: why.replace(/\s+/g, " ").trim(),
  };
}

function classifyQuality(loss, playedBest, played, afterChess) {
  const capturedValue = played.captured ? (PIECE_VALUE[played.captured] || 0) : 0;
  const movedValue = PIECE_VALUE[played.piece] || 0;
  const enemy = played.color === "w" ? "b" : "w";
  const attacked = afterChess.attackers(played.to, enemy).length > 0;
  const sacrificed = playedBest && loss <= 30 && attacked && movedValue > capturedValue + 1;
  if (sacrificed) return { key: "brilliant", label: "Brillante" };
  if (playedBest || loss <= 15) return { key: "best", label: "Mejor" };
  if (loss <= 40) return { key: "excellent", label: "Excelente" };
  if (loss <= 90) return { key: "good", label: "Buena" };
  if (loss <= 160) return { key: "inaccuracy", label: "Imprecisión" };
  if (loss <= 300) return { key: "mistake", label: "Error" };
  return { key: "blunder", label: "Error grave" };
}

function sideAnalysisSummary(color) {
  const reviews = state.analysisRecords.filter((review) => review && review.color === color);
  if (!reviews.length) return "";
  const counts = { best: 0, medium: 0, worst: 0 };
  for (const review of reviews) counts[review.grade] += 1;
  const worst = [...reviews].sort((a, b) => b.loss - a.loss)[0];
  const best = reviews.find((review) => review.grade === "best");
  const name = color === "w" ? "Blancas" : "Negras";
  let text = `${name}: ${counts.best} mejores, ${counts.medium} medias, ${counts.worst} peores.`;
  if (best) text += ` Una de las mejores fue ${best.san}.`;
  if (worst && worst.loss > 110) text += ` La más floja fue ${worst.san}.`;
  else if (worst) text += " No hubo un error grave.";
  return text;
}

function renderAnalysisPanel(statusText) {
  const statusEl = document.getElementById("analysis-status");
  const verdictEl = document.getElementById("analysis-verdict");
  const whyEl = document.getElementById("analysis-why");
  const summaryEl = document.getElementById("analysis-summary");
  if (!statusEl || !verdictEl || !whyEl || !summaryEl) return;
  if (state.mode !== "analysis") return;

  const ply = isViewingHistory() ? state.viewPly : livePly();
  const review = ply ? state.analysisRecords[ply] : null;
  const pending = state.analysisQueue.length + (state.analysisRunning ? 1 : 0);

  if (statusText) statusEl.textContent = statusText;
  else if (!livePly()) statusEl.textContent = "Mueve las piezas de ambos bandos. CheesBot dirá si cada jugada fue la mejor, media o de las peores.";
  else if (pending) statusEl.textContent = `CheesBot está revisando las jugadas. Faltan ${pending}.`;
  else statusEl.textContent = "Análisis listo. Pulsa una jugada para ver por qué fue mejor, media o de las peores.";

  verdictEl.className = "analysis-verdict";
  if (!ply) {
    verdictEl.textContent = "";
    whyEl.textContent = "";
  } else if (!review) {
    verdictEl.textContent = "Analizando esta jugada…";
    whyEl.textContent = "";
  } else {
    verdictEl.textContent = review.verdict;
    verdictEl.classList.add(review.grade);
    whyEl.textContent = publicEngineText(review.why);
  }

  summaryEl.textContent = [sideAnalysisSummary("w"), sideAnalysisSummary("b")].filter(Boolean).join(" ");
}

function startTurnClock() {
  state.turnStartedAt = Date.now();
}

function recordMoveTime() {
  if (state.replay?.active || state.loadedGameId) return;
  spendClock();
  const elapsed = Math.max(0, Date.now() - (state.turnStartedAt || Date.now()));
  state.moveTimes.push(elapsed);
  startTurnClock();
}

function formatThink(ms) {
  const total = Math.round(Math.max(0, ms) / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes <= 0) return `${seconds} s`;
  return `${minutes} min ${seconds} s`;
}

function gameResultText() {
  if (state.resigned === "w") return "0-1";
  if (state.resigned === "b") return "1-0";
  if (state.flagged === "w") return "0-1";
  if (state.flagged === "b") return "1-0";
  if (state.agreedDraw) return "1/2-1/2";
  if (state.chess.isCheckmate()) return state.chess.turn() === "w" ? "0-1" : "1-0";
  if (state.chess.isDraw() || state.chess.isStalemate()) return "1/2-1/2";
  return "*";
}

function buildSavedGame() {
  const history = state.chess.history({ verbose: true });
  return {
    id: state.savedGameId || `${Date.now()}`,
    savedAt: new Date().toISOString(),
    name: "",
    pgn: buildPgn(),
    startFen: state.startFen,
    mode: state.mode,
    playerSide: state.playerSide,
    level: state.level,
    result: gameResultText(),
    comments: { ...state.comments },
    opening: openingName(state.chess.history()),
    moves: history.map((move, index) => {
      const review = state.analysisRecords[index + 1];
      return {
        ply: index + 1,
        san: move.san,
        uci: moveUci(move),
        color: move.color,
        thinkMs: state.moveTimes[index] || 0,
        quality: review?.quality || null,
        qualityLabel: review?.qualityLabel || null,
        why: review?.why || null,
        loss: review?.loss ?? null,
        bestSan: review?.bestSan || null,
      };
    }),
  };
}

async function refreshSavedGames() {
  try {
    const response = await apiFetch("/api/games");
    const data = await response.json();
    state.savedGames = Array.isArray(data.games) ? data.games : [];
    if (data.maxGames) state.maxGames = data.maxGames;
  } catch {
    state.savedGames = [];
  }
  renderSavedGames();
  renderStats();
}

let commentSaveTimer = 0;

function scheduleCommentSave() {
  clearTimeout(commentSaveTimer);
  commentSaveTimer = setTimeout(() => {
    persistComments();
  }, 350);
}

async function persistComments() {
  const id = state.loadedGameId || state.savedGameId;
  if (!id || state.tutorial) return;
  const comments = { ...state.comments };
  const game = state.savedGames.find((item) => item.id === id);
  if (game) game.comments = comments;
  try {
    await apiFetch(`/api/games/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ comments }),
    });
  } catch {
    setSaveStatus("No se pudo guardar el comentario.");
  }
}

async function saveCurrentGame() {
  if (state.tutorial || state.loadingSaved || state.replay?.active || state.loadedGameId || state.editing || state.mode === "mates") return;
  if (!state.chess.history().length || state.savedGameId) return;
  const game = buildSavedGame();
  state.savedGameId = game.id;
  try {
    const response = await apiFetch("/api/games", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(game),
    });
    const data = await response.json();
    state.savedGames = Array.isArray(data.games) ? data.games : state.savedGames;
    renderSavedGames();
    renderStats();
    if (state.gameOver) openNamePrompt(game.id);
  } catch {
    state.savedGameId = null;
  }
}

async function persistReplayAnalysis() {
  if (!state.loadedGameId) return;
  const game = state.savedGames.find((item) => item.id === state.loadedGameId);
  if (!game) return;
  const moves = (game.moves || []).map((move, index) => {
    const review = state.analysisRecords[index + 1];
    if (!review) return move;
    return {
      ...move,
      quality: review.quality,
      qualityLabel: review.qualityLabel,
      why: review.why,
      loss: review.loss,
      bestSan: review.bestSan,
    };
  });
  game.moves = moves;
  try {
    await apiFetch(`/api/games/${encodeURIComponent(state.loadedGameId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ moves }),
    });
  } catch {
    // El análisis queda en pantalla aunque no se pueda reescribir el JSON.
  }
}

function selectedSavedGames() {
  const selected = new Set(state.selectedSavedIds);
  return state.savedGames.filter((game) => selected.has(game.id));
}

function updateSavedToolbar() {
  const exportBtn = document.getElementById("btn-export-games");
  const deleteAllBtn = document.getElementById("btn-delete-all");
  const hasGames = state.savedGames.length > 0;
  const selectedCount = selectedSavedGames().length;
  if (exportBtn) {
    exportBtn.disabled = !hasGames;
    exportBtn.textContent = selectedCount ? "Exportar seleccionadas" : "Exportar todas";
  }
  if (deleteAllBtn) {
    deleteAllBtn.disabled = !hasGames;
    deleteAllBtn.textContent = selectedCount ? "Borrar seleccionadas" : "Borrar todas";
  }
}

function savedGameMatches(game, query) {
  if (!query) return true;
  const when = game.savedAt ? new Date(game.savedAt).toLocaleString("es") : "";
  const haystack = `${game.name || ""} ${game.result || ""} ${when} ${pliesLabel(game.moves?.length || 0)}`.toLowerCase();
  return haystack.includes(query);
}

function continueLoadedGame() {
  if (!state.loadedGameId) return;
  stopReplay();
  state.loadedGameId = null;
  state.savedGameId = null;
  state.viewPly = null;
  state.gameOver = state.chess.isGameOver();
  resetClocks();
  startTurnClock();
  setSaveStatus("Puedes seguir esta partida desde la posición actual.");
  render();
  if (!state.gameOver && engineToMove()) requestEngineMove();
  else if (!state.gameOver) maybeRequestRivalHint();
  if (state.mode === "analysis") queueMissingAnalysis();
}

function renderSavedGames() {
  const box = document.getElementById("saved-games");
  const replayBtn = document.getElementById("btn-replay");
  const continueBtn = document.getElementById("btn-continue-game");
  if (!box) return;
  const known = new Set(state.savedGames.map((game) => game.id));
  state.selectedSavedIds = state.selectedSavedIds.filter((id) => known.has(id));
  if (state.editingSavedId && !known.has(state.editingSavedId)) state.editingSavedId = null;
  box.innerHTML = "";
  if (!state.savedGames.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "Todavía no hay partidas guardadas.";
    box.appendChild(empty);
  } else {
    const query = (state.savedQuery || "").trim().toLowerCase();
    const visible = state.savedGames.filter((game) => savedGameMatches(game, query));
    if (!visible.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = "Ninguna partida coincide con la búsqueda.";
      box.appendChild(empty);
    }
    for (const game of visible) {
      const row = document.createElement("div");
      row.className = "saved-row";
      const main = document.createElement("div");
      main.className = "saved-main";
      const check = document.createElement("input");
      check.type = "checkbox";
      check.className = "saved-check";
      check.dataset.selectId = game.id;
      check.checked = state.selectedSavedIds.includes(game.id);
      check.setAttribute("aria-label", "Seleccionar partida");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.gameId = game.id;
      const when = game.savedAt ? new Date(game.savedAt).toLocaleString("es") : "";
      const plies = game.moves?.length || 0;
      if (game.name) {
        const name = document.createElement("span");
        name.className = "saved-name";
        name.textContent = game.name;
        btn.appendChild(name);
      }
      const title = document.createElement("span");
      title.textContent = `${when} · ${game.result || "*"} · ${pliesLabel(plies)}`;
      btn.appendChild(title);
      if (game.startFen) {
        const mark = document.createElement("span");
        mark.className = "saved-mark";
        mark.textContent = "Posición armada";
        btn.appendChild(mark);
      }
      btn.classList.toggle("active", game.id === state.loadedGameId);
      const pencil = document.createElement("button");
      pencil.type = "button";
      pencil.className = "saved-pencil";
      pencil.dataset.editId = game.id;
      pencil.setAttribute("aria-label", "Editar partida");
      pencil.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4.2L19.4 8.8a1.8 1.8 0 0 0 0-2.5l-1.7-1.7a1.8 1.8 0 0 0-2.5 0L4 15.8V20z"></path><path d="M13.8 6.2l4 4"></path></svg>`;
      main.append(check, btn, pencil);
      row.appendChild(main);
      if (state.editingSavedId === game.id) {
        const actions = document.createElement("div");
        actions.className = "saved-actions";
        const nameBtn = document.createElement("button");
        nameBtn.type = "button";
        nameBtn.className = "btn";
        nameBtn.dataset.nameId = game.id;
        nameBtn.textContent = game.name ? "Renombrar" : "Nombre";
        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "btn";
        deleteBtn.dataset.deleteId = game.id;
        deleteBtn.textContent = "Borrar";
        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "btn";
        cancelBtn.dataset.cancelEdit = "1";
        cancelBtn.textContent = "Cancelar";
        actions.append(nameBtn, deleteBtn, cancelBtn);
        row.appendChild(actions);
      }
      box.appendChild(row);
    }
  }
  updateSavedToolbar();
  if (replayBtn) replayBtn.classList.toggle("hidden", !state.loadedGameId || !!state.replay?.active);
  if (continueBtn) continueBtn.classList.toggle("hidden", !state.loadedGameId);
}

function toggleSavedSelection(id, checked) {
  const selected = new Set(state.selectedSavedIds);
  if (checked) selected.add(id);
  else selected.delete(id);
  state.selectedSavedIds = [...selected];
  updateSavedToolbar();
}

function exportSavedGames() {
  const selected = selectedSavedGames();
  const games = selected.length ? selected : state.savedGames;
  if (!games.length) {
    setSaveStatus("No hay partidas para exportar.");
    return;
  }
  const pgn = games.map((game) => pgnWithComments(game.pgn || "", game.comments || {}, game.startFen).trim()).filter(Boolean).join("\n\n");
  const blob = new Blob([pgn], { type: "application/x-chess-pgn" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = games.length === 1 ? "partida.pgn" : "partidas.pgn";
  link.click();
  URL.revokeObjectURL(url);
  setSaveStatus(selected.length === 1
    ? "Se exportó 1 partida."
    : selected.length
      ? `Se exportaron ${selected.length} partidas.`
      : "Se exportaron todas las partidas.");
}

function requestDeleteAllGames() {
  if (!state.savedGames.length) return;
  const selected = selectedSavedGames();
  const text = selected.length === 1
    ? "¿Borrar la partida seleccionada? Esta acción no se puede deshacer."
    : selected.length
      ? "¿Borrar las partidas seleccionadas? Esta acción no se puede deshacer."
      : "¿Borrar todas las partidas guardadas? Esta acción no se puede deshacer.";
  openConfirmPrompt(text, () => {
    if (selected.length) deleteSelectedSavedGames(selected.map((game) => game.id));
    else deleteAllSavedGames();
  });
}

async function deleteSelectedSavedGames(ids) {
  const loadedWasSaved = ids.includes(state.loadedGameId);
  try {
    for (const id of ids) {
      const response = await apiFetch(`/api/games/${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = await response.json();
      if (Array.isArray(data.games)) state.savedGames = data.games;
    }
  } catch {
    setSaveStatus("No se pudieron borrar las partidas.");
    renderSavedGames();
    return;
  }
  state.selectedSavedIds = [];
  state.editingSavedId = null;
  if (loadedWasSaved) {
    state.loadedGameId = null;
    state.savedGameId = null;
    stopReplay();
    newGame();
  } else {
    renderSavedGames();
  }
  setSaveStatus(ids.length === 1 ? "Se borró 1 partida." : `Se borraron ${ids.length} partidas.`);
}

async function deleteAllSavedGames() {
  const loadedWasSaved = !!state.loadedGameId;
  try {
    const response = await apiFetch("/api/games", { method: "DELETE" });
    const data = await response.json();
    state.savedGames = Array.isArray(data.games) ? data.games : [];
  } catch {
    setSaveStatus("No se pudieron borrar las partidas.");
    return;
  }
  state.selectedSavedIds = [];
  state.editingSavedId = null;
  if (loadedWasSaved) {
    state.loadedGameId = null;
    state.savedGameId = null;
    stopReplay();
    newGame();
  } else {
    renderSavedGames();
  }
  setSaveStatus("Se borraron todas las partidas.");
}

function openNamePrompt(id) {
  const game = state.savedGames.find((item) => item.id === id);
  if (!game) return;
  state.namePrompt = true;
  state.pendingNameId = id;
  const modal = document.getElementById("name-prompt");
  const input = document.getElementById("name-input");
  if (input) input.value = game.name || "";
  modal?.classList.remove("hidden");
  input?.focus();
}

function hideNamePrompt() {
  state.namePrompt = false;
  state.pendingNameId = null;
  document.getElementById("name-prompt")?.classList.add("hidden");
}

async function saveGameName() {
  const id = state.pendingNameId;
  const input = document.getElementById("name-input");
  const name = (input?.value || "").trim();
  hideNamePrompt();
  if (!id) return;
  const game = state.savedGames.find((item) => item.id === id);
  if (game) game.name = name;
  renderSavedGames();
  try {
    await apiFetch(`/api/games/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
  } catch {
    setSaveStatus("No se pudo guardar el nombre.");
  }
}

function requestDeleteGame(id) {
  const game = state.savedGames.find((item) => item.id === id);
  if (!game) return;
  const label = game.name || "esta partida";
  openConfirmPrompt(`¿Borrar ${label}? Esta acción no se puede deshacer.`, () => {
    deleteSavedGame(id);
  });
}

async function deleteSavedGame(id) {
  try {
    const response = await apiFetch(`/api/games/${encodeURIComponent(id)}`, { method: "DELETE" });
    const data = await response.json();
    state.savedGames = Array.isArray(data.games) ? data.games : state.savedGames.filter((game) => game.id !== id);
  } catch {
    setSaveStatus("No se pudo borrar la partida.");
    return;
  }
  state.selectedSavedIds = state.selectedSavedIds.filter((item) => item !== id);
  if (state.editingSavedId === id) state.editingSavedId = null;
  if (state.loadedGameId === id) {
    state.loadedGameId = null;
    state.savedGameId = null;
    stopReplay();
    newGame();
  } else {
    renderSavedGames();
  }
  setSaveStatus("Partida borrada.");
}

function loadSavedGame(id) {
  const game = state.savedGames.find((item) => item.id === id);
  if (!game?.pgn) return;
  const open = () => {
    state.loadingSaved = true;
    state.pendingLoadedId = game.id;
    applyFen(game.pgn);
    state.loadingSaved = false;
    state.pendingLoadedId = null;
    state.loadedGameId = game.id;
    state.savedGameId = game.id;
    state.comments = { ...(game.comments || {}) };
    state.moveTimes = (game.moves || []).map((move) => move.thinkMs || 1000);
    state.analysisRecords = [];
    for (const move of game.moves || []) {
      if (!move?.qualityLabel) continue;
      state.analysisRecords[move.ply] = {
        ply: move.ply,
        san: spanishSan(move.san),
        color: move.color,
        quality: move.quality,
        qualityLabel: move.qualityLabel,
        why: move.why || "",
        loss: move.loss,
        bestSan: move.bestSan || "",
      };
    }
    state.viewPly = state.chess.history().length ? 0 : null;
    state.lastMove = null;
    clearMateSequence();
    resultEl.classList.add("hidden");
    setSaveStatus("Partida anterior cargada desde el inicio. Puedes reproducirla.");
    render();
  };
  if (!gameInProgress() || state.loadedGameId) {
    open();
    return;
  }
  openConfirmPrompt("¿Cargar esta partida anterior? Se guardará la partida actual.", open);
}

function stopReplay() {
  if (state.replay?.timer) clearTimeout(state.replay.timer);
  state.replay = null;
  renderReplayPanel();
}

function stepLoadedMove(delta) {
  if (!state.loadedGameId && !state.replay?.active) return;
  const ply = state.viewPly == null ? livePly() : state.viewPly;
  goToPly(ply + delta);
}

function startReplay() {
  if (!state.loadedGameId || !state.chess.history().length) return;
  const speed = state.replay?.speed || 1;
  if (state.replay?.timer) clearTimeout(state.replay.timer);
  send({ type: "stop" });
  invalidateSearch();
  resetAnalysis();
  state.replay = { active: true, playing: true, speed, timer: 0, waitingFrom: 0, waitMs: 0 };
  state.viewPly = 0;
  state.selected = null;
  state.legalTargets = [];
  resultEl.classList.add("hidden");
  document.getElementById("replay-card")?.classList.remove("hidden");
  render();
  scheduleReplayStep();
}

function replayDelay(thinkMs) {
  const speed = state.replay?.speed || 1;
  return Math.max(280, (thinkMs || 1000) / speed);
}

function scheduleReplayStep() {
  if (!state.replay?.active || !state.replay.playing) return;
  const nextPly = (state.viewPly || 0) + 1;
  if (nextPly > livePly()) {
    state.replay.playing = false;
    renderReplayPanel("Reproducción terminada.");
    return;
  }
  const thinkMs = state.moveTimes[nextPly - 1] || 1000;
  const waitMs = replayDelay(thinkMs);
  state.replay.waitingFrom = Date.now();
  state.replay.waitMs = waitMs;
  const side = nextPly % 2 === 1 ? "Blancas" : "Negras";
  renderReplayPanel(`${side} pensaron ${formatThink(thinkMs)}.`);
  state.replay.timer = setTimeout(() => {
    if (!state.replay?.active || !state.replay.playing) return;
    showReplayPly(nextPly);
    scheduleReplayStep();
  }, waitMs);
}

function showReplayPly(ply) {
  const moves = state.chess.history({ verbose: true });
  const played = moves[ply - 1];
  state.viewPly = ply;
  state.lastMove = played ? { from: played.from, to: played.to } : null;
  render();
  queueMissingAnalysis();
  if (played) animateReviewStep(ply, false);
}

function setReplaySpeed(speed) {
  if (!state.replay?.active) return;
  state.replay.speed = speed;
  if (state.replay.playing) {
    clearTimeout(state.replay.timer);
    scheduleReplayStep();
  }
  renderReplayPanel();
}

function toggleReplay() {
  if (!state.replay?.active) {
    if (state.loadedGameId) startReplay();
    return;
  }
  state.replay.playing = !state.replay.playing;
  if (!state.replay.playing) clearTimeout(state.replay.timer);
  else scheduleReplayStep();
  renderReplayPanel();
}

function replayClock(color) {
  const ply = (state.replay?.active || state.loadedGameId) ? (state.viewPly || 0) : 0;
  let total = 0;
  for (let i = 0; i < ply; i++) {
    const moveColor = i % 2 === 0 ? "w" : "b";
    if (moveColor === color) total += state.moveTimes[i] || 0;
  }
  return total;
}

function renderReplayPanel(statusText) {
  const card = document.getElementById("replay-card");
  if (!card) return;
  const active = !!state.replay?.active;
  const loaded = !!state.loadedGameId;
  card.classList.toggle("hidden", !active && !loaded);
  if (!active && !loaded) return;

  document.getElementById("replay-clock-w").textContent = formatThink(replayClock("w"));
  document.getElementById("replay-clock-b").textContent = formatThink(replayClock("b"));
  const statusEl = document.getElementById("replay-status");
  const qualityEl = document.getElementById("replay-quality");
  const whyEl = document.getElementById("replay-why");
  const toggle = document.getElementById("btn-replay-toggle");
  const ply = state.viewPly || 0;
  const prevBtn = document.getElementById("btn-replay-prev");
  const nextBtn = document.getElementById("btn-replay-next");
  if (prevBtn) prevBtn.disabled = ply <= 0;
  if (nextBtn) nextBtn.disabled = ply >= livePly();
  if (toggle) toggle.textContent = !active ? "Reproducir" : state.replay.playing ? "Pausa" : "Seguir";
  for (const btn of card.querySelectorAll("[data-speed]")) {
    btn.classList.toggle("active", active && Number(btn.dataset.speed) === state.replay.speed);
    btn.disabled = !active;
  }

  const review = ply ? state.analysisRecords[ply] : null;
  if (statusText) statusEl.textContent = statusText;
  else if (!active) statusEl.textContent = ply ? `Jugada ${ply} de ${livePly()}.` : "Partida cargada desde el inicio.";
  else if (!state.replay.playing && ply >= livePly()) statusEl.textContent = "Reproducción terminada.";
  else if (!state.replay.playing) statusEl.textContent = "Reproducción en pausa.";
  else statusEl.textContent = `Jugada ${ply} de ${livePly()}.`;

  qualityEl.className = "analysis-verdict";
  if (!ply) {
    qualityEl.textContent = "";
    whyEl.textContent = "";
  } else if (!review) {
    qualityEl.textContent = "Analizando esta jugada…";
    whyEl.textContent = "";
  } else {
    qualityEl.textContent = `${review.qualityLabel} · ${review.san}`;
    qualityEl.classList.add(review.quality === "blunder" || review.quality === "mistake" ? "worst" : review.quality === "best" || review.quality === "brilliant" ? "best" : "medium");
    whyEl.textContent = publicEngineText(review.why || "");
  }
}

const TUTORIAL_KEY = "cheesbot-tutorial-seen";

function tutorialTarget(selector) {
  return selector ? document.querySelector(selector) : null;
}

function setTutorialMode(mode) {
  state.mode = mode;
  state.level = mode === "help" ? state.helpLevel : mode === "analysis" ? state.analysisLevel : state.playLevel;
  state.playerSide = "w";
  applyOrientation();
  updateSideUi();
}

function loadTutorialPosition(withMoves) {
  if (state.editing) leaveEditor();
  stopReplay();
  send({ type: "stop" });
  invalidateSearch();
  setThinking(false);
  state.loadedGameId = null;
  state.pendingLoadedId = null;
  state.chess = new Chess();
  state.startFen = null;
  state.viewPly = null;
  state.selected = null;
  state.legalTargets = [];
  state.lastMove = null;
  state.hint = null;
  state.helpOverride = false;
  state.gameOver = false;
  state.resigned = null;
  state.moveTimes = [];
  resultEl.classList.add("hidden");
  clearMateSequence();
  hidePromotion();
  if (withMoves) {
    for (const san of ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"]) {
      const move = state.chess.move(san);
      state.lastMove = { from: move.from, to: move.to };
      state.moveTimes.push(700);
    }
  }
  render();
}

function captureTutorialBackup() {
  return {
    snap: snapshotGame(),
    mode: state.mode,
    playerSide: state.playerSide,
    playLevel: state.playLevel,
    helpLevel: state.helpLevel,
    analysisLevel: state.analysisLevel,
    level: state.level,
    rivalHints: state.rivalHints,
    loadedGameId: state.loadedGameId,
    savedGameId: state.savedGameId,
    moveTimes: [...state.moveTimes],
    analysisRecords: [...state.analysisRecords],
    viewPly: state.viewPly,
    startFen: state.startFen,
    editing: state.editing,
  };
}

function restoreTutorialBackup(backup) {
  if (!backup) return;
  if (state.editing) leaveEditor();
  stopReplay();
  send({ type: "stop" });
  invalidateSearch();
  setThinking(false);
  restoreSnapshot(backup.snap);
  state.mode = backup.mode;
  state.playerSide = backup.playerSide;
  state.playLevel = backup.playLevel;
  state.helpLevel = backup.helpLevel;
  state.analysisLevel = backup.analysisLevel;
  state.level = backup.level;
  state.rivalHints = backup.rivalHints;
  state.loadedGameId = backup.loadedGameId;
  state.savedGameId = backup.savedGameId;
  state.moveTimes = backup.moveTimes;
  state.analysisRecords = backup.analysisRecords;
  state.viewPly = backup.viewPly;
  state.startFen = backup.startFen;
  state.selected = null;
  state.legalTargets = [];
  state.hint = null;
  applyOrientation();
  updateSideUi();
  resultEl.classList.toggle("hidden", !state.gameOver);
  render();
  if (!state.gameOver && !isViewingHistory()) resumeLivePlay();
}

const TUTORIAL_STEPS = [
  {
    title: "Bienvenido a la mesa",
    text: "Este recorrido te enseña la herramienta poco a poco. Puedes cancelarlo ahora o en cualquier paso con Cancelar o Escape.",
    hint: "Usa Siguiente, Anterior o las flechas del teclado.",
  },
  {
    title: "Mueve las piezas",
    text: "Pulsa una pieza y luego la casilla de destino, o arrástrala. Las casillas amarillas marcan la última jugada. Prueba a mover un peón blanco.",
    hint: "Cuando hagas una jugada legal, el tutorial sigue solo.",
    target: "#board",
    allowMove: true,
    prepare() {
      setTutorialMode("play");
      loadTutorialPosition(false);
    },
  },
  {
    title: "Contra la máquina",
    text: "En este modo juegas contra CheesBot. Elige tu color y la dificultad antes de empezar.",
    target: "#mode-picker",
    prepare() {
      setTutorialMode("play");
      loadTutorialPosition(false);
    },
  },
  {
    title: "Elige tu bando",
    text: "Blancas o Negras. Si eliges negras, el tablero se gira para que tu lado quede abajo.",
    target: "#side-picker",
    prepare() {
      setTutorialMode("play");
    },
  },
  {
    title: "Dificultad",
    text: "Fácil, Medio, Difícil o Máximo. Cuanto más alta, más tiempo piensa CheesBot y más fuerte juega.",
    target: "#level-picker",
  },
  {
    title: "Barra de evaluación",
    text: "La barra de la izquierda muestra quién va mejor. Si sube la parte clara, las blancas están mejor; si baja, las negras.",
    target: ".eval-wrap",
  },
  {
    title: "Lo que está pensando el motor",
    text: "Aquí ves la evaluación, la profundidad, los nodos, la velocidad y la línea principal que CheesBot está calculando.",
    target: ".panel > .card:nth-child(2)",
  },
  {
    title: "Capturas y material",
    text: "Debajo de la búsqueda aparecen las piezas capturadas y la ventaja de material de cada bando.",
    target: ".captured",
  },
  {
    title: "Pide una pista",
    text: "Pista le pide a CheesBot la mejor jugada. La flecha aparece cuando el motor termina de decidir, no mientras busca.",
    hint: "Puedes pulsar Pista para verla.",
    target: "#btn-hint",
    prepare() {
      setTutorialMode("play");
      if (livePly()) loadTutorialPosition(false);
      if (state.engineReady) requestSearch({ playBest: false, kind: "hint" });
    },
  },
  {
    title: "Deshacer",
    text: "Deshacer quita tu última jugada y la respuesta de la máquina. En el modo de ayuda, el mismo botón se llama Volver atrás.",
    target: "#btn-undo",
  },
  {
    title: "Nueva partida",
    text: "Nueva partida pide confirmación. Tienes 5 segundos para cancelar; si no, la partida nueva empieza sola.",
    target: "#btn-new",
  },
  {
    title: "Rendirse",
    text: "Rendirse pregunta qué lado abandona. También puedes cancelar esa pregunta.",
    target: "#btn-resign",
  },
  {
    title: "Ajustes",
    text: "La tuerca abre los ajustes. Ahí cambias colores, piezas, tema, límite de partidas, tiempo, volumen y sonidos. El clic derecho marca casillas y dibuja flechas.",
    target: "#settings-panel",
    prepare() {
      setSettingsOpen(true);
    },
    leave() {
      setSettingsOpen(false);
    },
  },
  {
    title: "Sonido",
    text: "En Ajustes, Sonido activa o silencia los avisos de jugada, captura, jaque y mate.",
    target: "#btn-sound",
    prepare() {
      setSettingsOpen(true);
    },
    leave() {
      setSettingsOpen(false);
    },
  },
  {
    title: "Revisa las jugadas",
    text: "La lista guarda cada jugada. Pulsa una para ver esa posición, usa la barra de progreso o las flechas. Si mueves desde una jugada anterior, se abre una variante y la partida original queda guardada.",
    hint: "Prueba a pulsar una jugada de la lista.",
    target: ".panel > .card:nth-child(3)",
    prepare() {
      setTutorialMode("play");
      loadTutorialPosition(true);
    },
  },
  {
    title: "Me ayuda",
    text: "En Me ayuda, la máquina juega tu bando y tú mueves las piezas del rival. Volver atrás te deja corregir y ver otra sugerencia.",
    target: "#mode-picker",
    prepare() {
      loadTutorialPosition(true);
      setTutorialMode("help");
      render();
    },
  },
  {
    title: "Pista del rival",
    text: "Si la activas, una flecha azul marca la mejor jugada del rival cuando CheesBot termina de pensarla. Puedes mover otra pieza.",
    target: "#rival-hint-row",
    prepare() {
      setTutorialMode("help");
      render();
    },
  },
  {
    title: "Analizar",
    text: "En Analizar mueves ambos bandos. CheesBot clasifica cada jugada y explica si fue la mejor, media o de las peores. En Mates eliges el patrón en la lista, lo resuelves y puedes pedir una explicación con flechas.",
    target: "#analysis-card",
    prepare() {
      loadTutorialPosition(true);
      setTutorialMode("analysis");
      queueMissingAnalysis();
      render();
    },
  },
  {
    title: "Mates y ahogado",
    text: "En Mates hay una lista: básicos, alfiles, caballos, mates rápidos como el del pastor o el de dos jugadas, y rey ahogado. Elige uno, resuélvelo o pulsa Explicar con flechas. Las flechas muestran el jaque, las casillas cubiertas y por qué el rey no puede salir.",
    target: "#mate-panel",
    prepare() {
      setTutorialMode("mates");
      loadMatePuzzle(MATE_PUZZLES.findIndex((puzzle) => puzzle.id === "pastor"));
    },
  },
  {
    title: "Liberar piezas",
    text: "Liberar piezas abre el editor. Puedes quitar piezas, agregarlas desde la reserva, vaciar el tablero y jugar desde esa posición. Si editas a mitad de partida, la original se guarda y la continuación empieza aparte.",
    target: "#setup",
    prepare() {
      setTutorialMode("play");
      loadTutorialPosition(false);
      enterEditor();
    },
    leave() {
      if (state.editing) cancelEditor();
    },
  },
  {
    title: "Guardar y cargar",
    text: "Copia o descarga el PGN. Pulsa Cargar, pega un FEN o un PGN y la partida se abre sola desde el inicio. La flecha cierra ese cuadro.",
    target: ".panel > .card:nth-child(4)",
    prepare() {
      setTutorialMode("play");
      loadTutorialPosition(true);
    },
  },
  {
    title: "Partidas anteriores",
    text: "Puedes buscar, importar y seguir una partida. El límite de partidas guardadas se elige en Ajustes. Debajo verás tus estadísticas.",
    target: "#saved-games",
    prepare() {
      setTutorialMode("play");
      loadTutorialPosition(true);
    },
  },
  {
    title: "Reproducir la partida",
    text: "Al cargar una partida, el menú de reproducción queda al margen del tablero. Los relojes muestran el tiempo de cada bando en minutos y segundos. Puedes pasar jugada con las flechas, pausar, reiniciar, cambiar la velocidad, mover la barra o pulsar una jugada.",
    target: "#replay-card",
    prepare() {
      setTutorialMode("play");
      loadTutorialPosition(true);
      state.loadedGameId = "tutorial";
      startReplay();
      toggleReplay();
      goToPly(0);
      render();
    },
    leave() {
      stopReplay();
      state.loadedGameId = null;
      state.viewPly = null;
    },
  },
  {
    title: "Atajos",
    text: "Flecha izquierda y derecha recorren las jugadas. N pide una partida nueva y U deshace. Girar está en Ajustes. Los relojes de abajo muestran el tiempo de cada bando. Escape cierra preguntas y también este tutorial.",
    target: "#board",
    prepare() {
      setTutorialMode("play");
      loadTutorialPosition(true);
    },
  },
  {
    title: "Listo para jugar",
    text: "Ya viste las funciones principales. Puedes volver a abrir este tutorial cuando quieras con el botón Tutorial.",
    prepare() {
      setTutorialMode("play");
      loadTutorialPosition(false);
    },
  },
];

let tutorialSeen = "";

function rememberTutorialAnswer(answer) {
  tutorialSeen = answer;
  document.getElementById("tutorial-invite")?.classList.add("hidden");
  saveTutorialSeen(answer).catch(() => {
    // El recorrido sigue disponible con el botón.
  });
}

function hideTutorialInvite() {
  rememberTutorialAnswer("no");
}

function maybeShowTutorialInvite() {
  if (guestNoticeOpen()) return;
  let answer = tutorialSeen;
  if (!answer) {
    try { answer = localStorage.getItem(TUTORIAL_KEY) || ""; } catch { answer = ""; }
  }
  if (!answer) document.getElementById("tutorial-invite")?.classList.remove("hidden");
}

function startTutorial() {
  rememberTutorialAnswer("empezado");
  hideConfirmPrompt();
  hideResignPrompt();
  hidePromotion();
  if (state.editing) cancelEditor();
  state.tutorialBackup = captureTutorialBackup();
  state.tutorial = true;
  state.tutorialStep = -1;
  document.getElementById("tutorial")?.classList.remove("hidden");
  showTutorialStep(0);
}

function closeTutorial(finished = false) {
  const step = TUTORIAL_STEPS[state.tutorialStep];
  step?.leave?.();
  state.tutorial = false;
  state.tutorialAllowMove = false;
  document.getElementById("tutorial")?.classList.add("hidden");
  setSettingsOpen(false);
  restoreTutorialBackup(state.tutorialBackup);
  state.tutorialBackup = null;
  rememberTutorialAnswer(finished ? "completado" : "empezado");
}

function showTutorialStep(index) {
  const next = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, index));
  const previous = TUTORIAL_STEPS[state.tutorialStep];
  if (previous?.leave && next !== state.tutorialStep) previous.leave();
  state.tutorialStep = next;
  const step = TUTORIAL_STEPS[next];
  state.tutorialAllowMove = !!step.allowMove;
  step.prepare?.();

  document.getElementById("tutorial-title").textContent = step.title;
  document.getElementById("tutorial-text").textContent = step.text;
  const hint = document.getElementById("tutorial-hint");
  hint.textContent = step.hint || "";
  hint.classList.toggle("hidden", !step.hint);
  document.getElementById("tutorial-progress").textContent = `Paso ${next + 1} de ${TUTORIAL_STEPS.length}`;
  document.getElementById("tutorial-bar-fill").style.width = `${((next + 1) / TUTORIAL_STEPS.length) * 100}%`;
  document.getElementById("btn-tutorial-prev").disabled = next === 0;
  document.getElementById("btn-tutorial-next").textContent = next === TUTORIAL_STEPS.length - 1 ? "Terminar" : "Siguiente";
  requestAnimationFrame(() => {
    const target = tutorialTarget(step.target);
    if (target && !target.classList.contains("hidden")) {
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    placeTutorial();
  });
}

function nextTutorialStep() {
  if (!state.tutorial) return;
  if (state.tutorialStep >= TUTORIAL_STEPS.length - 1) {
    closeTutorial(true);
    return;
  }
  showTutorialStep(state.tutorialStep + 1);
}

function prevTutorialStep() {
  if (!state.tutorial || state.tutorialStep <= 0) return;
  showTutorialStep(state.tutorialStep - 1);
}

function advanceTutorialAfterMove() {
  if (!state.tutorial || !state.tutorialAllowMove) return;
  state.tutorialAllowMove = false;
  nextTutorialStep();
}

function placeTutorial() {
  if (!state.tutorial) return;
  const step = TUTORIAL_STEPS[state.tutorialStep];
  const target = tutorialTarget(step?.target);
  const hole = document.getElementById("tutorial-hole");
  const card = document.getElementById("tutorial-card");
  const shades = {
    top: document.querySelector('[data-shade="top"]'),
    left: document.querySelector('[data-shade="left"]'),
    right: document.querySelector('[data-shade="right"]'),
    bottom: document.querySelector('[data-shade="bottom"]'),
  };
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (!target || target.classList.contains("hidden")) {
    hole.classList.add("hidden");
    shades.top.style.cssText = `top:0;left:0;width:${vw}px;height:${vh}px`;
    shades.left.style.cssText = "display:none";
    shades.right.style.cssText = "display:none";
    shades.bottom.style.cssText = "display:none";
    card.style.left = `${Math.max(16, (vw - card.offsetWidth) / 2)}px`;
    card.style.top = `${Math.max(16, (vh - card.offsetHeight) / 2)}px`;
    return;
  }

  const rect = target.getBoundingClientRect();
  const pad = 8;
  const top = Math.max(0, rect.top - pad);
  const left = Math.max(0, rect.left - pad);
  const right = Math.min(vw, rect.right + pad);
  const bottom = Math.min(vh, rect.bottom + pad);

  hole.classList.remove("hidden");
  hole.style.top = `${top}px`;
  hole.style.left = `${left}px`;
  hole.style.width = `${Math.max(0, right - left)}px`;
  hole.style.height = `${Math.max(0, bottom - top)}px`;

  shades.top.style.cssText = `display:block;top:0;left:0;width:${vw}px;height:${top}px`;
  shades.left.style.cssText = `display:block;top:${top}px;left:0;width:${left}px;height:${Math.max(0, bottom - top)}px`;
  shades.right.style.cssText = `display:block;top:${top}px;left:${right}px;width:${Math.max(0, vw - right)}px;height:${Math.max(0, bottom - top)}px`;
  shades.bottom.style.cssText = `display:block;top:${bottom}px;left:0;width:${vw}px;height:${Math.max(0, vh - bottom)}px`;

  const cardW = card.offsetWidth;
  const cardH = card.offsetHeight;
  const candidates = [
    { left: right + 12, top },
    { left: left - cardW - 12, top },
    { left, top: bottom + 12 },
    { left, top: top - cardH - 12 },
    { left: vw - cardW - 16, top: vh - cardH - 16 },
  ];
  const fits = (spot) => spot.left >= 16 && spot.top >= 16 && spot.left + cardW <= vw - 16 && spot.top + cardH <= vh - 16;
  const chosen = candidates.find(fits) || {
    left: Math.min(Math.max(16, left), Math.max(16, vw - cardW - 16)),
    top: Math.min(Math.max(16, bottom + 12), Math.max(16, vh - cardH - 16)),
  };
  card.style.left = `${chosen.left}px`;
  card.style.top = `${chosen.top}px`;
}

const GUEST_NOTICE_KEY = "cheesbot-guest-notice";

function setModalOpen(id, open) {
  document.getElementById(id)?.classList.toggle("hidden", !open);
}

function guestNoticeOpen() {
  const notice = document.getElementById("guest-notice");
  return !!notice && !notice.classList.contains("hidden");
}

function renderAccountUi() {
  const account = getAccount();
  const cloud = usesCloudStorage();
  const accountBtn = document.getElementById("btn-account");
  const status = document.getElementById("settings-account-status");
  const authStatus = document.getElementById("auth-status");
  const logoutBtn = document.getElementById("btn-auth-logout");
  const settingsAccountBtn = document.getElementById("btn-settings-account");
  const settingsLogoutBtn = document.getElementById("btn-settings-logout");
  const form = document.getElementById("auth-form");
  const googleBtn = document.getElementById("btn-google");
  const tabs = document.getElementById("auth-tabs");
  if (accountBtn) accountBtn.textContent = account ? "Mi cuenta" : "Cuenta";
  if (status) {
    status.textContent = cloud
      ? `Sesión iniciada${account?.email ? " como " + account.email : ""}. Tus partidas y ajustes se guardan en la base de datos.`
      : "Estás jugando sin cuenta. Lo que guardes queda en este navegador.";
  }
  if (authStatus) {
    authStatus.textContent = cloud
      ? `Sesión iniciada${account?.email ? " como " + account.email : ""}.`
      : "Inicia sesión para guardar partidas y ajustes en la base de datos.";
  }
  logoutBtn?.classList.toggle("hidden", !cloud);
  settingsAccountBtn?.classList.toggle("hidden", cloud);
  settingsLogoutBtn?.classList.toggle("hidden", !cloud);
  form?.classList.toggle("hidden", cloud);
  googleBtn?.classList.toggle("hidden", cloud);
  tabs?.classList.toggle("hidden", cloud);

  let dismissed = false;
  try { dismissed = localStorage.getItem(GUEST_NOTICE_KEY) === "1"; } catch { dismissed = false; }
  document.getElementById("guest-notice")?.classList.toggle("hidden", cloud || dismissed);
}

async function applyStoredSession(remote) {
  loadBoardSettings(remote?.settings);
  if (remote?.maxGames) state.maxGames = remote.maxGames;
  tutorialSeen = remote?.tutorialSeen || "";
  applyBoardColors();
  applySavedControls();
  renderAccountUi();
  maybeShowTutorialInvite();
  await refreshSavedGames();
}

function setAuthTab(tab) {
  const signup = tab === "signup";
  for (const btn of document.querySelectorAll("#auth-tabs [data-auth-tab]")) {
    btn.classList.toggle("active", btn.dataset.authTab === tab);
  }
  document.getElementById("auth-title").textContent = signup ? "Crear cuenta" : "Entrar";
  document.getElementById("btn-auth-submit").textContent = signup ? "Crear cuenta" : "Entrar";
  document.getElementById("auth-terms-row")?.classList.toggle("hidden", !signup);
  document.getElementById("auth-password").autocomplete = signup ? "new-password" : "current-password";
  document.getElementById("auth-error").textContent = "";
  document.getElementById("auth-form").dataset.mode = signup ? "signup" : "login";
}

function bindAccountUi() {
  const openAuth = () => {
    setAuthTab("login");
    setModalOpen("auth-modal", true);
  };
  document.getElementById("btn-account")?.addEventListener("click", openAuth);
  document.getElementById("btn-settings-account")?.addEventListener("click", openAuth);
  document.getElementById("btn-guest-account")?.addEventListener("click", () => {
    setAuthTab("signup");
    setModalOpen("auth-modal", true);
  });
  document.getElementById("btn-guest-dismiss")?.addEventListener("click", () => {
    try { localStorage.setItem(GUEST_NOTICE_KEY, "1"); } catch { /* El aviso puede volver a mostrarse. */ }
    renderAccountUi();
    maybeShowTutorialInvite();
  });
  document.getElementById("btn-auth-close")?.addEventListener("click", () => setModalOpen("auth-modal", false));
  document.getElementById("auth-tabs")?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-auth-tab]");
    if (btn) setAuthTab(btn.dataset.authTab);
  });
  const openTerms = () => setModalOpen("terms-modal", true);
  document.getElementById("btn-open-terms")?.addEventListener("click", openTerms);
  document.getElementById("btn-auth-terms")?.addEventListener("click", openTerms);
  document.getElementById("btn-terms-close")?.addEventListener("click", () => setModalOpen("terms-modal", false));
  document.getElementById("btn-google")?.addEventListener("click", async () => {
    const errorEl = document.getElementById("auth-error");
    try {
      await signInWithGoogle();
    } catch (error) {
      errorEl.textContent = error.message || "No se pudo entrar con Google.";
    }
  });
  const closeSession = async () => {
    const remote = await signOutAccount();
    await applyStoredSession(remote);
    setModalOpen("auth-modal", false);
  };
  document.getElementById("btn-auth-logout")?.addEventListener("click", closeSession);
  document.getElementById("btn-settings-logout")?.addEventListener("click", closeSession);
  document.getElementById("auth-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorEl = document.getElementById("auth-error");
    const email = document.getElementById("auth-email").value;
    const password = document.getElementById("auth-password").value;
    const signup = document.getElementById("auth-form").dataset.mode === "signup";
    errorEl.textContent = "";
    if (signup && !document.getElementById("auth-accept-terms").checked) {
      errorEl.textContent = "Debes aceptar los términos y condiciones.";
      return;
    }
    try {
      const result = signup ? await signUpWithEmail(email, password) : await signInWithEmail(email, password);
      if (result.pendingConfirmation) {
        errorEl.textContent = "Revisa tu correo para confirmar la cuenta antes de entrar.";
        return;
      }
      await applyStoredSession(result);
      setModalOpen("auth-modal", false);
    } catch (error) {
      errorEl.textContent = error.message || "No se pudo completar el acceso.";
    }
  });
}

async function boot() {
  const remote = await initStore();
  loadBoardSettings(remote?.settings);
  if (remote?.maxGames) state.maxGames = remote.maxGames;
  tutorialSeen = remote?.tutorialSeen || "";
  applyBoardColors();
  applySavedControls();
  bindUi();
  bindAccountUi();
  renderAccountUi();
  updateSideUi();
  render();
  connect();
  await refreshSavedGames();
  maybeShowTutorialInvite();
  setInterval(renderLiveClocks, 500);
}

boot();
