/**
 * PlaylistView — premium splitscreen display for tracks inside a selected playlist.
 * Left: Sticky Album collage cover (2x2 grid for >=4 tracks), stats, and action row.
 * Right: Scrollable list of songs with Sort button.
 */

import type { SearchCandidate, Playlist, UserInfo } from "../../types";
import { MusicNoteIcon } from "../shared/Icons";

interface Props {
  playlist: Playlist;
  tracks: SearchCandidate[];
  playingTrackId: string | null;
  onPlayTrack: (track: SearchCandidate) => void;
  user?: UserInfo | null;
  onDeletePlaylist?: (id: number) => void;
  onRemoveTrack?: (trackId: string) => void;
  onRenamePlaylist?: (id: number, newName: string) => void;
  onChangeUserPicture?: (pictureUrl: string) => void;
}

export default function PlaylistView({ 
  playlist, 
  tracks, 
  playingTrackId, 
  onPlayTrack,
  user,
  onDeletePlaylist,
  onRemoveTrack,
  onRenamePlaylist,
  onChangeUserPicture
}: Props) {

  // Calculate total playlist duration
  const totalSeconds = tracks.reduce((acc, t) => {
    if (!t.duration) return acc;
    const p = t.duration.split(':').map(Number);
    if (p.length === 2) return acc + p[0] * 60 + p[1];
    if (p.length === 3) return acc + p[0] * 3600 + p[1] * 60 + p[2];
    return acc;
  }, 0);

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const durationText = hours > 0 
    ? `${hours} hours • ${minutes} mins` 
    : `${minutes} mins`;

  // Render Playlist Cover Grid (Collage of first 4 songs)
  const renderCover = (size = 320) => {
    const boxStyle: React.CSSProperties = {
      width: size,
      height: size,
      borderRadius: 16,
      overflow: "hidden",
      boxSizing: "border-box"
    };

    if (playlist.is_liked_playlist) {
      if (tracks.length === 0) {
        return (
          <div style={{
            ...boxStyle,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#000000",
            opacity: 1
          }}>
            <svg width={size / 2} height={size / 2} viewBox="0 0 24 24" fill="currentColor" style={{ filter: "blur(3.5px)" }}>
              <path d="M12 21L3 11V6l5-3 4 4 4-4 5 3v5Z" />
            </svg>
          </div>
        );
      }

      // Liked Songs with tracks: Collage or Single image + overlaid White Heart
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
        <div style={{
          ...boxStyle,
          background: "var(--border2)",
          boxShadow: "0 20px 40px rgba(0,0,0,0.16)",
          position: "relative"
        }}>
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
            filter: "drop-shadow(0 10px 40px rgba(0,0,0,0.5)) blur(3.5px)",
            color: "#ffffff",
            opacity: 1
          }}>
            <svg width={size / 2} height={size / 2} viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 21L3 11V6l5-3 4 4 4-4 5 3v5Z" />
            </svg>
          </div>
        </div>
      );
    }

    // Custom Playlists (Normal Collage logic)
    if (tracks.length === 0) {
      const nameCaps = (playlist.name || "PLAYLIST").toUpperCase();
      
      // Calculate a stable hash of the playlist ID to decide style alternation
      const strId = String(playlist.id || "");
      let hash = 0;
      for (let i = 0; i < strId.length; i++) {
        hash = strId.charCodeAt(i) + ((hash << 5) - hash);
      }
      const useStretched = Math.abs(hash) % 2 === 0;

      return (
        <div style={{
          ...boxStyle,
          border: "1px solid var(--border)",
          position: "relative",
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
        <div style={{
          ...boxStyle,
          background: "var(--border2)",
          boxShadow: "0 20px 40px rgba(0,0,0,0.12)"
        }}>
          <img 
            src={tracks[0].thumbnail} 
            alt="" 
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} 
          />
        </div>
      );
    }

    return (
      <div style={{
        ...boxStyle,
        display: "grid", 
        gridTemplateColumns: "1fr 1fr", 
        gridTemplateRows: "1fr 1fr",
        background: "var(--border2)",
        boxShadow: "0 20px 40px rgba(0,0,0,0.16)"
      }}>
        <img src={tracks[0].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        <img src={tracks[1].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        <img src={tracks[2].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        <img src={tracks[3].thumbnail} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      </div>
    );
  };

  return (
    <div className="nm-playlist-view fade-in" style={{
      display: "flex",
      flexDirection: "row",
      gap: 56,
      width: "100%",
      padding: "24px 0 40px",
      alignItems: "flex-start"
    }}>
      {/* ── LEFT COLUMN: CENTERED PLAYLIST INFO (Sticky!) ── */}
      <div style={{
        width: 320,
        flexShrink: 0,
        position: "sticky",
        top: "calc(var(--header-h) + 24px)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center"
      }}>
        {/* Cover Collage Wrapper with edit overlay */}
        <div style={{ position: "relative", width: 320, height: 320 }}>
          {renderCover(320)}

          {user && (
            <button 
              onClick={(e) => {
                e.stopPropagation();
                const newPic = prompt("Enter new profile picture URL:", user.picture || "");
                if (newPic !== null) {
                  onChangeUserPicture?.(newPic);
                }
              }}
              style={{
                position: "absolute",
                bottom: 16,
                right: 16,
                width: 40,
                height: 40,
                borderRadius: "50%",
                background: "#fff",
                border: "none",
                boxShadow: "0 6px 16px rgba(0,0,0,0.15)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                color: "#333",
                transition: "transform 0.2s ease"
              }} 
              className="no-drag playlist-edit-btn-overlay" 
              title="Change Profile Picture"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" strokeLinejoin="miter">
                <path d="M12 20h9"/><path d="M18 2l4 4-14 14H4v-4L18 2z"/>
              </svg>
            </button>
          )}
        </div>

        {/* Playlist Title */}
        <div style={{ 
          fontSize: 28, 
          fontWeight: 800, 
          marginTop: 24, 
          color: "var(--text)", 
          textTransform: "uppercase", 
          textAlign: "center",
          letterSpacing: "0.03em",
          lineHeight: 1.2,
          wordBreak: "break-word"
        }}>
          {playlist.name}
        </div>

        {/* Creator Info */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 12 }}>
          {user?.picture ? (
            <img src={user.picture} style={{ width: 24, height: 24, borderRadius: "50%", border: "1px solid var(--border)" }} alt="" />
          ) : (
            <div style={{ 
              width: 24, 
              height: 24, 
              borderRadius: "50%", 
              background: "var(--text)", 
              color: "var(--bg-color)", 
              fontSize: 12, 
              fontWeight: 700, 
              display: "flex", 
              alignItems: "center", 
              justifyContent: "center" 
            }}>
              {user?.name ? user.name[0].toUpperCase() : "A"}
            </div>
          )}
          <span style={{ fontSize: 14, fontWeight: 700, color: "var(--text2)" }}>
            {user?.name || "Ammy User"}
          </span>
        </div>

        {/* Stats / Metadata */}
        <div style={{ 
          fontSize: 13, 
          color: "var(--text3)", 
          marginTop: 10, 
          textAlign: "center", 
          lineHeight: 1.5,
          fontWeight: 500
        }}>
          Playlist • {playlist.is_liked_playlist ? "Private" : "Public"} • {new Date(playlist.created_at || Date.now()).getFullYear()}
          <br />
          {tracks.length} tracks • {durationText}
        </div>

        {/* Action Row */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 16, marginTop: 24 }}>
          {/* Edit Button (Rename) */}
          {!playlist.is_liked_playlist && (
            <button 
              className="playlist-circle-btn" 
              onClick={() => {
                const newName = prompt("Enter new playlist name:", playlist.name);
                if (newName?.trim()) {
                  onRenamePlaylist?.(playlist.id, newName.trim());
                }
              }}
              title="Rename Playlist"
              style={{ width: 44, height: 44 }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter">
                <path d="M12 20h9"/><path d="M18 2l4 4-14 14H4v-4L18 2z"/>
              </svg>
            </button>
          )}

          {/* HUGE PLAY BUTTON */}
          <button 
            className="playlist-play-btn" 
            onClick={() => { if (tracks.length > 0) onPlayTrack(tracks[0]); }}
            title="Play Playlist"
            style={{ width: 60, height: 60 }}
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" style={{ marginLeft: 3 }}>
              <polygon points="5 3 19 12 5 21 5 3"/>
            </svg>
          </button>

          {/* Delete Playlist Button (Trash) */}
          {!playlist.is_liked_playlist && (
            <button 
              className="playlist-circle-btn playlist-delete-btn" 
              onClick={() => onDeletePlaylist?.(playlist.id)}
              title="Delete Playlist"
              style={{ width: 44, height: 44 }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter">
                <polyline points="3 6 21 6"/><path d="M19 6v14H5V6h14Zm-11 0V3h8v3"/><line x1="10" y1="10" x2="10" y2="16"/><line x1="14" y1="10" x2="14" y2="16"/>
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* ── RIGHT COLUMN: TRACKS LIST ── */}
      <div style={{
        flex: 1,
        minWidth: 0
      }}>
        {/* Sorting / Header Row */}
        <div style={{ 
          display: "flex", 
          justifyContent: "space-between", 
          alignItems: "center", 
          marginBottom: 16, 
          borderBottom: "1px solid var(--border)", 
          paddingBottom: 12 
        }}>
          <button style={{
            background: "none", border: "none", cursor: "pointer",
            display: "flex", alignItems: "center", gap: 8,
            fontSize: 14, fontWeight: 600, color: "var(--text2)",
            padding: "6px 12px", borderRadius: 20,
            transition: "background 0.2s"
          }} className="playlist-sort-btn">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="18" x2="18" y2="18"/>
            </svg>
            Sort
          </button>
          <span style={{ fontSize: 13, color: "var(--text3)", fontWeight: 500 }}>
            {tracks.length} tracks
          </span>
        </div>

        {/* Scrollable Tracks List */}
        <div className="search-page-list" style={{ display: "flex", flexDirection: "column", gap: 0 }}>
          {tracks.length > 0 ? (
            tracks.map((t, i) => (
              <div
                key={t.id}
                className={`search-page-item fade-in${playingTrackId === t.id ? " active" : ""}`}
                onClick={() => onPlayTrack(t)}
                style={{ cursor: "pointer" }}
              >
                <span className="search-page-num">
                  {playingTrackId === t.id ? "▶" : i + 1}
                </span>
                {t.thumbnail ? (
                  <img src={t.thumbnail} alt="" className="search-page-thumb" />
                ) : (
                  <div className="search-page-thumb search-page-thumb--placeholder">
                    <MusicNoteIcon />
                  </div>
                )}
                <div className="search-page-meta">
                  <div className="search-page-title">{t.title}</div>
                  <div className="search-page-sub" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "2px" }}>
                    <span>{t.uploader}</span>
                    {t.genre && (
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
                        {t.genre}
                      </span>
                    )}
                    {t.language && (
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
                        {t.language.toUpperCase()}
                      </span>
                    )}
                    {t.duration ? ` \u00b7 ${t.duration}` : ""}
                  </div>
                </div>

                <button 
                  className="playlist-remove-track-btn no-drag"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveTrack?.(t.id);
                  }}
                  title="Remove from playlist"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" strokeLinejoin="miter">
                    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            ))
          ) : (
            <div
              className="nm-empty-state"
              style={{ 
                padding: "80px 40px", 
                textAlign: "center", 
                opacity: 0.5,
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 500,
                color: "var(--text3)"
              }}
            >
              This playlist is empty.
            </div>
          )}
        </div>
      </div>

      {/* Styled Interactive rules */}
      <style>{`
        .playlist-circle-btn {
          width: 40px; height: 40px; border-radius: 50%;
          border: 1px solid var(--border); background: transparent;
          display: flex; align-items: center; justify-content: center;
          cursor: pointer; color: var(--text2); transition: all 0.2s ease;
        }
        .playlist-circle-btn:hover {
          background: rgba(0,0,0,0.04);
          transform: scale(1.05);
        }
        .playlist-play-btn {
          width: 56px; height: 56px; border-radius: 50%;
          border: none; background: var(--text); color: var(--bg-color);
          display: flex; align-items: center; justify-content: center;
          cursor: pointer; transition: all 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
          box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        }
        .playlist-play-btn:hover {
          transform: scale(1.08);
          box-shadow: 0 6px 16px rgba(0,0,0,0.22);
        }
        .playlist-sort-btn {
          transition: background 0.2s;
        }
        .playlist-sort-btn:hover {
          background: rgba(0,0,0,0.04);
        }
        .playlist-edit-btn-overlay:hover {
          transform: scale(1.1);
        }
        .playlist-delete-btn:hover {
          background: rgba(220, 38, 38, 0.08) !important;
          border-color: rgba(220, 38, 38, 0.3) !important;
          color: rgb(220, 38, 38) !important;
        }
        .search-page-item {
          position: relative;
        }
        .playlist-remove-track-btn {
          display: none;
          background: none; border: none; cursor: pointer;
          color: var(--text); opacity: 0.4; padding: 6px; border-radius: 50%;
          transition: all 0.15s ease;
          align-items: center; justify-content: center;
          margin-left: auto;
        }
        .playlist-remove-track-btn:hover {
          opacity: 1;
          background: rgba(128, 128, 128, 0.12);
          transform: scale(1.08);
        }
        .search-page-item:hover .playlist-remove-track-btn {
          display: flex;
        }
      `}</style>
    </div>
  );
}
