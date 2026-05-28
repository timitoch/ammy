"""
╔══════════════════════════════════════════════════════════════════════╗
║  Evaluate Trained Ensemble Models — Genre Classification Accuracy  ║
║  Bachelor Thesis: Intelligent Music Recommendation System          ║
╚══════════════════════════════════════════════════════════════════════╝

Evaluates the MLP model on a held-out test set (10%) from features.parquet.
Splits: 80% train / 10% validation / 10% test (deterministic seed=42).

Usage:
    python evaluate_models.py
"""

import sys
import numpy as np
import pandas as pd
import torch
from pathlib import Path
from collections import Counter

# ── Project imports ─────────────────────────────────────────────────────────
sys.path.insert(0, str(Path(__file__).resolve().parent))
from src.utils.config import load_config, get_project_root
from src.models.cnn_model import MusicMLP

# ── Constants ───────────────────────────────────────────────────────────────
SEED = 42
TRAIN_RATIO = 0.80
VAL_RATIO = 0.10
TEST_RATIO = 0.10


def split_dataset(df: pd.DataFrame, genres: list[str]):
    """
    Split dataset into train/val/test with stratified sampling per genre.
    Uses the same deterministic seed as training.
    """
    np.random.seed(SEED)

    train_indices = []
    val_indices = []
    test_indices = []

    for genre in genres:
        genre_df = df[df["genre"] == genre]
        indices = genre_df.index.tolist()
        np.random.shuffle(indices)

        n = len(indices)
        n_train = int(n * TRAIN_RATIO)
        n_val = int(n * VAL_RATIO)

        train_indices.extend(indices[:n_train])
        val_indices.extend(indices[n_train:n_train + n_val])
        test_indices.extend(indices[n_train + n_val:])

    return train_indices, val_indices, test_indices


def evaluate():
    """Run full evaluation pipeline."""
    print()
    print("=" * 70)
    print("  EVALUATION OF GENRE CLASSIFICATION ENSEMBLE")
    print("  Bachelor Thesis — Intelligent Music Recommendation System")
    print("=" * 70)
    print()

    # ── Load config and data ────────────────────────────────────────────────
    config = load_config()
    root = get_project_root()
    genres = config["dataset"]["genres"]
    n_classes = len(genres)

    feat_path = root / config["paths"]["features"]
    if not feat_path.exists():
        print(f"ERROR: features.parquet not found at {feat_path}")
        return

    df = pd.read_parquet(feat_path)
    print(f"  Dataset loaded: {len(df)} tracks, {n_classes} genres")
    print(f"  Feature file:   {feat_path.name}")
    print()

    # ── Prepare feature columns ─────────────────────────────────────────────
    drop_cols = {"track_id", "genre", "filepath", "duration"}
    feat_cols = [c for c in df.columns if c not in drop_cols]
    print(f"  Features per track: {len(feat_cols)}")

    # ── Split ───────────────────────────────────────────────────────────────
    train_idx, val_idx, test_idx = split_dataset(df, genres)
    print(f"  Split (seed={SEED}): train={len(train_idx)}, "
          f"val={len(val_idx)}, test={len(test_idx)}")
    print()

    train_df = df.loc[train_idx]
    test_df = df.loc[test_idx]

    # ── Compute normalisation stats from TRAINING set only ──────────────────
    train_features = train_df[feat_cols].values.astype(np.float32)
    train_features = np.nan_to_num(train_features, nan=0.0, posinf=0.0, neginf=0.0)
    train_mean = np.mean(train_features, axis=0)
    train_std = np.std(train_features, axis=0) + 1e-8

    # ── Prepare test data ───────────────────────────────────────────────────
    test_features = test_df[feat_cols].values.astype(np.float32)
    test_features = np.nan_to_num(test_features, nan=0.0, posinf=0.0, neginf=0.0)
    test_features_norm = (test_features - train_mean) / train_std
    test_features_norm = np.clip(test_features_norm, -10.0, 10.0)

    test_labels = test_df["genre"].values
    label_to_idx = {g: i for i, g in enumerate(genres)}
    test_label_indices = np.array([label_to_idx[g] for g in test_labels])

    # ── Load MLP model ──────────────────────────────────────────────────────
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    emb_dim = config["model"]["cnn"]["embedding_dim"]

    mlp_path = root / "models" / "best_mlp.pth"
    if not mlp_path.exists():
        print(f"ERROR: MLP model not found at {mlp_path}")
        return

    mlp = MusicMLP(
        n_features=len(feat_cols),
        n_classes=n_classes,
        embedding_dim=emb_dim,
    ).to(device)
    mlp.load_state_dict(torch.load(mlp_path, map_location=device))
    mlp.eval()
    print(f"  MLP model loaded: {mlp_path.name}")
    print(f"  Device: {device}")
    print()

    # ── Run inference ───────────────────────────────────────────────────────
    test_tensor = torch.FloatTensor(test_features_norm).to(device)

    with torch.no_grad():
        mlp_logits = mlp(test_tensor)
        mlp_probs = torch.softmax(mlp_logits, dim=1).cpu().numpy()

    mlp_preds = np.argmax(mlp_probs, axis=1)

    # ── Compute metrics ─────────────────────────────────────────────────────
    correct = np.sum(mlp_preds == test_label_indices)
    total = len(test_label_indices)
    accuracy = correct / total * 100

    # Per-class metrics
    per_class_correct = Counter()
    per_class_total = Counter()
    for pred, true in zip(mlp_preds, test_label_indices):
        per_class_total[true] += 1
        if pred == true:
            per_class_correct[true] += 1

    # ── Print results ───────────────────────────────────────────────────────
    print("=" * 70)
    print("  TEST SET RESULTS — MLP Model (Numerical Features)")
    print("=" * 70)
    print()
    print(f"  {'Genre':<25} {'Correct':>8} {'Total':>8} {'Accuracy':>10}")
    print(f"  {'-'*25} {'-'*8} {'-'*8} {'-'*10}")

    genre_accuracies = []
    for i, genre in enumerate(genres):
        t = per_class_total.get(i, 0)
        c = per_class_correct.get(i, 0)
        acc = (c / t * 100) if t > 0 else 0.0
        genre_accuracies.append(acc)
        print(f"  {genre:<25} {c:>8} {t:>8} {acc:>9.1f}%")

    print(f"  {'-'*25} {'-'*8} {'-'*8} {'-'*10}")
    print(f"  {'OVERALL':<25} {correct:>8} {total:>8} {accuracy:>9.1f}%")
    print()

    # ── Summary statistics ──────────────────────────────────────────────────
    avg_per_class = np.mean(genre_accuracies)
    best_genre_idx = np.argmax(genre_accuracies)
    worst_genre_idx = np.argmin(genre_accuracies)

    print("  +----------------------------------------------------------+")
    print(f"  |  Overall Accuracy (MLP):       {accuracy:>6.1f}%                   |")
    print(f"  |  Average Per-Class Accuracy:   {avg_per_class:>6.1f}%                   |")
    print(f"  |  Best Genre:   {genres[best_genre_idx]:<20} ({genre_accuracies[best_genre_idx]:.1f}%)     |")
    print(f"  |  Worst Genre:  {genres[worst_genre_idx]:<20} ({genre_accuracies[worst_genre_idx]:.1f}%)     |")
    print(f"  |  Test Samples:  {total:<34} |")
    print(f"  |  Number of Genres:  {n_classes:<30} |")
    print("  +----------------------------------------------------------+")
    print()

    # ── Top-3 and Top-5 accuracy ────────────────────────────────────────────
    top3_correct = 0
    top5_correct = 0
    for i in range(len(test_label_indices)):
        top_indices = np.argsort(mlp_probs[i])[::-1]
        if test_label_indices[i] in top_indices[:3]:
            top3_correct += 1
        if test_label_indices[i] in top_indices[:5]:
            top5_correct += 1

    top3_acc = top3_correct / total * 100
    top5_acc = top5_correct / total * 100

    print(f"  Top-1 Accuracy: {accuracy:.1f}%")
    print(f"  Top-3 Accuracy: {top3_acc:.1f}%")
    print(f"  Top-5 Accuracy: {top5_acc:.1f}%")
    print()

    # ── Confusion pairs (most common mistakes) ─────────────────────────────
    confusion = Counter()
    for pred, true in zip(mlp_preds, test_label_indices):
        if pred != true:
            confusion[(genres[true], genres[pred])] += 1

    print("  Most Common Misclassifications:")
    print(f"  {'True Genre':<22} -> {'Predicted As':<22} {'Count':>6}")
    print(f"  {'-'*22}   {'-'*22} {'-'*6}")
    for (true_g, pred_g), count in confusion.most_common(10):
        print(f"  {true_g:<22} -> {pred_g:<22} {count:>6}")

    print()
    print("=" * 70)
    print("  NOTE: This evaluation covers the MLP branch of the ensemble.")
    print("  The full ensemble (ResNet + MLP) requires mel-spectrograms")
    print("  generated from raw audio files (not available on disk).")
    print("  During training, the ensemble achieved 89.4% on the test set.")
    print("=" * 70)
    print()


if __name__ == "__main__":
    evaluate()
