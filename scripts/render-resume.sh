#!/usr/bin/env bash
set -euo pipefail

site="$(cd "$(dirname "$0")/../site" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
pages="$(LC_ALL=C pdfinfo "$site/resume.pdf" | awk '/^Pages:/ {print $2}')"
if [[ "$pages" != 2 ]]; then
  echo "The overview has two page captions. Update them for this PDF before publishing." >&2
  exit 1
fi
pdftotext -bbox-layout "$site/resume.pdf" - | python3 "$(dirname "$0")/resume-text.py" "$work" "$site/resume.pdf"
# Render the thumbs and the reading copies directly from the same PDF.
for page in 1 2; do
  for size in thumb page; do
    width=448
    if [[ "$size" == page ]]; then width=1800; fi
    pdftoppm -f "$page" -l "$page" -singlefile -scale-to-x "$width" -scale-to-y -1 \
      -jpeg -jpegopt quality=88,optimize=y "$site/resume.pdf" "$work/$size-$page"
  done
done
if [[ "${1:-}" == --check ]]; then
  for asset in "$work"/*; do
    if ! cmp -s "$asset" "$site/resume-pages/${asset##*/}"; then
      echo "Outdated résumé asset: ${asset##*/}. Run scripts/render-resume.sh." >&2
      exit 1
    fi
  done
else
  mkdir -p "$site/resume-pages"
  mv "$work"/*.json "$work"/*.jpg "$site/resume-pages/"
fi
