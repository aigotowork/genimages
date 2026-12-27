#!/usr/bin/env bash
set -euo pipefail

# Publish genimages + ui-ux-walkthrough + impeccable + skills + agents
# into the shared multi-user root /opt/genimages, and wire user symlinks.
#
# Usage:
#   sudo bash scripts/publish-shared.sh [user1 user2 ...]
#   (default users: long shan)

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHARED_ROOT="/opt/genimages"
GROUP_NAME="genimages"
USERS=("${@:-long shan}")
if [[ $# -eq 0 ]]; then
  USERS=(long shan)
fi

UV_BIN="$(command -v uv || echo /home/linuxbrew/.linuxbrew/bin/uv)"
STAGE="/tmp/opencode/publish-genimages-shared"
rm -rf "$STAGE"
mkdir -p "$STAGE/dist"

# 1. Build wheels as repo owner (or current user) to avoid root-owned build artifacts
REPO_OWNER="$(stat -c '%U' "$REPO")"
build_as_owner() {
  if [[ "$(id -un)" == "$REPO_OWNER" ]]; then
    "$@"
  else
    su -s /bin/bash "$REPO_OWNER" -c "$(printf '%q ' "$@")"
  fi
}

REV="$(build_as_owner git -C "$REPO" rev-parse --short HEAD)"
DIRTY=""
if [[ -n "$(build_as_owner git -C "$REPO" status --porcelain -- src/ tools/ui-ux-walkthrough/)" ]]; then
  DIRTY="-dirty"
fi
REL_ID="${REV}${DIRTY}-$(date +%Y%m%d%H%M%S)"

chmod 777 "$STAGE" "$STAGE/dist"
build_as_owner "$UV_BIN" build --wheel --out-dir "$STAGE/dist" "$REPO"
build_as_owner "$UV_BIN" build --wheel --out-dir "$STAGE/dist" "$REPO/tools/ui-ux-walkthrough"

# 2. Ensure shared group & directory layout
if ! getent group "$GROUP_NAME" >/dev/null 2>&1; then
  groupadd "$GROUP_NAME"
fi
for u in "${USERS[@]}"; do
  if id "$u" >/dev/null 2>&1; then
    usermod -aG "$GROUP_NAME" "$u"
  fi
done

mkdir -p "$SHARED_ROOT"/{releases/"$REL_ID",catalog/cards,engines/impeccable,skills,agents,scripts}

# 3. Install wheels into shared venv
cp -f "$STAGE/dist"/*.whl "$SHARED_ROOT/releases/$REL_ID/"
GEN_WHL="$(ls "$SHARED_ROOT/releases/$REL_ID"/genimages-*.whl | head -n 1)"
UX_WHL="$(ls "$SHARED_ROOT/releases/$REL_ID"/ui_ux_walkthrough-*.whl | head -n 1)"

if [[ ! -x "$SHARED_ROOT/venv/bin/python" ]]; then
  python3 -m venv "$SHARED_ROOT/venv"
fi
"$UV_BIN" pip install --python "$SHARED_ROOT/venv/bin/python" --reinstall-package genimages --reinstall-package ui-ux-walkthrough "$GEN_WHL" "$UX_WHL"

# 4. Sync scripts & impeccable engine
cp -f "$REPO/scripts/ui-probe-hook.py" "$SHARED_ROOT/scripts/ui-probe-hook.py"
chmod +x "$SHARED_ROOT/scripts/ui-probe-hook.py"

IMPECCABLE_SRC="/home/${REPO_OWNER}/.local/share/design-engines/impeccable"
if [[ -L "$IMPECCABLE_SRC" ]]; then
  IMPECCABLE_SRC="$(readlink -f "$IMPECCABLE_SRC")"
fi
if [[ -d "$IMPECCABLE_SRC" && "$IMPECCABLE_SRC" != "$SHARED_ROOT/engines/impeccable" ]]; then
  cp -f "$IMPECCABLE_SRC"/* "$SHARED_ROOT/engines/impeccable/"
  chmod +x "$SHARED_ROOT/engines/impeccable/impeccable"
fi

# 5. Sync 4 skills
for sk in product-design-system visual-direction-studio frontend-craft-implementation; do
  rm -rf "$SHARED_ROOT/skills/$sk"
  cp -a "$REPO/.agents/skills/$sk" "$SHARED_ROOT/skills/$sk"
done

rm -rf "$SHARED_ROOT/skills/ui-ux-walkthrough"
mkdir -p "$SHARED_ROOT/skills/ui-ux-walkthrough"
tar -C "$REPO/tools/ui-ux-walkthrough" \
  --exclude='.git' --exclude='.pm' --exclude='tests' --exclude='build' \
  --exclude='__pycache__' --exclude='*.egg-info' --exclude='site' \
  -cf - . | tar -C "$SHARED_ROOT/skills/ui-ux-walkthrough" -xf -

# 6. Sync 4 OpenCode specialist agents (global CLI paths)
for ag in product-shaper.md visual-director.md prototype-crafter.md design-reviewer.md; do
  sed -e 's|\.venv/bin/genimages|genimages|g' \
      -e 's|\.venv/bin/python tools/ui-ux-walkthrough/scripts/ux\.py|ux-walkthrough|g' \
      "$REPO/.opencode/agents/$ag" > "$SHARED_ROOT/agents/$ag"
  chmod 644 "$SHARED_ROOT/agents/$ag"
done

# 7. Ownership + POSIX ACLs (works immediately without re-login)
chown -R "${REPO_OWNER}:${GROUP_NAME}" "$SHARED_ROOT"
chmod -R a+rX "$SHARED_ROOT"
chmod 2775 "$SHARED_ROOT/catalog"
find "$SHARED_ROOT/catalog" -type d -exec chmod 2775 {} +
find "$SHARED_ROOT/catalog" -type f -exec chmod 664 {} +

if command -v setfacl >/dev/null 2>&1; then
  for u in "${USERS[@]}"; do
    if id "$u" >/dev/null 2>&1; then
      setfacl -R -m "u:${u}:rwX" "$SHARED_ROOT/catalog"
      find "$SHARED_ROOT/catalog" -type d -exec setfacl -m "d:u:${u}:rwX" {} +
    fi
  done
fi

# 8. Wire symlinks for each user
for u in "${USERS[@]}"; do
  if ! id "$u" >/dev/null 2>&1; then
    continue
  fi
  UHOME="$(getent passwd "$u" | cut -d: -f6)"
  mkdir -p "$UHOME/.local/bin" "$UHOME/.local/share/genimages" "$UHOME/.local/share/design-engines" \
           "$UHOME/.config/opencode/skills" "$UHOME/.config/opencode/agents" "$UHOME/.codex/skills"

  ln -sfn "$SHARED_ROOT/venv/bin/genimages" "$UHOME/.local/bin/genimages"
  ln -sfn "$SHARED_ROOT/venv/bin/ux-walkthrough" "$UHOME/.local/bin/ux-walkthrough"
  chown -h "$u:$u" "$UHOME/.local/bin/genimages" "$UHOME/.local/bin/ux-walkthrough"

  # Catalog symlink (replace only if already symlink or absent; migration handles real dir)
  if [[ -L "$UHOME/.local/share/genimages/catalog" || ! -e "$UHOME/.local/share/genimages/catalog" ]]; then
    ln -sfn "$SHARED_ROOT/catalog" "$UHOME/.local/share/genimages/catalog"
    chown -h "$u:$u" "$UHOME/.local/share/genimages/catalog"
  fi

  # Impeccable engine symlink
  if [[ -L "$UHOME/.local/share/design-engines/impeccable" || ! -e "$UHOME/.local/share/design-engines/impeccable" ]]; then
    ln -sfn "$SHARED_ROOT/engines/impeccable" "$UHOME/.local/share/design-engines/impeccable"
    chown -h "$u:$u" "$UHOME/.local/share/design-engines/impeccable"
  fi

  for sk in product-design-system visual-direction-studio frontend-craft-implementation ui-ux-walkthrough; do
    rm -rf "$UHOME/.config/opencode/skills/$sk" "$UHOME/.codex/skills/$sk"
    ln -sfn "$SHARED_ROOT/skills/$sk" "$UHOME/.config/opencode/skills/$sk"
    ln -sfn "$SHARED_ROOT/skills/$sk" "$UHOME/.codex/skills/$sk"
    chown -h "$u:$u" "$UHOME/.config/opencode/skills/$sk" "$UHOME/.codex/skills/$sk"
  done

  for ag in product-shaper.md visual-director.md prototype-crafter.md design-reviewer.md; do
    rm -f "$UHOME/.config/opencode/agents/$ag"
    ln -sfn "$SHARED_ROOT/agents/$ag" "$UHOME/.config/opencode/agents/$ag"
    chown -h "$u:$u" "$UHOME/.config/opencode/agents/$ag"
  done
done

rm -rf "$STAGE"
echo "PUBLISHED release=${REL_ID} root=${SHARED_ROOT} users=${USERS[*]}"
