// 実カメラトラッカー: MediaPipe Tasks Vision Hand Landmarker (GPU)。
import { HandLandmarker, FilesetResolver } from
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs";

export async function createRealTracker(videoEl) {
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm"
  );
  const landmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: "assets/models/hand_landmarker.task", delegate: "GPU" },
    runningMode: "VIDEO",
    numHands: 2,
  });
  let lastTs = -1;
  return {
    mode: "camera",
    detect(tsMs) {
      if (tsMs <= lastTs) return null;
      lastTs = tsMs;
      const res = landmarker.detectInVideo(videoEl, tsMs);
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
}
