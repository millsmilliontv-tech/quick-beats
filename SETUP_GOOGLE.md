# Google Drive setup (one time, about 5 minutes)

Quick Beats uploads finished beats straight from your phone to **My Drive / Sage Music**. There's no server.
For that to work, Google needs an "OAuth client" that says "this website may ask for Drive access".
You create it once in Google Cloud. It's free, and no credit card is needed.

You'll need:
- your Gmail account
- the app's address: **https://millsmilliontv-tech.github.io/quick-beats/**

> Tip: do steps 1-6 on a computer. Step 7 is on the phone.
> If you have the `gcloud` CLI, steps 1-2 can be done with:
> `gcloud projects create quick-beats-<random> --name="Quick Beats"` and
> `gcloud services enable drive.googleapis.com --project <that id>`.

## 1. Create a project
1. Open https://console.cloud.google.com/ and sign in with your Gmail.
2. Click the **project picker** at the top left (next to "Google Cloud"), then **New project**.
3. Project name: `Quick Beats`. Leave Location as "No organization". Click **Create**.
4. When it's done, make sure **Quick Beats** is selected in the project picker.

## 2. Turn on the Google Drive API
1. Open https://console.cloud.google.com/apis/library/drive.googleapis.com (check the project picker says Quick Beats).
2. Click **Enable**.

## 3. Set up the consent screen (Google Auth Platform)
1. Open https://console.cloud.google.com/auth/overview and click **Get started**.
2. **App information:** App name `Quick Beats`, User support email = your Gmail. Click **Next**.
3. **Audience:** choose **External**. Click **Next**.
4. **Contact information:** your Gmail. Click **Next**.
5. Tick the agreement box, then click **Continue**, then **Create**.

## 4. Add yourself as a test user (keeps the app in private "Testing" mode)
1. Left menu: **Audience**.
2. Leave **Publishing status: Testing**. Don't publish: Testing is exactly what we want for a personal app.
3. Under **Test users**, click **+ Add users**, type your Gmail, then click **Save**.

## 5. Declare the Drive permissions
1. Left menu: **Data Access**, then **Add or remove scopes**.
2. In "Manually add scopes", paste:
   ```
   https://www.googleapis.com/auth/drive.file
   https://www.googleapis.com/auth/drive.readonly
   ```
   Click **Add to table**, then **Update**, then **Save** at the bottom.
   (If you'll switch on "Full Drive" in the app's Settings, also add `https://www.googleapis.com/auth/drive`.)

## 6. Create the Web OAuth client
1. Left menu: **Clients**, then **+ Create client**.
2. **Application type:** `Web application`. **Name:** `Quick Beats web`.
3. Under **Authorized JavaScript origins**, click **+ Add URI** and enter exactly:
   ```
   https://millsmilliontv-tech.github.io
   ```
   This is the origin only: no `/quick-beats`, no trailing slash.
   For local development you can also add `http://localhost:5173`.
4. Leave "Authorized redirect URIs" empty. Click **Create**.
5. Copy the **Client ID**. It ends in `.apps.googleusercontent.com`. You don't need the client secret, and the app never uses one.

## 7. Connect the app (on the phone)
1. Open Quick Beats, then **Settings**.
2. Paste the Client ID into **OAuth client ID** and tap **Save & connect**.
3. Pick your Google account.
4. Google shows **"Google hasn't verified this app"**. That's normal in Testing mode for your own app. Tap **Continue**.
5. Allow the Drive access, then tap **Continue**.
6. Settings now says **Drive connected**. The app created **My Drive / Sage Music** with `Beats/`, `Requests/`,
   `beats-index.json` and a `README.md` for Sage.

## Good to know
- **Sign-in lasts about an hour** (Google's limit for browser apps without a server). Tapping Finish, Attach or Refresh
  quietly renews it. If an upload is waiting, the beat shows "reconnect Drive": one tap fixes it.
- **Offline?** Finished beats wait on the phone and upload automatically when you're back online.
- **What can the app see?**
  - `drive.file`: create and edit only the files Quick Beats makes.
  - `drive.readonly`: read files, so it can see the requests Sage drops in `Sage Music/Requests`.
  - It never deletes anything in Drive.
- **Problems:**
  - "origin_mismatch": the JavaScript origin in step 6 isn't exactly `https://millsmilliontv-tech.github.io`.
  - "access_denied": your Gmail isn't in Test users (step 4).
