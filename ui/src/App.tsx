/**
 * App — root component (thin orchestrator).
 *
 * All state logic is delegated to custom hooks.
 * This component only wires hooks together and renders the layout.
 */

import { useState } from "react";
import "./App.css";

import type { SearchCandidate, AnalysisResult, Playlist } from "./types";
import { analyzeUrl, analyzeFile, updateUserPicture } from "./api";

// Hooks
import { useAuth } from "./hooks/useAuth";
import { useSearch } from "./hooks/useSearch";
import { usePlayer } from "./hooks/usePlayer";
import { usePlaylists } from "./hooks/usePlaylists";

// Components
import { ImportIcon, SparklesIcon } from "./components/shared";
import { SearchBar, SearchResults } from "./components/search";
import { AnalysisView, HomeView, PlaylistView } from "./components/views";
import { Player } from "./components/player";
import { ImportModal, CreatePlaylistModal } from "./components/modals";
import { Sidebar } from "./components/layout";
import AuthPage from "./components/views/AuthPage";

// ── App ──────────────────────────────────────────────────────────────────────
import { useEffect } from "react";
import { extractColorsFromImage, applyTheme, resetTheme } from "./utils/theme";

function App() {
  // ── Hooks ────────────────────────────────────────────────────────────────
  const auth = useAuth();
  const search = useSearch();
  const player = usePlayer(auth.user);
  const playlists = usePlaylists({
    user: auth.user,
    setRecentTracks: player.setRecentTracks,
  });

  const [isPlaying, setIsPlaying] = useState(false);

  // ── Theme Effect ────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    
    const update = async () => {
      if (player.playingTrack && isPlaying) {
        try {
          const colors = await extractColorsFromImage(player.playingTrack.thumbnail);
          if (!cancelled) applyTheme(colors);
        } catch (err) {
          if (!cancelled) {
            console.warn("Theme extraction failed:", err);
            resetTheme();
          }
        }
      } else {
        resetTheme();
      }
    };

    update();
    return () => { cancelled = true; };
  }, [player.playingTrack?.id, isPlaying]);

  // ── Theme State & Effect ──────────────────────────────────────────────────
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("theme");
    if (saved === "dark") return "dark";
    if (saved === "light") return "light";
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });

  useEffect(() => {
    if (theme === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
    localStorage.setItem("theme", theme);
  }, [theme]);

  // ── Local UI state ───────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<"home" | "search" | "analysis" | "playlist">("home");
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showCreatePlaylistModal, setShowCreatePlaylistModal] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register" | null>(null);

  // ── Analysis state ───────────────────────────────────────────────────────
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingLabel, setProcessingLabel] = useState("Analyzing track...");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AnalysisResult[]>([]);

  // ── Handlers ─────────────────────────────────────────────────────────────

  const handleSearchSubmit = async () => {
    await search.handleSearchSubmit();
    setActiveTab("search");
  };

  const handleSelectCandidate = async (candidate: SearchCandidate) => {
    search.setShowDropdown(false);
    setError(null);
    setIsProcessing(true);
    setActiveTab("analysis");
    setProcessingLabel(`Downloading "${candidate.title}"...`);

    try {
      const data = await analyzeUrl(candidate.url, candidate.title);
      setResult(data);
      setHistory((prev) => [data, ...prev.slice(0, 19)]);
    } catch (err: any) {
      setError(err.message || "Failed to analyze track.");
    } finally {
      setIsProcessing(false);
      setProcessingLabel("Analyzing track...");
    }
  };

  const handleFileSelected = async (file: File) => {
    if (!file.name.endsWith(".mp3") && !file.name.endsWith(".wav") && !file.name.endsWith(".flac")) {
      setError("Please upload an MP3, WAV, or FLAC file.");
      return;
    }
    setShowImportModal(false);
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProcessingLabel("Analyzing track...");

    try {
      const data = await analyzeFile(file);
      setResult(data);
      setHistory((prev) => [data, ...prev.slice(0, 19)]);
    } catch (err: any) {
      setError(err.message || "Failed to analyze the song.");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSelectPlaylist = async (pl: Playlist) => {
    setSelectedPlaylist(pl);
    setActiveTab("playlist");
    try {
      const tracks = await playlists.loadPlaylistTracks(pl);
      search.setPageResults(tracks);
      search.setPageQuery(`Playlist: ${pl.name}`);
    } catch {
      search.setPageResults([]);
    }
  };

  const goHome = () => {
    setActiveTab("home");
    search.clearSearch();
  };

  // ── Render ───────────────────────────────────────────────────────────────

  const [isCollapsed, setIsCollapsed] = useState(false);

  return (
    <div className={`app-shell ${isCollapsed ? 'sidebar-collapsed' : ''}`}>
      {/* ══ SIDEBAR ═════════════════════════════════════════════════════════ */}
      <Sidebar
        history={history}
        activeFilename={result?.filename ?? null}
        onSelect={(h) => { setResult(h); setActiveTab("analysis"); setError(null); }}
        onHome={goHome}
        onAnalysisClick={() => setActiveTab("analysis")}
        activeTab={activeTab}
        playlists={playlists.playlists}
        onShowCreatePlaylist={() => setShowCreatePlaylistModal(true)}
        onSelectPlaylist={handleSelectPlaylist}
        isCollapsed={isCollapsed}
        setIsCollapsed={setIsCollapsed}
      />

      <div className="app-content">
        {/* ══ HEADER ══════════════════════════════════════════════════════════ */}
        <header className="app-header">
          <div className="header-center">
            <SearchBar
              query={search.searchQuery}
              onQueryChange={search.handleQueryChange}
              onSubmit={handleSearchSubmit}
              dropdownResults={search.dropdownResults}
              showDropdown={search.showDropdown}
              setShowDropdown={search.setShowDropdown}
              onSelectCandidate={player.handlePlayTrack}
            />
          </div>

          <div className="header-right">
            <button
              onClick={() => setTheme(prev => prev === "light" ? "dark" : "light")}
              className="theme-toggle-btn"
              title={theme === "light" ? "Switch to Dark Mode" : "Switch to Light Mode"}
              style={{ marginRight: '8px' }}
            >
              {theme === "light" ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="5" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                  <line x1="1" y1="12" x2="3" y2="12" />
                  <line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </svg>
              )}
            </button>
            <button
              id="import-btn"
              className="header-import-btn"
              title="Import a local audio file"
              onClick={() => setShowImportModal(true)}
            >
              <ImportIcon />
              <span className="header-import-label">Import</span>
            </button>
            {auth.user ? (
              <div className="header-profile" style={{ paddingLeft: '16px', borderLeft: '1px solid var(--border)', borderRight: 'none' }}>
                <img src={auth.user.picture} alt="" className="header-profile-img" />
                <div className="header-profile-info">
                  <div className="header-profile-name">{auth.user.name}</div>
                  <button className="logout-btn" onClick={auth.handleLogout}>
                    Logout
                  </button>
                </div>
              </div>
            ) : (
              <div className="header-login-wrapper" style={{ paddingLeft: '16px', borderLeft: '1px solid var(--border)', borderRight: 'none', display: 'flex', gap: '8px' }}>
                <button className="nm-btn" onClick={() => setAuthMode("login")} style={{ padding: "8px 16px" }}>
                  Log In
                </button>
                <button className="nm-btn" onClick={() => setAuthMode("register")} style={{ padding: "8px 16px", background: "var(--accent)", color: "var(--bg)" }}>
                  Register
                </button>
              </div>
            )}
          </div>
        </header>

        {/* ══ BODY ════════════════════════════════════════════════════════════ */}
        <main className="app-main">
          <div className={`main-center ${activeTab === "home" ? "main-center--wide" : ""}`}>
            {/* 1. HOME */}
            {activeTab === "home" && (
              <HomeView
                recentTracks={player.recentTracks}
                playlists={playlists.playlists}
                playlistTracks={playlists.playlistTracks}
                onPlayTrack={player.handlePlayTrack}
                onSelectPlaylist={handleSelectPlaylist}
              />
            )}

            {/* 2. SEARCH RESULTS */}
            {activeTab === "search" && (
              <SearchResults
                pageQuery={search.pageQuery}
                pageResults={search.pageResults}
                isSearching={search.isSearching}
                searchError={search.searchError}
                playingTrackId={player.playingTrack?.id ?? null}
                likedTrackIds={playlists.likedTrackIds}
                onPlayTrack={player.handlePlayTrack}
                onToggleLike={playlists.handleToggleLike}
              />
            )}

            {/* 3. ANALYSIS */}
            {activeTab === "analysis" && (
              <div className="nm-analysis-view fade-in">
                {isProcessing ? (
                  <div className="nm-card nm-processing">
                    <div className="nm-spinner"></div>
                    <div className="nm-processing-title">{processingLabel}</div>
                    <div className="nm-processing-sub">Extracting vibe and emotion features...</div>
                  </div>
                ) : result ? (
                  <AnalysisView
                    result={result}
                    showBackButton={false}
                    onBack={() => setActiveTab("search")}
                    onNewSearch={goHome}
                  />
                ) : (
                  <div className="nm-card welcome-card">
                    <div className="nm-icon-circle"><SparklesIcon /></div>
                    <div className="nm-drop-title">No analysis yet</div>
                    <div className="nm-drop-sub">
                      Pick a track and click <strong>Analyze Track</strong> in the player to see its vibe here!
                    </div>
                  </div>
                )}
                {error && (
                  <div className="nm-card nm-error-card fade-in" style={{ marginTop: "20px" }}>
                    <div className="nm-error">{error}</div>
                    <button className="nm-btn" style={{ marginTop: "1rem" }} onClick={() => setError(null)}>
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 4. PLAYLIST */}
            {activeTab === "playlist" && selectedPlaylist && (
              <PlaylistView
                playlist={selectedPlaylist}
                tracks={search.pageResults}
                playingTrackId={player.playingTrack?.id ?? null}
                onPlayTrack={player.handlePlayTrack}
                user={auth.user}
                onDeletePlaylist={async (id) => {
                  await playlists.handleDeletePlaylist(id);
                  setActiveTab("home");
                }}
                onRemoveTrack={async (trackId) => {
                  await playlists.handleRemoveTrackFromPlaylist(selectedPlaylist.id, trackId);
                  search.setPageResults(prev => prev.filter(t => t.id !== trackId));
                }}
                onRenamePlaylist={async (id, newName) => {
                  await playlists.handleRenamePlaylist(id, newName);
                  setSelectedPlaylist(prev => prev && prev.id === id ? { ...prev, name: newName } : prev);
                }}
                onChangeUserPicture={async (newPicUrl) => {
                  if (auth.user) {
                    await updateUserPicture(auth.user.email, newPicUrl);
                    auth.handleUpdateUserPicture(newPicUrl);
                  }
                }}
              />
            )}
          </div>
        </main>
      </div>

      {/* ══ MODALS ══════════════════════════════════════════════════════════ */}
      <ImportModal
        show={showImportModal}
        onClose={() => setShowImportModal(false)}
        onFileSelected={handleFileSelected}
      />
      <CreatePlaylistModal
        show={showCreatePlaylistModal}
        onClose={() => setShowCreatePlaylistModal(false)}
        onSubmit={playlists.handleCreatePlaylist}
      />

      {/* ══ AUDIO PLAYER ════════════════════════════════════════════════════ */}
      {player.playingTrack && (
        <Player
          track={player.playingTrack}
          playlist={search.pageResults.length > 0 ? search.pageResults : player.recentTracks}
          playlists={playlists.playlists}
          onTrackChange={player.handlePlayTrack}
          onAnalyze={() => handleSelectCandidate(player.playingTrack!)}
          likedTrackIds={playlists.likedTrackIds}
          onToggleLike={playlists.handleToggleLike}
          onAddToPlaylist={playlists.handleAddToPlaylist}
          onPlayStateChange={setIsPlaying}
        />
      )}

      {/* ══ AUTH PAGE OVERLAY ═══════════════════════════════════════════════ */}
      {authMode && !auth.user && (
        <div style={{ position: "fixed", inset: 0, zIndex: 99999 }}>
          <AuthPage 
            onLoginSuccess={(res) => {
              auth.handleLoginSuccess(res);
              setAuthMode(null);
            }} 
            onEmailAuth={(user) => {
              auth.handleEmailAuth(user);
              setAuthMode(null);
            }}
            initialMode={authMode}
            onClose={() => setAuthMode(null)}
          />
        </div>
      )}
    </div>
  );
}

export default App;
