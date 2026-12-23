import { useState } from 'react'

interface ProductImageProps {
  imageUrl: string | null
  name: string
  className?: string
}

function LoadableImage({ imageUrl, name, className = '' }: ProductImageProps) {
  const [failed, setFailed] = useState(false)

  if (failed || imageUrl === null || imageUrl.trim() === '') {
    return (
      <div className={`flex h-full w-full items-center justify-center text-sm text-(--color-muted) ${className}`}>
        사진 없음
      </div>
    )
  }
  return (
    <img
      src={imageUrl}
      alt={name}
      onError={() => setFailed(true)}
      className={`h-full w-full object-cover ${className}`}
    />
  )
}

/** 상품의 대표 사진이다. 감싼 자리를 채운다. 주소가 바뀌면 다시 불러 본다. */
export default function ProductImage(props: ProductImageProps) {
  return <LoadableImage key={props.imageUrl} {...props} />
}
