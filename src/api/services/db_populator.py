"""
Database dynamic populator service.

Enqueues search tracks launched by the user, verifies if they exist in the DB,
and runs the audio analysis pipeline (yt search, download, librosa tempo/chords,
CNN models, NLP vibe) to save the track as a recommendation candidate in the DB.
"""

import os
import sys
import re
import queue
import threading
import subprocess
import tempfile
import requests
import warnings
import numpy as np
# pyrefly: ignore [missing-import]
import librosa
# pyrefly: ignore [missing-import]
import torch
from pathlib import Path
from datetime import datetime

from src.api.database import SessionLocal
from src.api.models import RecommendationTrack
from src.utils.config import load_config, get_project_root
from src.features.extractor import extract_all_features

# Global processing queue and worker thread
_process_queue = queue.Queue()
_enqueued_ids = set()
_worker_thread = None
_thread_lock = threading.Lock()


# ── Title parsing and clean up ──────────────────────────────────────────────

def clean_youtube_title(title: str, uploader: str) -> tuple[str, str]:
    """
    Cleans up standard YouTube video title clutter (Official Video, Lyrics, etc.)
    and parses it into a clean (artist, track_name) tuple.
    """
    cleaned = title
    junk_patterns = [
        r'\([^)]*(?:official|lyrics|video|audio|hd|hq|4k|clip)[^)]*\)',
        r'\[[^\]]*(?:official|lyrics|video|audio|hd|hq|4k|clip)[^\]]*\]',
        r'(?i)\b(?:official video|official audio|lyrics|lyric video|official music video|video|audio|hq|hd|4k)\b'
    ]
    for pattern in junk_patterns:
        cleaned = re.sub(pattern, '', cleaned, flags=re.IGNORECASE)
    
    cleaned = re.sub(r'\s+', ' ', cleaned).strip()
    
    # Try splitting by standard hyphens
    for sep in (" - ", " -", "- ", "-"):
        if sep in cleaned:
            parts = cleaned.split(sep, 1)
            artist = parts[0].strip()
            track_name = parts[1].strip()
            return artist, track_name
            
    # Fallback to uploader as artist and cleaned title as track name
    artist = uploader.replace("- Topic", "").strip() if uploader else "Unknown Artist"
    track_name = cleaned.strip()
    return artist, track_name


def sanitize_filename(name: str) -> str:
    """Creates a filesystem-safe filename."""
    name = re.sub(r'[<>:"/\\|?*]', '', name)
    name = re.sub(r'\s+', ' ', name).strip()
    return name[:150]


# ── yt-dlp downloading ────────────────────────────────────────────────────────

def _get_ytdlp_cmd():
    """Locates the yt-dlp executable in PATH or .venv/Scripts."""
    import shutil
    found = shutil.which("yt-dlp")
    if found:
        return [found]
    venv_scripts = Path(sys.executable).parent
    for name in ("yt-dlp.exe", "yt-dlp"):
        candidate = venv_scripts / name
        if candidate.exists():
            return [str(candidate)]
    raise FileNotFoundError("yt-dlp executable not found")


def download_audio(url: str, output_path: str) -> bool:
    """Downloads audio from a YouTube URL and converts it to WAV."""
    cmd = _get_ytdlp_cmd() + [
        "--extractor-args", "youtube:player_client=android",
        "-x",
        "--audio-format", "wav",
        "--audio-quality", "0",
        "-o", output_path,
        "--no-playlist",
        "--no-warnings",
        "--quiet",
        url,
    ]
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
        return result.returncode == 0 and os.path.exists(output_path)
    except Exception as e:
        print(f"[db_populator] Download error: {e}")
        return False


# ── Dense fragment extraction ──────────────────────────────────────────────────

def extract_dense_fragment(y: np.ndarray, sr: int, duration: int = 60) -> np.ndarray:
    """
    Trims down to the peak musical segment of the track.
    Uses Harmonic RMS energy to ignore noise, dialogue, and explosions in music videos.
    """
    target_samples = duration * sr
    if len(y) <= target_samples:
        return y
    
    # 1. Отделяем гармоническую (музыкальную) часть от перкуссионной и шума
    y_harmonic, _ = librosa.effects.hpss(y)
    
    # 2. Считаем энергию ТОЛЬКО по музыкальной части
    hop = sr
    rms = librosa.feature.rms(y=y_harmonic, frame_length=2048, hop_length=hop)[0]
    window_frames = duration * sr // hop
    if window_frames >= len(rms):
        return y
    
    best_start = 0
    best_energy = 0
    for i in range(len(rms) - window_frames):
        energy = np.sum(rms[i:i + window_frames])
        if energy > best_energy:
            best_energy = energy
            best_start = i
            
    start_sample = best_start * hop
    end_sample = start_sample + target_samples
    # Возвращаем ОРИГИНАЛЬНОЕ аудио (с барабанами), но по таймингам гармонической части
    return y[start_sample:end_sample]


# ── Tempo and key/chord analysis ──────────────────────────────────────────────

def extract_bpm_and_chords(y: np.ndarray, sr: int) -> tuple[float, str]:
    """Extracts BPM and chord progression/key info using librosa."""
    tempo, _ = librosa.beat.beat_track(y=y, sr=sr)
    if isinstance(tempo, np.ndarray):
        tempo = float(tempo[0]) if len(tempo) > 0 else 0.0
    bpm = round(float(tempo), 1)
    
    y_harmonic, _ = librosa.effects.hpss(y)
    chroma = librosa.feature.chroma_cqt(y=y_harmonic, sr=sr)
    chroma_mean = np.mean(chroma, axis=1)
    
    pitch_classes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
    major_profile = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
    minor_profile = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    
    best_corr = -2
    best_key = 0
    best_mode = "major"
    
    for shift in range(12):
        shifted = np.roll(chroma_mean, shift)
        corr_maj = np.corrcoef(shifted, major_profile)[0, 1]
        corr_min = np.corrcoef(shifted, minor_profile)[0, 1]
        if corr_maj > best_corr:
            best_corr = corr_maj
            best_key = shift
            best_mode = "major"
        if corr_min > best_corr:
            best_corr = corr_min
            best_key = shift
            best_mode = "minor"
            
    top_indices = np.argsort(chroma_mean)[::-1][:3]
    top_notes = [pitch_classes[i] for i in top_indices]
    chord_prog = f"{pitch_classes[best_key]}_{best_mode}.{'.'.join(top_notes)}"
    
    return bpm, chord_prog


# ── LRCLIB lyrics lookup ───────────────────────────────────────────────────────

def get_lyrics_lrclib(artist: str, title: str) -> str | None:
    """Fetches plain text lyrics from LRCLIB API."""
    try:
        resp = requests.get(
            "https://lrclib.net/api/get",
            params={"artist_name": artist, "track_name": title},
            timeout=8,
            headers={"User-Agent": "AmmyAI/1.0"}
        )
        if resp.status_code == 200:
            data = resp.json()
            text = data.get("plainLyrics") or data.get("syncedLyrics") or ""
            if text.strip():
                return text.strip()
                
        resp = requests.get(
            "https://lrclib.net/api/search",
            params={"q": f"{artist} {title}"},
            timeout=8,
            headers={"User-Agent": "AmmyAI/1.0"}
        )
        if resp.status_code == 200:
            results = resp.json()
            if results and len(results) > 0:
                text = results[0].get("plainLyrics") or results[0].get("syncedLyrics") or ""
                if text.strip():
                    return text.strip()
        return None
    except Exception as e:
        print(f"[db_populator] LRCLIB lookup failed: {e}")
        return None


# ── Registry accessor ─────────────────────────────────────────────────────────

def get_registry():
    """Lazily gets the ModelRegistry instance loaded by the server at startup."""
    from src.api.routes.analysis import _registry
    if _registry is None or _registry.resnet is None:
        from src.api.services.ai_models import ModelRegistry
        reg = ModelRegistry()
        reg.load()
        return reg
    return _registry


# ── Dynamic Queue processing worker ──────────────────────────────────────────

def _worker_loop():
    """Main worker thread loop that processes the track queue sequentially."""
    print("[db_populator] Background worker thread started successfully")
    while True:
        try:
            video_id, title, uploader = _process_queue.get()
            _process_track_item(video_id, title, uploader)
            with _thread_lock:
                _enqueued_ids.discard(video_id)
            _process_queue.task_done()
        except Exception as e:
            print(f"[db_populator] Worker loop unhandled error: {e}")


def _process_track_item(video_id: str, title: str, uploader: str):
    """Downloads and processes a single enqueued track."""
    artist, track_name = clean_youtube_title(title, uploader)
    print(f"[db_populator] Processing enqueued track: '{artist} - {track_name}' (video_id={video_id})")
    
    # Pre-verification before processing
    db = SessionLocal()
    try:
        existing = db.query(RecommendationTrack).filter(
            RecommendationTrack.youtube_id == video_id
        ).first()
        if existing:
            print(f"[db_populator] Track already in DB: '{artist} - {track_name}'")
            return
    except Exception as e:
        print(f"[db_populator] Verification check failed: {e}")
    finally:
        db.close()
        
    root = get_project_root()
    tmp_dir = root / "tmp_audio"
    tmp_dir.mkdir(exist_ok=True)
    
    safe_name = sanitize_filename(f"{artist} - {track_name}")
    wav_path = tmp_dir / f"{safe_name}.wav"
    
    # Download audio
    url = f"https://www.youtube.com/watch?v={video_id}"
    if not download_audio(url, str(wav_path)):
        print(f"[db_populator] Download failed for '{artist} - {track_name}'")
        if wav_path.exists():
            try: wav_path.unlink()
            except: pass
        return
        
    try:
        reg = get_registry()
        sr = reg.config["audio"]["sample_rate"]
        
        # Load and fragment
        y, sr_out = librosa.load(str(wav_path), sr=sr, mono=True)
        y = extract_dense_fragment(y, sr_out, duration=60)
        
        # Ensemble CNN genre classification
        genres = reg.genres
        mel_spec = librosa.feature.melspectrogram(
            y=y, sr=sr_out,
            n_mels=reg.config["features"]["n_mels"],
            n_fft=reg.config["features"]["n_fft"],
            hop_length=reg.config["features"]["hop_length"],
        )
        mel_db = librosa.power_to_db(mel_spec, ref=np.max)
        mel_norm = (mel_db - mel_db.min()) / (mel_db.max() - mel_db.min() + 1e-10)
        target_w = reg.config["spectrogram"]["width"]
        if mel_norm.shape[1] < target_w:
            mel_norm = np.pad(mel_norm, ((0, 0), (0, target_w - mel_norm.shape[1])))
        elif mel_norm.shape[1] > target_w:
            mel_norm = mel_norm[:, :target_w]
            
        spec_tensor = torch.FloatTensor(mel_norm).unsqueeze(0).unsqueeze(0).to(reg.device)
        with torch.no_grad():
            resnet_logits = reg.resnet(spec_tensor)
            resnet_probs = torch.softmax(resnet_logits, dim=1)[0].cpu().numpy()
            
        features = extract_all_features("", reg.config, y=y, sr_out=sr_out)
        feat_values = np.array([features.get(col, 0.0) for col in reg.feat_cols], dtype=np.float32)
        feat_norm = (feat_values - reg.train_mean) / reg.train_std
        feat_tensor = torch.FloatTensor(feat_norm).unsqueeze(0).to(reg.device)
        with torch.no_grad():
            mlp_logits = reg.mlp(feat_tensor)
            mlp_probs = torch.softmax(mlp_logits, dim=1)[0].cpu().numpy()
            
        combined = (resnet_probs + mlp_probs) / 2
        best_idx = int(np.argmax(combined))
        genre = genres[best_idx]
        
        # Audio analysis
        bpm, chord_prog = extract_bpm_and_chords(y, sr_out)
        
        # Lyrics and Language
        lyrics = get_lyrics_lrclib(artist, track_name)
        language = None
        if not lyrics:
            # Fallback to local Whisper transcription
            try:
                fragment_dur = reg.config["audio"]["fragment_duration"]
                y_cnn = y[: int(fragment_dur * sr_out)]
                nlp_data = reg.nlp_extractor.extract_text_and_language(
                    str(wav_path), max_duration=30, y=y_cnn, sr_in=sr_out,
                )
                lyrics = nlp_data.get("original_text") or None
                lang_raw = nlp_data.get("language")
                language = lang_raw if lang_raw not in ["unknown", "none", "", None] else None
            except Exception as whisper_err:
                print(f"[db_populator] Whisper fallback failed: {whisper_err}")
                lyrics = None

        
        # Simple heuristic if language not determined by Whisper
        if lyrics and not language:
            cyrillic_chars = len(re.findall(r'[а-яА-ЯёЁіІїЇєЄґҐ]', lyrics))
            latin_chars = len(re.findall(r'[a-zA-Z]', lyrics))
            if cyrillic_chars > 0 or latin_chars > 0:
                language = "uk" if cyrillic_chars >= latin_chars else "en"
                
        # Vibe
        vibe = None
        if lyrics and reg.vibe_extractor:
            vibe_result = reg.vibe_extractor.get_vibe(lyrics[:1500])
            if vibe_result:
                vibe = vibe_result.get("vibe_1")
                
        # Save to DB
        db = SessionLocal()
        try:
            # Final check in case of race condition
            existing = db.query(RecommendationTrack).filter(
                RecommendationTrack.youtube_id == video_id
            ).first()
            if not existing:
                new_track = RecommendationTrack(
                    name=track_name,
                    author=artist,
                    genre=genre,
                    chord_progression=chord_prog,
                    bpm=bpm,
                    vibe=vibe,
                    text=lyrics,
                    language=language,
                    url=url,
                    youtube_id=video_id,
                    source_genre="user_search",
                    source_family="user_added",
                )
                db.add(new_track)
                db.commit()
                
                print(f"[db_populator] Track successfully processed and indexed: '{artist} - {track_name}'")
            else:
                print(f"[db_populator] Track already processed: '{artist} - {track_name}'")
        except Exception as db_err:
            db.rollback()
            print(f"[db_populator] DB write failed for '{artist} - {track_name}': {db_err}")
        finally:
            db.close()
            
    except Exception as process_err:
        print(f"[db_populator] Processing error for '{artist} - {track_name}': {process_err}")
    finally:
        if wav_path.exists():
            try: wav_path.unlink()
            except: pass


# ── Public API ────────────────────────────────────────────────────────────────

def start_background_worker():
    """Starts the background worker thread if it is not already running."""
    global _worker_thread
    with _thread_lock:
        if _worker_thread is None or not _worker_thread.is_alive():
            _worker_thread = threading.Thread(target=_worker_loop, name="LunaDBPopulator", daemon=True)
            _worker_thread.start()


def enqueue_track_processing(video_id: str, title: str, uploader: str):
    """
    Checks if the track is in the DB, and if not, enqueues it
    for background download and AI feature indexing.
    """
    if not video_id:
        return
        
    with _thread_lock:
        if video_id in _enqueued_ids:
            return
        
    # Check if already processed to prevent duplicate queue items
    db = SessionLocal()
    try:
        existing = db.query(RecommendationTrack).filter(
            RecommendationTrack.youtube_id == video_id
        ).first()
        if existing:
            return
    except Exception as e:
        print(f"[db_populator] Queue check error: {e}")
    finally:
        db.close()
        
    with _thread_lock:
        if video_id in _enqueued_ids:
            return
        _enqueued_ids.add(video_id)
        
    print(f"[db_populator] Enqueuing search track for DB index: video_id={video_id}, title={title}")
    _process_queue.put((video_id, title, uploader))
    
    # Guarantee worker is active
    start_background_worker()
