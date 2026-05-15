# 브랜치 컨벤션

## 기본 규칙

- `develop`을 base 브랜치로 사용한다.
- 브랜치는 반드시 `git worktree add`로 생성한다.
- PR은 `develop`을 base로 생성한다.

## 생성 명령

```bash
git worktree add worktrees/<type>-<name> -b <type>/<name> develop
```

## 브랜치 타입

| 타입 | 용도 |
|---|---|
| `feature` | 새 기능 구현 |
| `fix` | 버그 수정 |
| `refactor` | 기능 변경 없는 구조 개선 |
| `test` | 테스트 추가/수정 |
| `docs` | 문서 수정 |
| `chore` | 설정, 빌드, 자동화 등 |

## 예시

```bash
git worktree add worktrees/feature-login -b feature/login develop
git worktree add worktrees/fix-token-refresh -b fix/token-refresh develop
git worktree add worktrees/docs-architecture -b docs/architecture develop
```
