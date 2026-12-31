import { Link, useSearchParams } from 'react-router-dom';
import { kontrolLotu, parcaEtiketi } from '../../../../../../arkon/web/src/data/parca.ts';
import { sayfaAdresi } from '../adresler.ts';
import { PAKET_DURUMLARI, paketKartDurumu } from './kurallar.ts';
import type { Pkg, Result } from './tipler.ts';

// Bölünmüş işin parçaları ayrı pakettir ve terminale onlar gider. Bağlantılar işin adresiyle geldiği için parçaya buradan geçilir.
export function ParcaListesi({ parcalar, sonuclar, acik, durum }: { parcalar: readonly Pkg[]; sonuclar: Readonly<Record<string, Result>>; acik: string | null; durum: unknown }) {
  const [arama] = useSearchParams();
  const sorgu = arama.toString();
  return (
    <section className="tc-ay2-kart" aria-label="İşin parçaları">
      <b>{parcalar.some((p) => kontrolLotu(p) !== null) ? 'Operasyon kontrol lotlarına bölünmüş: her lotun kartı ayrıdır' : 'İş bölünmüş: her parça ayrı hazırlanır ve terminale ayrı gider'}</b>
      <ul className="tc-ay2-kalanlar tc-ay2-parcalar">
        {parcalar.map((p) => {
          const ad = parcaEtiketi(p) ?? `Parça ${/\d+$/.exec(p.id)?.[0] ?? ''}`;
          const notlar = (sonuclar[p.id]?.pins ?? []).filter((x) => x.status !== 'done').length;
          return (
            <li key={p.id}>
              {p.id === acik ? <b aria-current="page">{ad}</b> : <Link className="tc-ay2-bag" to={{ pathname: sayfaAdresi('hazirlik', p.id), search: sorgu }} replace state={durum}>{ad}</Link>}
              <small>{[p.id === acik ? 'Bu sayfa' : '', p.machine, PAKET_DURUMLARI[paketKartDurumu(p, sonuclar[p.id])].l.replace('Paket: ', ''), notlar > 0 ? `${String(notlar)} açık resim notu` : ''].filter(Boolean).join(' · ')}</small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
