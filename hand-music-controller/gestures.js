import { fistMetrics, handFace, wrist } from "./hand_shape.js?fix20";

const PARAMS = {
  amplitude: 0.03,      // 画面高さの 3.0% を片側振幅
  minCycleMs: 120,
  maxCycleMs: 1000,
  fireIntervalMs: 150,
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
    fistMetrics: null,
    undetected: false,
  };
}

export class GestureEngine {
  constructor(hooks) {
    this.hooks = hooks; // { onStep(side, palm), onStart(), onStop() }
    this.states = { left: newHandState(), right: newHandState() };
    this.playing = false; // 停止中は往復してもテンポ・音量を変えない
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
    st.smoothY = st.smoothY === null ? y : st.smoothY + 0.65 * (y - st.smoothY);
    // 表・裏・拳は、指の開閉と親指位置だけで判定する。掌法線の角度は使わない。
    st.orientation = handFace(side, hand.landmarks, hand.worldLandmarks);
    st.fist = st.orientation === "fist";
    st.fistMetrics = fistMetrics(hand.landmarks, hand.worldLandmarks);
    if (st.baseY === null) st.baseY = st.smoothY;

    // 発火後は静止位置へ素早く追従して基準を更新する
    if (st.settleUntil && ts < st.settleUntil) {
      st.baseY += 0.6 * (st.smoothY - st.baseY);
      return;
    }
    // 基準追従は「ドリフト吸収」専用。振幅の半分を超えた移動は意図的な往復なので追わない。
    // (60fps では追従が振幅判定を打ち消して発火しない。実カメラ 30fps でも同様。)
    if (st.phase === "idle" && Math.abs(st.smoothY - st.baseY) < PARAMS.amplitude * 0.35) {
      st.baseY += 0.025 * (st.smoothY - st.baseY);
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
      if (back >= PARAMS.amplitude * 0.75) { // 戻りは少し緩く見る
        const p0 = st.outPalm, p1 = st.orientation; // 往復開始時と終了時の表・裏
        // 往復の途中で一瞬だけ拳・判別不能になっても、表・裏が取れた側を採用する。
        const palm = p0 === "front" || p0 === "back" ? p0 : p1;
        const faceOk = palm === "front" || palm === "back";
        const faceConsistent = !faceOk || p0 === p1 || !(p0 === "front" || p0 === "back") || !(p1 === "front" || p1 === "back");
        if (this.playing && span >= PARAMS.minCycleMs && span <= PARAMS.maxCycleMs &&
            faceOk && faceConsistent && ts - st.lastFire >= PARAMS.fireIntervalMs) {
          st.lastFire = ts;
          this.hooks.onStep(side, palm);
        }
        st.phase = "idle";
        st.settleUntil = ts + 180;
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
    const faceL = handFace("left", bySide.left.landmarks, bySide.left.worldLandmarks);
    const faceR = handFace("right", bySide.right.landmarks, bySide.right.worldLandmarks);
    const bothFront = faceL === "front" && faceR === "front";
    const bothFist = faceL === "fist" && faceR === "fist";
    if (bothFront) {
      this.playing = true;
      this.hooks.onStart();
    }
    if (bothFist) {
      this.playing = false;
      this.hooks.onStop();
    }
  }

  handDebug(side) {
    const st = this.states[side];
    return {
      phase: st.phase,
      orientation: st.orientation,
      fist: st.fist,
      fistMetrics: st.fistMetrics,
      undetected: !!st.undetected,
    };
  }
}

export { PARAMS };
