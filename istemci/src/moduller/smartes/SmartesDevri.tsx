import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { DevralmaAdedi, DevralmaAdimi, DevralmaOnizlemesi, SmartesSayimSecimi, YonetimKayitlariCevabi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import { Bant, CokSatir, Dugme, DurumKutusu, Pencere, Rozet, Tablo, useBildirim, type MenuOgesi, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import { adimAdi, devralincaMetinleri, kalanAdet, sayimDegisinceMetinleri } from './smartes-devri.ts';
import { KoparPenceresi } from './BagiKopar.tsx';
import { YOK, zamanMetni } from './gosterim.ts';
import './smartes.css';

const GEREKCE_AZAMI = 200;
type Acik = 'devral' | 'sayim' | 'kopar' | null;

// 4850: emri yöneten sistemi değiştiren komutlar; yalnız yöneticinin İşlemler menüsündedir. yonetim null ise düğme yoktur.
export function useSmartesDevri(emirId: number, yonetim: 'smartes' | 'core' | null) {
  const [acik, acikYaz] = useState<Acik>(null);
  const ogeler: MenuOgesi[] = yonetim === null ? [] : [yonetim === 'smartes'
    ? { anahtar: 'devral', baslik: "CORE'a devral", simge: 'download' as const, sec: () => { acikYaz('devral'); } }
    : { anahtar: 'smartes-sayimi', baslik: 'SmartES sayımını değiştir', simge: 'rotate' as const, sec: () => { acikYaz('sayim'); } },
  { anahtar: 'bagi-kopar', baslik: 'Bağı kopar, baştan al', simge: 'rotate' as const, ton: 'tehlike' as const, sec: () => { acikYaz('kopar'); } }];
  return { ogeler, pencere: acik === null ? null : acik === 'kopar' ? <KoparPenceresi emirId={emirId} kapat={() => { acikYaz(null); }} /> : <DevirPenceresi emirId={emirId} tur={acik} kapat={() => { acikYaz(null); }} /> };
}

function Soru<T extends string>({ ad, baslik, secenekler, secili, sec }: {
  ad: string; baslik: string; secenekler: readonly { deger: T; metin: string; alt: string }[]; secili: T | null; sec: (d: T) => void;
}) {
  return (
    <fieldset className="tc-da-soru">
      <legend>{baslik}</legend>
      {secenekler.map((x) => (
        <label key={x.deger}>
          <input type="radio" name={ad} checked={secili === x.deger} onChange={() => { sec(x.deger); }} /> <span><b>{x.metin}</b><br /><small className="tc-sm-not">{x.alt}</small></span>
        </label>
      ))}
    </fieldset>
  );
}

const sutunlari = (adet: DevralmaAdedi | null): Sutun<DevralmaAdimi>[] => [
  { anahtar: 'adim', baslik: 'Adım', sabit: 'sol', hucre: adimAdi },
  { anahtar: 'smartes', baslik: 'SmartES', hizala: 'sag', mono: true, hucre: (a) => a.smartes ?? YOK },
  { anahtar: 'core', baslik: 'CORE', hizala: 'sag', mono: true, hucre: (a) => a.core },
  { anahtar: 'bekleyen', baslik: 'Yazılamamış', hizala: 'sag', mono: true, hucre: (a) => (a.fire === 0 ? a.bekleyen : `${String(a.bekleyen)} + ${String(a.fire)} fire`) },
  adet === null ? { anahtar: 'fark', baslik: 'SmartES ile fark', hizala: 'sag', mono: true, hucre: (a) => a.fark ?? YOK }
    : { anahtar: 'sonuc', baslik: 'Devralınca CORE adedi', kartTamSatir: true, hucre: (a) => kalanAdet(a, adet) },
];

const SAYIM_SECENEKLERI = [
  { deger: 'durdur', metin: 'Durdur', alt: 'SmartES adedi, firesi ve hareketi yazılmaz. SmartES’e bir şey gönderilmez.' },
  { deger: 'al', metin: 'Al', alt: 'Çalışmayı başlatan sistem sayar: terminal başlattıysa SmartES’in aynı üretimi yazılmaz.' },
] as const;
const ADET_SECENEKLERI = [
  { deger: 'kalsin', metin: "CORE'daki adet kalsın", alt: 'Hiçbir adımın adedi değişmez.' },
  { deger: 'getir', metin: 'SmartES adedine getir', alt: 'Farkı olan bütün adımlara geçmiş üretim olarak eklenir.' },
] as const;

function DevirPenceresi({ emirId, tur, kapat }: { emirId: number; tur: 'devral' | 'sayim'; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [secilen, secilenYaz] = useState<SmartesSayimSecimi | null>(null);
  const [adet, adetYaz] = useState<DevralmaAdedi>('kalsin');
  const [gerekce, gerekceYaz] = useState('');
  const [gerekceHatasi, gerekceHatasiYaz] = useState<string | undefined>(undefined);
  const yol = `/smartes/devralma/${String(emirId)}`;
  const veri = useQuery({ queryKey: anahtarlar.devralma(emirId), gcTime: 0, queryFn: () => api.get<DevralmaOnizlemesi>(yol) });
  const d = veri.data;
  const devral = tur === 'devral';
  // Geçişte başlangıç seçimi emrin bugünkü hâlidir; değiştirmeden kaydedilemez.
  const sayim = secilen ?? (devral ? 'durdur' : d?.sayim ?? null);
  const komut = useKorumaliKomut<Record<string, string>, { uretimEmriId: number }>({
    gonder: (g, x) => api.post<{ uretimEmriId: number }>(`${yol}/${tur}`, g, x),
    // Yönetim değişince emrin kilitleri, adetleri, tezgâhları ve planı da değişir.
    onSuccess: () => { bildir('tamam', devral ? "Emir CORE'a devralındı." : 'SmartES sayımı değişti.'); kapat(); void istemci.invalidateQueries(); },
    // Liste değiştiyse yeni sayılar okunur; seçim ve gerekçe pencerede durur.
    onError: (x) => { bildir('hata', hataIletisi(x, 'Yazılamadı')); void veri.refetch(); },
  });
  const uygun = d !== undefined && !veri.isError && d.devralindi !== devral;
  const kaydet = () => {
    if (!uygun || sayim === null) return;
    if (gerekce.trim() === '') { gerekceHatasiYaz('Gerekçe yazın.'); return; }
    komut.mutate({ sayim, gerekce: gerekce.trim(), ozet: devral ? d.ozetler[adet] : d.ozetler.kalsin, ...(devral ? { adet } : {}) });
  };
  const degisti = d !== undefined && sayim !== null && sayim !== d.sayim;
  const sonuclar = d === undefined || sayim === null ? [] : devral ? devralincaMetinleri(d, sayim, adet) : sayimDegisinceMetinleri(d, sayim);
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={d === undefined ? (devral ? "CORE'a devral" : 'SmartES sayımı') : `${d.emirNo}: ${devral ? "CORE'a devral" : 'SmartES sayımı'}`} alt={(
      <>
        <Dugme onClick={kapat} disabled={komut.isPending} data-ilk-odak>{uygun ? 'Vazgeç' : 'Kapat'}</Dugme>
        {uygun && <Dugme tur="birincil" simge="check" onClick={kaydet} yukleniyor={komut.isPending} disabled={veri.isFetching || !degisti}>{devral ? 'Devral' : 'Değiştir'}</Dugme>}
      </>
    )}>
      <div className="tc-smartes">
        {veri.isPending && <DurumKutusu durum="yukleniyor" />}
        {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Emir okunamadı')} yenile={() => { void veri.refetch(); }} />}
        {d !== undefined && !veri.isError && !uygun && <Bant ton="uyari" rol="note">Emir bu arada değişti; pencereyi kapatıp sayfayı yenileyin.</Bant>}
        {uygun && (
          <>
            <p className="tc-smartes-aciklama">
              {devral ? 'Emir numarası, adımları, adetleri ve stoğu yerinde kalır. Terminal, elle giriş, plan ve iptal açılır. Devralma geri alınmaz.'
                : d.son !== null && `Son değişiklik: ${zamanMetni(d.son.zaman)} · ${d.son.kisiAd ?? 'kişi okunamadı'}`}
            </p>
            <Soru ad="devir-sayimi" baslik="SmartES'ten üretim girişi" secenekler={SAYIM_SECENEKLERI} secili={sayim} sec={secilenYaz} />
            {devral && <Soru ad="devir-adedi" baslik="Adetler" secenekler={ADET_SECENEKLERI} secili={adet} sec={adetYaz} />}
            <Tablo etiket="Adım adetleri" sutunlar={sutunlari(devral ? adet : null)} satirlar={d.adimlar} satirAnahtari={(a) => a.isEmriId} />
            {sonuclar.length > 0 && (
              <Bant ton="uyari" rol="note" baslik={devral ? 'Devralınca' : sayim === 'al' ? 'Alınca' : 'Durdurunca'}>
                <ul className="tc-da-ozet">{sonuclar.map((m) => <li key={m}>{m}</li>)}</ul>
              </Bant>
            )}
            <CokSatir etiket="Gerekçe" required maxLength={GEREKCE_AZAMI} rows={2} value={gerekce} hata={gerekceHatasi} onChange={(o) => { gerekceYaz(o.target.value); gerekceHatasiYaz(undefined); }} />
          </>
        )}
      </div>
    </Pencere>
  );
}

type Kayit = YonetimKayitlariCevabi['kayitlar'][number];
const yapilan = (k: Kayit): string => (k.tur === 'devral' ? `CORE'a devralındı; SmartES sayımı ${k.sayim === 'al' ? 'alınıyor' : 'durduruldu'}` : k.sayim === 'al' ? 'SmartES sayımı alınıyor' : 'SmartES sayımı durduruldu');
const adimMetni = (a: Kayit['adimlar'][number]): string => [
  `OP ${String(a.opNo)}: SmartES ${a.smartesAdet === null ? YOK : String(a.smartesAdet)}, CORE ${String(a.coreAdet)}`,
  a.eklenen > 0 && `${String(a.eklenen)} geçmiş üretim eklendi`, a.kapanan !== 0 && `yazılamamış ${String(a.kapanan)} kapandı`,
  a.kapananFire !== 0 && `yazılamamış ${String(a.kapananFire)} fire kapandı`, a.durduruldu && 'SmartES işi durduruldu', a.kalmaNedeni !== null && `CORE adedi kaldı: ${a.kalmaNedeni}`,
].filter((x) => x !== false).join('; ');
const yazilanlar = (k: Kayit): string[] => [
  yapilan(k), ...(k.kapananSayim + k.kapananHareket > 0 ? [`Yazılmadan kapanan: ${String(k.kapananSayim)} kayıt (sayım ve fire), ${String(k.kapananHareket)} hareket`] : []), ...k.adimlar.map(adimMetni),
];
const KAYIT_SUTUNLARI: readonly Sutun<Kayit>[] = [
  { anahtar: 'zaman', baslik: 'Yönetim değişti', sabit: 'sol', kirilmaz: true, hucre: (k) => zamanMetni(k.zaman) },
  { anahtar: 'kisi', baslik: 'Kim', kartTamSatir: true, hucre: (k) => k.kisiAd ?? YOK },
  { anahtar: 'gerekce', baslik: 'Gerekçe', kartTamSatir: true, hucre: (k) => k.gerekce },
  {
    anahtar: 'yapilan', baslik: 'Ne yapıldı', kartTamSatir: true, csv: (k) => yazilanlar(k).join(' '),
    hucre: (k) => <span className="tc-gd-islem">{yazilanlar(k).map((m, i) => (i === 0 ? <strong key={m}>{m}</strong> : <span key={m} className="tc-sm-not tc-sg-onarim-not">{m}</span>))}</span>,
  },
];
type Kopma = YonetimKayitlariCevabi['kopmalar'][number];
const kopmaSatirlari = (k: Kopma): string[] => [
  ...(k.kapananSayim + k.kapananHareket > 0 ? [`Yazılmadan kapanan: ${String(k.kapananSayim)} kayıt (sayım ve fire), ${String(k.kapananHareket)} hareket`] : []),
  ...k.adimlar.map((a) => `OP ${String(a.opNo)}: yeni emirde ${String(a.smartesAdet)}, eski emirde ${String(a.coreAdet)}${a.kapanan === 0 ? '' : `; yazılamamış ${String(a.kapanan)} kapandı`}${a.kapananFire === 0 ? '' : `; yazılamamış ${String(a.kapananFire)} fire kapandı`}`),
];
const kopmaSutunlari = (emirId: number): Sutun<Kopma>[] => [
  { anahtar: 'zaman', baslik: 'Bağ koptu', sabit: 'sol', kirilmaz: true, hucre: (k) => zamanMetni(k.zaman) },
  { anahtar: 'kisi', baslik: 'Kim', kartTamSatir: true, hucre: (k) => k.kisiAd ?? YOK },
  { anahtar: 'gerekce', baslik: 'Gerekçe', kartTamSatir: true, hucre: (k) => k.gerekce },
  {
    anahtar: 'emir', baslik: 'Ne yapıldı', kartTamSatir: true, csv: (k) => [k.yeni.id === emirId ? `Yerine açıldığı emir ${k.eski.no}` : `Yerine açılan emir ${k.yeni.no}`, ...kopmaSatirlari(k)].join(' '),
    hucre: (k) => {
      const [metin, oteki] = k.yeni.id === emirId ? ['Yerine açıldığı emir', k.eski] : ['Yerine açılan emir', k.yeni];
      return (
        <span className="tc-gd-islem">
          <strong>{metin}: <Link className="tc-sg-baglanti mono" to={`/uretim-emirleri/${String(oteki.id)}`}>{oteki.no}</Link></strong>
          {kopmaSatirlari(k).map((m) => <span key={m} className="tc-sm-not tc-sg-onarim-not">{m}</span>)}
        </span>
      );
    },
  },
];
type SatirDurumu = YonetimKayitlariCevabi['satirlar'][number];
const satirMetni = (x: SatirDurumu): ReactNode => {
  if (!x.acik) return x.adimKapali ? 'Kapalı' : 'Kapalı; iş sürecekse SmartES’te yeniden açın';
  if (!x.guncellenir) return x.adimKapali ? 'SmartES’teki satır açık, orada kapatın' : 'Açık; iş bitince SmartES’te kapatın';
  if (x.neden !== null) return <span className="tc-gd-islem"><Rozet ton="hata">Gönderilemedi</Rozet><span>{x.neden}</span></span>;
  if (x.bekliyor) return 'Değişiklik sıradaki gönderimde gider';
  return x.adimKapali ? 'Açık; adımı SmartES bitirdi, iş tamamsa orada kapatın' : 'Açık; emir adedi ve kapanış SmartES’e gider';
};
const SATIR_SUTUNLARI: readonly Sutun<SatirDurumu>[] = [
  { anahtar: 'adim', baslik: 'Adım', sabit: 'sol', kirilmaz: true, hucre: (x) => `OP ${String(x.opNo)}` },
  { anahtar: 'no', baslik: 'SmartES no', mono: true, kirilmaz: true, hucre: (x) => x.smartesNo },
  { anahtar: 'durum', baslik: 'SmartES’teki satır', kartTamSatir: true, hucre: satirMetni },
  { anahtar: 'gonderim', baslik: 'Son gönderim', kirilmaz: true, hucre: (x) => (x.sonGonderim === null ? YOK : zamanMetni(x.sonGonderim)) },
];
// Emrin geçmişindeki devralma, sayım değişikliği ve bağ koparma; hiç yapılmamışsa bölüm çıkmaz.
export function YonetimKayitlari({ emirId }: { emirId: number }) {
  const kayitlar = useQuery({ queryKey: anahtarlar.yonetimKayitlari(emirId), queryFn: () => api.get<YonetimKayitlariCevabi>(`/smartes/devralma/${String(emirId)}/kayitlar`) });
  if (kayitlar.isError) return <Bant ton="uyari">{hataIletisi(kayitlar.error, 'Devralma kayıtları okunamadı')}</Bant>;
  if (kayitlar.data === undefined) return null;
  const d = kayitlar.data;
  return (
    <>
      {d.satirlar.length > 0 && (
        <>
          <h3 className="tc-smartes-baslik">SmartES satırları</h3>
          <Tablo etiket="SmartES satırları" sutunlar={SATIR_SUTUNLARI} satirlar={d.satirlar} satirAnahtari={(x) => String(x.opNo)} />
        </>
      )}
      {d.kopmalar.length > 0 && (
        <>
          <h3 className="tc-smartes-baslik">SmartES bağı</h3>
          <Tablo etiket="SmartES bağı" sutunlar={kopmaSutunlari(emirId)} satirlar={d.kopmalar} satirAnahtari={(k) => k.zaman} />
        </>
      )}
      {d.kayitlar.length > 0 && (
        <>
          <h3 className="tc-smartes-baslik">Yönetim değişiklikleri</h3>
          <Tablo etiket="SmartES yönetimi" sutunlar={KAYIT_SUTUNLARI} satirlar={d.kayitlar} satirAnahtari={(k) => k.zaman} />
        </>
      )}
    </>
  );
}
