"""Train and evaluate the SafeHer motion model.

    cd ml-training && python src/train.py

Trains two models on the same leakage-free split and reports both:

  * **MLP** over the 39 statistics from features.py
  * **1D CNN** over the raw (128, 6) window

Both are exported. Which one to ship is a judgement call the numbers should
drive, not the architecture's reputation: on a dataset from one or two people a
CNN over raw windows has far more capacity to memorise than an MLP over summary
statistics, and frequently generalises worse. The held-out score is the answer.

Requires Python 3.12 — TensorFlow publishes no wheel for 3.13+.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from sklearn.metrics import classification_report, confusion_matrix, f1_score, precision_score, recall_score

from config import CHANNELS, LABELS, SEED, WINDOW_SIZE
from dataset import load_raw, split_grouped, standardise
from features import FEATURE_COUNT
from model_export import conv1d, dense, export_model, global_average_pool1d, max_pool1d

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"
EPOCHS = 150
BATCH_SIZE = 64
PATIENCE = 20

NORMAL_INDEX = LABELS.index("NORMAL")


def false_positive_rate(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    """Fraction of genuinely normal windows flagged as something else.

    The number that decides whether the app is usable day to day. At 2 Hz
    inference a 5% false-positive rate wakes the user roughly every ten seconds,
    however good the headline accuracy looks.
    """
    normal = y_true == NORMAL_INDEX
    return float("nan") if normal.sum() == 0 else float((y_pred[normal] != NORMAL_INDEX).mean())


def false_negative_rate(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    """Fraction of genuinely abnormal windows called normal."""
    abnormal = y_true != NORMAL_INDEX
    return float("nan") if abnormal.sum() == 0 else float((y_pred[abnormal] == NORMAL_INDEX).mean())


def _metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict:
    # Every macro average is taken over the FULL label set, not just the classes
    # that happen to appear in this split. Without `labels=`, sklearn averages
    # over present classes only, so a test set holding one class scores a macro
    # F1 of 1.00 while the classification report above it prints 0.14 — and the
    # inflated number is the one that reaches metrics.json.
    labels = range(len(LABELS))
    return {
        "accuracy": float((y_pred == y_true).mean()),
        "macro_precision": float(
            precision_score(y_true, y_pred, labels=labels, average="macro", zero_division=0)
        ),
        "macro_recall": float(
            recall_score(y_true, y_pred, labels=labels, average="macro", zero_division=0)
        ),
        "macro_f1": float(
            f1_score(y_true, y_pred, labels=labels, average="macro", zero_division=0)
        ),
        "false_positive_rate": false_positive_rate(y_true, y_pred),
        "false_negative_rate": false_negative_rate(y_true, y_pred),
        "confusion_matrix": confusion_matrix(y_true, y_pred, labels=labels).tolist(),
    }


def _report(name: str, y_true: np.ndarray, y_pred: np.ndarray) -> dict:
    print(f"\n=== {name} — held-out test set ===")
    # `labels=` is required, not optional: a held-out split need not contain every
    # class, and without it sklearn raises "Number of classes, N, does not match
    # size of target_names". The confusion matrix below already pins the same
    # full label range, so the two reports stay aligned.
    print(
        classification_report(
            y_true,
            y_pred,
            labels=range(len(LABELS)),
            target_names=LABELS,
            zero_division=0,
        )
    )
    print("Confusion matrix (rows = true, cols = predicted):")
    print(confusion_matrix(y_true, y_pred, labels=range(len(LABELS))))
    m = _metrics(y_true, y_pred)
    print(f"  accuracy            {m['accuracy']:.4f}")
    print(f"  macro F1            {m['macro_f1']:.4f}")
    print(f"  false-positive rate {m['false_positive_rate']:.4f}")
    print(f"  false-negative rate {m['false_negative_rate']:.4f}")
    return m


def build_mlp(tf, input_dim: int):
    """Shallow on purpose: enough for summary statistics, too small to memorise."""
    tf.random.set_seed(SEED)
    return tf.keras.Sequential(
        [
            tf.keras.layers.Input(shape=(input_dim,)),
            tf.keras.layers.Dense(32, activation="relu"),
            tf.keras.layers.Dropout(0.3),
            tf.keras.layers.Dense(16, activation="relu"),
            tf.keras.layers.Dropout(0.3),
            tf.keras.layers.Dense(len(LABELS), activation="softmax"),
        ]
    )


def build_cnn(tf):
    """1D CNN over raw windows.

    Global average pooling rather than flatten: it collapses the time axis to a
    per-filter average, which removes most of the parameters that would otherwise
    let the network memorise *where* in a window something happened for a
    particular recording.
    """
    tf.random.set_seed(SEED)
    return tf.keras.Sequential(
        [
            tf.keras.layers.Input(shape=(WINDOW_SIZE, len(CHANNELS))),
            tf.keras.layers.Conv1D(16, 5, activation="relu"),
            tf.keras.layers.MaxPooling1D(2),
            tf.keras.layers.Conv1D(24, 3, activation="relu"),
            tf.keras.layers.MaxPooling1D(2),
            tf.keras.layers.Conv1D(24, 3, activation="relu"),
            tf.keras.layers.GlobalAveragePooling1D(),
            tf.keras.layers.Dropout(0.3),
            tf.keras.layers.Dense(24, activation="relu"),
            tf.keras.layers.Dense(len(LABELS), activation="softmax"),
        ]
    )


def _fit(tf, model, x_train, y_train, x_val, y_val):
    model.compile(
        optimizer=tf.keras.optimizers.Adam(1e-3),
        loss="sparse_categorical_crossentropy",
        metrics=["accuracy"],
    )
    model.fit(
        x_train, y_train,
        validation_data=(x_val, y_val),
        epochs=EPOCHS, batch_size=BATCH_SIZE, verbose=2,
        callbacks=[
            tf.keras.callbacks.EarlyStopping(
                monitor="val_loss", patience=PATIENCE, restore_best_weights=True
            )
        ],
    )
    return model


def _export_mlp(tf, model, mean, std, metrics, sessions) -> None:
    layers = []
    dense_layers = [l for l in model.layers if isinstance(l, tf.keras.layers.Dense)]
    for i, layer in enumerate(dense_layers):
        w, b = layer.get_weights()
        layers.append(dense(w, b, "softmax" if i == len(dense_layers) - 1 else "relu"))
    export_model(
        layers, mean, std, MODELS_DIR / "motion-mlp-v1.json", "motion-mlp-v1",
        input_type="features", metrics=metrics, training_sessions=sessions,
    )


def _export_cnn(tf, model, mean, std, metrics, sessions) -> None:
    """Walks the Keras graph so the export cannot drift from what was trained."""
    layers = []
    dense_seen = [l for l in model.layers if isinstance(l, tf.keras.layers.Dense)]
    for layer in model.layers:
        if isinstance(layer, tf.keras.layers.Conv1D):
            k, b = layer.get_weights()          # (kernel, in_ch, out_ch), (out_ch,)
            layers.append(conv1d(k, b, "relu"))
        elif isinstance(layer, tf.keras.layers.MaxPooling1D):
            layers.append(max_pool1d(layer.pool_size[0]))
        elif isinstance(layer, tf.keras.layers.GlobalAveragePooling1D):
            layers.append(global_average_pool1d())
        elif isinstance(layer, tf.keras.layers.Dense):
            w, b = layer.get_weights()
            last = layer is dense_seen[-1]
            layers.append(dense(w, b, "softmax" if last else "relu"))
        # Dropout is training-only and has no inference effect.
    export_model(
        layers, mean, std, MODELS_DIR / "motion-cnn-v1.json", "motion-cnn-v1",
        input_type="window", metrics=metrics, training_sessions=sessions,
    )


def main() -> None:
    import tensorflow as tf

    print("Loading recordings...")
    data = load_raw()
    n_sessions = len(np.unique(data.sessions))
    print(f"  {len(data)} windows from {len(np.unique(data.subjects))} subject(s), {n_sessions} session(s)")
    for i, label in enumerate(LABELS):
        print(f"    {label:16s} {(data.y == i).sum():5d}")

    train, val, test, strategy = split_grouped(data)
    print(f"  split by {strategy} -> train {len(train)}, val {len(val)}, test {len(test)}")
    if len(test) == 0 or len(val) == 0:
        raise SystemExit("Validation or test split is empty. Record more sessions.")

    results: dict[str, dict] = {}

    # --- MLP over statistics -------------------------------------------------
    mean, std, (tr_s, va_s, te_s) = standardise(train, val, test)
    mlp = _fit(tf, build_mlp(tf, FEATURE_COUNT), tr_s.X, tr_s.y, va_s.X, va_s.y)
    mlp_pred = mlp.predict(te_s.X, verbose=0).argmax(axis=1)
    results["mlp"] = _report("MLP over 39 statistics", te_s.y, mlp_pred)
    _export_mlp(tf, mlp, mean, std, results["mlp"], n_sessions)

    # --- 1D CNN over raw windows --------------------------------------------
    # Per-channel statistics from the training split only, matching what the app
    # applies at inference.
    ch_mean = train.raw.reshape(-1, len(CHANNELS)).mean(axis=0)
    ch_std = train.raw.reshape(-1, len(CHANNELS)).std(axis=0)
    ch_std[ch_std < 1e-8] = 1.0

    def norm(raw: np.ndarray) -> np.ndarray:
        return (raw - ch_mean) / ch_std

    cnn = _fit(tf, build_cnn(tf), norm(train.raw), train.y, norm(val.raw), val.y)
    cnn_pred = cnn.predict(norm(test.raw), verbose=0).argmax(axis=1)
    results["cnn"] = _report("1D CNN over raw windows", test.y, cnn_pred)
    _export_cnn(tf, cnn, ch_mean, ch_std, results["cnn"], n_sessions)

    # --- Comparison ----------------------------------------------------------
    better = max(results, key=lambda k: results[k]["macro_f1"])
    print("\n=== Comparison (held-out macro F1) ===")
    for name, m in results.items():
        print(f"  {name:4s} F1={m['macro_f1']:.4f}  FPR={m['false_positive_rate']:.4f}")
    print(f"\n  Better on this data: {better.upper()}")

    summary = {
        "splitStrategy": strategy,
        "subjects": int(len(np.unique(data.subjects))),
        "sessions": n_sessions,
        "windows": {"train": len(train), "val": len(val), "test": len(test)},
        "labels": list(LABELS),
        "results": results,
        "recommended": better,
    }
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    (MODELS_DIR / "metrics.json").write_text(json.dumps(summary, indent=2))

    print(f"\nWrote models and metrics.json to {MODELS_DIR}")
    print("Next: copy the model you choose into assets/models/ and point")
    print("      src/ml/motion/bundledModel.ts at it.")
    if strategy == "session":
        print("\n  Reminder: this split was by session, not by person. Report the")
        print("  numbers as 'recognises this user repeating an action', nothing more.")


if __name__ == "__main__":
    main()
