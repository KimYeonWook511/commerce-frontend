# PR 컨벤션

## 제목 형식

```
<type>: <변경 요약>
```

- 변경 요약은 명사형으로 작성한다.
- 마침표로 끝내지 않는다.

## 예시

```
feat: 로그인 페이지 구현
fix: 토큰 만료 시 무한 리다이렉트 수정
refactor: API 클라이언트 인터셉터 구조 개선
chore: CI 워크플로우 추가
```

## 규칙

- base 브랜치는 `develop`이다.
- 구현 또는 테스트가 미완료인 경우 draft PR로 생성한다.
- PR 본문은 `.github/pull_request_template.md` 템플릿을 사용한다.
- `gh pr create` 전에 이 문서를 확인한다.
