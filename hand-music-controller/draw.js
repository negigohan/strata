import { palmOrientation, facesCamera, isFist } from "./hand_shape.js?fix15b";

// 肉付き手のアニメーション: 掌ポリゴン＋指/母指カプセルを肌色で塗り、
// 掌向きでティント色（上=琥珀/下=青/カメラ=緑/こぶし=灰/甲=暗色）と向き矢印を出す。
// 骨骼線は描かない。landmarks はミラー空間なので位置は鏡像追随する。
const SKIN = {
  base: "#e9b98f",   // 肌
  edge: "#6f4f3a",   // 輪郭
  nail: "#f6e3cd",   // 爪
  knuckle: "#c8946d",// こぶしの指節
};
const TINT = {
  up: "rgba(232,181,61,0.35)",     // 掌が上向き
  down: "rgba(110,199,255,0.35)",  // 掌が下向き
  camera: "rgba(124,232,160,0.35)",// 掌がカメラ側
  fist: "rgba(138,143,154,0.40)",  // こぶし
  none: "rgba(91,100,114,0.25)",   // 甲・判別不能
};

const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const THUMB = [1, 2, 3, 4];

function px(p, W, H) { return [p.x * W, p.y * H]; }
function dist(a, b, W, H) { return Math.hypot((a.x - b.x) * W, (a.y - b.y) * H); }

function strokeChain(ctx, lm, chain, W, H, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  const [x0, y0] = px(lm[chain[0]], W, H);
  ctx.moveTo(x0, y0);
  for (let i = 1; i < chain.length; i++) {
    const [x, y] = px(lm[chain[i]], W, H);
    ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function palmPath(ctx, lm, W, H) {
  // 掌ポリゴン: wrist → 母指CMC → MCP列
  const pts = [lm[0], lm[1], lm[5], lm[9], lm[13], lm[17]];
  ctx.beginPath();
  const [x0, y0] = px(pts[0], W, H);
  ctx.moveTo(x0, y0);
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = px(pts[i], W, H);
    ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function arrow(ctx, cx, cy, dir, r) {
  // 掌中心に上/下向き矢印
  ctx.beginPath();
  ctx.moveTo(cx, cy - dir * r);
  ctx.lineTo(cx, cy + dir * r * 0.6);
  ctx.moveTo(cx - r * 0.5, cy + dir * r * 0.1);
  ctx.lineTo(cx, cy - dir * r);
  ctx.lineTo(cx + r * 0.5, cy + dir * r * 0.1);
  ctx.stroke();
}

export function drawScene(ctx, W, H, hands, effects, ts, fillBackground = true) {
  ctx.clearRect(0, 0, W, H);
  if (fillBackground) {
    ctx.fillStyle = "#12141a";
    ctx.fillRect(0, 0, W, H);
  }
  for (const h of hands) drawFleshHand(ctx, W, H, h);
  drawEffects(ctx, W, H, effects, ts);
}

function drawFleshHand(ctx, W, H, hand) {
  const lm = hand.landmarks;
  const fist = isFist(lm);
  const orient = palmOrientation(lm);
  const camera = facesCamera(lm);
  const tint = fist ? TINT.fist : camera ? TINT.camera : orient ? TINT[orient] : TINT.none;

  const wF = dist(lm[9], lm[5], W, H) * 0.62; // 指幅
  const wT = dist(lm[5], lm[1], W, H) * 0.62; // 母指幅

  ctx.save();

  // 1) 輪郭（全指・掌）をひと回り太い暗色で描き、輪郭を作る
  for (const c of FINGERS) strokeChain(ctx, lm, c, W, H, wF + 4, SKIN.edge);
  strokeChain(ctx, lm, THUMB, W, H, wT + 4, SKIN.edge);
  palmPath(ctx, lm, W, H);
  ctx.strokeStyle = SKIN.edge;
  ctx.lineWidth = 3;
  ctx.stroke();

  // 2) 肌
  for (const c of FINGERS) strokeChain(ctx, lm, c, W, H, wF, SKIN.base);
  strokeChain(ctx, lm, THUMB, W, H, wT, SKIN.base);
  palmPath(ctx, lm, W, H);
  ctx.fillStyle = SKIN.base;
  ctx.fill();

  // 3) 掌向きのティント（骨に沿った塗りの上から重ねる）
  for (const c of FINGERS) strokeChain(ctx, lm, c, W, H, wF, tint);
  strokeChain(ctx, lm, THUMB, W, H, wT, tint);
  palmPath(ctx, lm, W, H);
  ctx.fillStyle = tint;
  ctx.fill();

  // 4) こぶし時は指節のふくらみ
  if (fist) {
    ctx.fillStyle = SKIN.knuckle;
    for (const k of [6, 10, 14, 18]) {
      const [x, y] = px(lm[k], W, H);
      ctx.beginPath();
      ctx.arc(x, y, wF * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 5) 爪
  ctx.fillStyle = SKIN.nail;
  for (const t of [4, 8, 12, 16, 20]) {
    const [x, y] = px(lm[t], W, H);
    ctx.beginPath();
    ctx.arc(x, y, wF * 0.32, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6) 掌中心の向き矢印（上/下のみ）
  if (orient) {
    const cx = (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5 * W;
    const cy = (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5 * H;
    ctx.strokeStyle = orient === "up" ? "#e8b53d" : "#6ec7ff";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    arrow(ctx, cx, cy, orient === "up" ? -1 : 1, wF * 1.2);
  }

  // 7) ラベル
  ctx.font = "13px sans-serif";
  ctx.fillStyle = "#dfe5ef";
  const label = hand.side === "left" ? "左" : "右";
  const tag = fist ? "こぶし" : (camera ? "掌→カメラ" : (orient === "up" ? "掌上" : orient === "down" ? "掌下" : "判別不能"));
  ctx.fillText(`${label}手 ${tag}`, lm[0].x * W + 12, lm[0].y * H + 26);
  ctx.restore();
}

function drawEffects(ctx, W, H, effects, ts) {
  ctx.save();
  ctx.font = "bold 22px sans-serif";
  for (const e of effects) {
    const age = (ts - e.born) / 1000;
    if (age > 1.5) continue;
    const y = e.y * H - age * 60;
    ctx.globalAlpha = Math.max(0, 1 - age / 1.5);
    ctx.fillStyle = e.sign > 0 ? "#ffd36e" : "#ff8080";
    ctx.fillText(e.text, e.x * W, y);
  }
  ctx.restore();
}
