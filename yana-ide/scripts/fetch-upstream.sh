#!/usr/bin/env bash
# Gets Code-OSS at the commit pinned in upstream.lock into DIR, trying again when GitHub is busy (HTTP 429 or 5xx).
# Usage: fetch-upstream.sh DIR
# YANA_UPSTREAM_REPO overrides the repository address (tests use a local folder). YANA_FETCH_ATTEMPTS (default 4) and
# YANA_FETCH_WAIT (default 60 seconds, multiplied by the attempt number) tune the retries.
set -euo pipefail

IDE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# retry ATTEMPTS WAIT COMMAND...: runs the command until it succeeds, waiting WAIT, 2*WAIT, ... between tries.
retry() {
	local attempts="$1" wait_seconds="$2" n=1
	shift 2
	until "$@"; do
		if ((n >= attempts)); then
			echo "[fetch-upstream] giving up after $n attempts: $*" >&2
			return 1
		fi
		echo "[fetch-upstream] attempt $n failed, waiting $((wait_seconds * n))s before the next one" >&2
		sleep "$((wait_seconds * n))"
		n=$((n + 1))
	done
}

main() {
	local dir="${1:?usage: fetch-upstream.sh DIR}" repo commit actual
	# a carriage return from a CRLF checkout must never become part of the address or the commit
	repo="${YANA_UPSTREAM_REPO:-$(grep '^repo=' "$IDE_DIR/upstream.lock" | cut -d= -f2 | tr -d '\r')}"
	commit="$(grep '^commit=' "$IDE_DIR/upstream.lock" | cut -d= -f2 | tr -d '\r')"
	[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo "[fetch-upstream] upstream.lock holds no 40-character commit" >&2; exit 1; }

	git init -q "$dir"
	git -C "$dir" remote add origin "$repo" 2>/dev/null || git -C "$dir" remote set-url origin "$repo"
	# Already here (a cached copy of the repository was restored)? Then GitHub is not asked at all.
	if git -C "$dir" cat-file -e "${commit}^{commit}" 2>/dev/null; then
		echo "[fetch-upstream] $commit is already in $dir, no download needed"
	else
		retry "${YANA_FETCH_ATTEMPTS:-4}" "${YANA_FETCH_WAIT:-60}" git -C "$dir" fetch --depth 1 origin "$commit"
	fi
	# -f: a cached .git already points at this commit, and without it git sees "nothing to switch" and writes no files
	git -C "$dir" checkout -q -f --detach "$commit"
	actual="$(git -C "$dir" rev-parse HEAD)"
	if [[ "$actual" != "$commit" ]]; then
		echo "[fetch-upstream] got $actual, upstream.lock pins $commit" >&2
		exit 1
	fi
	echo "[fetch-upstream] Code-OSS $commit is in $dir"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; fi
