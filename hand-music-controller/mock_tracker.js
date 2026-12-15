// mock トラッカー: カメラなしで手の landmarks をミラー空間で合成する（検証用）。
// 鏡像空間（x→1−x, z→−z 相当）で直接合成するので、実カメラの判定規約と同一に検証できる。
// palm: 'front'（表）| 'back'（裏）。curl: 0(開掌)〜1(拳)。
// 手は右手モデル（ミラー空間で x大=自分の右手のレイアウト）から左右を作る。
// [x, L, z, t]: x=指列位置(右手レイアウト), L=指方向距離, z=母指/指の掌側張出し, t=MCP→指先の進行率
const CANON = [
  [0.00, 0.00, -0.02, 0],    // 0 wrist
  [-0.20, 0.12, 0.02, 0],    // 1 thumb cmc
  [-0.30, 0.24, 0.05, 0.60], // 2
  [-0.38, 0.32, 0.08, 0.80], // 3
  [-0.44, 0.40, 0.11, 1.00], // 4 thumb tip
  [-0.32, 0.62, 0.00, 0],    // 5 index mcp
  [-0.34, 0.80, 0.01, 0.375],// 6
  [-0.36, 0.94, 0.02, 0.667],// 7
  [-0.38, 1.10, 0.03, 1.00], // 8 index tip
  [-0.10, 0.64, 0.00, 0],    // 9 middle mcp
  [-0.11, 0.84, 0.01, 0.385],// 10
  [-0.12, 1.00, 0.02, 0.692],// 11
  [-0.13, 1.16, 0.03, 1.00], // 12 middle tip
  [0.12, 0.62, 0.00, 0],     // 13 ring mcp
  [0.13, 0.80, 0.01, 0.375], // 14
  [0.14, 0.94, 0.02, 0.667], // 15
  [0.15, 1.08, 0.03, 1.00],  // 16 ring tip
  [0.34, 0.58, 0.00, 0],     // 17 pinky mcp
  [0.36, 0.74, 0.01, 0.381], // 18
  [0.38, 0.88, 0.02, 0.714], // 19
  [0.40, 1.00, 0.03, 1.00],  // 20 pinky tip
];
// 各列の MCP（L_mcp）: 母指列は wrist が基点
const MCP_L = [0, 0, 0, 0, 0, 0.62, 0.62, 0.62, 0.62,
  0.64, 0.64, 0.64, 0.64, 0.62, 0.62, 0.62, 0.62,
  0.58, 0.58, 0.58, 0.58];

// ポーズ: 指方向 f と掌法線 p（ミラー空間, y は下, z 正 = 撮影者側）
const POSES = {
  front: { f: [0, -1, 0], p: [0, 0, -1] }, // 表: 親指がその手の左右と同じ側
  back: { f: [0, -1, 0], p: [0, 0, 1] },   // 裏: 親指がその手の左右と反対側
};

// CANON は親指が x 負側。表・裏と左右で x 配置を反転し、親指位置を判定条件に合わせる。
export function makeSkeleton(hand, scale) {
  const sideSign = hand.side === "left" ? -1 : 1;
  const faceSign = hand.palm === "front" ? -1 : 1;
  const sx = sideSign * faceSign;
  const pose = POSES[hand.palm] || POSES.front;
  const [fx, fy, fz] = pose.f;
  const [px, py, pz] = pose.p;
  const tf = 1 - hand.curl; // 1=開掌, 0=こぶし
  const pts = new Array(21);
  for (let i = 0; i < 21; i++) {
    const [x, L, z, t] = CANON[i];
    const Lm = MCP_L[i];
    const fold = Math.pow(tf, t); // 指先ほどたたまれる
    const along = Lm + (L - Lm) * fold;
    const palmOff = (L - Lm) * (1 - fold) * 0.3; // たたまれた分は掌側へ寄る
    const xEff = x * (0.1 + 0.9 * fold); // こぶしでは指先が掌中心へ収束
    const zEff = z + palmOff;
    pts[i] = {
      x: hand.x + sx * xEff * scale,
      y: hand.y + (along * fy + zEff * py) * scale,
      z: (along * fz + zEff * pz) * scale,
    };
  }
  return pts;
}

export function createMockTracker() {
  const hands = {
    left: { side: "left", x: 0.30, y: 0.55, palm: "front", curl: 0.2 },
    right: { side: "right", x: 0.70, y: 0.55, palm: "front", curl: 0.2 },
  };
  const scale = 0.10;
  let anim = null;

  return {
    mode: "mock",
    detect(tsMs) {
      if (anim) {
        if (anim.t0 === null) anim.t0 = tsMs;
        const p = (tsMs - anim.t0) / anim.duration;
        if (p >= 1) {
          hands[anim.side].y = anim.startY;
          anim = null;
        } else {
          const half = p < 0.5 ? p / 0.5 : 1 - (p - 0.5) / 0.5;
          hands[anim.side].y = anim.startY - anim.amplitude * half;
        }
      }
      return [
        { side: "left", landmarks: makeSkeleton(hands.left, scale) },
        { side: "right", landmarks: makeSkeleton(hands.right, scale) },
      ];
    },
    triggerGesture(side, palm) {
      hands[side].palm = palm;
      anim = { side, startY: hands[side].y, amplitude: 0.09, duration: 600, t0: null };
    },
    setBothPalm(palm) {
      hands.left.palm = palm;
      hands.right.palm = palm;
    },
    setBothFist(fist) {
      hands.left.curl = fist ? 0.97 : 0.2;
      hands.right.curl = fist ? 0.97 : 0.2;
    },
  };
}
