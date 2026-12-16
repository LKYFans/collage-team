#!/usr/bin/env bash
# Model-check the live team-leader protocol (model/LiveLeader.tla) and compare
# every result with what is expected. One command, ~1 minute, needs Java 11+.
#
#   .claude/skills/verify-live-team-leader/run.sh            all five checks
#   .claude/skills/verify-live-team-leader/run.sh code-safety   one check, by config name
#
# Exit 0: every check came out as expected (including known finding F1 still
# failing) and the covered code is unchanged since sync-commit. Exit 1: a check
# came out unexpectedly. Exit 3: checks as expected, but the covered code has
# changed since sync-commit (the model may no longer describe it).
# Full TLC output, counterexamples included, goes to .verify/formal/<time>/.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
MODEL="$HERE/model"

# Pinned TLA+ tools: download once, check the hash every time.
TLA_VERSION=v1.8.0
TLA_SHA256=b6cd3c359d6b9f5ee8af6699fb8e0e87606cbbff644954fbe79fd8f4b68da6f7
JAR="${TLA2TOOLS:-${XDG_CACHE_HOME:-$HOME/.cache}/tla/tla2tools-$TLA_VERSION.jar}"
if [ ! -f "$JAR" ]; then
  mkdir -p "$(dirname "$JAR")"
  echo "downloading tla2tools $TLA_VERSION"
  curl -fsSL -o "$JAR.part" "https://github.com/tlaplus/tlaplus/releases/download/$TLA_VERSION/tla2tools.jar"
  mv "$JAR.part" "$JAR"
fi
got="$( (sha256sum "$JAR" 2>/dev/null || shasum -a 256 "$JAR") | awk '{print $1}')"
[ "$got" = "$TLA_SHA256" ] || { echo "tla2tools.jar hash mismatch ($got); delete $JAR and retry" >&2; exit 1; }
command -v java >/dev/null || { echo "java not found: install a JDK 11+ (e.g. brew install openjdk / apt install default-jdk)" >&2; exit 1; }

# ---- drift: has the code the model describes changed since it was last confirmed?
# The coverage record lives in SKILL.md (sync-commit / covered-files / covered-functions).
field() { sed -n "s/^$1: //p" "$HERE/SKILL.md" | head -1; }
SYNC="$(field sync-commit)"; FILES="$(field covered-files)"; FUNCS="$(field covered-functions)"
drift=""
if ! git -C "$REPO" cat-file -e "$SYNC^{commit}" 2>/dev/null; then
  drift="sync commit $SYNC is not in this clone (fetch it, or re-confirm the model and move it)"
else
  changed="$(git -C "$REPO" diff --name-only "$SYNC" -- $FILES)"
  [ -z "$changed" ] || drift="covered files changed since $SYNC: $changed"
  pat="function ($(echo $FUNCS | tr ' ' '|'))\("
  for f in "$REPO"/supabase/migrations/*.sql; do
    rel="supabase/migrations/$(basename "$f")"
    case " $FILES " in *" $rel "*) continue ;; esac
    hits="$( (grep -oE "$pat" "$f" || true) | sed 's/function //; s/($//' | sort -u | tr '\n' ' ')"
    [ -z "$hits" ] || drift="${drift:+$drift; }$rel redefines ${hits% }"
  done
fi

OUT="$REPO/.verify/formal/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUT"
git -C "$REPO" rev-parse HEAD >"$OUT/commit.txt" 2>/dev/null || true

# config | expected | what it means
CHECKS=(
  "code-safety|pass|SQL as written: a leader is agreed (2) and a team is never stuck (3)"
  "code-finding|fail:LeaderRemovedOnlyByPresent|SQL as written: known finding F1 (1)"
  "fix|pass|proposed fix for F1: all three properties hold"
  "break-two-vote|fail:LeaderIsAgreed|sanity: property 2 catches confirm without the two-vote rule"
  "break-raw-leader|fail:TeamNeverStuck|sanity: property 3 catches a vote guard on leader_id"
)

only="${1:-}"
bad=0
for row in "${CHECKS[@]}"; do
  IFS='|' read -r cfg want what <<<"$row"
  [ -z "$only" ] || [ "$only" = "$cfg" ] || continue
  log="$OUT/$cfg.log"
  start=$(date +%s)
  # -noGenerateSpecTE: keep trace files out of the repo; the trace is in the log.
  java -XX:+UseParallelGC -cp "$JAR" tlc2.TLC -workers auto -noGenerateSpecTE \
    -metadir "$OUT/$cfg.states" -config "$MODEL/$cfg.cfg" "$MODEL/LiveLeader.tla" >"$log" 2>&1 || true
  rm -rf "$OUT/$cfg.states"
  secs=$(( $(date +%s) - start ))
  if grep -q "Model checking completed. No error has been found." "$log"; then
    got=pass
  elif v="$(grep -oE '(Invariant|Action property) [A-Za-z]+ is violated' "$log" | head -1)"; [ -n "$v" ]; then
    got="fail:$(awk '{print $(NF-2)}' <<<"$v")"
  else
    got="error"
  fi
  states="$(grep -oE '[0-9]+ distinct states found' "$log" | tail -1 | awk '{print $1}')"
  if [ "$got" = "$want" ]; then mark="ok  "; else mark="UNEXPECTED"; bad=1; fi
  printf '%-10s %-17s %-34s %6s states %4ss  %s\n' "$mark" "$cfg" "$got" "${states:-?}" "$secs" "$what"
  if [ "$got" != "$want" ]; then
    echo "           expected $want — see $log"
    [ "$got" = error ] && sed -n '/Error\|error\|Exception/{p}' "$log" | head -5 | sed 's/^/           /'
  fi
done
echo "full output: $OUT"
[ $bad = 0 ] || exit 1
if [ -n "$drift" ]; then
  echo "DRIFT: $drift"
  echo "The model was last confirmed at $SYNC. These results describe the model, not necessarily the code: compare the change with model/LiveLeader.tla (see the skill), then move sync-commit."
  exit 3
fi
echo "no drift: covered code unchanged since $SYNC"
