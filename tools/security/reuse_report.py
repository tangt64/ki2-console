"""Check a trusted report before starting a CI scan. Exit 1 indicates a cache miss."""
import argparse
import datetime as dt
import json
import re
from pathlib import Path


def reusable(folder, repository, digest, scanner_version, db_version, now, max_hours=24):
    if not scanner_version or not db_version or max_hours <= 0:
        return False
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", digest):
        return False
    if not re.fullmatch(r"[a-z0-9]+(?:[._-]+[a-z0-9]+)*(?:/[a-z0-9]+(?:[._-]+[a-z0-9]+)*)+", repository):
        return False
    path = Path(folder) / repository / (digest[7:] + ".json")
    try:
        if path.stat().st_size > 16 * 1024 * 1024:
            return False
        doc = json.loads(path.read_bytes())
        age = now - dt.datetime.fromisoformat(doc["scanned"].replace("Z", "+00:00"))
        return (dt.timedelta() <= age < dt.timedelta(hours=max_hours)
                and doc["schema"] == "ki2.report/v1" and doc["repository"] == repository
                and doc["digest"] == digest and doc["scanner"] == "Trivy"
                and doc["scannerVersion"] == scanner_version and doc["database"] == db_version
                and isinstance(doc["items"], list)
                and doc["sbom"]["spdxVersion"].startswith("SPDX-")
                and isinstance(doc["sbom"]["packages"], list))
    except (OSError, KeyError, ValueError, TypeError, AttributeError, OverflowError):
        return False


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("folder", "repository", "digest", "scanner_version", "db_version"):
        parser.add_argument(key)
    args = parser.parse_args()
    hit = reusable(**vars(args), now=dt.datetime.now(dt.timezone.utc))
    print("Reusable evidence" if hit else "Scan required")
    raise SystemExit(0 if hit else 1)
