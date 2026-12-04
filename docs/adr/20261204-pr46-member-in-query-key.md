# 회원의 것을 조회하는 query key 앞부분에 회원 이메일을 넣는다

- Status: accepted
- Date: 2026-12-04

## Context

로그아웃해도 조회 결과가 TanStack Query cache에 남아, 같은 탭에서 로그인한 다른 회원에게 앞 회원의 주문이 보일 수 있다. 로그아웃할 때 cache를 비우는 안은 토큰 재발급 실패처럼 로그아웃이 일어나는 곳마다 빠뜨리지 않아야 해서 고르지 않았다.

## Decision

회원의 것을 조회하는 query key의 앞부분에 회원의 이메일을 넣는다.

## Consequences

- 로그아웃이 어디서 일어나든 key가 달라져 앞 회원의 결과를 읽지 못한다.
- 회원의 것을 조회하는 hook을 만들 때마다 key에 회원을 넣어야 한다.
