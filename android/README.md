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

### アプリを更新するとき

`app/build.gradle` の `versionCode` を 1 増やし、`versionName` も上げてからビルドしてください。

### 開くページを変えたいとき

`app/src/main/java/com/minimal41/vocaboost/MainActivity.java` の `START_URL`（最初に開くページ）と
`IN_APP_HOSTS`（アプリ内で開くドメイン）を変更します。
