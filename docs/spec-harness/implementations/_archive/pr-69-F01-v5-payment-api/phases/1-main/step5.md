# Step 5 — remove-connected-mocks

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

서버에 연결된 주문·결제의 mock을 지우고, 주문 내역·상세·취소가 쓰는 부분만 남긴다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F01-v5-payment-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F01-v5-payment-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F01-v5-payment-api/plan.md` — '구조 결정'의 mock과 `src/test/orders.ts` 줄, '복잡도·예외 기록'
- `docs/spec-harness/implementations/F01-v5-payment-api/spec.md` — P-FR-008
- `docs/spec-harness/implementations/F07-v7-order-api/spec.md` — P-FR-004, P-FR-005
- `src/mocks/orders.ts`, `src/mocks/payments.ts`, `src/mocks/cart.ts`와 각 테스트, `src/mocks/products.ts`
- `src/test/orders.ts`, `src/hooks/useCart.ts`, `src/hooks/useOrders.ts`, `src/router/index.test.tsx`
- `src/pages/orders/OrdersPage.test.tsx`, `src/pages/orders/OrderDetailPage.test.tsx`, `src/pages/orders/CancelResultPage.test.tsx`, `src/pages/products/ProductDetailPage.test.tsx`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- P-SCN-013 mock 결제창이 없고, 완료를 본 뒤 장바구니에서 빼는 요청이 나가지 않는다 (P-FR-008)
- F07-v7-order-api의 P-SCN-006 주문 내역·상세·취소 화면의 기존 테스트가 통과한다 (P-FR-004, P-FR-005)
- P-SCN-015 `npm run build`, `npm run lint`, `npm test`가 통과한다

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. `src/test/orders.ts`를 주문·결제의 상태를 스스로 갖는 가짜 서버로 바꾼다. 화면 테스트가 쓰는 만큼만 계약대로 답한다. 결제 키마다 어떤 결과(완료, 실패, 확인 중이었다가 확정, 결제사 장애)가 나올지 테스트가 고를 수 있어야 한다. 서버의 판정 규칙을 모두 흉내 내지 않는다.
2. `src/mocks/payments.ts`와 그 테스트, `src/mocks/orders.ts`의 주문 생성·진행 중인 주문·포기·주문을 만료시키는 처리, `src/mocks/cart.ts`의 `subtractOrderedItems`와 `settleMockOrders` 호출을 지운다. 처음부터 있는 주문과 내역·상세·취소, 환불이 시간이 지나 끝나는 것은 남긴다.
3. 내역·상세·취소 테스트가 여러 결제 상태의 주문을 만들 수 있도록 `src/mocks/orders.ts`에 주문을 더하는 함수 하나를 둔다.
4. 남는 mock이 쓰던 주문 생성·진행 중인 주문·결제의 응답 타입은 `src/mocks/`에서 정의한다. 내역·상세·취소의 응답 타입은 지금처럼 `src/api/`의 것을 쓴다.
5. 지운 mock 함수만 확인하던 테스트는 함께 지운다. 화면과 hook의 동작을 확인하던 테스트는 지우지 않고 새 가짜 서버로 옮긴다.
6. 결제 뒤 장바구니나 주문 내역까지 보는 테스트(`src/router/index.test.tsx`)는 서버가 바꿨을 상태를 테스트가 `src/mocks/cart.ts`와 `src/mocks/orders.ts`의 함수로 직접 만든다. 완료 뒤 장바구니를 한 번 다시 조회해 바뀐 수가 보인다는 단언은 남긴다.
7. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 화면과 hook의 동작을 바꾸기. mock을 가져오는 줄만 바꾼다. 이유: 이 step은 정리만 한다.
- 하지 마라: 쓰는 테스트가 없는 경우를 가짜 서버에 만들기. 이유: 쓰이지 않는 코드 때문에 고쳐야 할 곳이 늘어난다.
- 하지 마라: 화면에 보이는 것이 그대로인 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드(가짜 서버의 답)만 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 결제 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F07-…`, `F01-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F01-v5-payment-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test
npm run build
npm run lint
# expect: 1
test -f src/mocks/payments.ts
# expect: 1
test -f src/mocks/payments.test.ts
# expect: 1
grep -rnE 'createMockOrder|getMockInProgressOrder|abandonMockOrder|subtractOrderedItems|settleMockOrders|mocks/payments' src
# expect: 1
grep -nE "mocks/" src/test/orders.ts
# expect: 1
grep -nE "from '../api/payments'" src/mocks/orders.ts
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
