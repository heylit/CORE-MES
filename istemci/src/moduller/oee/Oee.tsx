import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { OeeCevabi, OeeOlcusu } from '#paylasilan/sozlesme/oee.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { AcilirBolum, Dugme, DurumKutusu, Girdi, Kart, Rozet, SayiKarti, Sekmeler, Tablo, useIzgaraListesi, type Sutun } from '../../ortak/arayuz/index.ts';
import type { TabloGrubu } from '../../ortak/arayuz/Tablo.tsx';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { ApiHatasi, api } from '../../ortak/veri/api.ts';
import { saatMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ApqHalkalari, MakineSiralamasi } from './Grafikler.tsx';
import { durusSatirlari, hesabaGirenYok, isiTonu, makineSatirlari, SIRA_DEGERLERI, uretilenStandartDk, vardiyasizCumlesi, vardiyasizlar, type OeeSatiri } from './gorunum.ts';
import './oee.css';

type Aralik = 'bugun' | 'dun' | 'hafta' | 'ay' | 'ozel';

const GUN_MS = 86_400_000;
const gunOnce = (gun: number): string => tesisGunu(Date.now() - gun * GUN_MS);
const ayBasi = (): string => `${gunOnce(0).slice(0, 8)}01`;

function aralikTarihleri(a: Aralik, ozel: { bas: string; bit: string }): { bas: string; bit: string } {
  if (a === 'bugun') return { bas: gunOnce(0), bit: gunOnce(0) };
  if (a === 'dun') return { bas: gunOnce(1), bit: gunOnce(1) };
  if (a === 'hafta') return { bas: gunOnce(6), bit: gunOnce(0) };
  if (a === 'ay') return { bas: ayBasi(), bit: gunOnce(0) };
  return ozel;
}

const yuzde = (x: number | null): string => (x === null ? '—' : `%${(x * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`);
const tl = (x: number | null): string => (x === null ? '—' : `${x.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`);
const saat = (dk: number | null): string => (dk === null ? '—' : `${(dk / 60).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sa`);
// Tesis özeti makinelerin toplamıdır: 5 makinenin 1 saati 5 makine-saattir; takvim saatiyle karışmasın.
const makineSaat = (dk: number | null): string => (dk === null ? '—' : `${(dk / 60).toLocaleString('tr-TR', { maximumFractionDigits: dk < 600 ? 2 : 1 })} makine-saat`);
const sureYazisi = (dk: number): string => (dk < 60 ? `${Math.round(dk)} dk` : saat(dk));
const kisi = (x: number | null): string => (x === null ? '—' : x.toLocaleString('tr-TR', { maximumFractionDigits: 2 }));

// 4084 ısı haritası: oran hücresi değerinin tonuyla boyanır (eşikler gorunum.ts; yalnız renk). Ton metinle de söylenir: renk tek başına anlam taşımaz.
const ISI_ADI = { iyi: 'iyi', orta: 'orta', zayif: 'zayıf' } as const;
function isiHucresi(x: number | null, ek?: { uyari: string }): ReactNode {
  const ton = isiTonu(x);
  if (ton === null) return '—';
  return <span className="tc-oee-isi" data-ton={ek ? 'kontrol' : ton} title={ek?.uyari ?? `${ISI_ADI[ton]} (%85 ve üstü iyi, %60 altı zayıf)`}>{yuzde(x)}</span>;
}
// Çalışma kaydı yok ya da planlı süreden uzun (OE-10): yüzde yazılmaz, kayıt üst toplama girmez.
const veriEksikRozeti = <span className="tc-oee-sarar" title="Sayım çalışma kaydıyla açıklanamıyor ya da çalışma planlı süreden uzun; ortalamaya girmez"><Rozet ton="uyari">Veri eksik</Rozet></span>;
const vardiyasizRozeti = <span className="tc-oee-sarar" title="İş merkezine vardiya girilmemiş; ortalamaya girmez"><Rozet ton="uyari">Vardiyası yok</Rozet></span>;
// Performansı %100'ü aşan makine (OE-10b) ortalamada kalır; değeri gizlenmez, işaretlenir.
const STANDART_YANLIS = 'Performans %100\'ü aşıyor: iş emrinin birim süresi uzun girilmiş ya da çalışma kaydı eksik. OEE\'de hız %100 sayıldı.';

const csvOran = (x: number | null): number | null => (x === null ? null : Math.round(x * 1000) / 10);
const csvSaat = (dk: number | null): number | null => (dk === null ? null : Math.round(dk / 6) / 10);

function olcuSutunlari<S extends OeeSatiri>(maliyet: boolean): Sutun<S>[] {
  const sutunlar: Sutun<S>[] = [
    { anahtar: 'oee', baslik: 'OEE', hizala: 'sag', mono: true, sirala: true, kartta: true, hucre: (s) => (!s.vardiyaTanimli ? vardiyasizRozeti : s.veriEksik ? veriEksikRozeti : isiHucresi(s.oee)), csv: (s) => (s.veriEksik ? null : csvOran(s.oee)) },
    { anahtar: 'kullanilabilirlik', baslik: 'Kullanım', hizala: 'sag', mono: true, sirala: true, kartta: true, hucre: (s) => isiHucresi(s.kullanilabilirlik), csv: (s) => csvOran(s.kullanilabilirlik) },
    { anahtar: 'performans', baslik: 'Performans', hizala: 'sag', mono: true, sirala: true, kartta: true, hucre: (s) => (s.veriEksik ? '—' : isiHucresi(s.performans, s.standartAsildi ? { uyari: STANDART_YANLIS } : undefined)), csv: (s) => (s.veriEksik ? null : csvOran(s.performans)) },
    { anahtar: 'kalite', baslik: 'Kalite', hizala: 'sag', mono: true, sirala: true, kartta: true, hucre: (s) => isiHucresi(s.kalite), csv: (s) => csvOran(s.kalite) },
    { anahtar: 'teep', baslik: 'TEEP', hizala: 'sag', mono: true, sirala: true, hucre: (s) => yuzde(s.teep), csv: (s) => csvOran(s.teep) },
    { anahtar: 'planli', baslik: 'Planlı', hizala: 'sag', mono: true, sirala: true, kirilmaz: true, hucre: (s) => saat(s.planliDk), csv: (s) => csvSaat(s.planliDk) },
    { anahtar: 'calisma', baslik: 'Çalışma', hizala: 'sag', mono: true, sirala: true, kirilmaz: true, hucre: (s) => saat(s.calismaDk), csv: (s) => csvSaat(s.calismaDk) },
    {
      anahtar: 'adet', baslik: 'Sağlam / hurda', hizala: 'sag', mono: true, sirala: true, csv: (s) => `${s.saglam} / ${s.hurda}${s.red > 0 ? ` / ${s.red} red` : ''}`,
      hucre: (s) => (
        <span className="tc-oee-adet">
          {s.saglam.toLocaleString('tr-TR')} / {s.hurda.toLocaleString('tr-TR')}
          {s.red > 0 && <Rozet ton="hata">{s.red} red</Rozet>}
          {s.suresizSaglam > 0 && <Rozet ton="uyari">{s.suresizSaglam} süresiz</Rozet>}
        </span>
      ),
    },
    {
      anahtar: 'vardiyaDisi', baslik: 'Vardiya dışı', hizala: 'sag', mono: true, sirala: true, csv: (s) => csvSaat(s.vardiyaDisi.calismaDk),
      // İki satır: tek satırda en geniş sütundu.
      hucre: (s) => (
        <span className="tc-oee-iki-satir">
          <span className="tc-oee-kirilmaz">{saat(s.vardiyaDisi.calismaDk)}</span>
          <span className="tc-oee-kirilmaz">{s.vardiyaDisi.saglam.toLocaleString('tr-TR')} adet</span>
        </span>
      ),
    },
    { anahtar: 'kisi', baslik: 'Kişi / makine', hizala: 'sag', mono: true, sirala: true, hucre: (s) => kisi(s.kisiPayi), csv: (s) => s.kisiPayi },
  ];
  if (maliyet) sutunlar.push({ anahtar: 'birim', baslik: 'Birim maliyet', hizala: 'sag', mono: true, kirilmaz: true, sirala: true, hucre: (s) => tl(s.birimMaliyet), csv: (s) => s.birimMaliyet });
  return sutunlar;
}

// 4400: çalışma süresinin kaynağı. Makinelerin hepsi terminaldeyse rozet çizilmez (bugünkü görünüm); biri tezgâha geçince her satırda görünür.
const KAYNAK: Record<OeeSatiri['kaynak'], { metin: string; ton: 'pasif' | 'tamam' | 'bilgi'; ipucu: string }> = {
  terminal: { metin: 'Terminal', ton: 'pasif', ipucu: 'Çalışma süresi terminal kayıtlarından' },
  tezgah: { metin: 'Tezgâh', ton: 'tamam', ipucu: 'Çalışma süresi tezgâhın çalışma sinyalinden (OEE geçişi açık)' },
  karma: { metin: 'Karma', ton: 'bilgi', ipucu: 'Dönemin bir kısmı terminalden, bir kısmı tezgâhtan' },
};
function KaynakRozeti({ s }: { s: OeeSatiri }) {
  const k = KAYNAK[s.kaynak];
  const bosluk = s.veriBosluguDk > 0 ? ` Tezgâh bağlantısı yokken ${saat(s.veriBosluguDk)} terminalden alındı.` : '';
  return (
    <span className="tc-oee-kaynak" title={`${k.ipucu}.${bosluk}`}>
      <Rozet ton={k.ton}>{k.metin}</Rozet>
      {s.veriBosluguDk > 0 && <span className="tc-oee-bosluk">Veri boşluğu {saat(s.veriBosluguDk)}</span>}
    </span>
  );
}

// Ek rozet adın altında durur (pasif makine, standart süre uyarısı, kaynak): ad sütunu kırılabilir, ölçü sütunları genişlemez.
const adHucresi = (kaynakGoster: boolean) => (s: OeeSatiri) => (
  <span className="tc-oee-ad">
    <span className="mono">{s.kod}</span> {s.ad}{!s.aktif && <> <Rozet ton="pasif">Pasif</Rozet></>}
    {s.standartAsildi && <> <span title={STANDART_YANLIS}><Rozet ton="uyari">Standart süre yanlış</Rozet></span></>}
    {kaynakGoster && <> <KaynakRozeti s={s} /></>}
  </span>
);

// Gruplanan sütun grup başlığının tekrarıdır: o gruplamada çizilmez, yer oran hücrelerine kalır (ilk ekranda ısı haritası görünsün).
function sutunlar(maliyet: boolean, gruplama: Gruplama, kaynakGoster: boolean): Sutun<OeeSatiri>[] {
  const ust: Sutun<OeeSatiri>[] = [];
  if (gruplama !== 'isMerkezi') ust.push({ anahtar: 'isMerkezi', baslik: 'İş merkezi', sirala: true, kes: true, hucre: (s) => s.isMerkezi ?? '—', csv: (s) => s.isMerkezi });
  if (gruplama !== 'istasyon') ust.push({ anahtar: 'istasyon', baslik: 'İstasyon', sirala: true, kes: true, hucre: (s) => s.istasyon ?? '—', csv: (s) => s.istasyon });
  return [
    { anahtar: 'ad', baslik: 'Makine', sabit: 'sol', sirala: true, hucre: adHucresi(kaynakGoster), csv: (s) => `${s.kod} ${s.ad}` },
    ...ust,
    ...olcuSutunlari<OeeSatiri>(maliyet),
  ];
}


// Tesis maliyeti bir makinenin bile tutarı bilinmezse bilinmez (OE-04): hangi makinelerin eksik olduğu yazılır.
function maliyetAltMetni(veri: OeeCevabi): string {
  const t = veri.tesis;
  const eksikler = veri.makineler.filter((m) => !m.veriEksik && m.vardiyaTanimli && (m.makineMaliyeti === null || m.iscilikMaliyeti === null)).map((m) => m.kod);
  if (eksikler.length === 0 || (t.makineMaliyeti !== null && t.iscilikMaliyeti !== null)) return `Makine ${tl(t.makineMaliyeti)}, işçilik ${tl(t.iscilikMaliyeti)}`;
  const ilk = eksikler.slice(0, 3).join(', ');
  return `Maliyeti eksik: ${ilk}${eksikler.length > 3 ? ` ve ${eksikler.length - 3} makine daha` : ''} (istasyon saat maliyeti ya da kişi ataması)`;
}

function Ozet({ veri }: { veri: OeeCevabi }) {
  const t = veri.tesis;
  const eksik = veri.makineler.filter((m) => m.veriEksik).length;
  const asan = veri.makineler.filter((m) => m.standartAsildi).length;
  const bos = hesabaGirenYok(veri) ? 'Hesaba giren makine yok' : null;
  return (
    <div className="tc-oee-kartlar">
      <SayiKarti baslik="OEE (vardiyaya göre)" simge="gauge" metin={yuzde(t.oee)} altMetin={`${bos ?? `Planlı ${makineSaat(t.planliDk)}`}${eksik > 0 ? ` · ${eksik} makine veri eksik, girmedi` : ''}`} />
      <SayiKarti baslik="TEEP (takvime göre)" simge="clock" metin={yuzde(t.teep)} altMetin={bos ?? `Takvim ${makineSaat(t.takvimDk)}`} />
      <SayiKarti baslik="Kullanılabilirlik" simge="play" metin={yuzde(t.kullanilabilirlik)} altMetin={bos ?? `Çalışma ${makineSaat(t.calismaDk)}`} />
      <SayiKarti baslik="Performans" simge="bolt" metin={yuzde(t.performans)} altMetin={bos ?? (asan > 0 ? `${asan} makinede standart süre yanlış` : `Standart ${makineSaat(uretilenStandartDk(t))}, hurda dahil`)} />
      <SayiKarti baslik="Kalite" simge="check" metin={yuzde(t.kalite)} altMetin={bos ?? `${t.saglam.toLocaleString('tr-TR')} sağlam, ${t.hurda.toLocaleString('tr-TR')} hurda${t.red > 0 ? `, ${t.red.toLocaleString('tr-TR')} red` : ''}${t.kararBekleyen > 0 ? `; ${t.kararBekleyen.toLocaleString('tr-TR')} karar bekliyor` : ''}`} />
      {(t.vardiyaDisi.calismaDk > 0 || t.vardiyaDisi.saglam > 0) && (
        <SayiKarti baslik="Vardiya dışı" simge="moon" metin={makineSaat(t.vardiyaDisi.calismaDk)} altMetin={`${t.vardiyaDisi.saglam.toLocaleString('tr-TR')} sağlam; OEE'ye girmez`} />
      )}
      {veri.maliyetGorunur && <SayiKarti baslik="Birim maliyet" simge="chart" metin={tl(t.birimMaliyet)} altMetin={maliyetAltMetni(veri)} />}
    </div>
  );
}

// Vardiyası girilmemiş makineler özetin üstünde adıyla durur; vardiyayı görebilene oraya bağlantı.
function VardiyasizUyarisi({ veri }: { veri: OeeCevabi }) {
  const vardiyaAcabilir = useYetki().var('sayfa.vardiya');
  const cumle = vardiyasizCumlesi(vardiyasizlar(veri));
  if (cumle === null) return null;
  return <p className="tc-oee-vardiyasiz" role="status">{cumle}.{vardiyaAcabilir && <> <Link to="/vardiya">Vardiyaları aç</Link></>}</p>;
}

// Satır açılınca makinenin süre kaybettiren duruş nedenleri (4924).
function DurusNedenleri({ s }: { s: OeeSatiri }) {
  const satirlar = durusSatirlari(s.duruslar);
  if (satirlar.length === 0) return <div className="tc-oee-duruslar"><p className="tc-oee-not">Bu dönemde vardiya içinde duruş kaydı yok.</p></div>;
  return (
    <div className="tc-oee-duruslar">
      <p className="tc-oee-bulgu">Duruşta geçen süre: {sureYazisi(s.duruslar.toplamDk)}</p>
      <ul className="tc-oee-durus-listesi" aria-label={`${s.kod} duruş nedenleri`}>
        {satirlar.map((d) => <li key={d.ad}><span>{d.ad}</span><span className="tc-oee-kirilmaz">{sureYazisi(d.dk)}</span></li>)}
      </ul>
    </div>
  );
}

const IZGARA = 'oee-makineler';

// Grup başlığı sunucunun üst düzey toplamıdır (OE-04: oranların ortalaması değil, makinelerin ham toplamı): OEE ve A, P, Q yanında.
// Verisi eksik ve vardiyası girilmemiş makine toplama girmez; başlıkta sayısı yazılır.
function GrupBasligi({ ad, o, uyeler }: { ad: string; o: OeeOlcusu | undefined; uyeler: OeeCevabi['makineler'] }) {
  const eksik = uyeler.filter((m) => m.veriEksik).length;
  const vardiyasiz = uyeler.filter((m) => !m.vardiyaTanimli).length;
  return (
    <span className="tc-oee-grup">
      <b>{ad}</b>
      <small className="tc-oee-grup-sayi">{uyeler.length} makine</small>
      {o && <span className="tc-oee-grup-olcu">OEE {isiHucresi(o.oee)} <small>A {yuzde(o.kullanilabilirlik)} · P {yuzde(o.performans)} · Q {yuzde(o.kalite)}</small></span>}
      {eksik > 0 && <span title={`${eksik} makinenin verisi eksik; toplama girmedi`}><Rozet ton="uyari">{`Veri eksik: ${eksik}`}</Rozet></span>}
      {vardiyasiz > 0 && <span title={`${vardiyasiz} makinenin iş merkezine vardiya girilmemiş; toplama girmedi`}><Rozet ton="uyari">{`Vardiyası yok: ${vardiyasiz}`}</Rozet></span>}
    </span>
  );
}

// Gruplama tablonun üstündeki şeritten seçilir (B önizlemesi); seçim sayfadan çıkıp dönünce korunur (sayfa yenilenene dek).
type Gruplama = 'isMerkezi' | 'istasyon' | 'yok';
const GRUPLAMALAR = [{ anahtar: 'isMerkezi', baslik: 'İş merkezi' }, { anahtar: 'istasyon', baslik: 'İstasyon' }, { anahtar: 'yok', baslik: 'Yok' }] as const;
const VARSAYILAN_GRUPLAMA: Gruplama = 'isMerkezi';
let sonGruplama: Gruplama = VARSAYILAN_GRUPLAMA;

function grubu(veri: OeeCevabi, g: Gruplama): TabloGrubu<OeeSatiri> | undefined {
  if (g === 'yok') return undefined;
  if (g === 'istasyon') {
    const istasyon = new Map(veri.istasyonlar.map((i) => [String(i.id), i]));
    return {
      yol: (s) => [String(s.istasyonId)],
      baslik: (yol) => { const i = istasyon.get(yol[0] ?? ''); return <GrupBasligi ad={i ? `${i.kod} ${i.ad}` : '—'} o={i} uyeler={veri.makineler.filter((x) => String(x.istasyonId) === yol[0])} />; },
    };
  }
  const merkez = new Map(veri.isMerkezleri.map((m) => [String(m.id), m]));
  return {
    yol: (s) => [String(s.isMerkeziId)],
    baslik: (yol) => { const m = merkez.get(yol[0] ?? ''); return <GrupBasligi ad={m ? `${m.kod} ${m.ad}` : '—'} o={m} uyeler={veri.makineler.filter((x) => String(x.isMerkeziId) === yol[0])} />; },
  };
}

function Liste({ veri }: { veri: OeeCevabi }) {
  const tumu = useMemo(() => makineSatirlari(veri), [veri]);
  const [gruplama, gruplamaSakla] = useState<Gruplama>(sonGruplama);
  const kaynakGoster = veri.makineler.some((m) => m.kaynak !== 'terminal');
  const sut = useMemo(() => sutunlar(veri.maliyetGorunur, gruplama, kaynakGoster), [veri.maliyetGorunur, gruplama, kaynakGoster]);
  const gruplamaSec = (g: Gruplama) => { gruplamaSakla(g); sonGruplama = g; };
  const grup = useMemo(() => grubu(veri, gruplama), [veri, gruplama]);
  const izgara = useIzgaraListesi({ anahtar: IZGARA, sutunlar: sut, satirlar: tumu, siraDegeri: SIRA_DEGERLERI });
  return (
    <div className="tc-oee-liste">
      <Sekmeler etiket="Grupla" sekmeler={GRUPLAMALAR} secili={gruplama} sec={gruplamaSec} />
      <Tablo etiket="Makineler" kip="kayit" sutunlar={sut} satirlar={izgara.satirlar} satirAnahtari={(s) => s.id}
        bosMesaj={izgara.suzuluyor ? 'Sütun süzgeciyle eşleşen makine yok' : 'Görebileceğin istasyonda makine yok'}
        bosEylem={izgara.suzuluyor ? <Dugme simge="x" onClick={izgara.suzgeciTemizle}>Süzgeci temizle</Dugme> : undefined}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara} grup={grup}
        ayrinti={(s) => <DurusNedenleri s={s} />}
        arac={{ gorunum: izgara.gorunum, csv: { ad: 'oee-makineler', satirlar: izgara.satirlar } }} />
    </div>
  );
}

const ARALIKLAR = [
  { anahtar: 'bugun', baslik: 'Bugün' }, { anahtar: 'dun', baslik: 'Dün' }, { anahtar: 'hafta', baslik: 'Son 7 gün' }, { anahtar: 'ay', baslik: 'Bu ay' }, { anahtar: 'ozel', baslik: 'Tarih seç' },
] as const;

// Seçilen dönem sayfadan çıkıp dönünce korunur (sayfa yenilenene dek).
let sonDonem: { aralik: Aralik; ozel: { bas: string; bit: string } } | null = null;
export const donemiUnut = (): void => { sonDonem = null; sonGruplama = VARSAYILAN_GRUPLAMA; };

export function Oee() {
  const [aralik, aralikSakla] = useState<Aralik>(() => sonDonem?.aralik ?? 'hafta');
  const [ozel, ozelSakla] = useState(() => sonDonem?.ozel ?? { bas: gunOnce(6), bit: gunOnce(0) });
  const aralikYaz = (a: Aralik) => { aralikSakla(a); sonDonem = { aralik: a, ozel }; };
  const ozelYaz = (o: { bas: string; bit: string }) => { ozelSakla(o); sonDonem = { aralik, ozel: o }; };
  const { bas, bit } = aralikTarihleri(aralik, ozel);
  // Gelecek gün seçilmez: okuma şimdide biter, gelecek dönem bütün oranları boş gösterirdi.
  const bugun = gunOnce(0);
  const sorgu = useQuery({
    queryKey: anahtarlar.oee(bas, bit),
    queryFn: () => api.get<OeeCevabi>(`/oee?baslangic=${bas}&bitis=${bit}`),
  });
  // 4xx'te (ters aralık, 92 günü aşan, boş tarih) sunucunun iletisi yazılır, yeniden deneme sunulmaz: aynı istek aynı cevabı alır.
  // Ağ ve 5xx'te ortak kutu.
  const istemciHatasi = sorgu.error instanceof ApiHatasi && sorgu.error.durum >= 400 && sorgu.error.durum < 500 ? sorgu.error.sunucuIletisi : null;
  return (
    <Kart baslik="OEE">
      <div className="tc-oee">
        <div className="tc-oee-suzgec">
          <Sekmeler etiket="Dönem" sekmeler={ARALIKLAR} secili={aralik} sec={aralikYaz} />
          {aralik === 'ozel' && (
            <div className="tc-oee-tarihler">
              <Girdi etiket="Başlangıç" type="date" value={ozel.bas} max={ozel.bit < bugun ? ozel.bit : bugun} onChange={(o) => ozelYaz({ ...ozel, bas: o.target.value })} />
              <Girdi etiket="Bitiş" type="date" value={ozel.bit} min={ozel.bas} max={bugun} onChange={(o) => ozelYaz({ ...ozel, bit: o.target.value })} />
            </div>
          )}
        </div>
        {aralik === 'bugun' && sorgu.data && <p className="tc-oee-not">Sürüyor: saat {saatMetni(sorgu.data.pencere.bitis)} itibarıyla; gelmemiş vardiya saati hesaba girmez.</p>}
        <AcilirBolum baslik="Nasıl hesaplanır?">
          <p className="tc-oee-not">
            OEE planlı süreye (vardiya ve fazla mesai, planlı duruşlar hariç), TEEP takvimin bütün saatlerine göre hesaplanır. Vardiya dışındaki
            çalışma ve üretim OEE'ye girmez, ayrı gösterilir; kalite reddi hurda gibi kalite kaybıdır. Bir kişi birden çok
            makineye bakıyorsa "Kişi / makine" sütununda payı görünür; birim maliyet makine ve işçilik saatini birlikte sayar.
            Makine-saat makinelerin süresinin toplamıdır: 5 makinenin 1 saati 5 makine-saattir. Performansın standart süresine hurda ve
            red girer, kalite kararı bekleyen parça girmez.
          </p>
        </AcilirBolum>
        {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : istemciHatasi !== null ? <DurumKutusu durum="hata" mesaj={istemciHatasi} />
          : sorgu.isError ? <DurumKutusu durum="hata" yenile={() => { void sorgu.refetch(); }} />
            : (
              <>
                <VardiyasizUyarisi veri={sorgu.data} />
                <div className="tc-oee-ozet">
                  <Ozet veri={sorgu.data} />
                  <div className="tc-oee-grafikler">
                    <MakineSiralamasi veri={sorgu.data} />
                    <ApqHalkalari o={sorgu.data.tesis} />
                  </div>
                </div>
                <Liste veri={sorgu.data} />
              </>
            )}
      </div>
    </Kart>
  );
}

