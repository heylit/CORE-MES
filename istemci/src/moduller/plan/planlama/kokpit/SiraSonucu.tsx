import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { isAdi } from './KilitKaydi.tsx';
import type { KokpitModeli } from './kurallar.ts';

// Canlı planda sabit iş sıraya konmaz; çaresi yalnız kilitleme yetkisi olana gösterilir.
export function OrtakSabitSatiri({ isId, neden, m, kaldir, kapat }: {
  isId: string; neden: string; m: Pick<KokpitModeli, 'isler' | 'emirler'>; kaldir: (() => void) | null; kapat: () => void;
}) {
  return (
    <div className="tc-pyq-ps-serit tc-pyq-tasima-seridi" data-ps-serit="tasima" data-ton="uyari" role="status" data-ortak-sabit={isId}>
      <p><Simge ad="lock" boyut="k" />{`${isAdi(m, isId)} sıraya girmedi: ${neden}${kaldir === null ? ' Çözmek plan kilitleme yetkisi ister.' : ' Çözünce emrin bütün sabitlemeleri kalkar ve emir yeniden dizilir.'}`}</p>
      {kaldir !== null && <Dugme simge="rotate" onClick={kaldir}>Sabitlemeyi çöz ve yeniden diz</Dugme>}
      <Dugme tur="birincil" onClick={kapat}>Tamam</Dugme>
    </div>
  );
}
