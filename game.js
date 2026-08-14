'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#90caf9', // J - pale blue
  '#ffb74d', // L - orange
  '#9e9e9e', // N - tuerca (gris metálico)
];

// ---- Skins ----
// Each skin provides a `colors` array with the same index layout as COLORS
// (0 = unused, 1-8 = one color per piece type) plus any extra data its
// drawing strategy needs (glow color, pattern shade, etc).
const SKINS = {
  retro: {
    colors: COLORS,
  },
  neon: {
    colors: [
      null,
      '#00e5ff', // I
      '#ffea00', // O
      '#e040fb', // T
      '#00e676', // S
      '#ff1744', // Z
      '#40c4ff', // J
      '#ff9100', // L
      '#b0bec5', // N
    ],
    glow: 18,
  },
  pastel: {
    colors: [
      null,
      '#b3e5fc', // I
      '#fff9c4', // O
      '#e1bee7', // T
      '#c8e6c9', // S
      '#ffcdd2', // Z
      '#bbdefb', // J
      '#ffe0b2', // L
      '#e0e0e0', // N
    ],
  },
  pixel: {
    colors: COLORS,
    patternShade: 'rgba(0,0,0,0.15)',
  },
};

let currentSkin = 'retro';

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
  [[8,8,8],[8,0,8],[8,8,8]],                  // N (tuerca)
];

const LINE_SCORES = [0, 100, 300, 500, 800];

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');
const gameoverView = document.getElementById('gameover-view');
const pauseMenu = document.getElementById('pause-menu');

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId, startLevel;
let combo, maxCombo;

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * 8) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = startLevel + Math.floor(lines / 10);
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    updateHUD();
  }
  return cleared;
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  const cleared = clearLines();
  if (cleared > 0) {
    combo++;
    if (combo > maxCombo) maxCombo = combo;
  } else {
    combo = 0;
  }
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

function drawBlockRetro(context, x, y, color, size, alpha) {
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = 'rgba(255,255,255,0.12)';
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  context.globalAlpha = 1;
}

function drawBlockNeon(context, x, y, color, size, alpha, skin) {
  context.globalAlpha = alpha ?? 1;
  context.shadowColor = color;
  context.shadowBlur = skin.glow ?? 18;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // reset shadow immediately so it doesn't bleed into grid lines / next draws
  context.shadowBlur = 0;
  context.shadowColor = 'transparent';
  context.globalAlpha = 1;
}

function drawBlockPastel(context, x, y, color, size, alpha) {
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  const px = x * size + 1;
  const py = y * size + 1;
  const s = size - 2;
  const radius = Math.min(6, s / 4);
  if (typeof context.roundRect === 'function') {
    context.beginPath();
    context.roundRect(px, py, s, s, radius);
    context.fill();
  } else {
    context.fillRect(px, py, s, s);
  }
  context.globalAlpha = 1;
}

function drawBlockPixel(context, x, y, color, size, alpha, skin) {
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  const px = x * size + 1;
  const py = y * size + 1;
  const s = size - 2;
  context.fillRect(px, py, s, s);
  // checkerboard texture overlay
  const cell = Math.max(2, Math.floor(s / 4));
  context.fillStyle = skin.patternShade ?? 'rgba(0,0,0,0.15)';
  for (let ty = 0; ty * cell < s; ty++) {
    for (let tx = 0; tx * cell < s; tx++) {
      if ((tx + ty) % 2 === 0) {
        const w = Math.min(cell, s - tx * cell);
        const h = Math.min(cell, s - ty * cell);
        context.fillRect(px + tx * cell, py + ty * cell, w, h);
      }
    }
  }
  context.globalAlpha = 1;
}

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const skin = SKINS[currentSkin] || SKINS.retro;
  const color = skin.colors[colorIndex];
  switch (currentSkin) {
    case 'neon':
      drawBlockNeon(context, x, y, color, size, alpha, skin);
      break;
    case 'pastel':
      drawBlockPastel(context, x, y, color, size, alpha);
      break;
    case 'pixel':
      drawBlockPixel(context, x, y, color, size, alpha, skin);
      break;
    default:
      drawBlockRetro(context, x, y, color, size, alpha);
      break;
  }
}

function drawGrid() {
  ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--grid-line').trim();
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  updateStats();
  showHighScoreEntry();
  pauseMenu.classList.add('hidden');
  gameoverView.classList.remove('hidden');
  overlay.classList.remove('hidden');
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    pauseMenu.classList.add('hidden');
    overlay.classList.add('hidden');
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    gameoverView.classList.add('hidden');
    pauseMenu.classList.remove('hidden');
    overlay.classList.remove('hidden');
  }
}

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  if (gameOver) return;
  draw();
  animId = requestAnimationFrame(loop);
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  startLevel = loadStartLevel();
  level = startLevel;
  paused = false;
  gameOver = false;
  dropInterval = Math.max(100, 1000 - (level - 1) * 90);
  dropAccum = 0;
  combo = 0;
  maxCombo = 0;
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  pauseMenu.classList.add('hidden');
  gameoverView.classList.add('hidden');
  overlay.classList.add('hidden');
  highscoreEntry.classList.add('hidden');
  overlayRecords.innerHTML = '';
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  const tag = e.target && e.target.tagName;
  if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.code === 'KeyP' || e.code === 'Escape') { togglePause(); return; }
  if (paused || gameOver) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

restartBtn.addEventListener('click', init);

const themeToggle = document.getElementById('theme-toggle');
const toggleIcon = themeToggle.querySelector('.toggle-icon');
const toggleLabel = themeToggle.querySelector('.toggle-label');

function applyTheme(isLight) {
  if (isLight) {
    document.body.classList.add('light-mode');
    toggleIcon.textContent = '☀';
    toggleLabel.textContent = 'DARK';
  } else {
    document.body.classList.remove('light-mode');
    toggleIcon.textContent = '☾';
    toggleLabel.textContent = 'LIGHT';
  }
}

const savedTheme = localStorage.getItem('tetris-theme');
applyTheme(savedTheme === 'light');

themeToggle.addEventListener('click', () => {
  const isLight = !document.body.classList.contains('light-mode');
  applyTheme(isLight);
  localStorage.setItem('tetris-theme', isLight ? 'light' : 'dark');
});

// ---- Skin selector ----
const skinSelect = document.getElementById('skin-select');

function applySkin(skin) {
  if (!SKINS[skin]) skin = 'retro';
  currentSkin = skin;
  document.body.classList.remove('skin-neon', 'skin-pastel', 'skin-pixel');
  if (skin !== 'retro') document.body.classList.add(`skin-${skin}`);
  if (skinSelect) skinSelect.value = skin;
  // re-render immediately, both board and preview, without waiting for a reload
  if (typeof draw === 'function' && current) draw();
  if (typeof drawNext === 'function' && next) drawNext();
}

const savedSkin = localStorage.getItem('tetris-skin');
applySkin(savedSkin && SKINS[savedSkin] ? savedSkin : 'retro');

if (skinSelect) {
  skinSelect.addEventListener('change', () => {
    applySkin(skinSelect.value);
    localStorage.setItem('tetris-skin', currentSkin);
  });
}

// ---------------------------------------------------------------------
// High-score table, stats, and start screen (localStorage-persisted)
// ---------------------------------------------------------------------

const HIGHSCORES_KEY = 'tetris-highscores';
const STATS_KEY = 'tetris-stats';
const MAX_HIGHSCORES = 5;

const overlayRecords = document.getElementById('overlay-records');
const highscoreEntry = document.getElementById('highscore-entry');
const nameInput = document.getElementById('name-input');
const saveScoreBtn = document.getElementById('save-score-btn');
const startOverlay = document.getElementById('start-overlay');
const startRecords = document.getElementById('start-records');
const playBtn = document.getElementById('play-btn');
const clearRecordsBtn = document.getElementById('clear-records-btn');

function loadHighScores() {
  try {
    const raw = JSON.parse(localStorage.getItem(HIGHSCORES_KEY));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveHighScores(list) {
  localStorage.setItem(HIGHSCORES_KEY, JSON.stringify(list));
}

function loadStats() {
  try {
    const raw = JSON.parse(localStorage.getItem(STATS_KEY));
    return raw && typeof raw === 'object'
      ? { bestCombo: raw.bestCombo || 0, maxLines: raw.maxLines || 0 }
      : { bestCombo: 0, maxLines: 0 };
  } catch {
    return { bestCombo: 0, maxLines: 0 };
  }
}

function saveStats(stats) {
  localStorage.setItem(STATS_KEY, JSON.stringify(stats));
}

// Updates tetris-stats for every game played, independent of whether the
// score itself qualifies for the top-5 table.
function updateStats() {
  const stats = loadStats();
  let changed = false;
  if (maxCombo > stats.bestCombo) {
    stats.bestCombo = maxCombo;
    changed = true;
  }
  if (lines > stats.maxLines) {
    stats.maxLines = lines;
    changed = true;
  }
  if (changed) saveStats(stats);
}

function qualifiesForHighScore(candidateScore) {
  const scores = loadHighScores();
  return scores.length < MAX_HIGHSCORES || candidateScore > scores[scores.length - 1].score;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function renderRecordsTable(container, scores, highlightIndex) {
  if (!scores.length) {
    container.innerHTML = '<p class="no-records">Sin récords todavía</p>';
    return;
  }
  const rows = scores
    .map((entry, i) => `
      <tr class="${i === highlightIndex ? 'highlight' : ''}">
        <td>${i + 1}</td>
        <td>${escapeHtml(entry.name)}</td>
        <td>${entry.score.toLocaleString()}</td>
        <td>${entry.lines}</td>
        <td>${entry.level}</td>
        <td>${entry.combo}</td>
      </tr>`)
    .join('');
  container.innerHTML = `
    <table class="records-table">
      <thead>
        <tr><th>#</th><th>Nombre</th><th>Score</th><th>Líneas</th><th>Nivel</th><th>Combo</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function showHighScoreEntry() {
  const qualifies = qualifiesForHighScore(score);
  if (qualifies) {
    highscoreEntry.classList.remove('hidden');
    nameInput.value = 'AAA';
    nameInput.focus();
    nameInput.select();
  } else {
    highscoreEntry.classList.add('hidden');
  }
  renderRecordsTable(overlayRecords, loadHighScores(), -1);
}

function saveHighScoreEntry() {
  const name = (nameInput.value.trim() || 'AAA').slice(0, 8).toUpperCase();
  const scores = loadHighScores();
  const entry = {
    name,
    score,
    lines,
    level,
    combo: maxCombo,
    date: new Date().toISOString().slice(0, 10),
  };
  scores.push(entry);
  scores.sort((a, b) => b.score - a.score);
  if (scores.length > MAX_HIGHSCORES) scores.length = MAX_HIGHSCORES;
  saveHighScores(scores);
  const highlightIndex = scores.indexOf(entry);
  renderRecordsTable(overlayRecords, scores, highlightIndex);
  highscoreEntry.classList.add('hidden');
}

function renderStartScreen() {
  renderRecordsTable(startRecords, loadHighScores(), -1);
}

saveScoreBtn.addEventListener('click', saveHighScoreEntry);

playBtn.addEventListener('click', () => {
  startOverlay.classList.add('hidden');
  init();
});

clearRecordsBtn.addEventListener('click', () => {
  if (confirm('¿Borrar todos los récords y estadísticas?')) {
    localStorage.removeItem(HIGHSCORES_KEY);
    localStorage.removeItem(STATS_KEY);
    renderStartScreen();
  }
});

// Game no longer auto-starts: the start screen (rendered above) shows the
// top-5 table and wires the JUGAR button to call init().
renderStartScreen();

// ---- Menú de pausa ----
const START_LEVEL_KEY = 'tetris-start-level';
const MIN_START_LEVEL = 1;
const MAX_START_LEVEL = 15;

const resumeBtn = document.getElementById('resume-btn');
const menuRestartBtn = document.getElementById('menu-restart-btn');
const toggleControlsBtn = document.getElementById('toggle-controls-btn');
const pauseControlsList = document.getElementById('pause-controls-list');
const startLevelSelect = document.getElementById('start-level-select');
const levelDecBtn = document.getElementById('level-dec-btn');
const levelIncBtn = document.getElementById('level-inc-btn');

function clampStartLevel(value) {
  return Math.min(MAX_START_LEVEL, Math.max(MIN_START_LEVEL, value));
}

function loadStartLevel() {
  const raw = parseInt(localStorage.getItem(START_LEVEL_KEY), 10);
  if (Number.isNaN(raw)) return MIN_START_LEVEL;
  return clampStartLevel(raw);
}

function saveStartLevel(value) {
  const clamped = clampStartLevel(value);
  localStorage.setItem(START_LEVEL_KEY, String(clamped));
  return clamped;
}

function populateStartLevelSelect() {
  startLevelSelect.innerHTML = '';
  for (let lvl = MIN_START_LEVEL; lvl <= MAX_START_LEVEL; lvl++) {
    const opt = document.createElement('option');
    opt.value = String(lvl);
    opt.textContent = String(lvl);
    startLevelSelect.appendChild(opt);
  }
  startLevelSelect.value = String(loadStartLevel());
}

function setStartLevel(value) {
  const clamped = saveStartLevel(value);
  startLevelSelect.value = String(clamped);
}

populateStartLevelSelect();

resumeBtn.addEventListener('click', () => {
  togglePause();
  resumeBtn.blur();
});

menuRestartBtn.addEventListener('click', () => {
  init();
  menuRestartBtn.blur();
});

toggleControlsBtn.addEventListener('click', () => {
  pauseControlsList.classList.toggle('hidden');
  toggleControlsBtn.blur();
});

startLevelSelect.addEventListener('change', () => {
  saveStartLevel(parseInt(startLevelSelect.value, 10));
  startLevelSelect.blur();
});

levelDecBtn.addEventListener('click', () => {
  setStartLevel(parseInt(startLevelSelect.value, 10) - 1);
  levelDecBtn.blur();
});

levelIncBtn.addEventListener('click', () => {
  setStartLevel(parseInt(startLevelSelect.value, 10) + 1);
  levelIncBtn.blur();
});
