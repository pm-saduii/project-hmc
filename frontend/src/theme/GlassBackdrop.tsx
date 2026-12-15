/**
 * Glass look: soft shaded spheres and a ring fixed behind the page, so the frosted cards have
 * something to blur. Brand blue + a touch of the amber accent. Still, so the page stays calm.
 */
const ORBS = [
  { cls: 'orb-a', style: { width: '26vmax', height: '26vmax', top: 'max(300px, 36vh)', right: '-9vmax' } },
  { cls: 'orb-b', style: { width: '13vmax', height: '13vmax', top: 'max(420px, 58vh)', left: '-4vmax' } },
  { cls: 'orb-c', style: { width: '22vmax', height: '22vmax', bottom: '-12vmax', left: '38vw' } },
  { cls: 'orb-d', style: { width: '5vmax', height: '5vmax', top: 'max(520px, 70vh)', right: '33vw' } },
  { cls: 'orb-e', style: { width: '9vmax', height: '9vmax', top: '-3vmax', left: '42vw' } },
];

export default function GlassBackdrop() {
  return (
    <div aria-hidden className="glass-orbs pointer-events-none fixed inset-0 z-0 overflow-hidden">
      {ORBS.map((o) => (
        <i key={o.cls} className={`absolute rounded-full ${o.cls}`} style={o.style} />
      ))}
    </div>
  );
}
