import { useBildirim } from '../../../../ortak/arayuz/index.ts';
import type { CalismaKomutu } from '../kayit.ts';
import { siparisMaliyeti, type MaliyetBaglami } from '../maliyet/kurallar.ts';
import { Bilgi } from '../ortak/sayfa/Sayfa.tsx';
import { SayiGirdisi } from '../siparis/SayiGirdisi.tsx';
import { hedefKarOrani, onerilenFiyat, sayi } from '../siparis/kurallar.ts';
import type { Siparis } from '../tipler.ts';
import type { SatisVerisi } from './kanca.ts';
import type { EmirKaydi, SatisKaydi } from './kurallar.ts';
import { GIDERSIZ, eksikYazisi, maliyetTopla, satisMaliyeti, satisYazilari, type MaliyetKaydi, type Yazi } from './maliyet.ts';

export const FIYAT_OKUMA = 'siparisler.fiyat-oku';
export const tl = (n: number): string => `${n < 0 ? '−' : ''}${sayi(Math.abs(Math.round(n)), 0)} TL`;

export function YaziHucresi({ y, ton }: { y: Yazi; ton?: 'hata' | undefined }) {
  return <><span className="tc-yps-tutar" data-eksik={y.eksik ? '' : undefined} data-ton={ton}>{y.yazi}</span>{y.not !== null && <small>{y.not}</small>}</>;
}

function Dokum({ m }: { m: MaliyetKaydi }) {
  const k = m.kalem;
  if (k === null) return null;
  const l: [string, number][] = [['Malzeme', k.mal], ['Talaş geliri', -k.talas], ['İşleme', k.isl], ['Ayar', k.ayar], ['Genel gider', k.gg], ['Ek mesai', k.mes], ['Fason', k.fas]];
  return (
    <details className="tc-yps-dokum"><summary>Maliyetin dökümü</summary>
      <Bilgi l={l.filter(([, n]) => Math.abs(n) >= 0.5).map(([ad, n]) => [ad, tl(n)] as const)} />
    </details>
  );
}

// Vade ve hedef kâr oranı planlama çalışmasının kendi alanıdır, burada girilir. Satış tutarı satış siparişinden okunur: çalışma her
// açılışta sunucunun tutarıyla kurulduğu için burada girilen tutar kalmazdı.
function EmirKosullari({ e, tek, b, v, x, komut }: { e: EmirKaydi; tek: boolean; b: MaliyetBaglami; v: SatisVerisi; x: SatisKaydi; komut: CalismaKomutu | null }) {
  const { bildir } = useBildirim(); const s = v.D.siparisler.find((y) => y.id === e.id);
  if (s === undefined) return null;
  const vade = s.vade == null ? null : Number(s.vade); const hedef = hedefKarOrani(v.D, s);
  // Besleyen emir hangi satılan emrin parçasıysa onun fiyatına girer; birden çok emirde pay bilinmediğinden öneri yazılmaz.
  const m = x.besleyen.length === 0 ? maliyetTopla(b, [e], []) : tek ? satisMaliyeti(b, x) : null;
  const oneri = m === null || m.gizli ? null : onerilenFiyat(m.maliyet, hedef);
  const yaz = (ne: string, ayrinti: string, fn: (t: Siparis) => void): void => {
    komut?.degistir(ne, (t) => { const y = t.D.siparisler.find((z) => z.id === e.id); if (y === undefined) return false; fn(y); return true; }, { ayrinti: `${e.no}: ${ayrinti}`, planKoru: true });
  };
  const oku = (metin: string, enCok: number): number | null | undefined => {
    if (metin.trim() === '') return null;
    const n = Number(metin);
    if (Number.isFinite(n) && n >= 0 && n <= enCok) return n;
    bildir('hata', `0 ile ${String(enCok)} arasında bir sayı girin.`); return undefined;
  };
  const alan = (ad: string, deger: number | null, birim: string, enCok: number, kaydet: (n: number | null) => void) => (
    komut === null ? <>{deger === null ? '—' : `${sayi(deger, 1)} ${birim}`}</>
      : <span className="tc-yps-sayi"><SayiGirdisi sinif="" deger={deger} etiket={`${e.no} ${ad}`} min={0} max={enCok} adim={1} yer="yok" yaz={(t) => { const n = oku(t, enCok); if (n !== undefined) kaydet(n); }} />{birim}</span>
  );
  return (
    <div className="tc-yps-kosul">
      {!tek && <b>{e.no}</b>}
      <Bilgi l={[
        ['Ödeme vadesi', alan('ödeme vadesi', vade, 'gün', 365, (n) => { yaz('Ödeme vadesi değişti', `${vade ?? '—'} → ${n ?? '—'} gün`, (t) => { const y = t as Record<string, unknown>; if (n === null) delete y['vade']; else y['vade'] = n; }); })],
        ['Hedef kâr', alan('hedef kâr oranı', hedef, '%', 1000, (n) => { yaz('Hedef kâr oranı değişti', `%${String(hedef)} → ${n === null ? 'genel oran' : `%${String(n)}`}`, (t) => { const y = t as Record<string, unknown>; if (n === null) delete y['karOran']; else y['karOran'] = n; }); })],
        ['Bu kârla satış fiyatı', oneri === null || oneri <= 0 ? '—' : <YaziHucresi key="o" y={{ yazi: tl(oneri), not: m?.ggYok === true ? GIDERSIZ : null, eksik: false }} />],
      ]} />
    </div>
  );
}

export function MaliyetBolumu({ x, b, v, komut, fiyatGorur }: { x: SatisKaydi; b: MaliyetBaglami; v: SatisVerisi; komut: CalismaKomutu | null; fiyatGorur: boolean }) {
  const m = satisMaliyeti(b, x); const y = satisYazilari(x, m, fiyatGorur, tl); const acik = x.emirler.filter((e) => e.hal !== 'bitti');
  const planda = acik.filter((e) => siparisVar(b, v, e)); const eksik = eksikYazisi(m.eksik, v.yer);
  return (
    <>
      <p className="tc-yp-soluk">Açık iş emirlerinin maliyetidir; biten iş emirleri içinde değildir.{v.eskidi ? ' Tutarlar son planındır.' : ''}</p>
      <Bilgi l={[
        ['Satış', <YaziHucresi key="t" y={y.tutar} />], ['Maliyet', <YaziHucresi key="m" y={y.maliyet} />], ['Gecikme bedeli', <YaziHucresi key="g" y={y.gec} />],
        ...(m.kar !== null && Math.abs(m.fin) >= 0.5 ? [['Vade finansmanı', tl(m.fin)] as const] : []), ...(m.kar !== null && Math.abs(m.bek) >= 0.5 ? [['Bekleyen malzeme ve iş', tl(m.bek)] as const] : []),
        ['Kâr', <YaziHucresi key="k" y={y.kar} ton={m.kar !== null && m.kar < 0 ? 'hata' : undefined} />],
      ]} />
      {m.tutar === null && fiyatGorur && !x.siparissiz && acik.length > 0 && <p className="tc-yp-soluk">Fiyat satış siparişinde girilir.</p>}
      {eksik !== null && <p className="tc-yp-soluk">{eksik}</p>}
      <Dokum m={m} />
      {planda.map((e) => <EmirKosullari key={e.id} e={e} tek={x.emirler.length === 1} b={b} v={v} x={x} komut={komut} />)}
    </>
  );
}
// Planda yeri olmayan emrin maliyeti hesaplanamaz; vade ve hedef kâr da yalnız o hesapta kullanılır.
const siparisVar = (b: MaliyetBaglami, v: SatisVerisi, e: EmirKaydi): boolean => { const s = v.D.siparisler.find((y) => y.id === e.id); return s !== undefined && siparisMaliyeti(b, s) !== null; };

export function MaliyetTablosu({ l, b, v, fiyatGorur, acik, ac, emirListesi, ad }: { l: readonly SatisKaydi[]; b: MaliyetBaglami; v: SatisVerisi; fiyatGorur: boolean; acik: string | null; ac: (id: string) => void; emirListesi: boolean; ad: (x: SatisKaydi) => string }) {
  return (
    <table className="tc-yps-tablo tc-yps-maliyet">
      <thead><tr><th>{emirListesi ? 'İş emri' : 'Satış siparişi'}</th><th>Satış</th><th>Maliyet</th><th>Gecikme bedeli</th><th>Kâr</th></tr></thead>
      <tbody>
        {l.map((x) => {
          const m = satisMaliyeti(b, x); const y = satisYazilari(x, m, fiyatGorur, tl);
          return (
            <tr key={x.id} data-acik={x.id === acik ? '' : undefined} onClick={() => { ac(x.id); }}>
              <th scope="row">
                <button type="button" aria-expanded={x.id === acik} onClick={(e) => { e.stopPropagation(); ac(x.id); }}>{emirListesi ? x.no : ad(x)}</button>
                {x.musteri !== null && <small className="tc-yps-mus">{x.musteri}</small>}<small>{x.urun}</small>
              </th>
              <td data-ad="Satış"><YaziHucresi y={y.tutar} /></td><td data-ad="Maliyet"><YaziHucresi y={y.maliyet} /></td>
              <td data-ad="Gecikme bedeli"><YaziHucresi y={y.gec} /></td><td data-ad="Kâr"><YaziHucresi y={y.kar} ton={m.kar !== null && m.kar < 0 ? 'hata' : undefined} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
