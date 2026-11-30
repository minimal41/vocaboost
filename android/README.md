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

※ Webプッシュ通知は Android の WebView では使えないため、アプリ内では通知設定が「非対応」になります。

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
