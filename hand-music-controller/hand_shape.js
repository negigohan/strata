// 手の形状（21 landmarks）から掌の向き・こぶし・カメラ向きを判定する。
// landmarks はミラー空間（x→1−x, z→−z）: y は下向きに増え、z 正 = 手前（撮影者側）。
// x・z は幅基準の正規化、y は高さ基準なので物理比率へ x・z を 4/3 倍する。
const ASPECT = 4 / 3;

function sub(a, b) {
  return {
    x: ASPECT * (a.x - b.x),
    y: a.y - b.y,
    z: ASPECT * ((a.z || 0) - (b.z || 0)),
  };
}
function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function len(v) { return Math.hypot(v.x, v.y, v.z) || 1e-9; }

// 掌法線: (wrist→middle MCP) × (index MCP→pinky MCP) の外積を平面法線とし、
// 母指指先(4)の母指CMC(1)からの張出しが掌側なので、符号距離の符号で掌側へ向ける。
// 外積符号の利き手依存をこの張出しで吸収するため、利き手・姿勢に依らず掌側が得られる。
export function palmNormal(lm) {
  const v1 = sub(lm[9], lm[0]);
  const v2 = sub(lm[13], lm[5]);
  const n = cross(v1, v2);
  const l = len(n);
  const nx = n.x / l, ny = n.y / l, nz = n.z / l;
  const t = sub(lm[4], lm[1]); // 母指指先の張出し（平面基準）
  const s = dot(t, { x: nx, y: ny, z: nz }) >= 0 ? 1 : -1;
  return { x: nx * s, y: ny * s, z: nz * s };
}

// 平滑化済みの法線単位ベクトルを分類する。
// カメラ/奥向き（z支配）は上下判定しない。「掌→カメラ」は開始ジェスチャ専用状態。
export function classifyNormal(n) {
  const depth = Math.abs(n.z);
  const vert = Math.abs(n.y);
  if (depth > 0.6) return n.z > 0 ? "camera" : "away"; // ミラー空間 z 正 = 撮影者側
  if (vert < 0.38) return null; // 側面・斜めが強い
  return n.y < 0 ? "up" : "down";
}

// 掌上/掌下のみを返す。「カメラ/奥」は上下判定ではないので null（camera は facesCamera が見る）。
export function palmOrientation(lm) {
  const c = classifyNormal(palmNormal(lm));
  return c === "up" || c === "down" ? c : null;
}

export function facesCamera(lm) {
  return classifyNormal(palmNormal(lm)) === "camera";
}

export function isFist(lm) {
  const handSize = len(sub(lm[9], lm[0]));
  const tips = [8, 12, 16, 20];
  let sum = 0;
  for (const t of tips) sum += len(sub(lm[t], lm[9]));
  return sum / tips.length / handSize < 0.45;
}

export function wrist(lm) { return lm[0]; }
