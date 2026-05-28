"""
Скрипт заповнення БД рекомендацій.

Читає TXT файли з AmmyData/, для кожного треку:
1. Шукає та завантажує з YouTube
2. Вирізає 60 сек найнасиченішого фрагменту
3. Класифікує жанр через ResNet + MLP
4. Визначає BPM та акорди через librosa
5. Отримує текст через LRCLIB
6. Визначає вайб через NLP
7. Записує в PostgreSQL
8. Видаляє аудіофайл

Використання:
    python populate_db.py
    python populate_db.py --file "Luna Pop Dataset.txt"
    python populate_db.py --limit 10
"""

import sys
import os
import re
import json
import time
import argparse
import subprocess
import warnings
import tempfile
from pathlib import Path
from datetime import datetime

import numpy as np
import librosa
import torch
import requests

warnings.filterwarnings("ignore")

# Project imports
sys.path.insert(0, str(Path(__file__).resolve().parent))

from src.api.database import engine, SessionLocal, Base
from src.api.models import RecommendationTrack
from src.utils.config import load_config, get_project_root
from src.features.extractor import extract_all_features
from src.models.cnn_model import MusicResNet, MusicMLP
from src.features.vibe_extractor import VibeExtractor


# ═══════════════════════════════════════════════════════════════════════════════
# 1. ПАРСИНГ ДАТАСЕТУ
# ═══════════════════════════════════════════════════════════════════════════════

def parse_dataset_file(filepath: str) -> list[dict]:
    """
    Парсить TXT файл датасету.
    
    Формат:
        ================================
        🎤 HIP-HOP FAMILY      ← рід (family)
        oldschool_hiphop        ← піджанр
        1. Wu-Tang Clan - C.R.E.A.M.
        ...
        150. Craig Mack - ...
        trap                    ← наступний піджанр
        1. Travis Scott - ...
    
    Returns:
        Список словників {name, author, source_genre, source_family}
    """
    tracks = []
    family = ""
    current_subgenre = ""
    
    with open(filepath, "r", encoding="utf-8") as f:
        lines = f.readlines()
    
    # Список всіх можливих піджанрів з config.yaml
    config = load_config()
    valid_genres = set(config["dataset"]["genres"])
    
    for line in lines:
        line = line.strip()
        if not line:
            continue
        
        # Рядок-розділювач
        if line.startswith("==="):
            continue
        
        # Рядок "Теги:" або "Лінк:" — пропускаємо
        if line.startswith("Теги:") or line.startswith("Лінк:"):
            continue
        
        # Рядок з emoji + "FAMILY" — це рід музики
        if "FAMILY" in line.upper():
            # Витягуємо назву без emoji
            family = re.sub(r'[^\w\s&-]', '', line).strip()
            continue
        
        # Якщо рядок = один з валідних піджанрів — це підрозділ
        if line.lower().replace(" ", "_") in valid_genres or line in valid_genres:
            current_subgenre = line if line in valid_genres else line.lower().replace(" ", "_")
            continue
        
        # Рядок формату "1. Author - Title" або "   1. Author - Title"
        match = re.match(r'^\s*\d+\.\s+(.+?)\s*-\s+(.+)$', line)
        if match and current_subgenre:
            author = match.group(1).strip()
            name = match.group(2).strip()
            tracks.append({
                "name": name,
                "author": author,
                "source_genre": current_subgenre,
                "source_family": family,
            })
    
    return tracks


def parse_all_datasets(data_dir: str) -> list[dict]:
    """Парсить всі TXT файли з директорії."""
    all_tracks = []
    data_path = Path(data_dir)
    
    for txt_file in sorted(data_path.glob("*.txt")):
        print(f"📂 Парсинг {txt_file.name}...")
        tracks = parse_dataset_file(str(txt_file))
        print(f"   Знайдено {len(tracks)} треків")
        all_tracks.extend(tracks)
    
    print(f"\n📊 Загалом треків у датасеті: {len(all_tracks)}")
    return all_tracks


# ═══════════════════════════════════════════════════════════════════════════════
# 2. YOUTUBE: ПОШУК + ЗАВАНТАЖЕННЯ
# ═══════════════════════════════════════════════════════════════════════════════

def _get_ytdlp_cmd():
    """Знаходить yt-dlp: спочатку шукає exe у venv, потім через python -m."""
    # Спробувати знайти yt-dlp.exe поруч з python.exe
    venv_scripts = Path(sys.executable).parent
    ytdlp_exe = venv_scripts / "yt-dlp.exe"
    if ytdlp_exe.exists():
        return [str(ytdlp_exe)]
    # Фолбек: через python -m
    return [sys.executable, "-m", "yt_dlp"]


def sanitize_filename(name: str) -> str:
    """Створює безпечне ім'я файлу."""
    name = re.sub(r'[<>:"/\\|?*]', '', name)
    name = re.sub(r'\s+', ' ', name).strip()
    return name[:200]


def search_youtube(query: str) -> dict | None:
    """
    Шукає відео на YouTube через yt-dlp.
    Повертає {url, youtube_id, title, uploader} або None.
    """
    cmd = _get_ytdlp_cmd() + [
        "--extractor-args", "youtube:player_client=android",
        f"ytsearch1:{query}",
        "--dump-json",
        "--no-download",
        "--quiet",
        "--no-warnings",
    ]
    
    try:
        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=30,
        )
        
        if result.returncode != 0 or not result.stdout.strip():
            return None
        
        data = json.loads(result.stdout)
        return {
            "url": data.get("webpage_url", f"https://www.youtube.com/watch?v={data['id']}"),
            "youtube_id": data["id"],
            "title": data.get("title", ""),
            "uploader": data.get("uploader", data.get("channel", "")),
        }
    except Exception as e:
        print(f"   ⚠️ Помилка пошуку YouTube: {e}")
        return None


def download_audio(search_query: str, output_path: str) -> bool:
    """Завантажує аудіо з YouTube у WAV формат. Використовує перевірений підхід."""
    cmd = _get_ytdlp_cmd() + [
        "--extractor-args", "youtube:player_client=android",
        "-x",
        "--audio-format", "wav",
        "--audio-quality", "0",
        "-o", output_path,
        "--no-playlist",
        "--no-warnings",
        "--quiet",
        search_query,
    ]
    
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
        if result.returncode == 0 and os.path.exists(output_path):
            return True
        
        # Retry з "official audio"
        if "ytsearch1:" in search_query:
            retry_query = search_query + " official audio"
            cmd[-1] = retry_query
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
            return result.returncode == 0 and os.path.exists(output_path)
        
        return False
    except subprocess.TimeoutExpired:
        return False
    except Exception as e:
        print(f"   ⚠️ Помилка завантаження: {e}")
        return False


# ═══════════════════════════════════════════════════════════════════════════════
# 3. АУДІО ОБРОБКА: 60 СЕК НАЙНАСИЧЕНІШОГО ФРАГМЕНТУ
# ═══════════════════════════════════════════════════════════════════════════════

def extract_dense_fragment(y: np.ndarray, sr: int, duration: int = 60) -> np.ndarray:
    """
    Знаходить та вирізає найнасиченіший фрагмент заданої тривалості.
    Використовує RMS енергію як міру насиченості.
    """
    target_samples = duration * sr
    
    if len(y) <= target_samples:
        return y
    
    # Обчислюємо RMS енергію для кожного можливого вікна
    hop = sr  # крок = 1 секунда
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=hop)[0]
    
    # Ширина вікна в фреймах RMS
    window_frames = duration * sr // hop
    if window_frames >= len(rms):
        return y
    
    # Знаходимо вікно з максимальною сумарною енергією
    best_start = 0
    best_energy = 0
    
    for i in range(len(rms) - window_frames):
        energy = np.sum(rms[i:i + window_frames])
        if energy > best_energy:
            best_energy = energy
            best_start = i
    
    # Конвертуємо назад у семпли
    start_sample = best_start * hop
    end_sample = start_sample + target_samples
    
    return y[start_sample:end_sample]


# ═══════════════════════════════════════════════════════════════════════════════
# 4. AI КЛАСИФІКАЦІЯ ЖАНРУ
# ═══════════════════════════════════════════════════════════════════════════════

def load_ai_models(config: dict, device: torch.device):
    """Завантажує навчені моделі ResNet та MLP."""
    root = get_project_root()
    genres = config["dataset"]["genres"]
    num_genres = len(genres)
    
    # ResNet
    resnet = MusicResNet(n_classes=num_genres).to(device)
    resnet_path = root / "models" / "best_resnet.pth"
    resnet.load_state_dict(torch.load(str(resnet_path), map_location=device))
    resnet.eval()
    
    # MLP
    # Визначаємо кількість features з parquet
    import pandas as pd
    feat_path = root / config["paths"]["features"]
    df = pd.read_parquet(feat_path)
    id_cols = ["track_id", "genre", "filepath", "duration"]
    feature_cols = [c for c in df.columns if c not in id_cols]
    num_features = len(feature_cols)
    
    mlp = MusicMLP(n_features=num_features, n_classes=num_genres, embedding_dim=256).to(device)
    mlp_path = root / "models" / "best_mlp.pth"
    mlp.load_state_dict(torch.load(str(mlp_path), map_location=device))
    mlp.eval()
    
    # Статистика для нормалізації MLP
    mlp_mean = df[feature_cols].mean().values.astype(np.float32)
    mlp_std = df[feature_cols].std().values.astype(np.float32)
    mlp_std[mlp_std == 0] = 1.0
    
    return resnet, mlp, mlp_mean, mlp_std, feature_cols


def classify_genre(
    y: np.ndarray, sr: int, config: dict,
    resnet, mlp, mlp_mean, mlp_std, feature_cols,
    device: torch.device
) -> str:
    """Класифікує жанр треку через ResNet + MLP. Повертає жанр з найвищим %."""
    genres = config["dataset"]["genres"]
    
    # --- ResNet (через мел-спектрограму) ---
    mel_spec = librosa.feature.melspectrogram(
        y=y, sr=sr,
        n_mels=config["features"]["n_mels"],
        n_fft=config["features"]["n_fft"],
        hop_length=config["features"]["hop_length"],
    )
    mel_db = librosa.power_to_db(mel_spec, ref=np.max)
    mel_norm = (mel_db - mel_db.min()) / (mel_db.max() - mel_db.min() + 1e-10)
    
    # Resize до фіксованих розмірів
    target_w = config["spectrogram"]["width"]
    if mel_norm.shape[1] < target_w:
        mel_norm = np.pad(mel_norm, ((0, 0), (0, target_w - mel_norm.shape[1])))
    elif mel_norm.shape[1] > target_w:
        mel_norm = mel_norm[:, :target_w]
    
    spec_tensor = torch.FloatTensor(mel_norm).unsqueeze(0).unsqueeze(0).to(device)
    
    with torch.no_grad():
        resnet_logits = resnet(spec_tensor)
        resnet_probs = torch.softmax(resnet_logits, dim=1)[0].cpu().numpy()
    
    # --- MLP (через числові features) ---
    features = extract_all_features("", config, y=y, sr_out=sr)
    feat_values = np.array([features.get(col, 0.0) for col in feature_cols], dtype=np.float32)
    feat_norm = (feat_values - mlp_mean) / mlp_std
    feat_tensor = torch.FloatTensor(feat_norm).unsqueeze(0).to(device)
    
    with torch.no_grad():
        mlp_logits = mlp(feat_tensor)
        mlp_probs = torch.softmax(mlp_logits, dim=1)[0].cpu().numpy()
    
    # Ensemble: середнє двох моделей
    combined = (resnet_probs + mlp_probs) / 2
    best_idx = int(np.argmax(combined))
    
    return genres[best_idx]


# ═══════════════════════════════════════════════════════════════════════════════
# 5. LIBROSA: BPM + АКОРДИ
# ═══════════════════════════════════════════════════════════════════════════════

def extract_bpm_and_chords(y: np.ndarray, sr: int) -> tuple[float, str]:
    """Витягує BPM та акордову прогресію через librosa."""
    
    # BPM
    tempo, _ = librosa.beat.beat_track(y=y, sr=sr)
    if isinstance(tempo, np.ndarray):
        tempo = float(tempo[0]) if len(tempo) > 0 else 0.0
    bpm = round(float(tempo), 1)
    
    # Тональність через chroma
    y_harmonic, _ = librosa.effects.hpss(y)
    chroma = librosa.feature.chroma_cqt(y=y_harmonic, sr=sr)
    chroma_mean = np.mean(chroma, axis=1)
    
    pitch_classes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
    
    # Визначення тональності (Krumhansl-Kessler)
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
    
    # Топ-3 акорди по середній chroma енергії
    top_indices = np.argsort(chroma_mean)[::-1][:3]
    top_notes = [pitch_classes[i] for i in top_indices]
    
    chord_prog = f"{pitch_classes[best_key]}_{best_mode}.{'.'.join(top_notes)}"
    
    return bpm, chord_prog


# ═══════════════════════════════════════════════════════════════════════════════
# 6. LRCLIB: ТЕКСТ ПІСНІ
# ═══════════════════════════════════════════════════════════════════════════════

def get_lyrics_lrclib(artist: str, title: str) -> str | None:
    """Отримує текст пісні з LRCLIB API."""
    try:
        # Спочатку пряме співпадіння
        resp = requests.get(
            "https://lrclib.net/api/get",
            params={"artist_name": artist, "track_name": title},
            timeout=10,
            headers={"User-Agent": "AmmyAI/1.0"}
        )
        if resp.status_code == 200:
            data = resp.json()
            text = data.get("plainLyrics") or data.get("syncedLyrics") or ""
            if text.strip():
                return text.strip()
        
        # Фолбек: пошук
        resp = requests.get(
            "https://lrclib.net/api/search",
            params={"q": f"{artist} {title}"},
            timeout=10,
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
        print(f"   ⚠️ LRCLIB помилка: {e}")
        return None


# ═══════════════════════════════════════════════════════════════════════════════
# 7. ГОЛОВНИЙ ПАЙПЛАЙН
# ═══════════════════════════════════════════════════════════════════════════════

def process_single_track(
    track: dict,
    db,
    config: dict,
    resnet, mlp, mlp_mean, mlp_std, feature_cols,
    vibe_extractor,
    device: torch.device,
    tmp_dir: str,
) -> bool:
    """
    Обробляє один трек: пошук → завантаження → AI → librosa → NLP → БД → очищення.
    Повертає True якщо успішно.
    """
    name = track["name"]
    author = track["author"]
    query = f"{author} - {name}"
    
    # Перевіряємо чи вже в БД
    try:
        existing = db.query(RecommendationTrack).filter(
            RecommendationTrack.name == name,
            RecommendationTrack.author == author,
            RecommendationTrack.source_genre == track["source_genre"],
        ).first()
        if existing:
            print(f"   ⏭️ Вже в БД: {query}")
            return True
    except Exception:
        db.rollback()
    
    print(f"\n🎵 Обробка: {query}")
    
    # Крок 2: Пошук на YouTube
    print(f"   🔍 Пошук на YouTube...")
    yt_info = search_youtube(query)
    if not yt_info:
        print(f"   ❌ Не знайдено на YouTube")
        return False
    
    youtube_id = yt_info["youtube_id"]
    
    # Перевірка дедуплікації по youtube_id
    try:
        existing_yt = db.query(RecommendationTrack).filter(
            RecommendationTrack.youtube_id == youtube_id
        ).first()
        if existing_yt:
            print(f"   ⏭️ YouTube ID вже в БД: {youtube_id}")
            return True
    except Exception:
        db.rollback()
    
    # Крок 3: Завантаження аудіо (використовуємо ytsearch1: як у робочому скрипті)
    safe_name = sanitize_filename(query)
    wav_path = os.path.join(tmp_dir, f"{safe_name}.wav")
    print(f"   ⬇️ Завантаження аудіо...")
    
    search_query = f"ytsearch1:{query}"
    if not download_audio(search_query, wav_path):
        print(f"   ❌ Не вдалося завантажити")
        # Очищення часткових файлів
        if os.path.exists(wav_path):
            try: os.remove(wav_path)
            except: pass
        return False
    
    try:
        # Крок 4: Завантаження та вирізання 60 сек
        print(f"   🔊 Обробка аудіо (60 сек фрагмент)...")
        sr = config["audio"]["sample_rate"]
        y, sr_out = librosa.load(wav_path, sr=sr, mono=True)
        y = extract_dense_fragment(y, sr_out, duration=60)
        
        # Крок 5: AI класифікація жанру
        print(f"   🤖 AI класифікація жанру...")
        genre = classify_genre(
            y, sr_out, config,
            resnet, mlp, mlp_mean, mlp_std, feature_cols,
            device
        )
        print(f"   → Жанр: {genre}")
        
        # Крок 6: Librosa аналіз
        print(f"   🎼 BPM + акорди...")
        bpm, chord_prog = extract_bpm_and_chords(y, sr_out)
        print(f"   → BPM: {bpm}, Акорди: {chord_prog}")
        
        # Крок 7: Текст пісні
        print(f"   📝 Пошук тексту (LRCLIB)...")
        lyrics = get_lyrics_lrclib(author, name)
        if lyrics:
            print(f"   → Текст знайдено ({len(lyrics)} символів)")
        else:
            print(f"   → Текст не знайдено")
        
        # Крок 8: Визначення вайбу
        vibe = None
        if lyrics and vibe_extractor:
            print(f"   🎭 NLP аналіз вайбу...")
            vibe_result = vibe_extractor.get_vibe(lyrics[:1500])  # Обмежуємо довжину
            if vibe_result:
                vibe = vibe_result["vibe_1"]
                print(f"   → Вайб: {vibe}")
        
        # Крок 9: Запис у БД
        print(f"   💾 Запис у базу даних...")
        new_track = RecommendationTrack(
            name=name,
            author=author,
            genre=genre,
            chord_progression=chord_prog,
            bpm=bpm,
            vibe=vibe or "unknown",
            text=lyrics,
            url=yt_info["url"],
            youtube_id=youtube_id,
            source_genre=track["source_genre"],
            source_family=track["source_family"],
        )
        db.add(new_track)
        db.commit()
        print(f"   ✅ Успішно збережено!")
        return True
        
    except Exception as e:
        print(f"   ❌ Помилка обробки: {e}")
        db.rollback()
        return False
    finally:
        # Крок 10: Видалення аудіофайлу
        if os.path.exists(wav_path):
            os.remove(wav_path)
            print(f"   🗑️ Аудіофайл видалено")


# ═══════════════════════════════════════════════════════════════════════════════
# 8. MAIN
# ═══════════════════════════════════════════════════════════════════════════════

def main():
    parser = argparse.ArgumentParser(description="Заповнення БД рекомендацій")
    parser.add_argument("--file", type=str, help="Обробити тільки один TXT файл")
    parser.add_argument("--limit", type=int, default=0, help="Обмежити кількість треків")
    parser.add_argument("--skip", type=int, default=0, help="Пропустити перших N треків")
    args = parser.parse_args()
    
    print("=" * 60)
    print("  🎵 Ammy AI — Заповнення БД рекомендацій")
    print("=" * 60)
    
    # Ініціалізація БД
    print("\n📦 Ініціалізація бази даних...")
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    
    # Підрахунок вже наявних записів
    existing_count = db.query(RecommendationTrack).count()
    print(f"   Вже в БД: {existing_count} треків")
    
    # Завантаження конфігурації
    config = load_config()
    root = get_project_root()
    data_dir = root / "AmmyData"
    
    # Парсинг датасету
    print("\n📂 Парсинг датасету...")
    if args.file:
        all_tracks = parse_dataset_file(str(data_dir / args.file))
    else:
        all_tracks = parse_all_datasets(str(data_dir))
    
    # Пропуск та обмеження
    if args.skip > 0:
        all_tracks = all_tracks[args.skip:]
    if args.limit > 0:
        all_tracks = all_tracks[:args.limit]
    
    print(f"   До обробки: {len(all_tracks)} треків")
    
    # Завантаження AI моделей
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"\n🤖 Завантаження AI моделей ({device})...")
    
    resnet, mlp, mlp_mean, mlp_std, feature_cols = load_ai_models(config, device)
    print("   ✅ ResNet + MLP завантажено")
    
    print("🎭 Завантаження NLP Vibe Engine...")
    vibe_ext = VibeExtractor(device=str(device))
    print("   ✅ VibeExtractor завантажено")
    
    # Тимчасова папка для аудіо
    tmp_dir = str(root / "tmp_audio")
    os.makedirs(tmp_dir, exist_ok=True)
    
    # Обробка треків
    print("\n" + "=" * 60)
    print(f"  🚀 Початок обробки ({len(all_tracks)} треків)")
    print("=" * 60)
    
    success = 0
    failed = 0
    skipped = 0
    start_time = time.time()
    
    for i, track in enumerate(all_tracks):
        print(f"\n{'─' * 50}")
        print(f"  [{i+1}/{len(all_tracks)}] {track['author']} - {track['name']}")
        print(f"  Піджанр: {track['source_genre']} | Рід: {track['source_family']}")
        
        result = process_single_track(
            track, db, config,
            resnet, mlp, mlp_mean, mlp_std, feature_cols,
            vibe_ext, device, tmp_dir,
        )
        
        if result:
            success += 1
        else:
            failed += 1
        
        # Прогрес
        elapsed = time.time() - start_time
        avg_time = elapsed / (i + 1)
        remaining = avg_time * (len(all_tracks) - i - 1)
        
        total_in_db = db.query(RecommendationTrack).count()
        print(f"\n  📊 Прогрес: {success} ✅ | {failed} ❌ | Всього в БД: {total_in_db}")
        print(f"  ⏱️ Середній час: {avg_time:.1f} сек/трек | Залишилось: {remaining/60:.0f} хв")
    
    # Підсумок
    elapsed = time.time() - start_time
    print("\n" + "=" * 60)
    print(f"  ✅ ЗАВЕРШЕНО!")
    print(f"  Успішно: {success}")
    print(f"  Помилки: {failed}")
    print(f"  Загальний час: {elapsed/3600:.1f} годин")
    print(f"  Всього в БД: {db.query(RecommendationTrack).count()}")
    print("=" * 60)
    
    db.close()
    
    # Очищення тимчасової папки
    if os.path.exists(tmp_dir):
        import shutil
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
