// mock トラッカー: カメラなしで手の landmarks を合成する（検証用）。
// palm: 'up' | 'down' | 'camera'。curl: 0(開掌)〜1(こぶし)。
const CANON = [
  [0.00, 0.00],   // 0 wrist
  [-0.20, -0.18], // 1 thumb cmc
  [-0.34, -0.30], // 2
  [-0.44, -0.42], // 3
  [-0.56, -0.56], // 4 thumb tip
  [-0.32, -0.62], // 5 index mcp
  [-0.36, -0.80], // 6
  [-0.38, -0.94], // 7
  [-0.40, -1.10], // 8 index tip
  [-0.10, -0.64], // 9 middle mcp
  [-0.11, -0.84], // 10
  [-0.12, -1.00], // 11
  [-0.13, -1.16], // 12 middle tip
  [0.12, -0.62],  // 13 ring mcp
  [0.13, -0.80],  // 14
  [0.14, -0.94],  // 15
  [0.15, -1.08],  // 16 ring tip
  [0.34, -0.58],  // 17 pinky mcp
  [0.36, -0.74],  // 18
  [0.38, -0.88],  // 19
  [0.40, -1.00],  // 20 pinky tip
];

const DIR = { up: [1, 0], down: [-1, 0], camera: [0, -1] };
// 期望する掌法線（画像座標: y は下、z はカメラ方向が負）
const NORMAL = { up: [0, -0.83, -0.55], down: [0, 0.83, -0.55], camera: [0, 0, -1] };

function palmNormalOf(pts) {
  const v1 = { x: pts[9].x - pts[0].x, y: pts[9].y - pts[0].y, z: pts[9].z - pts[0].z };
  const v2 = { x: pts[13].x - pts[5].x, y: pts[13].y - pts[5].y, z: pts[13].z - pts[5].z };
  const n = {
    x: v1.y * v2.z - v1.z * v2.y,
    y: v1.z * v2.x - v1.x * v2.z,
    z: v1.x * v2.y - v1.y * v2.x,
  };
  const l = Math.hypot(n.x, n.y, n.z) || 1;
  return { x: n.x / l, y: n.y / l, z: n.z / l };
}

function makeSkeleton(hand, scale) {
  const [dx, dy] = DIR[hand.palm] || DIR.camera;
  // rotation R: R*(0,-1) = (dx,dy) → R = [[-dy,-dx],[dx,-dy]]
  const rotX = (x, y) => -dy * x - dx * y;
  const rotY = (x, y) => dx * x - dy * y;
  const curl = hand.curl;
  const CHAINS = [[0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20], [0, 1, 2, 3, 4]];
  const pts = new Array(21);
  for (const chain of CHAINS) {
    const mcp = CANON[chain[1]];
    for (const idx of chain) {
      const [x, y] = CANON[idx];
      const k = idx === 0 ? 1 : 1 - curl * 0.85; // 指は MCP 方向へ縮む
      const fx = mcp[0] + (x - mcp[0]) * k;
      const fy = mcp[1] + (y - mcp[1]) * k;
      pts[idx] = { x: rotX(fx, fy) * scale, y: rotY(fx, fy) * scale, z: 0 };
    }
  }
  const desired = NORMAL[hand.palm] || NORMAL.camera;
  const assignZ = () => {
    const wx = pts[0].x, wy = pts[0].y;
    for (const p of pts) {
      p.z = -((p.x - wx) * desired[0] + (p.y - wy) * desired[1]) / desired[2];
    }
  };
  assignZ();
  const n = palmNormalOf(pts);
  const dot = n.x * desired[0] + n.y * desired[1] + n.z * desired[2];
  if (dot < 0) {
    // レイアウトを左右反転して法線の向きを合わせる
    const wx = pts[0].x, wy = pts[0].y;
    for (const p of pts) p.x = wx - (p.x - wx);
    assignZ();
  }
  for (const p of pts) {
    p.x += hand.x;
    p.y += hand.y;
  }
  return pts;
}

export function createMockTracker() {
  const hands = {
    left: { x: 0.30, y: 0.55, palm: "camera", curl: 0.2 },
    right: { x: 0.70, y: 0.55, palm: "camera", curl: 0.2 },
  };
  const scale = 0.10;
  let anim = null;
  let lastTs = 0;

  return {
    mode: "mock",
    detect(tsMs) {
      lastTs = tsMs;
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
      anim = {
        side,
        startY: hands[side].y,
        amplitude: 0.09,
        duration: 600,
        t0: null,
      };
    },
    setBothPalm(palm) {
      hands.left.palm = palm;
      hands.right.palm = palm;
    },
    setBothFist(fist) {
      hands.left.curl = fist ? 0.95 : 0.2;
      hands.right.curl = fist ? 0.95 : 0.2;
    },
  };
}
