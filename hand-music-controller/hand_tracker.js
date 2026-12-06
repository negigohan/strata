// 実カメラトラッカー: MediaPipe Tasks Vision Hand Landmarker。
// GPU デリゲートがハング/失敗する環境（Edge 含む）では CPU へフォールバックする。
import { HandLandmarker, FilesetResolver } from
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs";

const INIT_TIMEOUT_MS = 15000;

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error(`${label}が${Math.round(ms / 1000)}秒で完了せずタイムアウト`)),
      ms
    );
    promise.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); }
    );
  });
}

function createLandmarker(vision, delegate) {
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: "assets/models/hand_landmarker.task", delegate },
    runningMode: "VIDEO",
    numHands: 2,
  });
}

export async function createRealTracker(videoEl) {
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm"
  );
  let landmarker = null;
  let fallbackReason = null;
  try {
    landmarker = await withTimeout(createLandmarker(vision, "GPU"), INIT_TIMEOUT_MS, "GPU初期化");
  } catch (e) {
    fallbackReason = e && e.message ? e.message : String(e);
    landmarker = await withTimeout(createLandmarker(vision, "CPU"), INIT_TIMEOUT_MS, "CPU初期化");
  }
  let lastTs = -1;
  const tracker = {
    mode: "camera",
    fallbackReason,
    lastErr: null,
    detect(tsMs) {
      if (tsMs <= lastTs) return null;
      lastTs = tsMs;
      let res;
      try {
        // runningMode VIDEO の正しいAPI: detectForVideo(videoFrame, timestampMs)（vision.d.tsで確認）
        res = landmarker.detectForVideo(videoEl, tsMs);
      } catch (e) {
        // 映像読み込み待ち等でフレームが読めない場合は次フレームを待つ
        tracker.lastErr = e && e.message ? e.message : String(e);
        return null;
      }
      tracker.lastErr = null;
      const hands = [];
      for (let i = 0; i < res.landmarks.length; i++) {
        const lm = res.landmarks[i].map((p) => ({ x: 1 - p.x, y: p.y, z: p.z }));
        const label = res.handedness[i][0].label;
        // 前面カメラの未反転フレームでは label が反転するので補正する
        hands.push({ side: label === "Right" ? "left" : "right", landmarks: lm });
      }
      return hands;
    },
  };
  return tracker;
}
