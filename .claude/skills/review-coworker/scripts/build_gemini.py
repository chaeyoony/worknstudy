"""Gemini에 올릴 스킬 zip을 만든다. 필사가 들어가므로 레포 밖에만 만든다."""
import sys
import zipfile
from pathlib import Path

from fetch_quotes import ROOT, quotes_markdown

SKILL = Path(__file__).resolve().parents[1]

if len(sys.argv) != 2:
    sys.exit("사용법: build_gemini.py <레포 밖 출력 폴더>")
out = Path(sys.argv[1]).resolve()
if out == ROOT or ROOT in out.parents:
    sys.exit("필사가 공개 레포에 올라가지 않도록 레포 밖 폴더를 지정하세요.")
quotes = quotes_markdown()
out.mkdir(parents=True, exist_ok=True)
path = out / "review-coworker.zip"
with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
    z.write(SKILL / "gemini/SKILL.md", "SKILL.md")
    z.write(SKILL / "references/criteria.md", "references/criteria.md")
    z.writestr("references/quotes.md", quotes)
print(path)
