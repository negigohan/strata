// 手の形状（21 landmarks）から掌の向き・こぶし・カメラ向きを判定する。
function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: (a.z || 0) - (b.z || 0) }; }
function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
function len(v) { return Math.hypot(v.x, v.y, v.z || 0); }

// z が小さいほどカメラに近い（MediaPipe の座標系）
const CAMERA_Z_SIGN = -1;

export function palmNormal(lm) {
  const v1 = sub(lm[9], lm[0]);   // wrist -> middle MCP
  const v2 = sub(lm[13], lm[5]);  // index MCP -> pinky MCP
  const n = cross(v1, v2);
  const l = len(n) || 1;
  return { x: n.x / l, y: n.y / l, z: n.z / l };
}

// 画像の y は下向きに増えるので、n.y < 0 が「上向き」
export function palmOrientation(lm) {
  const n = palmNormal(lm);
  const horiz = Math.abs(n.y);
  const depth = Math.abs(n.z);
  if (depth > 0.6) return null; // カメラ/奥向きは上下判定しない
  if (horiz < 0.45) return null; // 側面・斜めが強い
  return n.y < 0 ? "up" : "down";
}

export function facesCamera(lm) {
  const n = palmNormal(lm);
  return Math.abs(n.z) > 0.7 && Math.sign(n.z) === CAMERA_Z_SIGN;
}

export function isFist(lm) {
  const handSize = len(sub(lm[9], lm[0])) || 1e-6;
  const tips = [8, 12, 16, 20];
  let sum = 0;
  for (const t of tips) sum += len(sub(lm[t], lm[9]));
  return sum / tips.length / handSize < 0.45;
}

export function wrist(lm) { return lm[0]; }
