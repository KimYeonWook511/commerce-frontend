# 테스트는 Vitest와 Testing Library로 한다

- Status: superseded by [20261227-pr70-tests-see-sent-requests](20261227-pr70-tests-see-sent-requests.md)
- Date: 2026-12-04

## Context

테스트 도구가 없어 요청이 몇 번 나가는지, 어떤 멱등 키로 나가는지 확인할 방법이 없었다. 브라우저에서 직접 보면 요청이 두 번 나가도 화면이 같아 구분되지 않고, 나중에 깨져도 알 수 없다.

## Decision

Vitest, Testing Library, jsdom을 쓴다. 화면 테스트는 hook과 화면을 함께 돌리고 mock 함수가 불린 횟수와 인자를 본다.

## Consequences

- Vite 설정을 그대로 쓴다.
- CI의 Node 20에서 도는 버전을 쓴다. `vitest` 5와 `jsdom` 31로 올리려면 CI의 Node를 22 이상으로 올려야 한다.
