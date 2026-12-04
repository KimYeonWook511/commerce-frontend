# Plan: f01-v3-payment-mock

- 상태: 확정. F01-v3의 계약 형태로 설계했다

## Summary

- 결제 화면과 결제 결과 화면을 mock으로 만들어 주문 → 결제 → 네 결과 → 다시 결제까지 잇는다.
- 요청 규칙(멱등 키, 승인 요청 기록, 자동 조회)은 hook에 두고 화면은 결과만 보인다. 서버를 연결할 때는 hook 안의 mock 호출을 바꾸고 토스페이먼츠 결제창을 붙인다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성** (모두 개발용): `vitest` 4.1.x, `@testing-library/react` 16.x, `@testing-library/dom` 10.x, `@testing-library/user-event` 14.x, `jsdom` 29.x. CI의 Node 20에서 도는 버전이다. 최신 `vitest` 5와 `jsdom` 31은 Node 22 이상이 필요하다.
- **성능·제약**: 승인 요청은 구매자가 고를 때만 다시 나간다. 인증 뒤 10분이 지나면 승인되지 않는다.
- **규모·범위**: 해당 없음
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 결제와 서버 상태값 해석에 닿는다. `spec.md`에 미확정 마커나 미확정 결정이 없다.
- **참조 규약 위반 여부**: '복잡도·예외 기록'의 셋 말고는 위반 없음.
  - `code-structure.md`: 화면은 hook으로만 데이터를 받고 `src/mocks/`를 가져오지 않는다. mock 결제창도 경우 목록과 결제 키를 hook으로 받는다. 새 hook과 mock은 `window`·`document`를 쓰지 않는다. mock 데이터를 store에 두지 않는다. `localStorage`를 `authStore.ts` 밖에서 쓰는 것은 ADR-L4로 규칙을 바꾼다. 테스트 파일은 이 절의 제약을 받지 않아 mock 모듈과 `localStorage`를 직접 다룬다. Root Sync에서 이것을 그 문서에 적는다.
  - `spec-constitution.md`: 결제 금액은 결제 시작 응답을 그대로 쓰고, 결과를 모르면 단정하지 않는다. 새로고침·뒤로 가기·다시 연 화면은 승인 요청을 저절로 보내지 않고, 연타는 처리하는 동안 막는다(P-FR-004).
  - `common-handling.md`: 공통 처리는 `spec.md`의 표를 따르고, 적지 않은 예외는 `common-handling-checks.md`에 적는다.
- **시나리오 충족 점검**: `verification.md`의 시나리오를 화면 테스트, hook·mock 테스트, 브라우저, 빌드·CI 가운데 시나리오에 적은 방법으로 확인할 수 있다. 새로고침과 다른 탭은 같은 `localStorage`와 mock 상태로 화면을 다시 그려 확인하고, 서버의 주문·결제로 확인하는 것은 결제 서버 연결이 맡는다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/payments.ts` | 계약 타입과 오류 코드. `readyPayment`·`approveNaverpay`를 지운다. API 함수는 결제 서버 연결에서 만든다 |
| `src/api/orders.ts` | 진행 중인 주문 타입을 더한다 |
| `src/hooks/usePayments.ts` | 결제 시작, 승인 요청, 결제 상태 조회. `useMockCheckout`이 mock 결제창의 경우 목록을 `src/mocks/payments.ts`에서 받아 건넨다 |
| `src/store/paymentApprovalStore.ts` | 결제 번호별 승인 요청 기록. Zustand로 만들고 `localStorage`에 둔다 |
| `src/hooks/useOrders.ts` | 진행 중인 주문 조회를 더한다. 조회 key에 회원을 넣는다 |
| `src/mocks/payments.ts`, `src/mocks/orders.ts` | 결제 mock과 mock 결제창의 경우 목록·결제 키 만들기, 진행 중인 주문 |
| `src/components/payment/` | 결제창, 결제 부품, 다시 결제하는 부분, 결과 안내 |
| `src/pages/payments/` | 결제 화면, 결제 결과 화면 |
| `src/pages/products/ProductDetailPage.tsx` | 주문한 뒤 알림 없이 결제 화면으로 간다 |
| `src/router/index.tsx` | 주소 2개. 로그인 필요 |
| `vite.config.ts`, `package.json` | 테스트 설정과 `npm test`(`vitest run`). 테스트는 대상 파일 옆 `*.test.ts(x)`에 둔다 |
| `src/test/` | 테스트가 화면과 hook을 `StrictMode`, 앱의 QueryClient, 메모리 라우터로 그리는 도우미 |
| `src/queryClient.ts`, `src/App.tsx` | 앱의 QueryClient를 만드는 함수를 옮겨 테스트가 같은 설정으로 돌린다 |
| `.github/workflows/ci.yml` | 지금의 `build` 작업에 `npm test` 단계를 더한다 |

결제 화면과 다시 결제하는 부분은 결제 부품 하나를 함께 쓴다(용어는 `spec.md` '용어'). 나눠 만들면 멱등 키와 거부 처리가 갈라진다.

## 설계 문서 구성

- [x] `screens.md`: 화면 흐름, 화면별 상태, 오류별 반응
- [x] `data-layer.md`: 요청 규칙, cache, mock
- [x] `adr.md`

## Phase 구성

계약에 닿는 부분을 먼저 검증하고 그 위에 화면을 올린다.

- **`1-data`**: 테스트 도구, 계약 타입, mock, hook. 이 phase 끝에 "멱등 키, 승인 요청 기록, 승인 요청이 한 번만 나가는 것, 자동 조회, mock의 경우별 끝 상태가 hook·mock 테스트로 검증된다".
- **`2-screens`**: 결제창, 결제 화면, 결제 결과 화면, 라우팅, 상품 상세. 이 phase 끝에 "주문부터 다시 결제까지가 화면 테스트와 브라우저로 검증된다".

## 계약이 바뀌면 고칠 곳

| 바뀌는 것 | 고칠 곳 |
| --- | --- |
| 결제 API의 주소나 필드 | `src/api/payments.ts`, `src/mocks/payments.ts`, `data-layer.md` |
| 진행 중인 주문의 필드 | `src/api/orders.ts`, `src/mocks/orders.ts`, 결제 부품이 보이는 것 |
| 상태나 오류 코드 | 위와 `screens.md`의 두 표, 승인 요청 응답을 나누는 곳 |

## 복잡도·예외 기록

- `code-structure.md` '데모 단계'는 API를 연결할 때 화면 코드를 고치지 않게 한다. mock 결제창은 예외다. 토스페이먼츠 결제창은 결제사 SDK가 화면을 그려 hook에 둘 수 없으므로, 서버를 연결할 때 mock 결제창 component를 바꾸고 `useMockCheckout`을 지운다. Root Sync에서 그 절에 "외부 결제창을 흉내 낸 mock 화면과 그 경우 목록은 API를 연결할 때 바꾼다"를 더한다.
- `spec-constitution.md` '금전 안전 원칙'은 결제 요청이 두 번 나가지 않게 한다. 같은 브라우저의 두 탭이 같은 순간에 같은 결제의 승인 요청을 보내면 두 번 나갈 수 있다. `localStorage`에는 탭 사이 잠금이 없어 웹만으로 막을 수 없고, 서버가 같은 결제에 온 승인 요청을 하나만 처리한다(F01-FR-004).
- `spec-constitution.md` '금전 안전 원칙'은 결과가 불분명하면 단정해 보여 주지 않게 한다. 같은 결제를 두 창에 나란히 띄우거나 두 탭이 같은 순간 보내면, 결제됐는데도 한 창에 결제사 장애 안내(돈이 빠지지 않았다)가 남을 수 있다. 다른 탭의 변경은 탭이 다시 보일 때와 버튼을 누를 때 반영하며(`data-layer.md` '탭으로 돌아옴'), 그때 다시 조회해 바로잡는다.
