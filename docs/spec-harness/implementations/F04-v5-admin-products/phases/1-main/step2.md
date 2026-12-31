# Step 2 — admin-product-hooks

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

관리자 상품을 조회하고 바꾸는 hook을 만든다. 다시 보내기, 1분 제한, 화면을 떠났을 때의 규칙을 여기서 지킨다. 화면은 바뀌지 않는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다. `<S>`는 `docs/spec-harness/implementations/F04-v5-admin-products`다.

- `<S>/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `<S>/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `<S>/spec.md` — P-FR-004, P-FR-008 ~ P-FR-011, P-FR-013, P-FR-014, '공통 처리로 정한 상황', Edge Cases
- `<S>/data-layer.md` — '요청 규칙 지키기', 'hook', '캐시 · 오프라인'
- `docs/adr/20261223-pr70-stop-sending-cancel-after-one-minute.md`, `docs/adr/20261204-pr46-member-in-query-key.md`
- `src/api/admin/products.ts` — 앞 step이 만든 함수와 분류
- `src/hooks/useOrders.ts` — `useCancelOrder`, `useMountedRef`, `refetchOrders`. 변경 hook의 본보기
- `src/hooks/useProducts.ts`, `src/queryClient.ts` — 조회 hook의 본보기와 기본값
- `src/hooks/useOrders.test.ts`, `src/hooks/usePayments.test.ts` — 탭이 가려진 때와 재시도를 확인하는 방식

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다.

- P-SCN-005 hook: 조회가 실패하면 3초 간격으로 3번 다시 부른다. `LoginError`면 다시 부르지 않는다 (P-FR-010, P-FR-011)
- P-SCN-006 hook: 결과를 모르는 등록을 저절로 다시 보내지 않는다 (P-FR-011)
- P-SCN-007 hook: 결과를 모르는 저장을 같은 내용으로 3초 간격으로 3번 다시 보내고, 탭이 가려졌다가 누른 지 1분이 지나 돌아오면 더 보내지 않는다 (P-FR-011, P-FR-014)
- P-SCN-008 hook: 결과를 모르는 삭제도 같다. 다시 보낸 삭제가 `PRODUCT_NOT_FOUND`를 받으면 `notFound`다 (P-FR-011, P-FR-014)
- P-SCN-007, P-SCN-008 hook: 로그인을 이어 가는 동안 누른 지 1분이 지나면 처음 보내는 것과 로그인 필요 응답 뒤의 한 번도 보내지 않는다. 등록도 같다 (P-FR-014)
- P-SCN-009 hook: 답이 오기 전에 연달아 불러도 요청은 하나만 나간다 (P-FR-009)
- P-SCN-013 hook: 로그인을 잇지 못한 변경은 다시 보내지 않고 끝난다. 로그인이 끝났으면 `loginEnded`, 아니면 `unknown`이다 (P-FR-004, P-FR-011)
- P-SCN-014 hook: 계약 밖의 응답을 console에 남기고, 토큰과 받은 값은 남기지 않는다. 등록은 다시 보내지 않고 저장·삭제는 다시 보낸다 (P-FR-005, P-FR-011)
- P-SCN-015 hook: 탭으로 돌아오거나 인터넷이 이어져도 상세를 다시 조회하지 않는다 (P-FR-008)
- P-SCN-018 hook: 화면이 사라지면 3초 간격의 다시 보내기를 멈추고 결과를 돌려준다. 재발급을 기다리던 첫 요청과 로그인 필요 응답 뒤의 한 번은 보낸다. 끝나면 목록만 새로 조회하고 상세는 조회하지 않는다. 등록·저장·삭제보다 먼저 나간 목록의 첫 조회가 나중에 옛 값으로 답해도 보고 있는 목록에는 새로 조회한 값이 보인다. 로그아웃했거나 다른 회원으로 바뀌었으면 `bySignedInMember`가 `false`다 (P-FR-013)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 `src/hooks/admin/useAdminProducts.test.ts`에 테스트로 먼저 옮긴다. 관리자 상품의 가짜 응답은 `src/test/adminProducts.ts`에 두어 뒤 step의 화면 테스트도 쓴다. 등록·저장·삭제가 그 뒤의 목록과 상세 조회에 반영되게 한다.
2. `useOrders.ts`의 `useMountedRef`를 `src/hooks/useMountedRef.ts`로 옮겨 두 곳이 함께 쓴다. 동작은 바꾸지 않는다.
3. `src/hooks/admin/useAdminProducts.ts`에 `data-layer.md`의 hook 여섯을 만든다. query key는 `['adminProducts', <회원 이메일>, 'list' 또는 'detail', …]`로 두어 목록만 고를 수 있게 한다. `useAdminProducts`와 `useAdminProduct`는 query와 `failure`, `reload`를 돌려준다.
4. 변경 hook 셋은 부르는 함수와 `isSending`을 돌려준다. 함수의 결과는 던지지 않고 promise로 준다: `succeeded`(등록·수정은 `product`를 함께), `classifyAdminProductChangeError`의 실패, `notSent`. `notSent`가 아닌 결과에는 `bySignedInMember`(보낸 회원이 지금도 로그인해 있는지)와 `isOnScreen`(보낸 화면이 아직 떠 있는지)을 함께 준다.
5. 1분은 함수를 부른 때부터 잰다. API에 넘기는 `isWanted`는 시간만 본다. 화면이 사라진 것은 다시 보낼 때만 본다. 기다리는 동안 화면이 사라졌으면 다시 보내기가 시작돼도 요청을 보내지 않고 `unknown`으로 끝낸다. 보낼 상품 번호와 회원은 함수를 부른 때의 값으로 끝까지 고정한다.
6. 변경이 끝나면 결과와 상관없이 앞서 나간 목록 조회를 버리고, 그다음 결과를 돌려준다. 보고 있는 목록은 새로 조회한다. 수정에 성공했고 화면이 떠 있을 때만 상세의 cache를 응답의 상품으로 바꾼다.
7. `useRefreshAdminProducts()`가 돌려주는 함수는 목록의 받은 값을 비우고 불러오는 중부터 다시 조회한다.
8. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: `isWanted`에 화면이 떠 있는지를 넣기. 이유: 재발급을 기다리던 첫 저장이 화면을 떠나면 사라져, access token의 만료 여부에 따라 저장 결과가 달라진다.
- 하지 마라: `['adminProducts', 이메일]` 전체를 무효로 만들거나 비우기. 이유: 고치던 상세가 다시 조회된다.
- 하지 마라: `useCancelOrder`의 동작을 바꾸거나 두 hook을 하나로 합치기. 이유: 취소는 멱등 키가 있고 화면을 떠나면 첫 요청도 보내지 않아 규칙이 다르다.
- 하지 마라: `src/hooks/useOrders.test.ts`를 고치기. 이유: `useMountedRef`를 옮긴 것이 주문의 동작을 바꾸지 않았는지 이 테스트가 확인한다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F04-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: `src/pages/admin/AdminStocksPage.tsx`, `<S>/upstream/`, `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 재고 화면은 다른 작업이 맡고, 가져온 기능 spec은 읽기만 하며, 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.

## Acceptance Criteria

```bash
npm test -- src/hooks/admin/useAdminProducts.test.ts src/hooks/useOrders.test.ts
test -f src/hooks/admin/useAdminProducts.test.ts
git diff --quiet "$(git merge-base develop HEAD)" -- src/hooks/useOrders.test.ts
npm test
npm run lint
npm run build
git diff --quiet "$(git merge-base develop HEAD)" -- src/pages/admin/AdminStocksPage.tsx docs/architecture.md docs/conventions docs/adr
# expect: 1
grep -rnE '\b(window|document|navigator)\b' src/api src/hooks src/store --include='*.ts' --exclude='*.test.ts'
# expect: 1
grep -rnE 'F04-|P-FR-|P-SCN-' src
# expect: 1
grep -rnE "(from |import\()'[^']*/admin(/|')" src --include='*.ts' --include='*.tsx' --exclude='*.test.ts' --exclude='*.test.tsx' --exclude-dir=admin --exclude-dir=test | grep -v '^src/router/index.tsx:'
```
