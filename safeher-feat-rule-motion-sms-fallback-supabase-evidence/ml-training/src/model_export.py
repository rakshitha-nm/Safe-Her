"""Export a trained network to the JSON format the app consumes.

The app implements the forward pass in TypeScript rather than loading a runtime,
because neither TensorFlow.js nor ONNX Runtime is cleanly Expo-compatible (see
docs/technical-limitations.md).

## Schema v2

Two model shapes are supported, distinguished by `inputType`:

  "features" — an MLP over the 39 statistics from features.py. Normalisation is
               per feature. This is the cheaper, more robust option on a small
               dataset.
  "window"   — a 1D CNN over the raw (windowSize, 6) window. Normalisation is
               per channel.

Layers are typed so the same file can describe either:

  {"type": "conv1d", "kernel": [k][cin][cout], "bias": [cout], "activation": ...}
  {"type": "maxPool1d", "poolSize": n}
  {"type": "globalAveragePool1d"}
  {"type": "flatten"}
  {"type": "dense", "weights": [in][out], "bias": [out], "activation": ...}

Keras' `get_weights()` already returns these layouts, so nothing is transposed
on either side — one less place for the two implementations to diverge.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

from config import CHANNELS, LABELS, WINDOW_SIZE
from features import FEATURE_COUNT, feature_names

SCHEMA_VERSION = 2
SUPPORTED_ACTIVATIONS = ("relu", "softmax", "linear")


def dense(weights: np.ndarray, bias: np.ndarray, activation: str) -> dict:
    return {
        "type": "dense",
        "weights": np.asarray(weights, dtype=np.float64).tolist(),
        "bias": np.asarray(bias, dtype=np.float64).tolist(),
        "activation": activation,
    }


def conv1d(kernel: np.ndarray, bias: np.ndarray, activation: str) -> dict:
    return {
        "type": "conv1d",
        "kernel": np.asarray(kernel, dtype=np.float64).tolist(),
        "bias": np.asarray(bias, dtype=np.float64).tolist(),
        "activation": activation,
    }


def max_pool1d(pool_size: int) -> dict:
    return {"type": "maxPool1d", "poolSize": int(pool_size)}


def global_average_pool1d() -> dict:
    return {"type": "globalAveragePool1d"}


def flatten() -> dict:
    return {"type": "flatten"}


def _validate(layers: list[dict], input_type: str) -> None:
    if not layers:
        raise ValueError("model has no layers")

    for index, layer in enumerate(layers):
        kind = layer.get("type")
        if kind in ("dense", "conv1d"):
            if layer["activation"] not in SUPPORTED_ACTIVATIONS:
                raise ValueError(f"layer {index}: unsupported activation {layer['activation']!r}")
        elif kind not in ("maxPool1d", "globalAveragePool1d", "flatten"):
            raise ValueError(f"layer {index}: unknown layer type {kind!r}")

    last = layers[-1]
    if last.get("type") != "dense":
        raise ValueError("the final layer must be dense")
    if last["activation"] != "softmax":
        raise ValueError("the final layer must use softmax so outputs are probabilities")
    if len(last["bias"]) != len(LABELS):
        raise ValueError(
            f"final layer emits {len(last['bias'])} values but there are {len(LABELS)} labels"
        )
    if input_type == "features" and layers[0].get("type") != "dense":
        raise ValueError("a feature model must start with a dense layer")
    if input_type == "window" and layers[0].get("type") != "conv1d":
        raise ValueError("a window model must start with a conv1d layer")


def export_model(
    layers: list[dict],
    mean: np.ndarray,
    std: np.ndarray,
    path: Path,
    model_id: str,
    input_type: str = "features",
    metrics: dict | None = None,
    training_sessions: int = 0,
) -> dict:
    """Writes the model JSON. `mean`/`std` are per feature or per channel."""
    if input_type not in ("features", "window"):
        raise ValueError(f"unknown inputType {input_type!r}")

    expected_norm = FEATURE_COUNT if input_type == "features" else len(CHANNELS)
    if len(mean) != expected_norm or len(std) != expected_norm:
        raise ValueError(
            f"{input_type} model needs {expected_norm} normalisation values, got {len(mean)}"
        )

    _validate(layers, input_type)

    payload = {
        "schemaVersion": SCHEMA_VERSION,
        "id": model_id,
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "inputType": input_type,
        "windowSize": WINDOW_SIZE,
        "channels": len(CHANNELS),
        "featureCount": FEATURE_COUNT,
        "featureNames": feature_names(),
        "labels": list(LABELS),
        "normalisation": {
            "mean": np.asarray(mean, dtype=np.float64).tolist(),
            "std": np.asarray(std, dtype=np.float64).tolist(),
        },
        "layers": layers,
        # Recorded on every emergency event so a prediction can be traced back to
        # the model and dataset that produced it.
        "metadata": {
            "trainedAt": datetime.now(timezone.utc).isoformat(),
            "trainingSessions": training_sessions,
            "metrics": metrics or {},
        },
    }

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=1))
    return payload
