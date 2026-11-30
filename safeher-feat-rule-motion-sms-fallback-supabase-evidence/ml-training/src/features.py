"""Feature extraction.

This module is the Python half of a contract. Its TypeScript twin is
`src/ml/preprocessing/features.ts` in the mobile app, and the two must produce
identical vectors for identical input. Divergent preprocessing is the single most
common way an on-device ML port fails, and it fails silently — the model still
returns confident-looking numbers, they are just wrong.

Features are deliberately simple statistics rather than learned filters, so that
the TypeScript implementation is short enough to be obviously correct.
"""

from __future__ import annotations

import numpy as np

from config import CHANNELS

# Order matters and is part of the contract with the TypeScript side.
FEATURE_STATS = ["mean", "std", "min", "max", "energy", "iqr"]


def _channel_features(x: np.ndarray) -> list[float]:
    """Six statistics for one channel of one window."""
    q75, q25 = np.percentile(x, [75, 25])
    return [
        float(np.mean(x)),
        float(np.std(x)),
        float(np.min(x)),
        float(np.max(x)),
        float(np.mean(np.square(x))),   # energy: mean squared amplitude
        float(q75 - q25),               # interquartile range
    ]


def extract_features(window: np.ndarray) -> np.ndarray:
    """Turn one (WINDOW_SIZE, 6) window into a flat feature vector.

    Layout is channel-major: all six statistics for ax, then for ay, and so on,
    followed by three cross-channel magnitude features.
    """
    if window.ndim != 2 or window.shape[1] != len(CHANNELS):
        raise ValueError(f"expected (n, {len(CHANNELS)}) window, got {window.shape}")

    features: list[float] = []
    for channel in range(window.shape[1]):
        features.extend(_channel_features(window[:, channel]))

    # Acceleration magnitude is rotation-invariant, so it carries signal that the
    # individual axes lose when the phone is held at a different angle.
    magnitude = np.sqrt(np.sum(np.square(window[:, 0:3]), axis=1))
    features.extend([
        float(np.mean(magnitude)),
        float(np.std(magnitude)),
        float(np.max(magnitude) - np.min(magnitude)),
    ])

    return np.asarray(features, dtype=np.float64)


FEATURE_COUNT = len(CHANNELS) * len(FEATURE_STATS) + 3


def feature_names() -> list[str]:
    names = [f"{channel}_{stat}" for channel in CHANNELS for stat in FEATURE_STATS]
    names.extend(["mag_mean", "mag_std", "mag_range"])
    return names
