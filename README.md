# まなびの道具箱

[新着30本を開く](https://kohei20030510-source.github.io/schedule-optimizer/#pro) ・ [応用20本を開く](https://kohei20030510-source.github.io/schedule-optimizer/#advanced) ・ [ブラウザで全200本を使う](https://kohei20030510-source.github.io/schedule-optimizer/)

授業や自習で使える200本のツールをGitHub Pagesで公開しています。スマートフォンやパソコンのブラウザから、ダウンロードやログインなしで使えます。

[面談管理](https://kohei20030510-source.github.io/schedule-optimizer/#meetings) ・ [テスト分析レポート](https://kohei20030510-source.github.io/schedule-optimizer/#analysis) ・ [数学テスト編集室](https://kohei20030510-source.github.io/schedule-optimizer/#paper) ・ [板書・ノートのPDF化](https://kohei20030510-source.github.io/schedule-optimizer/#note-pdf)

## 新着30本の直リンク

[塾の実務](https://kohei20030510-source.github.io/schedule-optimizer/#pro-branch) ・ [授業・教材](https://kohei20030510-source.github.io/schedule-optimizer/#pro-pedagogy) ・ [情報科学](https://kohei20030510-source.github.io/schedule-optimizer/#pro-computing) ・ [統計・研究](https://kohei20030510-source.github.io/schedule-optimizer/#pro-inference) ・ [工学・物理](https://kohei20030510-source.github.io/schedule-optimizer/#pro-dynamics)

［新着30本］を開き、分野を選びます。どのツールも架空の入力例ですぐに操作できます。［案を残す］で元の条件を控えてから、予算や試験の枠、分析条件などを変えて結果を比べられます。以前の追加分は［使い方］の一覧から開けます。

![新着30本と分野別の絞り込み](docs/pro.png)

### [塾の実務 8本](https://kohei20030510-source.github.io/schedule-optimizer/#pro-branch)

[入力例・操作方法・計算の前提](docs/branch.md)

| ツール | できること |
| --- | --- |
| [校舎間の教材移送と費用最適化](https://kohei20030510-source.github.io/schedule-optimizer/#branch-transfer) | 不足校へ余剰教材を回し、直送と中継を含めた最安の移送順・配送料・残数を計算します。 |
| [校舎別の広告効果と予算配分](https://kohei20030510-source.github.io/schedule-optimizer/#ad-budget) | 広告費を増やしたときの入塾見込と利益の変化を比べ、受入枠・配分上限を守って予算を配ります。 |
| [欠席の連鎖と曜日の偏り検知](https://kohei20030510-source.github.io/schedule-optimizer/#attendance-alert) | 休講を除いた連続欠席、特定の曜日への集中、直近の変化を分けて、事情を確認したい生徒を絞ります。 |
| [履修者の重複を避ける試験時間割](https://kohei20030510-source.github.io/schedule-optimizer/#exam-coloring) | 同じ生徒が受ける選択科目を別の枠に配置し、使用枠数と休憩が短い組み合わせを減らします。 |
| [備品の故障分析と予防交換計画](https://kohei20030510-source.github.io/schedule-optimizer/#asset-reliability) | 自習用PCなど同種機器の故障履歴と稼働中の期間から、故障リスクと交換間隔ごとの費用を推定します。 |
| [保護者アンケートの優先改善マップ](https://kohei20030510-source.github.io/schedule-optimizer/#family-survey) | 重要度と満足度を四つの領域に分け、回答者の組み合わせが変わっても改善候補が安定するか検証します。 |
| [保護者連絡の差し込みと宛先照合](https://kohei20030510-source.github.io/schedule-optimizer/#family-merge) | 名簿と予定の宛先・表示名・連絡可否を照合して、面談や振替のお知らせを家庭ごとに確認し、1件ずつ取り出します。 |
| [二重採点の公平な担当割当](https://kohei20030510-source.github.io/schedule-optimizer/#grading-roster) | 科目・担当不可・上限を守り、同じ答案の二重採点を別の人に分けます。講師別の担当票も作れます。 |

### [授業・教材 4本](https://kohei20030510-source.github.io/schedule-optimizer/#pro-pedagogy)

[入力例・操作方法・計算の前提](docs/pedagogy.md)

| ツール | できること |
| --- | --- |
| [別版の問題冊子と解答記号の復元](https://kohei20030510-source.github.io/schedule-optimizer/#exam-forms) | 大問と選択肢の並びが違う冊子を作成し、版ごとの回答を元の設問順・選択肢に戻して採点します。 |
| [異なる模試の等百分位換算](https://kohei20030510-source.github.io/schedule-optimizer/#score-link) | 満点や難度が違う2回の模試で、集団内の同じ順位に相当する得点を推定し、標本による幅も表示します。 |
| [誤答パターンの発見と補習グループ抽出](https://kohei20030510-source.github.io/schedule-optimizer/#error-rules) | 1〜2項目のつまずきと一緒に起きやすい別の誤答を探し、該当者と比較対象を抽出します。 |
| [動かせる作図と交点の検証](https://kohei20030510-source.github.io/schedule-optimizer/#compass-board) | 点・直線・円から図形を組み立て、点を動かして交点や長さの変化を確かめます。作図手順の再生にも対応。 |

### [情報科学 4本](https://kohei20030510-source.github.io/schedule-optimizer/#pro-computing)

[入力例・操作方法・計算の前提](docs/computing.md)

| ツール | できること |
| --- | --- |
| [16ビット仮想CPUと命令トレース](https://kohei20030510-source.github.io/schedule-optimizer/#chip-step) | 短いプログラムを書き、レジスタ・ビット列・メモリが命令ごとにどう変化するかを前後にたどります。 |
| [OSのプロセス実行順と待ち時間](https://kohei20030510-source.github.io/schedule-optimizer/#os-dispatch) | 到着順・最短残り時間・ラウンドロビン・最高応答比の実行区間と、切替の負担や応答の遅れを比較します。 |
| [文法の曖昧性と構文木の探索](https://kohei20030510-source.github.io/schedule-optimizer/#parse-forest) | 自分で書いた文法から可能な構文木の数を求め、文の一部や別の解釈を選んで枝分かれを追えます。 |
| [画像の減色と誤差拡散の実験](https://kohei20030510-source.github.io/schedule-optimizer/#pixel-palette) | 写真の代表色を抽出し、色を減らしたときに生じる階調の段差をディザ処理の有無で比べます。 |

### [統計・研究 7本](https://kohei20030510-source.github.io/schedule-optimizer/#pro-inference)

[入力例・操作方法・計算の前提](docs/inference.md)

| ツール | できること |
| --- | --- |
| [生存時間解析とログランク検定](https://kohei20030510-source.github.io/schedule-optimizer/#survival-curve) | 試験終了まで故障しなかった機器も含めて残存率を推定し、2条件の寿命を同じ観測期間で比較します。 |
| [一元配置分散分析と多重比較](https://kohei20030510-source.github.io/schedule-optimizer/#group-anova) | 3群以上の測定値のばらつきと平均を比べ、どの組の差が大きいかを多重性を考慮して確認します。 |
| [ROC・適合率再現率曲線と判定しきい値](https://kohei20030510-source.github.io/schedule-optimizer/#roc-threshold) | 検査スコアから見逃しと誤検出の費用を比べ、感度の下限を満たす判定条件を探します。 |
| [二値ロジスティック回帰とオッズ比](https://kohei20030510-source.github.io/schedule-optimizer/#odds-model) | 製造条件など複数の測定値から成功率をモデル化し、他の条件を一定にしたときのオッズ比と推定の不確かさを求めます。 |
| [メタ分析とフォレストプロット](https://kohei20030510-source.github.io/schedule-optimizer/#meta-forest) | 複数の研究の推定値と標準誤差を統合し、結果のばらつきや特定の研究を外したときの変化を確認します。 |
| [時系列の変化点と区間比較](https://kohei20030510-source.github.io/schedule-optimizer/#change-points) | センサーの記録を平均がほぼ一定の区間に分け、変化の位置と大きさを比較します。指定した区間数での最適な分割も調べられます。 |
| [要因実験の主効果と交互作用](https://kohei20030510-source.github.io/schedule-optimizer/#factorial-design) | 温度や圧力など2水準の条件を組み合わせ、どの要因が応答を変えるか、他の条件で効果が逆転しないかを調べます。 |

### [工学・物理 7本](https://kohei20030510-source.github.io/schedule-optimizer/#pro-dynamics)

[入力例・操作方法・計算の前提](docs/dynamics.md)

| ツール | できること |
| --- | --- |
| [二重振り子の非線形運動](https://kohei20030510-source.github.io/schedule-optimizer/#double-pendulum) | 初期角を少しずらした2組を同時に動かし、先端の軌跡とエネルギー保存を調べます。 |
| [連成ばねの固有モード解析](https://kohei20030510-source.github.io/schedule-optimizer/#spring-modes) | ばねでつないだ複数の質点の振動数と形状を求め、初期変位・速度による自由振動を再構成します。 |
| [風と空気抵抗のあるボールの軌道](https://kohei20030510-source.github.io/schedule-optimizer/#ball-flight) | ボールの寸法と質量から抗力と揚力を計算し、飛行中の速度や着地位置を真空中の軌道と比べます。 |
| [多重スリットの回折と干渉](https://kohei20030510-source.github.io/schedule-optimizer/#slit-optics) | 単スリットの包絡と複数のスリットの干渉を重ね、2波長の明線のずれや欠級を調べます。 |
| [点電荷の電位と電気力線](https://kohei20030510-source.github.io/schedule-optimizer/#electric-field) | 正負の点電荷を平面上に配置し、電位の正負や電場の大きさ、電気力線の向きを調べます。 |
| [平面ロボットアームの逆運動学](https://kohei20030510-source.github.io/schedule-optimizer/#robot-arm) | 手先の経路が届く範囲にあるかを区間ごとに判定し、2関節の角度と角速度を計算します。 |
| [カルマンフィルタでの位置推定](https://kohei20030510-source.github.io/schedule-optimizer/#kalman-track) | 時刻と平面座標の記録から、欠測や外れ値を考慮して位置と速度を推定し、平滑化した軌跡と比べます。 |

## 応用20本の直リンク

[塾・演習](https://kohei20030510-source.github.io/schedule-optimizer/#advanced-academy) ・ [数式・最適化](https://kohei20030510-source.github.io/schedule-optimizer/#advanced-logic) ・ [機械学習](https://kohei20030510-source.github.io/schedule-optimizer/#advanced-models) ・ [工学実験](https://kohei20030510-source.github.io/schedule-optimizer/#advanced-physics)

［応用20本］を開いて分野を選びます。各ツールには架空の入力例があり、グラフの観測点を動かしたり、計算の途中経過を確認したりできます。計算はブラウザ内で行います。

![応用ツールの一覧と絞り込み](docs/advanced.png)

### [塾・演習 6本](https://kohei20030510-source.github.io/schedule-optimizer/#advanced-academy)

[教室運営と個別演習](docs/academy.md) ・ [解答用紙と画像採点](docs/scanner.md)

| ツール | できること |
| --- | --- |
| [教室・講師・生徒の同時割当と再編](https://kohei20030510-source.github.io/schedule-optimizer/#timetable-repair) | 確定済みの授業を固定して、時間帯・講師・教室をまとめて再配置し、元の予定との差を確認します。 |
| [項目反応理論の個別演習](https://kohei20030510-source.github.io/schedule-optimizer/#adaptive-quiz) | 解くたびに理解度の見積もりを更新し、次の1問を選びます。誤答は解説と一緒に見直せます。 |
| [忘却曲線の推定と復習予約](https://kohei20030510-source.github.io/schedule-optimizer/#memory-fit) | 項目別の解答履歴から記憶の半減期を推定し、次の復習日を予約します。正誤を記録して計画を更新できます。 |
| [塾の月次収支と資金不足リスク](https://kohei20030510-source.github.io/schedule-optimizer/#academy-risk) | 生徒数と講習参加のばらつきから月ごとの売上や講師費を試算し、資金が尽きる割合と必要な備えを調べます。 |
| [質問待ち時間と講師配置の比較](https://kohei20030510-source.github.io/schedule-optimizer/#question-queue) | 質問が集中する時間を再現し、現行と変更案の待ち時間・未対応数・時間内の対応率を比較します。 |
| [マークシートの画像読取と採点](https://kohei20030510-source.github.io/schedule-optimizer/#sheet-scan) | 専用の解答用紙を作り、写真の傾きや遠近を補正してマークを読み取ります。二重マークは保留できます。 |

### [数式・最適化 3本](https://kohei20030510-source.github.io/schedule-optimizer/#advanced-logic)

[式の書き方と計算例](docs/logic.md)

| ツール | できること |
| --- | --- |
| [方程式の途中式チェック](https://kohei20030510-source.github.io/schedule-optimizer/#equation-audit) | 分母を払う操作や両辺の二乗で、どの行から実数解が増減したかを分数・根号のまま比較します。 |
| [数式の記号微分と接線](https://kohei20030510-source.github.io/schedule-optimizer/#symbolic-slope) | 式を構文解析して積・商・合成関数の微分手順を示し、グラフ上で接線を動かせます。 |
| [線形計画と整数最適化](https://kohei20030510-source.github.io/schedule-optimizer/#linear-program) | 資材や時間の制約の下で利益最大・費用最小の配分を求め、実行可能領域と探索記録を確認します。 |

### [機械学習 5本](https://kohei20030510-source.github.io/schedule-optimizer/#advanced-models)

[入力データと指標の読み方](docs/models.md)

| ツール | できること |
| --- | --- |
| [得点の時系列予測と精度検証](https://kohei20030510-source.github.io/schedule-optimizer/#score-forecast) | 自分の過去の得点から次回の目安を計算し、過去の各回で直前の点や移動平均よりもよく当たったか検証します。 |
| [主成分分析とバイプロット](https://kohei20030510-source.github.io/schedule-optimizer/#pca-map) | 複数の測定項目を少数の軸にまとめ、試料の位置と各項目の方向、残した成分からの復元誤差を調べます。 |
| [クラスタリングと分離度の診断](https://kohei20030510-source.github.io/schedule-optimizer/#cluster-lab) | 数値の近い試料を分類し、中心や境界付近の点を図で確認。群の数を変えたときのまとまりを比較します。 |
| [決定木の学習と判定経路](https://kohei20030510-source.github.io/schedule-optimizer/#tree-lab) | 測定値から試料を分類する規則を学習し、検証用データでの誤分類や新しい試料がたどる枝を追跡します。 |
| [非線形回帰とパラメータ推定](https://kohei20030510-source.github.io/schedule-optimizer/#curve-fit) | 指数緩和・ロジスティック・ガウス型の曲線を測定値に当てはめ、残差や推定の不確かさ、反復の収束を調べます。 |

### [工学実験 6本](https://kohei20030510-source.github.io/schedule-optimizer/#advanced-physics)

[数値解析の条件と検算](docs/physics.md) ・ [3D機構の操作と計算式](docs/mechanism.md)

| ツール | できること |
| --- | --- |
| [平面応力の有限要素解析](https://kohei20030510-source.github.io/schedule-optimizer/#elastic-mesh) | 板を三角形に分割し、荷重による変形、各要素の応力、支点反力と力のつり合いを確かめます。 |
| [ふた駆動キャビティの流れ](https://kohei20030510-source.github.io/schedule-optimizer/#cavity-flow) | 上壁を動かした正方形容器の中で渦が育つ様子を、速度ベクトル・相対圧力・中央断面で調べます。 |
| [平板の非定常熱伝導](https://kohei20030510-source.github.io/schedule-optimizer/#thermal-plate) | 辺ごとの温度固定と断熱を切り替え、板の温度分布を時刻ごとに確認します。中央だけを加熱した初期状態にも対応します。 |
| [PID自動調整と応答比較](https://kohei20030510-source.github.io/schedule-optimizer/#pid-tuning) | むだ時間や操作量の制限を持つ制御対象で、手動調整と自動探索の応答・偏差・飽和時間を比べます。 |
| [回路網の直流・過渡解析](https://kohei20030510-source.github.io/schedule-optimizer/#circuit-lab) | 抵抗、コイル、コンデンサと電源をつなぎ、接続図上の電位・電流を時刻ごとに読み取ります。 |
| [3Dスライダクランクの運動解析](https://kohei20030510-source.github.io/schedule-optimizer/#slider-crank) | 回転を往復運動に変える機構を立体で動かし、死点、変位、速度、加速度を角度ごとに読み取ります。 |

工学実験は学習用のモデルです。実際の強度や安全性を保証するものではありません。得点や収支の予測は入力と仮定によって変わります。画像採点はこのツール専用の用紙に対応し、返却前に原本との照合が必要です。

## [以前に追加した50本の一覧](https://kohei20030510-source.github.io/schedule-optimizer/#plus)

[塾の現場](https://kohei20030510-source.github.io/schedule-optimizer/#plus-school) ・ [教科指導](https://kohei20030510-source.github.io/schedule-optimizer/#plus-lessons) ・ [学生生活](https://kohei20030510-source.github.io/schedule-optimizer/#plus-undergrad) ・ [調査・分析](https://kohei20030510-source.github.io/schedule-optimizer/#plus-research) ・ [工学・設計](https://kohei20030510-source.github.io/schedule-optimizer/#plus-design)

［以前の50本］を開き、［塾の現場］などの分野を選ぶと、その分野に絞れます。スマートフォンでは［使い方］からも開けます。リンクを共有しても入力した内容は含まれません。

![以前の50本と分野別の絞り込み](docs/plus.png)

### [塾の現場 13本](https://kohei20030510-source.github.io/schedule-optimizer/#plus-school)

[入力例と使い方](docs/school.md)

| ツール | できること |
| --- | --- |
| [教室と設備の自動割り振り](https://kohei20030510-source.github.io/schedule-optimizer/#room-routing) | 教室の定員と必要な設備を照合し、使用不可時間や入れ替え時間を避けて各授業の部屋を決めます。 |
| [自習室の混雑と空席予測](https://kohei20030510-source.github.io/schedule-optimizer/#study-hall) | 時間帯別に席の過不足を求め、追加で何人が何分続けて利用できるかを調べます。 |
| [お迎えと引き渡しの照合](https://kohei20030510-source.github.io/schedule-optimizer/#pickup-desk) | お迎え予定と来訪者のIDを照合し、登録外の来訪や当日保留、予定時刻を過ぎた未着を整理します。 |
| [送迎バスの乗降表](https://kohei20030510-source.github.io/schedule-optimizer/#bus-manifest) | 停留所ごとに誰が降りて誰が乗るかをまとめ、途中の区間で座席が不足しないか確認します。 |
| [模試の匿名採点番号と返却表](https://kohei20030510-source.github.io/schedule-optimizer/#exam-codes) | 受験者に採点用の別番号を割り振り、採点係用の一覧を分けます。採点後は番号からクラス別の返却表を作れます。 |
| [答案袋の受け渡し監査](https://kohei20030510-source.github.io/schedule-optimizer/#answer-bags) | 回収した答案袋が今どこにあるかを追跡し、枚数の変化や受け渡し記録の抜け、到着遅れを確認します。 |
| [電話の折り返し管理](https://kohei20030510-source.github.io/schedule-optimizer/#callback-list) | 希望時間帯や不在後の待ち時間、担当の予定をもとに、折り返し電話の順番を組みます。 |
| [年間授業日と休講の調整](https://kohei20030510-source.github.io/schedule-optimizer/#class-calendar) | 曜日ごとの授業から休校日を除いて講座ごとの実施日を展開し、年間目標との差を確認します。 |
| [代講の一括手配](https://kohei20030510-source.github.io/schedule-optimizer/#cover-duty) | 講師の欠勤時に、空き時間・科目・引き受け上限から代講候補を絞り、依頼文と確定済みの予定を分けます。 |
| [講師研修の受講要件と更新](https://kohei20030510-source.github.io/schedule-optimizer/#staff-training) | 役割ごとの必須研修と修了記録を照合し、未受講や期限切れ、更新間近の講師をまとめます。 |
| [忘れ物と捜索届の照合](https://kohei20030510-source.github.io/schedule-optimizer/#lost-found) | 預かり品と紛失の申告から種類や日付、色、場所の一致する候補を示し、保管日数と返却状況を整理します。 |
| [入塾時期別の継続率](https://kohei20030510-source.github.io/schedule-optimizer/#retention) | 入塾した月ごとにその後の在籍人数と継続率を追跡し、退塾理由や目標未達の時期を調べます。 |
| [家庭単位の連絡先の整理](https://kohei20030510-source.github.io/schedule-optimizer/#family-mail) | 共通のお知らせを家庭ごとに1件にまとめ、連絡停止や宛先の重複を取り除いて連絡候補を作ります。 |

### [教科指導 12本](https://kohei20030510-source.github.io/schedule-optimizer/#plus-lessons)

[入力例と使い方](docs/lessons.md)

| ツール | できること |
| --- | --- |
| [漢字の文脈読み書き](https://kohei20030510-source.github.io/schedule-optimizer/#kanji-context) | 例文の指定箇所を読みか書きの問題に変え、送り仮名を含めた練習や同音異義語の復習ができます。 |
| [国語の抜き出し問題作成](https://kohei20030510-source.github.io/schedule-optimizer/#passage-evidence) | 本文と模範解答を照合し、抜き出す字数や段落内の位置を自動で付けた問題と解説を作ります。 |
| [英語の五文型と文の要素](https://kohei20030510-source.github.io/schedule-optimizer/#sentence-pattern) | 句ごとに役割を指定した英文から、修飾語を除いた文型と、目的語・補語を見分ける問題を作ります。 |
| [英語の動詞変化表と練習](https://kohei20030510-source.github.io/schedule-optimizer/#verb-forms) | 動詞の主要な形を一覧にし、変化の型や練習する欄を指定して書き込み用の表を作ります。 |
| [歴史年表と年代の整序](https://kohei20030510-source.github.io/schedule-optimizer/#event-timeline) | 出来事を年代順に整理し、紀元前をまたぐ年数、世紀、前後関係を確かめる教材にします。 |
| [時差と現地到着時刻の演習](https://kohei20030510-source.github.io/schedule-optimizer/#world-clock) | 出発地と乗継地の時差を使い、日付をまたぐ到着時刻と現地の乗り継ぎを順に計算します。 |
| [気温と降水量の資料読解](https://kohei20030510-source.github.io/schedule-optimizer/#climate-chart) | 月別の気温と降水量を2地点までグラフ化し、年較差や降水の季節性を読み取る練習をします。 |
| [凸レンズの像と光の道筋](https://kohei20030510-source.github.io/schedule-optimizer/#lens-image) | 物体の位置を変え、実像・虚像の違い、像のできる位置や倍率を光線図で確認します。 |
| [初期微動と地震発生時刻](https://kohei20030510-source.github.io/schedule-optimizer/#seismic-wave) | P波とS波の到着時刻から初期微動継続時間や震源距離を求め、観測点ごとの発生時刻のずれを比べます。 |
| [出会いと追いつきの旅人算](https://kohei20030510-source.github.io/schedule-optimizer/#journey-graph) | 出発の遅れと途中休憩を反映し、2人が同じ位置になる時刻や地点をダイヤグラムで読み解きます。 |
| [誤答原因と再発の記録](https://kohei20030510-source.github.io/schedule-optimizer/#mistake-map) | 生徒・単元・原因ごとに同じつまずきの再発や解消を追い、確認の必要な項目と対策を一覧にします。 |
| [出題範囲と制限時間からの小テスト編成](https://kohei20030510-source.github.io/schedule-optimizer/#quiz-blueprint) | 手持ちの問題から、単元ごとの必要数と時間を守って配点合計が最大になる組を探し、解答付きの教材を作ります。 |

### [学生生活 7本](https://kohei20030510-source.github.io/schedule-optimizer/#plus-undergrad)

[入力例と使い方](docs/undergrad.md)

| ツール | できること |
| --- | --- |
| [講義録音の区間再生と時刻メモ](https://kohei20030510-source.github.io/schedule-optimizer/#audio-notes) | 音声を聞きながらメモを付け、復習したい箇所だけを指定した速さで繰り返し再生します。 |
| [課題の締切と作業時間の配分](https://kohei20030510-source.github.io/schedule-optimizer/#assignment-load) | 複数の締切と曜日ごとの空き時間から、どの日に何分取り組むかと不足時間を割り出します。 |
| [ゼミの分割開催と参加者の配分](https://kohei20030510-source.github.io/schedule-optimizer/#shared-slot) | 全員が集まれないときに別日の2回開催を検討し、参加できる人数が最も多い出席案を作ります。 |
| [専門用語の表記ゆれ校正](https://kohei20030510-source.github.io/schedule-optimizer/#term-proof) | 自分の用語辞書で表記をそろえ、修正案と変更した行の前後を見比べます。 |
| [RIS文献台帳と重複チェック](https://kohei20030510-source.github.io/schedule-optimizer/#ris-library) | 図書館などのRIS出力から書誌台帳と文献リストを作り、DOIの重複や未記入の項目を探します。 |
| [学費と生活費の資金計画](https://kohei20030510-source.github.io/schedule-optimizer/#student-budget) | 定期収支と学費などの大きな支払いを合わせ、残高が最も低い月と毎月の改善額を調べます。 |
| [実験課題の提示順の均等化](https://kohei20030510-source.github.io/schedule-optimizer/#task-order) | 複数の課題を試す順番を参加者ごとに変え、各位置や直前の課題の偏りを確認します。 |

### [調査・分析 6本](https://kohei20030510-source.github.io/schedule-optimizer/#plus-research)

[入力例と使い方](docs/research.md)

| ツール | できること |
| --- | --- |
| [キー列で2つの表を結合](https://kohei20030510-source.github.io/schedule-optimizer/#data-join) | 調査結果と属性表などをIDで結合し、対応しなかった行を両側から探します。 |
| [縦持ち・横持ちデータの変換](https://kohei20030510-source.github.io/schedule-optimizer/#reshape) | 繰り返し測ったデータを、統計用の1観測1行と比較用の1人1行の間で変換します。 |
| [2群の平均差と信頼区間](https://kohei20030510-source.github.io/schedule-optimizer/#mean-test) | 同じ人の前後比較と独立な2群を区別し、平均差の幅、t値、自由度、p値を求めます。 |
| [分割表の独立性検定](https://kohei20030510-source.github.io/schedule-optimizer/#independence) | 観測度数から期待度数と調整済み残差を求め、2×2表ではFisherの正確確率も調べます。 |
| [2人の分類の一致度と再確認](https://kohei20030510-source.github.io/schedule-optimizer/#rater-kappa) | 自由記述などを2人が分類した結果からκ係数を求め、判定が分かれた資料を抽出します。 |
| [回答割合の区間と必要な調査人数](https://kohei20030510-source.github.io/schedule-optimizer/#survey-size) | 賛成率などの推定幅を求め、許容誤差と見込み回収率から次の調査の配布数を見積もります。 |

### [工学・設計 12本](https://kohei20030510-source.github.io/schedule-optimizer/#plus-design)

[入力例と使い方](docs/design.md)

| ツール | できること |
| --- | --- |
| [組立断面の図心と断面二次モーメント](https://kohei20030510-source.github.io/schedule-optimizer/#section-properties) | 長方形を組み合わせて、図心・断面係数と各部の寄与を求めます。指定した軸への移動も計算します。 |
| [平面応力の変換と主応力](https://kohei20030510-source.github.io/schedule-optimizer/#stress-plane) | 応力成分を任意の向きに変換し、主方向や最大せん断応力と角度ごとの変化を確認します。 |
| [段付き軸のねじり](https://kohei20030510-source.github.io/schedule-optimizer/#shaft-twist) | 途中にトルクが作用する中実・中空軸の内力、表面応力と回転角を固定端から順に計算します。 |
| [変動荷重と軸受の定格寿命](https://kohei20030510-source.github.io/schedule-optimizer/#bearing-duty) | 運転パターンごとの回転数で荷重を重み付けし、目標寿命に必要な基本動定格荷重と比較します。 |
| [熱交換器の出口温度と必要面積](https://kohei20030510-source.github.io/schedule-optimizer/#heat-exchanger) | 両流体の温度・流量・比熱から並流と向流の交換熱量を比較し、目標出口温度に必要な面積を逆算します。 |
| [理想気体の状態変化と熱収支](https://kohei20030510-source.github.io/schedule-optimizer/#gas-cycle) | 定積・定圧・等温・断熱の各過程をつなぎ、状態量、仕事、熱量とサイクルの収支を検算します。 |
| [二次遅れ系のステップ応答](https://kohei20030510-source.github.io/schedule-optimizer/#servo-step) | 制御系の減衰比を変えて、立上り時間・行き過ぎ量・整定時間をグラフで比較します。 |
| [交流負荷の合成と力率改善](https://kohei20030510-source.github.io/schedule-optimizer/#power-factor) | 遅れと進みの負荷を合成し、目標力率に必要なコンデンサ容量と線電流の変化を比較します。 |
| [コンデンサの充放電としきい値](https://kohei20030510-source.github.io/schedule-optimizer/#capacitor-cycle) | 電源と抵抗が切り替わるRC回路で、電圧の推移、しきい値を通る時刻と区間ごとの損失を追います。 |
| [カルノー図と論理式の簡単化](https://kohei20030510-source.github.io/schedule-optimizer/#karnaugh) | 2〜4変数の真理値表からカルノー図を作り、任意項を利用した最小積和形を各入力で検算します。 |
| [棒材の切り出し計画](https://kohei20030510-source.github.io/schedule-optimizer/#stock-cut) | 棒材の定尺、刃幅、端部の余白を考慮して必要本数を見積もり、切断順と残材の一覧を作ります。 |
| [経路網の最短ルート探索](https://kohei20030510-source.github.io/schedule-optimizer/#path-finder) | 地点と区間費用から最短経路を調べ、通行止めによる増加量や各区間を避けた場合の迂回路を比較します。 |

## [以前に追加した17本の一覧](https://kohei20030510-source.github.io/schedule-optimizer/#latest)

[塾の事務5本の使い方](docs/desk.md) ・ [履修と研究5本の使い方](docs/seminar.md) ・ [工学実験6本の使い方](docs/lab.md) ・ [写真のPDF化の手順](docs/note-pdf.md)

| 分野 | ツール | できること |
| --- | --- | --- |
| 授業づくり | [板書・ノートのPDF化](https://kohei20030510-source.github.io/schedule-optimizer/#note-pdf) | 写真の切り抜きや回転、並べ替えをしてA4の資料を作ります。 |
| 塾の事務 | [契約授業の残コマ管理](https://kohei20030510-source.github.io/schedule-optimizer/#lesson-balance) | 授業を有効期限の早い契約から充当し、生徒ごとの残コマや不足を確認します。 |
| 履修・研究 | [履修候補の組み合わせ探索](https://kohei20030510-source.github.io/schedule-optimizer/#course-combinations) | 必須授業と校地間の移動を守り、通学日や空きコマの少ない時間割を探します。 |
| 工学実験 | [センサ校正表と一括換算](https://kohei20030510-source.github.io/schedule-optimizer/#sensor-calibration) | 校正点を直線で結び、測定値の一括換算や逆算、範囲外の点の確認ができます。 |
| 塾の事務 | [進級と新旧名簿の照合](https://kohei20030510-source.github.io/schedule-optimizer/#roster-update) | 進級後の名簿案を作り、転入・退塾候補やクラス異動、予定外の学年を照合します。 |
| 履修・研究 | [図表番号と本文参照の点検](https://kohei20030510-source.github.io/schedule-optimizer/#figure-references) | 図表の挿入や入れ替え後に参照漏れを探し、本文の番号を一括で直した案を示します。 |
| 工学実験 | [時系列の数値積分と微分](https://kohei20030510-source.github.io/schedule-optimizer/#time-calculus) | 不等間隔の記録から区間の積分、変化率、実効値を求めて推移を描きます。 |
| 塾の事務 | [生徒と担当講師の割り当て](https://kohei20030510-source.github.io/schedule-optimizer/#tutor-match) | 担当できる学年と科目、人数上限を守り、継続希望も考慮して担当講師を決めます。 |
| 履修・研究 | [レポート・作文の新旧比較](https://kohei20030510-source.github.io/schedule-optimizer/#draft-diff) | 旧稿と新稿を文や行ごとに対応させ、追加・削除・変更した箇所を絞り込みます。 |
| 工学実験 | [波形の周波数スペクトル](https://kohei20030510-source.github.io/schedule-optimizer/#wave-spectrum) | 等間隔の測定波形を周波数に分け、主なピークの片振幅と位相を調べます。 |
| 塾の事務 | [開校・閉校の点検管理](https://kohei20030510-source.github.io/schedule-optimizer/#opening-checks) | 曜日と点検頻度、担当変更から点検表を作り、完了記録と照合して漏れを探します。 |
| 履修・研究 | [文献レビューの比較表](https://kohei20030510-source.github.io/schedule-optimizer/#literature-review) | 研究の問いや方法を並べ、テーマごとに根拠と限界、次に読む文献を探せます。 |
| 工学実験 | [平面トラスの変位と部材力](https://kohei20030510-source.github.io/schedule-optimizer/#plane-truss) | 節点の拘束と荷重、各部材の軸剛性から変形、引張・圧縮、支点反力を調べます。 |
| 塾の事務 | [小口現金の出納と実査](https://kohei20030510-source.github.io/schedule-optimizer/#petty-cash) | 入出金から求めた帳簿残高と金種別の実査額を照合し、差額や証憑の漏れを探します。 |
| 履修・研究 | [段階評価の集計と尺度の点検](https://kohei20030510-source.github.io/schedule-optimizer/#likert) | 授業評価の逆転項目と無回答を扱い、設問別の分布や尺度の内的一貫性を調べます。 |
| 工学実験 | [歯車列の歯数候補探索](https://kohei20030510-source.github.io/schedule-optimizer/#gear-search) | 使える歯数と軸間距離から、目標比に近い歯車の組を1段・複合2段で探します。 |
| 工学実験 | [引張試験の応力とひずみ](https://kohei20030510-source.github.io/schedule-optimizer/#tensile-test) | 伸びと荷重から公称応力ひずみ曲線を描き、ヤング率、耐力、引張強さを求めます。 |

## 使い始める

一覧からツールを選び、架空の入力例を自分の内容に置き換えます。パソコンでは一覧で `/` キーを押すと検索欄に移れます。よく使うツールはカード右上のしおりで登録できます。

入力内容はブラウザ内で処理します。作業を続けたいときは、再読み込みやタブを閉じる前に各ツールでファイルに保存してください。URLを共有しても、開いたツールの入力内容や採点記録は相手に渡りません。

## オフラインで使う場合

[単体版のHTMLをダウンロード](https://github.com/kohei20030510-source/schedule-optimizer/raw/refs/heads/manabi-tools/dist/manabi-tools.html) して、保存したファイルをブラウザで開きます。ソースコードや動作テストも必要な場合は、[manabi-tools ブランチ](https://github.com/kohei20030510-source/schedule-optimizer/tree/manabi-tools) で［Code］から［Download ZIP］を選び、展開したフォルダの `index.html` を開きます。

![まなびの道具箱の検索欄とツール一覧](docs/catalog.png)

## 分野別の196本を使う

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

以前に追加した17本のうち、板書・ノートのPDF化を除く16本は、[塾の事務](docs/desk.md)、[履修・研究](docs/seminar.md)、[工学演習](docs/lab.md)の各ガイドで紹介しています。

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

## 専用の編集画面を備えた4本

### 板書・ノートのPDF化

JPEG・PNGの写真を20枚まで並べてA4のPDFにまとめます。［作業を保存］で書き出したJSONには切り抜き前の写真も含まれます。配布前にPDFの仕上がりを確認してください。

[写真の読み込み、回転、切り抜き、PDF出力の手順](docs/note-pdf.md)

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

## [以前に追加した32本の一覧](https://kohei20030510-source.github.io/schedule-optimizer/#new)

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

- 保護者連絡の宛先照合では自動送信を行いません。名簿と作成した文面は必ず確認してください。配布用の問題冊子は専用ボタンから印刷してください。通常印刷には正解も含みます。
- 画像の減色では、作業用JSONに長辺320ピクセル以内の画像が残ります。保護者連絡や採点のJSONには、照合名簿や回答も含まれます。
- マークシート採点では、答案画像を作業ファイルに含めません。受験IDや読み取った解答は採点表に追加してから保存します。
- 講義の音声は端末にあるファイルを一時的に再生します。作業ファイルには録音を含めず、再開時にもう一度同じファイルを選びます。
- 採点番号の対応表は教室内の管理用です。匿名採点用の資料と分けて管理してください。配布用の問題を作成するときは、解答や解説図の表示設定を確認してください。
- 入力内容はブラウザ内で処理します。アプリが自動保存するのはお気に入りのツールIDだけです。実名や学籍番号は避け、仮のIDを使ってください。
- すべてのツールで同じタブ内の作業を保持します。再読み込みや終了の前に、必要なデータを各ツールのJSONファイルに保存してください。面談管理では再計算済みの条件が保存され、編集した連絡文は含まれません。
- 共有端末では利用が終わったら［使い方］を開き、［このタブの作業内容を消去］を選びます。保存したファイルやクリップボードの内容と、お気に入りは残ります。
- テスト分析の個人別表示では、印刷とCSVは選択した人の分だけです。JSONには全員の解答が含まれます。保存ファイルは暗号化されていません。配布前に内容を確認し、授業データや第三者の教材を公開リポジトリに含めないでください。

## 開発と検証

プログラムと入力例の作成に生成AIを使用しています。収録している問題と入力例は動作確認や練習に使えるように作成しました。授業や採点で使う場合は、問題文・解答・配点の確認をお願いします。

`tools/` に分野別の計算処理、`workshops/` に196本の詳細設定・記録・比較・練習機能、`studios/` に専用4本の画面と処理、`tests/` にテストがあります。Node.js 24 を用意し、`index.html` があるフォルダで次のコマンドを実行します。追加パッケージは不要です。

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

既存のChromiumを使う場合は、2行目を省き、3行目に `--chromium` と実行ファイルのパスを追加できます。テスト中は端末内で確認用サーバーが動きます。通常版と単体版の全200本で、入力例と作業の保存・再読込を試します。分野別の196本では案の比較や操作の取消、専用ツールでは個人別出力や印刷結果、写真の並べ替えとPDFの再生成も確認します。新着30本の絞り込み、配布用の問題冊子に正解が混入していないこと、作図・実行履歴・構文木の操作、画像の減色とPNG保存を確認します。応用20本の絞り込み、記号微分・個別演習・3D機構の操作、マークシートの印刷と模擬画像の読取、以前の50本の絞り込み、無音のテストファイルを使った区間再生、音声を含まないメモの保存も検査します。
