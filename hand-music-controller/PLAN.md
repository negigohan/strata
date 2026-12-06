# PLAN.md — 手の動きでクラシック音楽の音量・テンポを操作するアプリ

## 0. 確定事項
- 作業スペース: `hand-music-controller/`（ユーザ選択済み、本 PLAN.md の置き場所）
- Webカメラで両手をリアルタイム計測し、画面にアニメーション表示する
- 表示は鏡像（selfie）とし、ユーザーが見ている自分の手の見え方と画面の動きを一致させる
- 右手の上下 → テンポ、左手の上下 → 音量
- 音源は無料で利用可能なクラシック音楽（ライセンスが明示されたもの）
- 実行環境: Windows

## 1. 技術要素
### 手のトラッキング
- MediaPipe Tasks Vision Hand Landmarker（21 landmarks/手、2手同時、30fps 以上）
  - https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker/web_js
- 左右判定: 前面カメラの未反転フレームで label を使うと左右が入れ替わるためラベル補正が必要（実装時に検証）

### 音源（無料クラシックの候補）
- MIDI（public domain 楽譜の MIDI 転記）
  - https://archive.org/details/free-midis-public-domain--classical-music
  - https://archive.org/details/MIDI_Classic_-_Classical_music_in_MIDI_format
  - 楽譜は PD でも MIDI 転記物のライセンスは個別。無料利用可と明記された曲のみ採用
- 実録音: Musopen（public domain / CC、mp3 無料ダウンロード） https://musopen.org/music/

### テンポ変更方式
- MIDI 合成方式（推奨）: テンポは MIDI のメタ情報なので、BPM を変えてもピッチ変化・音質劣化なし
  - 音色案A: Web Audio オシレータ合成（軽量・低負荷、音色は電子寄り）
  - 音色案B: fluidsynth-wasm + 無料 SoundFont（Fluid General MIDI, CC0）でピアノ/弦の現実的な音色
- 実音声 + WSOLA 時間伸長: https://audio.js.org/package/stretch-wsola/（ピッチ保持、テンポ 0.5〜2.0 倍、CPU 負荷とレイテンシ増）
- playbackRate による再生速度変更はピッチが変化するため不採用

## 2. 未確定事項とデフォルト仮定（1項目ずつ合意する）
| # | 項目 | デフォルト仮定 |
|---|---|---|
| 1 | プラットフォーム | ブラウザ Web アプリ（Chrome＋ローカル HTTP サーバ、MediaPipe は CDN） |
| 2 | 音源形式 | MIDI 合成（音色案A: Web Audio オシレータ） |
| 3 | 曲 | 1曲固定（例: モーツァルト「トルコ行進曲」）＋曲選択 UI |
| 4 | 右手/左手マッピング | 手の中心 Y を画面内で 0..1 に正規化。右手 → BPM 60..180、左手 → 音量 0..100%（上=大、下=小） |
| 5 | アニメーション | 鏡像カメラ映像＋手の骨格（21点＋接続線）オーバーレイ、BPM/音量の数値表示 |
| 6 | 再生制御 | 開始/停止ボタン、ループ再生、初期 BPM=120・音量=80% |
| 7 | 平滑化 | 指数平滑＋デッドゾーン（±5%）で音の粗い揺れを抑制 |
| 8 | 非機能要件 | 計測→音変化の遅延 <150ms、録画・外部送信なし（完全ローカル）、カメラは 640x480 |
| 9 | 受入条件 | 右手を上げるほどテンポ上昇・下げるほど低下、左手の上下で音量変化、鏡像表示で左右の手が自分の見え方と一致、両手を同時計測 |

## 3. 確認順序（1項目ずつ）
1. プラットフォーム
2. 音源形式（MIDI 合成 / 実音声＋WSOLA、音色案A/B）
3. 曲選定とライセンス確認
4. マッピングの厳密定義（絶対位置/相対、中立位置、範囲、片手が画面外の場合の挙動）
5. アニメーション表示スタイル
6. 再生制御（開始/停止、ループ、初期 BPM・音量）
7. 非機能要件・受入条件

## 4. 実装構成（予定）
- `index.html` / `main.js` / `hand_tracker.js` / `audio_engine.js` / `midi_parser.js` / `assets/`（音源・モデル）
- 起動方法: ローカル HTTP サーバ（file:// では MediaPipe の WASM が動かないため）
- git: https://github.com/negigohan/strata.git の `hand-music-controller/` に commit & push
