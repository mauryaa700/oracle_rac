import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import type { Vec3 } from '../../../types'

/**
 * A text label drawn into a canvas texture on a sprite. Works inside drei <View>s
 * (unlike DOM-positioned <Html>, which assumes the full-canvas camera).
 */
export function Label3D({
  text,
  position,
  size = 0.32,
  color = '#e2e8f0',
  bg = 'rgba(8,12,28,0.78)',
  border,
  bold = false,
}: {
  text: string
  position: Vec3
  size?: number
  color?: string
  bg?: string | null
  border?: string
  bold?: boolean
}) {
  const { texture, aspect } = useMemo(() => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    const font = `${bold ? 700 : 600} 44px ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif`
    ctx.font = font
    const w = Math.ceil(ctx.measureText(text).width) + 36
    const h = 64
    canvas.width = w
    canvas.height = h
    ctx.font = font
    if (bg) {
      ctx.fillStyle = bg
      roundRect(ctx, 1, 1, w - 2, h - 2, 14)
      ctx.fill()
    }
    if (border) {
      ctx.strokeStyle = border
      ctx.lineWidth = 3
      roundRect(ctx, 2, 2, w - 4, h - 4, 13)
      ctx.stroke()
    }
    ctx.fillStyle = color
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 18, h / 2 + 2)
    const t = new THREE.CanvasTexture(canvas)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    return { texture: t, aspect: w / h }
  }, [text, color, bg, border, bold])
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <sprite position={position} scale={[size * aspect, size, 1]} renderOrder={10}>
      <spriteMaterial map={texture} transparent depthWrite={false} depthTest={false} toneMapped={false} />
    </sprite>
  )
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
