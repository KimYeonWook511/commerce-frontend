# Step 3 — product-detail

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

상품 상세가 서버의 상품을 보이고, 품절로 보이면 주문하기와 담기를 막고, "목록으로"가 보던 목록으로 돌아간다. 주문서는 아직 mock 상품 그대로다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F04-v5-product-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F04-v5-product-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F04-v5-product-api/spec.md` — '정상 흐름' 5~8, P-FR-003, P-FR-006, P-FR-009, '공통 처리로 정한 상황'과 그 아래 두 문단
- `docs/spec-harness/implementations/F04-v5-product-api/screens.md` — '목록의 조건과 돌아갈 목록', '상품 상세', '대표 사진', '계약 오류 → 화면 반응'
- `docs/spec-harness/implementations/F04-v5-product-api/data-layer.md` — '실패 분류', 'hook'
- `src/api/products.ts`, `src/hooks/useProducts.ts`, `src/components/product/` — 앞 step이 만든 것
- `src/pages/products/ProductDetailPage.tsx`, `src/pages/products/ProductDetailPage.test.tsx`
- `src/components/cart/useCartAddition.ts`, `src/components/cart/AddToCartButton.tsx` — 담기의 답과 안내
- `src/components/order/orderIdParam.ts` — 주소의 번호를 읽는 방식
- `src/components/auth/returnTo.ts` — 로그인 화면이 돌아갈 화면의 state를 되돌려 주는 방식
- `src/router/index.test.tsx`, `src/test/app.tsx`, `src/mocks/products.ts`

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- F04-SCN-012 줄바꿈, 이어진 공백, `<script>`가 든 설명이 글자 그대로 보이고 요소로 만들어지지 않는다 (F04-FR-005)
- F04-SCN-013, F04-SCN-015, F04-SCN-016 `soldOut`이 `true`이고 재고가 있는 응답과 `false`이고 재고가 0인 응답에서 표시와 버튼이 `soldOut`을 따른다 (F04-FR-006, F04-SC-002)
- F04-SCN-014 품절로 보이면 주문하기와 담기가 막히고, 눌러도 주문서로 가거나 담기를 보내지 않는다 (F04-FR-006, F04-SC-002)
- F04-SCN-017 hook: 상세를 다시 열면 새로 조회한다 (F04-FR-007, F04-SC-005)
- F04-SCN-011, F04-SCN-032 상품을 찾을 수 없다고 보인다 (F04-FR-005)
- P-SCN-001 상세에서 뒤로 가기나 "목록으로"를 누르면 같은 조건의 목록이 보인다. 상세에서 새로고침하거나 로그인하고 돌아온 뒤에도 같다 (P-FR-003)
- P-SCN-006 상세: 3번 다시 부른 뒤 안내와 "다시 불러오기"가 보이고, 누르면 불러오는 중부터 새로 조회한다. 오프라인이어도 같다 (P-FR-008, P-FR-010)
- 탭으로 돌아와 저절로 다시 조회하는 동안 보던 상품이 남고, 그 조회가 끝내 실패하면 실패 안내로 바뀐다. 응답을 늦춰 둔 동안의 화면도 확인한다 (P-FR-010)
- P-SCN-007 상세: 로그인 확인이 늦거나 재발급이 실패해도 상품이 보인다 (P-FR-004)
- P-SCN-008 상세: 계약 밖 응답이면 다시 부르지 않고 오류 화면이 보이며 console에 남는다 (P-FR-005, P-FR-010)
- P-SCN-009 상세: 사진이 없거나 불러오지 못해도 주문하고 담을 수 있다 (P-FR-006)
- P-SCN-010 주소의 상품 번호가 `abc`, `0`, `1e2`면 요청을 보내지 않고 상품을 찾을 수 없다고 보인다 (P-FR-009)
- P-SCN-013 상세 쪽: 담기의 답을 기다리거나 그 안내가 떠 있을 때 상품 조회가 `failed`·`notFound`·`other` 가운데 무엇으로 실패해도, 그리고 다시 불러오는 동안에도 담기의 결과가 보인다 (P-FR-010)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/pages/products/ProductDetailPage.test.tsx`, `src/hooks/useProducts.test.ts`, `src/router/index.test.tsx`에 테스트로 먼저 옮긴다.
2. mock 상품의 지금 상태를 계약의 상세 응답으로 바꿔 주는 도우미를 `src/test/products.ts`에 만든다. 품절로 정한 상품과 재고가 0인 상품은 `soldOut`이 `true`이고, 판매 중지했거나 삭제했거나 없는 상품은 `PRODUCT_NOT_FOUND`다. mock 장바구니·주문과 함께 도는 테스트가 가짜 서버의 답으로 쓴다. 테스트에서만 쓴다.
3. `src/hooks/useProducts.ts`의 `useProduct(productId)`를 서버 조회로 바꾸고 `failure`와 `reload`를 돌려주게 한다. 번호가 `NaN`이면 보내지 않고 `failure`가 `notFound`다. 재고로 품절을 판단하던 코드는 이 hook에서 지운다.
4. `useProductsByIds`는 다음 step까지 mock 상품을 쓴다. 모양이 다른 mock 상품과 서버 상품이 한 cache에 섞이지 않게, 그때까지 이 hook의 query key를 `['product', productId]`와 다르게 둔다. 두 hook이 같은 cache를 쓴다고 본 `useProducts.test.ts`의 단언은 이 step에서 빼고 다음 step이 되돌린다.
5. `ProductDetailPage.tsx`를 `screens.md`의 '상품 상세'대로 고친다. 설명은 `whitespace-pre-wrap`으로 보이고 긴 글자는 줄을 바꾼다. 설명이 없으면 그 자리를 두지 않는다. 품절로 보이면 수량도 고를 수 없다. 카테고리 표시를 지운다.
6. `reload`는 받은 상품을 비우므로 스피너로 바뀐다. 담기의 답을 기다리거나 안내가 떠 있으면 스피너와 실패 안내 옆에도 담기의 안내를 그린다.
7. 앱에서 상세를 그리는 기존 테스트는 모두 상세의 상품을 주는 방법만 가짜 서버로 바꾼다. `ProductDetailPage.test.tsx`, `OrderSheetPage.test.tsx`, `src/router/`, `src/components/auth/`, `src/components/layout/`, `src/pages/auth/`에 있다. 단언은 위 검증 대상이나 '실패 분류'와 어긋나는 것만 고치고 나머지는 그대로 둔다. 고칠 것은 품절이어도 주문하기는 그대로라고 본 단언, `abc`도 한 번 조회한다고 본 단언, 본문 없는 4xx를 다시 부르지 않는다고 본 단언, 재고 정보가 없는 상품이나 카테고리에 기댄 단언이다.
8. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 설명을 HTML로 넣기(`dangerouslySetInnerHTML`). 이유: 설명에 든 코드가 실행된다.
- 하지 마라: 재고 수량으로 품절을 판단하거나 재고 수량을 화면에 숫자로 보이기. 이유: 품절은 서버의 `soldOut`만 따르고, 재고 수량은 고를 수 있는 수량의 상한에만 쓴다.
- 하지 마라: `Number()`만으로 주소의 상품 번호를 읽기. 이유: `1e2`가 100번 상품이 된다.
- 하지 마라: `listSearch`를 검사하지 않고 링크에 붙이기. 이유: 방문 기록의 값은 문자열이 아닐 수 있다. 문자열이고 `?`로 시작할 때만 쓴다.
- 하지 마라: 담기의 안내를 상품이 있을 때만 그리기. 이유: 상품 조회가 실패하면 담았는지 알 수 없게 된다.
- 하지 마라: `src/mocks/`의 테스트 아닌 파일을 고치기. 이유: mock 장바구니·주문은 전과 같이 동작해야 하고, mock 상품은 다음 step이 정리한다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F04-v5-product-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/pages/products src/hooks/useProducts.test.ts src/router
npm test
npm run build
npm run lint
test -f src/test/products.ts
grep -n "whitespace-pre-wrap" src/pages/products/ProductDetailPage.tsx
# expect: 1
grep -rn "dangerouslySetInnerHTML" src
# expect: 1
grep -rniE "categor|카테고리" src/components src/pages
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks/cart.ts src/mocks/orders.ts src/mocks/payments.ts
# expect: 1
grep -rnE "from '.*/mocks/" src/pages src/components --include='*.tsx' --include='*.ts' --exclude='*.test.tsx' --exclude='*.test.ts'
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store src/mocks --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F04-|P-FR-|P-SCN-' src
```
