# 스타일링은 Tailwind CSS로 한다

- Status: accepted
- Date: 2026-06-11

## Context

유틸리티 우선(Utility-first) 방식으로 별도 CSS 파일 관리 없이 컴포넌트 단위 스타일링이 가능하다.

## Decision

스타일링 도구로 Tailwind CSS를 사용한다.

## Consequences

클래스명이 HTML에 강하게 결합되어 다른 스타일링 방식으로의 교체는 사실상 전체 UI 재작업에 가깝다.
