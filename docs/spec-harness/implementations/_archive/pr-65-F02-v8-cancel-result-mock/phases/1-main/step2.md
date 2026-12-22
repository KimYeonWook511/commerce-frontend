# Step 2 — cancel-result-page

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

취소 결과 화면(`/orders/:orderId/cancel-result`)을 만든다. 취소 응답을 받아 열리면 그 값을 한 번 보이고, 다시 열면 주문을 조회한 값을 보인다. 취소하면 이 화면으로 가게 하는 것은 step3이 한다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/screens.md` — '취소 결과 화면'
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/data-layer.md` — '취소 응답을 결과 화면에 넘기기', '취소 결과 화면의 조회', '캐시 · 오프라인'
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/spec.md` — P-FR-002, P-FR-006, '공통 처리로 정한 상황'
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/upstream/contract.md` — 상태값, 금액, 오류
- `src/pages/orders/OrderDetailPage.tsx`, `src/pages/orders/OrderDetailPage.test.tsx` — 조회 실패·찾을 수 없음·요청이 잘못됨을 나누는 방식과 뒤로 가기·새로고침을 시험하는 방식
- `src/hooks/useOrders.ts` — `useOrderDetail`의 요청·응답 검사·다시 부르기
- `src/api/orders.ts` — `parseOrderCancelResult`
- `src/components/order/RefundLine.tsx`, `src/components/order/orderHistoryFormat.ts` — 환불 상태 이름과 금액 표기
- `src/router/index.tsx`, `src/router/index.test.tsx`, `src/test/render.tsx` — 경로와 화면 테스트 도우미
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/common-handling-checks.md` — 먼저 읽는다. 공통 처리를 따랐으면 여기 적는다
- `docs/conventions/common-handling.md` — '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F02-v8-cancel-result-mock/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. "이미 있음"은 이미 있는 테스트가 그대로 통과하는지로 확인한다.

- P-SCN-003 새로고침하거나 주소로 열면 취소 요청 없이 주문 상세를 조회해 취소 환불의 금액과 상태를 보인다 (P-FR-002)
- P-SCN-004 진행 중이던 환불이 완료된 뒤 다시 열면 완료로 보이고, 앞서 받은 값과 화면을 열기 전에 시작한 조회의 응답은 쓰지 않는다. 떠났다가 돌아온 때와 브라우저가 화면을 되살린 때도 새로 조회한다 (F02-FR-009, P-FR-002)
- P-SCN-005 취소 환불이 없는 주문이면 취소한 내역이 없다는 안내와 두 링크가 보인다 (P-FR-002)
- P-SCN-006 조회 실패, `ORDER_NOT_FOUND`, `INVALID_REQUEST`·잘못된 주소 번호, 계약에 없는 값마다 정한 안내가 보이고 환불 금액과 상태는 보이지 않는다 (P-FR-002)
- P-SCN-017 시간이 지나거나 다른 탭에 갔다 오거나 네트워크가 다시 연결돼도 저절로 조회하지 않고, 취소 응답으로 열린 화면은 조회하지 않는다 (P-FR-006)
- F02-SCN-016 응답이 진행 중이면 진행 중으로 보이고, 완료된 뒤 다시 열면 완료로 보인다 (F02-FR-007, F02-FR-009)
- F02-SCN-017, F02-SCN-018, F02-SCN-019, F02-SCN-020 받은 `PENDING`을 진행 중으로 보인다. 운영자 환불 대상인 환불이 진행 중으로 남는 mock 테스트는 이미 있음 (F02-FR-007, F02-FR-008, F02-FR-009)
- F02-SCN-026 환불 금액, 환불 상태, 환불 안내가 보이고 진행 중일 때만 늦어지면 쇼핑몰이 처리한다는 안내가 보인다 (F02-FR-012)
- 로그인하지 않고 취소 결과 화면의 주소를 열면 로그인 화면으로 간다. 로그아웃한 뒤 다른 회원이 로그인해 그 주소를 열면 앞 회원의 환불 금액과 상태 없이 주문을 찾을 수 없다는 안내가 보인다 (F02-FR-014)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 테스트로 먼저 옮긴다. 자리는 `src/pages/orders/CancelResultPage.test.tsx`이고, 경로, 로그인 보호, 회원이 바뀐 경우는 `src/router/index.test.tsx`다. 취소 응답으로 열린 화면은 방문 기록의 state를 실어 흉내 낸다. 새로고침은 앞 router의 `state.location`을 새 router의 처음 주소로 넘겨, 방문 값만 남은 state로 다시 열리게 한다. 취소 요청이 나가지 않는지도 함께 본다.
2. `src/components/order/cancelResult.ts`에 취소 결과 화면의 주소를 만드는 함수와 방문 기록의 state를 읽는 함수를 둔다. state는 방문 값(UUID)과 취소 응답이고, 응답은 `parseOrderCancelResult`로 주소의 주문 번호와 함께 검사한다. 어긋나면 없는 것으로 본다. step3이 이 파일로 state를 만든다.
3. `src/hooks/useOrders.ts`에 취소 결과 화면의 조회 hook을 더한다. 요청·응답 검사·다시 부르기는 `useOrderDetail`과 같게 하고, `data-layer.md`의 '취소 결과 화면의 조회'대로 query key와 저절로 하는 조회를 다르게 둔다. query key의 UUID는 화면의 내용을 만들 때 한 번 정하고, 다시 그릴 때는 바뀌지 않는다.
4. `src/pages/orders/CancelResultPage.tsx`를 `screens.md`의 상태 표와 문구대로 만들고 `PrivateRoute` 아래에 경로를 더한다. 응답을 component state로 옮긴 뒤 `replace`로 방문 기록에서 응답만 지우고 방문 값은 남긴다. 내용의 `key`는 주문 번호와 방문 값(없으면 `location.key`)이다.
5. 브라우저가 화면을 되살리면(`pageshow`의 `persisted`가 `true`) 내용을 새로 만들어 다시 조회한다. 취소 응답으로 열렸던 화면도 같다.
6. 주소의 주문 번호 읽기(`orderIdOf`)를 `src/components/order/orderIdParam.ts`로, 환불 상태 이름을 `orderHistoryFormat.ts`로 옮겨 주문 상세·`RefundLine`과 함께 쓴다.
7. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 취소 결과 화면에서 취소를 보내기. 이유: 새로고침이나 뒤로 가기에 취소가 다시 나간다.
- 하지 마라: `ordersQueryKey` 아래에 query key를 두거나 방문 값을 query key에 쓰기. 이유: 다른 취소가 끝날 때 다시 조회되거나, 떠나기 전에 시작한 조회의 옛 응답을 받는다.
- 하지 마라: 조회가 끝나지 않았거나 실패했을 때 앞서 받은 금액·상태를 보이기. 이유: 옛 환불 상태가 지금 상태로 보인다.
- 하지 마라: 내용의 `key`에 `location.key`만 쓰기. 이유: 응답을 지우는 `replace`에서 `location.key`가 바뀌어 방금 받은 응답까지 잃는다.
- 하지 마라: 환불 금액을 품목이나 다른 금액으로 계산하기. 이유: 화면의 금액은 받은 값이어야 한다.
- 하지 마라: 계약에 없는 상태값을 가까운 값으로 바꾸기. 이유: 환불이 끝나지 않았는데 끝난 것으로 보일 수 있다.
- 하지 마라: 테스트 이름·주석에 spec 내부 ID(`F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져 코드에서 뜻을 잃는다.
- 하지 마라: `docs/spec-harness/implementations/F02-v8-cancel-result-mock/upstream/`과 `src/mocks/orders.ts`를 고치기. 이유: 가져온 기능 spec은 읽기만 하고, 취소 mock은 이미 계약과 같다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.

## Acceptance Criteria

```bash
npm test -- src/pages/orders/CancelResultPage.test.tsx src/pages/orders/OrderDetailPage.test.tsx src/router/index.test.tsx src/components/order
npm test
npm run build
npm run lint
test -f src/pages/orders/CancelResultPage.tsx
test -f src/pages/orders/CancelResultPage.test.tsx
git diff --quiet "$(git merge-base develop HEAD)" -- src/mocks/orders.ts
```
