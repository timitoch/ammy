"""
Listening history endpoints — sync and retrieve recently played tracks.
"""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..models import RecentlyPlayed, UserGenre, RecommendationTrack
from ..schemas import TrackSync
from ..dependencies import get_db, get_or_create_user, ensure_liked_playlist
from sqlalchemy import func

router = APIRouter(tags=["history"])


@router.post("/sync-history")
async def sync_history(track: TrackSync, db: Session = Depends(get_db)):
    """Record a track play in the user's listening history."""
    user = get_or_create_user(
        db, email=track.user_email, name=track.user_name, picture=track.user_picture,
    )
    ensure_liked_playlist(db, user)

    # Remove previous entry for this track (move to top of history)
    existing = (
        db.query(RecentlyPlayed)
        .filter(RecentlyPlayed.user_id == user.id, RecentlyPlayed.track_id == track.id)
        .first()
    )
    if existing:
        db.delete(existing)
        db.commit()

    # Add new entry
    db.add(RecentlyPlayed(
        user_id=user.id,
        track_id=track.id,
        title=track.title,
        uploader=track.uploader,
        thumbnail=track.thumbnail,
        url=track.url,
        duration=track.duration,
    ))
    db.commit()

    # Enforce history limit of 30 tracks
    recent_tracks = db.query(RecentlyPlayed).filter(RecentlyPlayed.user_id == user.id).order_by(RecentlyPlayed.played_at.desc()).all()
    if len(recent_tracks) > 30:
        for t in recent_tracks[30:]:
            db.delete(t)
        db.commit()

    # Recalculate favorite genres for the user based on history
    # Get all track IDs in user's history
    track_ids = [t.track_id for t in recent_tracks[:30]]
    
    # Find the genres for these tracks from the RecommendationTrack DB
    genre_counts = db.query(RecommendationTrack.genre, func.count(RecommendationTrack.genre).label('count')) \
        .filter(RecommendationTrack.youtube_id.in_(track_ids)) \
        .group_by(RecommendationTrack.genre) \
        .order_by(func.count(RecommendationTrack.genre).desc()) \
        .limit(5) \
        .all()
    
    total_found = sum(count for _, count in genre_counts)
    
    # Update UserGenre table with top 5
    if total_found > 0:
        # Clear old genres
        db.query(UserGenre).filter(UserGenre.user_id == user.id).delete()
        
        # Insert new percentages for top 5
        for genre, count in genre_counts:
            if genre:
                percentage = round((count / total_found) * 100.0, 1)
                db.add(UserGenre(user_id=user.id, genre=genre, score=percentage))
        db.commit()

    # Dynamic DB population check
    try:
        from ..services.db_populator import enqueue_track_processing
        enqueue_track_processing(
            video_id=track.id,
            title=track.title,
            uploader=track.uploader
        )
    except Exception as e:
        print(f"[history] Failed to enqueue dynamic populator task: {e}")

    return {"status": "synced"}


@router.get("/recent-tracks")
async def get_recent_tracks(email: str, db: Session = Depends(get_db)):
    """Get the 20 most recently played tracks for a user."""
    user = get_or_create_user(db, email=email)

    tracks = user.recent_tracks[:30]
    results = []
    for t in tracks:
        rec_track = db.query(RecommendationTrack).filter(RecommendationTrack.youtube_id == t.track_id).first()
        results.append({
            "id": t.track_id,
            "url": t.url,
            "title": t.title,
            "uploader": t.uploader,
            "thumbnail": t.thumbnail,
            "duration": t.duration,
            "genre": rec_track.genre if rec_track else None,
            "language": rec_track.language if rec_track else None,
        })
    return {"results": results}
