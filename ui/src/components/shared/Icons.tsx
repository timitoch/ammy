// ── SVG Icon Components (Completely Geometric & Simplified Angular) ──────────────────

export const HomeIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="square" strokeLinejoin="miter">
    <path d="M3 9l9-7 9 7v13H3Z" />
    <polyline points="9 22 9 13 15 13 15 22" />
  </svg>
);

export const MusicNoteIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="square" strokeLinejoin="miter">
    <path d="M9 17V3l12 2v12" />
    <rect x="4" y="14" width="5" height="4" />
    <rect x="16" y="12" width="5" height="4" />
  </svg>
);

export const SearchIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="square" strokeLinejoin="miter">
    <rect x="4" y="4" width="11" height="11" />
    <line x1="20" y1="20" x2="13" y2="13" />
  </svg>
);

export const ImportIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="square" strokeLinejoin="miter">
    <path d="M21 14v6H3v-6" />
    <polyline points="16 7 12 3 8 7" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
);

export const CloseIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

export const HistoryIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="square" strokeLinejoin="miter">
    <rect x="4" y="4" width="16" height="16" />
    <polyline points="12 8 12 12 15 12" />
  </svg>
);

export const ArrowLeftIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="square" strokeLinejoin="miter">
    <line x1="19" y1="12" x2="5" y2="12" />
    <polyline points="12 19 5 12 12 5" />
  </svg>
);

export const YoutubeIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="square" strokeLinejoin="miter">
    <rect x="2" y="5" width="20" height="14" />
    <polygon points="10 9 15 12 10 15" fill="currentColor" />
  </svg>
);

// Simplified single gorgeous 4-point diamond star (low details, matches the heart style)
export const SparklesIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter" {...props}>
    <path d="M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
  </svg>
);

export const HeartIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter">
    <path d="M12 21L3 11V6l5-3 4 4 4-4 5 3v5Z" />
  </svg>
);

export const HeartFilledIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter">
    <path d="M12 21L3 11V6l5-3 4 4 4-4 5 3v5Z" />
  </svg>
);

export const ListIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter" {...props}>
    <line x1="8" y1="6" x2="21" y2="6"></line>
    <line x1="8" y1="12" x2="21" y2="12"></line>
    <line x1="8" y1="18" x2="21" y2="18"></line>
    <rect x="3" y="5" width="2" height="2" fill="currentColor" />
    <rect x="3" y="11" width="2" height="2" fill="currentColor" />
    <rect x="3" y="17" width="2" height="2" fill="currentColor" />
  </svg>
);
