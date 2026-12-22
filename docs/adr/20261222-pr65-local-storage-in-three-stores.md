# api·hooks·store 레이어는 웹 전용 API 없이 두고 localStorage는 store 세 파일에서만 접근한다

- Status: accepted
- Date: 2026-12-22

## Context

이 결정은 [20261204-pr46-local-storage-in-two-stores](20261204-pr46-local-storage-in-two-stores.md)를 대체한다. 그 ADR은 `localStorage`를 `authStore.ts`와 `paymentApprovalStore.ts`에서만 접근하게 했다. 결과를 모르는 취소의 취소 멱등 키를 새로고침 뒤에도 다시 쓰려면 그 키도 `localStorage`에 둬야 한다([20261222-pr65-cancel-key-record-in-local-storage](20261222-pr65-cancel-key-record-in-local-storage.md)). `paymentApprovalStore.ts`에 함께 두는 안은 결제 승인 기록과 지우는 조건이 달라 한 파일이 두 규칙을 갖게 되어 고르지 않았다. 저장소 접근을 한 파일로 모으고 `authStore.ts`도 그 파일을 쓰게 하는 안은 이번에도 로그인 코드를 고쳐야 해서 고르지 않았다.

## Decision

- 나중에 React Native 앱 추가 시 이 레이어들을 그대로 재사용하고, UI 레이어(`components/`, `pages/`)만 교체한다.
- `src/api/`, `src/hooks/`, `src/store/`를 웹 전용 API 없이 유지한다. hook이 가져오는 `src/mocks/`도 같은 제약을 따른다.
- `localStorage` 등 플랫폼별 스토리지는 추상화 계층 없이 `src/store/authStore.ts`, `src/store/paymentApprovalStore.ts`, `src/store/cancelKeyStore.ts`에서만 접근한다. `paymentApprovalStore.ts`는 결제 승인 요청 기록만 다룬다. `cancelKeyStore.ts`는 결과를 모르는 취소의 취소 멱등 키만 다룬다.

## Consequences

- 저장소를 바꿀 때 고칠 곳을 store 세 파일로 한정한다.
- 기록마다 지우는 조건이 달라도 파일 하나가 규칙 하나만 갖는다.
- React Native로 옮길 때 저장소를 바꿀 파일이 셋이다.
