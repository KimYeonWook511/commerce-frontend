# 테스트는 Vitest와 Testing Library로 하고, 서버에 연결한 기능은 가짜 서버로 나간 요청을 본다

- Status: accepted
- Date: 2026-12-27

## Context

[20261204-pr46-vitest-testing-library](20261204-pr46-vitest-testing-library.md)를 대체한다. 그 ADR은 모든 화면이 mock으로 돌 때 정해, 화면 테스트가 mock 함수가 불린 횟수와 인자를 보게 했다. 서버에 연결한 기능은 mock 함수가 없어졌고, 멱등 키가 실린 헤더나 재발급 뒤 다시 보낸 요청은 실제로 나간 HTTP 요청을 봐야 확인할 수 있다.

## Decision

- 테스트는 Vitest와 Testing Library로 한다. Vitest, Testing Library, jsdom을 쓴다.
- 화면 테스트는 hook과 화면을 함께 돌리고, 서버에 연결한 기능이면 `src/test/`의 가짜 서버로 나간 요청의 주소·헤더·본문·횟수를 본다.
- 아직 연결하지 않아 mock으로 도는 기능은 mock 함수가 불린 횟수와 인자를 본다. 서버에 연결할 때 가짜 서버를 보도록 바꾼다.
- CI의 Node 20에서 도는 버전을 쓴다. `vitest` 5와 `jsdom` 31로 올리려면 CI의 Node를 22 이상으로 올려야 한다.
- Vite 설정을 그대로 쓴다.

## Consequences

- 요청을 만드는 코드와 응답을 검사하는 코드까지 화면 테스트가 함께 확인한다.
- 가짜 서버의 응답은 손으로 맞춘 것이라, 실제 서버와 맞는지는 로컬 서버에 붙여 따로 확인해야 한다.
