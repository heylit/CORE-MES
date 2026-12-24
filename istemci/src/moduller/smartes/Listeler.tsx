import { useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type {
  AlarmlarCevabi, AmbarHareketleriCevabi, DuruslarCevabi, FireHareketleriCevabi, HamKayitCevabi,
  IsEmriDurumlariCevabi, KaliteOlcumleriCevabi,
} from '#paylasilan/sozlesme/smartes.ts';
import { Bant, Dugme, DurumKutusu, Kart, Pencere, Rozet, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useGenis } from './genis.ts';
import { YOK, sayiMetni, zamanMetni } from './gosterim.ts';

export { Giden } from './GidenEmirler.tsx';
import './smartes.css';

interface Sayfa<S> { satirlar: S[]; toplam: number | null; sayfa: number; sayfaBoyu: number }

// Dört liste aynı biçimdedir: salt okunur, sayfalı ve sunucuda sıralı (sıra seçilmezse en yeni üstte).
// SmartES satırı CORE'da ham haliyle saklanır; listede gösterilmeyen alanlar buradan okunur.
function TumAlanlar({ tur, id, kapat }: { tur: string; id: number; kapat: () => void }) {
  const ham = useQuery({ queryKey: anahtarlar.ham(tur, id), queryFn: () => api.get<HamKayitCevabi>(`/smartes/ham/${tur}/${id}`) });
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik="SmartES’ten gelen tüm alanlar">
      <div className="tc-smartes">
        {ham.isPending && <DurumKutusu durum="yukleniyor" />}
        {ham.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(ham.error, 'Kayıt alınamadı')} yenile={() => { void ham.refetch(); }} />}
        {ham.data && (
          <dl className="tc-smartes-liste tc-sg-ham">
            {ham.data.alanlar.map((a) => (<div key={a.ad} className="tc-sg-ham-satir"><dt>{a.ad}</dt><dd>{a.deger ?? YOK}</dd></div>))}
          </dl>
        )}
      </div>
    </Pencere>
  );
}

function SayfaliListe<S, V extends Sayfa<S> = Sayfa<S>>({ ad, yol, baslik, aciklama, sutunlar: verilen, anahtar, bos, ham = true, ust }: {
  ad: string; yol: string; baslik: string; aciklama: string | ((veri: V | undefined) => string); sutunlar: readonly Sutun<S>[]; anahtar: (s: S) => number; bos: string; ham?: boolean;
  // Listenin üstünde, verinin bütününe dair satır (ör. 4622 D2 bağlanamayan sayısı).
  ust?: (veri: V) => ReactNode;
}) {
  const [sayfa, sayfaYaz] = useState(1);
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  const [acik, acikYaz] = useState<number | null>(null);
  // Tablette sağdaki sütunlar ekran dışında kalırdı; orada da kart kullanılır.
  const kip = useGenis() ? 'kayit' : 'uyarlanir';
  // Bilgisayarda tablo kalır, kart bütün sütunları gösterir.
  const kartli = verilen.map((s) => ({ kartta: true, ...s }));
  const sutunlar: readonly Sutun<S>[] = ham
    ? [...kartli, {
      anahtar: 'tum', baslik: 'Tüm alanlar', csv: false, sabit: 'sag',
      hucre: (s) => <Dugme simge="list" aria-label="SmartES’ten gelen tüm alanları göster" onClick={() => { acikYaz(anahtar(s)); }} />,
    }]
    : kartli;
  const liste = useQuery({
    queryKey: anahtarlar.liste(ad, sayfa, siralama),
    queryFn: () => api.get<V>(`${yol}?sayfa=${sayfa}${siralama === null ? '' : `&sirala=${siralama.alan}&yon=${siralama.yon}`}`),
    placeholderData: keepPreviousData,
  });
  return (
    <Kart baslik={baslik}>
      <div className="tc-smartes">
        <p className="tc-smartes-aciklama">{typeof aciklama === 'string' ? aciklama : aciklama(liste.data)}</p>
        {liste.isPending && <DurumKutusu durum="yukleniyor" />}
        {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Liste alınamadı')} yenile={() => { void liste.refetch(); }} />}
        {liste.data && ust?.(liste.data)}
        {liste.data && (
          <Tablo
            etiket={baslik} kip={kip}
            sutunlar={sutunlar}
            satirlar={liste.data.satirlar}
            satirAnahtari={anahtar}
            bosMesaj={bos}
            mesgul={liste.isFetching}
            siralama={siralama}
            siralamaDegistir={(s) => { siralamaYaz(s); sayfaYaz(1); }}
            sayfalama={{ sayfa: liste.data.sayfa, sayfaBoyu: liste.data.sayfaBoyu, toplam: liste.data.toplam, degistir: sayfaYaz }}
          />
        )}
        {acik !== null && <TumAlanlar tur={ad} id={acik} kapat={() => { acikYaz(null); }} />}
      </div>
    </Kart>
  );
}

type UretimSatiri = IsEmriDurumlariCevabi['satirlar'][number];
const ONAY: Record<NonNullable<UretimSatiri['onay']>, { metin: string; ton: RozetTonu }> = {
  bekliyor: { metin: 'Onay bekliyor', ton: 'uyari' }, onaylandi: { metin: 'Onaylandı', ton: 'tamam' }, reddedildi: { metin: 'Reddedildi', ton: 'hata' },
  yazildi: { metin: 'Yazıldı', ton: 'tamam' }, hata: { metin: 'Yazılamadı', ton: 'hata' },
  kapandi: { metin: 'Yazılmadı, kapandı', ton: 'pasif' },
};
// 4622 D2: alınmış emrin satırı adıma bağlanamadıysa CORE'a yazılmaz; neden satırın altında.
export const BAGLANAMAMA: Record<NonNullable<UretimSatiri['baglanamadi']>, string> = {
  'kod-yok': 'Okumada operasyon kodu yok',
  'kod-tutmuyor': 'Kod emrin adımlarında yok',
  belirsiz: 'Kod birden çok adımda',
};
export const BAGLANMADI = 'Adıma bağlanmadı';
export const baglanamayanBasligi = (n: number): string => `${String(n)} okuma adıma bağlanmadı`;
export const BAGLANAMAYAN_NOTU = 'CORE’a yazılmaz. Neden satırda.';
const coreMetni = (s: UretimSatiri): string =>
  s.baglanamadi != null ? `${BAGLANMADI}: ${BAGLANAMAMA[s.baglanamadi]}` : s.onay == null ? 'Aktarılmaz' : ONAY[s.onay].metin;
function coreHucresi(s: UretimSatiri) {
  if (s.baglanamadi != null) return <span className="tc-sm-baglanamadi"><Rozet ton="hata">{BAGLANMADI}</Rozet><span className="tc-sm-not">{BAGLANAMAMA[s.baglanamadi]}</span></span>;
  return s.onay == null ? <span className="tc-sm-not">Aktarılmaz</span> : <Rozet ton={ONAY[s.onay].ton}>{ONAY[s.onay].metin}</Rozet>;
}
// Birleşik hücre yalnız iki parçanın arasından kırılır; kod ya da tarih ortasından bölünmez.
const IkiParca = ({ on, arka }: { on: string; arka: string }) => <span><span className="tc-sm-kirilmaz">{on}</span> <span className="tc-sm-kirilmaz">{arka}</span></span>;
const URETIM_SUTUNLARI: readonly Sutun<UretimSatiri>[] = [
  { anahtar: 'isEmriNo', baslik: 'İş emri', sirala: true, hucre: (s) => s.isEmriNo ?? YOK, mono: true, kirilmaz: true },
  { anahtar: 'yer', baslik: 'İstasyon · makine', sirala: true, hucre: (s) => <IkiParca on={`${s.istasyonKodu ?? YOK} ·`} arka={s.makineKodu ?? YOK} />, mono: true, kartTamSatir: true, csv: (s) => `${s.istasyonKodu ?? ''} · ${s.makineKodu ?? ''}` },
  { anahtar: 'operasyon', baslik: 'Operasyon', sirala: true, hucre: (s) => s.operasyonKodu ?? YOK, mono: true },
  { anahtar: 'saglam', baslik: 'Sağlam', sirala: true, hucre: (s) => sayiMetni(s.saglam), hizala: 'sag', mono: true },
  { anahtar: 'red', baslik: 'Red', sirala: true, hucre: (s) => sayiMetni(s.red), hizala: 'sag', mono: true },
  { anahtar: 'zaman', baslik: 'Başlangıç – bitiş', sirala: true, hucre: (s) => <IkiParca on={`${zamanMetni(s.baslangic)} –`} arka={zamanMetni(s.bitis)} />, kartTamSatir: true, csv: (s) => `${zamanMetni(s.baslangic)} – ${zamanMetni(s.bitis)}` },
  { anahtar: 'onay', baslik: 'CORE’a', hucre: (s) => coreHucresi(s), csv: (s) => coreMetni(s) },
];

export const UretimSayilari = () => (
  <SayfaliListe
    ad="uretim" yol="/smartes/is-emri-durumlari" baslik="Üretim sayıları"
    aciklama={(v) => `SmartES’ten okunan makine gerçekleşenleri. ${v?.sayimIslenisi === undefined ? '' : `${v.sayimIslenisi} `}Terminalden sayılan istasyonun satırı yalnız burada durur. SmartES’teki veri değiştirilmez.`}
    sutunlar={URETIM_SUTUNLARI} anahtar={(s) => s.smartesId} bos="Henüz okunan kayıt yok."
    ust={(v: IsEmriDurumlariCevabi) => ((v.baglanamayan ?? 0) > 0
      ? <Bant ton="uyari" baslik={baglanamayanBasligi(v.baglanamayan ?? 0)}>{BAGLANAMAYAN_NOTU}</Bant>
      : null)}
  />
);

type DurusSatiri = DuruslarCevabi['satirlar'][number];
const DURUS_SUTUNLARI: readonly Sutun<DurusSatiri>[] = [
  { anahtar: 'makine', baslik: 'Makine', sirala: true, hucre: (s) => s.makineKodu ?? YOK, mono: true },
  { anahtar: 'neden', baslik: 'Neden kodu', sirala: true, hucre: (s) => s.nedenKodu ?? YOK, mono: true },
  { anahtar: 'isEmriNo', baslik: 'İş emri', sirala: true, hucre: (s) => s.isEmriNo ?? YOK, mono: true },
  { anahtar: 'baslangic', baslik: 'Başlangıç', sirala: true, hucre: (s) => zamanMetni(s.baslangic), kirilmaz: true },
  { anahtar: 'bitis', baslik: 'Bitiş', sirala: true, hucre: (s) => (s.bitis === null ? <Rozet ton="uyari">Sürüyor</Rozet> : zamanMetni(s.bitis)), kirilmaz: true },
];

export const Duruslar = () => (
  <SayfaliListe
    ad="durus" yol="/smartes/duruslar" baslik="Duruşlar" aciklama="SmartES’ten okunan makine duruşları."
    sutunlar={DURUS_SUTUNLARI} anahtar={(s) => s.smartesId} bos="Henüz okunan duruş yok."
  />
);

type AlarmSatiri = AlarmlarCevabi['satirlar'][number];
const ALARM_SUTUNLARI: readonly Sutun<AlarmSatiri>[] = [
  { anahtar: 'makine', baslik: 'Makine', sirala: true, hucre: (s) => s.makineKodu ?? YOK, mono: true },
  { anahtar: 'kod', baslik: 'Alarm kodu', sirala: true, hucre: (s) => s.alarmKodu ?? YOK, mono: true },
  { anahtar: 'aciklama', baslik: 'Açıklama', sirala: true, hucre: (s) => s.aciklama ?? YOK },
  { anahtar: 'baslangic', baslik: 'Başlangıç', sirala: true, hucre: (s) => zamanMetni(s.baslangic), kirilmaz: true },
  { anahtar: 'bitis', baslik: 'Bitiş', sirala: true, hucre: (s) => zamanMetni(s.bitis), kirilmaz: true },
];

export const Alarmlar = () => (
  <SayfaliListe
    ad="alarm" yol="/smartes/alarmlar" baslik="Alarmlar" aciklama="SmartES’ten okunan makine alarmları."
    sutunlar={ALARM_SUTUNLARI} anahtar={(s) => s.smartesId} bos="Henüz okunan alarm yok."
  />
);

type FireSatiri = FireHareketleriCevabi['satirlar'][number];
const FIRE_SUTUNLARI: readonly Sutun<FireSatiri>[] = [
  { anahtar: 'isEmriNo', baslik: 'İş emri', sirala: true, hucre: (s) => s.isEmriNo ?? YOK, mono: true },
  { anahtar: 'yer', baslik: 'İstasyon · makine', sirala: true, hucre: (s) => `${s.istasyonKodu ?? YOK} · ${s.makineKodu ?? YOK}`, mono: true },
  { anahtar: 'neden', baslik: 'Fire adı', sirala: true, hucre: (s) => s.neden ?? YOK },
  { anahtar: 'adet', baslik: 'Adet', sirala: true, hucre: (s) => sayiMetni(s.adet), hizala: 'sag', mono: true },
  { anahtar: 'zaman', baslik: 'Zaman', sirala: true, hucre: (s) => zamanMetni(s.zaman), kirilmaz: true },
];

export const FireHareketleri = () => (
  <SayfaliListe
    ad="fire" yol="/smartes/fire" baslik="Fire kayıtları"
    aciklama="SmartES’te girilen fire kayıtları. Fire adının CORE’daki karşılığı Kod eşlemeleri > Fire’den verilir."
    sutunlar={FIRE_SUTUNLARI} anahtar={(s) => s.smartesId} bos="Henüz okunan fire kaydı yok."
  />
);

type AmbarSatiri = AmbarHareketleriCevabi['satirlar'][number];
const AMBAR_SUTUNLARI: readonly Sutun<AmbarSatiri>[] = [
  { anahtar: 'isEmriNo', baslik: 'İş emri', sirala: true, hucre: (s) => s.isEmriNo ?? YOK, mono: true },
  { anahtar: 'stokNo', baslik: 'Stok', sirala: true, hucre: (s) => s.stokNo ?? YOK, mono: true },
  { anahtar: 'ambar', baslik: 'Ambar', sirala: true, hucre: (s) => s.ambarKodu ?? YOK, mono: true },
  { anahtar: 'tur', baslik: 'Hareket', sirala: true, hucre: (s) => s.hareketTuru ?? YOK },
  { anahtar: 'miktar', baslik: 'Miktar', sirala: true, hucre: (s) => sayiMetni(s.miktar), hizala: 'sag', mono: true },
  { anahtar: 'zaman', baslik: 'Zaman', sirala: true, hucre: (s) => zamanMetni(s.zaman), kirilmaz: true },
];

export const AmbarHareketleri = () => (
  <SayfaliListe
    ad="ambar" yol="/smartes/ambar" baslik="Ambar hareketleri"
    aciklama="SmartES’te girilen ambar hareketleri. Yalnız gösterilir; CORE stoğuna yazılmaz."
    sutunlar={AMBAR_SUTUNLARI} anahtar={(s) => s.smartesId} bos="Henüz okunan ambar hareketi yok."
  />
);

type KaliteSatiri = KaliteOlcumleriCevabi['satirlar'][number];
const KALITE_SUTUNLARI: readonly Sutun<KaliteSatiri>[] = [
  { anahtar: 'isEmriNo', baslik: 'İş emri', sirala: true, hucre: (s) => s.isEmriNo ?? YOK, mono: true },
  { anahtar: 'yer', baslik: 'İstasyon · makine', sirala: true, hucre: (s) => `${s.istasyonKodu ?? YOK} · ${s.makineKodu ?? YOK}`, mono: true },
  { anahtar: 'olcum', baslik: 'Ölçüm', sirala: true, hucre: (s) => s.olcumAdi ?? YOK },
  { anahtar: 'deger', baslik: 'Değer', hucre: (s) => s.olcumDegeri ?? YOK, hizala: 'sag', mono: true },
  { anahtar: 'sonuc', baslik: 'Sonuç', sirala: true, hucre: (s) => s.sonuc ?? YOK },
  { anahtar: 'zaman', baslik: 'Zaman', sirala: true, hucre: (s) => zamanMetni(s.zaman), kirilmaz: true },
];

export const KaliteOlcumleri = () => (
  <SayfaliListe
    ad="kalite" yol="/smartes/kalite" baslik="Kalite ölçümleri"
    aciklama="SmartES’te girilen kalite kontrol ölçümleri. Yalnız gösterilir; CORE kalite kayıtlarına yazılmaz."
    sutunlar={KALITE_SUTUNLARI} anahtar={(s) => s.smartesId} bos="Henüz okunan ölçüm yok."
  />
);
