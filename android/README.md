# Vocaboost Android アプリ

Webサイト（https://minimal41.github.io/vocaboost/）をそのまま表示する Android アプリです。
サイトを読み込んで表示するだけなので、**サイトを更新すればアプリも自動で最新になります**（APKの作り直しは不要）。

## アプリで対応していること

- ログイン状態の保持（ブラウザと同じく端末に保存）
- CSV の読み込み（ファイル選択画面が開きます）
- CSV の書き出し（保存先を選ぶ画面が開きます）… `app/src/main/assets/bridge.js`
- 戻るボタンで前のページへ
- サイト外のリンク（お問い合わせフォームなど）はブラウザで開く
- 通信できないときは「再読み込み」画面を表示
- 端末のダークモードに合わせた表示

- プッシュ通知（1.1.0以降。下の「プッシュ通知の設定」が必要）

## プッシュ通知の設定

アプリ内の WebView では Web プッシュが使えないため、アプリでは Android 用の Firebase Cloud Messaging で通知を受け取ります。
仕組みは Web 版と同じで、アプリで取得した端末のトークンを `pushTokens` に保存し、`push-worker` がそこへ送信します
（ページ側の処理は `account-widgets.js` の「Androidアプリ内で開かれている場合」）。

有効にするには、次の作業が必要です。

1. Firebaseコンソール →「プロジェクトの設定」→「マイアプリ」→「アプリを追加」→ Android を選ぶ
2. パッケージ名に `com.minimal41.vocaboost` を入力して登録する（ニックネームは自由、SHA-1 は空欄でよい）
3. ダウンロードした `google-services.json` を `android/app/google-services.json` に置く（このファイルは公開しても問題ない）
4. `push-worker` を再デプロイする（Android 端末向けの設定を追加したため）
5. APK をビルドし直す

`google-services.json` がない場合は、通知なしのアプリとしてビルドされます（設定画面には「準備中」と表示）。

## APK のビルド方法

必要なもの: JDK 17 以上、Android SDK（Platform 35 / Build-Tools 35）

```bash
cd android
echo "sdk.dir=/path/to/android-sdk" > local.properties
./gradlew assembleRelease
```

出来上がった APK: `android/app/build/outputs/apk/release/app-release.apk`

### 署名について

`android/keystore.properties` と署名鍵（`.jks`）があれば、その鍵で署名されます（どちらも Git 管理外）。
ない場合はデバッグ署名になります。

```properties
storeFile=vocaboost-release.jks
storePassword=（パスワード）
keyAlias=vocaboost
keyPassword=（パスワード）
```

**同じ鍵で署名しないと、インストール済みのアプリに上書き更新できません。** 署名鍵とパスワードはなくさないよう大切に保管し、公開リポジトリには絶対に置かないでください。

## 新しいバージョンを公開する（自動）

`.github/workflows/android-release.yml` により、GitHub Actions が APK をビルドして Releases に公開します。

1. `app/build.gradle` の `versionCode` を 1 増やし、`versionName` を上げる（例: `versionCode 3` / `versionName "1.2.0"`）
2. `release-notes.md` に変更点を書く（Releases の説明欄の先頭に入る。無くてもよい）
3. main に push する

数分で `v<versionName>` のリリースができ、`vocaboost.apk` が添付されます。
最新版は常に https://github.com/minimal41/vocaboost/releases/latest/download/vocaboost.apk からダウンロードできます。
すでに公開済みのバージョンのままなら何もしません。

新しいバージョンを公開すると、古いバージョンのアプリを開いた利用者に「アプリの新しいバージョンがあります」と案内が出ます
（`account-widgets.js` の「Androidアプリの更新のお知らせ」。`release-notes.md` の変更点も表示される）。

### 最初の1回だけ必要な設定

リポジトリの Settings → Secrets and variables → Actions →「New repository secret」で次の2つを登録します。

| Name | Secret |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | 署名鍵（`vocaboost-release.jks`）を Base64 にした文字列 |
| `ANDROID_KEYSTORE_PASSWORD` | 署名鍵のパスワード（`keystore.properties` の `storePassword`） |

Base64 の文字列は、Mac / Linux なら `base64 -i vocaboost-release.jks`、
Windows（PowerShell）なら `[Convert]::ToBase64String([IO.File]::ReadAllBytes("vocaboost-release.jks"))` で作れます。
また、`app/google-services.json`（プッシュ通知用）が無いと公開されません。

### 開くページを変えたいとき

`app/src/main/java/com/minimal41/vocaboost/MainActivity.java` の `START_URL`（最初に開くページ）と
`IN_APP_HOSTS`（アプリ内で開くドメイン）を変更します。
