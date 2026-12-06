import { palmNormal, classifyNormal, isFist, wrist } from "./hand_shape.js?fix15b";

const PARAMS = {
  amplitude: 0.05,      // 画面高さの 5% を片側振幅
  minCycleMs: 200,
  maxCycleMs: 1000,
  fireIntervalMs: 250,
  bpmStep: 10,
  volStep: 0.10,
  bpmMin: 60,
  bpmMax: 180,
  volMin: 0,
  volMax: 1,
  undetectedMs: 1000,
};

function newHandState() {
  return {
    smoothY: null,
    baseY: null,
    phase: "idle",
    outDir: 0,
    peakY: null,
    cycleStart: 0,
    outPalm: null,
    settleUntil: 0,
    lastFire: 0,
    lastSeen: 0,
    nEMA: null, // 掌法線の指数平滑（ノイズで向きが飛ぶのを抑える）
    orientation: null,
    camera: false,
    fist: false,
    undetected: false,
  };
}

export class GestureEngine {
  constructor(hooks) {
    this.hooks = hooks; // { onStep(side, palm), onStart(), onStop() }
    this.states = { left: newHandState(), right: newHandState() };
    this.startArmedAt = 0;
  }

  process(hands, ts) {
    const bySide = {};
    for (const h of hands) bySide[h.side] = h;
    for (const side of ["left", "right"]) {
      const st = this.states[side];
      const hand = bySide[side];
      if (!hand) {
        if (st.lastSeen && ts - st.lastSeen > PARAMS.undetectedMs) st.undetected = true;
        st.phase = "idle";
        st.nEMA = null; // 消失したら法線平滑をリセット（再検出で古い向きを引き継がない）
        continue;
      }
      st.lastSeen = ts;
      st.undetected = false;
      this.updateHand(side, hand, ts);
    }
    this.checkGlobal(hands, ts);
  }

  updateHand(side, hand, ts) {
    const st = this.states[side];
    const y = wrist(hand.landmarks).y;
    st.smoothY = st.smoothY === null ? y : st.smoothY + 0.35 * (y - st.smoothY);
    // 掌法線をEMA平滑化し、平滑法線で分類する（zノイズで向きがnullに飛ぶのを抑止）
    const n = palmNormal(hand.landmarks);
    if (st.nEMA === null) st.nEMA = n;
    else {
      st.nEMA = {
        x: st.nEMA.x + 0.3 * (n.x - st.nEMA.x),
        y: st.nEMA.y + 0.3 * (n.y - st.nEMA.y),
        z: st.nEMA.z + 0.3 * (n.z - st.nEMA.z),
      };
    }
    const nl = Math.hypot(st.nEMA.x, st.nEMA.y, st.nEMA.z) || 1e-9;
    const cls = classifyNormal({ x: st.nEMA.x / nl, y: st.nEMA.y / nl, z: st.nEMA.z / nl });
    st.orientation = cls === "up" || cls === "down" ? cls : null;
    st.camera = cls === "camera";
    st.fist = isFist(hand.landmarks);
    if (st.baseY === null) st.baseY = st.smoothY;

    // 発火後は静止位置へ素早く追従して基準を更新する
    if (st.settleUntil && ts < st.settleUntil) {
      st.baseY += 0.6 * (st.smoothY - st.baseY);
      return;
    }
    // 基準追従は「ドリフト吸収」専用。振幅の半分を超えた移動は意図的な往復なので追わない。
    // (60fps では追従が振幅判定を打ち消して発火しない。実カメラ 30fps でも同様。)
    if (st.phase === "idle" && Math.abs(st.smoothY - st.baseY) < PARAMS.amplitude / 2) {
      st.baseY += 0.04 * (st.smoothY - st.baseY);
    }

    if (st.phase === "idle") {
      const dy = st.smoothY - st.baseY;
      if (Math.abs(dy) >= PARAMS.amplitude) {
        st.phase = "out";
        st.outDir = Math.sign(dy);
        st.peakY = st.smoothY;
        st.cycleStart = ts;
        st.outPalm = st.orientation;
      }
    } else {
      if (st.outDir < 0) st.peakY = Math.min(st.peakY, st.smoothY);
      else st.peakY = Math.max(st.peakY, st.smoothY);
      const back = Math.abs(st.smoothY - st.peakY);
      const span = ts - st.cycleStart;
      if (back >= PARAMS.amplitude) {
        const p0 = st.outPalm, p1 = st.orientation; // 往復開始時と終了時の掌の向き
        if (span >= PARAMS.minCycleMs && span <= PARAMS.maxCycleMs &&
            p0 && p1 && p0 === p1 && ts - st.lastFire >= PARAMS.fireIntervalMs) {
          st.lastFire = ts;
          this.hooks.onStep(side, p0);
        }
        st.phase = "idle";
        st.settleUntil = ts + 400;
        st.baseY = st.smoothY;
      } else if (span > PARAMS.maxCycleMs) {
        st.phase = "idle";
        st.baseY = st.smoothY;
      }
    }
  }

  checkGlobal(hands, ts) {
    const bySide = {};
    for (const h of hands) bySide[h.side] = h;
    if (!bySide.left || !bySide.right) return;
    const camL = classifyNormal(palmNormal(bySide.left.landmarks)) === "camera";
    const camR = classifyNormal(palmNormal(bySide.right.landmarks)) === "camera";
    const bothCamera = camL && camR;
    const bothFist = isFist(bySide.left.landmarks) && isFist(bySide.right.landmarks);
    if (bothCamera) this.hooks.onStart();
    if (bothFist) this.hooks.onStop();
  }

  handDebug(side) {
    const st = this.states[side];
    return {
      phase: st.phase,
      orientation: st.orientation,
      camera: st.camera,
      fist: st.fist,
      undetected: !!st.undetected,
    };
  }
}

export { PARAMS };
