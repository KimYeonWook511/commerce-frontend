import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ProductImage from './ProductImage'

const URL_A = 'https://example.com/a.jpg'
const URL_B = 'https://example.com/b.jpg'

const image = () => screen.queryByRole('img', { name: '셔츠' })
const empty = () => screen.queryByText('사진 없음')

describe('ProductImage', () => {
  it('주소가 있으면 사진을 보인다', () => {
    render(<ProductImage imageUrl={URL_A} name="셔츠" />)

    expect(image()?.getAttribute('src')).toBe(URL_A)
    expect(empty()).toBeNull()
  })

  it.each([null, '', '  '])('주소가 %j이면 빈 사진 표시를 보인다', (imageUrl) => {
    render(<ProductImage imageUrl={imageUrl} name="셔츠" />)

    expect(image()).toBeNull()
    expect(empty()).toBeTruthy()
  })

  it('불러오지 못하면 빈 사진 표시를 보이고, 주소가 바뀔 때마다 다시 불러 본다', () => {
    const { rerender } = render(<ProductImage imageUrl={URL_A} name="셔츠" />)
    fireEvent.error(image()!)
    expect(image()).toBeNull()
    expect(empty()).toBeTruthy()

    rerender(<ProductImage imageUrl={URL_B} name="셔츠" />)
    expect(image()?.getAttribute('src')).toBe(URL_B)

    rerender(<ProductImage imageUrl={URL_A} name="셔츠" />)
    expect(image()?.getAttribute('src')).toBe(URL_A)
  })
})
