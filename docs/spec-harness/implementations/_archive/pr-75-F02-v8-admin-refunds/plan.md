# Plan: F02-v8-admin-refunds

- 상태: 확정

## Summary

- `/admin/refunds`에 운영자 환불 대상의 목록을 보이고, 환불 하나를 골라 운영자 환불을 보낸다. 두 요청을 서버의 관리자 환불 API에 `requestAsMember`로 보낸다.
- 운영자 환불은 저절로 다시 보내지 않는다. 끝나면 결과를 toast로 알리고 목록을 새로 조회한다.

## 기술 맥락

- **스택**: 이 저장소의 규칙 문서를 따른다.
- **새 의존성**: 없음
- **성능·제약**: 구매자의 브라우저가 내려받는 파일에 환불 화면의 코드가 들지 않는다
- **규모·범위**: 해당 없음
- **미해결 기술 선택**: 없음

## 원칙 점검

- **위험영역 점검**: 환불 요청과 서버 상태값 해석에 닿는다. `spec.md`에 미확정 마커가 없다. 라우트 가드의 판정은 바꾸지 않는다.
- **참조 규약 위반 여부**
  - `code-structure.md`: 화면은 hook으로만 환불을 받는다. `src/api/`·`src/hooks/`에서 `window`·`document`·`localStorage`를 쓰지 않는다. 화면을 mock으로 만들지 않고 바로 서버에 연결한다.
  - `spec-constitution.md`: 운영자 환불에는 금액을 싣지 않는다. 결과가 불분명하면 완료나 실패로 단정하지 않는다.
  - `common-handling.md`: 아래 '복잡도·예외 기록'에 적은 두 가지는 공통 처리와 다르게 한다.
- **트랜잭션 경계 점검**: 해당 없음
- **시나리오 충족 점검**: `verification.md`의 시나리오를 적은 방법으로 확인할 수 있다.

## 구조 결정

| 위치 | 생기거나 바뀌는 것 |
| --- | --- |
| `src/api/memberRequest.ts` | 요청마다 제한 시간을 정할 수 있게 `timeoutMs`를 받는다. 주지 않으면 지금처럼 10초다 |
| `src/api/admin/refunds.ts` (새) | 계약의 타입, 요청 둘, 응답 검사, 실패 분류 |
| `src/hooks/admin/useAdminRefunds.ts` (새) | 목록 조회 hook과 운영자 환불 hook |
| `src/components/admin/refundText.ts` (새) | 이유의 이름과 결과의 문구 |
| `src/components/admin/RefundList.tsx` (새) | 환불의 세 줄과 버튼 |
| `src/components/admin/useRefundRequest.ts` (새) | 운영자 환불을 보내고 결과를 toast로 알린다 |
| `src/components/admin/paths.ts` | 환불 목록의 주소 |
| `src/pages/admin/AdminRefundsPage.tsx` (새), `src/pages/admin/index.ts`, `src/router/index.tsx` | 환불 화면과 그 경로 |
| `src/components/ui/Notice.tsx` (새), `src/components/product/ProductListView.tsx` | 목록 자리의 안내를 `Notice`로 옮겨 상품 목록과 환불 목록이 함께 쓴다. 상품 목록의 모양과 동작은 바뀌지 않는다 |
| `src/components/layout/Header.tsx` | "상품 관리" 뒤의 "환불 관리" |
| `src/test/adminRefunds.ts` (새) | 운영자 환불을 반영하는 가짜 환불 서버 |

- 답을 기다리는 환불은 화면의 state가 아니라 TanStack Query의 mutation 캐시에서 읽는다. 다른 화면에 다녀와도 그 환불의 버튼이 막혀 있게 하려는 것이다.
- 재고 화면과 달리 환불 화면에는 화면에 남는 안내를 두지 않는다. 완료되지 않은 환불은 목록에 남고 다시 눌러도 결제사 취소가 많아야 하나라, 결과를 놓쳐도 목록에서 이어 갈 수 있다.
- `Header.test.tsx`에서 운영자 메뉴의 순서를 보는 기대값에 "환불 관리"를 더한다.
- `src/router/AdminLoading.test.tsx`의 관리자 주소 목록에 `/admin/refunds`를 더한다.

Root Sync에서 고칠 루트 문서는 `docs/architecture.md`(폴더 구조, 상태 관리, 라우팅, 조회를 다시 부르는 방법을 따로 정한 hook 목록)다.

## 설계 문서 구성

- [x] `screens.md`
- [x] `data-layer.md`
- [ ] `adr.md`: 되돌리면 사고가 나는 새 결정이 없다. 회원 요청, 회원을 넣은 query key, 1분 제한은 이미 있는 ADR을 따른다

## Phase 구성

통합 지점이 하나라 나누지 않는다.

- **`1-main`**: 관리자 환불 요청과 hook, 환불 화면과 메뉴. 이 phase 끝에 "운영자가 운영자 환불 대상을 보고 하나를 골라 운영자 환불하며, 완료된 것만 완료라고 보이고, 연달아 눌러도 답을 기다리는 동안 요청이 하나이며, 상품과 재고 화면은 그대로다"가 검증된다.

## 복잡도·예외 기록

- 결과를 모르는 운영자 환불을 저절로 다시 보내지 않는다. 계약은 몇 번이든 다시 보내도 된다고 정했고 공통 처리는 그런 요청을 3번 다시 보낸다. 앞 요청을 서버가 처리하는 중이면 지난번에 정해진 이유가 돌아와 결과를 잘못 알릴 수 있어, 저절로 다시 보내지 않기로 사용자가 정했다.
- 로그인을 이어 가는 요청의 답을 받지 못한 목록 조회는 3번 다시 부르지 않는다. 그 요청을 이미 3초 간격으로 3번 다시 보낸 뒤라, 또 부르면 기다림만 길어진다.
