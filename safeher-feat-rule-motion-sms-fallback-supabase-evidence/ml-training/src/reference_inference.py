"""NumPy reference implementation of the app's forward pass.

Exists so the TypeScript implementation has something exact to be checked
against. Both sides read the same exported JSON and must agree to within 1e-6;
`__tests__/motionParity.test.ts` enforces it against fixtures produced by
`make_parity_fixture.py`.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np


def _relu(x: np.ndarray) -> np.ndarray:
    return np.maximum(x, 0.0)


def _softmax(x: np.ndarray) -> np.ndarray:
    # Subtract the max before exponentiating, or a large logit overflows.
    shifted = x - np.max(x)
    exps = np.exp(shifted)
    return exps / np.sum(exps)


def _activate(x: np.ndarray, activation: str) -> np.ndarray:
    if activation == "relu":
        return _relu(x)
    if activation == "softmax":
        return _softmax(x)
    return x


def _conv1d(x: np.ndarray, kernel: np.ndarray, bias: np.ndarray) -> np.ndarray:
    """Valid (no padding), stride 1. x is (timesteps, in_channels)."""
    k, c_in, c_out = kernel.shape
    steps = x.shape[0] - k + 1
    out = np.zeros((steps, c_out), dtype=np.float64)
    for t in range(steps):
        window = x[t : t + k]                       # (k, c_in)
        out[t] = np.tensordot(window, kernel, axes=([0, 1], [0, 1])) + bias
    return out


def predict(model: dict, inputs: np.ndarray) -> np.ndarray:
    """Run one example through the network, returning class probabilities.

    `inputs` is a feature vector for a "features" model, or a
    (windowSize, channels) window for a "window" model.
    """
    mean = np.asarray(model["normalisation"]["mean"], dtype=np.float64)
    std = np.asarray(model["normalisation"]["std"], dtype=np.float64)

    # Per feature for an MLP, broadcast per channel for a CNN.
    x = (np.asarray(inputs, dtype=np.float64) - mean) / std

    for layer in model["layers"]:
        kind = layer.get("type", "dense")
        if kind == "dense":
            x = x @ np.asarray(layer["weights"], dtype=np.float64) + np.asarray(
                layer["bias"], dtype=np.float64
            )
            x = _activate(x, layer["activation"])
        elif kind == "conv1d":
            x = _conv1d(
                x,
                np.asarray(layer["kernel"], dtype=np.float64),
                np.asarray(layer["bias"], dtype=np.float64),
            )
            x = _activate(x, layer["activation"])
        elif kind == "maxPool1d":
            size = int(layer["poolSize"])
            steps = x.shape[0] // size
            x = x[: steps * size].reshape(steps, size, x.shape[1]).max(axis=1)
        elif kind == "globalAveragePool1d":
            x = x.mean(axis=0)
        elif kind == "flatten":
            x = x.reshape(-1)
        else:
            raise ValueError(f"unknown layer type {kind!r}")

    return x


def load_model(path: Path) -> dict:
    return json.loads(Path(path).read_text())
