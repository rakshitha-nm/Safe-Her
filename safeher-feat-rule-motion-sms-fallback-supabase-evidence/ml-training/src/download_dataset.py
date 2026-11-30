"""Download training sessions from Firestore into data/raw/.

    python src/download_dataset.py

Writes one CSV per session at:

    data/raw/<LABEL>/<subject>__<sessionId>.csv

which is exactly the layout dataset.py already expects, so nothing downstream
needs to know the data arrived over the network.

## Credentials

Needs a service account key with Firestore read access:

  1. Firebase Console -> Project settings -> Service accounts
  2. "Generate new private key" -> save as ml-training/serviceAccountKey.json

That file is a real secret (unlike the app's web config) and is gitignored.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from config import CHANNELS, LABELS

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
DEFAULT_KEY = ROOT / "serviceAccountKey.json"


def _client(key_path: Path):
    try:
        import firebase_admin
        from firebase_admin import credentials, firestore
    except ImportError:
        sys.exit(
            "firebase-admin is not installed.\n"
            "  pip install -r requirements.txt"
        )

    if not key_path.exists():
        sys.exit(
            f"No service account key at {key_path}.\n\n"
            "Firebase Console -> Project settings -> Service accounts ->\n"
            "'Generate new private key', then save it there."
        )

    if not firebase_admin._apps:
        firebase_admin.initialize_app(credentials.Certificate(str(key_path)))
    return firestore.client()


def _chunk_rows(chunk: dict, index: int) -> list[list[float]]:
    """Reshapes one chunk into 7-value rows.

    Firestore has no nested arrays, so the app cannot store a list of rows: it
    writes one flat list of ``count * width`` numbers plus the width. A length
    that is not a whole number of samples means the chunk was truncated, which
    has to be an error rather than a silently shorter recording.
    """
    values = chunk.get("values")
    if values is None:
        raise ValueError(f"chunk {index} has no values field")

    width = int(chunk.get("width", len(CHANNELS) + 1))
    if width <= 0:
        raise ValueError(f"chunk {index} declares width {width}")
    if len(values) % width:
        raise ValueError(f"chunk {index} holds {len(values)} values, not a multiple of {width}")

    rows = [list(values[i : i + width]) for i in range(0, len(values), width)]

    declared = chunk.get("count")
    if declared is not None and len(rows) != int(declared):
        raise ValueError(f"chunk {index} holds {len(rows)} samples, declares {int(declared)}")
    return rows


def _session_rows(session_ref, chunk_count: int) -> list[list[float]]:
    """Reassembles a session's samples in chunk order.

    Chunks are fetched by index rather than iterated, so a missing chunk is an
    error rather than a silently shorter recording.
    """
    rows: list[list[float]] = []
    for index in range(chunk_count):
        snapshot = session_ref.collection("chunks").document(str(index)).get()
        if not snapshot.exists:
            raise ValueError(f"chunk {index} is missing")
        rows.extend(_chunk_rows(snapshot.to_dict() or {}, index))
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--user", help="Only download this user id")
    parser.add_argument("--key", type=Path, default=DEFAULT_KEY)
    parser.add_argument(
        "--include-incomplete",
        action="store_true",
        help="Also download sessions whose upload did not finish (not recommended)",
    )
    args = parser.parse_args()

    db = _client(args.key)

    user_ids = [args.user] if args.user else [doc.id for doc in db.collection("users").stream()]
    if not user_ids:
        sys.exit("No users found. Has anything been uploaded from the app?")

    written = 0
    skipped_incomplete = 0
    total_samples = 0
    per_label: dict[str, int] = {}

    for user_id in user_ids:
        sessions = db.collection("users").document(user_id).collection("trainingSessions")
        for snapshot in sessions.stream():
            meta = snapshot.to_dict() or {}

            if not meta.get("complete", False) and not args.include_incomplete:
                skipped_incomplete += 1
                continue

            label = meta.get("label")
            if label not in LABELS:
                print(f"  ! skipping {snapshot.id}: unknown label {label!r}")
                continue

            subject = str(meta.get("subject", "unknown")).replace("_", "")
            order = meta.get("sampleOrder") or ["t", *CHANNELS]

            try:
                rows = _session_rows(sessions.document(snapshot.id), int(meta.get("chunkCount", 0)))
            except ValueError as error:
                print(f"  ! skipping {snapshot.id}: {error}")
                continue

            expected = int(meta.get("sampleCount", len(rows)))
            if len(rows) != expected:
                print(f"  ! skipping {snapshot.id}: {len(rows)} rows, expected {expected}")
                continue

            out_dir = RAW_DIR / label
            out_dir.mkdir(parents=True, exist_ok=True)
            out_path = out_dir / f"{subject}__{snapshot.id}.csv"

            with out_path.open("w", encoding="utf-8") as handle:
                handle.write(",".join(order) + "\n")
                for row in rows:
                    handle.write(",".join(str(value) for value in row) + "\n")

            written += 1
            total_samples += len(rows)
            per_label[label] = per_label.get(label, 0) + 1
            print(f"  {label:16s} {subject:10s} {len(rows):6d} samples -> {out_path.name}")

    print(f"\nDownloaded {written} session(s), {total_samples:,} samples into {RAW_DIR}")
    if skipped_incomplete:
        print(f"Skipped {skipped_incomplete} session(s) whose upload never finished.")
    if per_label:
        print("\nSessions per label:")
        for label in LABELS:
            print(f"  {label:16s} {per_label.get(label, 0)}")
    print("\nNext:  python src/train.py")

    manifest = RAW_DIR / "manifest.json"
    manifest.write_text(json.dumps({"sessions": written, "samples": total_samples, "perLabel": per_label}, indent=2))


if __name__ == "__main__":
    main()
