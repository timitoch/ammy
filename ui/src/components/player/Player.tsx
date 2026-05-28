import { useRef, useEffect, useState } from "react";
import type { SearchCandidate, Playlist } from "../../types";
import { streamUrl, fetchLyrics } from "../../api";
import { CloseIcon, SparklesIcon, ListIcon } from "../shared/Icons";

interface Props {
  track: SearchCandidate;
  playlist: SearchCandidate[];
  playlists?: Playlist[];
  likedTrackIds?: Set<string>;
  onTrackChange: (c: SearchCandidate) => void;
  onAnalyze?: () => void;
  onToggleLike?: (c: SearchCandidate) => void;
  onAddToPlaylist?: (playlistId: number, track: SearchCandidate) => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
}

export default function Player({ 
  track, 
  playlist, 
  playlists = [],
  likedTrackIds = new Set(),
  onTrackChange, 
  onAnalyze,
  onToggleLike,
  onAddToPlaylist,
  onPlayStateChange
}: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playerRef = useRef<HTMLDivElement | null>(null);
  
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [volume, setVolume] = useState(0.2);
  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const [isVertical, setIsVertical] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const pickerRef = useRef<HTMLDivElement | null>(null);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);


  const [lyrics, setLyrics] = useState("");
  const [genre, setGenre] = useState<string | undefined>(track.genre);
  const [language, setLanguage] = useState<string | undefined>(track.language);
  const [recommendations, setRecommendations] = useState<SearchCandidate[]>([]);
  const [paneTab, setPaneTab] = useState<"UP NEXT" | "LYRICS" | "RELATED">("UP NEXT");
  const [isVolumeHovered, setIsVolumeHovered] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<"off"|"all"|"one">("off");
  const [isDraggingProgress, setIsDraggingProgress] = useState(false);
  const [dragProgress, setDragProgress] = useState(0);

  const parsedDuration = (() => {
    if (!track.duration) return 0;
    const p = track.duration.split(':').map(Number);
    if (p.length === 2) return p[0] * 60 + p[1];
    if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
    return 0;
  })();

  const actualDuration = (audioRef.current && !isNaN(audioRef.current.duration) && audioRef.current.duration > 0)
    ? audioRef.current.duration
    : parsedDuration;

  const handlePlayerClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('a') || target.closest('.no-drag')) return;
    
    if (!isVertical && !isFullscreen) {
      setIsFullscreen(true);
    }
  };

  // ── Audio Logic ────────────────────────────────────────────────────────
  useEffect(() => {
    retryCountRef.current = 0;
    setCurrentTime(0);
    setIsBuffering(true);
    if (audioRef.current) {
      audioRef.current.volume = volume;
      audioRef.current.src = streamUrl(track.id);
      audioRef.current.load();
    }
    
    // Reset local states to track properties first
    setGenre(track.genre);
    setLanguage(track.language);
    setLyrics("");
    setRecommendations([]);
    
    // Initial fetch for lyrics
    fetchLyrics(track.id)
      .then(data => {
        if (data.lyrics) setLyrics(data.lyrics);
      })
      .catch(() => {});

    let isMounted = true;
    let intervalId: ReturnType<typeof setTimeout> | null = null;

    const lookupAndPoll = async () => {
      try {
        const lookupRes = await fetch(`http://localhost:8000/recommendations/${encodeURIComponent(track.id)}/lookup`);
        if (!lookupRes.ok) return;
        const initialData = await lookupRes.json();
        if (!isMounted) return;

        const handleData = (data: any) => {
          if (data.features && data.features.genre) {
            setGenre(data.features.genre);
            if (data.features.language) setLanguage(data.features.language);
            if (data.features.lyrics) setLyrics(data.features.lyrics);
          }
          if (data.status === "ready" && data.results) {
            setRecommendations(data.results);
            if (intervalId) {
              clearInterval(intervalId);
              intervalId = null;
            }
          }
        };

        handleData(initialData);

        if (initialData.status !== "ready") {
          intervalId = setInterval(async () => {
            try {
              const res = await fetch(`http://localhost:8000/recommendations/${encodeURIComponent(track.id)}`);
              if (!res.ok) return;
              const data = await res.json();
              if (isMounted) handleData(data);
            } catch (err) {
              console.error("Error polling features:", err);
            }
          }, 2000);
        }
      } catch (err) {
        console.error("Error starting recommendations lookup:", err);
      }
    };

    lookupAndPoll();
    
    return () => { 
      isMounted = false;
      if (intervalId) clearInterval(intervalId);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current); 
    };
  }, [track.id, track.genre, track.language]);

  useEffect(() => { if (audioRef.current) audioRef.current.volume = volume; }, [volume]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setShowPlaylistPicker(false);
    };
    if (showPlaylistPicker) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showPlaylistPicker]);

  const handleCanPlay = () => {
    setIsBuffering(false);
    retryCountRef.current = 0;
    audioRef.current?.play().catch(() => {});
  };

  const handleError = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (retryCountRef.current < 5) {
      retryCountRef.current++;
      const delay = Math.min(1000 * retryCountRef.current, 4000);
      setIsBuffering(true);
      retryTimerRef.current = setTimeout(() => {
        if (audio) { audio.src = streamUrl(track.id) + `?r=${retryCountRef.current}`; audio.load(); }
      }, delay);
    } else { setIsBuffering(false); }
  };

  const togglePlayPause = () => {
    if (!audioRef.current) return;
    if (isPlaying) audioRef.current.pause();
    else audioRef.current.play().catch(() => {});
  };

  const handleProgressMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    setIsDraggingProgress(true);
    let finalPos = 0;

    const updateProgress = (clientX: number) => {
      let pos = (clientX - rect.left) / rect.width;
      pos = Math.max(0, Math.min(1, pos));
      finalPos = pos;
      setDragProgress(pos);
    };
    updateProgress(e.clientX);

    const handleMouseMove = (moveEvent: MouseEvent) => {
      updateProgress(moveEvent.clientX);
    };

    const handleMouseUp = () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      if (audioRef.current && actualDuration > 0) {
        audioRef.current.currentTime = finalPos * actualDuration;
        setCurrentTime(finalPos * actualDuration);
      }
      setIsDraggingProgress(false);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  };

  const handleVolumeMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const updateVolume = (clientY: number) => {
      let pos = (rect.bottom - clientY) / rect.height;
      pos = Math.max(0, Math.min(1, pos));
      setVolume(pos);
    };
    updateVolume(e.clientY);

    const handleMouseMove = (moveEvent: MouseEvent) => {
      updateVolume(moveEvent.clientY);
    };

    const handleMouseUp = () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  };

  const playPrevNext = (dir: number) => {
    const idx = playlist.findIndex((c) => c.id === track.id);
    const next = idx + dir;
    if (next >= 0 && next < playlist.length) onTrackChange(playlist[next]);
  };

  const fmt = (s: number) => {
    const m = Math.floor(s / 60);
    return `${m}:${Math.floor(s % 60).toString().padStart(2, "0")}`;
  };

  // ── Color Extraction ───────────────────────────────────────────────────
  const [rgb, setRgb] = useState<string | null>(null);
  const [colorReady, setColorReady] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  const extractColor = (imgEl: HTMLImageElement, callback: (rgb: string) => void) => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 40;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(imgEl, 0, 0, 40, 40);
      const data = ctx.getImageData(0, 0, 40, 40).data;
      let r = 0, g = 0, b = 0, count = 0;
      for (let i = 0; i < data.length; i += 16) {
        r += data[i]; g += data[i + 1]; b += data[i + 2]; count++;
      }
      r = Math.round(r / count); g = Math.round(g / count); b = Math.round(b / count);
      // Ensure the color is not too light for a white background
      const maxLuma = 120;
      const currentMax = Math.max(r, g, b);
      if (currentMax > maxLuma) {
        const factor = maxLuma / currentMax;
        r = Math.round(r * factor);
        g = Math.round(g * factor);
        b = Math.round(b * factor);
      }
      callback(`${r},${g},${b}`);
    } catch { callback("120,80,60"); }
  };

  const handleImgLoad = () => {
    if (imgRef.current) extractColor(imgRef.current, (c) => { setRgb(c); setColorReady(true); });
  };

  useEffect(() => { setColorReady(false); setRgb(null); }, [track.id]);

  const colorOn = isPlaying && colorReady && rgb && !isFullscreen;
  const secondaryTextColor = "var(--text2)";
  const timeTextColor = "var(--text3)";

  const progress = isDraggingProgress ? dragProgress : (actualDuration > 0 ? currentTime / actualDuration : 0);
  
  const displayDuration = (audioRef.current && !isNaN(audioRef.current.duration) && audioRef.current.duration > 0)
    ? fmt(audioRef.current.duration)
    : (track.duration || "0:00");
  const isLiked = likedTrackIds.has(track.id);
  const userPlaylists = playlists.filter(p => !p.is_liked_playlist);

  const svgProps = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "square" as const, strokeLinejoin: "miter" as const };

  // Set this to true to activate the slanted Neo-Brutalist design, or false for the smooth design
  const USE_SLANTED_DESIGN = false;

  // ── Styles ──────────────────────────────────────────────────────────────
  const glassStyle: React.CSSProperties = {
    position: "fixed",
    zIndex: 9999,
    userSelect: "none",
    background: isFullscreen
      ? "var(--bg-color)"
      : USE_SLANTED_DESIGN
        ? ((isVertical || isFullscreen) ? "rgba(255, 255, 255, 0.5)" : "var(--bg-color)")
        : (colorOn ? `rgba(${rgb}, 0.15)` : "var(--surface)"),
    backdropFilter: (isVertical || isFullscreen) ? "blur(16px)" : "blur(32px) saturate(1.8)",
    WebkitBackdropFilter: (isVertical || isFullscreen) ? "blur(16px)" : "blur(32px) saturate(1.8)",
    border: isFullscreen ? "none" : (USE_SLANTED_DESIGN ? "2px solid var(--text)" : (colorOn ? `1px solid rgba(${rgb}, 0.25)` : "1px solid var(--border)")),
    display: "flex",
    alignItems: "center",
    overflow: "visible", // Changed from hidden so dropdowns can escape
    
    // POSITIONAL LOGIC
    ...(isFullscreen ? {
      // Fullscreen mode (avoiding header and sidebar)
      bottom: 0,
      left: "var(--sidebar-w, 240px)",
      width: "calc(100vw - var(--sidebar-w, 240px))",
      height: "calc(100vh - var(--header-h, 70px))",
      transform: "none",
      flexDirection: "row",
      padding: "0",
      borderRadius: 0,
      gap: 0,
      boxShadow: "none",
      cursor: "default",
    } : isVertical ? {
      // Expanded mode (Centered Overlay)
      bottom: "50%",
      left: "50%",
      transform: USE_SLANTED_DESIGN ? "translate(-50%, 50%) skewX(-10deg)" : "translate(-50%, 50%)",
      width: 700, // Restored to 700px for the medium vertical popup
      height: 480, // Restored to 480px for the medium vertical popup
      flexDirection: "row",
      padding: "0",
      borderRadius: USE_SLANTED_DESIGN ? 0 : 6,
      gap: 0,
      boxShadow: "none",
      cursor: "default",
    } : {
      // Docked Horizontal mode
      bottom: 24,
      left: "50%",
      transform: USE_SLANTED_DESIGN ? "translateX(-50%) skewX(-10deg)" : "translateX(-50%)",
      width: "calc(100% - 120px)",
      maxWidth: 1200,
      height: 85,
      flexDirection: "row",
      padding: "0", // Removed 24px right padding to allow background to stretch to the edge
      borderRadius: USE_SLANTED_DESIGN ? 0 : 6,
      gap: 16,
      boxShadow: "none",
      cursor: "pointer",
    })
  };

  const rightPaneStyle: React.CSSProperties = {
    flex: isFullscreen ? "1 1 28%" : (isVertical ? "1 1 50%" : 1),
    width: isFullscreen ? "28%" : (isVertical ? "50%" : "auto"),
    height: "100%", // Stretch to fill the entire vertical height of the player overlay
    minWidth: 0,
    display: "flex",
    flexDirection: (isVertical || isFullscreen) ? "column" : "row",
    alignItems: "center",
    justifyContent: "center",
    padding: isFullscreen ? "24px 12px" : (isVertical ? "24px" : "0 24px 0 0"), // Snug padding for fullscreen, spacious for popup
    gap: (isVertical || isFullscreen) ? 14 : 16,
    borderLeft: (isVertical || isFullscreen) ? (colorOn ? `1px solid rgba(${rgb}, 0.2)` : "1px solid var(--border)") : "none",
    position: "relative",
    overflow: "visible",
    borderTopRightRadius: isFullscreen ? 0 : (USE_SLANTED_DESIGN ? 0 : 6),
    borderBottomRightRadius: isFullscreen ? 0 : (USE_SLANTED_DESIGN ? 0 : 6),
    borderTopLeftRadius: isFullscreen ? 0 : (USE_SLANTED_DESIGN ? 0 : (isVertical ? 0 : 6)),
    borderBottomLeftRadius: isFullscreen ? 0 : (USE_SLANTED_DESIGN ? 0 : (isVertical ? 0 : 6)),
    transition: "all 0.5s cubic-bezier(0.2, 0.8, 0.2, 1)",
    transform: USE_SLANTED_DESIGN ? (isFullscreen ? "none" : "skewX(10deg)") : "none"
  };

  return (
    <div ref={playerRef} style={glassStyle} onClick={handlePlayerClick}>
      {/* ── LEFT PANE: RECOMMENDATIONS (Only in expanded mode) ── */}
      {(isVertical || isFullscreen) && (
        <div className="no-drag recs-pane" style={{
          flex: isFullscreen ? "1 1 72%" : "1 1 50%",
          width: isFullscreen ? "72%" : "50%",
          minWidth: 0,
          height: "100%", overflowY: "auto", overflowX: "hidden",
          padding: isFullscreen ? "24px" : "24px 16px 24px 24px", // Generous 24px padding all around in fullscreen
          display: "flex", flexDirection: "column", gap: 0,
          borderTopLeftRadius: isFullscreen ? 0 : (USE_SLANTED_DESIGN ? 0 : 6),
          borderBottomLeftRadius: isFullscreen ? 0 : (USE_SLANTED_DESIGN ? 0 : 6),
          transform: USE_SLANTED_DESIGN ? ((isVertical && !isFullscreen) ? "skewX(10deg)" : "none") : "none"
        }}>
          {/* Inner Content Wrapper */}
          <div style={{
            width: "100%",
            maxWidth: isFullscreen ? 900 : "100%",
            margin: "0 auto",
            display: "flex",
            flexDirection: "column",
            gap: 0,
            flex: 1
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, paddingLeft: 0, gap: 12 }}>
              <div style={{ display: "flex", gap: 24, fontSize: 13, fontWeight: 700, color: "#aaa", letterSpacing: "0.02em" }}>
                {["UP NEXT", "LYRICS", "RELATED"].map(tab => (
                  <div
                    key={tab}
                    onClick={(e) => { e.stopPropagation(); setPaneTab(tab as any); }}
                    style={{
                      cursor: "pointer",
                      color: paneTab === tab ? "var(--text)" : "inherit",
                      borderBottom: paneTab === tab ? "2px solid var(--text)" : "2px solid transparent",
                      paddingBottom: 4,
                      transition: "all 0.2s ease"
                    }}
                  >
                    {tab}
                  </div>
                ))}
              </div>
              <button 
                className="player-close-btn" 
                onClick={(e) => { e.stopPropagation(); setIsVertical(false); setIsFullscreen(false); }} 
                title="Close Player"
              >
                <CloseIcon />
              </button>
            </div>
            
            {paneTab === "LYRICS" && (
              <div style={{
                whiteSpace: "pre-wrap", fontSize: 16, lineHeight: "1.6", fontWeight: 500,
                color: "var(--text)", textAlign: "left", flex: 1, padding: "10px 0"
              }}>
                {lyrics || <span style={{ fontStyle: "italic", opacity: 0.5 }}>No lyrics found.</span>}
              </div>
            )}
            
            {paneTab === "RELATED" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingBottom: 20 }}>
                {recommendations.length > 0 ? (
                  recommendations.map((c, i) => {
                    const similarity = (c as any).similarity;
                    const vibe = (c as any).vibe;
                    return (
                      <div 
                        key={`rec-${c.id}-${i}`}
                        onClick={(e) => { e.stopPropagation(); onTrackChange(c); }}
                        className="player-playlist-item"
                        style={{ 
                          display: "flex", alignItems: "center", gap: 12, padding: "8px 12px", 
                          borderRadius: 6, cursor: "pointer", border: "1px solid transparent"
                        }}
                      >
                        <img src={c.thumbnail} alt={c.title} style={{ width: 48, height: 48, borderRadius: 4, objectFit: "cover" }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.title}</div>
                          <div style={{ fontSize: 12, color: "var(--text3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "flex", alignItems: "center" }}>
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
                                marginLeft: "6px",
                                display: "inline-block"
                              }}>
                                {c.genre}
                              </span>
                            )}
                            {vibe && (
                              <span style={{
                                background: "rgba(0, 150, 255, 0.1)",
                                color: "#007BFF",
                                padding: "2px 6px",
                                borderRadius: "4px",
                                fontSize: "9px",
                                fontWeight: 700,
                                textTransform: "uppercase",
                                letterSpacing: "0.05em",
                                lineHeight: "1.2",
                                marginLeft: "6px",
                                display: "inline-block"
                              }}>
                                {vibe}
                              </span>
                            )}
                          </div>
                        </div>
                        {similarity && (
                          <div style={{ fontSize: 11, fontWeight: 700, color: "#4caf50", background: "rgba(76, 175, 80, 0.15)", padding: "2px 6px", borderRadius: 4, fontVariantNumeric: "tabular-nums" }}>
                            {(similarity * 100).toFixed(0)}% Match
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, color: "#888", fontStyle: "italic", fontWeight: 500, paddingTop: 40 }}>
                    {genre ? "Обчислення рекомендацій..." : "Аналіз композиції..."}
                  </div>
                )}
              </div>
            ) : null}

            {paneTab === "UP NEXT" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingBottom: 20 }}>
                {playlist.map((c, i) => {
                  const isCurrent = c.id === track.id;
                  return (
                    <div 
                      key={`${c.id}-${i}`}
                      onClick={(e) => { e.stopPropagation(); onTrackChange(c); }}
                      style={{ 
                        display: "flex", alignItems: "center", gap: 12, padding: "8px 12px", 
                        borderRadius: 6, cursor: "pointer",
                        background: isCurrent ? "rgba(0,0,0,0.04)" : "transparent",
                        border: isCurrent ? "1px solid rgba(0,0,0,0.05)" : "1px solid transparent"
                      }}
                    >
                      <img src={c.thumbnail} alt={c.title} style={{ width: 48, height: 48, borderRadius: 4, objectFit: "cover" }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.title}</div>
                        <div style={{ fontSize: 12, color: "var(--text3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "flex", alignItems: "center" }}>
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
                              marginLeft: "6px",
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
                              marginLeft: "6px",
                              display: "inline-block"
                            }}>
                              {c.language.toUpperCase()}
                            </span>
                          )}
                        </div>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text3)", fontVariantNumeric: "tabular-nums" }}>{c.duration}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── RIGHT PANE: ACTUAL PLAYER ── */}
      <div style={rightPaneStyle}>
        {/* Dynamic Blurred Cover Art Background Layer under Frosted Glass */}
        {!isFullscreen && (
          <div style={{
            position: "absolute",
            top: 0, left: 0, right: 0, bottom: 0,
            overflow: "hidden",
            borderTopRightRadius: rightPaneStyle.borderTopRightRadius,
            borderBottomRightRadius: rightPaneStyle.borderBottomRightRadius,
            borderTopLeftRadius: rightPaneStyle.borderTopLeftRadius,
            borderBottomLeftRadius: rightPaneStyle.borderBottomLeftRadius,
            pointerEvents: "none",
            zIndex: 0
          }}>
            <div style={{
              position: "absolute",
              top: "-20%", left: "-20%", right: "-20%", bottom: "-20%", // Expand outwards to clip faded edges
              backgroundImage: track.thumbnail ? `url(${track.thumbnail})` : "none",
              backgroundSize: "cover",
              backgroundPosition: "center",
              filter: "blur(50px) saturate(1.8)",
              opacity: isPlaying ? 0.45 : 0,
              visibility: isPlaying ? "visible" : "hidden",
              transition: "opacity 1.2s cubic-bezier(0.25, 1, 0.5, 1), visibility 1.2s"
            }} />
            <div style={{
              position: "absolute",
              top: 0, left: 0, right: 0, bottom: 0,
              background: "var(--surface)",
              backdropFilter: "blur(16px)",
              opacity: isPlaying ? 1 : 0,
              visibility: isPlaying ? "visible" : "hidden",
              transition: "opacity 1.2s cubic-bezier(0.25, 1, 0.5, 1), visibility 1.2s"
            }} />
          </div>
        )}


        <audio
          ref={audioRef} crossOrigin="anonymous" preload="auto" style={{ display: "none" }}
        onPlay={() => { setIsPlaying(true); onPlayStateChange?.(true); }}
        onPause={() => { setIsPlaying(false); onPlayStateChange?.(false); }}
        onTimeUpdate={() => { if (audioRef.current) setCurrentTime(audioRef.current.currentTime); }}
        onCanPlay={handleCanPlay} onWaiting={() => setIsBuffering(true)}
        onEnded={() => { setIsPlaying(false); onPlayStateChange?.(false); playPrevNext(1); }}
        onError={handleError}
      />

      {/* ── CONTENT (Thumbnail) ─────────────────────────────────── */}
        <div style={{ 
          position: "relative", zIndex: 2, 
          width: isFullscreen ? "80%" : (isVertical ? 240 : 85), 
          height: isFullscreen ? "auto" : (isVertical ? 240 : 85),  
          maxWidth: isFullscreen ? 400 : undefined,
          aspectRatio: "1/1",
          display: "flex", justifyContent: "center",
          flexShrink: 0, overflow: "hidden", 
          borderRadius: USE_SLANTED_DESIGN ? 0 : 6,
          transform: USE_SLANTED_DESIGN ? (isFullscreen ? "none" : "skewX(-20deg)") : "none",
          marginLeft: USE_SLANTED_DESIGN ? (isFullscreen ? 0 : (isVertical ? 0 : -10)) : 0,
          boxShadow: USE_SLANTED_DESIGN ? "none" : "0 4px 12px rgba(0,0,0,0.1)",
          border: USE_SLANTED_DESIGN ? "none" : "1px solid rgba(0,0,0,0.08)",
          transition: "all 0.5s cubic-bezier(0.2, 0.8, 0.2, 1)"
        }}>
          <img
            ref={imgRef} src={track.thumbnail} alt={track.title}
            crossOrigin="anonymous" onLoad={handleImgLoad}
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", pointerEvents: "none" }}
          />
        </div>

      {/* ── INFO ──────────────────────────────────────────────────────────── */}
      <div style={{ 
        position: "relative", zIndex: 2, 
        flex: (isVertical || isFullscreen) ? "none" : 1, // Fixes vertical pushing of elements
        minWidth: 0, 
        display: "flex", flexDirection: "column", 
        alignItems: "center", textAlign: "center",
        width: "100%", overflow: "hidden"
      }}>
        <div style={{ width: isFullscreen ? "80%" : (isVertical ? 240 : "100%"), maxWidth: isFullscreen ? 400 : "100%", padding: "0" }}>
          <div style={{ 
            fontSize: (isVertical || isFullscreen) ? 16 : 14, fontWeight: 700, letterSpacing: "0.02em", 
            color: "var(--text)", whiteSpace: "nowrap", overflow: "hidden", 
            textOverflow: "ellipsis", textTransform: "uppercase" 
          }}>
            {track.title}
          </div>
          <div style={{ 
            fontSize: 12, color: secondaryTextColor, marginTop: 1, 
            whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
            display: "flex", alignItems: "center", justifyContent: "center", gap: 0,
          }}>
            <span style={{ display: "inline-flex", alignItems: "center", overflow: "hidden", textOverflow: "ellipsis" }}>
              <span>{track.uploader}</span>
              {genre && (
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
                  marginLeft: "6px",
                  display: "inline-block",
                  verticalAlign: "middle"
                }}>
                  {genre}
                </span>
              )}
              {language && (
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
                  marginLeft: "6px",
                  display: "inline-block",
                  verticalAlign: "middle"
                }}>
                  {language.toUpperCase()}
                </span>
              )}
            </span>
          </div>
          
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: (isVertical || isFullscreen) ? 20 : 10 }}>
            <span style={{ fontSize: 10, color: timeTextColor, minWidth: 26, fontVariantNumeric: "tabular-nums" }}>{fmt(currentTime)}</span>
            <div 
              onMouseDown={handleProgressMouseDown} 
              className="no-drag" 
              style={{ flex: 1, height: 16, display: "flex", alignItems: "center", cursor: "pointer", position: "relative" }}
            >
              <div style={{ width: "100%", height: 4, background: "rgba(0,0,0,0.1)", borderRadius: 0, overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${progress * 100}%`, background: "var(--text)", transition: "width 0.2s linear" }} />
              </div>
            </div>
            <span style={{ fontSize: 10, color: timeTextColor, minWidth: 26, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{displayDuration}</span>
          </div>
        </div>
      </div>

      {/* ── CONTROLS ──────────────────────────────────────────────────────── */}
      <div style={{ position: "relative", zIndex: 2, display: "flex", alignItems: "center", gap: (isVertical || isFullscreen) ? 16 : 8, width: (isVertical || isFullscreen) ? "100%" : "auto", justifyContent: "center" }}>
        {/* Shuffle Button */}
        <button onClick={() => setIsShuffle(!isShuffle)} style={{ ...iconBtnStyle, color: "var(--text)", opacity: isShuffle ? 1 : 0.4 }}>
          <svg {...svgProps}><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>
        </button>

        <button className="player-ctrl-btn" onClick={() => playPrevNext(-1)} title="Previous" style={{ color: "var(--text)", opacity: 0.8 }}>
          <svg {...svgProps}><path d="M5 4v16M19 4l-10 8 10 8V4z"/></svg>
        </button>

        <button className="player-ctrl-btn" onClick={togglePlayPause} style={{ color: "var(--text)", opacity: 1, padding: 0 }}>
          {isBuffering ? (
            <div className="player-spinner-small" style={{ borderColor: "rgba(0,0,0,0.1)", borderTopColor: "var(--text)" }} />
          ) : isPlaying ? (
            <svg {...svgProps} fill="currentColor"><path d="M6 4h4v16H6V4zm8 0h4v16h-4V4z"/></svg>
          ) : (
            <svg {...svgProps} fill="currentColor"><path d="M7 4l12 8-12 8V4z"/></svg>
          )}
        </button>

        <button className="player-ctrl-btn" onClick={() => playPrevNext(1)} title="Next" style={{ color: "var(--text)", opacity: 0.8 }}>
          <svg {...svgProps}><path d="M19 4v16M5 4l10 8-10 8V4z"/></svg>
        </button>

        {/* Repeat Button */}
        <button onClick={() => setRepeatMode(prev => prev === "off" ? "all" : prev === "all" ? "one" : "off")} style={{ ...iconBtnStyle, color: "var(--text)", opacity: repeatMode !== "off" ? 1 : 0.4, position: "relative" }}>
          <svg {...svgProps}><path d="M17 1l4 4-4 4M3 11V5h18M7 23l-4-4 4-4M21 13v6H3"/></svg>
          {repeatMode === "one" && <span style={{ position: "absolute", fontSize: 8, fontWeight: 800, top: "50%", left: "50%", transform: "translate(-50%, -50%)" }}>1</span>}
        </button>
      </div>

      {/* Subtle vertical separator in horizontal mode to separate the 5 playback controls and the 4 utility actions */}
      {!(isVertical || isFullscreen) && (
        <div className="no-drag" style={{ width: 1, height: 20, background: "var(--text)", opacity: 0.15, margin: "0 8px", zIndex: 2 }} />
      )}

      {/* ── ACTIONS ───────────────────────────────────────────────────────── */}
      <div style={{ position: "relative", zIndex: 2, display: "flex", alignItems: "center", gap: (isVertical || isFullscreen) ? 16 : 8, marginLeft: (isVertical || isFullscreen) ? 0 : 0, marginTop: (isVertical || isFullscreen) ? 10 : 0 }}>
        {!(isVertical || isFullscreen) && (
          <div 
            className="volume-container" 
            style={{ position: "relative", display: "flex", alignItems: "center" }}
            onMouseEnter={() => setIsVolumeHovered(true)}
            onMouseLeave={() => setIsVolumeHovered(false)}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button className="player-ctrl-btn" style={{ color: "var(--text)", opacity: 0.6 }}>
              <svg {...svgProps}><path d="M11 5L6 9H2v6h4l5 4V5zM15 9v6"/></svg>
            </button>
            {isVolumeHovered && (
              <div style={{ position: "absolute", bottom: "100%", left: "50%", transform: "translateX(-50%)", paddingBottom: 38, zIndex: 1000 }}>
                <div 
                  style={{ 
                    width: 34, height: 100, 
                    background: colorOn ? `rgba(${rgb}, 0.15)` : "rgba(255,255,255,0.7)", 
                    backdropFilter: "blur(25px)", 
                    border: colorOn ? `1px solid rgba(${rgb}, 0.25)` : "1px solid rgba(0,0,0,0.06)", 
                    borderRadius: 6, 
                    display: "flex", alignItems: "center", justifyContent: "center", 
                    cursor: "pointer", 
                    boxShadow: "none" 
                  }} 
                  onMouseDown={handleVolumeMouseDown}
                >
                  <div style={{ width: 16, height: 80, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <div style={{ width: 4, height: "100%", background: "rgba(0,0,0,0.1)", borderRadius: 2, position: "relative" }}>
                       <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: `${volume * 100}%`, background: "var(--text)", borderRadius: 2 }} />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <button className="player-ctrl-btn" onClick={(e) => { e.stopPropagation(); onToggleLike?.(track); }} style={{ color: "var(--text)", opacity: isLiked ? 1 : 0.6 }}>
          <svg {...svgProps} fill={isLiked ? "currentColor" : "none"}>
            <path d="M12 21L3 11V6l5-3 4 4 4-4 5 3v5Z" />
          </svg>
        </button>



        <div style={{ position: "relative" }} ref={pickerRef}>
          <button className="player-ctrl-btn" onClick={(e) => { e.stopPropagation(); setShowPlaylistPicker(!showPlaylistPicker); }} style={{ color: "var(--text)", opacity: 0.6 }}>
            <ListIcon {...svgProps} />
          </button>
          {showPlaylistPicker && (
            <div className="playlist-picker-dropdown" style={{ bottom: "calc(100% + 38px)", right: isVertical ? "0" : "-10px" }}>
              <div className="playlist-picker-header">Add to playlist</div>
              {userPlaylists.length === 0 ? (
                <div className="playlist-picker-empty">No playlists found</div>
              ) : (
                userPlaylists.map(pl => (
                  <button key={pl.id} className="playlist-picker-item" onClick={(e) => { e.stopPropagation(); onAddToPlaylist?.(pl.id, track); setShowPlaylistPicker(false); }}>
                    {pl.name}
                    <span className="playlist-picker-count">{pl.track_count} tracks</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <button className="player-ctrl-btn" onClick={(e) => { e.stopPropagation(); onAnalyze?.(); }} style={{ color: "var(--text)", opacity: 0.6 }}>
          <SparklesIcon {...svgProps} />
        </button>
      </div>
      </div>

      {/* ── FULLSCREEN TOGGLE BUTTON (Only in expanded/fullscreen modes) ── */}
      {(isVertical || isFullscreen) && (
        <button 
          onClick={(e) => { 
            e.stopPropagation(); 
            if (isFullscreen) {
              setIsFullscreen(false);
              setIsVertical(true);
            } else {
              setIsFullscreen(true);
              setIsVertical(false);
            }
          }}
          className="no-drag"
          style={{
            position: "absolute",
            bottom: 24,
            right: 24,
            background: colorOn ? `rgba(${rgb}, 0.15)` : "rgba(0,0,0,0.05)",
            border: "none",
            borderRadius: "50%",
            width: 44,
            height: 44,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            color: "var(--text)",
            zIndex: 10
          }}
          title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
        >
          {isFullscreen ? (
            <svg {...svgProps}>
              <path d="M8 3v5H3m13-5v5h5m-5 13v-5h5M8 21v-5H3"/>
            </svg>
          ) : (
            <svg {...svgProps}>
              <path d="M8 3H3v5m18-5h-5v5m0 13h5v-5M3 21h5v-5"/>
            </svg>
          )}
        </button>
      )}

      <style>{`
        .player-ctrl-btn { background: none; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 4px; transition: transform 0.1s ease; }
        .player-ctrl-btn:hover { transform: scale(1.1); }
        .player-close-btn { background: rgba(0,0,0,0.05); border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 50%; color: #333; transition: all 0.2s ease; }
        .player-close-btn:hover { background: rgba(0,0,0,0.1); transform: scale(1.08); }
        .player-spinner-small { width: 16px; height: 16px; border: 2px solid rgba(0,0,0,0.1); border-top-color: currentColor; animation: spin 0.8s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .playlist-picker-dropdown {
          position: absolute; width: 220px;
          background: ${colorOn ? `rgba(${rgb}, 0.15)` : "rgba(255,255,255,0.7)"};
          backdrop-filter: blur(25px); border: 1px solid ${colorOn ? `rgba(${rgb}, 0.25)` : "rgba(0,0,0,0.06)"};
          border-radius: 6px; box-shadow: none; overflow: hidden; z-index: 10001;
          animation: pickerFadeIn 0.2s ease-out;
        }
        @keyframes pickerFadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
        .playlist-picker-header { padding: 12px 16px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: ${colorOn ? "var(--text)" : "#999"}; opacity: 0.6; border-bottom: 1px solid rgba(0,0,0,0.05); }
        .playlist-picker-item {
          width: 100%; padding: 10px 16px; border: none; background: none; text-align: left;
          font-size: 13px; color: var(--text); cursor: pointer; display: flex; align-items: center; justify-content: space-between;
          transition: background 0.2s ease;
        }
        .playlist-picker-item:hover { background: rgba(0,0,0,0.06); }
        .playlist-picker-count { font-size: 10px; opacity: 0.5; }
        .playlist-picker-empty { padding: 16px; font-size: 12px; color: #999; text-align: center; font-style: italic; }
        
        .recs-pane::-webkit-scrollbar { width: 6px; }
        .recs-pane::-webkit-scrollbar-track { background: transparent; }
        .recs-pane::-webkit-scrollbar-thumb { background: rgba(0,0,0,0.1); border-radius: 10px; }
        .recs-pane::-webkit-scrollbar-thumb:hover { background: rgba(0,0,0,0.2); }
      `}</style>
    </div>
  );
}

const iconBtnStyle: React.CSSProperties = {
  background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
  padding: 4, transition: "opacity 0.2s ease",
};
