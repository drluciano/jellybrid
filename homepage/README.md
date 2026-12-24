# Current streams on Homepage

Use this optional companion on a **private [Homepage](https://gethomepage.dev/) dashboard**. Anyone who can reach the activity endpoint can see current viewers, devices, titles and playback status. Keep it behind the same network restrictions or authentication as your private dashboard. Never publish it on the Jellybrid web origin.

## Setup

1. In each media server's administration dashboard, create a dedicated API key named Homepage. Treat both as administrator secrets. Create two plain text files named `jellyfin` and `remux`, each holding only the corresponding key. Use a private directory outside the repository, readable by the container's UID 1000. On Linux, use mode 700 on the directory and 600 on both files.
2. From the repository's `homepage/` directory, create a private `.env` using Docker-reachable addresses. Replace the example values.

```dotenv
ACTIVITY_JELLYFIN_URL=http://media.home.arpa:8096
ACTIVITY_REMUX_URL=http://media.home.arpa:8097
ACTIVITY_KEYS=/path/to/private/activity-keys
```

3. Start the service. It binds to loopback on the Docker host.

```sh
docker compose -p jellybrid-activity -f compose.activity.yaml up -d --wait
```

4. Have the private dashboard proxy serve `GET /activity` from `127.0.0.1:3081/activity`. For example, if Caddy runs on the Docker host and Homepage listens on port 3080, put these handlers inside the existing private site block. Retain any existing authentication. Restrict access to the networks you trust. A public tunnel that connects from localhost can appear to be a local client.

```caddyfile
@streams {
    path /activity
    remote_ip private_ranges 100.64.0.0/10
}
handle @streams {
    reverse_proxy 127.0.0.1:3081
}
handle {
    reverse_proxy 127.0.0.1:3080
}
```

5. Back up Homepage's existing custom files. Append [custom.js](custom.js) and [custom.css](custom.css) once to the corresponding files in its config directory. Keep the scripts out of the public Jellybrid web folder. Reload Homepage. This version locates the system widgets by `#information-widgets` and tracks their responsive margins.

## What the numbers mean

The visible dashboard requests an update every ten seconds. The service reuses the most recent result for seven seconds. It reads only `/Sessions` on the two configured servers, filters out idle devices and returns a small summary. It excludes raw API keys, IP addresses, paths and playback URLs. Nothing is written to a viewing history.

**Media bitrate** uses the server's transcode bitrate when available. For direct playback it uses source metadata or the available video and selected audio bitrates. A dash means the server supplied no reliable figure. Network transfers can arrive in bursts, so the displayed rate cannot diagnose instantaneous bandwidth.

If a server is marked unavailable, check its URL, its dedicated key and directory permissions. The other server can still report activity. If no panel appears, confirm the custom files loaded, the private proxy route works and Homepage still has the system widget element. Remove the handlers and the appended snippets and run `docker compose -p jellybrid-activity -f compose.activity.yaml down` to uninstall. Revoke the dedicated keys when retiring the integration.
