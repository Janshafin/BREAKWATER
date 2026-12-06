#!/usr/bin/env bash
# Vendor Solidity dependencies WITHOUT git (team decision, M1, 2026-12-02):
# each dependency is downloaded as the GitHub source tarball of one exact commit,
# extracted into contracts/lib/<name>/, and verified against a content digest in
# contracts/deps.lock. No git clone, no submodules, nothing touches any git repo.
#
# Usage:
#   scripts/vendor-deps.sh            # fetch missing deps, verify every digest (fails on mismatch)
#   scripts/vendor-deps.sh --record   # (maintainers only) fetch and (re)write digests into deps.lock
#
# Lock line format (whitespace separated):
#   <name> <owner/repo> <commit-sha> <tree-digest | -> <note>
# tree-digest = sha256 over "sha256  path" lines of every regular file, sorted by path (LC_ALL=C).
# Symlinks are refused (none exist in the pinned deps); file modes are not covered (irrelevant to solc inputs).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOCK="$ROOT/contracts/deps.lock"
LIB="$ROOT/contracts/lib"
RECORD=0
[[ "${1:-}" == "--record" ]] && RECORD=1

tree_digest() {
  # Windows shasum (Git Bash) marks binary mode with " *" before the path; normalise it to the two-space form
  # used on macOS and Linux, so the digest is the same on every OS.
  (cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256 \
    | sed -e 's/^\([0-9a-fA-F]\{64\}\) \*/\1  /' | shasum -a 256 | cut -d' ' -f1)
}

mkdir -p "$LIB"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
NEWLOCK="$TMP/deps.lock.new"
: > "$NEWLOCK"
fail=0

while IFS= read -r line || [[ -n "$line" ]]; do
  if [[ -z "$line" || "$line" == \#* ]]; then echo "$line" >> "$NEWLOCK"; continue; fi
  read -r name repo sha digest note <<< "$line"
  dest="$LIB/$name"
  if [[ ! -d "$dest" ]]; then
    echo "fetch  $name  $repo@$sha"
    curl -fsSL "https://codeload.github.com/$repo/tar.gz/$sha" -o "$TMP/$name.tgz"
    mkdir -p "$TMP/$name"
    # GitHub tarballs have one top-level dir; refuse absolute or parent-relative member paths.
    if tar -tzf "$TMP/$name.tgz" | grep -qE '(^/|(^|/)\.\.(/|$))'; then echo "ERROR  $name tarball has unsafe paths"; fail=1; continue; fi
    tar -xzf "$TMP/$name.tgz" -C "$TMP/$name" --strip-components=1
    if [[ -n "$(find "$TMP/$name" -type l -print -quit)" ]]; then echo "ERROR  $name contains symlinks (refused)"; fail=1; continue; fi
    # Verify BEFORE installing, so a mismatched tree never lands in contracts/lib.
    if [[ $RECORD -eq 0 && "$digest" != "-" && "$(tree_digest "$TMP/$name")" != "$digest" ]]; then
      echo "ERROR  $name digest mismatch on download (not installed)"; fail=1; continue
    fi
    mv "$TMP/$name" "$dest"
  fi
  if [[ -n "$(find "$dest" -type l -print -quit)" ]]; then echo "ERROR  $name contains symlinks (refused)"; fail=1; continue; fi
  got="$(tree_digest "$dest")"
  if [[ $RECORD -eq 1 ]]; then
    echo "$name $repo $sha $got ${note:-}" >> "$NEWLOCK"
    echo "record $name $got"
  elif [[ "$digest" == "-" ]]; then
    echo "ERROR  $name has no recorded digest (run --record once, review, commit)"; fail=1
  elif [[ "$got" != "$digest" ]]; then
    echo "ERROR  $name digest mismatch: lock=$digest got=$got"; fail=1
  else
    echo "ok     $name  $sha"
  fi
done < "$LOCK"

if [[ $RECORD -eq 1 ]]; then cp "$NEWLOCK" "$LOCK"; fi
exit $fail
