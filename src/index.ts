// @ts-nocheck
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";
import fetch from "node-fetch";
import { z } from "zod";

const PORT = parseInt(process.env.PORT || "8080", 10);
const SPOTIFY_CLIENT_ID = process.env.SPOTIFY_CLIENT_ID || "";
const SPOTIFY_CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET || "";
const SPOTIFY_REFRESH_TOKEN = process.env.SPOTIFY_REFRESH_TOKEN || "";

const BASE_URL = "https://api.spotify.com/v1";

// ── Token cache ──────────────────────────────────────────────────────────────
let cachedToken: string | null = null;
let tokenExpiresAt = 0;

async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < tokenExpiresAt - 60000) {
    return cachedToken;
  }

  const params = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: SPOTIFY_REFRESH_TOKEN,
  });

  const credentials = Buffer.from(`${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`).toString("base64");

  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${credentials}`,
    },
    body: params.toString(),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Token refresh failed: ${res.status} ${err}`);
  }

  const data = await res.json() as any;
  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + data.expires_in * 1000;
  return cachedToken!;
}

// ── Spotify API helper ────────────────────────────────────────────────────────
async function spotifyRequest(method: string, path: string, body?: any, params?: Record<string, string>): Promise<any> {
  const token = await getAccessToken();
  let url = `${BASE_URL}${path}`;
  if (params && Object.keys(params).length > 0) {
    url += "?" + new URLSearchParams(params).toString();
  }

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return null;
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Spotify API error ${res.status}: ${err}`);
  }

  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// ── MCP Server ────────────────────────────────────────────────────────────────
const server = new McpServer({
  name: "spotify-complete",
  version: "1.0.0",
});

// ── 1. PLAYBACK ───────────────────────────────────────────────────────────────

server.tool(
  "play",
  "Resume playback or play a specific URI or list of track URIs",
  {
    device_id: z.string().optional().describe("Target device ID"),
    context_uri: z.string().optional().describe("Spotify URI of album/artist/playlist to play"),
    uris: z.array(z.string()).optional().describe("Array of track URIs to play"),
    offset_position: z.number().optional().describe("Zero-based track index to start from"),
    position_ms: z.number().optional().describe("Position in milliseconds to start from"),
  },
  async ({ device_id, context_uri, uris, offset_position, position_ms }) => {
    const params: Record<string, string> = {};
    if (device_id) params.device_id = device_id;

    const body: any = {};
    if (context_uri) body.context_uri = context_uri;
    if (uris) body.uris = uris;
    if (offset_position !== undefined) body.offset = { position: offset_position };
    if (position_ms !== undefined) body.position_ms = position_ms;

    await spotifyRequest("PUT", "/me/player/play", Object.keys(body).length ? body : undefined, params);
    return { content: [{ type: "text", text: "Playback started" }] };
  }
);

server.tool(
  "pause",
  "Pause playback",
  { device_id: z.string().optional().describe("Target device ID") },
  async ({ device_id }) => {
    const params: Record<string, string> = {};
    if (device_id) params.device_id = device_id;
    await spotifyRequest("PUT", "/me/player/pause", undefined, params);
    return { content: [{ type: "text", text: "Playback paused" }] };
  }
);

server.tool(
  "skip_next",
  "Skip to next track",
  { device_id: z.string().optional().describe("Target device ID") },
  async ({ device_id }) => {
    const params: Record<string, string> = {};
    if (device_id) params.device_id = device_id;
    await spotifyRequest("POST", "/me/player/next", undefined, params);
    return { content: [{ type: "text", text: "Skipped to next track" }] };
  }
);

server.tool(
  "skip_previous",
  "Skip to previous track",
  { device_id: z.string().optional().describe("Target device ID") },
  async ({ device_id }) => {
    const params: Record<string, string> = {};
    if (device_id) params.device_id = device_id;
    await spotifyRequest("POST", "/me/player/previous", undefined, params);
    return { content: [{ type: "text", text: "Went to previous track" }] };
  }
);

server.tool(
  "seek",
  "Seek to a position in the current track",
  {
    position_ms: z.number().describe("Position in milliseconds"),
    device_id: z.string().optional().describe("Target device ID"),
  },
  async ({ position_ms, device_id }) => {
    const params: Record<string, string> = { position_ms: String(position_ms) };
    if (device_id) params.device_id = device_id;
    await spotifyRequest("PUT", "/me/player/seek", undefined, params);
    return { content: [{ type: "text", text: `Seeked to ${position_ms}ms` }] };
  }
);

server.tool(
  "set_volume",
  "Set playback volume (0-100)",
  {
    volume_percent: z.number().min(0).max(100).describe("Volume level 0-100"),
    device_id: z.string().optional().describe("Target device ID"),
  },
  async ({ volume_percent, device_id }) => {
    const params: Record<string, string> = { volume_percent: String(Math.round(volume_percent)) };
    if (device_id) params.device_id = device_id;
    await spotifyRequest("PUT", "/me/player/volume", undefined, params);
    return { content: [{ type: "text", text: `Volume set to ${volume_percent}%` }] };
  }
);

server.tool(
  "get_current_track",
  "Get currently playing track and playback state",
  {},
  async () => {
    const data = await spotifyRequest("GET", "/me/player");
    if (!data) {
      return { content: [{ type: "text", text: "No active playback device" }] };
    }
    const track = data.item;
    const result = {
      is_playing: data.is_playing,
      track: track?.name || null,
      artists: track?.artists?.map((a: any) => a.name).join(", ") || null,
      album: track?.album?.name || null,
      progress_ms: data.progress_ms,
      duration_ms: track?.duration_ms || null,
      device: data.device ? { id: data.device.id, name: data.device.name, type: data.device.type, volume: data.device.volume_percent } : null,
      shuffle: data.shuffle_state,
      repeat: data.repeat_state,
    };
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_queue",
  "Get the current playback queue",
  {},
  async () => {
    const data = await spotifyRequest("GET", "/me/player/queue");
    if (!data) {
      return { content: [{ type: "text", text: "No queue data available" }] };
    }
    const result = {
      currently_playing: data.currently_playing ? {
        name: data.currently_playing.name,
        artists: data.currently_playing.artists?.map((a: any) => a.name).join(", "),
        uri: data.currently_playing.uri,
      } : null,
      queue: (data.queue || []).slice(0, 20).map((t: any) => ({
        name: t.name,
        artists: t.artists?.map((a: any) => a.name).join(", "),
        uri: t.uri,
      })),
    };
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ── 2. PLAYLISTS ──────────────────────────────────────────────────────────────

server.tool(
  "create_playlist",
  "Create a new playlist",
  {
    name: z.string().describe("Playlist name"),
    description: z.string().optional().describe("Playlist description"),
    public: z.boolean().optional().describe("Whether playlist is public (default: false)"),
  },
  async ({ name, description, public: isPublic }) => {
    const meData = await spotifyRequest("GET", "/me");
    const userId = meData.id;
    const playlist = await spotifyRequest("POST", `/users/${userId}/playlists`, {
      name,
      description: description || "",
      public: isPublic || false,
    });
    return {
      content: [{
        type: "text",
        text: JSON.stringify({ id: playlist.id, name: playlist.name, uri: playlist.uri, url: playlist.external_urls?.spotify }, null, 2),
      }],
    };
  }
);

server.tool(
  "add_to_playlist",
  "Add tracks to a playlist",
  {
    playlist_id: z.string().describe("Playlist ID"),
    uris: z.array(z.string()).describe("Array of Spotify track URIs to add"),
    position: z.number().optional().describe("Zero-based position to insert tracks"),
  },
  async ({ playlist_id, uris, position }) => {
    const body: any = { uris };
    if (position !== undefined) body.position = position;
    // Batch in groups of 100
    for (let i = 0; i < uris.length; i += 100) {
      const batch = uris.slice(i, i + 100);
      await spotifyRequest("POST", `/playlists/${playlist_id}/tracks`, { uris: batch, ...(position !== undefined ? { position: position + i } : {}) });
    }
    return { content: [{ type: "text", text: `Added ${uris.length} tracks to playlist` }] };
  }
);

server.tool(
  "remove_from_playlist",
  "Remove tracks from a playlist",
  {
    playlist_id: z.string().describe("Playlist ID"),
    uris: z.array(z.string()).describe("Array of Spotify track URIs to remove"),
  },
  async ({ playlist_id, uris }) => {
    await spotifyRequest("DELETE", `/playlists/${playlist_id}/tracks`, {
      tracks: uris.map((uri) => ({ uri })),
    });
    return { content: [{ type: "text", text: `Removed ${uris.length} tracks from playlist` }] };
  }
);

server.tool(
  "list_playlists",
  "List user's playlists",
  {
    limit: z.number().min(1).max(50).optional().describe("Number of playlists to return (default: 50)"),
    offset: z.number().optional().describe("Offset for pagination"),
  },
  async ({ limit, offset }) => {
    const params: Record<string, string> = { limit: String(limit || 50) };
    if (offset !== undefined) params.offset = String(offset);
    const data = await spotifyRequest("GET", "/me/playlists", undefined, params);
    const playlists = (data.items || []).map((p: any) => ({
      id: p.id,
      name: p.name,
      uri: p.uri,
      track_count: p.tracks?.total,
      public: p.public,
      owner: p.owner?.display_name,
    }));
    return { content: [{ type: "text", text: JSON.stringify({ total: data.total, playlists }, null, 2) }] };
  }
);

server.tool(
  "get_playlist",
  "Get playlist details and tracks",
  {
    playlist_id: z.string().describe("Playlist ID"),
    fields: z.string().optional().describe("Comma-separated fields to return"),
  },
  async ({ playlist_id, fields }) => {
    const params: Record<string, string> = {};
    if (fields) params.fields = fields;
    const data = await spotifyRequest("GET", `/playlists/${playlist_id}`, undefined, params);
    const result = {
      id: data.id,
      name: data.name,
      description: data.description,
      public: data.public,
      owner: data.owner?.display_name,
      followers: data.followers?.total,
      uri: data.uri,
      url: data.external_urls?.spotify,
      tracks: (data.tracks?.items || []).map((item: any) => ({
        name: item.track?.name,
        artists: item.track?.artists?.map((a: any) => a.name).join(", "),
        uri: item.track?.uri,
        added_at: item.added_at,
      })),
    };
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "update_playlist",
  "Update playlist name, description, or public status",
  {
    playlist_id: z.string().describe("Playlist ID"),
    name: z.string().optional().describe("New name"),
    description: z.string().optional().describe("New description"),
    public: z.boolean().optional().describe("New public status"),
  },
  async ({ playlist_id, name, description, public: isPublic }) => {
    const body: any = {};
    if (name !== undefined) body.name = name;
    if (description !== undefined) body.description = description;
    if (isPublic !== undefined) body.public = isPublic;
    await spotifyRequest("PUT", `/playlists/${playlist_id}`, body);
    return { content: [{ type: "text", text: "Playlist updated" }] };
  }
);

// ── 3. SEARCH ─────────────────────────────────────────────────────────────────

server.tool(
  "search_tracks",
  "Search for tracks on Spotify",
  {
    query: z.string().describe("Search query"),
    limit: z.number().min(1).max(50).optional().describe("Number of results (default: 10)"),
    market: z.string().optional().describe("ISO 3166-1 alpha-2 country code"),
  },
  async ({ query, limit, market }) => {
    const params: Record<string, string> = { q: query, type: "track", limit: String(limit || 10) };
    if (market) params.market = market;
    const data = await spotifyRequest("GET", "/search", undefined, params);
    const tracks = (data.tracks?.items || []).map((t: any) => ({
      name: t.name,
      artists: t.artists?.map((a: any) => a.name).join(", "),
      album: t.album?.name,
      uri: t.uri,
      id: t.id,
      duration_ms: t.duration_ms,
      popularity: t.popularity,
    }));
    return { content: [{ type: "text", text: JSON.stringify(tracks, null, 2) }] };
  }
);

server.tool(
  "search_albums",
  "Search for albums on Spotify",
  {
    query: z.string().describe("Search query"),
    limit: z.number().min(1).max(50).optional().describe("Number of results (default: 10)"),
  },
  async ({ query, limit }) => {
    const data = await spotifyRequest("GET", "/search", undefined, { q: query, type: "album", limit: String(limit || 10) });
    const albums = (data.albums?.items || []).map((a: any) => ({
      name: a.name,
      artists: a.artists?.map((x: any) => x.name).join(", "),
      release_date: a.release_date,
      uri: a.uri,
      id: a.id,
      total_tracks: a.total_tracks,
    }));
    return { content: [{ type: "text", text: JSON.stringify(albums, null, 2) }] };
  }
);

server.tool(
  "search_artists",
  "Search for artists on Spotify",
  {
    query: z.string().describe("Search query"),
    limit: z.number().min(1).max(50).optional().describe("Number of results (default: 10)"),
  },
  async ({ query, limit }) => {
    const data = await spotifyRequest("GET", "/search", undefined, { q: query, type: "artist", limit: String(limit || 10) });
    const artists = (data.artists?.items || []).map((a: any) => ({
      name: a.name,
      uri: a.uri,
      id: a.id,
      genres: a.genres,
      popularity: a.popularity,
      followers: a.followers?.total,
    }));
    return { content: [{ type: "text", text: JSON.stringify(artists, null, 2) }] };
  }
);

server.tool(
  "search_playlists",
  "Search for playlists on Spotify",
  {
    query: z.string().describe("Search query"),
    limit: z.number().min(1).max(50).optional().describe("Number of results (default: 10)"),
  },
  async ({ query, limit }) => {
    const data = await spotifyRequest("GET", "/search", undefined, { q: query, type: "playlist", limit: String(limit || 10) });
    const playlists = (data.playlists?.items || []).filter(Boolean).map((p: any) => ({
      name: p.name,
      owner: p.owner?.display_name,
      uri: p.uri,
      id: p.id,
      tracks: p.tracks?.total,
      public: p.public,
    }));
    return { content: [{ type: "text", text: JSON.stringify(playlists, null, 2) }] };
  }
);

// ── 4. LIBRARY ────────────────────────────────────────────────────────────────

server.tool(
  "save_track",
  "Save tracks to user's library",
  { ids: z.array(z.string()).describe("Array of Spotify track IDs") },
  async ({ ids }) => {
    await spotifyRequest("PUT", "/me/tracks", { ids });
    return { content: [{ type: "text", text: `Saved ${ids.length} track(s) to library` }] };
  }
);

server.tool(
  "remove_track",
  "Remove tracks from user's library",
  { ids: z.array(z.string()).describe("Array of Spotify track IDs") },
  async ({ ids }) => {
    await spotifyRequest("DELETE", "/me/tracks", { ids });
    return { content: [{ type: "text", text: `Removed ${ids.length} track(s) from library` }] };
  }
);

server.tool(
  "list_saved_tracks",
  "List tracks saved in user's library",
  {
    limit: z.number().min(1).max(50).optional().describe("Number of tracks (default: 20)"),
    offset: z.number().optional().describe("Offset for pagination"),
  },
  async ({ limit, offset }) => {
    const params: Record<string, string> = { limit: String(limit || 20) };
    if (offset !== undefined) params.offset = String(offset);
    const data = await spotifyRequest("GET", "/me/tracks", undefined, params);
    const tracks = (data.items || []).map((item: any) => ({
      name: item.track?.name,
      artists: item.track?.artists?.map((a: any) => a.name).join(", "),
      album: item.track?.album?.name,
      uri: item.track?.uri,
      id: item.track?.id,
      added_at: item.added_at,
    }));
    return { content: [{ type: "text", text: JSON.stringify({ total: data.total, tracks }, null, 2) }] };
  }
);

server.tool(
  "save_album",
  "Save albums to user's library",
  { ids: z.array(z.string()).describe("Array of Spotify album IDs") },
  async ({ ids }) => {
    await spotifyRequest("PUT", "/me/albums", { ids });
    return { content: [{ type: "text", text: `Saved ${ids.length} album(s) to library` }] };
  }
);

server.tool(
  "list_saved_albums",
  "List albums saved in user's library",
  {
    limit: z.number().min(1).max(50).optional().describe("Number of albums (default: 20)"),
    offset: z.number().optional().describe("Offset for pagination"),
  },
  async ({ limit, offset }) => {
    const params: Record<string, string> = { limit: String(limit || 20) };
    if (offset !== undefined) params.offset = String(offset);
    const data = await spotifyRequest("GET", "/me/albums", undefined, params);
    const albums = (data.items || []).map((item: any) => ({
      name: item.album?.name,
      artists: item.album?.artists?.map((a: any) => a.name).join(", "),
      release_date: item.album?.release_date,
      total_tracks: item.album?.total_tracks,
      uri: item.album?.uri,
      id: item.album?.id,
      added_at: item.added_at,
    }));
    return { content: [{ type: "text", text: JSON.stringify({ total: data.total, albums }, null, 2) }] };
  }
);

// ── 5. ARTISTS ────────────────────────────────────────────────────────────────

server.tool(
  "get_artist",
  "Get artist details",
  { artist_id: z.string().describe("Spotify artist ID") },
  async ({ artist_id }) => {
    const data = await spotifyRequest("GET", `/artists/${artist_id}`);
    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          id: data.id,
          name: data.name,
          genres: data.genres,
          popularity: data.popularity,
          followers: data.followers?.total,
          uri: data.uri,
          url: data.external_urls?.spotify,
        }, null, 2),
      }],
    };
  }
);

server.tool(
  "get_artist_top_tracks",
  "Get an artist's top tracks",
  {
    artist_id: z.string().describe("Spotify artist ID"),
    market: z.string().optional().describe("ISO 3166-1 alpha-2 country code (default: US)"),
  },
  async ({ artist_id, market }) => {
    const data = await spotifyRequest("GET", `/artists/${artist_id}/top-tracks`, undefined, { market: market || "US" });
    const tracks = (data.tracks || []).map((t: any) => ({
      name: t.name,
      album: t.album?.name,
      uri: t.uri,
      id: t.id,
      duration_ms: t.duration_ms,
      popularity: t.popularity,
    }));
    return { content: [{ type: "text", text: JSON.stringify(tracks, null, 2) }] };
  }
);

server.tool(
  "get_artist_albums",
  "Get an artist's albums",
  {
    artist_id: z.string().describe("Spotify artist ID"),
    include_groups: z.string().optional().describe("Comma-separated: album,single,appears_on,compilation"),
    limit: z.number().min(1).max(50).optional().describe("Number of albums (default: 20)"),
  },
  async ({ artist_id, include_groups, limit }) => {
    const params: Record<string, string> = { limit: String(limit || 20) };
    if (include_groups) params.include_groups = include_groups;
    const data = await spotifyRequest("GET", `/artists/${artist_id}/albums`, undefined, params);
    const albums = (data.items || []).map((a: any) => ({
      name: a.name,
      type: a.album_type,
      release_date: a.release_date,
      total_tracks: a.total_tracks,
      uri: a.uri,
      id: a.id,
    }));
    return { content: [{ type: "text", text: JSON.stringify({ total: data.total, albums }, null, 2) }] };
  }
);

server.tool(
  "follow_artist",
  "Follow one or more artists",
  { ids: z.array(z.string()).describe("Array of Spotify artist IDs") },
  async ({ ids }) => {
    await spotifyRequest("PUT", "/me/following", { ids }, { type: "artist" });
    return { content: [{ type: "text", text: `Now following ${ids.length} artist(s)` }] };
  }
);

// ── 6. PODCASTS ───────────────────────────────────────────────────────────────

server.tool(
  "get_show",
  "Get podcast show details",
  {
    show_id: z.string().describe("Spotify show ID"),
    market: z.string().optional().describe("ISO 3166-1 alpha-2 country code"),
  },
  async ({ show_id, market }) => {
    const params: Record<string, string> = {};
    if (market) params.market = market;
    const data = await spotifyRequest("GET", `/shows/${show_id}`, undefined, params);
    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          id: data.id,
          name: data.name,
          publisher: data.publisher,
          description: data.description,
          total_episodes: data.total_episodes,
          uri: data.uri,
          url: data.external_urls?.spotify,
          explicit: data.explicit,
        }, null, 2),
      }],
    };
  }
);

server.tool(
  "list_episodes",
  "List episodes of a podcast show",
  {
    show_id: z.string().describe("Spotify show ID"),
    limit: z.number().min(1).max(50).optional().describe("Number of episodes (default: 20)"),
    offset: z.number().optional().describe("Offset for pagination"),
    market: z.string().optional().describe("ISO 3166-1 alpha-2 country code"),
  },
  async ({ show_id, limit, offset, market }) => {
    const params: Record<string, string> = { limit: String(limit || 20) };
    if (offset !== undefined) params.offset = String(offset);
    if (market) params.market = market;
    const data = await spotifyRequest("GET", `/shows/${show_id}/episodes`, undefined, params);
    const episodes = (data.items || []).map((e: any) => ({
      id: e.id,
      name: e.name,
      description: e.description,
      duration_ms: e.duration_ms,
      release_date: e.release_date,
      uri: e.uri,
      explicit: e.explicit,
    }));
    return { content: [{ type: "text", text: JSON.stringify({ total: data.total, episodes }, null, 2) }] };
  }
);

server.tool(
  "save_show",
  "Save podcast shows to user's library",
  { ids: z.array(z.string()).describe("Array of Spotify show IDs") },
  async ({ ids }) => {
    await spotifyRequest("PUT", "/me/shows", undefined, { ids: ids.join(",") });
    return { content: [{ type: "text", text: `Saved ${ids.length} show(s) to library` }] };
  }
);

server.tool(
  "get_episode",
  "Get a specific podcast episode",
  {
    episode_id: z.string().describe("Spotify episode ID"),
    market: z.string().optional().describe("ISO 3166-1 alpha-2 country code"),
  },
  async ({ episode_id, market }) => {
    const params: Record<string, string> = {};
    if (market) params.market = market;
    const data = await spotifyRequest("GET", `/episodes/${episode_id}`, undefined, params);
    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          id: data.id,
          name: data.name,
          show: data.show?.name,
          description: data.description,
          duration_ms: data.duration_ms,
          release_date: data.release_date,
          uri: data.uri,
          url: data.external_urls?.spotify,
          explicit: data.explicit,
          resume_point: data.resume_point,
        }, null, 2),
      }],
    };
  }
);

// ── 7. ANALYTICS ─────────────────────────────────────────────────────────────

server.tool(
  "get_recently_played",
  "Get user's recently played tracks",
  {
    limit: z.number().min(1).max(50).optional().describe("Number of tracks (default: 20)"),
    after: z.number().optional().describe("Unix timestamp in ms — return tracks after this cursor"),
    before: z.number().optional().describe("Unix timestamp in ms — return tracks before this cursor"),
  },
  async ({ limit, after, before }) => {
    const params: Record<string, string> = { limit: String(limit || 20) };
    if (after !== undefined) params.after = String(after);
    if (before !== undefined) params.before = String(before);
    const data = await spotifyRequest("GET", "/me/player/recently-played", undefined, params);
    const tracks = (data.items || []).map((item: any) => ({
      name: item.track?.name,
      artists: item.track?.artists?.map((a: any) => a.name).join(", "),
      uri: item.track?.uri,
      played_at: item.played_at,
    }));
    return { content: [{ type: "text", text: JSON.stringify({ tracks, cursors: data.cursors }, null, 2) }] };
  }
);

server.tool(
  "get_top_tracks",
  "Get user's top tracks",
  {
    time_range: z.enum(["short_term", "medium_term", "long_term"]).optional().describe("Time range: short_term (4 weeks), medium_term (6 months), long_term (years). Default: medium_term"),
    limit: z.number().min(1).max(50).optional().describe("Number of tracks (default: 20)"),
    offset: z.number().optional().describe("Offset for pagination"),
  },
  async ({ time_range, limit, offset }) => {
    const params: Record<string, string> = {
      time_range: time_range || "medium_term",
      limit: String(limit || 20),
    };
    if (offset !== undefined) params.offset = String(offset);
    const data = await spotifyRequest("GET", "/me/top/tracks", undefined, params);
    const tracks = (data.items || []).map((t: any, i: number) => ({
      rank: i + 1,
      name: t.name,
      artists: t.artists?.map((a: any) => a.name).join(", "),
      album: t.album?.name,
      uri: t.uri,
      popularity: t.popularity,
    }));
    return { content: [{ type: "text", text: JSON.stringify({ total: data.total, time_range: time_range || "medium_term", tracks }, null, 2) }] };
  }
);

server.tool(
  "get_top_artists",
  "Get user's top artists",
  {
    time_range: z.enum(["short_term", "medium_term", "long_term"]).optional().describe("Time range: short_term (4 weeks), medium_term (6 months), long_term (years). Default: medium_term"),
    limit: z.number().min(1).max(50).optional().describe("Number of artists (default: 20)"),
    offset: z.number().optional().describe("Offset for pagination"),
  },
  async ({ time_range, limit, offset }) => {
    const params: Record<string, string> = {
      time_range: time_range || "medium_term",
      limit: String(limit || 20),
    };
    if (offset !== undefined) params.offset = String(offset);
    const data = await spotifyRequest("GET", "/me/top/artists", undefined, params);
    const artists = (data.items || []).map((a: any, i: number) => ({
      rank: i + 1,
      name: a.name,
      genres: a.genres,
      popularity: a.popularity,
      followers: a.followers?.total,
      uri: a.uri,
    }));
    return { content: [{ type: "text", text: JSON.stringify({ total: data.total, time_range: time_range || "medium_term", artists }, null, 2) }] };
  }
);

// ── Express + HTTP transport ──────────────────────────────────────────────────
const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", server: "spotify-complete", version: "1.0.0" });
});

app.post("/mcp", async (req, res) => {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => transport.close());
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

app.get("/mcp", async (req, res) => {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => transport.close());
  await server.connect(transport);
  await transport.handleRequest(req, res);
});

app.delete("/mcp", async (req, res) => {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => transport.close());
  await server.connect(transport);
  await transport.handleRequest(req, res);
});

app.listen(PORT, () => {
  console.log(`spotify-complete MCP server running on port ${PORT}`);
});
