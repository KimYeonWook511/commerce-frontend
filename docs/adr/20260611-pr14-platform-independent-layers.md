# api·hooks·store 레이어는 웹 전용 API 없이 유지한다

- Status: superseded by [20261204-pr46-local-storage-in-two-stores](20261204-pr46-local-storage-in-two-stores.md)
- Date: 2026-06-11

## Context

나중에 React Native 앱 추가 시 이 레이어들을 그대로 재사용하고, UI 레이어(`components/`, `pages/`)만 교체한다.

## Decision

`src/api/`, `src/hooks/`, `src/store/`를 웹 전용 API 없이 유지한다.

## Consequences

`localStorage` 등 플랫폼별 스토리지는 추상화 계층 없이 `authStore.ts` 한 곳에서만 접근하므로, 나중에 교체 시 해당 파일만 수정하면 된다.
