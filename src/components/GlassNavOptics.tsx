import { useMemo } from 'react';

// Encode the inward normal of a rounded glass cross-section in red and green.
// The center stays neutral: only the curved rim bends the rendered backdrop.
function displacementField(width = 144, height = 50, radius = height / 2, rimWidth = 10, horizontalStrength = 119) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  const pixels = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x + .5;
      const dx = px - Math.min(width - radius, Math.max(radius, px));
      const py = y + .5;
      const dy = py - Math.min(height - radius, Math.max(radius, py));
      const length = Math.hypot(dx, dy);
      const depth = radius - length;
      const band = depth > 0 && depth < rimWidth ? Math.sin(Math.PI * depth / rimWidth) ** .8 : 0;
      const offset = (y * width + x) * 4;
      pixels.data[offset] = Math.round(128 - (dx / (length || 1)) * band * horizontalStrength);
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
  const sidebar = useMemo(() => displacementField(170, 38, 19, 12), []);
  const collapsed = useMemo(() => displacementField(44, 38, 19, 10), []);
  return <svg className="glass-nav-optics" aria-hidden="true" focusable="false" width="0" height="0">
    {field && <defs>
      {([['luma-nav-refraction', .23, field], ['luma-rail-refraction', .075, field], ['luma-sidebar-refraction', .19, sidebar], ['luma-sidebar-compact-refraction', .19, collapsed]] as const).map(([id, scale, map]) => map &&
        <filter key={id} id={id} x="0" y="0" width="1" height="1" filterUnits="objectBoundingBox"
          primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
          <feImage href={map} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="rim-vector" />
          <feDisplacementMap in="SourceGraphic" in2="rim-vector" scale={scale} xChannelSelector="R" yChannelSelector="G" />
        </filter>)}
    </defs>}
  </svg>;
}


export function GlassDeckOptics({ id = "luma-deck-refraction" }: { id?: string } = {}) {
  const field = useMemo(() => displacementField(128, 104, 13, 12), []);
  return <svg className="glass-nav-optics" aria-hidden="true" focusable="false" width="0" height="0">
    {field && <defs>
      <filter id={id} x="0" y="0" width="1" height="1" filterUnits="objectBoundingBox"
        primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
        <feImage href={field} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="deck-vector" />
        <feDisplacementMap in="SourceGraphic" in2="deck-vector" scale=".105" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </defs>}
  </svg>;
}

// Header lenses need a capsule-shaped normal field, not the almost-square
// deck map stretched over a shallow rail. A wider rim samples the scene
// more strongly without changing the controls or filtering their text.
export function GlassHeaderOptics() {
  const source = useMemo(() => displacementField(140, 50, 25, 16), []);
  const tools = useMemo(() => displacementField(205, 45, 22.5, 14), []);
  return <svg className="glass-nav-optics" aria-hidden="true" focusable="false" width="0" height="0">
    <defs>{([['luma-header-source-refraction', source, .29], ['luma-header-tools-refraction', tools, .24]] as const).map(([id, field, scale]) => field &&
      <filter key={id} id={id} x="0" y="0" width="1" height="1" filterUnits="objectBoundingBox"
        primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
        <feImage href={field} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="header-vector" />
        <feDisplacementMap in="SourceGraphic" in2="header-vector" scale={scale} xChannelSelector="R" yChannelSelector="G" />
      </filter>)}</defs>
  </svg>;
}

// A wide floating transport needs a shallow capsule rather than a square
// field. Reduce horizontal vector amplitude so aspect-ratio scaling does
// not produce huge lateral shifts at desktop width.
export function GlassTransportOptics() {
  const compact = useMemo(() => displacementField(240, 35, 17.5, 12, 25), []);
  const wide = useMemo(() => displacementField(480, 35, 17.5, 12, 15), []);
  return <svg className="glass-nav-optics" aria-hidden="true" focusable="false" width="0" height="0">
    <defs>{([['luma-transport-compact', compact], ['luma-transport-wide', wide]] as const).map(([id, field]) => field &&
      <filter key={id} id={id} x="0" y="0" width="1" height="1" filterUnits="objectBoundingBox"
        primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
        <feImage href={field} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="transport-vector" />
        <feDisplacementMap in="SourceGraphic" in2="transport-vector" scale=".22" xChannelSelector="R" yChannelSelector="G" />
      </filter>)}</defs>
  </svg>;
}
// The Home selection is a short capsule rather than the long rail. Its
// normalized map bends the backdrop while the native label stays above it.
export function GlassHubOptics() {
  const field = useMemo(() => displacementField(108, 44, 22, 12), []);
  return <svg className="glass-nav-optics" aria-hidden="true" focusable="false" width="0" height="0">
    {field && <defs><filter id="luma-hub-refraction" x="0" y="0" width="1" height="1" filterUnits="objectBoundingBox"
      primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
      <feImage href={field} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="hub-vector" />
      <feDisplacementMap in="SourceGraphic" in2="hub-vector" scale=".22" xChannelSelector="R" yChannelSelector="G" />
    </filter></defs>}
  </svg>;
}
