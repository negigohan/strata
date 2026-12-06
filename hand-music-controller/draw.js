import { palmOrientation, facesCamera, isFist } from "./hand_shape.js";

const COLOR = {
  up: "#e8b53d",     // 掌が上向き
  down: "#6ec7ff",   // 掌が下向き
  camera: "#7ce8a0", // 掌がカメラ側
  fist: "#8a8f9a",   // こぶし
  unknown: "#5b6472",
};

export function drawScene(ctx, W, H, hands, effects, ts, fillBackground = true) {
  ctx.clearRect(0, 0, W, H);
  if (fillBackground) {
    ctx.fillStyle = "#12141a";
    ctx.fillRect(0, 0, W, H);
  }

  for (const h of hands) {
    drawHand(ctx, W, H, h);
  }
  drawEffects(ctx, W, H, effects, ts);
}

function drawHand(ctx, W, H, hand) {
  const lm = hand.landmarks;
  const fist = isFist(lm);
  const orient = palmOrientation(lm);
  const camera = facesCamera(lm);
  const color = fist ? COLOR.fist : (camera ? COLOR.camera : (orient ? COLOR[orient] : COLOR.unknown));

  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.fillStyle = color + "33";

  // 指の接続線
  const chains = [[0,1,2,3,4],[0,5,6,7,8],[0,9,10,11,12],[0,13,14,15,16],[0,17,18,19,20]];
  for (const chain of chains) {
    ctx.beginPath();
    for (let i = 0; i < chain.length; i++) {
      const p = lm[chain[i]];
      const px = p.x * W, py = p.y * H;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  //  palm（MCP 四边形）
  ctx.beginPath();
  const mcps = [0, 5, 9, 13, 17];
  for (let i = 0; i < mcps.length; i++) {
    const p = lm[mcps[i]];
    const px = p.x * W, py = p.y * H;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // landmarks
  ctx.fillStyle = color;
  for (const p of lm) {
    ctx.beginPath();
    ctx.arc(p.x * W, p.y * H, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // ラベル
  ctx.font = "14px sans-serif";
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
