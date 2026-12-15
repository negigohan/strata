import { fistMetrics, handFace } from "./hand_shape.js?fix29";

const PARAMS = {
  amplitude: 0.05,      // 裏は画面高さの 5.0%
  frontAmplitude: 0.035, // 表のアップは親指と四本指が隠れて指先位置が小さく出るため緩める
  minCycleMs: 120,
  maxCycleMs: 1600, // 大きな振りはゆっくりでも拾う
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
    idleFace: null, // 振り始める前の表・裏（親指先端が掌中心を跨いで判定が揺れても増減の向きに使う）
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
        // 指が一瞬隠れて検出が途切れても、短時間なら振りの途中として保持する。
        if (!st.lastSeen || ts - st.lastSeen > 300) {
          st.phase = "idle";
          st.orientation = null;
          st.fist = false;
        }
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
    // 手首だけではなく、掌と指先を含む手全体の上下位置を見る。
    // 指揮のように手首を中心に指が大きく振れる動きでも往復として拾える。
    const lm = hand.landmarks;
    const palmY = (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5;
    const tipY = (lm[8].y + lm[12].y + lm[16].y + lm[20].y) / 4;
    // 表・裏・拳は、指の開閉と親指位置だけで判定する。掌法線の角度は使わない。
    st.orientation = handFace(side, hand.landmarks, hand.worldLandmarks);
    // 表のアップでは指先が隠れて位置が不安定なため、掌の動きを重く見る。
    const tipWeight = st.orientation === "front" ? 0.45 : 0.6;
    const y = palmY * (1 - tipWeight) + tipY * tipWeight;
    const smoothFactor = st.orientation === "front" ? 0.85 : 0.65;
    st.smoothY = st.smoothY === null ? y : st.smoothY + smoothFactor * (y - st.smoothY);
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
      // 振り幅は静止位置ではなく、直前の最下点（表）/最上点（裏）から測る。
      // 予備動作で逆へ少し動いてから振っても、振り全体の移動量で判定できる。
      const faceNow = st.orientation === "front" || st.orientation === "back" ? st.orientation : st.idleFace;
      if (faceNow === "front") st.baseY = Math.max(st.baseY, st.smoothY);
      else if (faceNow === "back") st.baseY = Math.min(st.baseY, st.smoothY);
      const dy = st.smoothY - st.baseY;
      // 振り始める前の表・裏を覚えておく。親指位置判定では大きな振りでも
      // 表・裏は本来入れ替わらないが、親指先端が掌中心を跨ぐ姿勢では
      // 判定が揺れることがあるため、終了時の向きだけでは判定しない。
      if (Math.abs(dy) < PARAMS.amplitude * 0.35 &&
          (st.orientation === "front" || st.orientation === "back")) {
        st.idleFace = st.orientation;
      }
      const face0 = st.idleFace || st.orientation;
      const amp = face0 === "front" ? PARAMS.frontAmplitude : PARAMS.amplitude;
      if (Math.abs(dy) >= amp) {
        const face = face0;
        const dir = Math.sign(dy); // y は下向きに増える。-1=下から上、+1=上から下
        // 表は下から上へ振った時、裏は上から下へ振った時だけ判定する。
        const dirOk = (face === "front" && dir < 0) || (face === "back" && dir > 0);
        if (dirOk) {
          st.phase = "out";
          st.outDir = dir;
          st.peakY = st.smoothY;
          st.cycleStart = ts;
          st.outPalm = face;
          // 戻りまで待つと、逆向きに動かしている最中に判定したように見える。
          // 希望方向へ振幅分動いた時点で判定する。
          if (this.playing && ts - st.lastFire >= PARAMS.fireIntervalMs) {
            st.lastFire = ts;
            this.hooks.onStep(side, face);
          }
        } else {
          // 逆向きの移動は基準位置として取り込む。次の正しい向きの振りに備える。
          st.baseY = st.smoothY;
        }
      }
    } else {
      if (st.outDir < 0) st.peakY = Math.min(st.peakY, st.smoothY);
      else st.peakY = Math.max(st.peakY, st.smoothY);
      const back = Math.abs(st.smoothY - st.peakY);
      const span = ts - st.cycleStart;
      if (back >= PARAMS.amplitude * 0.75) { // 戻りは次の振りの準備だけ。ここでは判定しない。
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
