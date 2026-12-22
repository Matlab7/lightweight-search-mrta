#!/bin/bash
# Build the AAMAS 2027 camera-ready paper (paper/main.pdf) and archival supplementary material (paper/supplement.pdf).
set -e
cd "$(dirname "$0")"
for doc in main supplement; do
  [ -f $doc.tex ] || continue
  pdflatex -interaction=nonstopmode -halt-on-error $doc.tex > /dev/null
  bibtex $doc > /dev/null || true
  pdflatex -interaction=nonstopmode -halt-on-error $doc.tex > /dev/null
  pdflatex -interaction=nonstopmode -halt-on-error $doc.tex > $doc.build.log
  grep -E "Warning.*(undefined|multiply)|Overfull \\\\hbox|LaTeX Error" $doc.log | head -20 || true
  if command -v pdfinfo >/dev/null 2>&1; then
    echo "$doc.pdf: $(pdfinfo $doc.pdf 2>/dev/null | grep Pages)"
  elif command -v python3 >/dev/null 2>&1; then
    pages=$(python3 -c "import pymupdf; d=pymupdf.open('$doc.pdf'); print(f'Pages:          {len(d)} ({d[0].rect.width:.0f}x{d[0].rect.height:.0f}pt)')" 2>/dev/null || true)
    echo "$doc.pdf: $pages"
  fi
done
