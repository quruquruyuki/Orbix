# 共通設定（app-settings）

自作アプリ（議事録・Notion Quick・酒ログ・日記）で共通に使う設定を、スマホから見て・変えるためのページです。

- AIモデル：アプリごとに、どのモデルを使うか
- 為替レート：料金表示に使う1ドル＝何円（毎朝自動更新、「今すぐ取り直す」も可）
- 料金の単価：料金表示の計算に使うモデルごとの単価
- 見回り：毎朝、全部のアプリのページと関数が動いているかを確かめ、止まっていたら通知

## しくみ

- 設定は Supabase（quruquruyuki's Project）の `app_settings` テーブルにある
- 各アプリの Edge Function はこのテーブルからモデルを読む（1分キャッシュ）
- このページは Edge Function `app-settings` 経由で読み書きする。ログインできるのは `ALLOWED_EMAIL` のアカウントだけ
- 変更できるのは、すでに登録されている項目だけ（新しい項目はSQLで追加する）
- ドル円は Edge Function `update-fx` が毎朝 9:07（JST）に自動更新する（pg_cron）
- 新しいモデルは Edge Function `check-models` が毎週月曜 9:13（JST）に確認する（pg_cron）。候補は管理ページに出て、ボタンで切り替える。使っているモデルの提供が終わったときだけ自動で後継に切り替える
- 料金表にない候補の単価は、check-models がAIのウェブ検索で公式ページから調べ、出典付きの「候補」として出す（反映時に料金表へ入る）

- 見回りは Edge Function `app-monitor`。毎朝 7:00（JST）に pg_cron が part 0・1 を同時に呼び（1回の呼び出しで他の関数を呼べる回数に上限があるため2つに分ける）、7:03 に finish で合わせて `app_settings` の system/monitor_result に保存する。止まっている所があれば Web Push（表 `am_push_subs`、鍵は `wl_secrets` の VAPID、`sw.js`）で知らせる
  - ふだんは無料：ページ（GitHub Pages）を読み込む／関数に OPTIONS を送る（どの関数も OPTIONS では何もしないことを確認済み）。`update-fx`（OPTIONS でも動く）と `check-models` は呼ばず、最後に動いた時刻で見る。pg_cron の失敗も見る。404 のページはリポジトリが非公開・Pages未設定なら「未公開」
  - 「AIも確かめる」（system/monitor_ai、初期値オフ）がオンのときだけ、共通設定で選んでいる各モデルに短い質問を1回ずつ送る（文章のモデル。文字起こし・読み上げ・画像・埋め込みはモデルの有無だけで無料）。共通設定にモデルがないアプリのAIは対象外
  - 新しいアプリを作ったら `supabase/functions/app-monitor/index.ts` の TARGETS に足す

## ファイル

- `index.html` … 管理ページ（GitHub Pages で公開）
  - アプリの一覧は `APPS`。新しいアプリを足すときは `origin`（名前の由来）も書く
- `supabase/functions/app-settings/index.ts` … 読み書き用の Edge Function
- `supabase/functions/check-models/index.ts` … 新しいモデルの確認用の Edge Function
- `supabase/functions/app-monitor/index.ts` … 見回りの Edge Function
- `sw.js`・`manifest.json` … 見回りの通知（ホーム画面に追加して受け取る）
