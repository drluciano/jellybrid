# Jellybrid

A self-hosted media client for web browsers and LG webOS. Browse local Jellyfin libraries alongside Remux streams, resume playback across devices, pair a phone as a remote, or watch in sync with another screen.

## Quick start

Use **[the full homelab stack](compose.homelab.yaml)** for a new server. It starts Jellybrid, Jellyfin, Remux, the downloader, the live Discover catalog and the Connect relay. Already running your own media servers? Use the [existing server instructions](#use-existing-media-servers) to keep them in place.

### Start a new homelab

Install Git and Docker with the Compose plugin. In a Linux terminal, run the following commands as the account that owns your media folders. The default downloader uses UID 1000.

```sh
git clone https://github.com/drluciano/jellybrid.git
cd jellybrid
mkdir -p media/movies media/tv secrets
cp .env.example .env
chmod 600 .env
```

For a computer-only trial, leave the addresses alone and use `http://localhost:8099`. To watch on other devices, edit these settings in `.env` before starting.

| Setting | What to enter |
| --- | --- |
| `BIND_ADDRESS` | Your server's LAN IPv4 address. The default `127.0.0.1` keeps the services on this computer. |
| `JELLYBRID_ORIGIN` | The address you will open on the TV or in a browser, including the protocol and port. For example, `http://media.home.arpa:8099`. |
| `DOWNLOAD_MOVIES`, `DOWNLOAD_TV` | Set both if you already have storage. Use existing movie and series directories on the host. The defaults are `./media/movies` and `./media/tv`. |
| `TMDB_READ_TOKEN` | Optional [TMDB API Read Access Token](https://www.themoviedb.org/settings/api). One server token enables live Discover across eligible profiles. You can also [mount a private file](#configure-live-discover). Without a token, Discover uses the imported Remux catalog. |

```sh
docker compose -f compose.homelab.yaml up -d --build --wait
docker compose -f compose.homelab.yaml ps
```

Replace `localhost` in these links with your server's LAN address for use on other devices.

1. Open [Jellyfin](http://localhost:8096), create your administrator and add a **Movies** library at `/media/movies` and a **Shows** library at `/media/tv`.
2. Open [Remux](http://localhost:8097), finish its setup and connect your own metadata, search and stream providers. Enable remote search for profiles using live Discover. For Home, create **Trending Movies**, **Trending Shows**, **New Movies** and **New Shows**. Assign your preferred feeds or availability filters to each.
3. Open [Jellybrid](http://localhost:8099), choose **Both** and sign in to each server. You can also select just one. Try **Discover → Movies → War → Top rated**. The count identifies the source being browsed.
4. For an authorized download, open a movie or episode, choose **Stream**, select a release and choose **Download to library**. This requires a Jellyfin administrator and a Remux account with download permission.

The stack starts services and persists their data. You supply the media, provider accounts and individual viewer logins. AIOStreams can be connected as an existing add-on in Remux. Keep initial setup on a trusted network. The sample uses HTTP and includes no public login gateway.

### Use existing media servers

Clone the repository and copy `.env.example` to `.env`. Set the browser addresses for your current servers if they use different hosts or ports. The smallest installation runs Jellybrid and Connect.

```sh
docker compose up -d --build --wait
```

To add the two optional workers, fill in the [catalog](#configure-live-discover) and [download](#optional-downloads-to-your-library) settings. Omit either optional file to leave that feature out. Use the same file selection for updates.

```sh
docker compose -f compose.yaml -f compose.discover.yaml -f compose.downloads.yaml up -d --build --wait
```

See [first launch](#first-launch), [using the app](#using-the-app) and [LG webOS setup](#lg-webos-launcher) for everyday use.

## Technical guide

### Services and storage

| Service | Full stack address | Responsibility and persistent data |
| --- | --- | --- |
| `jellybrid` | Host port 8099 | nginx serves the client and routes `/connect`, `/discover` and `/downloads` internally. `/health` checks the web server. |
| `jellyfin` | Host port 8096 | Indexes the two read-only media directories. Configuration and cache use the `jellyfin_config` and `jellyfin_cache` volumes. |
| `remux` | Host port 8097 → container 3000 | Provides search, metadata, stream and subtitle selection. Persists `/data` in `remux_data`. The sample sets `ANALYTICS_ENABLED=false` and leaves RemuxDB available. |
| `downloads` | Internal port 8081 | Writes media into the two shared directories. Persists the queue in `downloads_state`. |
| `catalog` | Internal port 8082 | Checks each Remux session and makes TMDB requests with the shared server token. Its bounded metadata cache lives in memory. |
| `relay` | Internal port 8080 | Holds Connect rooms and pairing state in memory. Restarting this service ends rooms. |

Browsers and TVs connect directly to the media servers for playback. The catalog and downloader use Docker-reachable addresses. In the full stack these default to `http://remux:3000` and `http://jellyfin:8096`. Keep internal container names out of browser settings. The full stack uses the official [Jellyfin container](https://jellyfin.org/docs/general/installation/container/) and [Remux image](https://github.com/lostb1t/remux#docker). Set `JELLYFIN_IMAGE` and `REMUX_IMAGE` to pinned tags or digests for controlled updates. The defaults follow their respective latest tags.

### Client networking

The default bind is loopback only. On a trusted home network, edit `.env` and run the Compose command again. If your server resolves as `media.home.arpa`, use `http://media.home.arpa:8099` as the origin and open that exact address on every device.

| Setting | What to use |
| --- | --- |
| `BIND_ADDRESS` | The Docker host's LAN IPv4 address. Defaults to `127.0.0.1`. |
| `JELLYBRID_PORT` | Host port, normally `8099`. Include a nonstandard port in the origin. |
| `JELLYBRID_ORIGIN` | The exact browser origin with scheme, host and port, without a path or trailing slash. Connect checks this against the browser's WebSocket origin. |
| `JELLYFIN_URL` | Optional HTTP(S) origin accessible to viewers. Blank uses the browser hostname and scheme with port `8096`. |
| `REMUX_URL` | Same format, default port `8097`. |

Use DNS names or IPv4 addresses that resolve on **each client**. Container names, credentials, URL paths and query strings do not belong in these values. Check that the media servers allow requests from the Jellybrid origin. A browser loading an HTTPS page also needs compatible HTTPS media URLs.

For Remux discovery, configure the four library names **Trending Movies**, **Trending Shows**, **New Movies** and **New Shows** in Remux. Their membership and availability rules come from that server. Jellyfin supplies indexed movies and series visible to the signed-in user.

**Network and privacy** — The sample uses plain HTTP. Keep it on a trusted network. It provides no public access gateway. Server addresses are visible to clients. Sign-ins are stored in the browser or TV profile. Keep `.env`, session data, media URLs and pairing keys private. Use a separate media account for each person who wants separate favorites and progress.

### Configure live Discover

Use the full stack or include `compose.discover.yaml` with the base stack. For an existing Remux installation, set `DISCOVER_REMUX_URL` to that server's internal HTTP(S) origin. It must be the same instance viewers sign into. Configure `JELLYBRID_ORIGIN` to match the address they use.

The easiest setup is `TMDB_READ_TOKEN` in the private `.env` file. Only the catalog container receives that value. Docker administrators can inspect container environments. For a read-only file mount, leave `TMDB_READ_TOKEN` blank and add these lines to `.env`.

```dotenv
DISCOVER_SECRETS=./secrets
TMDB_READ_TOKEN_FILE=/run/secrets/jellybrid/read-token
```

Create `secrets/read-token` in a private editor and put just the long read access token inside. The catalog reads this file on each request, so replacing its contents rotates the token. The container runs as UID 1000. Give that UID read access and restrict the directory to the token alone. Both `secrets/` and `.env` are excluded from Git and the Docker build context. Avoid sharing rendered Compose configuration with credentials in it.

Each filter change starts at page one. The client sends the selected media type, genre, sort and page to `POST /discover` with its Remux session header. The catalog checks the origin and validates the viewer with `/Users/Me` before using cached data. The fixed TMDB endpoint receives filter parameters and the server token. The browser loads public artwork from `image.tmdb.org`. The catalog caches up to 192 metadata pages for three minutes. Session permissions are checked each time.

| Control | Source and behavior |
| --- | --- |
| Popular, Top rated, A–Z | Live [TMDB movie](https://developer.themoviedb.org/reference/discover-movie) or [TV](https://developer.themoviedb.org/reference/discover-tv) Discover with released titles, adult results excluded and 20 results per page. Top rated requires 300 votes, consistent with the Remux feed. A plus after 10,000 indicates the 500-page browsing limit. |
| Genre | Movies can combine Science Fiction **or** Fantasy and Action **or** Adventure. Shows use their own combined genre IDs. Changing type carries related genres across when possible. |
| Trending | Scans the weekly ranking in order and filters it by genre. A plus sign indicates more pages. Rare matches can require **Check more trending titles**. |
| New | Uses your Remux New Movies and New Shows collections when present, preserving custom digital release and episode availability rules. Otherwise uses the indexed digital release or premiere date. |
| My Movies, My Shows | Browse the signed-in Jellyfin user's indexed titles, including unmatched local media. |

Jellybrid matches each live page to indexed Remux titles by provider ID for saved hearts and progress. Opening an unindexed poster requests a Remux search and requires a matching type and TMDB ID. Stream availability depends on the configured providers. No bulk catalog import is needed.

Restricted profiles, missing tokens and initial provider failures use the signed-in profile's Remux catalog. The client labels the active source. Check remote search, parental controls, tag and library restrictions, the allowed origin and the private token if you expected TMDB. If an individual title fails to open, check the provider ID and remote search on the same account.

### Operation and troubleshooting

Use `docker compose -f compose.homelab.yaml ps` to check service health. For logs, append a service name to `docker compose -f compose.homelab.yaml logs --tail=50`. Keep them private. A healthy container confirms that its process responds. Test an actual genre query and an authorized media file to check the providers.

| Symptom | What to check |
| --- | --- |
| TV cannot connect | Use a reachable LAN address for all three web services. Verify DNS, ports, firewall and HTTPS consistency. |
| Empty Home | Check that the library names in Remux match exactly and the Jellyfin scan has finished. |
| Download worker fails to start | Mount the storage first, ensure both host folders exist, then check UID 1000 write permission and hard links. |
| A worker returns 403 | Compare the exact browser origin, protocol and port with `JELLYBRID_ORIGIN`, then check profile permissions. |

Back up the media, named volumes, private settings and secrets before upgrades. Run `git pull --ff-only`, then repeat your original Compose startup command. To stop the full stack, use `docker compose -f compose.homelab.yaml down`. Keep its named volumes for the next start. Let downloads and watch parties finish before recreating workers.

### Private Homepage stream monitor

This optional companion is separate from the public Jellybrid client. [Homepage setup](homepage/README.md) covers dedicated keys, a private proxy route and the dashboard widget. It lists active Jellyfin and Remux sessions, viewer, title, device, playback method, progress and media bitrate. Everyone who can reach the private dashboard can see these details.

## First launch

Choose **Both**, **Local files**, or **Streaming**. For each server, open its signed-in client on a phone or computer, choose Quick Connect from the profile menu, and enter the TV code. Password sign-in is also available. Jellybrid reuses existing sign-ins. You can change modes later under **Account > Library setup**. Signing out clears both accounts on the TV.

- **Local files** uses Jellyfin for My Movies and My Shows, including custom media. Files must be indexed as movies or series and visible to your Jellyfin user. No provider ID is required.
- **Streaming** uses Remux for Trending Movies, Trending Shows, New Movies and New Shows.
- **Both** combines those shelves, search results, Favorites and Continue Watching. Jellybrid matches titles using provider IDs, then checks season and episode numbers. Unmatched local titles stay local. Extended episodes and alternate cuts keep their own Jellyfin items.

In **Both** mode, open a movie or episode and use **Local / Stream** above the file and track settings. On a TV, press Right from Play, move to the source you want and press OK. Select **Stream** to look for a matching release on Remux, then open the stream row to pick a version. Select **Local** to go back to the Jellyfin file. If a file fails, Jellybrid keeps your choice until you switch. Titles without a reliable match stay local.

Jellybrid prefers local files for new starts. Continue Watching opens the source that saved your position. Each server keeps its own progress. Switching sources refreshes the available audio and subtitle tracks and leaves your library setup unchanged.

## Optional downloads to your library

The full homelab stack already includes the downloader. When using existing servers, the base stack has no library write access. To enable downloads, set the four `DOWNLOAD_*` server and folder values in `.env` following `.env.example`. Use origins reachable from inside Docker and the existing movie and TV directories indexed by Jellyfin. Mount the storage before starting the stack. The worker runs as UID 1000 and needs write access and hard link support in each directory. Keep your media servers' read-only mounts. Use both Compose files for startup and updates.

```sh
docker compose -f compose.yaml -f compose.downloads.yaml up -d --build --wait
```

Choose **Both** and sign in with a Jellyfin administrator and a Remux account allowed to download. On a movie or individual episode, select **Stream** if a local version exists, choose a release, then select **Download to library** and confirm its details. The worker requests the original file from Remux. Playback quality, subtitle appearance and audio selections do not modify the saved file. Remux must supply a concrete release ID, a known file size and a proxied media file. Leave proxy bypass off for these sources. Only download media you have permission to keep.

When Remux offers a full English WebVTT track for the chosen release, the worker tries to save it beside the video as `.en.vtt` before the library scan. It skips forced and sparse tracks. A failed subtitle lookup leaves the video intact. Previously downloaded files stay as they are.

Use **Account → Downloads** to see progress, speed and estimated time, cancel an unfinished job, or request a scan again. Closing the app leaves transfers running. The service handles one file at a time with up to eight active or waiting jobs. It reserves 10 GiB by default. A hidden partial file becomes visible to Jellyfin only when the transfer finishes. Movies go into title and year folders, episodes into series and season folders. A release suffix distinguishes versions. Existing files are never replaced. The worker requests a Jellyfin library scan after each save. If the library view is stale, use **Refresh libraries** once the scan finishes.

Choose **Download next** on a waiting item to move it to the front of the queue. The active transfer keeps running and the remaining items keep their order. **Clear finished** asks for confirmation, then removes saved, failed and cancelled entries from your profile's history. Files on disk and unfinished jobs stay in place.

The download endpoint requires a configured browser origin and both sign-ins. The worker holds session credentials in memory during a job and stores recent job status and title metadata in the `downloads_state` volume. Restarting the worker interrupts active and queued jobs. Select the release again to retry. Keep the stack on a trusted network or use HTTPS for all services.

## Using the app

In **Both** mode, play a local movie or episode and open **Subtitles → Find online subtitles**. Jellybrid requests English text tracks from your configured Remux providers and keeps the local video playing through Jellyfin. This requires a matching catalog entry. Check the timing if the cut differs and use **Subtitle delay** to adjust it. Online selections apply to playback only.

In **Discover**, select the media type, genre or sort to open a centered picker. Use the arrows and OK on a TV. Back returns to the same poster and filters. The count shows whether you are browsing TMDB, Remux or Jellyfin. [Catalog behavior](#configure-live-discover) explains how Popular, New, Trending, Top rated and A–Z work.

With both servers connected, the type menu also offers **My Movies** and **My Shows**. These use Jellyfin’s genres and sort by premiere date, rating, name or play count. Local-only profiles go directly to their Jellyfin library.

Search shows a grid of posters with the year, media type and source. Use the arrow keys or remote to move between results. Back from a title returns to the selected card.

On a computer or phone, open your Jellybrid address in a browser and sign in. The desktop layout uses native scrolling, sideways swipes and shelf arrows. Phones use bottom navigation and a three-column grid. Browser playback can use the server's H.264/AAC HLS output through the locally hosted hls.js library. A server capable of converting the source is required for incompatible formats.

Use **Enter fullscreen** in the browser navigation or player, then **Exit fullscreen** to return. On phones that only support fullscreen video, the control appears in the player and opens the native video view. Jellybrid passes the selected text track and its delay to the native player. Your device controls the appearance there. Jellybrid restores your caption styling on exit. The TV app omits these controls.

Home, Search, Discover, Library, Favorites and Connect stay in the same places throughout browsing. On LG and wide desktops, move Left to the side menu and Right to return to the content. Phones keep the six controls at the bottom. Back sits inside the page. The app honors the device’s reduced motion setting.

On LG, each shelf has a View all button. Press Left at the first poster, then OK, or press the remote's yellow key (G on a keyboard) from a shelf. The TV grid fits eight posters per row on a 1920 × 1080 app canvas and seven on a 1280 × 720 canvas. An outlined heart beside the title turns teal when saved. Press Up from its first row to select another library. Back returns to the shelf. Returning from a title preserves the selected poster.

Use **Favorites** in the navigation menu for saved movies and shows. Press Up from Play, Resume or the season selector to reach the heart next to the title. OK toggles it on or off for the signed-in profile. The Favorites grid can show all saved titles, movies, or shows.

**Local file** opens in Jellyfin. A single file has no stream picker. When Jellyfin reports multiple versions, use the file selector. A playback error leaves the local item selected. Episodes marked **Streaming only** stay in the season list. Choose a Remux stream before playback. Availability depends on what each server lists and whether their episode numbering agrees.

Use the directional pad to browse. Press Up from the first populated shelf for the highlighted title's actions, then Up again for navigation. Pressing Left from View all also reaches the side menu. The page Back button, remote Back key and browser Back button return to the previous screen. On a series, Left and Right change seasons and Down enters the episode list.

Turn the Magic Remote wheel anywhere on Home to move between shelves. In a grid it moves by row. In a list or menu it moves between entries without activating them. Use the arrows or pointer to move across a shelf.

Title details start on Play or Resume. Press OK to watch, Down for Start over when available, or Right for stream settings. Move vertically between Stream, Audio and Subtitles. OK opens a list, Back cancels, and Left from a settings row returns to playback actions. In the stream list, Left and Right filter quality. Pause on a result for a track check. In Account, signing out requires confirmation.

If playback fails, **Retry this version** requests a new playback session for the same release at the last confirmed position. You can also press Play on the remote. If the server only offers a different release, use **Choose another version** to review it, or **Back to details** to change settings. Jellybrid keeps recent version and track selections in memory during the current session. A new device or a page reload can only use the history supplied by the server.

**Remove from Continue Watching** appears under **Start over** for a saved movie or episode. Confirming clears that item's resume position across clients for the current profile on the corresponding server. It leaves the file, favorite and watched status alone. This action is also available if the release is no longer playable.

During playback OK pauses or resumes. Left and Right preview a seek in ten-second steps. The bubble shows the destination and the signed change from the original position. OK commits and Back cancels. With the Magic Remote you can click or drag the timeline and release to jump. Down focuses Audio, then Right selects Subtitles. Use Up and Down in a track menu, OK to select or Back to dismiss. If a device cannot switch a track directly the app may request a new HLS stream at the current position. Some subtitles require server conversion.

### Watching shows

Next Up uses each server's queue. Episode pages include watched status, a link to the season and an autoplay switch saved for that browser or TV profile. Autoplay gives you eight seconds after the episode ends. Choose **Play next** to start immediately, **Choose stream** to pick a different release for a streaming episode, or **Cancel** to stop. During the countdown Jellybrid checks the next episode’s available sources. It prefers local files in the season, then uses Remux for streaming-only episodes. It favors the current language and picture quality and uses provider order to break ties. Opening a streaming-only episode manually in Both mode still lets you choose a stream. In the player, use the next episode icon at the top or press Up to reach a displayed intro skip button. Intro, recap and credit prompts depend on media segments or labeled chapter boundaries for the selected episode.

### Connect

- **Phone remote** — On the TV choose Connect → Phone remote → Pair a phone to this screen. In the player, the screen icon in the upper right opens Connect. Scan the QR code on your phone and tap Join. You can also use the remote option on the sign-in screen or enter the eight digits under Phone remote. The phone needs network access and the invite, with no media sign-in required. Use the directional pad for TV navigation, including track menus. Disconnect ends phone control. Choose Stop pairing on the host to revoke the code.
- **Watch Together** — Start a video, open Connect in the player and choose Watch Together → Start a watch party. Guests can scan the QR code, open the invite link or use Connect → Watch Together and enter the code. Sign in to the corresponding server, select Watch along and choose a matching version if prompted. The host can switch between shared and host-only playback controls. Chat and reactions are available in the party panel. Leaving the host player ends the party.
- Each participant must have access to the same item on the same server. Different edits can drift. Each screen gets its own media stream. Progress follows the signed-in accounts. The LAN relay forwards title, IDs, timing, control events, participant names and messages. Invites grant access, so share them only with trusted people. The relay has no public port or persistent store. Unpaired remote codes last five minutes, active sessions last at most twelve hours, and relay restarts end sessions.

### HDR on LG TVs

Jellybrid prefers Direct Play for compatible files. For HEVC HDR streams on Remux, it requests a copy of the original video when audio needs conversion or a different track. The TV controls distinguish Direct Play, HLS video copy and video conversion. These describe the requested route. Check the LG picture mode to confirm that the display entered HDR or Dolby Vision.

For HDR, automatic subtitle selection prefers a matching delivered text track or native captions. Image tracks that require burning into the picture are labeled in the menu. Selecting one can cause SDR conversion. Choose a text track or Off to return to original video. A release name, 4K resolution or 10-bit color alone cannot confirm HDR output.

### Subtitles

When several tracks share a language, Jellybrid numbers them and shows the number of timed captions (cues) for tracks it has checked. If the automatic choice is unreadable or has very few cues for the runtime, Jellybrid checks up to five other external text tracks in that language. It keeps your manual selection, including Off, and respects forced-only mode. Cue counts help identify partial tracks but cannot guarantee the timing matches your release.

If Remux supplies just one English track, check `DeduplicateSubtitleTracks` and `MaxExternalSubtitlesPerLanguage`. Disabling deduplication and allowing several tracks per language gives the player alternatives when the subtitle provider offers them. These settings apply to the entire Remux server.

Open **Account → Subtitle settings**, or **Subtitles → Subtitle settings** during playback. Left and Right change the preview. The color, size, vertical position, background opacity, edge and weight are saved automatically for this profile on this TV. Choose Restore defaults to undo appearance changes.

With a delivered text track playing, open **Subtitles → Subtitle delay**. Each adjustment moves the captions by 0.1 seconds. Press Left for earlier captions if they appear late, or Right for later captions if they appear early. You can also click Earlier or Later. Back keeps the adjustment. Reset to zero restores the original timing. Each offset applies to that source and subtitle track until you leave playback. Captions drawn by the TV or burned into the picture are outside Jellybrid's timing and appearance controls.

The UI keeps a limited window of posters around focus and delays backdrop requests during rapid scrolling. The client prefers compatible English audio tracks and lists WebVTT delivery URLs when supplied. The media server and TV determine actual playback capabilities. No forced bitrate reduction or guaranteed HDR format is implied.

## LG webOS launcher

Use a TV with Developer Mode enabled and a paired webOS CLI device. The launcher opens the same hosted client as the browser. Package it with the LAN origin reachable from your TV. Replace the example hostname and device alias. These PowerShell commands assume Node.js 24, Edge and the LG webOS CLI on PATH.

```powershell
npm.cmd ci
npm.cmd run vendor
$env:JELLYBRID_ORIGIN = 'http://media.home.arpa:8099'
npm.cmd run package
ares-install.cmd -d my-tv dist/com.jellybrid.tv_0.2.0_all.ipk
ares-launch.cmd -d my-tv com.jellybrid.tv
```

Keep Developer Mode active. Frontend changes are available after refreshing or reopening the client. Rebuild the launcher when changing the origin, icon or launcher code. The generated package contains the configured address. Keep it private.

## Development and verification

Use Node.js 24 and run `npm ci` and `npm run vendor` before local testing. The web client serves hls.js and qrcode-generator locally. The relay uses ws. Their upstream licenses apply. See the [design system and review guide](design/README.md) for component contracts, token generation and regression coverage.

| Command | What it checks |
| --- | --- |
| `npm test` | Token consistency, color pairs, syntax, onboarding, libraries, TV navigation, playback controls, captions, favorites and progress in headless Edge. |
| `npm run test:catalog` | Genre mapping, sort order, session isolation, fallback behavior, caching, token handling and Homepage session fields. |
| `npm run test:downloads` | Worker authentication, original-file transfers, scan requests, cancellation, incomplete files and overwrite protection using isolated test directories. |
| `npm run test:layout` | Seven fixture layouts in Edge. Inspect the captures in `dist/design`. |
| `node node_modules/playwright-core/cli.js install firefox` | Installs the Firefox binary for browser tests. |
| `npm run test:fullscreen` | With Playwright WebKit and Microsoft Edge installed, checks native fullscreen caption transitions under iPhone and Pixel device profiles. The optional MP4 fixture also checks timed cues during seeks on Edge. |
| `npm run test:browser` | With FFmpeg on PATH, plays a generated HLS clip and exercises the relay with two isolated browser sessions. |

Set `BROWSER=chrome` for the TV simulation on Chrome or `TEST_EDGE=1` for the browser test on Edge. For the optional TV playback fixture, supply a 120-second MP4 as `dist/clip.mp4`. Without it the media request exercises the error path. To test an existing deployment, set `TEST_DEPLOYED=1`, set `JELLYBRID_ORIGIN` to its exact address, and set `JELLYFIN_URL` if using a custom backend. The browser test uses simulated media responses and a real relay.

Before a TV release, use a known title at original quality. Check the television's HDR indicator, audio track changes, captions, seeking, resume, an episode and the remote wheel. Browser simulations cannot validate the television's decoder.

## License

Jellybrid is available under the [MIT License](LICENSE). Third-party components retain their own licenses. The [TMDB mark](https://files.readme.io/29c6fee-blue_short.svg) belongs to TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. See the [TMDB attribution guidelines](https://developer.themoviedb.org/docs/faq).
