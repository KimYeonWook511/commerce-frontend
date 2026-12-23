# Step 4 — refetch-orders-after-approval

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

결제의 승인 응답을 받으면 돌고 있던 목록과 주문 상세 조회를 버리고 새로 조회해, 방금 결제한 주문이 주문 내역에 보인다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F08-v5-order-history-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F08-v5-order-history-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F08-v5-order-history-api/data-layer.md` — '요청 규칙 지키기'의 '반영 지연 없음'
- `docs/spec-harness/implementations/F08-v5-order-history-api/plan.md` — '구조 결정'
- `docs/spec-harness/implementations/F08-v5-order-history-api/spec.md` — '정상 흐름' 1
- `src/hooks/usePayments.ts` — 승인 요청과 `refetchCart`. 이미 이 방식으로 장바구니를 다시 조회한다
- `src/hooks/useOrders.ts`, `src/hooks/useOrders.test.ts` — '주문 내역 다시 조회'
- `src/router/index.test.tsx`, `src/test/orders.ts`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F08-SCN-020 화면: 결제 결과를 받은 뒤 주문 내역으로 가면 다시 조회해 그 주문이 보인다. hook: 승인 응답보다 먼저 나간 목록과 주문 상세의 첫 조회가 늦게 답해도 그 값을 쓰지 않고 새로 조회한다 (F08-FR-002, F08-FR-008, F08-SC-001)
- P-SCN-006 화면: 결제 결과, 주문 내역, 주문 상세를 뒤로 가기·앞으로 가기·새로고침으로 오가면 로딩이 끝나고 다시 조회한 값과 할 수 있는 동작이 보인다 (P-FR-006, F08-FR-002)
- P-SCN-008 `npm run build`, `npm run lint`, `npm test`가 통과한다

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 hook 테스트와 화면 테스트로 먼저 옮긴다. hook 테스트는 목록과 주문 상세의 첫 조회를 답하지 않은 채 붙잡아 두고, 승인 응답을 받은 뒤 옛 값으로 답하게 해 화면이 쓰는 값이 새 조회의 것인지 본다.
2. `src/hooks/useOrders.ts`에 그 회원의 목록과 주문 상세 가운데 돌고 있던 조회를 버리고(`cancelQueries`) 주문 query를 무효로 만드는(`invalidateQueries`) 함수를 만들어 `usePayments.ts`의 승인 응답 처리에서 부른다. 주문서의 진행 중인 주문 조회(`GET /orders/in-progress`)는 버리지 않고 지금처럼 무효로만 만든다.
3. `src/test/orders.ts`의 `runOrderServer`가 목록과 주문 상세에도 답하게 한다. 승인 요청까지 간 주문만 나중에 만든 것부터 돌려주고, 구분은 결제와 취소 상태로 정한다. 남의 주문과 없는 주문은 `ORDER_NOT_FOUND`다. 결제 화면을 거친 주문을 여는 라우터 테스트가 이것을 쓴다.
4. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 받은 값이 없는 조회를 `invalidateQueries`만으로 다시 부르려 하기. 이유: TanStack Query는 첫 조회가 돌고 있으면 새로 시작하지 않아, 늦게 온 옛 값이 화면에 남는다.
- 하지 마라: 결제 상태 조회의 응답에도 같은 처리를 더하기. 이유: 결제 상태 조회는 결제 결과 화면이 떠 있을 때만 나가 주문 내역 조회와 겹치지 않는다고 보고 넣지 않기로 했다.
- 하지 마라: 취소의 응답 처리를 바꾸기. 이유: `F02-v8-cancel-api`가 한다.
- 하지 마라: 화면에 보이는 것이 그대로인 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드는 바꾸고, 단언은 mock 함수 호출을 확인하던 것만 보낸 요청을 확인하게 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 취소 멱등 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F08-…`, `F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F08-v5-order-history-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/hooks/useOrders.test.ts src/hooks/usePayments.test.ts src/router/index.test.tsx
grep -n "cancelQueries" src/hooks/useOrders.ts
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
