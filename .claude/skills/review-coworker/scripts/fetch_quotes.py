"""독서노트에서 허용된 책의 필사만 읽어 출력한다. (읽기 전용)

접근 열쇠는 클라우드 환경의 네트워크 비밀값이 자동으로 붙인다.
그래서 이 환경 밖에서 실행하면 결과가 비어 있고, 오류로 끝난다.
"""
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

# 읽어도 되는 책. 추가하려면 독서노트에 적힌 제목 그대로 한 줄 넣는다.
BOOKS = [
    "데이터 분석과 비판적 사고",
]

ROOT = Path(__file__).resolve().parents[4]


def get(table, **params):
    html = (ROOT / "books/index.html").read_text(encoding="utf-8")
    url, key = re.search(r"createClient\(\s*'([^']+)',\s*'([^']+)'", html).groups()
    req = urllib.request.Request(
        f"{url}/rest/v1/{table}?{urllib.parse.urlencode(params)}", headers={"apikey": key}
    )
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.load(res)


def quotes_markdown():
    out = []
    for title in BOOKS:
        books = get("reading_books", select="id,title,author", title=f"eq.{title}")
        if not books:
            sys.exit(f"'{title}'을(를) 찾지 못했어요. 제목이나 접근 열쇠를 확인하세요.")
        for book in books:
            # '내 생각' 칸(thought)은 개인 기록이라 가져오지 않는다.
            logs = get("reading_logs", select="log_date,quote", book_id=f"eq.{book['id']}",
                       quote="neq.", order="log_date,created_at,id", limit=1000)
            out.append(f"# 『{book['title']}』 ({book['author']}) 필사 {len(logs)}개\n")
            out += [f"- ({x['log_date']}) {' '.join(x['quote'].split())}" for x in logs]
            out.append("")
    return "\n".join(out)


if __name__ == "__main__":
    print(quotes_markdown())
