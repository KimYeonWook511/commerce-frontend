import {
  createMemoryRouter,
  parsePath,
  type InitialEntry,
  type Location,
  type RouteObject,
} from 'react-router-dom'

type Router = ReturnType<typeof createMemoryRouter>

const histories = new WeakMap<Router, { entries: Location[]; index: number }>()

const toLocation = (entry: InitialEntry, index: number): Location => {
  const { pathname = '/', search = '', hash = '', state = null, key } =
    typeof entry === 'string' ? (parsePath(entry) as Partial<Location>) : entry
  return { pathname, search, hash, state, key: key ?? `initial-${index}` } as Location
}

/** `initialEntries`의 마지막 것을 연다. 메모리 라우터는 방문 기록을 보여 주지 않아 `historyOf`가 돌려줄 것을 따로 적는다. */
export function createRouterWithHistory(routes: RouteObject[], initialEntries: InitialEntry[]): Router {
  const entries = initialEntries.map(toLocation)
  const history = { entries, index: entries.length - 1 }
  const router = createMemoryRouter(routes, { initialEntries: entries })
  router.subscribe(({ location, historyAction }) => {
    if (location.key === history.entries[history.index].key) return
    if (historyAction === 'PUSH') {
      history.entries = [...history.entries.slice(0, history.index + 1), location]
      history.index += 1
    } else if (historyAction === 'REPLACE') {
      history.entries[history.index] = location
    } else {
      history.index = history.entries.findIndex(({ key }) => key === location.key)
    }
  })
  histories.set(router, history)
  return router
}

/** 처음부터 지금 화면까지의 방문 기록 */
export const historyOf = (router: Router): Location[] => {
  const { entries, index } = histories.get(router)!
  return entries.slice(0, index + 1)
}
