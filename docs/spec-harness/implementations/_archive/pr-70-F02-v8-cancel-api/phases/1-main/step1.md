# Step 1 — cancel-request

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

구매자의 취소를 서버 계약대로 보내고 응답을 검사하는 API 함수를 만든다. hook과 화면은 아직 mock 그대로다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F02-v8-cancel-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F02-v8-cancel-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F02-v8-cancel-api/data-layer.md` — 'API 클라이언트', '요청 규칙 지키기'
- `docs/spec-harness/implementations/F02-v8-cancel-api/spec.md` — P-FR-001 ~ P-FR-005
- `docs/spec-harness/implementations/F02-v8-cancel-api/upstream/contract.md`, `docs/spec-harness/implementations/F02-v8-cancel-api/upstream/openapi.yaml` — `POST /orders/{orderId}/cancel`, 오류, 요청 규칙
- `docs/adr/20261223-pr66-request-as-member.md` — 로그인이 필요한 요청을 보내는 규칙
- `src/api/orders.ts`, `src/api/orders.test.ts`, `src/api/memberRequest.ts`, `src/api/client.ts`
- `src/test/authServer.ts`, `src/test/orders.ts`, `src/test/member.ts`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F02-SCN-001 api: 본문 없이 `Idempotency-Key`를 실어 보내고 계약의 항목을 받는다 (F02-FR-001, F02-FR-006, F02-FR-007, F02-SC-001)
- P-SCN-001 api: `UNAUTHORIZED`를 받으면 재발급 뒤 같은 취소 멱등 키로 한 번만 다시 나간다 (P-FR-004, F02-FR-013)
- P-SCN-002 api: 보내기 전이나 재발급을 기다리는 동안 다른 회원으로 바뀌면 취소가 나가지 않는다 (P-FR-001)
- P-SCN-005 api: 계약에 없는 `code`와 응답 검사 조건을 어긴 성공 응답을 받아들이지 않고, 던진 오류에 토큰, 이메일, 취소 멱등 키가 없다 (P-FR-005)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/api/orders.test.ts`에 테스트로 먼저 옮긴다. `data-layer.md`의 '오류' 표의 줄마다 던지는 오류를 확인하고, 10초 안에 응답이 없는 경우와 재발급을 기다리는 동안 `isWanted`가 거짓이 되어 나가지 않는 경우도 넣는다.
2. `src/api/orders.ts`에 `cancelOrder(memberId, orderId, cancelIdempotencyKey, { isWanted })`를 만든다. `data-layer.md`의 표대로 보내고 이미 있는 `parseOrderCancelResult`로 검사해, `null`이면 `MalformedResponseError`를 던진다.
3. `src/test/orders.ts`에 취소의 경로, 성공 응답을 만드는 함수, 보낸 취소와 그 취소 멱등 키를 꺼내는 함수를 더한다. 이 파일에는 화면을 거치지 않고 주문을 취소하는 도우미 `cancelOrder`가 이미 있다. 새 API 함수와 이름이 같으니 섞이지 않게 한다.
4. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 본문에 빈 객체나 품목을 싣기. 이유: 품목을 고르지 않은 취소는 본문이 없고, 다시 보내는 취소의 품목이 앞 취소와 같아야 한다.
- 하지 마라: hook과 화면을 바꾸기. 이유: 다음 step이 한다.
- 하지 마라: 화면에 보이는 것이 그대로인 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드는 바꾸고, 단언은 mock 함수 호출을 확인하던 것만 보낸 요청을 확인하게 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 취소 멱등 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F08-…`, `F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F02-v8-cancel-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/api/orders.test.ts
grep -nE "export const cancelOrder\b" src/api/orders.ts
npm test
npm run build
npm run lint
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
