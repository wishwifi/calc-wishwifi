# calc.wishwifi.com

2026~2027년 공시 요율과 개정 세법으로 계산하는 무료 금융·세금·복지 계산기 7종 정적 사이트입니다.
주담대·DSR, 연말정산 연금저축·IRP, 연봉 실수령액, 적립식 복리·퇴직금, 2027 연말정산 달라진 공제, 2027 기준 중위소득·복지 자격, 2027 실수령액.

## 배포

- Netlify 팀 `youarevoters` / 사이트 `calc-wishwifi` → https://calc-wishwifi.netlify.app
- 커스텀 도메인: https://calc.wishwifi.com (호스팅케이알 CNAME)
- 이 폴더가 곧 배포본입니다. 생성기는 `work/calc`(build.py·pages.py)에 있고, `python3 pages.py`로 이 폴더를 다시 만듭니다.

## 구성

- `assets/app.js` — 계산 로직 전체. 입력값은 서버로 전송하지 않고 브라우저에서만 계산합니다.
- `assets/share.js` — 공유 바. 카카오톡·모바일 기본 공유(`navigator.share`), 링크 복사(토스트 안내), X 공유. 모바일 360~430px에서 줄바꿈되도록 flex로 배치했습니다.
- `assets/style.css` — 공통 스타일.
- `ads.txt`, `robots.txt`, `sitemap.xml`, `_headers` — 애드센스·검색·보안 헤더 설정.

## 애드센스

`ca-pub-8530756154544319` (wishwifi.com 승인 계정의 하위 도메인으로 운영)
