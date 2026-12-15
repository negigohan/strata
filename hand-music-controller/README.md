# hand-music-controller

Webカメラでの両手の動きで、クラシック音楽（モーツァルト「ロンド・ラ・トルコ K.331 3楽章」）の
テンポと音量を操作するブラウザアプリ。

## 動作条件
- Windows + Chrome/Edge（Chromium系）
- Webカメラ（前面カメラ、640x480）
- 音声出力

## セットアップ（資産ダウンロード）
```powershell
cd C:\Users\owner\Desktop\strata\hand-music-controller
powershell -File setup_assets.ps1
```
- MediaPipe Hand Landmarker モデル（7.8MB）→ `assets/models/hand_landmarker.task`
- GeneralUser GS SoundFont（32MB, 無料・再配布条件は README を参照）→ `assets/soundfont/GeneralUser-GS.sf2`
- js-synthesizer / libfluidsynth は `assets/vendor/` に同梱済み

## 起動
```powershell
python -m http.server 8765 --bind 127.0.0.1
```
Chrome/Edge で `http://localhost:8765/index.html` を開き、**ページを一度クリック**すると音声とカメラが初期化される
（ブラウザ制約）。カメラ許可を求められるので許可する。
初期化に失敗すると右下に警告（権限拒否/カメラ無し/他アプリ使用中/file://）が表示され、
**再度クリックで再試行**できる。権限を拒否した場合はアドレスバーのサイト設定でカメラを「許可」に変えてから再クリック。

## 操作（PLAN.md と同じ仕様）
- 両手とも手のひらを表にする → 即時再生開始（カメラへ手のひらを見せることではない）
- 両手とも裏の状態で拳を作る → 即時停止（停止中は往復してもテンポ・音量は変わらない）
- 右手の往復 → テンポ ±10 BPM（60〜180、初期 120）
- 左手の往復 → 音量 ±10%（0〜100%、初期 80%）
- 往復 = 片側振幅が画面高さの 5.0% 以上、完結 0.12〜1.6 秒、発火間隔 0.15 秒
- 増減の向き = 振り始める前の表・裏で判定（表=+ / 裏=−）。途中で表・裏判定が揺れてもよい
- 画面右下の「リセット」ボタン（クリック）で BPM120・音量80%
- 鏡像表示なので、画面の左右は自分の見え方と一致する

## 検出ロジック（PLAN.md §16）
- 鏡像空間: landmark を x→1−x かつ z→−z に変換（奥行と左右の180度反転。画面へ指差すと描画の手は画面奥を向く）
- 表: 指が開いていて、親指がその手の左右と同じ側にある（右手は親指が右、左手は親指が左）
- 裏: 指が開いていて、親指がその手の左右と反対側にある
- 拳: 裏の状態で指が閉じている場合だけ停止用の拳とする（worldLandmarks の指伸展率・指先掌距離に、指先の集まり具合と親指の寄り具合を加えた複合判定。デバッグ表示の ext / tip / spr / thu で確認できる）。表の状態では拳と判定しない
- 掌法線はジェスチャー判定には使わず、爪・掌紋など描画の面表現だけに使う
- 激しい動きで検出が一瞬途切れても、描画だけ最大180ms保持して速度方向へ外挿する（判定には使わない）
- 左右判定: 2手検出時はミラー空間の x 順（x大＝画面右＝自分の右手）。单手時のみ handedness ラベル＋反転補正（未ミラー流の前面カメラ）
- 肉付きアニメーション: 骨骼線ではなく掌ポリゴン＋指/母指カプセルの肌描画。表・裏・拳でティント色と掌中心の向き矢印を表示

## mock モード（カメラなしの検証）
`http://localhost:8765/index.html?mock=1`
キー割り当て: q=右手表往復 / w=右手裏往復 / a=左手表往復 / s=左手裏往復 / d=両手表 / f=両手拳 / g=両手開掌 / p=キャンバススナップショットPNG保存（描画確認用）

## デバッグ表示（カメラ映像）
`http://localhost:8765/index.html?debug=1`
カメラ映像を**全面ミラー表示**し、肉付き手のアニメをその上に重ねる。「カメラが手を映しているか」の確認用。
**v キー**で表示/非表示を切替（カメラモード時）。

## 既知の調整点
- 基準位置追従は「振幅の半分未満のドリフトのみ吸収」に変更（60fps で往復が打ち消される問題の修正）。連続往復の実カメラ感度は要検証
- 実装計画にない自己判断追加: mock モード、デバッグ HUD、テンポ再適用タイマー（ループ時に MIDI 元テンポへ戻る対策）、`p` キーのスナップショット、debug の baseY/peak 表示

## ライセンス
- 演奏曲: Mutopia Project（Public Domain, IMSLP 由来）`assets/midi/KV331_3_RondoAllaTurca.rdf`
- SoundFont: GeneralUser GS（S. Christian Collins 作、無償利用可・改変なしの再配布条件）
  https://github.com/mrbumpy409/GeneralUser-GS
- js-synthesizer: BSD-3-Clause, libfluidsynth: LGPL 2.1（`assets/vendor/LICENSE*`）
- MediaPipe: Apache-2.0（CDN 利用）
