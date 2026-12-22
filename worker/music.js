// Cloudflare Worker behind the Music tab: asks Spotify, on each visit, what I last played (or am
// playing now), the times of my last 50 plays, and my top 5 songs and artists for about the last
// 4 weeks. It holds the Spotify secrets so the page never sees them, and returns only what the
// page shows. Setup and how to change it: docs/music.md.
// Secrets (Worker → Settings → Variables and secrets): SPOTIFY_CLIENT_ID,
// SPOTIFY_CLIENT_SECRET, SPOTIFY_REFRESH_TOKEN.

const RECENT_TTL = 60e3; // last played: at most one Spotify call a minute
const TOP_TTL = 12 * 3600e3; // the 4-week ranking barely moves within a day
let recentCache, topCache; // kept while Cloudflare keeps this copy of the worker warm

async function token(env) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`) },
    // shortcut: ignores a rotated refresh_token in the reply; Spotify keeps the old one valid for
    // this flow today. If sign-in starts failing, rerun docs/spotify-token.ps1.
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: env.SPOTIFY_REFRESH_TOKEN }),
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  return (await res.json()).access_token;
}

async function spotify(access, path) {
  const res = await fetch('https://api.spotify.com/v1' + path, { headers: { Authorization: `Bearer ${access}` } });
  if (res.status === 204) return null; // currently-playing: nothing on
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}

const song = t => ({ track: t.name, artist: t.artists.map(a => a.name).join(', '), url: t.external_urls.spotify });

async function recent(access) {
  const [now, last] = await Promise.all([
    spotify(access, '/me/player/currently-playing'),
    spotify(access, '/me/player/recently-played?limit=50'), // 50 is Spotify's max; the times feed the listening clock
  ]);
  const plays = (last?.items || []).map(i => i.played_at);
  if (now?.is_playing && now.item?.type === 'track') return { recent: { ...song(now.item), nowPlaying: true }, plays };
  const item = last?.items?.[0];
  return { recent: item ? { ...song(item.track), nowPlaying: false, playedAt: item.played_at } : null, plays };
}

async function top(access) {
  const [tracks, artists] = await Promise.all([
    spotify(access, '/me/top/tracks?time_range=short_term&limit=5'),
    spotify(access, '/me/top/artists?time_range=short_term&limit=5'),
  ]);
  return {
    top: tracks.items.map(song),
    topArtists: artists.items.map(a => ({ artist: a.name, url: a.external_urls.spotify })),
  };
}

export default {
  async fetch(req, env) {
    const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    if (req.method !== 'GET') return new Response(null, { status: 405, headers });

    const now = Date.now();
    const needRecent = !recentCache || now - recentCache.at > RECENT_TTL;
    const needTop = !topCache || now - topCache.at > TOP_TTL;
    let access;
    try { if (needRecent || needTop) access = await token(env); } catch (e) { console.error(e); }

    // Each half fails on its own: the page shows what came back and marks what didn't (ST4).
    const [r, t] = await Promise.allSettled([
      needRecent ? recent(access).then(value => (recentCache = { at: now, value })) : recentCache,
      needTop ? top(access).then(value => (topCache = { at: now, value })) : topCache,
    ]);
    for (const x of [r, t]) if (x.status === 'rejected') console.error(x.reason);

    // A missing key means "couldn't load"; recent: null means "nothing played".
    const body = { ...(t.status === 'fulfilled' && t.value.value) };
    if (r.status === 'fulfilled') Object.assign(body, r.value.value); // recent + plays
    return new Response(JSON.stringify(body), { status: r.status === 'rejected' && t.status === 'rejected' ? 502 : 200, headers });
  },
};
