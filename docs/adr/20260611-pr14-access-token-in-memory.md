# accessToken은 메모리에, refreshToken은 localStorage에 저장한다

- Status: superseded by [20261223-pr66-refresh-token-in-cookie](20261223-pr66-refresh-token-in-cookie.md)
- Date: 2026-06-11

## Context

`accessToken`을 `localStorage`에 저장하면 XSS에 노출된다. 메모리 저장 시 새로고침 시 소멸하지만 `refreshToken`으로 자동 재발급하여 UX를 보완한다.

## Decision

`accessToken`은 Zustand 메모리에, `refreshToken`은 `localStorage`에 저장한다.

## Consequences

`refreshToken`이 `localStorage`에 있어 XSS 취득 시 재발급 가능하다. httpOnly 쿠키 방식은 Backend 변경이 필요해 MVP에서 채택하지 않았다.
