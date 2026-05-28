/**
 * HomeView — landing page with recently played tracks and playlists grid.
 * Playlists grid displays dynamic covers (collage covers for >= 4 tracks).
 */

import { useRef, useState, useEffect } from "react";
import type { SearchCandidate, Playlist } from "../../types";
import { MusicNoteIcon } from "../shared/Icons";

interface Props {
  recentTracks: SearchCandidate[];
  playlists: Playlist[];
  playlistTracks: Record<number, SearchCandidate[]>;
  onPlayTrack: (track: SearchCandidate) => void;
  onSelectPlaylist: (pl: Playlist) => void;
}

export default function HomeView({ 
  recentTracks, 
  playlists, 
  playlistTracks,
  onPlayTrack, 
  onSelectPlaylist 
}: Props) {

  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = () => {
    if (scrollRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
      setCanScrollLeft(scrollLeft > 2);
      setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 2);
    }
  };

  useEffect(() => {
    checkScroll();
    window.addEventListener("resize", checkScroll);
    return () => window.removeEventListener("resize", checkScroll);
  }, [playlists]);

  const scrollBy = (direction: "left" | "right") => {
    if (scrollRef.current) {
      const clientWidth = scrollRef.current.clientWidth;
      const amount = direction === "left" ? -clientWidth * 0.8 : clientWidth * 0.8;
      scrollRef.current.scrollBy({ left: amount, behavior: "smooth" });
    }
  };

  const visiblePlaylists = playlists
    .filter((pl) => !pl.is_liked_playlist || pl.track_count > 0)
    .sort((a, b) => (b.is_liked_playlist ? 1 : 0) - (a.is_liked_playlist ? 1 : 0));

  const isEmpty = recentTracks.length === 0 && playlists.length === 0;

  // Render a beautiful, dynamic playlist cover matching the playlist view
  const renderPlaylistThumb = (pl: Playlist) => {
    const tracks = playlistTracks[pl.id] || [];

    if (pl.is_liked_playlist) {
      if (tracks.length === 0) {
        return (
          <div className="playlist-thumb" style={{ background: "var(--surface)", display: "flex", alignItems: "center", justifyContent: "center", color: "#000000", opacity: 1, position: "relative" }}>
            <svg width="72" height="72" viewBox="0 0 24 24" fill="currentColor" style={{ filter: "blur(2.2px)" }}>
              <path d="M12 21L3 11V6l5-3 4 4 4-4 5 3v5Z" />
            </svg>
          </div>
        );
      }

      // Liked Songs with tracks: Collage or Single image + overlaid White Heart inside .playlist-thumb
      const baseCover = tracks.length < 4 ? (
        <img 
          src={tracks[0].thumbnail} 
          alt="" 
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} 
        />
      ) : (
        <div style={{
          width: "100%",
          height: "100%",
          display: "grid", 
          gridTemplateColumns: "1fr 1fr", 
          gridTemplateRows: "1fr 1fr"
        }}>
          <img src={tracks[0].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          <img src={tracks[1].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          <img src={tracks[2].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          <img src={tracks[3].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        </div>
      );

      return (
        <div className="playlist-thumb" style={{ position: "relative", display: "block" }}>
          {baseCover}
          <div style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            pointerEvents: "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            filter: "drop-shadow(0 3px 12px rgba(0,0,0,0.4)) blur(2.2px)",
            color: "#ffffff",
            opacity: 1
          }}>
            <svg width="72" height="72" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 21L3 11V6l5-3 4 4 4-4 5 3v5Z" />
            </svg>
          </div>
        </div>
      );
    }

    // Custom Playlists (Normal Collage logic)
    if (tracks.length === 0) {
      const nameCaps = (pl.name || "PLAYLIST").toUpperCase();
      
      // Calculate a stable hash of the playlist ID to decide style alternation
      const strId = String(pl.id || "");
      let hash = 0;
      for (let i = 0; i < strId.length; i++) {
        hash = strId.charCodeAt(i) + ((hash << 5) - hash);
      }
      const useStretched = Math.abs(hash) % 2 === 0;

      return (
        <div className="playlist-thumb" style={{
          border: "1px solid var(--border)",
          position: "relative",
          aspectRatio: "1/1",
          width: "100%",
          overflow: "hidden",
          background: "#1e1e20",
          padding: "5%",
          boxSizing: "border-box"
        }}>
          {useStretched ? (
            /* Style A: Massive Square Stretched Single Text (Full-Bleed) */
            <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ display: "block" }}>
              <text 
                x="0" 
                y="102" 
                textLength="100" 
                lengthAdjust="spacingAndGlyphs" 
                fill="#ffffff" 
                fontSize="135" 
                fontWeight="900" 
                fontFamily="'Outfit', 'Inter', 'Helvetica Neue', Arial, sans-serif" 
                letterSpacing="0"
              >
                {nameCaps}
              </text>
            </svg>
          ) : (
            /* Style B: Massive Repeated Typographic Rows (With Small Gaps) */
            <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ display: "block" }}>
              <text x="0" y="22" textLength="100" lengthAdjust="spacingAndGlyphs" fill="#ffffff" fontSize="30" fontWeight="900" fontFamily="'Outfit', 'Inter', 'Helvetica Neue', Arial, sans-serif" letterSpacing="0">
                {nameCaps}
              </text>
              <text x="0" y="48" textLength="100" lengthAdjust="spacingAndGlyphs" fill="none" stroke="#ffffff" strokeWidth="0.8" fontSize="30" fontWeight="900" fontFamily="'Outfit', 'Inter', 'Helvetica Neue', Arial, sans-serif" letterSpacing="0">
                {nameCaps}
              </text>
              <text x="0" y="74" textLength="100" lengthAdjust="spacingAndGlyphs" fill="#ffffff" fontSize="30" fontWeight="900" fontFamily="'Outfit', 'Inter', 'Helvetica Neue', Arial, sans-serif" letterSpacing="0">
                {nameCaps}
              </text>
              <text x="0" y="100" textLength="100" lengthAdjust="spacingAndGlyphs" fill="none" stroke="#ffffff" strokeWidth="0.8" fontSize="30" fontWeight="900" fontFamily="'Outfit', 'Inter', 'Helvetica Neue', Arial, sans-serif" letterSpacing="0">
                {nameCaps}
              </text>
            </svg>
          )}
        </div>
      );
    }

    if (tracks.length < 4) {
      return (
        <div className="playlist-thumb" style={{ display: "block" }}>
          <img 
            src={tracks[0].thumbnail} 
            alt="" 
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} 
          />
        </div>
      );
    }

    return (
      <div className="playlist-thumb" style={{ 
        display: "grid", 
        gridTemplateColumns: "1fr 1fr", 
        gridTemplateRows: "1fr 1fr" 
      }}>
        <img src={tracks[0].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        <img src={tracks[1].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        <img src={tracks[2].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        <img src={tracks[3].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      </div>
    );
  };

  return (
    <div className="nm-idle-view fade-in">
      {/* Recently Played */}
      {recentTracks.length > 0 && (
        <>
          <h2 className="recent-tracks-title">Recently Played</h2>
          <div className="recent-tracks-grid">
            {recentTracks.slice(0, 9).map((c) => (
              <div key={c.id} className="recent-track-card" onClick={() => onPlayTrack(c)}>
                {c.thumbnail ? (
                  <img src={c.thumbnail} alt="" className="recent-track-thumb" />
                ) : (
                  <div className="recent-track-thumb recent-track-thumb--placeholder">
                    <MusicNoteIcon />
                  </div>
                )}
                <div className="recent-track-meta">
                  <div className="recent-track-title">{c.title}</div>
                  <div className="recent-track-sub" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "2px" }}>
                    <span>{c.uploader}</span>
                    {c.genre && (
                      <span style={{
                        background: "rgba(128, 128, 128, 0.15)",
                        color: "var(--text2)",
                        padding: "2px 6px",
                        borderRadius: "4px",
                        fontSize: "9px",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        lineHeight: "1.2",
                        marginLeft: "4px",
                        display: "inline-block"
                      }}>
                        {c.genre}
                      </span>
                    )}
                    {c.language && (
                      <span style={{
                        background: "rgba(128, 128, 128, 0.15)",
                        color: "var(--text2)",
                        padding: "2px 6px",
                        borderRadius: "4px",
                        fontSize: "9px",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        lineHeight: "1.2",
                        marginLeft: "4px",
                        display: "inline-block"
                      }}>
                        {c.language.toUpperCase()}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Playlists Grid / Carousel */}
      {visiblePlaylists.length > 0 && (
        <>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 40, marginBottom: 16 }}>
            <h2 className="recent-tracks-title" style={{ marginTop: 0, marginBottom: 0 }}>
              Your Playlists
            </h2>
            
            {/* Carousel navigation controls (Only visible if > 6 playlists) */}
            {visiblePlaylists.length > 6 && (
              <div style={{ display: "flex", gap: 8 }}>
                <button 
                  onClick={() => scrollBy("left")}
                  disabled={!canScrollLeft}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: "50%",
                    border: "1px solid var(--border)",
                    background: "var(--surface)",
                    color: "var(--text)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: canScrollLeft ? "pointer" : "default",
                    opacity: canScrollLeft ? 1 : 0.3,
                    transition: "all 0.2s ease"
                  }}
                  title="Scroll Left"
                  className="carousel-nav-btn"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" strokeLinejoin="miter">
                    <polyline points="15 18 9 12 15 6"/>
                  </svg>
                </button>
                <button 
                  onClick={() => scrollBy("right")}
                  disabled={!canScrollRight}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: "50%",
                    border: "1px solid var(--border)",
                    background: "var(--surface)",
                    color: "var(--text)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: canScrollRight ? "pointer" : "default",
                    opacity: canScrollRight ? 1 : 0.3,
                    transition: "all 0.2s ease"
                  }}
                  title="Scroll Right"
                  className="carousel-nav-btn"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" strokeLinejoin="miter">
                    <polyline points="9 18 15 12 9 6"/>
                  </svg>
                </button>
              </div>
            )}
          </div>

          {visiblePlaylists.length > 6 ? (
            <div 
              ref={scrollRef}
              onScroll={checkScroll}
              className="playlists-scroll-container"
              style={{
                display: "flex",
                flexDirection: "row",
                gap: 24,
                overflowX: "auto",
                scrollBehavior: "smooth",
                width: "100%",
                paddingTop: 12,
                paddingBottom: 16,
                marginTop: -12,
                scrollbarWidth: "none",
                msOverflowStyle: "none"
              }}
            >
              {visiblePlaylists.map((pl) => (
                <div 
                  key={pl.id} 
                  className="playlist-card" 
                  onClick={() => onSelectPlaylist(pl)}
                  style={{ flexShrink: 0, width: 180 }}
                >
                  {renderPlaylistThumb(pl)}
                  <div className="playlist-meta">
                    <div className="playlist-name">{pl.name}</div>
                    <div className="playlist-count">{pl.track_count} tracks</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="playlists-grid">
              {visiblePlaylists.map((pl) => (
                <div key={pl.id} className="playlist-card" onClick={() => onSelectPlaylist(pl)}>
                  {renderPlaylistThumb(pl)}
                  <div className="playlist-meta">
                    <div className="playlist-name">{pl.name}</div>
                    <div className="playlist-count">{pl.track_count} tracks</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Welcome Card (empty state) */}
      {isEmpty && (
        <div className="nm-card welcome-card">
          <div className="nm-icon-circle">
            <MusicNoteIcon />
          </div>
          <div className="nm-drop-title">Search a song to analyze</div>
          <div className="nm-drop-sub">
            Type a track name and press <kbd>Enter</kbd> to browse results,
            or select from the autocomplete dropdown.
            <br />
            Click <strong>Import</strong> to upload a local audio file.
          </div>
        </div>
      )}
    </div>
  );
}
