import { palmOrientation, facesCamera, isFist, wrist } from "./hand_shape.js";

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
    st.orientation = palmOrientation(hand.landmarks);
    st.camera = facesCamera(hand.landmarks);
    st.fist = isFist(hand.landmarks);
    if (st.baseY === null) st.baseY = st.smoothY;

    // 発火後は静止位置へ素早く追従して基準を更新する
    if (st.settleUntil && ts < st.settleUntil) {
      st.baseY += 0.6 * (st.smoothY - st.baseY);
      return;
    }
    st.baseY += 0.04 * (st.smoothY - st.baseY);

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
    const bothCamera = facesCamera(bySide.left.landmarks) && facesCamera(bySide.right.landmarks);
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
