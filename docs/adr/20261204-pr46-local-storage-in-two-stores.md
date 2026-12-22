# api·hooks·store 레이어는 웹 전용 API 없이 두고 localStorage는 store 두 파일에서만 접근한다

- Status: superseded by [20261222-pr65-local-storage-in-three-stores](20261222-pr65-local-storage-in-three-stores.md)
- Date: 2026-12-04

## Context

이 결정은 [20260611-pr14-platform-independent-layers](20260611-pr14-platform-independent-layers.md)를 대체한다. 그 ADR은 `localStorage`를 `authStore.ts` 한 곳에서만 접근하게 했다. 결제 승인 요청을 저절로 보낼 차례를 탭과 새로고침을 넘어 기억하려면 그 기록도 `localStorage`에 둬야 한다([20261204-pr46-approval-send-record-in-local-storage](20261204-pr46-approval-send-record-in-local-storage.md)). 저장소 접근을 한 파일로 모으고 `authStore.ts`도 그 파일을 쓰게 하는 안은 로그인 코드를 고쳐야 해서 고르지 않았다.

## Decision

- 나중에 React Native 앱 추가 시 이 레이어들을 그대로 재사용하고, UI 레이어(`components/`, `pages/`)만 교체한다.
- `src/api/`, `src/hooks/`, `src/store/`를 웹 전용 API 없이 유지한다. hook이 가져오는 `src/mocks/`도 같은 제약을 따른다.
- `localStorage` 등 플랫폼별 스토리지는 추상화 계층 없이 `src/store/authStore.ts`와 `src/store/paymentApprovalStore.ts`에서만 접근한다. `paymentApprovalStore.ts`는 결제 승인 요청 기록만 다룬다.

## Consequences

- 로그인 코드를 건드리지 않고, 저장소를 바꿀 때 고칠 곳을 store 두 파일로 한정한다.
- React Native로 옮길 때 저장소를 바꿀 파일이 둘이다.
