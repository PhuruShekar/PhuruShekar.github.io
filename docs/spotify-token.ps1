# One-time Spotify sign-in for the Music worker: prints the refresh token to paste into the
# worker's SPOTIFY_REFRESH_TOKEN secret. Steps: docs/music.md.
# Usage (Windows PowerShell): powershell -File docs/spotify-token.ps1
Add-Type -AssemblyName System.Web
$port = 8888
$redirect = "http://127.0.0.1:$port/callback" # must match the Redirect URI in the Spotify app exactly
$scopes = 'user-read-recently-played user-read-currently-playing user-top-read'

$clientId = Read-Host 'Spotify Client ID'
$secret = [Net.NetworkCredential]::new('', (Read-Host 'Spotify Client secret' -AsSecureString)).Password
$state = [guid]::NewGuid().ToString('N')

# A bare TCP listener: HttpListener needs admin rights to listen on 127.0.0.1.
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
$listener.Start()
Start-Process ("https://accounts.spotify.com/authorize?response_type=code&client_id=$clientId" +
  "&scope=$([uri]::EscapeDataString($scopes))&redirect_uri=$([uri]::EscapeDataString($redirect))&state=$state")
'Approve the request in your browser...'

$client = $listener.AcceptTcpClient()
$stream = $client.GetStream()
$line = [IO.StreamReader]::new($stream).ReadLine() # "GET /callback?code=...&state=... HTTP/1.1"
$page = [Text.Encoding]::UTF8.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: text/plain`r`nConnection: close`r`n`r`nDone. You can close this tab and go back to PowerShell.")
$stream.Write($page, 0, $page.Length); $client.Close(); $listener.Stop()

$query = [Web.HttpUtility]::ParseQueryString(([uri]"http://x$($line.Split(' ')[1])").Query)
if ($query['state'] -ne $state) { throw 'Sign-in reply did not match this request; run the script again.' }
if ($query['error']) { throw "Spotify said: $($query['error'])" }

$basic = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("${clientId}:$secret"))
$reply = Invoke-RestMethod -Method Post -Uri 'https://accounts.spotify.com/api/token' -Headers @{ Authorization = "Basic $basic" } `
  -Body @{ grant_type = 'authorization_code'; code = $query['code']; redirect_uri = $redirect }
''
'Refresh token (paste it into the worker as SPOTIFY_REFRESH_TOKEN; keep it private):'
$reply.refresh_token
