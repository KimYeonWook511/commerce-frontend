# UI는 React + TypeScript로 만들고 Vite로 빌드한다

- Status: accepted
- Date: 2026-06-11

## Context

TanStack Query 생태계가 API 호출이 많은 커머스에 적합하다. Vite가 정적 빌드 환경(Nginx 서빙)에 적합하다. 나중에 React Native 확장 시 로직 레이어 재사용이 가능하다.

## Decision

UI 프레임워크로 React 18 + TypeScript, 빌드 도구로 Vite를 사용한다.

## Consequences

SSR이 필요한 경우 Next.js로 전환해야 한다.
