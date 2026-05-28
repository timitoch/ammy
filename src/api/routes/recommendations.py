"""
Recommendations API routes.

POST /recommendations/trigger
    - Called when a track starts playing (fire-and-forget, always 202)
    - Starts async background computation if not cached

GET /recommendations/{youtube_id}
    - Returns cached recommendations or [] if still computing

GET /recommendations/{youtube_id}/lookup
    - Looks up a track's harmonic features from DB, then triggers recommendation
    - Used when playing from history/likes (no chord data available on client)
"""

from fastapi import APIRouter, Depends, BackgroundTasks
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from typing import Optional

from ..database import SessionLocal
from ..dependencies import get_db
from ..models import RecommendationTrack
from ..services.recommendation import HarmonicIndex, get_recommendation_service

router = APIRouter(prefix="/recommendations", tags=["recommendations"])


# ── Schemas ──────────────────────────────────────────────────────────────────

class TriggerRequest(BaseModel):
    youtube_id: str
    title: Optional[str] = ""
    chord_progression: Optional[str] = ""
    bpm: Optional[float] = 120.0
    genre: Optional[str] = ""
    vibe: Optional[str] = ""
    language: Optional[str] = ""


# ── Helper: lookup track features from DB ────────────────────────────────────

def _get_track_features(db: Session, youtube_id: str) -> dict:
    """Returns harmonic features for a track from the recommendation DB."""
    track = db.query(RecommendationTrack).filter(
        RecommendationTrack.youtube_id == youtube_id
    ).first()
    if not track:
        return {}
    return {
        "title": track.name or "",
        "chord_progression": track.chord_progression or "",
        "bpm": track.bpm or 120.0,
        "genre": track.genre or "",
        "vibe": track.vibe or "",
        "lyrics": track.text or "",
        "language": getattr(track, "language", ""),
    }


# ── Routes ───────────────────────────────────────────────────────────────────

@router.post("/trigger", status_code=202)
async def trigger_recommendations(
    body: TriggerRequest,
    db: Session = Depends(get_db),
):
    """
    Fire-and-forget: start computing recommendations for this track.
    If the track's features are unknown (not in the recommendation DB),
    we try to look them up first.
    Always returns 202 immediately.
    """
    service = get_recommendation_service()

    chord_prog = body.chord_progression or ""
    bpm = body.bpm or 120.0
    genre = body.genre or ""
    vibe = body.vibe or ""
    language = body.language or ""
    title = body.title or ""

    # If features missing, try to hydrate from DB
    if not chord_prog or not genre:
        features = _get_track_features(db, body.youtube_id)
        if features:
            chord_prog = features.get("chord_progression", chord_prog)
            bpm = features.get("bpm", bpm)
            genre = features.get("genre", genre)
            vibe = features.get("vibe", vibe)
            language = features.get("language", language)
            title = title or features.get("title", "")

    # Get a fresh DB session for the background task
    db_for_bg = SessionLocal()
    try:
        await service.trigger(
            youtube_id=body.youtube_id,
            title=title or "Unknown track",
            chord_progression=chord_prog,
            bpm=bpm,
            genre=genre,
            vibe=vibe,
            language=language,
            db=db_for_bg,
        )
    finally:
        db_for_bg.close()

    return {"status": "computing", "youtube_id": body.youtube_id}


@router.get("/{youtube_id}")
async def get_recommendations(youtube_id: str):
    """
    Returns computed recommendations or empty list if still processing.
    Frontend polls this after triggering.
    """
    service = get_recommendation_service()
    results, message = service.get_cached(youtube_id)

    db = SessionLocal()
    try:
        features = _get_track_features(db, youtube_id)
    finally:
        db.close()

    if results is None:
        return {"status": "pending", "message": message, "results": [], "features": features}

    return {"status": "ready", "message": message, "results": results, "features": features}


@router.get("/{youtube_id}/lookup")
async def lookup_and_trigger(
    youtube_id: str,
    db: Session = Depends(get_db),
):
    """
    Convenience endpoint: look up features from the DB and trigger computation.
    Also returns any already-cached results.
    """
    service = get_recommendation_service()

    # Look up features (needed for lyrics in UI)
    features = _get_track_features(db, youtube_id)

    # Return cache if available
    cached_tuple = service.get_cached(youtube_id)
    cached, message = cached_tuple
    if cached is not None:
        return {"status": "ready", "message": message, "results": cached, "features": features}

    # Trigger computation
    db_for_bg = SessionLocal()
    try:
        await service.trigger(
            youtube_id=youtube_id,
            title=features.get("title", "Невідомий трек"),
            chord_progression=features.get("chord_progression", ""),
            bpm=features.get("bpm", 120.0),
            genre=features.get("genre", ""),
            vibe=features.get("vibe", ""),
            language=features.get("language", ""),
            db=db_for_bg,
        )
    finally:
        db_for_bg.close()

    return {"status": "pending", "results": [], "features": features}


class TrackPlayInfo(BaseModel):
    youtube_id: str
    title: str
    uploader: str


@router.post("/check-and-populate", status_code=200)
async def check_and_populate(body: TrackPlayInfo, db: Session = Depends(get_db)):
    """
    Check if played track is indexed. If not, enqueue it to db_populator.
    """
    from ..services.db_populator import enqueue_track_processing
    try:
        enqueue_track_processing(
            video_id=body.youtube_id,
            title=body.title,
            uploader=body.uploader
        )
    except Exception as e:
        print(f"[recommendations] Failed to enqueue dynamic populator task: {e}")
    return {"status": "ok"}
