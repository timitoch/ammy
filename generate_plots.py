import sys
import os
from pathlib import Path
import matplotlib.pyplot as plt
import seaborn as sns
import pandas as pd
from sklearn.metrics import confusion_matrix
import numpy as np

# Додаємо корінь проєкту в sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from src.api.database import SessionLocal
from src.api.models import RecommendationTrack

def generate_plots():
    print("Connecting to database...")
    db = SessionLocal()
    tracks = db.query(RecommendationTrack).filter(
        RecommendationTrack.source_genre != 'user_search',
        RecommendationTrack.source_family != 'user_added'
    ).all()
    db.close()

    if not tracks:
        print("Database is empty or no dataset tracks found.")
        return

    print(f"Loaded {len(tracks)} tracks from database.")
    true_labels = [t.source_genre for t in tracks]
    pred_labels = [t.genre for t in tracks]

    # Create results dir
    results_dir = Path(__file__).resolve().parent / "results"
    results_dir.mkdir(exist_ok=True)

    # 1. Accuracy by genre (Bar Chart)
    print("Generating Accuracy by Genre plot...")
    genre_stats = []
    unique_genres = sorted(list(set(true_labels)))
    for g in unique_genres:
        total = sum(1 for t in true_labels if t == g)
        correct = sum(1 for t, p in zip(true_labels, pred_labels) if t == g and p == g)
        acc = (correct / total * 100) if total > 0 else 0
        genre_stats.append((g, acc, total))

    # Sort by accuracy descending
    genre_stats.sort(key=lambda x: x[1], reverse=True)
    genres_sorted = [x[0] for x in genre_stats]
    acc_sorted = [x[1] for x in genre_stats]

    plt.figure(figsize=(14, 16))
    # We use a custom color map
    sns.barplot(x=acc_sorted, y=genres_sorted, hue=genres_sorted, palette="viridis", legend=False)
    plt.title("Точність класифікації ансамблю за жанрами", fontsize=24, pad=20)
    plt.xlabel("Точність (%)", fontsize=18, labelpad=15)
    plt.ylabel("Жанр", fontsize=18, labelpad=15)
    plt.xlim(0, 110) # increase xlim slightly to make room for text labels
    plt.xticks(fontsize=14)
    plt.yticks(fontsize=14)
    
    # Add percentage labels on the bars
    for i, v in enumerate(acc_sorted):
        plt.text(v + 1, i, f"{v:.1f}%", color='black', va='center', fontsize=14, fontweight='bold')

    plt.grid(axis='x', linestyle='--', alpha=0.7)
    plt.tight_layout()
    plt.savefig(results_dir / "accuracy_by_genre.png", dpi=300, bbox_inches='tight')
    plt.close()
    print(f"Saved: {results_dir / 'accuracy_by_genre.png'}")

    # 2. Confusion Matrix
    print("Generating Confusion Matrix plot...")
    cm = confusion_matrix(true_labels, pred_labels, labels=unique_genres)
    # Normalize by row (true label) to get percentages
    cm_norm = cm.astype('float') / cm.sum(axis=1)[:, np.newaxis]
    cm_norm = np.nan_to_num(cm_norm)

    plt.figure(figsize=(18, 16))
    # We use a custom color map and annot=False because 36x36 with numbers is too cluttered
    sns.heatmap(cm_norm, annot=False, cmap="YlGnBu", xticklabels=unique_genres, yticklabels=unique_genres, linewidths=.5)
    plt.title("Матриця помилок ансамблю нейронних мереж", fontsize=20, pad=20)
    plt.xlabel("Передбачений жанр", fontsize=16)
    plt.ylabel("Справжній жанр", fontsize=16)
    plt.xticks(rotation=90, fontsize=10)
    plt.yticks(rotation=0, fontsize=10)
    plt.tight_layout()
    plt.savefig(results_dir / "confusion_matrix.png", dpi=300, bbox_inches='tight')
    plt.close()
    print(f"Saved: {results_dir / 'confusion_matrix.png'}")
    
    overall_acc = sum(acc_sorted) / len(acc_sorted) if acc_sorted else 0
    print(f"Done! Overall average accuracy: {overall_acc:.1f}%")

if __name__ == "__main__":
    generate_plots()
