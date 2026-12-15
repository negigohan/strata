import { handFace, wrist } from "./hand_shape.js?fix17";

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
    orientation: null, // "front"（表）/ "back"（裏）/ "fist"（拳）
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
        st.orientation = null;
        st.fist = false;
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
    // 表・裏・拳は、指の開閉と親指位置だけで判定する。掌法線の角度は使わない。
    st.orientation = handFace(side, hand.landmarks);
    st.fist = st.orientation === "fist";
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
        const p0 = st.outPalm, p1 = st.orientation; // 往復開始時と終了時の表・裏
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
    const faceL = handFace("left", bySide.left.landmarks);
    const faceR = handFace("right", bySide.right.landmarks);
    const bothFront = faceL === "front" && faceR === "front";
    const bothFist = faceL === "fist" && faceR === "fist";
    if (bothFront) this.hooks.onStart();
    if (bothFist) this.hooks.onStop();
  }

  handDebug(side) {
    const st = this.states[side];
    return {
      phase: st.phase,
      orientation: st.orientation,
      fist: st.fist,
      undetected: !!st.undetected,
    };
  }
}

export { PARAMS };
