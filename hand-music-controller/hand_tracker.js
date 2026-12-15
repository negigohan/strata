// 実カメラトラッカー: MediaPipe Tasks Vision Hand Landmarker。
// GPU デリゲートがハング/失敗する環境（Edge 含む）では CPU へフォールバックする。

import { HandLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs";

const INIT_TIMEOUT_MS = 15000;

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error(`${label}が${Math.round(ms / 1000)}秒で完了せずタイムアウト`)),
      ms,
    );
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

function createLandmarker(vision, delegate) {
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: "assets/models/hand_landmarker.task", delegate },
    runningMode: "VIDEO",
    numHands: 2,
    // 激しい動きで一瞬検出が途切れにくいよう、既定より少し緩める。
    minHandDetectionConfidence: 0.35,
    minHandPresenceConfidence: 0.35,
    minTrackingConfidence: 0.35,
  });
}

export async function createRealTracker(videoEl) {
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm",
  );

  let landmarker = null;
  let fallbackReason = null;
  let delegate = "GPU";

  try {
    landmarker = await withTimeout(createLandmarker(vision, "GPU"), INIT_TIMEOUT_MS, "GPU初期化");
  } catch (e) {
    fallbackReason = e && e.message ? e.message : String(e);
    delegate = "CPU";
    landmarker = await withTimeout(createLandmarker(vision, "CPU"), INIT_TIMEOUT_MS, "CPU初期化");
  }

  let lastTs = -1;

  const tracker = {
    mode: "camera",
    delegate,
    fallbackReason,
    lastErr: null,

    detect(tsMs) {
      if (tsMs <= lastTs) return null;
      lastTs = tsMs;

      let res;
      try {
        // runningMode VIDEO の正しいAPI: detectForVideo(videoFrame, timestampMs)
        res = landmarker.detectForVideo(videoEl, tsMs);
      } catch (e) {
        tracker.lastErr = e && e.message ? e.message : String(e);
        return null;
      }

      tracker.lastErr = null;
      const hands = [];

      for (let i = 0; i < res.landmarks.length; i++) {
        // 鏡像空間: x を反転し、奥行 z も反転（「画面へ指す」＝「画面奥へ指す」表示）
        const lm = res.landmarks[i].map((p) => ({ x: 1 - p.x, y: p.y, z: -p.z }));
        // 拳判定は向きに依存しないよう、実寸に近い3D座標も保持する。
        const worldLandmarks = res.worldLandmarks?.[i]?.map((p) => ({ x: p.x, y: p.y, z: p.z }));
        hands.push({ landmarks: lm, worldLandmarks, label: res.handedness[i][0].label });
      }

      if (hands.length === 2) {
        // 2手時はミラー空間の x 順で左右を確定（x大＝画面右＝自分の右手）。
        // MediaPipe の利き手ラベルは2手時に同一ラベルを出す既知挙動を使わない。
        const [a, b] =
          hands[0].landmarks[0].x <= hands[1].landmarks[0].x
            ? [hands[0], hands[1]]
            : [hands[1], hands[0]];
        a.side = "left";
        b.side = "right";
      } else {
        // 単手時のみ handedness ラベル＋反転補正（未ミラー流の前面カメラ）
        for (const h of hands) h.side = h.label === "Right" ? "left" : "right";
      }

      return hands;
    },
  };

  return tracker;
}
