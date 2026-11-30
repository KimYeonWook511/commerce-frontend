# ADR 컨벤션

ADR(Architecture Decision Record)을 쓰고 관리하는 규칙이다. ADR은 `docs/adr/`에 결정 하나당 파일 하나로 두고, log4brains로 검색할 수 있는 사이트를 만들어 본다.

---

## 무엇을 ADR로 남기나

코드는 무엇을 했는지 보여 주지만 왜 그렇게 했는지는 남기지 않는다. ADR은 이 시스템을 왜 이런 방향으로 짓는지를 남긴다.

| 기록 위치 | 무엇을 |
| --- | --- |
| 코드 주석 | 이 줄에서 왜 이렇게 했나 |
| 커밋 / PR 설명 | 이 변경을 왜 했나 |
| **ADR** | 이 시스템을 왜 이런 방향으로 짓나 |
| 컨벤션 문서 | 지금 따라야 할 규칙. ADR의 결정이 여기 반영된다 |

판단 기준은 "6개월 뒤 누가 이걸 모르고 되돌렸다가 사고가 날까?"다. 그렇다면 남기고, 망설여지면 남기지 않는다.

---

## 파일

```
docs/adr/
├── README.md                 ← 이 문서
├── index.md                  ← log4brains 첫 화면
├── template.md
└── YYYYMMDD-pr<번호>-<slug>.md
```

- 파일 이름 예: `20261127-pr16-replace-policy-hook-with-deny.md`
  - `YYYYMMDD`는 결정한 날짜다. log4brains가 이 접두어로 ADR을 알아보고 타임라인을 정렬한다.
  - `pr<번호>`는 그 결정이 들어간 PR 번호다.
  - `<slug>`는 kebab-case 핵심 명사다.
- `README.md`·`index.md`·`template.md` 말고 ADR이 아닌 문서는 이 폴더에 두지 않는다. log4brains가 ADR로 센다.
- 한 파일에 여러 결정을 쌓지 않는다. 여러 PR이 같은 파일을 고치면 머지 충돌이 난다.
- 목록은 손으로 관리하지 않는다. log4brains가 만든다.
- 옛 번호(`ADR-NNN`)로 파일을 찾을 때는 [adr-legacy-numbers.md](../adr-legacy-numbers.md)를 본다.
- 다른 문서에서 가리킬 때는 `PR#16`처럼 짧게 쓴다.

---

## 본문

[template.md](template.md)를 따른다.

- **제목**: 결정을 단언하는 한 문장. "캐시에 대하여"가 아니라 "토큰 재발급은 인터셉터 한 곳에서만 한다"
- **Status**: `proposed` / `accepted` / `superseded by [<파일 이름>](<파일 이름>.md)`
- **Context**: 어떤 상황·제약 때문에 필요했나
- **Decision**: 무엇을 결정했나
- **Consequences**: 얻는 것과 감수하는 trade-off

---

## 고치지 않고 대체한다

- 한 번 쓴 ADR은 본문을 고치지 않는다. 생각이 바뀌면 새 ADR을 쓰고 옛 ADR은 `Status:` 줄만 바꾼다.
- 결정이 일부만 바뀌어도 바뀐 결정과 그대로 남는 결정을 합쳐 새 ADR을 쓰고, 옛 ADR의 `Status:`를 `superseded by [<파일 이름>](<파일 이름>.md)`로 바꾼다. 링크 글자는 `.md`를 뺀 새 파일 이름과 똑같이 적는다.
- 무엇이 왜 바뀌었는지는 새 ADR의 Context에 적는다.
- `Status:` 줄에는 값만 적는다. 설명을 덧붙이면 log4brains가 상태를 잘못 읽거나 사이트를 만들지 못한다.
- 새 ADR이 어느 ADR을 건드리는지 본문에 적는다. 두 작업이 같은 ADR을 대체해 `Status:` 줄이 충돌하면 한쪽 링크만 고르지 않는다. 두 결정이 모순인지 사람이 판단하고 새 ADR 하나로 합친다.

---

## spec-harness 작업 중의 결정

spec-harness로 진행하는 작업은 결정을 그 작업의 spec 폴더(구현 spec은 `docs/spec-harness/implementations/<spec명>/`, 내부 spec은 `docs/spec-harness/specs/<spec명>/`)의 `adr.md`에 생길 때마다 이어 쓴다. Root Sync 단계에서 결정 하나를 파일 하나로 `docs/adr/`에 옮긴다. 그 밖의 작업은 결정이 확정되는 PR에서 `docs/adr/`에 바로 추가한다.

- 작업 폴더의 `adr.md`는 임시 보관이라 한 파일에 쌓아도 된다. 그 안의 번호는 옮길 때 사라진다.
- 작업 폴더가 `_archive/`로 옮겨질 때 `adr.md`도 함께 간다. 정본은 `docs/adr/`의 파일이고, `_archive/`의 것은 그 결정에 어떻게 도달했는지 보여 주는 기록이다.

---

## log4brains로 보기

```bash
npx log4brains preview   # 로컬에서 검색·타임라인으로 본다
npx log4brains build     # 정적 사이트로 빌드한다. 결과는 .log4brains/에 생긴다
```

설정 `.log4brains.yml`은 커밋하고 빌드 결과 `.log4brains/`는 커밋하지 않는다.
