# PLAN.md — 手の動きでクラシック音楽の音量・テンポを操作するアプリ

## 0. 確定事項（全項目合意済み）
- 作業スペース: `hand-music-controller/`（本 PLAN.md の置き場所）
- 実行環境: Windows、Chrome/Edge（Chromium系。全コマンド Windows 前提）

## 1. プラットフォーム: ブラウザ Web アプリ
- Chrome ＋ ローカル HTTP サーバ、MediaPipe は CDN 利用。インストール不要。

## 2. 音源形式: MIDI + fluidsynth-wasm + 無料 GM SoundFont
- MIDI のチャネル/プログラムチェンジが楽器指定 → 将来のマルチ楽器合成に直結（今回は単一楽器）
- テンポは BPM 指定のみで変更。ピッチ変化・音質劣化なし
- ライブラリ: js-synthesizer（FluidSynth WASM ポート） https://github.com/jet2jet/js-synthesizer
- SoundFont: Fluid General MIDI（CC0）をローカル読み込み
- 不採用: playbackRate（ピッチが変わる）、実録音 mp3 + WSOLA（楽器分離不可）

## 3. 演奏曲: 1曲固定 — モーツァルト「ロンド・ラ・トルコ（トルコ行進曲）K.331 3楽章」
- 候補: https://archive.org/details/free-midis-public-domain--classical-music, https://miditoolbox.com/library/w-a-mozart/sonate-opus-kv-331-rondo-alla-turca
- 採用前に転記物のライセンス表記を確認し `assets/` に同梱

## 4. 手の操作定義: 指揮ジェスチャー（掌の向きの累積ステップ方式）
- 掌の「1往復」で 1 段階変化（手の高さ位置は値にならない）
  - 右手の往復 → テンポ ±10 BPM（範囲 60..180、初期 120）
  - 左手の往復 → 音量 ±10%（範囲 0..100%、初期 80%）
- 増減の向き: 往復開始時と終了時の掌の向きが一致する場合に、その向きで判定
  - 掌が上向き → +1段階、掌が下向き → −1段階
- 往復検出条件: 片側振幅が画面高さの 5% 以上、往復完結 0.2〜1.0 秒、発火間隔 0.25 秒（連発防止）
- 掌の向き判定: 21 landmarks から手のひら法線を算出（wrist→middle MCP × index MCP→pinky MCP の外積、z 深度使用）。斜め・奥向きで不安定なため実測検証

## 5. アニメーション表示: 手のキャラクターアニメーション（カメラ映像なし）
- 左右 2 つの手のイラストが実際の手の位置（鏡像）に追随し、掌の向き（上/下）を向き・色で表示
- 往復検出時に手の位置から「+10%」「−10 BPM」等の数値が上昇して消えるアニメ。複数回振れば回数分表示
- 右上に BPM・音量の現在値を表示

## 6. 再生制御: ジェスチャー＋リセットボタン
- 開始: 両掌がカメラ側（掌が表）を向いた検出で即時再生開始
- 停止: 両手が握りこぶしの検出で即時停止
- リセット: 画面の「リセット」ボタン（停止中にクリック）で BPM=120・音量=80%

## 7. 検出失敗時の挙動
- 演奏継続、BPM・音量は最後の値を保持、画面外の手による操作は無効
- 1秒以上未検出なら UI に「左手/右手 未検出」表示

## 8. 非機能要件
- 計測（往復完結）→音変化まで 150ms 以下为目标、GPU（WebGL）デリゲート＋AudioWorklet＋Video mode で低遅延化
- カメラ 640x480@30fps、録画・外部送信なし（ローカル処理のみ、MediaPipe モデルは初回 CDN 取得）
- 対応ブラウザ: Chrome, Edge（Chromium系。getUserMedia・WebGL・AudioWorklet・MediaPipe CDNは Edgeでも利用可）

## 9. 受入条件（チェックリスト型、検出率 90% 込み）
1. 両掌表で即時開始
2. 両手握りこぶしで即時停止
3. 右手往復 → テンポ ±10 BPM、左手往復 → 音量 ±10%（掌上=+／掌下=−）
4. 往復 10 試行で検出率 90% 以上、誤発火 2 回以下
5. 数値アニメと BPM・音量の現在値表示
6. 鏡像表示で左右の手が自分の見え方と一致
7. リセットボタンで BPM120・音量80%

## 10. 実装構成
- `index.html` / `main.js` / `hand_tracker.js`（MediaPipe＋掌法線）/ `gestures.js`（往復・掌向き・こぶし検出）/ `audio_engine.js`（js-synthesizer）/ `assets/`（MIDI・SoundFont）
- 起動: ローカル HTTP サーバ（file:// では MediaPipe の WASM が動かないため）
- git: https://github.com/negigohan/strata.git の `hand-music-controller/` に commit & push

## 11. 修復（2026-12-06）: 画面クリックでカメラが有効化されない
- 原因（調査済み）: `main.js` の `getUserMedia` はページ読み込み時の `init()` で1回だけ実行され、クリックは音声初期化のみ。カメラ要求の実現箇所が無く、失敗時はループが永久停止して再試行経路もない。
- 修復仕様:
  1. 音声＋カメラの初期化を**ページの最初のクリック**で実行する（mock モードは従来どおり読み込み時）。
  2. `tracker` が未作成なら**次のクリックで再試行**できる（永久停止しない）。
  3. 失敗時は `#warn` に具体理由を表示: 権限拒否（サイト設定で許可→再クリック）/ カメラ無し / 他アプリ使用中 / file:// 起動（`python -m http.server 8765` 指示）。
  4. 対応ブラウザを Chrome/Edge に拡大（ユーザは Edge 利用）。
- 受入条件:
  1. Edge/Chrome でクリックするとカメラ許可ダイアログが出、許可でカメラ有効化（debug に `mock: camera`）
  2. 拒否時は警告表示。サイト設定で権限リセット後、再クリックでダイアログが再出る
  3. file:// で開くと警告表示されカメラ要求はしない
  4. mock モード（?mock=1）の挙動は不変

## 12. デバッグ機能（2026-12-06）: カメラ映像の表示
- 要望: 骨格アニメが描画されない問題を切り分けるため、カメラの映像を画面に表示して「手を映しているか」確認したい
- 仕様（合意済み）:
  - `?debug=1` でカメラ映像を**全面にミラー表示**（背景）。骨格アニメはその上に重ねる
  - `v` キーで表示/非表示を切替（カメラモードのみ）
  - 全面表示時はキャンバスの背景塗り（#12141a）を透明化して映像を見せる
  - ミラー（scaleX(-1)）で自分の見え方と一致させる
- 受入条件:
  1. `?debug=1` で映像が全面ミラー表示される
  2. `v` キーで切替できる
  3. 骨格アニメは映像上に描画される
  4. デバッグ OFF 時は従来どおり全面キャンバス（映像非表示）

## 13. 修復（2026-12-06）: MediaPipe初期化のハング（映像だけ映り骨格が出ない）
- 症状: 映像は映るが debug 表示も警告も無い＝ `createRealTracker` が完了しない（GPUデリゲート初期化がハング）
- 修復仕様:
  1. GPU初期化に15秒タイムアウト、失敗/タイムアウト時 **CPUデリゲートへフォールバック**
  2. 初期化進捗を右下に段階表示（カメラ起動中… / MediaPipe初期化中…）
  3. detectInVideo のフレーム読み込み失敗は例外化せず次フレームを待つ
  4. フォールバック発生時は左下 debug に理由を表示
- 受入条件: Edge でクリック後、GPU不可でも15秒以内にCPUでループが起動し骨格アニメが描画される
- 追加(2026-12-06 検証): debug の `detErr` が `landmarker.detectInVideo is not a function` を検出。HandLandmarker(JS) に `detectInVideo` は無く、VIDEO モードは `detect(video)` をフレームごとに呼ぶ。修正済み
- 追加(2026-12-07 検証): `detect(video)` は IMAGE モード専用（`Task is not initialized with image mode`）。runningMode VIDEO では `detectVideo(video, timestampMs)` を使う。修正済み
- 追加(2026-12-07 検証2): `detectVideo` も存在せず。tasks-vision 1.3.0 の `vision.d.ts` を直接確認し、VIDEO モードの正解は **`detectForVideo(videoFrame, timestampMs)`**。修正済み（`raw`/`detErr` 表示で検出数を検証）

## 14. 修復（2026-12-06）: デバッグ映像が HUD/debug 文字を覆う（z-index）
- 症状: 全面映像表示時に右上HUD・左下debug・バナー・リセットボタンが映像の後ろに隠れる
- 原因: 映像 `z-index:1` に対し HUD 等は z-index 指定（0）で映像が上に描画されていた
- 修復: `#hud` `#debug` `#banner` `#resetBtn` に `z-index:3`（映像1、キャンバス2より上）
- 受入条件: デバッグ映像表示中でも HUD・debug・警告・リセットボタンが前面に見える
- 追加(受入): 左上バナー・左下debugは暗いチップ背景＋明色文字で、カメラ映像上でも読める
