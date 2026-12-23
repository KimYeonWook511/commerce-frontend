# Step 2 — reissue-and-member-request

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

재발급을 한 파일에서만 보내 여러 탭과 늦은 응답에도 로그인이 맞게 이어지거나 끝나게 하고, 로그인이 필요한 요청을 보내는 함수 하나를 만든다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F03-v6-auth-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F03-v6-auth-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F03-v6-auth-api/spec.md` — P-FR-006, P-FR-007, P-FR-011, '공통 처리로 정한 상황'의 재발급
- `docs/spec-harness/implementations/F03-v6-auth-api/data-layer.md` — '재발급', '회원의 요청 보내기', '요청 규칙 지키기'
- `docs/spec-harness/implementations/F03-v6-auth-api/adr.md` — ADR-L2, ADR-L3
- `docs/spec-harness/implementations/F03-v6-auth-api/upstream/contract.md` — '식별'의 재발급이 겹친다, '요청 규칙'
- `src/api/auth.ts`, `src/api/client.ts`, `src/store/authStore.ts`와 `src/test/`의 가짜 인증 서버 — Step 1이 만든 것

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F03-SCN-014 두 탭이 함께 재발급하면 하나씩 보내고 둘 다 로그인된 채 이어진다 (F03-FR-007, F03-FR-009, F03-SC-003)
- F03-SCN-019 유효 시간이 지난 access token이면 재발급을 먼저 받고 새 토큰으로 요청을 한 번 보낸다 (F03-FR-009, F03-SC-003)
- F03-SCN-020 `UNAUTHORIZED`를 받고 재발급이 성공하면 로그인된 채 남는다. 다시 보내기로 고른 요청만 한 번 다시 나간다 (F03-FR-009, F03-SC-003)
- F03-SCN-021 `UNAUTHORIZED` 뒤 재발급이 모두 거부되면 로그인이 끝난다 (F03-FR-009)
- F03-SCN-030 기록이나 재발급의 회원이 요청을 시작한 회원과 다르면 보내지 않는다. 유효 시간이 지났을 때와, 응답을 기다리는 동안 다른 회원으로 로그인해 새 토큰이 있을 때도 같다 (F03-FR-011)
- F03-SCN-039 재발급이 계속 실패해도 로그인이 남고, 다음 재발급이 성공하면 이어진다 (F03-FR-015, F03-SC-003)
- F03-SCN-044 응답을 못 받은 뒤 다시 보낸 재발급이 모두 거부되면 로그인이 끝난다 (F03-FR-007, F03-FR-009, F03-FR-015, F03-FR-018)
- F03-SCN-047 재발급을 보낸 뒤 로그아웃하거나 다른 회원 또는 같은 회원으로 다시 로그인했으면 늦게 온 성공과 거부가 지금 로그인을 바꾸지 않는다 (F03-FR-011)
- F03-SCN-051 재발급이 끝내 `LOGIN_UNAVAILABLE`이면 요청을 보내지 않고 로그인이 남는다 (F03-FR-015, F03-FR-018, F03-SC-003)
- F03-SCN-053 두 탭의 재발급이 `LOGIN_UNAVAILABLE`을 받은 뒤 성공하면 둘 다 이어진다 (F03-FR-007, F03-FR-018, F03-SC-003)
- F03-SCN-055 두 탭의 재발급이 모두 거부되면 두 탭 모두 로그인이 끝난다 (F03-FR-007, F03-FR-009)
- F03-SCN-057 첫 재발급이 거부되고 다시 보낸 재발급이 성공하면 이어진다 (F03-FR-007, F03-FR-009, F03-SC-003)
- P-SCN-003 재발급의 회원 정보가 저장된 것과 다르면 받은 것으로 바뀐다. 다른 회원이면 결과가 `changed`다. 앱을 열 때 나가는지는 Step 4에서 확인한다 (P-FR-005)
- P-SCN-004 한 탭에서 여러 요청이 함께 기다려도 재발급은 하나만 나간다. 앞 로그인의 재발급이 도는 중이면 바뀐 회원의 요청은 새 재발급을 받는다 (P-FR-006)
- P-SCN-005 다시 보낸 요청도 `UNAUTHORIZED`를 받으면 더 보내지 않고 로그인은 남는다 (P-FR-006)
- P-SCN-006 거부가 아닌 4xx, 모르는 `code`, 모양이 어긋난 성공 응답은 3초 간격으로 3번 다시 보내고 로그인이 끝난 것으로 보지 않는다 (P-FR-007, P-FR-011)
- P-SCN-017 잠금을 10초 안에 얻지 못하면 보내지 않고 결과를 모름으로 센다. 10초가 지난 뒤 잠금이 풀려도 보내지 않는다 (P-FR-011)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/api/session.test.ts`와 `src/api/client.test.ts`에 테스트로 먼저 옮긴다. 두 탭은 `src/store/authStore.ts`와 `src/api/`의 모듈을 따로 두 번 불러와 같은 `localStorage`와 같은 잠금을 쓰게 흉내 낸다. 가짜 서버는 브라우저의 쿠키와 서버의 토큰 교체를 대신해 지금 유효한 refresh token을 기억하고, 응답이 오기 전에 겹쳐 온 재발급을 거부한다. 잠금을 넣지 않으면 겹친 재발급이 거부되는 것도 단언해, 이 테스트가 잠금을 실제로 확인하는지 보인다. 한 탭이 다시 보내기를 기다리는 동안(결과를 몰랐을 때와 거부됐을 때 모두) 다른 탭의 재발급이 먼저 나가는 것도 단언한다.
2. `src/api/session.ts`에 `reissue(): Promise<'continued' | 'changed' | 'ended' | 'unavailable'>`와 `setReissueLock(lock)`을 `data-layer.md`의 '재발급' 순서대로 만든다. 잠금은 재발급 한 번을 보내고 답을 받아 적용할 때까지만 쥔다. `setReissueLock`으로 넣는 잠금 함수는 기다림을 그만둘 신호(`AbortSignal`)를 받는다. 그만둔 뒤 잠금을 얻더라도 보내지 않는다.
3. 성공 응답은 잠금을 쥔 채 `continueLogin`으로 적용한다. 다른 회원의 응답이어서 그 회원으로 바꿨으면 결과는 `changed`다. 거부와 결과를 모름의 횟수는 따로 센다.
4. `src/api/client.ts`에 `requestAsMember(memberId, config, { resend })`와 `LoginError`를 `data-layer.md`의 '회원의 요청 보내기' 순서대로 만든다. 처음 보낼 때와 다시 보낼 때의 '보내기 직전 확인'은 같은 함수를 쓴다. `Authorization`에는 확인을 마친 뒤의 access token을 싣는다.
5. 횟수와 간격은 이름 붙인 상수 한 곳에 두고, 로그아웃이 같은 값을 쓸 수 있게 한다.
6. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: `UNAUTHORIZED`를 받은 요청을 기본으로 다시 보내기. 이유: 결제 승인은 구매자가 고를 때만 다시 보내야 한다.
- 하지 마라: 다시 보내기 전에 기다리는 동안 잠금을 쥐기. 이유: 숨은 탭이 쥔 채 멈추면 보고 있는 탭이 함께 멈춘다.
- 하지 마라: `REFRESH_TOKEN_REJECTED`가 아닌 응답으로 로그인을 끝내기. 이유: 서버가 답하지 못한 것만으로 멀쩡한 로그인이 사라진다.
- 하지 마라: 지금 로그인한 회원을 `requestAsMember` 안에서 요청의 회원으로 삼기. 이유: 앞 회원의 화면에서 누른 요청이 바뀐 회원의 것으로 나간다.
- 하지 마라: `requestAsMember`를 mock으로 남는 hook에 연결하기. 이유: 그 기능을 서버에 연결하는 작업이 따로 있다.
- 하지 마라: 비밀번호, 토큰, 이메일을 console, 오류 메시지, 테스트의 스냅숏에 남기기. 이유: 남이 읽을 수 있는 곳에 비밀 값이 남는다. 테스트의 이메일은 `example.com` 주소만 쓴다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰거나, `localStorage`를 `src/store/authStore.ts`와 이미 쓰고 있는 두 store 밖에서 쓰기. 이유: 세 폴더는 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F03-…`, `P-FR-…`, `P-SCN-…`, `ADR-L…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F03-v6-auth-api/upstream/`과 `src/mocks/`의 테스트 아닌 파일을 고치기. 이유: 가져온 기능 spec은 읽기만 하고, mock 화면은 전과 같이 동작해야 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/api/session.test.ts src/api/client.test.ts
npm test
npm run build
npm run lint
test -f src/api/session.test.ts
test -f src/api/client.test.ts
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks ':(exclude)src/mocks/*.test.ts'
```
