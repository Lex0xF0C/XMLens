# XMLens

> **状態:** v1.0 前・開発中（M7 の仕上げ作業中。詳細は [`docs/feature-matrix.md`](./docs/feature-matrix.md) を参照）— MIT ライセンスのブラウザー完結型 XML 開発・構造可視化ワークベンチ

[English README (README.md)](./README.md)

## 概要

XMLens は、XML 文書の編集・検証・クエリ・変換・比較・構造可視化を行う、インストール不要の静的 Web アプリケーションです。LegalDocML (Akoma Ntoso)、LegalRuleML、CVRF、XLIFF などの XML 仕様を扱う OSS コミュニティや個人利用者を主な対象としています。

全体の計画と現在の実装状況は [`docs/IMPLEMENTATION_PLAN.md`](./docs/IMPLEMENTATION_PLAN.md) および [`docs/feature-matrix.md`](./docs/feature-matrix.md) を参照してください。

## 現在できること

- **編集**: CodeMirror 6 ベースのエディター（入力中の整形式チェック、フォーマット、スニペット、文字エンコーディング、大きなファイル向けの段階制御）。
- **検証**: XSD 1.0、DTD、Schematron（独自インタプリタ、フェーズ、`sch:include`、SVRL 出力）。診断をクリックすると該当位置へ移動します。
- **クエリ・変換・比較**: XPath 1.0、XSLT 1.0、2 つの文書の構造比較。
- **可視化**: アウトライン、統計、ツリーマップ、XSD 構造図、プロジェクト依存グラフ、ID 参照グラフ（いずれもテキスト版を併記。SVG/PNG で保存可能）、および XSD を検索可能な表や宣言カードとして読めるスキーマ探索・スキーマ参照（ルート候補・設計スタイル・内容の種類・ハブ・説明の網羅率を示す「概要」、すべての要素名を再帰する階層・テキストのブロック・インライン・値などの層に分ける「層構造」、内容モデルをレールロード図で示し次に書ける子要素を選んで組み立てられる「内容を試す」、単純型の派生の木を示す「データ型」、インスタンス文書で使われている構造をスキーマと比べる「実データ」、作業コピーを変更（改名・出現回数・sequence/choice・型の抽出）して影響を確かめる「試し編集」、型・出現回数・制約・説明、要素を書ける場所、型の系統、サンプル文書、型の並べて比較、説明文と名前の整合・スキーマの弱点チェック、スキーマの版間比較、参照全体の Markdown/HTML 書き出し、プロジェクトに保存できる検討メモ、近傍図・最上位からの経路・変更の影響・ハブ一覧を見る「関係」タブ）。
- **整理**: プロジェクト（カタログ、検証・変換シナリオの保存、堅牢化した ZIP の取り込み・書き出し）。
- **Braceglass で開く**: 開いている文書を、同じサイトの [Braceglass](https://lex0xf0c.github.io/Braceglass/) にブラウザーの中だけで渡し、JSON として調べられます。
- **オフライン利用**: 初回アクセス後はオフラインでも動作します（service worker。外部サービスへの通信はありません）。
- 英語・日本語 UI。

## プライバシー方針

- **完全ローカル処理:** すべての XML 解析および処理はお使いのブラウザー内で実行されます。
- **アップロードなし・テレメトリなし:** 入力ファイルが端末外へ送信されることはなく、実行時の解析トラッキングや外部 CDN/フォントへの通信も行いません。

## 開発手順

必要環境: Node.js LTS (`>= 22.12.0`) および `npm`。

```bash
npm ci             # package-lock.json に基づき依存関係をインストール
npm run dev        # Vite 開発サーバを起動 (http://localhost:3000)
npm run check      # lint / format:check / typecheck / test / i18n:check / plugins:guard / license:check / notices:check / changelog:check / aistudio:check を実行
npm run build      # dist/ に静的プロダクションビルドを出力
npm run preview    # プロダクションビルドをローカルでプレビュー
npm run test:e2e   # ビルド後に Playwright + axe E2E テストを実行 (Chromium, Firefox, WebKit)
```

## サブパス配備 (GitHub Pages)

Vite ビルドでは `base: './'` を指定し、静的アセットを相対パスで解決するよう設定しています。そのため、ドメインルート (`/`) だけでなく GitHub Pages のリポジトリサブパス (例: `/xmlens/`) 配下でもそのまま動作します。

## ライセンス

このリポジトリに含まれるオリジナルのソースコードおよびドキュメントは [MIT License](./LICENSE) の下で提供されています。
