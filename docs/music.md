# Music tab

When someone opens the Music tab, the page calls a small Cloudflare Worker
(`worker/music.js`). The worker holds the Spotify secrets, asks Spotify what I last played
(or am playing now), the times of my last 50 plays (for the listening clock), and my top 5
songs and artists over about the last 4 weeks (Spotify's `short_term` ranking; Spotify gives no play counts), and returns only that. It
remembers last played for a minute and the ranking for 12 hours while it stays warm. The
page's address for it is `MUSIC_API` in `script.js`.

Why a worker: reading my Spotify data needs a secret and a sign-in token, and anything in the
page is public. The worker's free plan allows 100,000 requests a day.

## Set it up (once)

1. **Spotify app.** At [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard),
   create an app: any name, Redirect URI exactly `http://127.0.0.1:8888/callback`, Web API
   ticked. Note its Client ID and Client secret. Spotify only runs these apps while the
   owner has Premium.
2. **Refresh token.** Run `powershell -File docs/spotify-token.ps1`, paste the Client ID
   and secret when asked, and approve in the browser. It prints the refresh token.
3. **Worker.** At [dash.cloudflare.com](https://dash.cloudflare.com): Workers & Pages →
   Create → Start with Hello World → name it `music` → Deploy → Edit code, replace it with
   `worker/music.js`, Deploy. Then Settings → Variables and secrets → add three secrets:
   `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REFRESH_TOKEN`.
4. **Check it.** Open the worker's address (`https://music.<your-subdomain>.workers.dev`): it
   shows JSON with `recent`, `top` and `topArtists`. Put that address in `MUSIC_API`.

## Change it

Edit `worker/music.js` here, then paste it into the worker's code editor and Deploy (the
repo copy isn't deployed by itself). Errors show under the worker's Logs.

If the tab says it couldn't reach Spotify: check Premium is active, then the worker's Logs.
A `token 400` there means the refresh token stopped working: rerun step 2 and replace the
secret.
