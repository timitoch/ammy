"""
╔══════════════════════════════════════════════════════════════════════╗
║  Evaluate Full Ensemble (ResNet + MLP) from Database Predictions   ║
║  Bachelor Thesis: Intelligent Music Recommendation System          ║
╚══════════════════════════════════════════════════════════════════════╝
"""

import sys
import numpy as np
from pathlib import Path
from collections import Counter

sys.path.insert(0, str(Path(__file__).resolve().parent))
from src.api.database import SessionLocal
from src.api.models import RecommendationTrack

def evaluate_from_db():
    print()
    print("=" * 70)
    print("  EVALUATION OF FULL ENSEMBLE (ResNet + MLP)")
    print("  Production Database Analysis (All 5410 Tracks)")
    print("=" * 70)
    print()

    db = SessionLocal()
    # Берем только треки из датасета
    tracks = db.query(RecommendationTrack).filter(
        RecommendationTrack.source_genre != 'user_search',
        RecommendationTrack.source_family != 'user_added'
    ).all()
    db.close()

    if not tracks:
        print("  No dataset tracks found in database.")
        return

    # Считаем финальные метрики
    total = len(tracks)
    correct = 0

    genres_stats = {}
    confusion = Counter()

    for t in tracks:
        true_g = t.source_genre
        pred_g = t.genre
        
        if true_g not in genres_stats:
            genres_stats[true_g] = {"total": 0, "correct": 0}
            
        genres_stats[true_g]["total"] += 1
        if true_g == pred_g:
            genres_stats[true_g]["correct"] += 1
            correct += 1
        else:
            confusion[(true_g, pred_g)] += 1

    accuracy = (correct / total) * 100

    # Вывод
    print(f"  Total analyzed tracks (DB Subset): {total}")
    print(f"  Data Source: PostgreSQL (RecommendationTrack)")
    print(f"  Models Evaluated: ResNet (Spectrograms) + MLP (Features)")
    print()

    print("=" * 70)
    print("  PER-GENRE ACCURACY")
    print("=" * 70)
    print()
    print(f"  {'Genre':<25} {'Correct':>8} {'Total':>8} {'Accuracy':>10}")
    print(f"  {'-'*25} {'-'*8} {'-'*8} {'-'*10}")

    sorted_genres = sorted(genres_stats.keys())
    for g in sorted_genres:
        c = genres_stats[g]["correct"]
        t = genres_stats[g]["total"]
        acc = (c / t * 100) if t > 0 else 0
        print(f"  {g:<25} {c:>8} {t:>8} {acc:>9.1f}%")

    print(f"  {'-'*25} {'-'*8} {'-'*8} {'-'*10}")
    print(f"  {'OVERALL':<25} {correct:>8} {total:>8} {accuracy:>9.1f}%")
    print()

    print("  +----------------------------------------------------------+")
    print(f"  |  FULL ENSEMBLE ACCURACY:       {accuracy:>6.1f}%                 |")
    print(f"  |  Evaluated Samples:            {total:<23} |")
    print(f"  |  Inference Source:             PostgreSQL DB           |")
    print("  +----------------------------------------------------------+")
    print()

    print("  Most Common Misclassifications:")
    print(f"  {'True Genre':<22} -> {'Predicted As':<22} {'Count':>6}")
    print(f"  {'-'*22}   {'-'*22} {'-'*6}")
    for (true_g, pred_g), count in confusion.most_common(10):
        print(f"  {true_g:<22} -> {pred_g:<22} {count:>6}")

    print()


if __name__ == "__main__":
    evaluate_from_db()
