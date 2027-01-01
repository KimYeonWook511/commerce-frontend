# Step 1 — admin-refund-api

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

운영자 환불 대상의 목록 조회와 운영자 환불 요청을 만들고, 응답을 검사해 결과와 실패를 가른다. 화면은 바뀌지 않는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F02-v8-admin-refunds`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 관리자 코드, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — P-FR-003, P-FR-005, P-FR-007, P-FR-008, P-FR-011, P-FR-012
- `<S>/data-layer.md` — 'API 클라이언트'
- `<S>/upstream/contract.md` — '상태값', '오류', '요청 규칙'
- `<S>/upstream/openapi.yaml` — `/admin/refunds`, `/admin/refunds/{refundId}/retry`와 그 schema
- `src/api/admin/stocks.ts`와 그 테스트 — 오류 class, 실패 분류, 응답 검사의 짜임
- `src/api/memberRequest.ts`, `src/api/client.ts`, `src/api/errors.ts` — `requestData`, `LoginError`, 응답을 받지 못한 오류
- `src/test/authServer.ts` — 가짜 서버와 제한 시간

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F02-SCN-043 api: 주소에 적힌 페이지 번호를 잘못된 값도 그대로 보내고, 없으면 싣지 않는다 (F02-FR-015, P-FR-012)
- F02-SCN-046 api: `REFUND_NOT_FOUND`, `REFUND_NOT_RETRYABLE`, `INVALID_REQUEST`가 운영자 환불할 수 없음으로 분류된다 (F02-FR-016)
- P-SCN-005 운영자 환불은 29초 뒤에 온 답을 받고, 30초 안에 답이 없으면 결과를 모르는 것으로 끝난다. 답이 없는 요청이 30초 직전까지 끝나지 않고 30초에 끝난다. 목록 조회의 제한 시간은 10초다 (P-FR-007)
- P-SCN-009 api: 계약의 모양과 다른 응답을 거른다. 완료가 아닌 것을 완료로 돌려주지 않는다. 오류를 펼쳐도 받은 값이 보이지 않는다 (P-FR-011, P-FR-005)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/api/admin/refunds.test.ts`에 테스트로 먼저 옮긴다. '응답 검사' 표는 값마다 어긋난 응답의 테스트를, '실패 분류'의 두 표는 줄마다 테스트를 둔다. `code`가 없는 오류 응답이 목록에서는 `failed`, 운영자 환불에서는 `unknown`이고 `outsideContract`가 `false`인 것도 확인한다. 가짜 서버는 답이 없을 때만 제한 시간을 적용하므로, 30초는 `stocks.test.ts`가 10초를 보는 것처럼 30초 직전과 30초가 된 때를 나눠 확인한다.
2. `requestData`의 선택 항목에 `timeoutMs`를 더한다. 주지 않으면 지금처럼 10초다.
3. `src/api/admin/refunds.ts`에 계약의 타입과 `getAdminRefunds`, `retryAdminRefund`를 만든다. 둘 다 `requestData`로 보내고 `resend: true`를 준다. `retryAdminRefund`는 `isWanted`를 받아 넘기고 본문과 멱등 키를 싣지 않는다.
4. `AdminRefundError`, `classifyAdminRefundQueryError(error)`, `classifyAdminRefundRetryError(error)`를 만든다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다(P-FR-015).

## 주의사항

- 하지 마라: 성공 상태(200)만 보고 완료로 돌려주기. 이유: 완료되지 않은 환불도 200으로 온다. 완료로 보이면 구매자의 돈이 돌아가지 않은 채 잊힌다.
- 하지 마라: 받은 `code`나 응답 값을 오류 메시지에 넣기. 이유: hook이 이 오류를 console에 남기는데, 계약 밖 응답에는 무엇이 들었는지 모른다.
- 하지 마라: HTTP 상태로 오류를 가르기. 이유: 서버 앞단이 준 404를 없는 환불로 읽게 된다. `code`로 가른다.
- 하지 마라: `openedAt`에 시간대가 없다고 거르기. 이유: 그런 값도 시각으로 읽을 수 있고, 거르면 목록 전체가 보이지 않는다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 관리자 상품과 재고 화면, 구매자의 취소 동작을 바꾸기. 이유: 이번 작업의 범위가 아니다. 이 동작을 보는 이미 있는 테스트의 기대값도 그대로 둔다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 실제 결제사에 취소가 나갈 수 있다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/api
test -f src/api/admin/refunds.test.ts
npm test
npm run lint
npm run build
git diff --quiet "$(git merge-base develop HEAD)" -- docs/architecture.md docs/conventions docs/adr
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F02-|P-FR-|P-SCN-' src
# expect: 1
grep -rnE "(from |import\()'[^']*/admin(/|')" src --include='*.ts' --include='*.tsx' --exclude='*.test.ts' --exclude='*.test.tsx' --exclude-dir=admin --exclude-dir=test | grep -v '^src/router/index.tsx:'
```
