#!/usr/bin/env bash
# DOES THIS ADDRESS SERVE THIS BUILD OF THE BUYER SITE — asked twice by
# pwa-preview: of the rehearsal copy, before the site is touched, then of the
# site itself.
#
#   bash scripts/site-answers.sh <address> <folder of the build>
#
# An upload is not the rollout, so it asks again every five seconds, TRIES times
# at most (24 unless set). It passes when, in the same try:
#   · the front page is this build's, byte for byte;
#   · an address no shop has gets this build's 404 page, with a 404: the page
#     that sends every shared link on to its shop (the deep-link restore);
#   · asked the way WhatsApp asks it, that address gets the same page and the
#     header « x-apercu: inconnue »: the function in front of the shop links
#     (apps/buyer-pwa/apercu/worker.ts) ran, reached the shop service, and was
#     told « no such shop ». Any other value is a function that cannot reach it.
# It names no shop, holds no key and changes nothing.
set -euo pipefail

SITE="${1:?usage: site-answers.sh <address> <folder of the build>}"
BUILD="${2:?usage: site-answers.sh <address> <folder of the build>}"
UNKNOWN="$SITE/v/adresse-inconnue-du-controle"
BODY="$(mktemp)"
HEAD="$(mktemp)"
trap 'rm -f "$BODY" "$HEAD"' EXIT

sum() { sha256sum "$1" | cut -d' ' -f1; }
FRONT="$(sum "$BUILD/index.html")"
MISSING="$(sum "$BUILD/404.html")"
# The status of one ask (000 when there was no answer), its body and headers kept.
ask() { curl -sS -m 15 -D "$HEAD" -o "$BODY" -w '%{http_code}' "$@" 2>/dev/null || true; }

for try in $(seq 1 "${TRIES:-24}"); do
  CODE="$(ask "$SITE/")"
  if [ "$CODE" != "200" ] || [ "$(sum "$BODY")" != "$FRONT" ]; then
    SAW="HTTP $CODE, not yet this build"
  else
    CODE="$(ask "$UNKNOWN")"
    if [ "$CODE" != "404" ] || [ "$(sum "$BODY")" != "$MISSING" ]; then
      SAW="the front page is this build, the unknown path answered HTTP $CODE"
    else
      CODE="$(ask -A 'WhatsApp/2.0' "$UNKNOWN")"
      CARD="$(tr -d '\r' < "$HEAD" | sed -n 's/^[Xx]-[Aa]percu: *//p')"
      if [ "$CODE" = "404" ] && [ "$CARD" = "inconnue" ] && [ "$(sum "$BODY")" = "$MISSING" ]; then
        echo "ADDRESS OK — $SITE serves this build, an unknown path gets its 404 page, and its link previews reach the shop service."
        exit 0
      fi
      SAW="the pages are this build, asked as WhatsApp asks it answered HTTP $CODE, x-apercu ${CARD:-absent}"
    fi
  fi
  echo "attempt $try: $SAW"
  sleep 5
done
exit 1
