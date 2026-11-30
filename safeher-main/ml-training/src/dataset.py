"""Dataset assembly: raw recordings -> windows -> features -> splits.

Expected layout under ml-training/data/raw/:

    data/raw/<LABEL>/<subject>__<session>.csv

with columns: t,ax,ay,az,gx,gy,gz

`<subject>` is load-bearing. Recordings from one person are highly correlated —
their gait, their grip, their phone in their pocket. Splitting windows at random
would put near-duplicate windows in both train and test, and the reported
accuracy would measure memorisation rather than generalisation. Splits are
therefore made **by subject**, so no person appears on both sides.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from config import CHANNELS, LABELS, LABEL_TO_INDEX, SEED, WINDOW_SIZE, WINDOW_STRIDE
from features import extract_features

RAW_DIR = Path(__file__).resolve().parents[1] / "data" / "raw"
PROCESSED_DIR = Path(__file__).resolve().parents[1] / "data" / "processed"

_FILENAME = re.compile(r"^(?P<subject>[^_]+)__(?P<session>.+)\.csv$")


@dataclass
class Dataset:
    X: np.ndarray            # (n_windows, n_features)
    y: np.ndarray            # (n_windows,) label indices
    subjects: np.ndarray     # (n_windows,) subject id per window
    sessions: np.ndarray     # (n_windows,) session id per window
    raw: np.ndarray | None = None   # (n_windows, WINDOW_SIZE, 6) for the CNN

    def __len__(self) -> int:
        return len(self.y)


def _windows(frame: pd.DataFrame) -> list[np.ndarray]:
    """Fixed-size overlapping windows. A trailing partial window is discarded."""
    values = frame[CHANNELS].to_numpy(dtype=np.float64)
    out: list[np.ndarray] = []
    for start in range(0, len(values) - WINDOW_SIZE + 1, WINDOW_STRIDE):
        out.append(values[start : start + WINDOW_SIZE])
    return out


def load_raw() -> Dataset:
    if not RAW_DIR.exists():
        raise FileNotFoundError(
            f"No raw data at {RAW_DIR}. Record sessions with the app's "
            f"Settings -> Diagnostics -> Record training data screen, then copy "
            f"the exported CSVs into data/raw/<LABEL>/."
        )

    features: list[np.ndarray] = []
    raw_windows: list[np.ndarray] = []
    labels: list[int] = []
    subjects: list[str] = []
    sessions: list[str] = []

    for label in LABELS:
        label_dir = RAW_DIR / label
        if not label_dir.exists():
            continue
        for csv_path in sorted(label_dir.glob("*.csv")):
            match = _FILENAME.match(csv_path.name)
            if not match:
                raise ValueError(
                    f"{csv_path.name} does not match '<subject>__<session>.csv'. "
                    f"The subject prefix is required for leakage-free splitting."
                )
            subject = match.group("subject")
            session = match.group("session")
            frame = pd.read_csv(csv_path)

            missing = [c for c in CHANNELS if c not in frame.columns]
            if missing:
                raise ValueError(f"{csv_path} is missing columns: {missing}")

            for window in _windows(frame):
                features.append(extract_features(window))
                # Kept alongside the features so the same split can train either
                # a feature-based MLP or a 1D CNN over raw windows.
                raw_windows.append(window)
                labels.append(LABEL_TO_INDEX[label])
                subjects.append(subject)
                sessions.append(session)

    if not features:
        raise ValueError(f"No windows produced from {RAW_DIR}.")

    return Dataset(
        X=np.vstack(features),
        y=np.asarray(labels, dtype=np.int64),
        subjects=np.asarray(subjects),
        sessions=np.asarray(sessions),
        raw=np.stack(raw_windows).astype(np.float32),
    )


def _subset(data: Dataset, mask: np.ndarray) -> Dataset:
    return Dataset(
        X=data.X[mask],
        y=data.y[mask],
        subjects=data.subjects[mask],
        sessions=data.sessions[mask],
        raw=None if data.raw is None else data.raw[mask],
    )


def split_grouped(
    data: Dataset, val_fraction: float = 0.2, test_fraction: float = 0.2
) -> tuple[Dataset, Dataset, Dataset, str]:
    """Leakage-free split, grouped by subject where possible and session otherwise.

    Windows overlap by 50% and come from continuous recordings, so neighbouring
    windows are nearly identical. Splitting them at random puts near-duplicates
    on both sides and reports an accuracy that measures memorisation.

    Preference order:

      1. **By subject** when three or more people recorded data. This is the only
         split that estimates how the model behaves for someone it has never
         seen, and it is the number worth reporting.
      2. **By session** otherwise, with a warning. A held-out session from the
         same person still avoids window-level leakage, but the result measures
         "works again for this person", which is a much weaker claim — and is
         exactly what a personalised model is for.

    Row-level splitting is never used, at any subject count.
    """
    subjects = np.unique(data.subjects)

    if len(subjects) >= 3:
        groups, group_of_window, strategy = subjects, data.subjects, "subject"
    else:
        groups, group_of_window, strategy = np.unique(data.sessions), data.sessions, "session"
        print(
            f"\n  WARNING: only {len(subjects)} subject(s) recorded data, so the split is by\n"
            f"  session instead of by person. Every reported metric then describes how well\n"
            f"  the model recognises THIS person repeating an action — not how it would\n"
            f"  behave for anyone else. Report it that way.\n"
        )

    if len(groups) < 3:
        raise ValueError(
            f"Only {len(groups)} {strategy}(s) available. At least 3 are needed to hold out "
            f"a validation and a test group. Record more sessions."
        )

    rng = np.random.default_rng(SEED)
    shuffled = groups.copy()
    rng.shuffle(shuffled)

    n_test = max(1, int(round(len(shuffled) * test_fraction)))
    n_val = max(1, int(round(len(shuffled) * val_fraction)))
    test_groups = set(shuffled[:n_test])
    val_groups = set(shuffled[n_test : n_test + n_val])

    in_test = np.isin(group_of_window, list(test_groups))
    in_val = np.isin(group_of_window, list(val_groups))

    return (
        _subset(data, ~in_test & ~in_val),
        _subset(data, in_val),
        _subset(data, in_test),
        strategy,
    )


def standardise(train: Dataset, *others: Dataset) -> tuple[np.ndarray, np.ndarray, list[Dataset]]:
    """Z-score using **training** statistics only.

    Fitting the scaler on all data before splitting leaks test information into
    training. The returned mean/std are exported with the model so the app
    applies exactly the same transform.
    """
    mean = train.X.mean(axis=0)
    std = train.X.std(axis=0)
    std[std < 1e-8] = 1.0  # a constant feature must not become inf

    scaled = [
        Dataset(X=(d.X - mean) / std, y=d.y, subjects=d.subjects, sessions=d.sessions, raw=d.raw)
        for d in (train, *others)
    ]
    return mean, std, scaled
