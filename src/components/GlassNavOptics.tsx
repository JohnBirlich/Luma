import { useMemo } from 'react';

// Encode the inward normal of a rounded glass cross-section in red and green.
// The center stays neutral: only the curved rim bends the rendered backdrop.
function displacementField() {
  const width = 144, height = 50;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  const pixels = ctx.createImageData(width, height);
  const radius = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x + .5;
      const dx = px - Math.min(width - radius, Math.max(radius, px));
      const dy = y + .5 - radius;
      const length = Math.hypot(dx, dy);
      const depth = radius - length;
      const band = depth > 0 && depth < 10 ? Math.sin(Math.PI * depth / 10) ** .8 : 0;
      const offset = (y * width + x) * 4;
      pixels.data[offset] = Math.round(128 - (dx / (length || 1)) * band * 119);
      pixels.data[offset + 1] = Math.round(128 - (dy / (length || 1)) * band * 116);
      pixels.data[offset + 2] = 128;
      pixels.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/png');
}

export function GlassNavOptics() {
  const field = useMemo(displacementField, []);
  return <svg className="glass-nav-optics" aria-hidden="true" focusable="false" width="0" height="0">
    {field && <defs>
      {([['luma-nav-refraction', .23], ['luma-rail-refraction', .075]] as const).map(([id, scale]) =>
        <filter key={id} id={id} x="0" y="0" width="1" height="1" filterUnits="objectBoundingBox"
          primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
          <feImage href={field} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="rim-vector" />
          <feDisplacementMap in="SourceGraphic" in2="rim-vector" scale={scale} xChannelSelector="R" yChannelSelector="G" />
        </filter>)}
    </defs>}
  </svg>;
}
