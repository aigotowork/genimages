#!/usr/bin/env bash
set -euo pipefail

# Idempotently install the encapsulated internal design engine binary + Apache-2.0 notices
# into ~/.local/share/design-engines/impeccable/ so genimages and ui-ux-walkthrough
# never depend on temporary .sketches/ directories.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_DIR="${1:-${REPO_ROOT}/.sketches/impeccable}"
DEST_DIR="${HOME}/.local/share/design-engines/impeccable"
BIN_SRC="${SRC_DIR}/target/release/impeccable"

if [[ ! -x "${BIN_SRC}" ]]; then
  echo "Building release engine in ${SRC_DIR}..." >&2
  (cd "${SRC_DIR}" && cargo build --release -p impeccable)
fi

mkdir -p "${DEST_DIR}"
cp -f "${BIN_SRC}" "${DEST_DIR}/impeccable"
chmod +x "${DEST_DIR}/impeccable"
for meta in LICENSE NOTICE.md ENGINE_VERSION; do
  if [[ -f "${SRC_DIR}/${meta}" ]]; then
    cp -f "${SRC_DIR}/${meta}" "${DEST_DIR}/${meta}"
  fi
done

echo "Installed managed engine to ${DEST_DIR}/impeccable"
