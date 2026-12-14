import { classifyNormal, isFist, palmNormal } from "./hand_shape.js?fix16";

// 肉付き手のアニメーション（奥行き対応版）
//
// landmarks は鏡像空間（x=1-x, z=-z 変換済み）。
// この空間では z 正がカメラ側＝画面の奥、z 負が画面を見る側＝手前になる。
// そのため描画は z の大きい（奥の）部品から小さい（手前の）部品へ並べる。
// 座標変換自体は hand_tracker.js 側で完了しているので、ここで追加の反転はしない。

const SKIN = {
  edge: "#6f4f3a",
  nail: "#f6e3cd",
  knuckle: "#c8946d",
  palmLine: "rgba(122,79,52,0.45)",
  thenar: "rgba(255,205,160,0.35)",
};

// 向きティントを肌色へあらかじめ混ぜた色。重ね塗りのパスを減らすため。
const BASE_BY_STATE = {
  up: "#eac27f", // 掌上
  down: "#c7c3b8", // 掌下
  camera: "#d5dd9d", // 掌→カメラ（見えているのは手の甲）
  away: "#f0c49b", // 掌→自分（見えているのは手のひら）
  fist: "#d8b49a",
  none: "#d9bda6",
};

const FINGERS = [
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];
const THUMB = [1, 2, 3, 4];
const PALM_POINTS = [0, 1, 5, 9, 13, 17];
const TIPS = [8, 12, 16, 20, 4];

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function px(p, W, H) {
  return [p.x * W, p.y * H];
}

function distPx(a, b, W, H) {
  return Math.hypot((a.x - b.x) * W, (a.y - b.y) * H);
}

function zOf(p) {
  return Number.isFinite(p?.z) ? p.z : 0;
}

// 奥（z大）ほど小さく、手前（z小）ほど大きく見せる。
function depthScale(z, refZ, handSize) {
  const ratio = (z - refZ) / Math.max(handSize, 1e-6);
  return clamp(1 - 0.28 * ratio, 0.55, 1.35);
}

function palmPath(ctx, lm, W, H) {
  const pts = PALM_POINTS.map((i) => px(lm[i], W, H));
  ctx.beginPath();
  // 角を少し丸めた掌ポリゴン。
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const mx = (p[0] + q[0]) / 2;
    const my = (p[1] + q[1]) / 2;
    if (i === 0) ctx.moveTo(mx, my);
    else {
      const prev = pts[i - 1];
      ctx.quadraticCurveTo(prev[0], prev[1], mx, my);
    }
  }
  const last = pts[pts.length - 1];
  const first = pts[0];
  ctx.quadraticCurveTo(last[0], last[1], (last[0] + first[0]) / 2, (last[1] + first[1]) / 2);
  ctx.closePath();
}

function strokeSegment(ctx, a, b, W, H, width, color) {
  const [x1, y1] = px(a, W, H);
  const [x2, y2] = px(b, W, H);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, width);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function arrow(ctx, cx, cy, dir, r) {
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
  if (!lm || lm.length < 21) return;

  const fist = isFist(lm);
  const normal = palmNormal(lm);
  const state = classifyNormal(normal); // camera / away / up / down / null
  const base = fist ? BASE_BY_STATE.fist : BASE_BY_STATE[state] ?? BASE_BY_STATE.none;

  // 法線 z 正＝掌がカメラ側＝見えている面は手の甲。z 負＝掌が自分側。
  const dorsal = clamp(normal.z / 0.6, -1, 1); // +1: 甲, -1: 掌
  const nailAmount = clamp((dorsal - 0.15) / 0.85, 0, 1);
  const palmAmount = clamp((-dorsal - 0.15) / 0.85, 0, 1);

  const wF = distPx(lm[9], lm[5], W, H) * 0.62;
  const wT = distPx(lm[5], lm[1], W, H) * 0.62;
  const handSize = Math.hypot((lm[9].x - lm[0].x) * (W / Math.max(H, 1)), lm[9].y - lm[0].y);
  const palmZ = PALM_POINTS.reduce((sum, i) => sum + zOf(lm[i]), 0) / PALM_POINTS.length;

  // 部品を集めて奥から手前へ描く。z 大＝奥なので降順。
  const parts = [];

  const addChain = (chain, width) => {
    for (let i = 0; i < chain.length - 1; i++) {
      const a = lm[chain[i]];
      const b = lm[chain[i + 1]];
      const z = (zOf(a) + zOf(b)) / 2;
      parts.push({ kind: "segment", a, b, z, width });
    }
  };
  for (const chain of FINGERS) addChain(chain, wF);
  addChain(THUMB, wT);

  parts.push({ kind: "palm", z: palmZ });

  if (palmAmount > 0) {
    // 掌紋・母指球は掌面より少し手前として扱う。
    parts.push({ kind: "palmDetail", z: palmZ - 0.012, amount: palmAmount });
  }

  if (fist) {
    for (const k of [6, 10, 14, 18]) {
      parts.push({ kind: "knuckle", p: lm[k], z: zOf(lm[k]) - 0.008 });
    }
  }

  if (nailAmount > 0) {
    for (const t of TIPS) {
      const prev = lm[t - 1];
      parts.push({
        kind: "nail",
        p: lm[t],
        prev,
        // 爪は指先中心より手前側の面にあるが、指先自体が奥なら掌より後ろに残る。
        z: zOf(lm[t]) - 0.01,
        amount: nailAmount,
      });
    }
  }

  parts.sort((a, b) => b.z - a.z);

  ctx.save();
  for (const part of parts) {
    const scale = depthScale(part.z, palmZ, handSize);
    if (part.kind === "segment") {
      strokeSegment(ctx, part.a, part.b, W, H, part.width * scale + 4, SKIN.edge);
      strokeSegment(ctx, part.a, part.b, W, H, part.width * scale, base);
    } else if (part.kind === "palm") {
      palmPath(ctx, lm, W, H);
      ctx.fillStyle = base;
      ctx.fill();
      ctx.strokeStyle = SKIN.edge;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (part.kind === "palmDetail") {
      drawPalmDetail(ctx, lm, W, H, wF, part.amount);
    } else if (part.kind === "knuckle") {
      const [x, y] = px(part.p, W, H);
      ctx.fillStyle = SKIN.knuckle;
      ctx.beginPath();
      ctx.arc(x, y, wF * 0.4 * scale, 0, Math.PI * 2);
      ctx.fill();
    } else if (part.kind === "nail") {
      const [x, y] = px(part.p, W, H);
      const [qx, qy] = px(part.prev, W, H);
      const angle = Math.atan2(y - qy, x - qx);
      const r = wF * 0.3 * scale * (0.55 + 0.45 * part.amount);
      ctx.fillStyle = SKIN.nail;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.78, r, angle + Math.PI / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (state === "up" || state === "down") {
    const cx = ((lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5) * W;
    const cy = ((lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5) * H;
    ctx.strokeStyle = state === "up" ? "#e8b53d" : "#6ec7ff";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    arrow(ctx, cx, cy, state === "up" ? -1 : 1, wF * 1.2);
  }

  ctx.font = "13px sans-serif";
  ctx.fillStyle = "#dfe5ef";
  const label = hand.side === "left" ? "左" : "右";
  const tag = fist
    ? "こぶし"
    : state === "camera"
      ? "掌→カメラ"
      : state === "away"
        ? "掌→自分"
        : state === "up"
          ? "掌上"
          : state === "down"
            ? "掌下"
            : "判別不能";
  ctx.fillText(`${label}手 ${tag}`, lm[0].x * W + 12, lm[0].y * H + 26);
  ctx.restore();
}

function lerpPoint(a, b, t, W, H) {
  return [(a.x + (b.x - a.x) * t) * W, (a.y + (b.y - a.y) * t) * H];
}

function drawPalmDetail(ctx, lm, W, H, wF, amount) {
  ctx.save();
  ctx.globalAlpha = amount;

  // 母指球のふくらみ。
  const [tx, ty] = lerpPoint(lm[1], lm[5], 0.45, W, H);
  ctx.fillStyle = SKIN.thenar;
  ctx.beginPath();
  ctx.ellipse(tx, ty, wF * 0.72, wF * 1.05, 0.5, 0, Math.PI * 2);
  ctx.fill();

  // 掌紋を2本だけ入れる。細部より面の向きが伝わることを優先する。
  ctx.strokeStyle = SKIN.palmLine;
  ctx.lineWidth = Math.max(1.5, wF * 0.07);
  ctx.lineCap = "round";

  const a1 = lerpPoint(lm[5], lm[0], 0.18, W, H);
  const c1 = lerpPoint(lm[9], lm[0], 0.32, W, H);
  const b1 = lerpPoint(lm[17], lm[0], 0.28, W, H);
  ctx.beginPath();
  ctx.moveTo(a1[0], a1[1]);
  ctx.quadraticCurveTo(c1[0], c1[1], b1[0], b1[1]);
  ctx.stroke();

  const a2 = lerpPoint(lm[5], lm[0], 0.42, W, H);
  const c2 = lerpPoint(lm[9], lm[0], 0.55, W, H);
  const b2 = lerpPoint(lm[13], lm[0], 0.52, W, H);
  ctx.beginPath();
  ctx.moveTo(a2[0], a2[1]);
  ctx.quadraticCurveTo(c2[0], c2[1], b2[0], b2[1]);
  ctx.stroke();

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
