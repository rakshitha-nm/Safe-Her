"""Generate the fixtures the TypeScript parity test checks against.

Uses deterministic pseudo-random weights rather than a trained model on purpose:
the fixture tests that the *arithmetic* matches across two implementations, which
is what can silently break. Detection quality is a separate question, measured in
train.py against real recordings.

Both model shapes are covered — the feature MLP and the 1D CNN — because the CNN
adds convolution and pooling, which are exactly the operations most likely to
disagree between NumPy and hand-written TypeScript.

Run:  python src/make_parity_fixture.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from config import CHANNELS, LABELS, SEED, WINDOW_SIZE
from features import FEATURE_COUNT, extract_features
from model_export import (
    conv1d,
    dense,
    export_model,
    flatten,
    global_average_pool1d,
    max_pool1d,
)
from reference_inference import predict

OUT_DIR = Path(__file__).resolve().parents[2] / "__tests__" / "fixtures"


def _windows(rng: np.random.Generator) -> list[tuple[str, np.ndarray]]:
    """Edge cases: near-silent, violent, and perfectly constant input."""
    return [
        ("quiet", rng.normal(0.0, 0.02, size=(WINDOW_SIZE, 6)) + np.array([0, 0, 1.0, 0, 0, 0])),
        ("violent", rng.normal(0.0, 2.5, size=(WINDOW_SIZE, 6))),
        ("constant", np.tile(np.array([0.1, -0.2, 0.97, 0.0, 0.0, 0.0]), (WINDOW_SIZE, 1))),
    ]


def build_mlp(rng: np.random.Generator) -> tuple[list[dict], np.ndarray, np.ndarray]:
    sizes = [FEATURE_COUNT, 24, 16, len(LABELS)]
    layers = []
    for i in range(len(sizes) - 1):
        w = rng.normal(0.0, 0.5, size=(sizes[i], sizes[i + 1]))
        b = rng.normal(0.0, 0.1, size=sizes[i + 1])
        layers.append(dense(w, b, "softmax" if i == len(sizes) - 2 else "relu"))

    mean = rng.normal(0.0, 1.0, size=FEATURE_COUNT)
    std = np.abs(rng.normal(1.0, 0.3, size=FEATURE_COUNT)) + 0.1
    return layers, mean, std


def build_cnn(rng: np.random.Generator) -> tuple[list[dict], np.ndarray, np.ndarray]:
    """Deliberately exercises every layer type the app can execute."""
    layers = [
        conv1d(rng.normal(0, 0.3, size=(5, len(CHANNELS), 8)), rng.normal(0, 0.1, size=8), "relu"),
        max_pool1d(2),
        conv1d(rng.normal(0, 0.3, size=(3, 8, 12)), rng.normal(0, 0.1, size=12), "relu"),
        max_pool1d(2),
        conv1d(rng.normal(0, 0.3, size=(3, 12, 10)), rng.normal(0, 0.1, size=10), "relu"),
        global_average_pool1d(),
        dense(rng.normal(0, 0.4, size=(10, 16)), rng.normal(0, 0.1, size=16), "relu"),
        dense(rng.normal(0, 0.4, size=(16, len(LABELS))), rng.normal(0, 0.1, size=len(LABELS)), "softmax"),
    ]
    mean = rng.normal(0.0, 0.5, size=len(CHANNELS))
    std = np.abs(rng.normal(1.0, 0.2, size=len(CHANNELS))) + 0.1
    return layers, mean, std


def build_flatten_cnn(rng: np.random.Generator) -> tuple[list[dict], np.ndarray, np.ndarray]:
    """A second CNN that ends in flatten rather than pooling, so both paths are covered."""
    conv = conv1d(rng.normal(0, 0.3, size=(9, len(CHANNELS), 4)), rng.normal(0, 0.1, size=4), "relu")
    pooled_steps = (WINDOW_SIZE - 9 + 1) // 8
    layers = [
        conv,
        max_pool1d(8),
        flatten(),
        dense(
            rng.normal(0, 0.2, size=(pooled_steps * 4, len(LABELS))),
            rng.normal(0, 0.1, size=len(LABELS)),
            "softmax",
        ),
    ]
    mean = rng.normal(0.0, 0.5, size=len(CHANNELS))
    std = np.abs(rng.normal(1.0, 0.2, size=len(CHANNELS))) + 0.1
    return layers, mean, std


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(SEED)
    windows = _windows(rng)

    specs = [
        ("parityMlp", "features", build_mlp(rng)),
        ("parityCnn", "window", build_cnn(rng)),
        ("parityCnnFlatten", "window", build_flatten_cnn(rng)),
    ]

    manifest = []
    for name, input_type, (layers, mean, std) in specs:
        model = export_model(
            layers, mean, std, OUT_DIR / f"{name}Model.json", name, input_type=input_type
        )

        cases = []
        for case_name, window in windows:
            inputs = window if input_type == "window" else extract_features(window)
            probabilities = predict(model, inputs)
            cases.append(
                {
                    "name": case_name,
                    "window": window.tolist(),
                    "features": extract_features(window).tolist(),
                    "probabilities": probabilities.tolist(),
                }
            )
        (OUT_DIR / f"{name}Cases.json").write_text(json.dumps(cases))
        manifest.append(name)

        top = int(np.argmax(cases[1]["probabilities"]))
        print(f"  {name:18s} {input_type:9s} {len(layers)} layers  violent -> {LABELS[top]}")

    print(f"\nWrote fixtures for {', '.join(manifest)} to {OUT_DIR}")


if __name__ == "__main__":
    main()
