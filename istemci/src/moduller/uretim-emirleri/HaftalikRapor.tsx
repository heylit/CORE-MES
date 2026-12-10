import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { HaftalikRaporCevabi } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { CubukListesiKarti, Dugme, DurumKutusu, Kart, OzetSeridi, Rozet, SayiKarti, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import './haftalik-rapor.css';

// 4318 a (seçenek A): yöneticiye haftalık rapor, tek sütun: özet, gecikmedeki işler, tamamlananlar, gelecek hafta, istasyonlar.
// Hafta adreste (?hafta=2026-W49); yoksa geçen hafta. Yalnız sayım ve emir/parça adı; para yok.

type Tamamlanan = HaftalikRaporCevabi['tamamlananlar'][number];
type Geciken = HaftalikRaporCevabi['gecikenler'][number];
type Gelecek = HaftalikRaporCevabi['gelecek'][number];

const yuzde = (n: number | null): string | null => (n === null ? null : `%${String(Math.round(n * 100))}`);
const sapmaMetni = (g: number | null): string | null => (g === null ? null : g > 0 ? `+${String(g)} gün` : g < 0 ? `${String(g)} gün` : 'zamanında');
const adet = (n: number | null): string | null => (n === null ? null : n.toLocaleString('tr-TR'));

// Kart kipinde tam satır kuralı yalnız öğeye uygulanır; düz metin dar ekranda değer sütununda kalıp sağdan taşar.
const metin = (m: string | null) => (m === null ? null : <span>{m}</span>);

const TAMAM_SUTUN: Sutun<Tamamlanan>[] = [
  { anahtar: 'emir', baslik: 'Emir', mono: true, kirilmaz: true, hucre: (s) => <Link to={`/uretim-emirleri/${String(s.emirId)}`}>{s.emirNo}</Link>, csv: (s) => s.emirNo },
  { anahtar: 'parca', baslik: 'Parça', kartTamSatir: true, hucre: (s) => metin(s.parca), csv: (s) => s.parca ?? '' },
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', hucre: (s) => adet(s.adet), csv: (s) => s.adet },
  { anahtar: 'saglam', baslik: 'Sağlam', hizala: 'sag', hucre: (s) => adet(s.saglam), csv: (s) => s.saglam ?? '' },
  { anahtar: 'hurda', baslik: 'Hurda', hizala: 'sag', hucre: (s) => (s.hurda !== null && s.hurda > 0 ? <Rozet ton="uyari">{adet(s.hurda)}</Rozet> : adet(s.hurda)), csv: (s) => s.hurda ?? '' },
  { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, hucre: (s) => (s.termin === null ? null : tarihMetni(s.termin)), csv: (s) => s.termin ?? '' },
  { anahtar: 'bitis', baslik: 'Bitiş', kirilmaz: true, hucre: (s) => tarihMetni(s.bitis), csv: (s) => s.bitis },
  {
    anahtar: 'sapma', baslik: 'Sapma', hizala: 'sag', csv: (s) => s.sapma ?? '',
    hucre: (s) => (s.sapma !== null && s.sapma > 0 ? <Rozet ton="hata">{sapmaMetni(s.sapma)}</Rozet> : sapmaMetni(s.sapma)),
  },
];
const GECIKEN_SUTUN: Sutun<Geciken>[] = [
  { anahtar: 'no', baslik: 'Kayıt', mono: true, kirilmaz: true, hucre: (s) => <Link to={s.yol}>{s.no}</Link>, csv: (s) => s.no },
  { anahtar: 'baslik', baslik: 'İş', kartTamSatir: true, hucre: (s) => metin(s.baslik), csv: (s) => s.baslik },
  { anahtar: 'kaynak', baslik: 'Kaynak', hucre: (s) => s.kaynakAdi },
  // Gün takipten gelir (bugünkü değer); sunucu yalnız geçen haftanın raporunda verir.
  { anahtar: 'gecikme', baslik: 'Gecikme (bugün)', hizala: 'sag', kirilmaz: true, hucre: (s) => (s.gecikmeGun === null ? null : `${String(s.gecikmeGun)} iş günü`) },
  { anahtar: 'neden', baslik: 'Neden', hucre: (s) => s.neden ?? <Rozet ton="pasif">Girilmedi</Rozet>, csv: (s) => s.neden ?? '' },
];
const GELECEK_SUTUN: Sutun<Gelecek>[] = [
  { anahtar: 'emir', baslik: 'Emir', mono: true, kirilmaz: true, hucre: (s) => <Link to={`/uretim-emirleri/${String(s.emirId)}`}>{s.emirNo}</Link>, csv: (s) => s.emirNo },
  { anahtar: 'parca', baslik: 'Parça', kartTamSatir: true, hucre: (s) => metin(s.parca), csv: (s) => s.parca ?? '' },
  { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, hucre: (s) => tarihMetni(s.termin), csv: (s) => s.termin },
  { anahtar: 'kalan', baslik: 'Kalan adım', hizala: 'sag', hucre: (s) => String(s.kalanAdim) },
  {
    anahtar: 'plan', baslik: 'Plan bitişi', kirilmaz: true, csv: (s) => s.planBitis ?? '',
    hucre: (s) => (s.planBitis === null ? null : s.risk ? <Rozet ton="uyari">{`${tarihMetni(s.planBitis)} · termin sonrası`}</Rozet> : tarihMetni(s.planBitis)),
  },
];

function hurdaMetni(r: HaftalikRaporCevabi): string | undefined {
  const { saglam, hurda } = r.ozet;
  if (saglam === null || hurda === null) return undefined;
  const oran = saglam + hurda === 0 ? null : (100 * hurda) / (saglam + hurda);
  return `${adet(hurda) ?? ''} hurda${oran === null ? '' : ` (%${oran.toLocaleString('tr-TR', { maximumFractionDigits: 1 })})`}`;
}

export function HaftalikRapor() {
  const [adres, adresYaz] = useSearchParams();
  const hafta = adres.get('hafta');
  const d = useQuery({
    queryKey: ['uretim-emirleri', 'haftalik-rapor', hafta],
    queryFn: () => api.get<HaftalikRaporCevabi>(`/uretim-emirleri/haftalik-rapor${hafta === null ? '' : `?hafta=${encodeURIComponent(hafta)}`}`),
  });
  if (d.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (d.isError) return <DurumKutusu durum="hata" yenile={() => { void d.refetch(); }} />;
  const r = d.data;
  const git = (h: string) => adresYaz({ hafta: h });
  const o = r.ozet;
  return (
    <div className="tc-haftalik">
      <div className="tc-haftalik-ust">
        <Dugme simge="chev-left" aria-label="Önceki hafta" onClick={() => git(r.onceki)} />
        <h2>{`${tarihMetni(r.baslangic)} – ${tarihMetni(r.bitis)}`}<span className="tc-haftalik-hafta mono">{r.hafta}</span></h2>
        <Dugme simge="chev-right" aria-label="Sonraki hafta" disabled={r.sonraki === null} onClick={() => { if (r.sonraki !== null) git(r.sonraki); }} />
        <span className="tc-haftalik-bosluk" />
        <Dugme simge="printer" onClick={() => window.print()}>Yazdır</Dugme>
      </div>
      <OzetSeridi etiket="Haftanın özeti">
        <SayiKarti baslik="Tamamlanan emir" simge="check" sayi={o.tamamlanan} altMetin={`${String(o.bitenAdim)} adım bitti`} />
        <SayiKarti
          baslik="Termininde biten" simge="clock" sayi={o.zamaninda === null ? null : undefined} metin={yuzde(o.zamaninda) ?? undefined}
          altMetin={o.terminiYok > 0 ? `termini olmayan ${String(o.terminiYok)} emir sayılmadı` : 'bitiş günü termine göre'}
        />
        <SayiKarti baslik="Sağlam adet" simge="box" sayi={o.saglam} altMetin={hurdaMetni(r)} />
        <SayiKarti
          baslik="Gecikmedeki iş" simge="alert" ton="hata" sayi={o.geciken} yol="/bildirim-merkezi/acik-takipler"
          altMetin={o.nedensiz === null ? undefined : `${String(o.nedensiz)} işin nedeni girilmedi, Açık takipler'de girilir`}
        />
      </OzetSeridi>
      <Kart baslik="Gecikmedeki işler (hafta sonu)">
        {r.gecikenGruplari.length > 0 && <p className="tc-haftalik-gruplar">{r.gecikenGruplari.map((g) => <Rozet key={g.ad} ton="pasif">{`${g.ad} ${String(g.sayi)}`}</Rozet>)}</p>}
        <Tablo etiket="Gecikmedeki işler" sutunlar={GECIKEN_SUTUN} satirlar={r.gecikenler} satirAnahtari={(s) => `${s.yol}:${s.no}`} bosMesaj={r.ozet.geciken === null ? 'Gecikme verisi yok.' : 'Gecikmede iş yok.'} />
        {r.gecikenler.some((g) => g.gecikmeGun !== null) && <p className="tc-haftalik-not">Liste hafta sonunda gecikmede olan işlerdir; gecikme günü bugünkü değerdir.</p>}
        <p className="tc-haftalik-baglanti"><Link to="/bildirim-merkezi/acik-takipler">Gecikme tablosunun tamamı</Link></p>
      </Kart>
      <Kart baslik="Tamamlanan emirler">
        <Tablo
          etiket="Tamamlanan emirler" sutunlar={TAMAM_SUTUN} satirlar={r.tamamlananlar} satirAnahtari={(s) => String(s.emirId)} bosMesaj="Bu hafta tamamlanan emir yok."
          arac={{ csv: { ad: `haftalik-${r.hafta}-tamamlanan`, satirlar: r.tamamlananlar } }}
        />
      </Kart>
      <Kart baslik="Gelecek hafta termini olan açık emirler">
        <Tablo etiket="Gelecek hafta termini" sutunlar={GELECEK_SUTUN} satirlar={r.gelecek} satirAnahtari={(s) => String(s.emirId)} bosMesaj="Gelecek hafta termini olan açık emir yok." />
      </Kart>
      <CubukListesiKarti baslik="İstasyon başına biten adım" simge="chart" satirlar={r.istasyonlar.map((i) => ({ etiket: i.ad, deger: i.adim }))} />
    </div>
  );
}
