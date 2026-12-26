# Step 4 — remove-mocks

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

`src/mocks/`를 지우고, 테스트가 쓰는 상품 데이터를 `src/test/`로 옮긴다. 화면의 동작은 바뀌지 않는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F06-v6-cart-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F06-v6-cart-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F06-v6-cart-api/spec.md` — P-FR-007
- `docs/spec-harness/implementations/F06-v6-cart-api/plan.md` — '구조 결정'의 `src/mocks/`, `src/test/`
- `docs/adr/20261227-pr70-tests-see-sent-requests.md` — 테스트가 볼 것
- `src/mocks/` 전체, `src/test/products.ts`, `src/test/cart.ts`, `src/test/orders.ts`와 `mocks/products`를 가져오는 테스트

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- P-SCN-016 명령: `src/mocks/`가 없고 이를 가져오는 코드가 없다. 웹이 맡는 것을 보던 테스트는 가짜 서버로 나간 요청을 보는 테스트로 남아 있다 (P-FR-007)
- 기존 동작 유지: 화면 테스트의 단언이 그대로 통과한다

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 상품 데이터와 이를 찾고 바꾸고 되돌리는 함수를 `src/test/products.ts`로 옮긴다. 옮기는 것과 `src/test/`에 이미 있는 것(`mockProductAnswer`, `answerMockProducts`)의 이름에서 `mock`을 빼고, 쓰는 곳이 없는 함수와 값은 옮기지 않는다. 테스트마다 상품을 처음 상태로 되돌리는 것은 지금과 같다.
2. `src/mocks/cart.test.ts`를 지우기 전에 아래 표의 항목을 '옮긴 곳'의 테스트가 확인하는지 하나씩 보고, 없으면 그 테스트 파일에 더한다.

   | mock 테스트가 보던 것 | 옮긴 곳 |
   | --- | --- |
   | 담기·수량 변경·삭제의 응답에 실린 장바구니 수량과 장바구니 상품 수 | `src/api/cart.test.ts` |
   | 여러 상품을 한 번에 지우기, 상품이 25개인 조회 | `src/api/cart.test.ts` |
   | 살 수 있는지 네 값이 모두 있는 응답의 모양 | `src/api/cart.test.ts` |
   | 받은 순서, 다시 조회해 받은 가격, 다른 곳에서 지운 상품이 다음 조회에 없음 | `src/pages/cart/CartPage.test.tsx` |
   | 판매 종료인 상품의 수량 변경 | `src/pages/cart/CartPage.test.tsx` |
   | 회원마다 나뉜 장바구니 | `src/hooks/useCart.test.ts`, `src/pages/cart/CartPage.test.tsx` |
3. 아래는 서버의 판정이나 mock 자체만 보던 테스트라 옮기지 않고 뺀다.
   - 더한 장바구니 수량과 넣는 수량의 범위, 품절·판매하지 않는 상품·없는 상품 번호의 거부, 판매 종료인 상품을 다시 담을 때의 거부, 재고보다 많이 담기, 잘못된 요청의 거부
   - 20개가 담긴 장바구니의 판정, 19개로 줄어든 뒤의 담기
   - 담은 순서와 다시 담은 상품의 자리, 지웠다가 다시 담은 상품의 자리, 같은 순서로 되풀이되는 조회, 상품의 상태에 따라 살 수 있는지를 정하는 것
   - 바꿀 수량의 범위, 장바구니에 없는 상품과 정수가 아닌 수량의 거부, 상품 번호 없는 삭제의 거부, 25개를 한 번에 지우기
   - 다른 회원의 수량 변경과 삭제로 장바구니가 바뀌지 않는 것, 잇달아 온 담기의 처리, 거부 이유가 겹칠 때의 순서
   - 받은 값을 고쳐도 mock의 장바구니가 바뀌지 않는 것, `src/mocks/products.test.ts`의 세 테스트
4. `src/mocks/`를 가져오던 파일을 모두 바꾸고 폴더를 지운다.
5. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 테스트를 지워서 통과시키기. 뺄 수 있는 것은 구현 지시에 적은 것뿐이다. 이유: 웹이 맡는 확인이 조용히 사라진다.
- 하지 마라: 담기·수량 변경·삭제를 거부하는 mock의 판정을 `src/test/`로 옮기기. 이유: 흉내 낸 판정을 확인해도 서버가 맞는지 알 수 없다.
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
# expect: 1
test -e src/mocks
# expect: 1
grep -rnE "mocks/" src
# expect: 1
grep -rnE "MockProduct|MockCart|mockProduct" src
npm test
npm run build
npm run lint
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F0[0-9]-|P-FR-|P-SCN-' src
```
