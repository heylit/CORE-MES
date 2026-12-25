import { gidisatEtiketi } from './sorun-yorumu.ts';

const BOY = 20;
const ADIM = 6;
const EN_KISA = 3;

// Günlük sayılar, eskiden yeniye. Görülmeyen gün ince çizgidir: boşluk "ölçülmedi" sanılmasın.
export function SorunCubuklari({ gunler }: { gunler: readonly number[] }) {
  const en = Math.max(1, ...gunler);
  return (
    <svg className="tc-sorun-cubuk" viewBox={`0 0 ${String(gunler.length * ADIM)} ${String(BOY)}`} role="img" aria-label={gidisatEtiketi(gunler)}>
      {gunler.map((n, i) => {
        const boy = n === 0 ? 1 : Math.max(EN_KISA, (n / en) * BOY);
        return <rect key={i} x={i * ADIM} y={BOY - boy} width={ADIM - 2} height={boy} data-bos={n === 0 ? '' : undefined} />;
      })}
    </svg>
  );
}
