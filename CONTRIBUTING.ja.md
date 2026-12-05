# XMLens への貢献ガイド

> 英語版 [`CONTRIBUTING.md`](./CONTRIBUTING.md) が正本です。内容が食い違う場合は英語版に従ってください。この日本語版は `needs-ja-review` です。

XMLens への貢献ありがとうございます。Issue や Pull Request を作る前に、[`AGENTS.md`](./AGENTS.md) と [`docs/IMPLEMENTATION_PLAN.md`](./docs/IMPLEMENTATION_PLAN.md) を読んでください。

## 方針と範囲

1. **小さな修正を超える変更は、先に計画を立てる。** 実装計画の該当箇所を確認し、方針を短く書いたうえで、優先度（P0〜P3）を守ります。P2/P3 や `OUT` の項目は、Issue（設計に関わる場合は `docs/adr/` の ADR も）が揃うまで実装しません。
2. **クリーンルームと商標。** 商用製品のコード、UI 配置、スクリーンショット、アイコン、文面を写さないでください。商用 XML エディタの名称やロゴにも触れません。
3. **ADR。** 重要なライブラリ、CSP の変更、データ形式の変更、ライセンスに関わる判断では、`docs/adr/NNNN-title.md`（背景・決定・影響・代替案）を書きます。
4. **`packages/core` は DOM に依存しない。** コアのロジックは、DOM やブラウザのグローバルを使わない純粋な TypeScript に保ちます。
5. **日英の同等性。** UI 文言は `locales/en.json` と `locales/ja.json` の意味的なキーで管理します（[`docs/i18n-guide.md`](./docs/i18n-guide.md)）。十分な日本語訳が難しい場合は、最善の訳を入れて PR に `needs-ja-review` を付けます。

## 依存関係とライセンス

- 事前確認なしで使えるのは `MIT`、`BSD-2-Clause`、`BSD-3-Clause`、`ISC`、`Apache-2.0`、`0BSD`、`CC0-1.0`、`Unlicense` のみです。`MPL-2.0` や未確認のライセンスは、`scripts/license-exceptions.json` によるメンテナーの承認が必要です。
- `GPL`、`AGPL`、`LGPL`、`SSPL`、OSI 非準拠の「ソース公開」型ライセンスは**追加しません**。
- `saxon-js` と `xslt3` を `package.json`、`package-lock.json`、作業ツリーに**追加しません**。
- `package.json` を変更する PR では、追加・更新した依存ごとに名前、ライセンス、保守状況を説明に書きます。

## Git の運用、コミット、DCO

- `main` は常にデプロイ可能に保ち、`feat/...`、`fix/...`、`docs/...` ブランチで作業します。
- コミットは英語・命令形の Conventional Commits（`feat:`、`fix:`、`docs:`、`chore:`、`test:`、`refactor:`）です。
- すべてのコミットに DCO の署名（`git commit -s`）を付けます。
- メンテナーの承認なしに、`main` への force push、公開済み履歴の書き換え、ワークフロー権限の変更はしません。

## 確認項目と PR チェックリスト

PR を出す前に次を行ってください。

- `npm run check` と `npm run build` を実行します。UI を変えた場合は `npm run test:e2e` も実行します。
- PR 説明に、概要、関連 Issue、テストの証跡、UI 変更の英日両方のスクリーンショット、`package.json` を変えた場合の依存・ライセンスの説明を書きます。
- 機能を変えたら `docs/feature-matrix.md` とユーザー向け文書（英日）を更新します。
- コード・文書・設定を変えるたびに、同じ変更の中で `CHANGELOG.md` の `[Pending]` に追記します（`DEV-NNNN` はマージする側が採番します。`AGENTS.md` §12 を参照）。
