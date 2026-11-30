"""Shared constants for the SafeHer motion model.

These values are mirrored in the mobile app (src/utils/constants.ts and
src/ml/motion/). If you change one side you must change the other, or the model
receives features it was not trained on and degrades silently. The parity test
in __tests__/motionParity.test.ts is what catches that.
"""

from __future__ import annotations

SAMPLE_RATE_HZ = 50
WINDOW_SIZE = 128           # 2.56 s
WINDOW_STRIDE = 64          # 50% overlap between consecutive windows

CHANNELS = ["ax", "ay", "az", "gx", "gy", "gz"]

# Must stay in step with TRAINING_LABELS in the app's src/types/training.ts.
# The exported model carries this list, and the app validates it at load time,
# so a mismatch fails loudly rather than silently mislabelling predictions.
LABELS = [
    "NORMAL",
    "WALKING",
    "RUNNING",
    "FALL",
    "SUDDEN_MOVEMENT",
    "STRUGGLE_LIKE",
    "ABNORMAL",
]

LABEL_TO_INDEX = {label: i for i, label in enumerate(LABELS)}

# Random seed, fixed so that reported metrics are reproducible.
SEED = 20260908
