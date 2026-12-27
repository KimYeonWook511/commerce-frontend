# Step 1 — cart-request

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

장바구니의 조회·담기·수량 변경·삭제를 서버 계약대로 보내고 응답을 검사하는 API 함수를 만든다. hook과 화면은 아직 mock 그대로다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F06-v6-cart-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F06-v6-cart-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F06-v6-cart-api/data-layer.md` — 'API 클라이언트', '요청 규칙 지키기'
- `docs/spec-harness/implementations/F06-v6-cart-api/spec.md` — P-FR-001 ~ P-FR-004
- `docs/spec-harness/implementations/F06-v6-cart-api/upstream/contract.md`, `docs/spec-harness/implementations/F06-v6-cart-api/upstream/openapi.yaml` — 장바구니 요청 네 개와 오류
- `docs/adr/20261223-pr66-request-as-member.md` — 로그인이 필요한 요청을 보내는 규칙
- `src/api/cart.ts`, `src/api/cart.test.ts`, `src/api/memberRequest.ts`, `src/api/client.ts`
- `src/api/orders.ts`, `src/api/orders.test.ts` — 같은 방식으로 이미 연결된 함수와 테스트
- `src/test/authServer.ts`, `src/test/orders.ts`, `src/test/member.ts` — 가짜 서버와 로그인 도우미

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F06-SCN-001 api: 상품 번호와 넣는 수량을 싣고 장바구니 수량과 장바구니 상품 수를 받는다 (F06-FR-001, F06-SC-001)
- F06-SCN-006 api: 상품이 25개인 조회 응답을 받아들인다 (F06-FR-003, F06-SC-005)
- F06-SCN-009 api: 살 수 있는지의 값에 따라 빠지거나 더해지는 값이 있는 응답을 받아들인다 (F06-FR-005, F06-FR-011, F06-FR-013)
- F06-SCN-011 api: 바꿀 수량을 싣고 장바구니 수량과 장바구니 상품 수를 받는다 (F06-FR-006, F06-SC-001)
- F06-SCN-013 api: 상품 번호 여러 개를 쉼표로 이은 한 요청으로 보내고 장바구니 상품 수를 받는다 (F06-FR-007, F06-SC-001)
- F06-SCN-030 api: 담기·수량 변경의 응답에서 장바구니 수량이 1 이상인데 장바구니 상품 수가 0이어도 받아들인다 (F06-FR-001, F06-FR-013)
- P-SCN-001 api: 네 요청은 `UNAUTHORIZED`를 받으면 재발급 뒤 한 번만 다시 나간다. 담기·수량 변경·삭제가 응답을 받지 못했거나 `INTERNAL_ERROR`를 받으면 다시 나가지 않는다 (P-FR-003)
- P-SCN-002 api: 보내기 전이나 재발급을 기다리는 동안 다른 회원으로 바뀌면 네 요청이 나가지 않는다 (P-FR-001)
- P-SCN-007 api: 10초 안에 응답이 없으면 응답을 받지 못한 것으로 다룬다 (P-FR-002)
- P-SCN-009 api: 계약에 없는 `code`와 응답 검사 조건을 어긴 성공 응답을 받아들이지 않고, 던진 오류의 메시지와 stack에 `code`·토큰·이메일이 없다 (P-FR-004)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/api/cart.test.ts`에 테스트로 먼저 옮긴다. `data-layer.md`의 '오류' 표의 줄마다 함수가 무엇을 던지는지 확인하는 테스트를 하나 이상 둔다. 이미 있는 `parse…` 함수의 테스트가 확인하는 값은 되풀이하지 않는다.
2. `src/test/cart.ts`를 만들어 네 요청의 메서드와 경로, 성공 응답과 오류 응답을 만드는 함수를 둔다. 이름은 `src/test/orders.ts`에 이미 있는 것과 같은 방식으로 짓는다.
3. `src/api/cart.ts`에 `getCart`·`addCartItem`·`changeCartItemQuantity`·`removeCartItems`를 `data-layer.md`의 표대로 만든다. 모두 `requestData`를 거치고 `resend: true`다. 응답은 이미 있는 `parseCart`·`parseCartItemChange`·`parseCartItemCount`로 검사하고, `null`이면 `MalformedResponseError`를 던진다.
4. `CartError`의 메시지에 `code`를 넣지 않는다. 다른 API의 오류 클래스와 같은 방식으로 한다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: `CART_ERROR_CODES`와 실패 분류에서 `UNAUTHORIZED`를 빼기, hook과 화면을 바꾸기. 이유: 화면을 연결하는 다음 step이 함께 바꾼다.
- 하지 마라: 화면에 보이는 것이 바뀌지 않는 동작을 확인하는 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드는 바꾸고, 단언은 mock 함수 호출을 확인하던 것만 보낸 요청을 확인하게 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일을 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F06-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F06-v6-cart-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/api/cart.test.ts
grep -nE "export const getCart\b" src/api/cart.ts
grep -nE "export const addCartItem\b" src/api/cart.ts
grep -nE "export const changeCartItemQuantity\b" src/api/cart.ts
grep -nE "export const removeCartItems\b" src/api/cart.ts
npm test
npm run build
npm run lint
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
