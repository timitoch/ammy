"""
Multi-Signal Recommendation Engine with Diversity.

Scores tracks across multiple independent signals instead of a single
cosine-similarity vector. Each signal has its own weight, and a diversified
selection algorithm ensures varied results on every query.

Signals (sorted by weight):
  - Genre match         (strong)
  - Harmonic similarity (above medium) — chroma cosine similarity
  - Key compatibility   (medium)       — circle-of-fifths distance
  - Vibe/mood match     (medium)
  - Artist match        (medium)
  - Mode compatibility  (below medium) — major/minor
  - BPM proximity       (weak)         — gaussian falloff

Diversity mechanisms:
  - Stochastic noise injection to prevent deterministic ordering
  - Artist cap (max 2 tracks per artist in results)
  - Wide candidate pool (top-60) with greedy diversified selection
"""

import re
import asyncio
import logging
from typing import Optional

import numpy as np
from sqlalchemy.orm import Session

from ..models import RecommendationTrack

logger = logging.getLogger(__name__)

# ── Constants ────────────────────────────────────────────────────────────────

PITCH_CLASSES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
PITCH_INDEX = {p: i for i, p in enumerate(PITCH_CLASSES)}

# Circle-of-fifths position for each pitch class index
# C=0, C#=7, D=2, D#=9, E=4, F=11, F#=6, G=1, G#=8, A=3, A#=10, B=5
_COF_POS = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5]

def _build_cof_distance_matrix():
    """Pre-compute 12x12 circle-of-fifths distance matrix."""
    mat = np.zeros((12, 12), dtype=np.float32)
    for i in range(12):
        for j in range(12):
            raw = abs(_COF_POS[i] - _COF_POS[j])
            mat[i, j] = min(raw, 12 - raw)
    return mat

COF_DIST = _build_cof_distance_matrix()

# ── Signal weights ───────────────────────────────────────────────────────────

W_HARMONY = 4.0   # STRONGEST: chroma cosine similarity
W_KEY     = 2.5   # STRONG: circle of fifths compatibility
W_GENRE   = 2.0   # medium: contextual filter
W_VIBE    = 1.5   # medium: semantic mood
W_AUTHOR  = 1.0   # medium-weak
W_MODE    = 1.0   # medium-weak: major/minor match
W_LANGUAGE= 0.5   # weak
W_BPM     = 0.5   # weak

MAX_SCORE = W_GENRE + W_HARMONY + W_KEY + W_VIBE + W_AUTHOR + W_LANGUAGE + W_MODE + W_BPM

# ── Diversity parameters ─────────────────────────────────────────────────────

NOISE_STD = 0.20            # gaussian noise std for score perturbation
MAX_PER_ARTIST = 2          # max tracks from one artist in results
CANDIDATE_POOL = 60         # top-N pool for diversified selection

# Sentinel for unknown categorical values
_UNKNOWN = -1


# ── HarmonicIndex ────────────────────────────────────────────────────────────

class HarmonicIndex:
    """
    Singleton in-memory index of all recommendation tracks.
    Built once at startup, queried with multi-signal scoring.
    """
    _instance: Optional["HarmonicIndex"] = None

    def __init__(self):
        self.n_tracks = 0
        self.track_ids: list[int] = []
        self.youtube_ids: list[str] = []
        self.metadata: list[dict] = []
        self.is_built = False

        # Per-track numpy arrays (populated in build)
        self.chroma_matrix: Optional[np.ndarray] = None   # (N, 12)
        self.chroma_norms: Optional[np.ndarray] = None    # (N,)
        self.root_keys: Optional[np.ndarray] = None       # (N,) int
        self.modes: Optional[np.ndarray] = None           # (N,) float
        self.bpms: Optional[np.ndarray] = None            # (N,) float
        self.genre_ids: Optional[np.ndarray] = None       # (N,) int
        self.vibe_ids: Optional[np.ndarray] = None        # (N,) int
        self.author_ids: Optional[np.ndarray] = None      # (N,) int
        self.language_ids: Optional[np.ndarray] = None    # (N,) int

        # Lookup tables
        self.genre_list: list[str] = []
        self.vibe_list: list[str] = []
        self.author_list: list[str] = []
        self.language_list: list[str] = []

        # Reverse maps (value -> index)
        self._genre_idx: dict[str, int] = {}
        self._vibe_idx: dict[str, int] = {}
        self._author_idx: dict[str, int] = {}
        self._language_idx: dict[str, int] = {}

    @classmethod
    def get(cls) -> "HarmonicIndex":
        if cls._instance is None:
            cls._instance = HarmonicIndex()
        return cls._instance

    # ── Chord parsing ────────────────────────────────────────────────────────

    @staticmethod
    def _parse_chord(chord_prog: str) -> tuple[np.ndarray, int, float]:
        """
        Parse chord_progression like 'C_major.E.G.B' into:
          - chroma vector (12,)
          - root key index (0-11)
          - mode (1.0=major, 0.0=minor)
        """
        chroma = np.zeros(12, dtype=np.float32)
        root_key = 0
        mode = 1.0

        if not chord_prog:
            return chroma, root_key, mode

        parts = chord_prog.replace("-", "#").split(".")
        if not parts:
            return chroma, root_key, mode

        root_token = parts[0]
        if "_" in root_token:
            root_str, mode_str = root_token.rsplit("_", 1)
            mode = 0.0 if "minor" in mode_str.lower() else 1.0
        else:
            root_str = root_token

        root_str = root_str.strip()
        if root_str in PITCH_INDEX:
            root_key = PITCH_INDEX[root_str]
            chroma[root_key] = 1.0

        for note in parts[1:]:
            note = note.strip()
            if note in PITCH_INDEX:
                chroma[PITCH_INDEX[note]] += 0.5

        total = chroma.sum()
        if total > 0:
            chroma /= total

        return chroma, root_key, mode

    # ── Build index ──────────────────────────────────────────────────────────

    def build(self, db: Session) -> None:
        logger.info("Building harmonic index...")
        tracks = db.query(RecommendationTrack).all()

        # Reset all state
        self.track_ids = []
        self.youtube_ids = []
        self.metadata = []
        self.n_tracks = 0

        if not tracks:
            logger.warning("No recommendation tracks in DB, index empty.")
            self.is_built = True
            return

        # Build lookup tables for categorical values
        self.genre_list = sorted({t.genre for t in tracks if t.genre})
        self.vibe_list = sorted({t.vibe for t in tracks if t.vibe})
        self.author_list = sorted({(t.author or "").lower().strip() for t in tracks if t.author})
        self.language_list = sorted({getattr(t, "language", "") for t in tracks if getattr(t, "language", "")})

        self._genre_idx = {g: i for i, g in enumerate(self.genre_list)}
        self._vibe_idx = {v: i for i, v in enumerate(self.vibe_list)}
        self._author_idx = {a: i for i, a in enumerate(self.author_list)}
        self._language_idx = {l: i for i, l in enumerate(self.language_list)}

        # Pre-allocate arrays
        n = len(tracks)
        chromas = np.zeros((n, 12), dtype=np.float32)
        root_keys = np.zeros(n, dtype=np.int32)
        modes = np.zeros(n, dtype=np.float32)
        bpms = np.zeros(n, dtype=np.float32)
        genre_ids = np.full(n, _UNKNOWN, dtype=np.int32)
        vibe_ids = np.full(n, _UNKNOWN, dtype=np.int32)
        author_ids = np.full(n, _UNKNOWN, dtype=np.int32)
        language_ids = np.full(n, _UNKNOWN, dtype=np.int32)

        for i, t in enumerate(tracks):
            chroma, rk, md = self._parse_chord(t.chord_progression or "")
            chromas[i] = chroma
            root_keys[i] = rk
            modes[i] = md
            bpms[i] = t.bpm or 120.0

            if t.genre and t.genre in self._genre_idx:
                genre_ids[i] = self._genre_idx[t.genre]
            if t.vibe and t.vibe in self._vibe_idx:
                vibe_ids[i] = self._vibe_idx[t.vibe]

            author_key = (t.author or "").lower().strip()
            if author_key and author_key in self._author_idx:
                author_ids[i] = self._author_idx[author_key]
                
            lang = getattr(t, "language", "")
            if lang and lang in self._language_idx:
                language_ids[i] = self._language_idx[lang]

            self.track_ids.append(t.id)
            self.youtube_ids.append(t.youtube_id)
            self.metadata.append({
                "id": t.youtube_id,
                "title": t.name,
                "uploader": t.author,
                "thumbnail": f"https://img.youtube.com/vi/{t.youtube_id}/mqdefault.jpg",
                "url": t.url,
                "duration": "",
                "genre": t.genre,
                "vibe": t.vibe,
                "bpm": t.bpm,
                "language": getattr(t, "language", ""),
            })

        self.chroma_matrix = chromas
        self.chroma_norms = np.linalg.norm(chromas, axis=1)
        self.root_keys = root_keys
        self.modes = modes
        self.bpms = bpms
        self.genre_ids = genre_ids
        self.vibe_ids = vibe_ids
        self.author_ids = author_ids
        self.language_ids = language_ids
        self.n_tracks = n

        logger.info(f"Harmonic index built: {n} tracks, 7 signals.")
        self.is_built = True

    # ── Multi-signal scoring ─────────────────────────────────────────────────

    def _score_all(
        self,
        q_chroma: np.ndarray,
        q_root_key: int,
        q_mode: float,
        q_bpm: float,
        q_genre_id: int,
        q_vibe_id: int,
        q_author_id: int,
        q_language_id: int,
    ) -> np.ndarray:
        """Compute per-track scores across all signals. Returns (N,) array."""
        n = self.n_tracks

        # 1. Genre match (strong) — exact match = 1.0
        if q_genre_id != _UNKNOWN:
            genre_s = (self.genre_ids == q_genre_id).astype(np.float32)
        else:
            genre_s = np.zeros(n, dtype=np.float32)

        # 2. Harmonic similarity (above medium) — chroma cosine
        q_norm = np.linalg.norm(q_chroma)
        if q_norm > 0:
            dots = self.chroma_matrix @ q_chroma
            denom = self.chroma_norms * q_norm
            denom = np.where(denom > 0, denom, 1.0)
            harmony_s = np.clip(dots / denom, 0.0, 1.0)
        else:
            harmony_s = np.zeros(n, dtype=np.float32)

        # 3. Key compatibility (medium) — circle of fifths
        key_dist = COF_DIST[self.root_keys, q_root_key]
        key_s = np.maximum(0.0, 1.0 - key_dist / 6.0)

        # 4. Vibe match (medium) — exact match = 1.0
        if q_vibe_id != _UNKNOWN:
            vibe_s = (self.vibe_ids == q_vibe_id).astype(np.float32)
        else:
            vibe_s = np.zeros(n, dtype=np.float32)

        # 5. Author match (medium) — exact match = 1.0
        if q_author_id != _UNKNOWN:
            author_s = (self.author_ids == q_author_id).astype(np.float32)
        else:
            author_s = np.zeros(n, dtype=np.float32)

        # 6. Mode compatibility (below medium) — same=1.0, different=0.3
        mode_s = np.where(self.modes == q_mode, 1.0, 0.3).astype(np.float32)

        # 7. BPM closeness (weak)
        bpm_diff = np.abs(self.bpms - q_bpm)
        bpm_s = np.clip(1.0 - (bpm_diff / 20.0), 0, 1)

        # 8. Language match (medium-weak)
        if q_language_id != _UNKNOWN:
            lang_s = (self.language_ids == q_language_id).astype(np.float32)
        else:
            lang_s = np.zeros(n, dtype=np.float32)

        # Weighted sum
        total = (
            genre_s   * W_GENRE   +
            harmony_s * W_HARMONY +
            key_s     * W_KEY     +
            vibe_s    * W_VIBE    +
            author_s  * W_AUTHOR  +
            mode_s    * W_MODE    +
            bpm_s     * W_BPM     +
            lang_s    * W_LANGUAGE
        )

        return total

    # ── Diversified selection ────────────────────────────────────────────────

    def _diversified_select(
        self,
        scores: np.ndarray,
        exclude_idx: int,
        q_author_id: int,
        top_k: int,
    ) -> list[int]:
        """
        Select top_k tracks with diversity constraints:
        1. Inject random noise to break deterministic ordering
        2. Cap per-artist count
        """
        # Exclude query track
        if 0 <= exclude_idx < len(scores):
            scores = scores.copy()
            scores[exclude_idx] = -999.0

        # Add stochastic noise
        noised = scores + np.random.normal(0, NOISE_STD, size=scores.shape)

        # Build wide candidate pool
        pool_size = min(CANDIDATE_POOL, len(scores))
        if pool_size <= 0:
            return []

        pool_idx = np.argpartition(noised, -pool_size)[-pool_size:]
        pool_idx = pool_idx[np.argsort(noised[pool_idx])[::-1]]

        # Filter out negative-score candidates
        pool_idx = pool_idx[scores[pool_idx] > 0]

        selected: list[int] = []
        used: set[int] = set()
        artist_count: dict[int, int] = {}

        # Fill slots from pool with artist cap
        for idx in pool_idx:
            if len(selected) >= top_k:
                break
            if idx in used:
                continue
            aid = int(self.author_ids[idx])
            if aid != _UNKNOWN and artist_count.get(aid, 0) >= MAX_PER_ARTIST:
                continue
            selected.append(idx)
            used.add(idx)
            artist_count[aid] = artist_count.get(aid, 0) + 1

        return selected

    # ── Public query method ──────────────────────────────────────────────────

    def find_similar(
        self,
        youtube_id: str,
        chord_progression: str,
        bpm: float,
        genre: str,
        vibe: str,
        language: str = "",
        top_k: int = 15,
    ) -> list[dict]:
        """
        Returns top_k harmonically and contextually similar tracks
        with diversity-enforced ordering.
        """
        if self.n_tracks == 0:
            return []

        # Parse query features
        q_chroma, q_root_key, q_mode = self._parse_chord(chord_progression)
        q_bpm = bpm or 120.0
        q_genre_id = self._genre_idx.get(genre, _UNKNOWN)
        q_vibe_id = self._vibe_idx.get(vibe, _UNKNOWN)
        q_language_id = self._language_idx.get(language, _UNKNOWN)

        # Resolve author from index if query track is in DB
        q_author_id = _UNKNOWN
        exclude_idx = -1

        if youtube_id in self.youtube_ids:
            idx = self.youtube_ids.index(youtube_id)
            exclude_idx = idx
            q_author_id = int(self.author_ids[idx])

        # Score all tracks
        scores = self._score_all(
            q_chroma, q_root_key, q_mode, q_bpm,
            q_genre_id, q_vibe_id, q_author_id, q_language_id,
        )

        # Diversified selection
        selected = self._diversified_select(
            scores, exclude_idx, q_author_id, top_k,
        )

        # Build results with normalized similarity
        results = []
        for idx in selected:
            meta = dict(self.metadata[idx])
            meta["similarity"] = round(float(scores[idx] / MAX_SCORE), 4)
            results.append(meta)

        return results


# ── Async background worker ──────────────────────────────────────────────────

class RecommendationService:
    """
    Manages async background recommendation fetching.
    Automatically triggers when a track starts playing.
    Always recomputes to ensure diverse results on each play.
    """

    def __init__(self):
        self._cache: dict[str, list[dict]] = {}
        self._status: dict[str, str] = {}
        self._lock = asyncio.Lock()
        self._current_task: Optional[asyncio.Task] = None

    async def trigger(
        self,
        youtube_id: str,
        title: str,
        chord_progression: str,
        bpm: float,
        genre: str,
        vibe: str,
        language: str,
        db: Session,
    ) -> None:
        """Fire-and-forget: kick off background computation."""
        # Cancel old task if still running
        if self._current_task and not self._current_task.done():
            self._current_task.cancel()

        # Always recompute (no cache short-circuit) for diverse results
        self._current_task = asyncio.create_task(
            self._compute(youtube_id, title, chord_progression, bpm, genre, vibe, language, db)
        )

    async def _compute(
        self,
        youtube_id: str,
        title: str,
        chord_progression: str,
        bpm: float,
        genre: str,
        vibe: str,
        language: str,
        db: Session,
    ) -> None:
        async with self._lock:
            try:
                self._status[youtube_id] = f"Extracting features for {title}..."
                await asyncio.sleep(0.3)

                index = HarmonicIndex.get()
                n = index.n_tracks
                self._status[youtube_id] = f"Scoring {n} tracks across 8 signals..."
                await asyncio.sleep(0.3)

                self._status[youtube_id] = f"Diversified selection for {title}..."

                loop = asyncio.get_running_loop()
                results = await loop.run_in_executor(
                    None,
                    lambda: index.find_similar(
                        youtube_id, chord_progression, bpm, genre, vibe, language,
                    ),
                )
                self._cache[youtube_id] = results

                # Keep cache bounded
                if len(self._cache) > 50:
                    oldest = next(iter(self._cache))
                    del self._cache[oldest]

                logger.info(
                    f"Recommendations computed for {youtube_id}: {len(results)} tracks"
                )
            except asyncio.CancelledError:
                pass
            except Exception as e:
                logger.error(f"Recommendation computation failed: {e}")
                self._status[youtube_id] = "Error during recommendation search"
                self._cache[youtube_id] = []

    def get_cached(self, youtube_id: str) -> tuple[Optional[list[dict]], str]:
        return self._cache.get(youtube_id), self._status.get(youtube_id, "Initializing...")


# ── Singleton accessor ───────────────────────────────────────────────────────

_service: Optional[RecommendationService] = None

def get_recommendation_service() -> RecommendationService:
    global _service
    if _service is None:
        _service = RecommendationService()
    return _service
