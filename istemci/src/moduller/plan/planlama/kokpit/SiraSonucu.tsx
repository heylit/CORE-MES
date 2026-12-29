import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { isAdi } from './KilitKaydi.tsx';
import type { KokpitModeli } from './kurallar.ts';
import type { SiraSonucu } from './siraya-birakma.ts';

// 5518: sıraya bırakılan işin dizildikten sonraki gerçek yeri; istenen yer tutmadıysa nedeni.
export function SiraSonucuSatiri({ r, m, zaman, kapat, geriAl }: {
  r: SiraSonucu; m: Pick<KokpitModeli, 'isler' | 'emirler' | 'tezgahlar'>; zaman: (t: number) => string; kapat: () => void; geriAl: (() => void) | null;
}) {
  const tezgah = m.tezgahlar.find((t) => t.id === r.tezgah)?.kod ?? r.tezgah, yan = `${isAdi(m, r.komsu)} işinin ${r.once ? 'önünde' : 'ardında'}`;
  return (
    <div className="tc-pyq-ipucu tc-pyq-tasima-onayi tc-pyq-guncelleme" role="status" data-sira-sonucu={r.tuttu ? 'tuttu' : 'tutmadi'}>
      <span><Simge ad={r.tuttu ? 'check' : 'alert'} boyut="k" />{`${isAdi(m, r.isId)}: ${tezgah}, ${zaman(r.S)}. ${r.tuttu ? `İstenen yerde, ${yan}.` : `İstenen yer (${yan}) tutmadı: ${r.neden ?? ''}.`}`}</span>
      <Dugme tur="birincil" onClick={kapat}>Tamam</Dugme>
      {geriAl !== null && <Dugme simge="back" onClick={geriAl}>Geri al</Dugme>}
    </div>
  );
}

// Canlı planda sabit iş sıraya konmaz; çaresi yalnız kilitleme yetkisi olana gösterilir.
export function OrtakSabitSatiri({ isId, neden, m, kaldir, kapat }: {
  isId: string; neden: string; m: Pick<KokpitModeli, 'isler' | 'emirler'>; kaldir: (() => void) | null; kapat: () => void;
}) {
  return (
    <div className="tc-pyq-ipucu tc-pyq-tasima-onayi tc-pyq-guncelleme" role="status" data-ortak-sabit={isId}>
      <span><Simge ad="lock" boyut="k" />{`${isAdi(m, isId)} sıraya girmedi: ${neden}${kaldir === null ? ' Çözmek plan kilitleme yetkisi ister.' : ' Kilidi kaldırınca emrin bütün kilitleri kalkar ve emir yeniden dizilir.'}`}</span>
      {kaldir !== null && <Dugme simge="rotate" onClick={kaldir}>Kilidi kaldır ve yeniden diz</Dugme>}
      <Dugme tur="birincil" onClick={kapat}>Tamam</Dugme>
    </div>
  );
}
