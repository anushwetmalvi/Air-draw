/* ================================================================
   app.js — Air Draw · Anushwet Malvi 2026
   Hand gesture canvas powered by MediaPipe Hands
================================================================ */

// ── Floating particles (intro only) ─────────────────────────────────
(function spawnParticles() {
  const intro  = document.getElementById('intro');
  const colors = ['#a78bfa','#f472b6','#60a5fa','#4ade80','#facc15'];
  for (let i = 0; i < 30; i++) {
    const p    = document.createElement('div');
    p.className = 'particle';
    const size  = Math.random() * 5 + 2;
    p.style.cssText = `
      width:${size}px;height:${size}px;
      left:${Math.random()*100}%;
      background:${colors[Math.floor(Math.random()*colors.length)]};
      animation-duration:${6+Math.random()*8}s;
      animation-delay:${Math.random()*8}s;
      filter:blur(${Math.random()*1}px);
    `;
    intro.appendChild(p);
  }
})();

// ── DOM refs ─────────────────────────────────────────────────────────
const video         = document.getElementById('video');
const drawCanvas    = document.getElementById('drawCanvas');
const overlayCanvas = document.getElementById('overlayCanvas');
const dCtx          = drawCanvas.getContext('2d');
const oCtx          = overlayCanvas.getContext('2d');
const loading       = document.getElementById('loading');
const statusEl      = document.getElementById('status');
const gestureEl     = document.getElementById('gestureIndicator');
const container     = document.getElementById('container');

// ── App state ────────────────────────────────────────────────────────
let currentColor  = '#ffffff';
let brushSize     = 6;
let adaptiveBrush = true;
let isDrawing     = false;
let gesture       = 'IDLE';
let lastGesture   = 'IDLE';
let eraserMode    = false;

// Smoothed cursor (exponential moving average)
let smoothX = null, smoothY = null;
const SMOOTH = 0.38;   // 0 = very smooth/laggy · 1 = raw/jittery

// Bezier drawing: keep last two points for smooth quads
let lastDrawX = null, lastDrawY = null;
let prevDrawX = null, prevDrawY = null;

// FIST/move state
let moveHandStartX = null, moveHandStartY = null;
let offscreenCanvas = null;

// Stroke history
let strokes        = [];
let currentStroke  = null;
let gestureTimer   = null;

// ── Intro → start ────────────────────────────────────────────────────
document.getElementById('startBtn').addEventListener('click', () => {
  const intro = document.getElementById('intro');
  intro.classList.add('fade-out');
  loading.style.display = 'flex';
  setTimeout(() => { intro.style.display = 'none'; }, 800);
  init();
});

// ── Canvas resize (preserves drawing) ───────────────────────────────
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;

  if (drawCanvas.width !== w || drawCanvas.height !== h) {
    const tmp = document.createElement('canvas');
    tmp.width  = drawCanvas.width;
    tmp.height = drawCanvas.height;
    tmp.getContext('2d').drawImage(drawCanvas, 0, 0);
    drawCanvas.width  = w;
    drawCanvas.height = h;
    dCtx.drawImage(tmp, 0, 0, w, h);
  }
  overlayCanvas.width  = w;
  overlayCanvas.height = h;
}
resize();
window.addEventListener('resize', resize);

// ── Color buttons (desktop palette) ─────────────────────────────────
document.querySelectorAll('.color-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    selectColor(btn.dataset.color);
  });
});

function selectColor(color) {
  currentColor = color;
  eraserMode   = false;

  // sync desktop
  document.querySelectorAll('.color-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.color === color);
  });
  // sync mobile
  document.querySelectorAll('.mob-color-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.color === color);
  });
  // deactivate eraser buttons
  document.getElementById('eraserBtn').classList.remove('active');
  document.getElementById('mobileEraserBtn')?.classList.remove('active');
}

// ── Brush size slider ────────────────────────────────────────────────
document.getElementById('sizeSlider').addEventListener('input', e => {
  brushSize = +e.target.value;
  document.getElementById('sizeVal').textContent = brushSize;
});

// ── Desktop action buttons ───────────────────────────────────────────
document.getElementById('clearBtn').addEventListener('click', clearCanvas);
document.getElementById('undoBtn').addEventListener('click', undoLast);
document.getElementById('saveBtn').addEventListener('click', saveImage);

document.getElementById('adaptiveBtn').addEventListener('click', () => {
  adaptiveBrush = !adaptiveBrush;
  const btn = document.getElementById('adaptiveBtn');
  btn.classList.toggle('active-purple', adaptiveBrush);
  btn.textContent = adaptiveBrush ? '⟳ ADAPTIVE' : '⟳ MANUAL';
});

document.getElementById('eraserBtn').addEventListener('click', () => {
  toggleEraser();
  document.getElementById('eraserBtn').classList.toggle('active', eraserMode);
});

// ── Mobile toolbar ───────────────────────────────────────────────────
// Clone colors into mobile bar
(function buildMobileColors() {
  const mobileColors = document.getElementById('mobileColors');
  const colors = [
    { color: '#000000', title: 'Black' },
    { color: '#ffffff', title: 'White' },
    { color: '#f87171', title: 'Red' },
    { color: '#fb923c', title: 'Orange' },
    { color: '#facc15', title: 'Yellow' },
    { color: '#4ade80', title: 'Green' },
    { color: '#60a5fa', title: 'Blue' },
    { color: '#a78bfa', title: 'Purple' },
    { color: '#f472b6', title: 'Pink' },
  ];
  colors.forEach(({ color, title }) => {
    const btn = document.createElement('button');
    btn.className     = 'color-btn mob-color-btn';
    btn.dataset.color = color;
    btn.title         = title;
    btn.style.cssText = `
      background:${color};
      width:28px; height:28px;
      ${color === '#000000' ? 'border-color:rgba(255,255,255,0.4);' : ''}
    `;
    if (color === '#ffffff') btn.classList.add('active');
    btn.addEventListener('click', () => selectColor(color));
    mobileColors.appendChild(btn);
  });
})();

document.getElementById('mobileClearBtn').addEventListener('click', clearCanvas);
document.getElementById('mobileUndoBtn').addEventListener('click', undoLast);
document.getElementById('mobileSaveBtn').addEventListener('click', saveImage);
document.getElementById('mobileEraserBtn').addEventListener('click', () => {
  toggleEraser();
  document.getElementById('mobileEraserBtn').classList.toggle('active', eraserMode);
  document.getElementById('eraserBtn').classList.toggle('active', eraserMode);
});

// ── Keyboard shortcuts ────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { undoLast(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { /* leave for browser */ }
  if (e.key === 'e' || e.key === 'E') {
    toggleEraser();
    document.getElementById('eraserBtn').classList.toggle('active', eraserMode);
    document.getElementById('mobileEraserBtn')?.classList.toggle('active', eraserMode);
  }
  if (e.key === 'Escape') clearCanvas();
  if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveImage(); }
});

// ── Shared action helpers ────────────────────────────────────────────
function clearCanvas() {
  dCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
  strokes = [];
}

function undoLast() {
  strokes.pop();
  redrawAllStrokes();
}

function toggleEraser() {
  eraserMode = !eraserMode;
  if (eraserMode) {
    document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.mob-color-btn').forEach(b => b.classList.remove('active'));
  }
}

function saveImage() {
  const merged = document.createElement('canvas');
  merged.width  = drawCanvas.width;
  merged.height = drawCanvas.height;
  const mCtx    = merged.getContext('2d');
  mCtx.fillStyle = '#06060d';
  mCtx.fillRect(0, 0, merged.width, merged.height);
  mCtx.drawImage(drawCanvas, 0, 0);
  // watermark
  mCtx.font      = '700 13px Space Mono, monospace';
  mCtx.fillStyle = 'rgba(167,139,250,0.4)';
  mCtx.fillText('✦ AIRDRAW · Anushwet Malvi 2026', 20, merged.height - 16);
  const link    = document.createElement('a');
  link.download = 'air-draw.png';
  link.href     = merged.toDataURL();
  link.click();
}

// ── Stroke rendering ──────────────────────────────────────────────────
function redrawAllStrokes() {
  dCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
  for (const stroke of strokes) drawStroke(stroke);
}

function drawStroke(stroke) {
  if (!stroke.points || stroke.points.length < 2) return;
  dCtx.save();
  if (stroke.eraser) {
    dCtx.globalCompositeOperation = 'destination-out';
    dCtx.strokeStyle = 'rgba(0,0,0,1)';
  } else {
    dCtx.strokeStyle = stroke.color;
    dCtx.shadowColor = stroke.color;
    dCtx.shadowBlur  = stroke.size * 0.5;
  }
  dCtx.lineWidth      = stroke.size;
  dCtx.lineCap        = 'round';
  dCtx.lineJoin       = 'round';
  dCtx.globalAlpha    = 1;
  dCtx.beginPath();
  dCtx.moveTo(stroke.points[0].x, stroke.points[0].y);
  for (let i = 1; i < stroke.points.length; i++) {
    const p = stroke.points[i];
    if (p.cx != null) {
      dCtx.quadraticCurveTo(p.cx, p.cy, p.x, p.y);
    } else {
      dCtx.lineTo(p.x, p.y);
    }
  }
  dCtx.stroke();
  dCtx.restore();
}

// ── Geometry helper ───────────────────────────────────────────────────
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

// ── Gesture detection ─────────────────────────────────────────────────
function detectGesture(lm) {
  const thumbTip  = lm[4],  indexTip  = lm[8];
  const middleTip = lm[12], ringTip   = lm[16], pinkyTip = lm[20];
  const indexBase = lm[5],  middleBase = lm[9];
  const ringBase  = lm[13], pinkyBase  = lm[17], wrist    = lm[0];

  const pinchDist = dist(thumbTip, indexTip);
  const handSize  = dist(wrist, middleBase);
  const pinching  = pinchDist < handSize * 0.32;

  const indexCurled  = dist(indexTip,  wrist) < dist(indexBase,  wrist) * 1.15;
  const middleCurled = dist(middleTip, wrist) < dist(middleBase, wrist) * 1.15;
  const ringCurled   = dist(ringTip,   wrist) < dist(ringBase,   wrist) * 1.15;
  const pinkyCurled  = dist(pinkyTip,  wrist) < dist(pinkyBase,  wrist) * 1.15;
  const fist         = indexCurled && middleCurled && ringCurled && pinkyCurled;

  if (fist)     return 'FIST';
  if (pinching) return 'PINCH';
  return 'IDLE';
}

function showGesture(g) {
  if (g === gesture) return;
  gesture = g;
  const labels = { PINCH: eraserMode ? '⌫ ERASING' : '✦ DRAWING', FIST: '✦ MOVING', IDLE: '' };
  const colors = { PINCH: eraserMode ? '#fca5a5' : '#a78bfa', FIST: '#fb923c', IDLE: '#fff' };
  gestureEl.textContent = labels[g] || '';
  gestureEl.style.color  = colors[g];
  gestureEl.style.opacity = g !== 'IDLE' ? '1' : '0';
  clearTimeout(gestureTimer);
  if (g !== 'IDLE') {
    gestureTimer = setTimeout(() => { gestureEl.style.opacity = '0'; }, 1200);
  }
}

// ── MediaPipe results callback ────────────────────────────────────────
function onResults(results) {
  const W = overlayCanvas.width;
  const H = overlayCanvas.height;
  oCtx.clearRect(0, 0, W, H);

  if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
    if (isDrawing) finishStroke();
    if (gesture !== 'IDLE') showGesture('IDLE');
    statusEl.textContent = 'Show your hand to the camera';
    smoothX = null; smoothY = null;
    return;
  }

  const lm         = results.multiHandLandmarks[0];
  const newGesture = detectGesture(lm);
  showGesture(newGesture);

  // Brush size: adaptive * slider scale, or just slider
  const wrist      = lm[0];
  const middleBase = lm[9];
  const handSize   = Math.hypot(
    (wrist.x - middleBase.x) * W,
    (wrist.y - middleBase.y) * H
  );
  const sizeScale    = brushSize / 6;
  const computedBrush = adaptiveBrush
    ? Math.max(2, Math.min(40, handSize * 0.085 * sizeScale))
    : brushSize;

  // Raw cursor at pinch midpoint (mirrored X)
  const thumbTip = lm[4], indexTip = lm[8];
  const rawX = (1 - (thumbTip.x + indexTip.x) / 2) * W;
  const rawY = ((thumbTip.y + indexTip.y) / 2) * H;

  // Exponential smoothing
  if (smoothX === null) { smoothX = rawX; smoothY = rawY; }
  else {
    smoothX = smoothX + SMOOTH * (rawX - smoothX);
    smoothY = smoothY + SMOOTH * (rawY - smoothY);
  }
  const cursorX = smoothX;
  const cursorY = smoothY;

  drawHandSkeleton(lm, W, H, newGesture);
  drawCursor(cursorX, cursorY, newGesture, computedBrush);

  // ── PINCH → draw / erase ───────────────────────────────────────────
  if (newGesture === 'PINCH') {
    const strokeSize = eraserMode ? computedBrush * 2.5 : computedBrush;

    if (!isDrawing) {
      isDrawing     = true;
      currentStroke = {
        color:  currentColor,
        size:   strokeSize,
        points: [{ x: cursorX, y: cursorY }],
        eraser: eraserMode
      };
      lastDrawX = cursorX; lastDrawY = cursorY;
      prevDrawX = null;    prevDrawY = null;

      dCtx.save();
      if (eraserMode) {
        dCtx.globalCompositeOperation = 'destination-out';
        dCtx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        dCtx.strokeStyle = currentColor;
        dCtx.shadowColor = currentColor;
        dCtx.shadowBlur  = strokeSize * 0.6;
      }
      dCtx.lineWidth = strokeSize;
      dCtx.lineCap   = 'round';
      dCtx.lineJoin  = 'round';
      dCtx.beginPath();
      dCtx.moveTo(cursorX, cursorY);
      dCtx.restore();
    }

    if (lastDrawX !== null) {
      dCtx.save();
      if (eraserMode) {
        dCtx.globalCompositeOperation = 'destination-out';
        dCtx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        dCtx.strokeStyle = currentColor;
        dCtx.shadowColor = currentColor;
        dCtx.shadowBlur  = strokeSize * 0.5;
      }
      dCtx.lineWidth = strokeSize;
      dCtx.lineCap   = 'round';
      dCtx.lineJoin  = 'round';

      if (prevDrawX !== null) {
        const midX  = (prevDrawX + lastDrawX) / 2;
        const midY  = (prevDrawY + lastDrawY) / 2;
        const midX2 = (lastDrawX + cursorX) / 2;
        const midY2 = (lastDrawY + cursorY) / 2;
        dCtx.beginPath();
        dCtx.moveTo(midX, midY);
        dCtx.quadraticCurveTo(lastDrawX, lastDrawY, midX2, midY2);
        dCtx.stroke();
        currentStroke.points.push({ x: midX2, y: midY2, cx: lastDrawX, cy: lastDrawY });
      } else {
        dCtx.beginPath();
        dCtx.moveTo(lastDrawX, lastDrawY);
        dCtx.lineTo(cursorX, cursorY);
        dCtx.stroke();
        currentStroke.points.push({ x: cursorX, y: cursorY });
      }
      dCtx.restore();
    }
    prevDrawX = lastDrawX; prevDrawY = lastDrawY;
    lastDrawX = cursorX;   lastDrawY = cursorY;
    statusEl.textContent = eraserMode ? 'Erasing… release to stop' : 'Drawing… release pinch to stop';

  // ── FIST → move canvas ─────────────────────────────────────────────
  } else if (newGesture === 'FIST') {
    if (isDrawing) finishStroke();

    if (lastGesture !== 'FIST') {
      moveHandStartX  = cursorX;
      moveHandStartY  = cursorY;
      offscreenCanvas = document.createElement('canvas');
      offscreenCanvas.width  = W;
      offscreenCanvas.height = H;
      offscreenCanvas.getContext('2d').drawImage(drawCanvas, 0, 0);
    }
    const dx = cursorX - moveHandStartX;
    const dy = cursorY - moveHandStartY;
    dCtx.clearRect(0, 0, W, H);
    dCtx.drawImage(offscreenCanvas, dx, dy);
    statusEl.textContent = 'Moving drawing… open hand to release';

  // ── IDLE ───────────────────────────────────────────────────────────
  } else {
    if (isDrawing) finishStroke();

    if (lastGesture === 'FIST' && offscreenCanvas) {
      const dx = cursorX - moveHandStartX;
      const dy = cursorY - moveHandStartY;
      strokes = strokes.map(s => ({
        ...s,
        points: s.points.map(p => ({
          ...p,
          x:  p.x  + dx,
          y:  p.y  + dy,
          cx: p.cx != null ? p.cx + dx : undefined,
          cy: p.cy != null ? p.cy + dy : undefined
        }))
      }));
      offscreenCanvas = null;
    }
    lastDrawX = null; lastDrawY = null;
    prevDrawX = null; prevDrawY = null;
    statusEl.textContent = 'Pinch to draw · Fist to move';
  }

  lastGesture = newGesture;
}

function finishStroke() {
  isDrawing = false;
  if (currentStroke && currentStroke.points.length > 1) {
    strokes.push(currentStroke);
  }
  currentStroke = null;
  lastDrawX = null; lastDrawY = null;
  prevDrawX = null; prevDrawY = null;
}

// ── Cursor rendering ──────────────────────────────────────────────────
function drawCursor(x, y, g, size) {
  const sz     = size || brushSize;
  const colors = { PINCH: eraserMode ? '#fca5a5' : '#a78bfa', FIST: '#fb923c', IDLE: 'rgba(255,255,255,0.5)' };
  const c      = colors[g];

  oCtx.save();
  oCtx.strokeStyle = c;
  oCtx.lineWidth   = 2;

  if (eraserMode && g === 'PINCH') {
    oCtx.setLineDash([3, 3]);
    oCtx.strokeStyle = '#fca5a5';
    oCtx.beginPath();
    oCtx.arc(x, y, sz * 1.3 + 4, 0, Math.PI * 2);
    oCtx.stroke();
  } else {
    oCtx.beginPath();
    oCtx.arc(x, y, g === 'PINCH' ? sz / 2 + 4 : 13, 0, Math.PI * 2);
    oCtx.stroke();
    if (g === 'PINCH') {
      oCtx.fillStyle    = c;
      oCtx.globalAlpha  = 0.3;
      oCtx.beginPath();
      oCtx.arc(x, y, sz / 2, 0, Math.PI * 2);
      oCtx.fill();
    }
  }
  oCtx.restore();
}

// ── Hand skeleton overlay ─────────────────────────────────────────────
function drawHandSkeleton(lm, W, H, g) {
  const connections = [
    [0,1],[1,2],[2,3],[3,4],
    [0,5],[5,6],[6,7],[7,8],
    [5,9],[9,10],[10,11],[11,12],
    [9,13],[13,14],[14,15],[15,16],
    [13,17],[0,17],[17,18],[18,19],[19,20]
  ];
  const mx = i => (1 - lm[i].x) * W;
  const my = i => lm[i].y * H;

  oCtx.save();
  oCtx.strokeStyle = g === 'PINCH'
    ? 'rgba(167,139,250,0.45)'
    : g === 'FIST'
    ? 'rgba(251,146,60,0.45)'
    : 'rgba(255,255,255,0.2)';
  oCtx.lineWidth = 1.5;

  for (const [a, b] of connections) {
    oCtx.beginPath();
    oCtx.moveTo(mx(a), my(a));
    oCtx.lineTo(mx(b), my(b));
    oCtx.stroke();
  }
  for (let i = 0; i < lm.length; i++) {
    oCtx.fillStyle = (i === 4 || i === 8)
      ? (g === 'PINCH' ? '#a78bfa' : 'rgba(255,255,255,0.8)')
      : 'rgba(255,255,255,0.25)';
    oCtx.beginPath();
    oCtx.arc(mx(i), my(i), (i === 4 || i === 8) ? 5 : 3, 0, Math.PI * 2);
    oCtx.fill();
  }
  oCtx.restore();
}

// ── Initialise camera & MediaPipe ────────────────────────────────────
async function init() {
  document.getElementById('loadingText').textContent = 'Requesting camera access…';

  let stream;
  try {
    // Ask for ideal resolution; let the browser/device choose actual size.
    // Do NOT force a fixed width/height that could cause the browser to zoom.
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width:  { ideal: 1280, max: 3840 },
        height: { ideal: 720,  max: 2160 }
      }
    });
    video.srcObject = stream;
    await new Promise(r => { video.onloadedmetadata = r; });
    video.play();
  } catch (e) {
    document.getElementById('loadingText').textContent =
      'Camera access denied. Please allow camera and reload.';
    return;
  }

  document.getElementById('loadingText').textContent = 'Loading MediaPipe Hands…';

  const hands = new Hands({
    locateFile: file => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
  });
  hands.setOptions({
    maxNumHands:          1,
    modelComplexity:      1,
    minDetectionConfidence: 0.7,
    minTrackingConfidence:  0.6
  });
  hands.onResults(onResults);

  // Use the Camera helper — width/height here control the frame fed to
  // MediaPipe, NOT the display zoom. Keep at 1280×720 for performance.
  const camera = new Camera(video, {
    onFrame: async () => { await hands.send({ image: video }); },
    width:   1280,
    height:  720
  });

  camera.start()
    .then(() => {
      loading.style.display = 'none';
      container.classList.add('visible');
      statusEl.textContent = 'Pinch to draw · Fist to move';
    })
    .catch(e => {
      document.getElementById('loadingText').textContent =
        'Failed to start camera: ' + e.message;
    });
}
