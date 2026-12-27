# まなびの道具箱

[新着32本を開く](https://kohei20030510-source.github.io/schedule-optimizer/#new) ・ [ブラウザで全83本を使う](https://kohei20030510-source.github.io/schedule-optimizer/)

授業や自習で使える83本のツールをGitHub Pagesで公開しています。スマートフォンやパソコンのブラウザから、ダウンロードやログインなしで使えます。

[面談管理](https://kohei20030510-source.github.io/schedule-optimizer/#meetings) ・ [テスト分析レポート](https://kohei20030510-source.github.io/schedule-optimizer/#analysis) ・ [数学テスト編集室](https://kohei20030510-source.github.io/schedule-optimizer/#paper)

## 使い始める

一覧からツールを選び、架空の入力例を自分の内容に置き換えます。パソコンでは一覧で `/` キーを押すと検索欄に移れます。よく使うツールはカード右上のしおりで登録できます。

入力内容はブラウザ内で処理します。作業を続けたいときは、再読み込みやタブを閉じる前に各ツールでファイルに保存してください。URLを共有しても、開いたツールの入力内容や採点記録は相手に渡りません。

## オフラインで使う場合

[単体版のHTMLをダウンロード](https://github.com/kohei20030510-source/schedule-optimizer/raw/refs/heads/manabi-tools/dist/manabi-tools.html) して、保存したファイルをブラウザで開きます。ソースコードや動作テストも必要な場合は、[manabi-tools ブランチ](https://github.com/kohei20030510-source/schedule-optimizer/tree/manabi-tools) で［Code］から［Download ZIP］を選び、展開したフォルダの `index.html` を開きます。

![まなびの道具箱の検索欄とツール一覧](docs/catalog.png)

## 分野別の80本を使う

| 分野と使い方 | できることの例 |
| --- | --- |
| [塾の運営](docs/classroom.md) | 辞退を反映した面談の再調整、授業の繰り返し予定、月別の予算超過、代替ブースの検索、固定席と隣接条件のある座席配置 |
| [英語・教材](docs/study.md) | 苦手語の優先出題、解き直し、英文の通過時間、既習範囲を除外した日割り計画、復習日の繰り下げ、複数組の抽選 |
| [数学演習](docs/math.md) | 標準36形式と応用12形式、配点と解答欄の設定、1問ごとのヒント、部分点、復習と初回・直近の成績比較 |
| [大学・工学](docs/campus.md) | 測定値の規格判定、回帰分析の予測区間、減速比と効率、目標利益の逆算、履修案の比較と必要な評価点の計算 |
| [塾の事務](docs/office.md) | 請求と分割入金の照合、発注数の計算、体験授業からの再連絡、出願期限や同意書の管理 |
| [授業づくり](docs/teaching.md) | 授業の進行、宿題の直し、ペア交代、作文の評価、講師間の引き継ぎ、教材の作成、入試の配点換算 |
| [履修・研究](docs/college.md) | 卒業単位や履修順の確認、引用漏れの点検、研究発表の練習、立替精算、アンケート集計 |
| [工学演習](docs/engineering.md) | 梁の断面力図、回路や振動の応答、圧力損失、多層壁の温度、寸法公差と測定不確かさの計算 |

### 前の案を残して条件を比べる

1. ［GPAの試算］で現在の単位数と評価点を入力し、結果を計算します。作業名を「履修案 A」として［案を残す］を押します。
2. 条件を変えてもう一度計算し、［比較］の中で［現在と比較］を押します。入力、集計値、表の変更箇所を確認できます。表は同じ行番号で比べるので、順序を変えた場合はIDも確認してください。
3. ［この案を開く］で残した案を再利用できます。［作業を保存］で、現在の入力や進捗、残した案をまとめてJSONファイルに保存します。再開するときは同じツールの［読込］を選びます。

![履修条件を変えたときのGPAと必要単位数の差分](docs/compare.png)

[料金改定の計画画面](docs/fees.png) ・ [スマートフォン幅の英単語テスト](docs/mobile.png) ・ [数学の解き直し画面](docs/practice.png)

### 入力と保存

- 入力例から始め、必要な条件を詳細設定で変更します。［詳細を初期化］は追加条件を初期値に戻します。基本の条件を変更するときは、詳細設定に架空のIDや日付が残っていないか確認してください。
- 複数行の入力には［ファイル入力］も使えます。UTF-8のTXT・CSV・TSVを文字列として読み込みます。見出しは自動で除去しません。列の区切り方は各欄の例にそろえてください。引用符付きCSVの解釈やExcelブックの読込には対応していません。
- 案は各ツール8件まで、計算・採点・進捗の操作履歴は最大20回分です。［クリア］は入力を初期値に戻します。［新規］はそのツールの案と履歴も消去します。新しいクラスや別の案件を始めるときは先にファイルに保存し、［新規］を使ってください。
- 作業ファイルには操作履歴を含みません。編集中に保存した場合は、続きを入力して再計算します。再計算すると練習や作業の進捗は初期化されるので、残したい結果は先に［案を残す］で記録します。
- 8行以上の結果表では絞り込みができます。表のCSVとコピー・印刷には表示中の行が反映されます。他の表、集計値、グラフの対象は変わりません。個人に渡す場合は必要な表だけを書き出し、配布前に確認してください。
- ［予定をICS保存］は、日付が確定した予定をカレンダー用ファイルに出力します。時刻指定の予定は日本時間、時刻を指定しない予定は終日です。作成後の変更はカレンダーと同期されません。再度取り込む際は重複に注意してください。

## 面談・分析・テスト作成の専用ツール

### 面談管理

［面談枠・申込を編集］で［新しい面談を作る］を選び、面談時間を25分にします。「面談枠」には枠ID、日付、開始時刻、部屋IDを入力します。

```text
S1 2027-02-01 16:00 R1
S2 2027-02-01 16:30 R1
S3 2027-02-01 16:00 R2
```

「申込IDと希望する枠ID」には匿名の申込IDに続けて、希望順に枠IDを入力します。

```text
A01 S1 S2
A02 S1
A03 S3
```

固定欄を空にして［割り当てを再計算］を押すと、16時にA02がR1、A03がR2、16時30分にA01がR1に入ります。［固定・再調整］で確定済みの枠を固定できます。残りは希望枠に入れる人数を最大にし、その中で希望順位の合計が最も小さい案を選びます。

面談枠・申込は各120件までです。同室の重複は検出します。並行開催に必要な担当者は別途確保してください。

日程表はCSV、カレンダー用の予定はICSで保存できます。［個別連絡］では申込IDを選ぶと、案内文とその人の予定を取り出せます。ICSは日本時間が基準で、申込IDや空き枠を含みません。同じ部屋IDと開始日時の組を同一の予定として扱うため、複数拠点では部屋IDを分けてください。

[面談管理の画面を見る](docs/meetings.png)

### テスト分析レポート

［データを編集］で、設問ごとに単元、正解、配点を指定します。カンマ区切りのほか、表計算ソフトからタブ区切りのまま貼り付けられます。

```text
計算,A,5
計算,B,5
関数,C,10
```

解答欄には匿名IDと各問の解答を並べます。無解答は `-` で表せます。

```text
S01,A,B,-
S02,A,B,C
```

［集計する］を押すと20点満点で平均15点、関数の得点率は50%になります。S01を選ぶと、復習レポートに関数の問3が表示されます。

最大100問・100人です。全角英数字を半角にそろえて正解と照合し、大文字と小文字は区別します。数式の同値判定や記述答案の部分点には対応していません。

[テスト分析レポートの画面を見る](docs/analysis.png)

### 数学テスト編集室

入力例は試験時間20分、プリント番号128です。方程式と二次関数から各3問を1問5点で出題し、全6問・30点満点になります。12分野から大問を12題まで選び、大問ごとに1〜10問を設定できます。同じバージョンで保存した設定を読み込むと、問題を再現できます。

［問題］［解答・解説］［両方］から選び、A4のプレビューを確認して［印刷 / PDF］を押します。［採点］では正誤や部分点を手入力します。採点結果は設定ファイルに含まれないため、次の答案に移る前にCSVで保存してください。

[数学テスト編集室の画面を見る](docs/paper.png)

## 新着32本の直リンク

| 塾の事務 | 授業づくり | 履修・研究 | 工学演習 |
| --- | --- | --- | --- |
| [請求と入金の消し込み](https://kohei20030510-source.github.io/schedule-optimizer/#invoice-match) | [1コマの授業進行表](https://kohei20030510-source.github.io/schedule-optimizer/#lesson-design) | [卒業単位の区分別点検](https://kohei20030510-source.github.io/schedule-optimizer/#credits-audit) | [単純支持梁の反力と断面力](https://kohei20030510-source.github.io/schedule-optimizer/#beam) |
| [教材の在庫と発注](https://kohei20030510-source.github.io/schedule-optimizer/#stock-order) | [宿題の直しと再提出](https://kohei20030510-source.github.io/schedule-optimizer/#homework-log) | [前提科目と履修順](https://kohei20030510-source.github.io/schedule-optimizer/#prerequisites) | [直並列回路の電流と電力](https://kohei20030510-source.github.io/schedule-optimizer/#resistors) |
| [貸出と返却の管理](https://kohei20030510-source.github.io/schedule-optimizer/#loan-tracker) | [ペア練習の交代表](https://kohei20030510-source.github.io/schedule-optimizer/#peer-rounds) | [引用と参考文献の照合](https://kohei20030510-source.github.io/schedule-optimizer/#citation-check) | [直列RLC回路の周波数応答](https://kohei20030510-source.github.io/schedule-optimizer/#rlc) |
| [体験授業の進捗管理](https://kohei20030510-source.github.io/schedule-optimizer/#trial-followup) | [記述・作文の観点別評価](https://kohei20030510-source.github.io/schedule-optimizer/#rubric) | [グループ課題の工程表](https://kohei20030510-source.github.io/schedule-optimizer/#critical-path) | [ばね振動系の周波数応答](https://kohei20030510-source.github.io/schedule-optimizer/#vibration) |
| [出願・納付の期限管理](https://kohei20030510-source.github.io/schedule-optimizer/#application-deadlines) | [講師間の引き継ぎ台帳](https://kohei20030510-source.github.io/schedule-optimizer/#handover) | [ゼミ発表のリハーサル](https://kohei20030510-source.github.io/schedule-optimizer/#talk-rehearsal) | [管内流れと圧力損失](https://kohei20030510-source.github.io/schedule-optimizer/#pipe) |
| [講座の定員と繰り上げ](https://kohei20030510-source.github.io/schedule-optimizer/#course-waitlist) | [関数グラフの板書作成](https://kohei20030510-source.github.io/schedule-optimizer/#function-plot) | [通学定期と都度運賃の比較](https://kohei20030510-source.github.io/schedule-optimizer/#commuter-pass) | [多層壁の熱抵抗と温度](https://kohei20030510-source.github.io/schedule-optimizer/#wall) |
| [印刷部数と費用の見積もり](https://kohei20030510-source.github.io/schedule-optimizer/#print-estimate) | [入試配点の方式別換算](https://kohei20030510-source.github.io/schedule-optimizer/#entrance-score) | [研究費の立替精算](https://kohei20030510-source.github.io/schedule-optimizer/#expense-split) | [寸法公差の積み上げ](https://kohei20030510-source.github.io/schedule-optimizer/#tolerance-stack) |
| [配布物と同意書の回収確認](https://kohei20030510-source.github.io/schedule-optimizer/#form-collection) | [縦書き原稿用紙の作成](https://kohei20030510-source.github.io/schedule-optimizer/#writing-grid) | [複数回答のクロス集計](https://kohei20030510-source.github.io/schedule-optimizer/#survey-cross) | [測定不確かさの合成](https://kohei20030510-source.github.io/schedule-optimizer/#uncertainty) |

関数や工学演習の折れ線グラフは［グラフをSVGで保存］で書き出せます。原稿用紙は印刷時に用紙部分だけを出力します。各ツールの上限や算出方法は上の分野別ガイドで確認してください。

## これまでの分野別ツール48本

| 塾の運営 | 英語・教材 | 数学演習 | 大学・工学 |
| --- | --- | --- | --- |
| 面談枠の自動割り当て | 英単語テスト作成 | 確率の問題作成 | 製図の尺度換算 |
| 授業の時間割作成 | 英文の読解速度と正答率 | 数列の問題作成 | はめあいの判定 |
| 料金改定の比較 | 英文の穴埋め問題作成 | 二次関数の問題作成 | 実験データの基本統計 |
| 保護者向け授業報告 | 語句の並べ替え問題作成 | 三角比の問題作成 | 最適消費量の計算 |
| 設問別の正答率 | 問題集の日割り計画 | 整式の余りの問題作成 | 名目・実質成長率の比較 |
| シフトの重複チェック | 復習スケジュール作成 | 微分・積分の問題作成 | レポートの文字数確認 |
| 出席率の集計 | 英文の頻出語ランキング | 整数の問題作成 | 回帰直線と相関係数 |
| 講師の勤務時間集計 | 英単語の4択テスト作成 | 方程式の問題作成 | 工学の単位換算 |
| 振替授業の候補検索 | 英文と和訳の対訳表 | 指数・対数の問題作成 | トルクと動力の換算 |
| 得点分布と偏差値 | 模試の大問別時間配分 | ベクトルの問題作成 | 損益分岐点の試算 |
| 座席の自動配置 | 苦手分野の復習配分 | 場合の数の問題作成 | GPAの試算 |
| 講習のコマ数と週別計画 | 問題番号の抽選 | 複素数の問題作成 | 期末試験の必要点数 |

結果はコピーや印刷ができ、表はCSVで保存できます。解答付きの教材で問題だけを配る場合は、解答を閉じた状態で印刷してください。大学の成績計算には所属先の評価条件を使い、工学の計算結果は実際の規格や使用条件と照合してください。

## データの扱い

- 入力内容はブラウザ内で処理します。アプリが自動保存するのはお気に入りのツールIDだけです。実名や学籍番号は避け、仮のIDを使ってください。
- すべてのツールで同じタブ内の作業を保持します。再読み込みや終了の前に、必要なデータを各ツールのJSONファイルに保存してください。面談管理では再計算済みの条件が保存され、編集した連絡文は含まれません。
- 共有端末では利用が終わったら［使い方］を開き、［このタブの作業内容を消去］を選びます。保存したファイルやクリップボードの内容と、お気に入りは残ります。
- テスト分析の個人別表示では、印刷とCSVは選択した人の分だけです。JSONには全員の解答が含まれます。保存ファイルは暗号化されていません。配布前に内容を確認し、授業データや第三者の教材を公開リポジトリに含めないでください。

## 開発と検証

プログラムと入力例の作成に生成AIを使用しています。収録している問題と入力例は動作確認や練習に使えるように作成しました。授業や採点で使う場合は、問題文・解答・配点の確認をお願いします。

`tools/` に分野別の計算処理、`workshops/` に80本の詳細設定・記録・比較・練習機能、`studios/` に専用3本の画面と処理、`tests/` にテストがあります。Node.js 24 を用意し、`index.html` があるフォルダで次のコマンドを実行します。追加パッケージは不要です。

```sh
node scripts/build.js
node --test
```

1つ目のコマンドで画像・CSS・JavaScriptを埋め込んだ単体版 `dist/manabi-tools.html` を生成します。2つ目ではソースと単体版の一致、入力チェック、保存と復元、面談の割り当て、採点、数学の解答などを検証します。コードの変更後は単体版を再生成し、通常版と単体版で上の入力例、保存と読込、印刷プレビューを確認してください。

### 公開版を更新する場合

GitHub Pagesは `gh-pages` ブランチのルートを配信します。更新時は `manabi-tools` ブランチでテストした `dist/manabi-tools.html` を、`gh-pages` の `index.html` として配置し、`.nojekyll` を残します。ソースの更新だけでは公開版は変わりません。

### 任意のブラウザテスト

Python 3、Playwright、Chromium、Popplerの `pdftotext`、日本語フォントを使います。Popplerと日本語フォントを用意した後、Pythonの仮想環境で以下を実行します。

```sh
python -m pip install playwright
python -m playwright install chromium
python scripts/browser_check.py
```

既存のChromiumを使う場合は、2行目を省き、3行目に `--chromium` と実行ファイルのパスを追加できます。テスト中は端末内で確認用サーバーが動きます。通常版と単体版の全83本で、入力例と作業の保存・再読込を試します。分野別の80本では案の比較や操作の取消、専用ツールでは個人別出力や印刷結果も確認します。
