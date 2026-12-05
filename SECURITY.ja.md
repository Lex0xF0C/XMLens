# セキュリティポリシー

English version: [SECURITY.md](./SECURITY.md)（英語版が正本です。日本語訳は `needs-ja-review`）

## セキュリティとプライバシーのモデル

XMLens は 100% クライアントサイドの静的 Web アプリケーションです。

- **ネットワーク通信・テレメトリなし:** 解析情報、クラッシュレポート、ユーザーの文書をサーバーへ送信しません。XML の処理はすべてブラウザー内で完結します。
- **厳格な Content Security Policy:** `default-src 'self'`、`script-src 'self' 'wasm-unsafe-eval'`（WebAssembly のコンパイルのみで、JavaScript の `eval` は使いません。ADR-0018）、`style-src 'self'`、`object-src 'none'`、`base-uri 'self'` を適用し、外部 CDN やフォントは使いません。
- **XML 入力は信頼しない:** 外部エンティティや DTD は取得せず（XXE 対策）、サイズ・エンティティ展開の上限とワーカーのタイムアウトを適用します。
- **出力のサンドボックス化:** XSLT で変換した HTML は、サンドボックス化した iframe で表示し、アプリ本体の DOM に直接挿入しません。
- **インポートしたプロジェクトとオフライン資源モデル:** v1 は外部ネットワーク資源を取得せず、`allowExternalEntities` は常にオフです。インポートしたマニフェスト（`xmlens.project.json`）やアーカイブは信頼せず、権限を与えられず、リソース上限を下げることしかできません。アーカイブやフォルダーのインポートでは、パス正規化、zip-slip・zip-bomb 対策、大文字小文字の衝突警告を行います。
- **オフライン用 Service Worker（ADR-0021）:** アプリ自身のビルド成果物に対する同一オリジンの `GET` だけを扱い、第三者へは接続せず、`plugins/` 配下はキャッシュも一覧化もしません。
- **図の描画:** 図はエスケープ済みの SVG として生成し、ユーザーのテキストを HTML として挿入しません。
- **ブラウザー内の保存と GitHub Pages のオリジン:** `<user>.github.io` の共有オリジンでは、同じアカウントの他リポジトリから `IndexedDB` や `localStorage` を読める場合があります（独自ドメインではオリジンが分離されます）。

## サポート対象バージョン

XMLens は 1.0 より前の段階です。セキュリティ修正は `main` に適用され、GitHub Pages に公開されます。

## 脆弱性の報告

XSS、CSP のバイパス、XXE・エンティティ展開による DoS、サプライチェーンの問題など、脆弱性の疑いがある場合は、公開の GitHub Issue を**作成しないでください**。

代わりに **GitHub の Private Vulnerability Reporting**（非公開の脆弱性報告）を使ってください。このリポジトリで有効になっています。リポジトリの **Security** タブから **Report a vulnerability** を選ぶか、<https://github.com/Lex0xF0C/XMLens/security/advisories/new> を開いてください。報告は修正の準備ができるまで、報告者とメンテナーの間だけで共有されます。報告にメールアドレスは使いません。

次の内容を含めてください。

- 脆弱性の内容と想定される影響
- 最小限の再現手順またはサンプル入力
- ブラウザーなどの環境（該当する場合）
