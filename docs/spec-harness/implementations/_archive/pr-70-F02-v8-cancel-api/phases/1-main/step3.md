# Step 3 — remove-order-mock

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

주문 mock을 지운다. 주문 내역과 취소의 테스트는 가짜 서버가 스스로 기억하는 주문으로 돈다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F02-v8-cancel-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F02-v8-cancel-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F02-v8-cancel-api/plan.md` — '구조 결정'
- `docs/spec-harness/implementations/F02-v8-cancel-api/spec.md` — P-FR-009
- `src/mocks/orders.ts`, `src/mocks/orders.test.ts`, `src/mocks/products.ts`
- `src/test/orders.ts`, `src/test/products.ts`
- `src/hooks/useOrders.test.ts`, `src/pages/orders/`, `src/pages/auth/`, `src/components/auth/AuthRoot.test.tsx`, `src/router/`의 테스트 — `src/mocks/orders`를 가져오는 곳

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- P-SCN-011 `src/mocks/orders.ts`와 그 테스트가 없고, 이를 가져오는 코드가 없다. `npm run build`, `npm run lint`, `npm test`가 통과한다 (P-FR-009)
- F02-SCN-031 화면: 처음 취소가 처리됐지만 응답만 잃었으면 다시 보낸 취소의 결과가 보인다. 가짜 서버가 바뀐 뒤에도 같다 (F02-FR-003)
- 그 밖의 테스트는 기존 동작 유지

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. `src/test/orders.ts`의 `runOrderServer`가 취소에도 답하게 한다. 같은 회원의 같은 취소 멱등 키면 새로 취소하지 않고 처음 취소의 환불 금액과 지금 환불 상태를 돌려준다. 결제 완료가 아닌 주문은 `ORDER_NOT_CANCELLABLE`, 남의 주문과 없는 주문은 `ORDER_NOT_FOUND`다. 취소한 주문은 목록과 주문 상세에 전부 취소와 취소 환불로 보인다.
2. mock 주문으로 답하던 임시 도우미를 지우고, 그것을 쓰던 테스트를 가짜 서버의 주문이나 직접 준 응답으로 바꾼다. 테스트에 필요한 주문은 이미 있는 `placeOrder`처럼 화면을 거치지 않고 만드는 도우미로 준비한다.
3. `src/mocks/orders.ts`와 `src/mocks/orders.test.ts`를 지우고, `resetMockOrders`만 부르던 테스트에서는 그 호출을 지운다.
4. `src/mocks/products.ts`에 주문 mock만 쓰던 것이 남았으면 지운다. 장바구니 mock이나 테스트가 쓰는 것은 남긴다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 서버의 판정을 테스트 도우미에 모두 옮기기. 테스트가 쓰는 판정만 둔다. 이유: 서버가 확인하는 것을 웹의 테스트가 다시 만들면 고칠 곳만 늘어난다.
- 하지 마라: 지우는 `src/mocks/orders.test.ts`의 테스트를 가짜 서버의 테스트로 옮기기. 이유: 서버의 동작을 흉내 내던 mock을 확인하는 테스트라, 화면이 기대는 동작이 아니다.
- 하지 마라: `src/hooks/`, `src/pages/`, `src/components/`의 앱 코드를 바꾸기. 이유: 이 step은 mock과 테스트만 정리한다. 앱 코드를 고쳐야 통과한다면 앞 step의 결함이니 `blocked`로 알린다.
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
# expect: 1
test -f src/mocks/orders.ts
# expect: 1
test -f src/mocks/orders.test.ts
# expect: 1
grep -rnE "mocks/orders|MockOrder" src
test -f src/mocks/products.ts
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
