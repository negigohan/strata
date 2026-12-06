# PLAN.md — 手の動きでクラシック音楽の音量・テンポを操作するアプリ

## 0. 確定事項
- 作業スペース: `hand-music-controller/`（ユーザ選択済み、本 PLAN.md の置き場所）
- Webカメラで両手をリアルタイム計測し、画面にアニメーション表示する
- 表示は鏡像（selfie）とし、ユーザーが見ている自分の手の見え方と画面の動きを一致させる
- 音源は無料で利用可能なクラシック音楽（ライセンスが明示されたもの）
- 実行環境: Windows（全コマンドは Windows 前提）

## 1. 確定した仕様（確認済み）
### 1. プラットフォーム: ブラウザ Web アプリ
- Chrome ＋ ローカル HTTP サーバ、MediaPipe は CDN 利用。インストール不要。

### 2. 音源形式: MIDI + fluidsynth-wasm + 無料 GM SoundFont
- MIDI のチャネル/プログラムチェンジが楽器指定になり、将来のマルチ楽器合成に直結（今回は単一楽器）
- テンポは BPM 指定のみで変更。ピッチ変化・音質劣化なし
- ライブラリ: js-synthesizer（FluidSynth WASM ポート） https://github.com/jet2jet/js-synthesizer
- SoundFont: Fluid General MIDI（CC0）をローカル読み込み（約30MB）
- 不採用: playbackRate（ピッチが変わる）、実録音 mp3 + WSOLA（楽器分離ができずマルチ楽器化に不適）

### 3. 演奏曲: 1曲固定 — モーツァルト「ロンド・ラ・トルコ（トルコ行進曲）K.331 3楽章」
- 約3分、単一楽器（ピアノ）で検証しやすい
- 候補: https://archive.org/details/free-midis-public-domain--classical-music, https://miditoolbox.com/library/w-a-mozart/sonate-opus-kv-331-rondo-alla-turca, https://www.fullpartituras.com/en/midis/midi/wolfgang-amadeus-mozart-rondo-alla-turca
- 採用前に転記物のライセンス表記を確認し、`assets/` に同梱

### 4. 手の操作定義: 指揮ジェスチャー（掌の向きの累積ステップ方式）
- 手の高さ位置は値にならない。掌の「1往復」で 1 段階変化（累積）
  - 右手の往復 → テンポ ±10 BPM（範囲 60..180、初期 120）
  - 左手の往復 → 音量 ±10%（範囲 0..100%、初期 80%）
- 増減の向きは掌の向きで判定: 往復開始時と終了時の掌の向きが一致する場合に、その向きで判定
  - 掌が上向き → 上げる（+1段階）、掌が下向き → 下げる（−1段階）
- 往復検出条件: 片側振幅が画面高さの 5% 以上、往復完結 0.2〜1.0 秒、発火間隔 0.25 秒（連発防止）
- 掌の向き判定: MediaPipe の 21 landmarks から手のひら法線を算出（wrist→middle MCP × index MCP→pinky MCP の外積、z 深度を使用）
  - リスク: 手が斜め/奥を向くと法線の上下成分が不安定。実装時に実測検証し、必要ならしきい値調整

## 2. 未確定事項とデフォルト仮定（1項目ずつ合意する）
| # | 項目 | デフォルト仮定 |
|---|---|---|
| 5 | アニメーション表示スタイル | 鏡像カメラ映像＋手の骨格（21点＋接続線）オーバーレイ、BPM/音量の数値表示 |
| 6 | 再生制御 | 開始/停止ボタン、ループ再生、初期 BPM=120・音量=80%、リセット操作の定義 |
| 7 | 非機能要件・受入条件 | 計測→音変化の遅延 <150ms、録画・外部送信なし（完全ローカル）、カメラ 640x480、両手同時計測、片手が画面外時の挙動 |

## 3. 確認順序（進捗）
1. プラットフォーム → 確定（ブラウザ Web アプリ）
2. 音源形式 → 確定（MIDI + fluidsynth-wasm + SoundFont）
3. 曲選定とライセンス確認 → 確定（ロンド・ラ・トルコ 1曲固定）
4. 操作定義（マッピング） → 確定（掌の向き＋1往復で1段階、累積）
5. アニメーション表示スタイル → 未確定
6. 再生制御（開始/停止、ループ、初期値、リセット） → 未確定
7. 非機能要件・受入条件（画面外手の挙動を含む） → 未確定

## 4. 実装構成（予定）
- `index.html` / `main.js` / `hand_tracker.js`（MediaPipe＋掌法線＋往復検出）/ `audio_engine.js`（js-synthesizer）/ `assets/`（MIDI・SoundFont・モデル）
- 起動方法: ローカル HTTP サーバ（file:// では MediaPipe の WASM が動かないため）
- git: https://github.com/negigohan/strata.git の `hand-music-controller/` に commit & push
