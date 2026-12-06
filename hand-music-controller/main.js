import { createMockTracker } from "./mock_tracker.js?fix15b";
import { GestureEngine, PARAMS } from "./gestures.js?fix15b";
import { drawScene } from "./draw.js?fix15b";
import { AudioEngine } from "./audio_engine.js?fix15b";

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
    const sign = palm === "up" ? 1 : -1;
    if (side === "right") {
      state.bpm = Math.min(PARAMS.bpmMax, Math.max(PARAMS.bpmMin, state.bpm + sign * PARAMS.bpmStep));
      audio.setBpm(state.bpm);
      pushEffect(`${sign > 0 ? "+" : "−"}${PARAMS.bpmStep} BPM`, handPos(side));
    } else {
      state.volume = Math.min(PARAMS.volMax, Math.max(PARAMS.volMin, state.volume + sign * PARAMS.volStep));
      audio.setVolume(state.volume);
      pushEffect(`${sign > 0 ? "+" : "−"}${Math.round(PARAMS.volStep * 100)}%`, handPos(side));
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
let tracker = null;
let loopRunning = false;
const mock = new URLSearchParams(window.location.search).get("mock") === "1";
let debugMode = new URLSearchParams(window.location.search).get("debug") === "1";
let cameraVideo = null;

function sizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

function startLoop() {
  if (!loopRunning) {
    loopRunning = true;
    requestAnimationFrame(loop);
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
    if (k === "q") tracker.triggerGesture("right", "up");
    if (k === "w") tracker.triggerGesture("right", "down");
    if (k === "a") tracker.triggerGesture("left", "up");
    if (k === "s") tracker.triggerGesture("left", "down");
    if (k === "d") tracker.setBothPalm("camera");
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
    video: { width: 640, height: 480, facingMode: "user" },
  });
  video.srcObject = stream;
  await video.play();
  hud.warn.textContent = "MediaPipe 初期化中…（WASM・モデル読込）";
  const { createRealTracker } = await import("./hand_tracker.js");
  tracker = await createRealTracker(video);
  if (tracker.fallbackReason) {
    hud.warn.textContent = "GPU初期化に使えないためCPUへフォールバック: " + tracker.fallbackReason;
  }
  startLoop();
}

async function loop() {
  const ts = performance.now();
  const hands = tracker.detect(ts);
  // 検出空のフレームは幽霊手（旧 landmark）を残さない。未検出判定と開始/停止のstale発火を防ぐ。
  lastHands = hands && hands.length > 0 ? hands : [];
  engine.process(lastHands, ts);

  drawScene(ctx, canvas.width, canvas.height, lastHands, state.effects, ts, !debugMode);
  state.effects = state.effects.filter((e) => ts - e.born < 1500);

  hud.bpm.textContent = Math.round(state.bpm);
  hud.vol.textContent = Math.round(state.volume * 100);
  hud.state.textContent = state.playing ? "再生中" : "停止中";
  const l = engine.handDebug("left"), r = engine.handDebug("right");
  hud.hands.textContent = `左手: ${labelFor(l)} / 右手: ${labelFor(r)}`;
  hud.warn.textContent =
    (l.undetected ? "左手 未検出 " : "") + (r.undetected ? "右手 未検出" : "");
  debugEl.textContent =
    `mock: ${tracker.mode} debug=${debugMode} fix15b\n左 phase=${l.phase} orient=${l.orientation} camera=${l.camera} fist=${l.fist}\n右 phase=${r.phase} orient=${r.orientation} camera=${r.camera} fist=${r.fist}\n右 baseY=${engine.states.right.baseY?.toFixed(3)} smoothY=${engine.states.right.smoothY?.toFixed(3)} peak=${engine.states.right.peakY?.toFixed(3)} outDir=${engine.states.right.outDir}\nBPM=${state.bpm} VOL=${Math.round(state.volume * 100)}%` +
    `\nraw=${hands ? hands.length : 0} detErr=${tracker.lastErr || ""}` +
    (tracker.fallbackReason ? `\nCPUフォールバック: ${tracker.fallbackReason}` : "");

  requestAnimationFrame(loop);
}

function labelFor(d) {
  if (d.undetected) return "未検出";
  if (d.fist) return "こぶし";
  if (d.camera) return "掌→カメラ";
  if (d.orientation === "up") return "掌上";
  if (d.orientation === "down") return "掌下";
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
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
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
