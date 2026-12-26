# Step 2 — connect-cancel

> **헤더 문자열을 바꾸지 마라.** `## Acceptance Criteria`는 검증 스크립트가 정확히 이 문자열로 찾고,
> 코드블록은 ` ```bash ` 또는 ` ```sh `만 인정한다. 어긋나면 AC가 0개로 읽혀 검증이 실패로 처리된다.

## 목표

취소하기가 서버로 취소를 보낸다. 응답을 잃거나 새로고침해도 같은 취소 멱등 키로 보내고, 누른 지 1분이 지난 취소는 보내지 않는다.

## 관련 문서

> 구현 전에 **읽을** 문서. 확인할 대상은 아래 `## 검증 대상`에 적는다.

- `docs/spec-harness/implementations/F02-v8-cancel-api/common-handling-checks.md` — **먼저 읽는다.** 공통 처리를 따를 때마다 여기 적는다
- `docs/conventions/common-handling.md` — '유형', '코드를 쓰다 만난 예외'
- `docs/conventions/code-structure.md` — 상태 관리, API 호출, 데모 단계, 플랫폼 독립 레이어, 테스트
- `docs/spec-harness/implementations/F02-v8-cancel-api/verification.md` — 아래 검증 대상의 시나리오 전문과 확인 방법
- `docs/spec-harness/implementations/F02-v8-cancel-api/data-layer.md` — '오류', '요청 규칙 지키기', 'hook', '캐시 · 오프라인', '기기 저장'
- `docs/spec-harness/implementations/F02-v8-cancel-api/screens.md` — 전체
- `docs/spec-harness/implementations/F02-v8-cancel-api/spec.md` — '정상 흐름', P-FR-001 ~ P-FR-007, '공통 처리로 정한 상황', Clarifications
- `docs/spec-harness/implementations/F02-v8-cancel-api/plan.md` — '구조 결정', '복잡도·예외 기록'
- `docs/conventions/spec-constitution.md` — 금전 안전 원칙
- `docs/adr/20261222-pr65-cancel-key-record-in-local-storage.md` — 취소 멱등 키를 남기고 지우는 규칙
- `src/hooks/useOrders.ts`, `src/hooks/useOrders.test.ts`, `src/store/cancelKeyStore.ts`
- `src/components/order/CancelOrderControl.tsx`, `src/components/order/useShowCancelResult.ts`, `src/pages/orders/OrdersPage.tsx`, `src/pages/orders/OrderDetailPage.tsx`, `src/pages/orders/CancelResultPage.tsx`와 그 테스트
- `src/test/orders.ts` — 목록과 주문 상세에 mock 주문으로 답하는 임시 도우미

## 검증 대상

> 이 step이 확인하는 시나리오. 괄호에 그 시나리오가 나온 요구사항·완료 기준을 적는다. 테스트로는 이 요약이 아니라 `verification.md`에 적힌 조건과 결과 가운데 이 step이 만드는 부분에 해당하는 것을 빠짐없이 옮긴다.

- F02-SCN-001 화면: 목록과 주문 상세에서 취소하면 받은 환불 금액과 환불 상태가 취소 결과 화면에 보이고, 다시 조회한 주문이 전부 취소로 보인다. hook: 취소 응답보다 먼저 나간 첫 조회가 늦게 답해도 그 값을 쓰지 않는다 (F02-FR-001, F02-FR-006, F02-FR-007, F02-SC-001)
- F02-SCN-005 화면: 받은 환불 금액이 주문 금액과 달라도 받은 대로 보인다 (F02-FR-001)
- F02-SCN-009 hook: 결과를 모르는 취소의 키를 다른 주문의 취소에 쓰지 않는다 (F02-FR-003)
- F02-SCN-010 hook: 거부를 받은 뒤 다시 누르면 새 취소 멱등 키로 보낸다 (F02-FR-003)
- F02-SCN-018 화면: 취소 결과 화면이 시간이 지나도 저절로 완료나 실패로 바뀌지 않는다 (F02-FR-007, F02-FR-008, F02-FR-009)
- F02-SCN-026 화면: 환불 금액, 진행 중인지 완료인지, 결제한 수단으로 돌아간다는 안내와 늦어질 때의 안내가 보인다 (F02-FR-012)
- F02-SCN-031 화면: 처음 취소가 처리됐지만 응답만 잃었으면 다시 보낸 취소의 결과가 보인다 (F02-FR-003)
- F02-SCN-034 화면: `INVALID_REQUEST`나 `CANCEL_ITEMS_INVALID`를 받으면 요청이 잘못됐다고 보인다 (F02-FR-001, F02-FR-004)
- F02-SCN-035 화면: `ORDER_NOT_FOUND`를 받으면 주문을 찾을 수 없다고 보인다 (F02-FR-014, F02-SC-007)
- F02-SCN-036 화면: `ORDER_NOT_CANCELLABLE`을 받으면 이미 취소됐거나 취소할 수 없는 주문이라고 보이고 다시 조회한 주문이 보인다 (F02-FR-005)
- F02-SCN-037 화면: `CANCEL_QUANTITY_EXCEEDED`를 받으면 남은 수량이 바뀌었다고 보인다 (F02-FR-004)
- P-SCN-001 hook·화면: 다시 보낸 취소도 `UNAUTHORIZED`면 결과를 모른다고 알리고 키가 남는다. 재발급이 거부되면 로그인 화면으로 가고, 돌아와도 취소가 저절로 나가지 않으며, 다시 누르면 앞서 쓴 키로 나간다 (P-FR-004, P-FR-007, F02-FR-013)
- P-SCN-002 화면: 바뀐 회원에게 앞 회원이 누른 취소의 결과를 알리지 않는다 (P-FR-001)
- P-SCN-003 hook·화면: 응답이 10초 안에 없거나 `INTERNAL_ERROR`면 같은 키로 3초 간격으로 3번 다시 나가고, 그래도 모르면 확인하지 못했다고 알린다. 다시 누르거나 새로고침하거나 다른 화면에 갔다 와서 눌러도 같은 키다 (P-FR-003, P-FR-007, F02-FR-003)
- P-SCN-004 화면: 취소하기를 연달아 눌러도 취소가 한 번만 나가고 그 화면의 취소 버튼이 모두 막힌다 (P-FR-007)
- P-SCN-005 hook: 계약에 없는 `code`나 조건을 어긴 성공 응답이면 같은 키로 다시 보내고 키가 남는다. console에 토큰, 이메일, 취소 멱등 키가 없다 (P-FR-005)
- P-SCN-006 hook: 로그인을 확인하지 못해 끝난 취소는 저절로 다시 나가지 않고 바로 결과를 모른다고 알리며 키가 남는다 (P-FR-004, P-FR-007)
- P-SCN-007 hook: 화면이 사라졌거나, 탭이 가려졌다가 누른 지 1분이 지나 돌아오면 취소가 나가지 않는다. 1분 안에 돌아오면 같은 키로 이어서 나간다. 오프라인이어도 미루지 않는다 (P-FR-002)
- P-SCN-008 화면: 취소 결과 화면을 다시 열거나 되살리면 취소가 나가지 않고 주문 상세를 조회해 지금 취소 환불이 보이며 로딩이 끝난다 (P-FR-006)
- P-SCN-009 화면: 응답을 기다리는 동안 다른 화면으로 떠났으면 알림에 취소 결과 화면으로 가는 버튼이 보인다 (F02-FR-012)
- P-SCN-010 화면: `CANCEL_IDEMPOTENCY_KEY_CONFLICT`를 받으면 취소하지 못했다고 보이고 다시 누르면 새 키로 나간다 (P-FR-007)

## 구현 지시

> 인터페이스와 핵심 제약 위주로 적고 내부 구현은 고정하지 않는다.

1. 위 검증 대상을 hook 테스트와 화면 테스트로 먼저 옮긴다. 탭이 가려지는 것은 `focusManager.setFocused(false)`로, 시간은 가짜 시계로 만든다. 재발급을 기다리는 동안 누른 지 1분이 지나면 취소가 나가지 않는 것도 hook 테스트로 확인한다.
2. `useCancelOrder`가 취소하기를 누른 때의 회원 번호로 `cancelOrder`를 부른다. 저절로 다시 보낼 때도 그 회원 번호와 처음 취소 멱등 키를 쓴다. 응답 검사는 API 함수가 하므로 hook에 있는 검사는 지운다.
3. 누른 시각을 기억해 `isWanted`가 "페이지가 떠 있고 누른 지 1분이 지나지 않았다"를 돌려준다. 1분이 지났는지는 타이머가 아니라 누른 시각과 지금 시각을 견줘 판단한다. TanStack Query의 재시도는 탭이 가려지면 멈췄다가 돌아오면 이어지므로, 다시 보내기 직전에도 같은 조건을 확인한다. 거짓이면 `RequestAbandonedError`로 끝나고 다시 시도하지 않는다. 1분이 지나면 보내지 않는 이유를 코드 주석에 한 문장으로 적는다.
4. `RequestAbandonedError`로 끝난 취소도 지금의 `LoginError`처럼 저절로 다시 보내지 않고, 취소 멱등 키의 기록을 남긴 채 결과를 모름(`unknown`)으로 끝낸다. 계약에 없는 `code`와 모양이 어긋난 응답은 지금처럼 결과를 모르는 것으로 보고 다시 보낸다.
5. `useOrders.ts`에는 돌고 있던 조회를 버리고 새로 조회하는 함수가 이미 있다. 취소가 무엇으로 끝나도 이 함수로 보낸 회원의 목록과 주문 상세를 다시 조회한다.
6. 쓰는 곳이 없어진 반환값 `result`·`rejectedCode`·`isResultUnknown`과 mock 호출용 `signedIn`을 지운다.
7. `CancelOrderControl.tsx`의 `INVALID_REQUEST`와 `CANCEL_ITEMS_INVALID` 문구를 "요청이 잘못됐습니다."로 바꾼다. 나머지 문구는 그대로 둔다.
8. 임시 도우미가 취소에도 `cancelMockOrder`로 답하게 한다. 취소를 거치는 테스트는 보낸 요청의 주소와 `Idempotency-Key`를 본다. 응답만 잃는 경우는 가짜 서버가 취소를 처리한 뒤 답하지 않게 해서 만든다.
9. 설계에 없는 예외를 만나면 `docs/conventions/common-handling.md`의 '코드를 쓰다 만난 예외' 표 순서대로 처리한다. `blocked`로 멈출지는 그 표가 정하고, 공통 처리를 따른 것만 그때마다 `common-handling-checks.md`에 적는다.

## 주의사항

- 하지 마라: 결과를 모르는 취소를 새 취소 멱등 키로 다시 보내기. 이유: 앞 취소가 처리됐는지 모른 채 다른 취소가 된다.
- 하지 마라: 결과를 모르는 취소를 실패나 취소됨으로 알리기. 이유: 서버가 처리했는지 알 수 없다.
- 하지 마라: 이미 나간 취소를 `AbortSignal`로 중단하기. 이유: 서버가 처리했는지 알 수 없는 취소가 늘어난다.
- 하지 마라: 환불 금액을 화면에서 계산하기. 이유: 환불 금액은 서버가 정한다.
- 하지 마라: 취소 결과 화면에서 취소를 보내거나 환불 상태를 저절로 다시 조회하기. 이유: 환불이 언제 끝날지 약속된 시간이 없다.
- 하지 마라: 화면에 보이는 것이 그대로인 기존 테스트의 단언을 지우거나 약하게 바꾸기. 준비 코드는 바꾸고, 단언은 mock 함수 호출을 확인하던 것만 보낸 요청을 확인하게 바꾼다. 이유: 이 연결로 바뀌는 것은 데이터가 오는 곳이지 화면의 동작이 아니다. 다만 이 step이 지우는 반환값과 바꾸는 문구를 확인하던 단언(`useOrders.test.ts`, `CancelOrderControl.test.tsx`, `src/pages/orders/`의 테스트)은 새 동작에 맞게 바꾸거나 지운다.
- 하지 마라: 서버에서 받은 `code`나 응답 값, 토큰, 이메일, 취소 멱등 키를 오류 메시지나 console에 넣기. 이유: 남의 눈에 보이는 곳에 개인정보와 결제 정보가 남는다.
- 하지 마라: `src/api/`, `src/hooks/`, `src/store/`, `src/mocks/`에서 `window`·`document`·`navigator`를 쓰기. 이유: 이 폴더들은 React Native에서 다시 쓴다.
- 하지 마라: 테스트 이름·주석에 spec·ADR 내부 ID(`F08-…`, `F02-…`, `P-FR-…`, `P-SCN-…`)를 쓰기. 이유: spec은 작업 뒤 `_archive`로 옮겨져, 코드에 남은 ID가 무엇을 가리키는지 알기 어려워진다.
- 하지 마라: `docs/spec-harness/implementations/F02-v8-cancel-api/upstream/`을 고치기. 이유: 가져온 기능 spec은 읽기만 한다.
- 하지 마라: `docs/architecture.md`, `docs/conventions/`, `docs/adr/`, `CLAUDE.md`를 고치기. 이유: 루트 문서는 모든 step이 끝난 뒤 한 번에 고친다.
- 하지 마라: 개발 서버나 백엔드 서버를 띄우거나 실제 서버와 결제사로 요청을 보내기. 이유: 사용자의 로컬 데이터가 바뀐다. 브라우저 확인은 메인 에이전트가 한다.
- 하지 마라: `.env.development.local`을 읽거나 고치거나 출력하기. 이유: 사용자의 키가 들어 있다.

## Acceptance Criteria

```bash
npm test -- src/hooks/useOrders.test.ts src/components/order src/pages/orders src/router
# expect: 1
grep -n "mocks/orders" src/hooks/useOrders.ts
# expect: 1
grep -n "요청을 처리할 수 없습니다" src/components/order/CancelOrderControl.tsx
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
