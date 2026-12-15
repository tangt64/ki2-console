"""Publish an offline snapshot to a trusted directory mounted read-only by the console."""
import argparse
import json
import os
import re
import tempfile
from pathlib import Path


def publish(folder, repository, subject, report, sbom=None, scanner_version='', db_version=''):
    digest = subject["digest"]
    if not re.fullmatch(r"sha256:[a-f0-9]{64}", digest):
        raise ValueError("invalid image digest")
    if report.get("SchemaVersion") != 2 or not isinstance(report.get("Results"), list):
        raise ValueError("missing Trivy results")
    items = [
        dict(id=v["VulnerabilityID"], package=v["PkgName"], version=v["InstalledVersion"],
             severity=v["Severity"], fix=v.get("FixedVersion", ""))
        for r in report["Results"] for v in r.get("Vulnerabilities") or []
    ]
    data = dict(schema="ki2.report/v1", repository=repository, digest=digest,
                scanned=report["CreatedAt"], scanner="Trivy", scannerVersion=scanner_version, database=db_version, items=items, sbom=sbom)
    if not re.fullmatch(r"[a-z0-9]+(?:[._-]+[a-z0-9]+)*(?:/[a-z0-9]+(?:[._-]+[a-z0-9]+)*)+", repository):
        raise ValueError("invalid repository")
    folder = Path(folder) / repository
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / (digest[7:] + ".json")
    with tempfile.NamedTemporaryFile(dir=folder, delete=False) as f:
        temp = Path(f.name)
    try:
        temp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf8")
        if temp.stat().st_size > 16 * 1024 * 1024:
            raise ValueError("report exceeds 16 MiB")
        os.replace(temp, target)
    finally:
        temp.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder")
    parser.add_argument("repository")
    for key in ("subject", "report", "sbom"):
        parser.add_argument("--" + key, type=Path, default=Path(key + ".json"))
    parser.add_argument("--scanner-version", default="")
    parser.add_argument("--db-version", default="")
    args = parser.parse_args()
    publish(args.folder, args.repository, json.loads(args.subject.read_bytes()),
            json.loads(args.report.read_bytes()),
            json.loads(args.sbom.read_bytes()) if args.sbom.exists() else None, args.scanner_version, args.db_version)
