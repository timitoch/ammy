"""
Playlist CRUD endpoints — create, list, add/remove tracks.
"""

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from ..models import Playlist, PlaylistTrack
from ..schemas import PlaylistCreate, TrackAdd
from ..dependencies import get_db, get_or_create_user, ensure_liked_playlist

router = APIRouter(prefix="/playlists", tags=["playlists"])


@router.get("")
async def get_playlists(email: str, db: Session = Depends(get_db)):
    """List all playlists for a user (auto-creates Liked playlist)."""
    user = get_or_create_user(db, email=email)
    ensure_liked_playlist(db, user)

    # Refresh to pick up any newly created playlist
    db.refresh(user)

    return {
        "playlists": [
            {
                "id": p.id,
                "name": p.name,
                "is_liked_playlist": p.is_liked_playlist,
                "created_at": str(p.created_at),
                "track_count": len(p.tracks),
            }
            for p in user.playlists
        ]
    }


@router.post("")
async def create_playlist(data: PlaylistCreate, db: Session = Depends(get_db)):
    """Create a new named playlist."""
    user = get_or_create_user(db, email=data.user_email)

    new_pl = Playlist(user_id=user.id, name=data.name)
    db.add(new_pl)
    db.commit()
    db.refresh(new_pl)
    return {"id": new_pl.id, "name": new_pl.name}


@router.post("/{playlist_id}/tracks")
async def add_track(playlist_id: int, track: TrackAdd, db: Session = Depends(get_db)):
    """Add a track to a playlist (idempotent — no duplicates)."""
    user = get_or_create_user(db, email=track.user_email)

    pl = (
        db.query(Playlist)
        .filter(Playlist.id == playlist_id, Playlist.user_id == user.id)
        .first()
    )
    if not pl:
        return JSONResponse(status_code=404, content={"error": "Playlist not found"})

    # Check if already in playlist
    existing = (
        db.query(PlaylistTrack)
        .filter(PlaylistTrack.playlist_id == playlist_id, PlaylistTrack.track_id == track.id)
        .first()
    )
    if existing:
        return {"status": "already_exists"}

    db.add(PlaylistTrack(
        playlist_id=playlist_id,
        track_id=track.id,
        title=track.title,
        uploader=track.uploader,
        thumbnail=track.thumbnail,
        url=track.url,
        duration=track.duration,
    ))
    db.commit()
    return {"status": "added"}


@router.get("/{playlist_id}/tracks")
async def get_tracks(playlist_id: int, email: str, db: Session = Depends(get_db)):
    """Get all tracks in a playlist."""
    user = get_or_create_user(db, email=email)

    pl = (
        db.query(Playlist)
        .filter(Playlist.id == playlist_id, Playlist.user_id == user.id)
        .first()
    )
    if not pl:
        return JSONResponse(status_code=404, content={"error": "Playlist not found"})

    from ..models import RecommendationTrack
    results = []
    for t in pl.tracks:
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


@router.delete("/{playlist_id}/tracks/{track_id}")
async def remove_track(playlist_id: int, track_id: str, email: str, db: Session = Depends(get_db)):
    """Remove a track from a playlist."""
    user = get_or_create_user(db, email=email)

    pl = (
        db.query(Playlist)
        .filter(Playlist.id == playlist_id, Playlist.user_id == user.id)
        .first()
    )
    if not pl:
        return JSONResponse(status_code=404, content={"error": "Playlist not found"})

    track = (
        db.query(PlaylistTrack)
        .filter(PlaylistTrack.playlist_id == playlist_id, PlaylistTrack.track_id == track_id)
        .first()
    )
    if track:
        db.delete(track)
        db.commit()

    return {"status": "removed"}


@router.delete("/{playlist_id}")
async def delete_playlist(playlist_id: int, email: str, db: Session = Depends(get_db)):
    """Delete a custom playlist."""
    user = get_or_create_user(db, email=email)

    pl = (
        db.query(Playlist)
        .filter(Playlist.id == playlist_id, Playlist.user_id == user.id)
        .first()
    )
    if not pl:
        return JSONResponse(status_code=404, content={"error": "Playlist not found"})

    if pl.is_liked_playlist:
        return JSONResponse(status_code=400, content={"error": "Cannot delete Liked Songs playlist"})

    # Delete all tracks in the playlist first to avoid foreign key issues
    db.query(PlaylistTrack).filter(PlaylistTrack.playlist_id == playlist_id).delete()

    db.delete(pl)
    db.commit()

    return {"status": "deleted"}


@router.put("/{playlist_id}")
async def rename_playlist(playlist_id: int, email: str, name: str, db: Session = Depends(get_db)):
    """Rename a playlist."""
    user = get_or_create_user(db, email=email)
    pl = (
        db.query(Playlist)
        .filter(Playlist.id == playlist_id, Playlist.user_id == user.id)
        .first()
    )
    if not pl:
        return JSONResponse(status_code=404, content={"error": "Playlist not found"})
    pl.name = name
    db.commit()
    db.refresh(pl)
    return {"id": pl.id, "name": pl.name}


@router.put("/user/picture")
async def update_user_picture(email: str, picture_url: str, db: Session = Depends(get_db)):
    """Update a user's profile picture."""
    user = get_or_create_user(db, email=email)
    user.picture = picture_url
    db.commit()
    db.refresh(user)
    return {"email": user.email, "picture": user.picture}
