import { FiltreCipleri, Simge } from '../../../../ortak/arayuz/index.ts';
import type { MakineGorunumu } from './is-gruplari.ts';

// Süzgeç cihazda saklanmaz ve sakladığı işi söyler; yoksa iş yine sessizce gizlenir.
export function MakineSuzgeci({ gorunum: { makineler, suzgec, suzgecYaz }, gizli, bos }: { gorunum: MakineGorunumu; gizli: number; bos: boolean }) {
  return (
    <div className="tc-ay1-mk-suzgec">
      <FiltreCipleri etiket="Makine süzgeci" secili={suzgec ?? ''} sec={(m) => suzgecYaz(m === '' ? null : m)}
        secenekler={[{ deger: '', baslik: 'Tümü' }, ...makineler.map((m) => ({ deger: m.id, baslik: m.id }))]} />
      {suzgec !== null && bos ? <p className="tc-ay1-soluk">{suzgec} makinesinde bekleyen iş yok.</p> : null}
      {gizli > 0 ? (
        <button type="button" className="tc-ay1-mk-gizli" onClick={() => suzgecYaz(null)}>
          <Simge ad="eye" boyut="k" /><span>Başka makinelerde {gizli} iş daha var</span><b>Tümünü göster</b>
        </button>
      ) : null}
    </div>
  );
}
