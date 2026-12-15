#!/bin/sh
# An OCI layout from the build, not a mutable tag. No registry credentials required.
set -eu
export TRIVY_CACHE_DIR="${TRIVY_CACHE_DIR:-/work/.trivy}"
trivy image --input oci --scanners vuln --list-all-pkgs --skip-java-db-update --format json --output report.json --no-progress
trivy convert --format spdx-json --output sbom.json report.json
