import { createMockTracker } from "./mock_tracker.js?fix23";
import { GestureEngine, PARAMS } from "./gestures.js?fix23";
import { drawScene } from "./draw.js?fix23";
import { AudioEngine } from "./audio_engine.js?fix23";

const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");

const hud = {
  bpm: document.getElementById("bpm"),
  vol: document.getElementById("vol"),
  state: document.getElementById("state"),
  hands: document.getElementById("hands"),
  warn: document.getElementById("warn"),
};

const debugEl = document.getElementById("debug");

const state = {
  bpm: PARAMS.bpmInit ?? 120,
  volume: 0.8,
  playing: false,
  effects: [],
};

const audio = new AudioEngine();

const engine = new GestureEngine({
  onStep(side, palm) {
    if (!state.playing) return; // 停止中はテンポ・音量を変えない
    const sign = palm === "front" ? 1 : -1;
    if (side === "right") {
      state.bpm = Math.min(PARAMS.bpmMax, Math.max(PARAMS.bpmMin, state.bpm + sign * PARAMS.bpmStep));
      audio.setBpm(state.bpm);
      pushEffect(`${sign > 0 ? "+" : "−"} ${PARAMS.bpmStep} BPM`, handPos(side));
    } else {
      state.volume = Math.min(PARAMS.volMax, Math.max(PARAMS.volMin, state.volume + sign * PARAMS.volStep));
      audio.setVolume(state.volume);
      pushEffect(`${sign > 0 ? "+" : "−"} ${Math.round(PARAMS.volStep * 100)}%`, handPos(side));
    }
  },
  onStart() {
    if (!state.playing) {
      state.playing = true;
      audio.start();
    }
  },
  onStop() {
    if (state.playing) {
      state.playing = false;
      audio.stop();
    }
  },
});

function handPos(side) {
  const p = lastHands.find((h) => h.side === side);
  return p ? { x: p.landmarks[0].x, y: p.landmarks[0].y } : { x: 0.5, y: 0.5 };
}

function pushEffect(text, pos) {
  state.effects.push({ text, x: pos.x, y: pos.y, born: performance.now(), sign: text.startsWith("+") ? 1 : -1 });
  if (state.effects.length > 20) state.effects.shift();
}

let lastHands = [];
// 描画専用の保持。激しい動きで検出が一瞬途切れてもアニメーションを消さない。
// ジェスチャー判定には使わないので、開始・停止が古い手で発火することはない。
const DRAW_HOLD_MS = 180;
const drawHold = { left: null, right: null };
let tracker = null;
let loopRunning = false;

const mock = new URLSearchParams(window.location.search).get("mock") === "1";
let debugMode = new URLSearchParams(window.location.search).get("debug") === "1";
let cameraVideo = null;
let cameraSettings = null;

// 遅延計測。表示は間引くが、計測自体は毎フレーム行う。
const perf = {
  lastFrameTs: 0,
  frameMs: 0,
  detectMs: 0,
  detectMaxMs: 0,
  processMs: 0,
  drawMs: 0,
  loopMs: 0,
  cameraFps: 0,
  lastPresentedFrames: 0,
  lastMediaTime: 0,
  lastHudTs: 0,
};

function ema(prev, value, alpha = 0.12) {
  return prev === 0 ? value : prev + (value - prev) * alpha;
}

function sizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

function scheduleNextFrame() {
  // 実カメラでは新しい映像フレームが提示されたタイミングで回す。
  // 同じフレームの再検出を避け、処理が遅れた場合は古いフレームを溜めない。
  if (
    cameraVideo &&
    tracker &&
    tracker.mode === "camera" &&
    typeof cameraVideo.requestVideoFrameCallback === "function"
  ) {
    cameraVideo.requestVideoFrameCallback(loop);
  } else {
    requestAnimationFrame(loop);
  }
}

function startLoop() {
  if (!loopRunning) {
    loopRunning = true;
    scheduleNextFrame();
  }
}

// デバッグ表示: カメラ映像を全面ミラーの背景としてキャンバス下に置く。
function applyDebugView() {
  if (!cameraVideo) return;
  if (debugMode) {
    cameraVideo.style.display = "block";
    cameraVideo.style.position = "absolute";
    cameraVideo.style.inset = "0";
    cameraVideo.style.width = "100%";
    cameraVideo.style.height = "100%";
    cameraVideo.style.objectFit = "cover";
    cameraVideo.style.transform = "scaleX(-1)";
    cameraVideo.style.zIndex = "1";
    canvas.style.zIndex = "2";
  } else {
    cameraVideo.style.display = "none";
  }
}

function startMock() {
  sizeCanvas();
  tracker = createMockTracker();
  window.addEventListener("keydown", (ev) => {
    const k = ev.key.toLowerCase();
    if (k === "q") tracker.triggerGesture("right", "front");
    if (k === "w") tracker.triggerGesture("right", "back");
    if (k === "a") tracker.triggerGesture("left", "front");
    if (k === "s") tracker.triggerGesture("left", "back");
    if (k === "d") tracker.setBothPalm("front");
    if (k === "f") tracker.setBothFist(true);
    if (k === "g") tracker.setBothFist(false);

    // 検証用: p でキャンバススナップショットをダウンロード（肉付き描画の確認）
    if (k === "p") {
      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = "mock_shot.png";
      a.click();
    }
  });
  startLoop();
}

// ユーザのクリック時にカメラを要求してトラッカーを作る（失敗時は再試行可能）。
async function startCameraTracker() {
  sizeCanvas();
  const video = document.createElement("video");
  video.setAttribute("playsinline", "true");
  video.style.display = "none";
  document.body.appendChild(video);
  cameraVideo = video;
  applyDebugView();

  hud.warn.textContent = "カメラ起動中…";
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 60, max: 60 },
      facingMode: "user",
    },
    audio: false,
  });

  const track = stream.getVideoTracks()[0];
  cameraSettings = track && typeof track.getSettings === "function" ? track.getSettings() : null;

  video.srcObject = stream;
  await video.play();

  hud.warn.textContent = "MediaPipe 初期化中…（WASM・モデル読込）";
  const { createRealTracker } = await import("./hand_tracker.js?fix23");
  tracker = await createRealTracker(video);

  if (tracker.fallbackReason) {
    hud.warn.textContent = "GPU初期化に使えないためCPUへフォールバック: " + tracker.fallbackReason;
  }

  startLoop();
}

function updateCameraFps(metadata) {
  if (!metadata || !Number.isFinite(metadata.presentedFrames) || !Number.isFinite(metadata.mediaTime)) return;
  const frames = metadata.presentedFrames - perf.lastPresentedFrames;
  const seconds = metadata.mediaTime - perf.lastMediaTime;
  if (perf.lastPresentedFrames > 0 && frames > 0 && seconds > 0) {
    perf.cameraFps = ema(perf.cameraFps, frames / seconds, 0.2);
  }
  perf.lastPresentedFrames = metadata.presentedFrames;
  perf.lastMediaTime = metadata.mediaTime;
}

function handsForDraw(hands, ts) {
  const seen = new Set();
  const out = [];
  for (const hand of hands) {
    seen.add(hand.side);
    const prev = drawHold[hand.side];
    let vx = 0;
    let vy = 0;
    if (prev && ts > prev.ts && ts - prev.ts <= DRAW_HOLD_MS) {
      const dt = (ts - prev.ts) / 1000;
      vx = (hand.landmarks[0].x - prev.hand.landmarks[0].x) / dt;
      vy = (hand.landmarks[0].y - prev.hand.landmarks[0].y) / dt;
    }
    drawHold[hand.side] = { hand, ts, vx, vy };
    out.push(hand);
  }
  for (const side of ["left", "right"]) {
    if (seen.has(side)) continue;
    const held = drawHold[side];
    if (!held || ts - held.ts > DRAW_HOLD_MS) continue;
    const dt = (ts - held.ts) / 1000;
    const dx = Math.max(-0.08, Math.min(0.08, held.vx * dt));
    const dy = Math.max(-0.08, Math.min(0.08, held.vy * dt));
    out.push({
      ...held.hand,
      stale: true,
      landmarks: held.hand.landmarks.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
    });
  }
  return out;
}

function loop(ts, metadata) {
  // 次フレームの通知を先に登録する。同期処理中はコールバックが走らないため、
  // 処理が長引いた場合は最新フレームで再開する。
  scheduleNextFrame();

  const loopStart = performance.now();
  const frameTs = Number.isFinite(ts) ? ts : loopStart;
  if (perf.lastFrameTs > 0) {
    perf.frameMs = ema(perf.frameMs, frameTs - perf.lastFrameTs);
  }
  perf.lastFrameTs = frameTs;
  updateCameraFps(metadata);

  const detectStart = performance.now();
  const hands = tracker.detect(frameTs);
  const detectMs = performance.now() - detectStart;
  perf.detectMs = ema(perf.detectMs, detectMs);
  perf.detectMaxMs = Math.max(perf.detectMaxMs * 0.98, detectMs);

  // 判定には今フレームの検出だけを使う。検出空で開始・停止がstale発火しない。
  lastHands = hands && hands.length > 0 ? hands : [];

  const processStart = performance.now();
  engine.process(lastHands, frameTs);
  perf.processMs = ema(perf.processMs, performance.now() - processStart);

  const drawStart = performance.now();
  drawScene(ctx, canvas.width, canvas.height, handsForDraw(lastHands, frameTs), state.effects, frameTs, !debugMode);
  perf.drawMs = ema(perf.drawMs, performance.now() - drawStart);

  state.effects = state.effects.filter((e) => frameTs - e.born < 1500);
  perf.loopMs = ema(perf.loopMs, performance.now() - loopStart);

  // HUDとデバッグ文字列は毎フレーム更新しない。描画を優先し、表示は約5回/秒に間引く。
  if (frameTs - perf.lastHudTs >= 200) {
    perf.lastHudTs = frameTs;
    updateHud(hands);
  }
}

function fmt(v, digits = 1) {
  return Number.isFinite(v) && v > 0 ? v.toFixed(digits) : "-";
}

function updateHud(hands) {
  hud.bpm.textContent = Math.round(state.bpm);
  hud.vol.textContent = Math.round(state.volume * 100);
  hud.state.textContent = state.playing ? "再生中" : "停止中";

  const l = engine.handDebug("left");
  const r = engine.handDebug("right");
  hud.hands.textContent = `左手: ${labelFor(l)} / 右手: ${labelFor(r)}`;
  hud.warn.textContent =
    (l.undetected ? "左手 未検出 " : "") + (r.undetected ? "右手 未検出" : "");

  const camW = cameraSettings?.width ?? cameraVideo?.videoWidth ?? 0;
  const camH = cameraSettings?.height ?? cameraVideo?.videoHeight ?? 0;
  const camFps = perf.cameraFps || cameraSettings?.frameRate || 0;
  const delegate = tracker.delegate ?? (tracker.fallbackReason ? "CPU" : "-");

  debugEl.textContent =
    `mock: ${tracker.mode} debug=${debugMode} fix23\n` +
    `左 phase=${l.phase} orient=${l.orientation} fist=${l.fist} ext=${fmt(l.fistMetrics?.extension, 2)} tip=${fmt(l.fistMetrics?.fingertipPalm, 2)} spr=${fmt(l.fistMetrics?.fingertipSpread, 2)} thu=${fmt(l.fistMetrics?.thumbTuck, 2)}\n` +
    `右 phase=${r.phase} orient=${r.orientation} fist=${r.fist} ext=${fmt(r.fistMetrics?.extension, 2)} tip=${fmt(r.fistMetrics?.fingertipPalm, 2)} spr=${fmt(r.fistMetrics?.fingertipSpread, 2)} thu=${fmt(r.fistMetrics?.thumbTuck, 2)}\n` +
    `右 baseY=${engine.states.right.baseY?.toFixed(3)} smoothY=${engine.states.right.smoothY?.toFixed(3)} ` +
    `peak=${engine.states.right.peakY?.toFixed(3)} outDir=${engine.states.right.outDir}\n` +
    `BPM=${state.bpm} VOL=${Math.round(state.volume * 100)}%\n` +
    `perf cam=${camW}x${camH}@${fmt(camFps, 0)}fps delegate=${delegate} ` +
    `frame=${fmt(perf.frameMs)}ms detect=${fmt(perf.detectMs)}/${fmt(perf.detectMaxMs)}ms ` +
    `process=${fmt(perf.processMs, 2)}ms draw=${fmt(perf.drawMs, 2)}ms loop=${fmt(perf.loopMs)}ms` +
    `\nraw=${hands ? hands.length : 0} detErr=${tracker.lastErr || ""}` +
    (tracker.fallbackReason ? `\nCPUフォールバック: ${tracker.fallbackReason}` : "");
}

function labelFor(d) {
  if (d.undetected) return "未検出";
  if (d.fist) return "拳";
  if (d.orientation === "front") return "表";
  if (d.orientation === "back") return "裏";
  return "判別不能";
}

document.getElementById("resetBtn").addEventListener("click", () => {
  state.bpm = 120;
  state.volume = 0.8;
  audio.setBpm(state.bpm);
  audio.setVolume(state.volume);
});

// AudioContext とカメラはユーザのクリック後に起動する（ブラウザ制約）。
// 失敗しても tracker・audio は未初期化のまま残り、次のクリックで再試行できる。
async function initOnUserGesture() {
  if (location.protocol === "file:") {
    hud.warn.textContent =
      "file:// ではカメラとMediaPipeが使えません。python -m http.server 8765 を起動し http://localhost:8765/index.html を開いてください";
    return;
  }

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    hud.warn.textContent = "このページではカメラAPIが使えません（http://localhost で開いてください）";
    return;
  }

  if (!audio.ready) {
    try {
      await audio.init();
      audio.setBpm(state.bpm);
      audio.setVolume(state.volume);
    } catch (e) {
      hud.warn.textContent = "音声初期化エラー: " + e.message + "（再度クリックで再試行）";
      console.error(e);
      return;
    }
  }

  if (!tracker) {
    try {
      await startCameraTracker();
      hud.warn.textContent = "";
    } catch (e) {
      const n = e && e.name ? e.name : "Error";
      const msg =
        n === "NotAllowedError"
          ? "カメラ権限が拒否されました。アドレスバーのサイト設定でカメラを「許可」にし、再度クリックしてください"
          : n === "NotFoundError" || n === "OverconstrainedError"
            ? "使用できるカメラが見つかりません（接続とカメラ設定を確認して再度クリック）"
            : n === "NotReadableError"
              ? "カメラが他のアプリで使用中です。他のアプリを閉じて再度クリックしてください"
              : "カメラ初期化エラー: " + n + " " + (e.message || "") + "（再度クリックで再試行）";
      hud.warn.textContent = msg;
      console.error(e);
    }
  }
}

if (mock) {
  startMock();
} else {
  hud.state.textContent = "停止中（ページをクリックしてカメラと音声を開始）";
  window.addEventListener("click", () => initOnUserGesture());
  window.addEventListener("keydown", (ev) => {
    if (ev.key.toLowerCase() === "v" && tracker && tracker.mode === "camera") {
      debugMode = !debugMode;
      applyDebugView();
    }
  });
}
