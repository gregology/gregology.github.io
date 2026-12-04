#!/bin/bash
# Signs all posts and every page with `signed: true` in its front matter, with the SLH-DSA
# private key whose public half is public_key.pem. Each file gets a detached signature beside
# it, <file>.sig. A file is signed when it has no .sig, or when its .sig no longer verifies
# because the file or the key has changed. --resign signs every file again.
#
#   GREGOLOGY_SIGNING_KEY=/path/to/private.key script/sign_content.sh [--resign]
#
# Needs OpenSSL 3.5 or later. macOS's own openssl is LibreSSL, which can't make these
# signatures, so Homebrew's openssl@3 is tried as well. Set OPENSSL to use another binary.

cd "$(dirname "$0")/.." || exit 1

public_key=public_key.pem
key=$GREGOLOGY_SIGNING_KEY
resign=false

fail() {
  echo "sign_content: $1" >&2
  exit 1
}

case "${1:-}" in
  "") ;;
  --resign) resign=true ;;
  *) fail "unknown option $1 (the only option is --resign)" ;;
esac

# The first openssl that can read the public key, which takes 3.5 or later
find_openssl() {
  local candidate
  for candidate in "${OPENSSL:-openssl}" /opt/homebrew/opt/openssl@3/bin/openssl /usr/local/opt/openssl@3/bin/openssl; do
    if "$candidate" pkey -pubin -in "$public_key" -noout >/dev/null 2>&1; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

has_signed_front_matter() {
  awk 'NR == 1 && $0 != "---" { exit }
       NR > 1 && $0 == "---" { exit }
       tolower($0) ~ /^signed:[[:space:]]*true[[:space:]]*$/ { found = 1; exit }
       END { exit !found }' "$1"
}

is_up_to_date() {
  [ -f "$1.sig" ] &&
    "$openssl" pkeyutl -verify -pubin -inkey "$public_key" -in "$1" -sigfile "$1.sig" >/dev/null 2>&1
}

# The passphrase reaches openssl through a pipe, so it is never in a command line,
# the environment or a file
with_passphrase() {
  printf '%s\n' "$passphrase" | "$@"
}

# Signs $1 into $2, and succeeds only if the new signature verifies
sign_file() {
  with_passphrase "$openssl" pkeyutl -sign -inkey "$key" -passin stdin -in "$1" -out "$2" 2>/dev/null &&
    "$openssl" pkeyutl -verify -pubin -inkey "$public_key" -in "$1" -sigfile "$2" >/dev/null 2>&1
}

openssl=$(find_openssl) ||
  fail "no openssl here can read $public_key. It takes OpenSSL 3.5 or later (macOS: brew install openssl@3), or set OPENSSL to the binary."

files=(_posts/*.md)
while IFS= read -r file; do
  [ -f "$file" ] && has_signed_front_matter "$file" && files+=("$file")
done < <(git ls-files --cached --others --exclude-standard -- '*.md' ':(exclude)_posts/')

pending=()
for file in "${files[@]}"; do
  if [ "$resign" = true ] || ! is_up_to_date "$file"; then
    pending+=("$file")
  fi
done

if [ ${#pending[@]} -eq 0 ]; then
  echo "0 signed, 0 failed, ${#files[@]} already up to date"
  exit 0
fi

[ -n "$key" ] || fail "set GREGOLOGY_SIGNING_KEY to the path of the private key"
[ -f "$key" ] || fail "there is no private key at $key"

passphrase=
if grep -q ENCRYPTED "$key"; then
  printf 'Passphrase for %s: ' "$key" >&2
  IFS= read -rs passphrase
  echo >&2
fi

derived=$(with_passphrase "$openssl" pkey -in "$key" -passin stdin -pubout 2>/dev/null) ||
  fail "can't read $key: the passphrase is wrong, or it isn't a private key"
[ "$derived" == "$("$openssl" pkey -pubin -in "$public_key" -pubout)" ] ||
  fail "$key is not the private key for $public_key"

# Signatures are made in a temporary folder and moved into place once they verify,
# so an interrupted run leaves no half-written .sig
tmp=$(mktemp -d) || exit 1
pids=()
trap 'rm -rf "$tmp"' EXIT
trap 'kill "${pids[@]}" 2>/dev/null; exit 130' INT TERM

# One signature takes a second or two of one core, so sign a core's worth at a time
jobs=$(getconf _NPROCESSORS_ONLN 2>/dev/null) || jobs=4
echo "signing ${#pending[@]} of ${#files[@]} files, $jobs at a time"

signed=0
failed=0
start=0
while [ "$start" -lt ${#pending[@]} ]; do
  batch=("${pending[@]:$start:$jobs}")
  pids=()
  for index in "${!batch[@]}"; do
    sign_file "${batch[$index]}" "$tmp/$index.sig" &
    pids+=($!)
  done

  for index in "${!batch[@]}"; do
    file=${batch[$index]}
    if wait "${pids[$index]}" && mv "$tmp/$index.sig" "$file.sig"; then
      echo "signed $file"
      signed=$((signed + 1))
    else
      echo "failed to sign $file" >&2
      failed=$((failed + 1))
    fi
  done
  start=$((start + jobs))
done

echo "$signed signed, $failed failed, $((${#files[@]} - ${#pending[@]})) already up to date"
[ "$failed" -eq 0 ]
