import type { SearchCandidate, AnalysisResult, UserInfo, Playlist } from "./types";

const API = "http://localhost:8000";

// ── Search ──────────────────────────────────────────────────────────────────

export async function fetchSearch(
  q: string,
  count: number = 5
): Promise<SearchCandidate[]> {
  if (!q.trim()) return [];
  const res = await fetch(
    `${API}/search?q=${encodeURIComponent(q)}&count=${count}`
  );
  if (!res.ok) throw new Error(`Search failed: ${res.status}`);
  const data = await res.json();
  return data.results || [];
}

// ── History Sync ────────────────────────────────────────────────────────────

export async function syncHistory(
  track: SearchCandidate,
  user: UserInfo
): Promise<void> {
  try {
    await fetch(`${API}/sync-history`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...track,
        user_email: user.email,
        user_name: user.name,
        user_picture: user.picture,
      }),
    });
  } catch (err) {
    console.error("Failed to sync history:", err);
  }
}

export async function fetchRecentTracks(
  email: string
): Promise<SearchCandidate[]> {
  try {
    const res = await fetch(
      `${API}/recent-tracks?email=${encodeURIComponent(email)}`
    );
    if (!res.ok) return [];
    const data = await res.json();
    return data.results || [];
  } catch {
    return [];
  }
}

// ── Playlists ───────────────────────────────────────────────────────────────

export async function fetchPlaylists(email: string): Promise<Playlist[]> {
  const res = await fetch(`${API}/playlists?email=${encodeURIComponent(email)}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.playlists || [];
}

export async function createPlaylist(name: string, email: string): Promise<void> {
  await fetch(`${API}/playlists`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, user_email: email })
  });
}

export async function fetchPlaylistTracks(playlistId: number, email: string): Promise<SearchCandidate[]> {
  const res = await fetch(`${API}/playlists/${playlistId}/tracks?email=${encodeURIComponent(email)}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.results || [];
}

export async function addTrackToPlaylist(playlistId: number, track: SearchCandidate, email: string): Promise<void> {
  await fetch(`${API}/playlists/${playlistId}/tracks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...track, user_email: email })
  });
}

export async function removeTrackFromPlaylist(playlistId: number, trackId: string, email: string): Promise<void> {
  await fetch(`${API}/playlists/${playlistId}/tracks/${encodeURIComponent(trackId)}?email=${encodeURIComponent(email)}`, {
    method: "DELETE"
  });
}

// ── Analyze by URL ──────────────────────────────────────────────────────────

export async function analyzeUrl(
  url: string,
  title: string
): Promise<AnalysisResult> {
  const res = await fetch(`${API}/analyze_url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, title }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || `Server error ${res.status}`);
  }
  return res.json();
}

// ── Analyze by file upload ──────────────────────────────────────────────────

export async function analyzeFile(file: File): Promise<AnalysisResult> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(`${API}/analyze`, { method: "POST", body: formData });
  if (!res.ok)
    throw new Error(`Server returned ${res.status} ${res.statusText}`);
  return res.json();
}

// ── Stream URL helper ───────────────────────────────────────────────────────

export function streamUrl(videoId: string): string {
  return `${API}/stream/${videoId}`;
}

export async function fetchLyrics(youtubeId: string): Promise<{lyrics: string}> {
  const res = await fetch(`${API}/lyrics/${encodeURIComponent(youtubeId)}`);
  if (!res.ok) return { lyrics: "" };
  return res.json();
}

// ── Prefetch — pre-download audio for faster playback ───────────────────────

export function prefetchTracks(ids: string[]): void {
  if (ids.length === 0) return;
  fetch(`${API}/prefetch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids: ids.slice(0, 3) }),
  }).catch(() => {
    /* fire-and-forget — don't block on prefetch failures */
  });
}

export async function deletePlaylist(playlistId: number, email: string): Promise<void> {
  const res = await fetch(`${API}/playlists/${playlistId}?email=${encodeURIComponent(email)}`, {
    method: "DELETE"
  });
  if (!res.ok) {
    throw new Error(`Failed to delete playlist: ${res.status}`);
  }
}

export async function renamePlaylist(playlistId: number, email: string, name: string): Promise<void> {
  const res = await fetch(`${API}/playlists/${playlistId}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`, {
    method: "PUT"
  });
  if (!res.ok) {
    throw new Error(`Failed to rename playlist: ${res.status}`);
  }
}

export async function updateUserPicture(email: string, pictureUrl: string): Promise<void> {
  const res = await fetch(`${API}/playlists/user/picture?email=${encodeURIComponent(email)}&picture_url=${encodeURIComponent(pictureUrl)}`, {
    method: "PUT"
  });
  if (!res.ok) {
    throw new Error(`Failed to update user picture: ${res.status}`);
  }
}

export async function registerTrackPlay(track: SearchCandidate): Promise<void> {
  try {
    await fetch(`${API}/recommendations/check-and-populate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        youtube_id: track.id,
        title: track.title,
        uploader: track.uploader,
      }),
    });
  } catch (err) {
    console.error("Failed to register track play:", err);
  }
}

// ── Auth ────────────────────────────────────────────────────────────────────

export async function authRegister(name: string, email: string, password: string): Promise<{ status: string; email: string }> {
  const res = await fetch(`${API}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || "Registration failed");
  return data;
}

export async function authLogin(email: string, password: string): Promise<{ status: string; user: UserInfo }> {
  const res = await fetch(`${API}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || "Login failed");
  return data;
}

export async function authVerify(email: string, code: string): Promise<{ status: string; user: UserInfo }> {
  const res = await fetch(`${API}/auth/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, code }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || "Verification failed");
  return data;
}

export async function authResendCode(email: string): Promise<{ status: string }> {
  const res = await fetch(`${API}/auth/resend-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || "Failed to resend code");
  return data;
}

