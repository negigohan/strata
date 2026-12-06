import { createMockTracker } from "./mock_tracker.js";
import { GestureEngine, PARAMS } from "./gestures.js";
import { drawScene } from "./draw.js";
import { AudioEngine } from "./audio_engine.js";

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

async function init() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const mock = new URLSearchParams(window.location.search).get("mock") === "1";
  if (mock) {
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
    });
  } else {
    const video = document.createElement("video");
    video.setAttribute("playsinline", "true");
    video.style.display = "none";
    document.body.appendChild(video);
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: "user" },
    });
    video.srcObject = stream;
    await video.play();
    const { createRealTracker } = await import("./hand_tracker.js");
    tracker = await createRealTracker(video);
  }
  requestAnimationFrame(loop);
}

async function loop() {
  const ts = performance.now();
  const hands = tracker.detect(ts);
  if (hands && hands.length > 0) lastHands = hands;
  engine.process(lastHands, ts);

  drawScene(ctx, canvas.width, canvas.height, lastHands, state.effects, ts);
  state.effects = state.effects.filter((e) => ts - e.born < 1500);

  hud.bpm.textContent = Math.round(state.bpm);
  hud.vol.textContent = Math.round(state.volume * 100);
  hud.state.textContent = state.playing ? "再生中" : "停止中";
  const l = engine.handDebug("left"), r = engine.handDebug("right");
  hud.hands.textContent = `左手: ${labelFor(l)} / 右手: ${labelFor(r)}`;
  hud.warn.textContent =
    (l.undetected ? "左手 未検出 " : "") + (r.undetected ? "右手 未検出" : "");
  debugEl.textContent =
    `mock: ${tracker.mode}\n左 phase=${l.phase} orient=${l.orientation} camera=${l.camera} fist=${l.fist}\n右 phase=${r.phase} orient=${r.orientation} camera=${r.camera} fist=${r.fist}\nBPM=${state.bpm} VOL=${Math.round(state.volume * 100)}%`;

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

// AudioContext はユーザ操作後に起動する（ブラウザ制約）
window.addEventListener("click", async () => {
  if (!audio.ready) {
    await audio.init();
    audio.setBpm(state.bpm);
    audio.setVolume(state.volume);
  }
});

init().catch((err) => {
  hud.warn.textContent = "初期化エラー: " + err.message;
  console.error(err);
});
