// 手の形状（21 landmarks）から表・裏・拳を判定する。掌法線は描画の面表現用。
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

// 指の開閉だけを見る指標。各指について、付け根から指先までの直線距離を
// 関節をたどった長さで割る。伸びていれば1に近く、握れば小さくなる。
// 画像上の距離と違い、手の甲・手のひらのどちらをカメラへ向けても変わりにくい。
const FINGER_CHAINS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

export function fingerExtensionRatio(lm) {
  let sum = 0;
  for (const [mcp, pip, dip, tip] of FINGER_CHAINS) {
    const straight = len(sub(lm[tip], lm[mcp]));
    const alongJoints =
      len(sub(lm[pip], lm[mcp])) + len(sub(lm[dip], lm[pip])) + len(sub(lm[tip], lm[dip]));
    sum += straight / Math.max(alongJoints, 1e-9);
  }
  return sum / FINGER_CHAINS.length;
}

// 指先が掌（middle MCP）にどれだけ近いか。握ると小さくなる。
export function fingertipPalmRatio(lm) {
  const handSize = len(sub(lm[9], lm[0]));
  const tips = [8, 12, 16, 20];
  let sum = 0;
  for (const t of tips) sum += len(sub(lm[t], lm[9]));
  return sum / tips.length / handSize;
}

function len2(a, b) {
  return Math.hypot(ASPECT * (a.x - b.x), a.y - b.y);
}

export function fistMetrics(lm, worldLm = null) {
  const src = worldLm || lm;
  return {
    extension: fingerExtensionRatio(src),
    fingertipPalm: fingertipPalmRatio(src),
    // 画像上の指の開き具合。開いた手は指先が付け根より広がり、拳は集まる。
    fingertipSpread: len2(lm[8], lm[20]) / Math.max(len2(lm[5], lm[17]), 1e-9),
    // 親指先端と人差し指付け根の距離。拳では親指が指の前へ寄る。
    thumbTuck: len2(lm[4], lm[5]) / Math.max(len2(lm[9], lm[0]), 1e-9),
  };
}

// 拳は向きを見ず、指が閉じているかだけで判定する。
// 伸展率だけだと、手の甲をカメラへ向けた拳（指先が隠れて伸びて推定される）を
// 見逃し、逆に開いた指が短縮して見える姿勢を拳と誤判定する。
// ext / tip だけでは、裏で開いた手（ext=0.7 / tip=0.4）と
// 手の甲を見せた拳（ext が高く推定される）が重なって分離できない。
// 実測では裏で開いた手が ext=0.7 / tip=0.4 / spr=1.0 / thu=1.3 だったため、
// 指先がかなり集まっているか親指が寄っている場合だけ拳とする。
export function isFist(lm, worldLm = null) {
  const { extension, fingertipPalm, fingertipSpread, thumbTuck } = fistMetrics(lm, worldLm);
  if (extension < 0.6) return true;
  const gathered = fingertipSpread < 0.8 || thumbTuck < 0.6;
  return extension < 0.85 && fingertipPalm < 0.72 && gathered;
}

// 表・裏は掌法線の角度では判定しない。
// 親指がその手の左右と同じ側にあれば表、反対側なら裏。
// 例: 右手は親指が掌中心より右なら表、左なら裏。左手はその逆。
// 停止用の拳は、実際の指揮のように裏の状態で握った時だけ数える。
// 表の状態では指が閉じて見えても拳とは判定しない（誤判定防止）。
export function handFace(side, lm, worldLm = null) {
  const palmCenterX = (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5;
  // 親指先端だけを見ると、表のまま親指を反対側へ倒した時に裏になってしまう。
  // 倒しても位置が変わらない付け根（CMC/MCP）を重く見る。
  const thumbBaseX = (lm[1].x + lm[2].x) / 2;
  const thumbDx = 2 * (thumbBaseX - palmCenterX) + (lm[4].x - palmCenterX);
  const handWidth = Math.max(Math.abs(lm[17].x - lm[5].x), 1e-6);
  const thumbScore = (side === "right" ? thumbDx : -thumbDx) / handWidth;
  // 親指位置だけだと、手を少し回しただけで実際より早く表・裏が入れ替わる。
  // 掌が上を向いていれば表、下を向いていれば裏という向きも加える。
  const normal = palmNormal(worldLm || lm);
  const faceScore = thumbScore - normal.y * 1.5;
  if (faceScore === 0) return null;
  const face = faceScore > 0 ? "front" : "back";
  if (face === "back" && isFist(lm, worldLm)) return "fist";
  return face;
}

export function wrist(lm) { return lm[0]; }
