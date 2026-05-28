import { HomeIcon, ListIcon, HeartFilledIcon, SparklesIcon } from "../shared/Icons";
import type { AnalysisResult, Playlist } from "../../types";

interface Props {
  history: AnalysisResult[];
  activeFilename: string | null;
  onSelect: (item: AnalysisResult) => void;
  onHome: () => void;
  onAnalysisClick: () => void;
  activeTab: string;
  playlists: Playlist[];
  onShowCreatePlaylist: () => void;
  onSelectPlaylist: (pl: Playlist) => void;
  isCollapsed: boolean;
  setIsCollapsed: (c: boolean) => void;
}

export default function Sidebar({
  history,
  activeFilename,
  onSelect,
  onHome,
  onAnalysisClick,
  activeTab,
  playlists,
  onShowCreatePlaylist,
  onSelectPlaylist,
  isCollapsed,
  setIsCollapsed,
}: Props) {
  return (
    <aside className={`app-sidebar ${isCollapsed ? "sidebar-collapsed" : ""}`}>
      {/* ── Logo & Toggle ── */}
      <div className="sidebar-header">
        {!isCollapsed && (
          <div className="header-logo" onClick={onHome} style={{ cursor: "pointer", margin: 0 }}>
            <div className="logo-box">A</div>
            <span>Ammy AI</span>
          </div>
        )}
        <button 
          onClick={() => setIsCollapsed(!isCollapsed)} 
          className="sidebar-toggle-btn"
          title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <line x1="3" y1="18" x2="21" y2="18"></line>
          </svg>
        </button>
      </div>

      {/* ── User Section Removed (Now in Header) ── */}
      <div className="sidebar-user-section"></div>

      {/* ── MAIN ── */}
      <div className="sidebar-section">
        <div className="sidebar-section-label">Main</div>
        <button 
          className={`sidebar-item ${activeTab === "home" ? "sidebar-item--active" : ""}`} 
          onClick={onHome}
        >
          <HomeIcon />
          <span className="sidebar-item-name">Home</span>
        </button>

        <button 
          className={`sidebar-item ${activeTab === "analysis" ? "sidebar-item--active" : ""}`} 
          onClick={onAnalysisClick}
        >
          <SparklesIcon />
          <span className="sidebar-item-name">Analysis</span>
        </button>
      </div>

      {/* ── PLAYLISTS ── */}
      <div className="sidebar-section">
        <div className="sidebar-section-label">Playlists</div>
        <button 
          className="sidebar-item" 
          onClick={onShowCreatePlaylist}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          <span className="sidebar-item-name">New Playlist</span>
        </button>

        {playlists.filter(pl => pl.is_liked_playlist || (!isCollapsed && pl.track_count > 0)).map((pl) => (
          <button
            key={pl.id}
            className="sidebar-item"
            onClick={() => onSelectPlaylist(pl)}
          >
            {pl.is_liked_playlist ? <HeartFilledIcon /> : <ListIcon />}
            <span className="sidebar-item-name">{pl.name}</span>
          </button>
        ))}
      </div>

      {/* ── VIBE ANALYSIS HISTORY ── */}
      {!isCollapsed && (
        <div className="sidebar-section">
          <div className="sidebar-section-label">Vibe Analysis History</div>
          {history.length === 0 && (
            <div className="sidebar-empty">No history yet</div>
          )}
          <div className="sidebar-history-list">
            {history.map((h, i) => (
              <button
                key={i}
                className={`history-item${
                  activeFilename === h.filename && i === 0 ? " history-item--active" : ""
                }`}
                onClick={() => onSelect(h)}
              >
                <div className="history-item-line"></div>
                <div className="history-item-content">
                  <div className="history-item-date">2024.05.16 14:20</div>
                  <div className="history-item-title">{h.filename}</div>
                  <div className="history-item-sub">
                    125BPM
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
