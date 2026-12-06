// js-synthesizer (FluidSynth WASM) を AudioWorklet で使う音源エンジン。
// 音量 = synth.setGain、テンポ = setPlayerTempo(ExternalBpm)。
const TEMPO_TYPE_EXTERNAL_BPM = 1;
const LOOP_INFINITE = -1;

export class AudioEngine {
  constructor() {
    this.ready = false;
    this.playing = false;
    this.tempoTimer = null;
  }

  async init() {
    const ctx = new AudioContext();
    await ctx.audioWorklet.addModule('assets/vendor/libfluidsynth-2.4.6.js');
    await ctx.audioWorklet.addModule('assets/vendor/js-synthesizer.worklet.min.js');

    const synth = new JSSynth.AudioWorkletNodeSynthesizer();
    synth.init(ctx.sampleRate);
    const node = synth.createAudioNode(ctx);
    node.connect(ctx.destination);

    const sfBuf = await fetch('assets/soundfont/GeneralUser-GS.sf2').then((r) => r.arrayBuffer());
    await synth.loadSFont(sfBuf);
    const midiBuf = await fetch('assets/midi/rondo_alla_turca.mid').then((r) => r.arrayBuffer());
    await synth.addSMFDataToPlayer(midiBuf);
    synth.setPlayerLoop(LOOP_INFINITE);

    this.ctx = ctx;
    this.synth = synth;
    this.ready = true;

    // ループ再開時に MIDI 元のテンポへ戻るため、再生中はテンポを再適用する。
    this.tempoTimer = setInterval(() => {
      if (this.playing) {
        this.synth.setPlayerTempo(TEMPO_TYPE_EXTERNAL_BPM, Math.round(this.bpm));
      }
    }, 300);
  }

  setBpm(bpm) {
    this.bpm = bpm;
    if (this.ready && this.playing) {
      this.synth.setPlayerTempo(TEMPO_TYPE_EXTERNAL_BPM, Math.round(bpm));
    }
  }

  setVolume(vol01) {
    this.volume = Math.max(0, Math.min(1, vol01));
    if (this.ready) {
      this.synth.setGain(this.volume);
    }
  }

  async start() {
    if (!this.ready || this.playing) return;
    await this.ctx.resume();
    this.synth.playPlayer();
    this.playing = true;
    this.synth.setPlayerTempo(TEMPO_TYPE_EXTERNAL_BPM, Math.round(this.bpm));
  }

  async stop() {
    if (!this.ready || !this.playing) return;
    this.synth.stopPlayer();
    this.playing = false;
  }
}
