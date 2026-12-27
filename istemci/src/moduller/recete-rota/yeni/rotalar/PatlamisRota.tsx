import { useState, type ReactNode } from 'react';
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
// 4309: seviye sınırıyla açılmayan alt parça stoktan gelir ve toplama girer (sunucu ekler; ekran yalnız alt başlığı değiştirir).
function MalzemeToplami({ c, k, siparisMetni }: { c: PatlatmaOnizlemeCevabi; k: Anahtar; siparisMetni: string | null }) {
  const satirlar = [...c.hammaddeToplami].sort((x, y) => yerelTur(x.malzeme.tur).localeCompare(yerelTur(y.malzeme.tur), 'tr') || (x.malzeme.stokKodu ?? '').localeCompare(y.malzeme.stokKodu ?? '', 'tr'));
  return (
    <section className="tc-rr1-pr-toplam" aria-label="Stoktan gelen malzeme toplamı">
      <h4><Simge ad="box" boyut="k" /> Stoktan gelen malzeme toplamı <small>{c.seviye === null ? 'alt parçalar hariç' : 'patlatılmayan alt parçalar dahil'}; bileşen firesi dahil</small></h4>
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

// `ust`: tablonun sütun takımı ve büyütme düğmesi; hesap beklerken ve hata verince de durur ki öteki takıma dönülebilsin.
export function PatlamisRota({ revizyonId, miktar, baz, ust }: { revizyonId: number; miktar: number; baz: boolean; ust: ReactNode }) {
  const [sira, setSira] = useState(() => tercihOku('patlamis-sira', 'emir'));
  // 4309: patlatma seviyesi (Seviye 1, 2, ..., Tüm katlar); sunucu yalnız bu kata kadar açar, altı tek kalem girdidir. Saklanan seviye
  // ürünün derinliğinden küçük değilse gönderilmez (Tüm katlar ile aynı); derinlik ürünün son cevabından bilinir.
  const [seviye, setSeviye] = useState<number | null>(() => { const v = Number(tercihOku('patlamis-seviye', '')); return Number.isInteger(v) && v > 0 ? v : null; });
  const [bilinen, setBilinen] = useState<{ revizyonId: number; derinlik: number } | null>(null);
  const gonder = onizlemeMiktari(baz, miktar);
  const fazla = seviye !== null && bilinen !== null && bilinen.revizyonId === revizyonId && seviye >= bilinen.derinlik;
  const o = usePatlatmaOnizlemesi(revizyonId, true, gonder.gonderilen, fazla ? null : seviye);
  const gelen = o.data?.kokRevizyon.id === revizyonId ? o.data?.derinlik ?? null : null;
  if (gelen !== null && (bilinen?.revizyonId !== revizyonId || bilinen.derinlik !== gelen)) setBilinen({ revizyonId, derinlik: gelen });
  const cubuk = (bilgi: ReactNode) => <div className="tc-rr1-rt-cubuk">{bilgi}<span className="tc-rr1-grow" />{ust}</div>;
  if (o.isPending) return <div className="tc-rr1-pr">{cubuk(null)}<DurumKutusu durum="yukleniyor" /></div>;
  if (o.isError) return <div className="tc-rr1-pr">{cubuk(null)}<DurumKutusu durum="hata" mesaj={o.error.message} yenile={() => { void o.refetch(); }} /></div>;
  const c = o.data;
  const ozet = onizlemeOzeti(c.dugumler);
  const gosterilen = sira === 'agac' ? agacSirasi(c.dugumler) : c.dugumler;
  const sec = (v: string) => { setSira(v); tercihYaz('patlamis-sira', v); };
  const seviyeSec = (v: number | null) => { setSeviye(v); tercihYaz('patlamis-seviye', v === null ? '' : String(v)); };
  const derinlik = c.derinlik ?? 0;
  const uygulanan = c.seviye;
  const kesilen = c.dugumler.flatMap((d) => d.adimlar.flatMap((a) => a.girenler.filter((g) => g.kesildi)));
  // Sayılar sunucunun hesapladığı miktar içindir (c.miktar); kesirli siparişte kök başına gösterilir.
  const sipariste = !baz && !gonder.kesirli;
  const k: Anahtar = sipariste ? 'siparis' : 'kokBasina';
  const siparisMetni = sipariste ? `Sipariş (${sayi(Number(c.miktar))})` : null;

  const secimler = (
    <>
      {derinlik >= 2 && (
          <span className="tc-rr1-seg" role="group" aria-label="Patlatma seviyesi">
            <span className="tc-rr1-seg-etiket"><Simge ad="layers" boyut="k" /> Patlat</span>
            {Array.from({ length: derinlik }, (_, i) => i + 1).filter((n) => n < derinlik).map((n) => (
              <button key={n} type="button" aria-pressed={uygulanan === n} onClick={() => { seviyeSec(n); }}>Seviye {n}</button>
            ))}
            <button type="button" aria-pressed={uygulanan === null} onClick={() => { seviyeSec(null); }}>Tüm katlar</button>
          </span>
        )}
        <span className="tc-rr1-seg" role="group" aria-label="Sıra">
          <button type="button" aria-pressed={sira !== 'agac'} onClick={() => { sec('emir'); }}><Simge ad="list" boyut="k" /> Emir sırası</button>
          <button type="button" aria-pressed={sira === 'agac'} onClick={() => { sec('agac'); }}><Simge ad="layers" boyut="k" /> Ağaç</button>
        </span>
    </>
  );
  return (
    <div className="tc-rr1-pr" aria-busy={o.isPlaceholderData || undefined}>
      {cubuk(
        <>
          <span className="tc-rr1-ipucu" title="Yürürlükteki rotalardan hesaplanır, buradan yazılmaz. Emir açılırken dondurulur; sonraki rota değişikliği açılmış emri değiştirmez.">Kök Rev {c.kokRevizyon.harf}, {sipariste ? sayi(Number(c.miktar)) : '1'} adet için hesaplandı; yazılmaz.</span>
          <span className="tc-rr1-pr-cipler">
            <span className="tc-rr1-pr-cip">katman <b>{ozet.katman}</b>{uygulanan !== null && ` / ${String(derinlik)}`}</span>
            <span className="tc-rr1-pr-cip">parça <b>{ozet.parca}</b> (alt {ozet.parca - 1})</span>
            <span className="tc-rr1-pr-cip">adım <b>{ozet.adim}</b></span>
          </span>
        </>,
      )}
      {c.ileti !== null && <p className="tc-rr1-pr-bilgi" data-ton="hata" role="alert"><Simge ad="alert" /><span>{c.ileti} Patlamış rota ve çok katmanlı emir kurulamaz.</span></p>}
      {c.engel !== null && <p className="tc-rr1-pr-bilgi" data-ton="hata" role="alert"><Simge ad="alert" /><span>{c.engel} Çok katmanlı emir açılamaz; tek katmanlı emir açılabilir.</span></p>}
      {gonder.kesirli && <p className="tc-rr1-pr-bilgi"><Simge ad="help" /><span>Sipariş miktarı tam sayı değil ya da {sayi(1_000_000)} üstünde; sayılar kök ürünün 1 adedi içindir.</span></p>}
      {c.dugumler.length > 0 && (
        <>
          {uygulanan !== null && (
            <p className="tc-rr1-pr-bilgi" role="status">
              <Simge ad="layers" />
              <span>
                Seviye {uygulanan}: yalnız {uygulanan}. kata kadar patlatıldı. {kesilen.length} alt parça ({kesilen.map((g) => g.malzeme.stokKodu ?? g.malzeme.ad).join(', ')}) açılmadı;
                üst parçanın girdisi olarak tek kalem kalır ve stoktan gelen malzeme toplamına girer.
                <span className="tc-rr1-pr-uzun"> Çok katmanlı emir açılışı şimdilik bütün katmanları açar.</span>
              </span>
            </p>
          )}
          <PatlamisTablo c={c} k={k} ust={secimler} satirlar={gosterilen.flatMap((d) => {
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
