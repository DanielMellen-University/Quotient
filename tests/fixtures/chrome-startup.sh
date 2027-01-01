#!/bin/bash
dir=$(dirname -- "$0")
count=$(wc -l < "$dir/launches")
profile=
for arg in "$@"; do
  case "$arg" in --user-data-dir=*) profile=${arg#--user-data-dir=};; esac
done
printf '%s\n' "$profile" >> "$dir/launches"
mode=$(sed -n "$((count + 1))p" "$dir/modes")
case "$mode" in
  exit)
    echo "simulated Chrome exit on attempt $((count + 1))" >&2
    exit 23
    ;;
  hang)
    echo "simulated Chrome hang on attempt $((count + 1))" >&2
    exec sleep 60
    ;;
  *)
    exec "$(cat "$dir/chrome-path")" "$@"
    ;;
esac
