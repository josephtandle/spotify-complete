# Spotify Complete MCP Server

You're already using Spotify. Now let your AI assistant control it.

Search tracks, manage playlists, control playback, follow artists, and pull your listening analytics, all through natural language. No more context-switching between your music app and your AI.

## Tools

| Category | Tool | Description |
|----------|------|-------------|
| Playback | `play` | Resume or play a URI/track list |
| Playback | `pause` | Pause playback |
| Playback | `skip_next` | Skip to next track |
| Playback | `skip_previous` | Go to previous track |
| Playback | `seek` | Seek to position in track |
| Playback | `set_volume` | Set volume 0-100 |
| Playback | `get_current_track` | Get currently playing track and state |
| Playback | `get_queue` | Get playback queue |
| Playlists | `create_playlist` | Create a new playlist |
| Playlists | `add_to_playlist` | Add tracks to a playlist |
| Playlists | `remove_from_playlist` | Remove tracks from a playlist |
| Playlists | `list_playlists` | List user's playlists |
| Playlists | `get_playlist` | Get playlist details and tracks |
| Playlists | `update_playlist` | Update playlist name/description/public status |
| Search | `search_tracks` | Search for tracks |
| Search | `search_albums` | Search for albums |
| Search | `search_artists` | Search for artists |
| Search | `search_playlists` | Search for playlists |
| Library | `save_track` | Save tracks to library |
| Library | `remove_track` | Remove tracks from library |
| Library | `list_saved_tracks` | List saved tracks |
| Library | `save_album` | Save albums to library |
| Library | `list_saved_albums` | List saved albums |
| Artists | `get_artist` | Get artist details |
| Artists | `get_artist_top_tracks` | Get artist's top tracks |
| Artists | `get_artist_albums` | Get artist's albums |
| Artists | `follow_artist` | Follow artists |
| Podcasts | `get_show` | Get podcast show details |
| Podcasts | `list_episodes` | List podcast episodes |
| Podcasts | `save_show` | Save shows to library |
| Podcasts | `get_episode` | Get episode details |
| Analytics | `get_recently_played` | Get recently played tracks |
| Analytics | `get_top_tracks` | Get top tracks by time range |
| Analytics | `get_top_artists` | Get top artists by time range |

## Setup

You need a Spotify Developer app. Create one at [developer.spotify.com](https://developer.spotify.com/dashboard).

Set these environment variables:

- `SPOTIFY_CLIENT_ID` - Your Spotify app client ID
- `SPOTIFY_CLIENT_SECRET` - Your Spotify app client secret
- `SPOTIFY_REFRESH_TOKEN` - OAuth refresh token with the required scopes

### Required Scopes

Your refresh token must include:
- `user-modify-playback-state`
- `user-read-playback-state`
- `user-read-currently-playing`
- `playlist-read-private`
- `playlist-modify-private`
- `playlist-modify-public`
- `user-library-read`
- `user-library-modify`
- `user-follow-modify`
- `user-top-read`
- `user-read-recently-played`

## Getting a Refresh Token

Use Spotify's Authorization Code flow with PKCE. Several CLI tools can help you obtain a refresh token. A simple option: use [spotify-token-cli](https://github.com/nicktacular/spotify-token-cli) or the Spotify Web Playback SDK playground.

## Health Check

```
GET /health
```

Returns `{"status":"ok","server":"spotify-complete","version":"1.0.0"}`.

---

Built for the [Mastermind](https://mastermindshq.business) AI automation community.
