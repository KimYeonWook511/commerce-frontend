import { create } from 'zustand'
import { v4 as uuidv4 } from 'uuid'

const STORAGE_KEY = 'paymentApprovalRecords'
const RECORD_TTL_MS = 24 * 60 * 60 * 1000

/**
 * 결제 번호별 승인 요청 기록.
 * - `TO_SEND`: 결제창을 열기 직전에 쓴다. 이 기록이 있을 때만 승인 요청을 저절로 보낸다
 * - `UNKNOWN`: 승인 요청을 보내기 직전에 쓴다. 결과를 아직 모른다
 * - `PG_UNAVAILABLE`: 결제사 장애라는 거부를 받았다
 * - `NOT_PROCESSED`: 로그인이 이어지지 않아 승인 요청이 처리되지 않았다
 */
export type ApprovalRecord =
  | { state: 'TO_SEND'; requestId: null; writtenAt: number; orderId: number }
  | {
      state: 'UNKNOWN' | 'PG_UNAVAILABLE' | 'NOT_PROCESSED'
      requestId: string
      writtenAt: number
      paymentKey: string
      /** 결제창 금액(원) */
      amount: number
    }

export type ApprovalRecordState = ApprovalRecord['state']

export interface MarkUnknownResult {
  /** 바꾸기 직전의 기록. 같은 읽기에서 얻었다 */
  previous: ApprovalRecord | null
  requestId: string
  written: boolean
}

/** `skipped`는 기록의 요청 id가 달라 바꾸지 않은 것이다. */
export type RequestBoundResult = 'done' | 'skipped' | 'failed'

type RecordMap = Record<string, ApprovalRecord>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const toApprovalRecord = (value: unknown): ApprovalRecord | null => {
  if (!isRecord(value) || typeof value.writtenAt !== 'number' || !Number.isFinite(value.writtenAt)) return null
  const { state, requestId, writtenAt, orderId, paymentKey, amount } = value
  if (state === 'TO_SEND') {
    return requestId === null && isPositiveInteger(orderId) ? { state, requestId, writtenAt, orderId } : null
  }
  if (state !== 'UNKNOWN' && state !== 'PG_UNAVAILABLE' && state !== 'NOT_PROCESSED') return null
  if (typeof requestId !== 'string' || typeof paymentKey !== 'string' || typeof amount !== 'number') return null
  return { state, requestId, writtenAt, paymentKey, amount }
}

const isExpired = (record: ApprovalRecord, now: number) => now - record.writtenAt > RECORD_TTL_MS

const writeMap = (map: RecordMap): boolean => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
    return true
  } catch {
    return false
  }
}

/** 매번 저장소를 다시 읽고, 24시간이 지난 기록은 지운 뒤 없는 것으로 돌려준다. 읽지 못하면 기록이 없는 것으로 본다. */
const readMap = (): RecordMap => {
  let raw: string | null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
  } catch {
    return {}
  }
  if (raw === null) return {}

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {}
  }
  if (!isRecord(parsed)) return {}

  const now = Date.now()
  const map: RecordMap = {}
  let hasExpired = false
  for (const [paymentNumber, value] of Object.entries(parsed)) {
    const record = toApprovalRecord(value)
    if (record === null) continue
    if (isExpired(record, now)) {
      hasExpired = true
      continue
    }
    map[paymentNumber] = record
  }
  if (hasExpired) writeMap(map)
  return map
}

const withoutRecord = (map: RecordMap, paymentNumber: string): RecordMap => {
  const next = { ...map }
  delete next[paymentNumber]
  return next
}

const markForRequest = (
  paymentNumber: string,
  requestId: string,
  state: 'PG_UNAVAILABLE' | 'NOT_PROCESSED',
): RequestBoundResult => {
  const map = readMap()
  const record = map[paymentNumber]
  if (record?.requestId !== requestId) return 'skipped'
  const written = writeMap({ ...map, [paymentNumber]: { ...record, state, writtenAt: Date.now() } })
  return written ? 'done' : 'failed'
}

interface PaymentApprovalState {
  getRecord: (paymentNumber: string) => ApprovalRecord | null
  /** 결제창을 열기 직전에 보낼 차례를 쓴다. */
  markToSend: (paymentNumber: string, orderId: number) => boolean
  /** 승인 요청을 보내기 직전에 새 요청 id로 결과를 모름을 쓴다. */
  markUnknown: (paymentNumber: string, request: { paymentKey: string; amount: number }) => MarkUnknownResult
  /** 기록의 요청 id가 같을 때만 결제사 장애로 바꾼다. */
  markPgUnavailable: (paymentNumber: string, requestId: string) => RequestBoundResult
  /** 기록의 요청 id가 같을 때만 처리되지 않음으로 바꾼다. */
  markNotProcessed: (paymentNumber: string, requestId: string) => RequestBoundResult
  /** 기록의 요청 id가 같을 때만 지운다. */
  clearForRequest: (paymentNumber: string, requestId: string) => RequestBoundResult
  /** 요청 id와 상관없이 지운다. `READY`가 아닌 상태를 받았을 때 쓴다. */
  clear: (paymentNumber: string) => boolean
  /** 한 주문의 보낼 차례만 지운다. 이미 보낸 승인 요청의 기록은 남긴다. */
  clearToSendOfOrder: (orderId: number) => boolean
}

// 판단은 store 메모리가 아니라 매번 localStorage로 한다. 다른 탭이 바꾼 기록을 놓치지 않으려는 것이다.
export const usePaymentApprovalStore = create<PaymentApprovalState>()(() => ({
  getRecord: (paymentNumber) => readMap()[paymentNumber] ?? null,

  markToSend: (paymentNumber, orderId) => {
    const map = readMap()
    return writeMap({ ...map, [paymentNumber]: { state: 'TO_SEND', requestId: null, writtenAt: Date.now(), orderId } })
  },

  markUnknown: (paymentNumber, { paymentKey, amount }) => {
    const map = readMap()
    const previous = map[paymentNumber] ?? null
    const requestId = uuidv4()
    const written = writeMap({
      ...map,
      [paymentNumber]: { state: 'UNKNOWN', requestId, writtenAt: Date.now(), paymentKey, amount },
    })
    return { previous, requestId, written }
  },

  markPgUnavailable: (paymentNumber, requestId) => markForRequest(paymentNumber, requestId, 'PG_UNAVAILABLE'),

  markNotProcessed: (paymentNumber, requestId) => markForRequest(paymentNumber, requestId, 'NOT_PROCESSED'),

  clearForRequest: (paymentNumber, requestId) => {
    const map = readMap()
    if (map[paymentNumber]?.requestId !== requestId) return 'skipped'
    return writeMap(withoutRecord(map, paymentNumber)) ? 'done' : 'failed'
  },

  clear: (paymentNumber) => {
    const map = readMap()
    if (!(paymentNumber in map)) return true
    return writeMap(withoutRecord(map, paymentNumber))
  },

  clearToSendOfOrder: (orderId) => {
    const entries = Object.entries(readMap())
    const kept = entries.filter(([, record]) => record.state !== 'TO_SEND' || record.orderId !== orderId)
    return kept.length === entries.length || writeMap(Object.fromEntries(kept))
  },
}))
