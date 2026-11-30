import { useState } from 'react';
import { DurumKutusu, Simge } from '../../../../ortak/arayuz/index.ts';
import { miktar as miktarMetni, sayi } from '../bicim.ts';
import { usePatlatmaOnizlemesi } from '../veri.ts';
import type { PatlatmaOnizlemeCevabi } from '#paylasilan/sozlesme/rota.ts';
import { agacSirasi, onizlemeMiktari, onizlemeOzeti, turKisa, yerelTur, type OnizlemeDugumu } from './kurallar.ts';
import { tercihOku, tercihYaz } from './ortak.tsx';
import { PatlamisTablo } from './PatlamisTablo.tsx';

// Patlamış rota (1476-F, prototip onayı 1521 A): ürünün çok katmanlı emirde nasıl açılacağı. Salt okunur; numara, dal ve kök başına adet
// sunucunun önizlemesindedir (emir açılışıyla aynı kural). Görünüm yalnız emri açabilene (rota.emre-kopyala) gösterilir.

export function DalRozeti({ dal }: { dal: string | null }) {
  return <span className="tc-rr1-pr-dal" data-kok={dal === null ? '' : undefined}>{dal ?? 'Kök'}</span>;
}

type Adim = OnizlemeDugumu['adimlar'][number];
type Sayi = { kokBasina: string; siparis: string } | null;
type Anahtar = 'kokBasina' | 'siparis';
const Urun = ({ m }: { m: Adim['girenler'][number]['malzeme'] }) => (
  <>
    <span className={`tc-rr1-slot tc-rr1-slot-${yerelTur(m.tur)}`}>{turKisa(m.tur)}</span>
    <span className="tc-rr1-pr-mad">{m.stokKodu ?? ''} {m.ad}</span>
  </>
);
const toplamMetni = (t: Sayi, k: Anahtar, birim: string | null) => (t === null ? '—' : miktarMetni(Number(t[k]), birim));

// Stoktan gelen girenlerin toplamı (2482 notu: yarı mamul ve sarf da girer, yalnız hammadde değildir); türe göre sıralı.
function MalzemeToplami({ c, k, siparisMetni }: { c: PatlatmaOnizlemeCevabi; k: Anahtar; siparisMetni: string | null }) {
  const satirlar = [...c.hammaddeToplami].sort((x, y) => yerelTur(x.malzeme.tur).localeCompare(yerelTur(y.malzeme.tur), 'tr') || (x.malzeme.stokKodu ?? '').localeCompare(y.malzeme.stokKodu ?? '', 'tr'));
  return (
    <section className="tc-rr1-pr-toplam" aria-label="Stoktan gelen malzeme toplamı">
      <h4><Simge ad="box" boyut="k" /> Stoktan gelen malzeme toplamı <small>alt parçalar hariç; bileşen firesi dahil</small></h4>
      <div className="tc-rr1-pr-kaydir">
        <table className="tc-tablo">
          <thead><tr><th>Malzeme</th><th className="tc-tablo-sag">Kök başına</th>{siparisMetni !== null && <th className="tc-tablo-sag">{siparisMetni}</th>}</tr></thead>
          <tbody>
            {satirlar.map((x) => (
              <tr key={x.malzeme.id}>
                <td><span className="tc-rr1-pr-ad"><Urun m={x.malzeme} /></span></td>
                <td className="tc-tablo-sag tc-rr1-pr-sayi">{toplamMetni(x.toplam, 'kokBasina', x.malzeme.stokBirimi)}</td>
                {siparisMetni !== null && <td className="tc-tablo-sag tc-rr1-pr-sayi"><b>{toplamMetni(x.toplam, k, x.malzeme.stokBirimi)}</b></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function PatlamisRota({ revizyonId, miktar, baz }: { revizyonId: number | null; miktar: number; baz: boolean }) {
  const [sira, setSira] = useState(() => tercihOku('patlamis-sira', 'emir'));
  const gonder = onizlemeMiktari(baz, miktar);
  const o = usePatlatmaOnizlemesi(revizyonId, true, gonder.gonderilen);
  if (revizyonId === null) return <DurumKutusu durum="bos" mesaj="Ürünün yürürlükte rotası yok; patlamış rota yürürlükteki rotadan kurulur." />;
  if (o.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (o.isError) return <DurumKutusu durum="hata" mesaj={o.error.message} yenile={() => { void o.refetch(); }} />;
  const c = o.data;
  const ozet = onizlemeOzeti(c.dugumler);
  const gosterilen = sira === 'agac' ? agacSirasi(c.dugumler) : c.dugumler;
  const sec = (v: string) => { setSira(v); tercihYaz('patlamis-sira', v); };
  // Sayılar sunucunun hesapladığı miktar içindir (c.miktar); kesirli siparişte kök başına gösterilir.
  const sipariste = !baz && !gonder.kesirli;
  const k: Anahtar = sipariste ? 'siparis' : 'kokBasina';
  const siparisMetni = sipariste ? `Sipariş (${sayi(Number(c.miktar))})` : null;

  return (
    <div className="tc-rr1-pr" aria-busy={o.isPlaceholderData || undefined}>
      {c.ileti !== null && <p className="tc-rr1-pr-bilgi" data-ton="hata" role="alert"><Simge ad="alert" /><span>{c.ileti} Patlamış rota ve çok katmanlı emir kurulamaz.</span></p>}
      {c.engel !== null && <p className="tc-rr1-pr-bilgi" data-ton="hata" role="alert"><Simge ad="alert" /><span>{c.engel} Çok katmanlı emir açılamaz; tek katmanlı emir açılabilir.</span></p>}
      <p className="tc-rr1-pr-bilgi">
        <Simge ad="eye" />
        <span>Önizleme: bugünkü yürürlükteki rotalar (kök Rev {c.kokRevizyon.harf})<span className="tc-rr1-pr-uzun">; emir açılırken dondurulur, sonraki rota değişikliği açılmış emri değiştirmez</span>.</span>
      </p>
      {gonder.kesirli && <p className="tc-rr1-pr-bilgi"><Simge ad="help" /><span>Sipariş miktarı tam sayı değil ya da {sayi(1_000_000)} üstünde; sayılar kök ürünün 1 adedi içindir.</span></p>}
      {c.dugumler.length > 0 && (
        <>
          <div className="tc-rr1-pr-ozet">
            <span className="tc-rr1-pr-cip">katman <b>{ozet.katman}</b></span>
            <span className="tc-rr1-pr-cip">parça <b>{ozet.parca}</b> (alt {ozet.parca - 1})</span>
            <span className="tc-rr1-pr-cip">adım <b>{ozet.adim}</b></span>
            <span className="tc-rr1-grow" />
            <span className="tc-rr1-seg" role="group" aria-label="Sıra">
              <button type="button" aria-pressed={sira !== 'agac'} onClick={() => { sec('emir'); }}><Simge ad="list" boyut="k" /> Emir sırası</button>
              <button type="button" aria-pressed={sira === 'agac'} onClick={() => { sec('agac'); }}><Simge ad="layers" boyut="k" /> Ağaç</button>
            </span>
          </div>
          <PatlamisTablo c={c} k={k} satirlar={gosterilen.flatMap((d) => {
            const altlar = c.dugumler.filter((x) => x.tuketen?.dugum === d.dugum);
            return d.adimlar.map((a) => {
              const bekler = altlar.filter((x) => x.tuketen?.kaynakOpNo === a.kaynakOpNo);
              return { d, a, bekler: bekler.length === 0 ? null : bekler.map((x) => `${x.dal ?? 'Kök'} son adımı`).join(', ') };
            });
          })} />
          {c.hammaddeToplami.length > 0 && <MalzemeToplami c={c} k={k} siparisMetni={siparisMetni} />}
        </>
      )}
    </div>
  );
}
