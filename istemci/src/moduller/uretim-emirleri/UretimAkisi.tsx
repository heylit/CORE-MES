import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { ElleDuzeltmeBilgisi, ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { AcikSiparisSatirlariCevabi, AsimOnayi, FasonFazlasiKalemi, FasonIsleriCevabi, KabulAsimi, MalKabulCevabi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import type { FasonHareketiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiCevabi, UretimAkisiCsvCevabi, UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import {
  SORUNLU_SONUCLAR, URETIM_AKISI_ASAMA_ADLARI, URETIM_AKISI_ASAMALARI, URETIM_AKISI_KAYNAK_ADLARI, URETIM_AKISI_KAYNAKLARI, URETIM_AKISI_SAHIP_ADLARI,
  URETIM_AKISI_SONUC_ADLARI, URETIM_AKISI_SONUCLARI, URETIM_AKISI_SUZULEN_SUTUNLAR,
  type UretimAkisiAraligi, type UretimAkisiSuzulenSutun, type UretimAkisiAsamasi, type UretimAkisiKaynagi, type UretimAkisiSahibi, type UretimAkisiSonucu,
} from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import {
  DurumKutusu, Dugme, FasonFazlasiPenceresi, fasonFazlasiBilgisi, fasonFazlasiSonucu, fasonFazlasiniOnayla, Girdi, IsaretKutusu, Pencere, Rozet, Secim, Simge, Tablo, tabloCsvSatirlari, Yenile, useBildirim, useHucreDuzeni, useTelefon,
  type DuzenSutunu, type RozetTonu, type Sutun, type TabloGrubu,
} from '../../ortak/arayuz/index.ts';
import { sayiYaz } from '../../ortak/arayuz/durum.ts';
import { useCihazTercihi } from '../../ortak/veri/cihaz-tercihi.ts';
import { ApiHatasi, AgHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { KabulAsimiPenceresi, kabulAsimiBilgisi } from '../../ortak/arayuz/KabulAsimi.tsx';
import { bugun } from './adim-tablosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { akisZamanMetni, zamanMetni } from './gorunum.ts';
import { emreGoreSirala, grupToplami, grupYolu } from './uretim-akisi-grup.ts';
import { yerMetni } from './uretim-akisi-yer.ts';
import { UretimAkisiYerHucresi, type YerYetkisi } from './UretimAkisiYerHucresi.tsx';
import { UretimAkisiAdimIsi, adimSayilmaz, fasonYetkileri } from './UretimAkisiAdimIsi.tsx';
import { tasinamayanUyarisi } from './fason-uyari.ts';
import { UretimAkisiKayitDuzelt } from './UretimAkisiKayitDuzelt.tsx';
import { fasonAdetleri, fasonFirmaHatasi, fasonSatiriHatalari, type FasonFirmaSecimi } from './fason-satiri.ts';
import { FasonFirmaAlani } from './FasonFirmaAlani.tsx';
import { StokDuzeltMenusu } from './UretimAkisiStokDuzelt.tsx';
import {
  BOS_TASLAK, adimBasligi, duzeltmeAdayi, emirSecenekBasligi, duzeltmeGovdesi, duzeltmeHatalari, elleEngelleri, elleKomutGonder, hatadanSonraKimlik, taslakGovdesi, taslakHatalari, yazilanEmir,
  type ElleEngelSatiri, type GirisAlani, type GirisTaslagi,
} from './uretim-akisi-giris.ts';
import { ELLE_ENGEL_ADI } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import './uretim-akisi.css';

// 4218 dilim 1 (karar madde 1 A): üretimin bütün girişleri ve reddedilen komutları tek listede. Liste sunucuda süzülür ve
// sayfalanır; satıra basınca sağda ayrıntı açılır.
// 4248 E2: aynı tablonun iki görünümü, "Saat sırası" ve "Emre göre" (emir > operasyon > kayıt, toplamlı); seçim tarayıcıda kalır.
// 4248 E1: "Üretim ekle" tabloya düzenlenir taslak satırı koyar (ortak hücre düzeni, tek Kaydet); kayıt terminal komutlarından geçer.
// Telefonda taslak varken giriş kipi: yalnız taslak kartları, alanları kartta açık.
// 4248 D6 (G5): adımdan sonra Giren, Nereden, Çıkan, Nereye; Nereden/Nereye hücresinden yer seçilir, satırda onaylanır, sonra Geri al.
// 4248 E1b: yan penceredeki Düzelt sayım satırının düzeltme taslağını aynı tabloya koyar (yeni adet, zorunlu neden, aynı Kaydet).

const YOK = '—';
const IZGARA = 'uretim-akisi';

// duzelt: düzeltme taslağı; asil satır olduğu gibi gösterilir, yalnız türünün adedi ve neden yazılır.
interface Duzeltme { sayimId: number; emirId: number; tur: 'saglam' | 'hurda'; etkin: number; asil: UretimAkisiSatiri }
// kimlik: tekrar korumalı komutun istek kimliği; taslak değişince yenilenir (kart 4269).
// engeller: 4275 Uyarıyla geç'li engeller (onay bekleyen giriş).
// fason: 4560 fason satırının iki komutu (gidiş, dönüş) ayrı istek kimliğiyle; gidiş yazıldıysa ikinci Kaydet onu yeniden yazmaz.
// hizmet: işin birden çok açık hizmet sipariş satırı varsa seçilen.
// donusOnayi (4820, 4827): onaylı dönüşün cevabı yitirildiyse sonraki Kaydet aynı gövdeyi aynı kimlikle yineler; yeni gövde ikinci dönüş olurdu.
// firma (4668 D1): firması seçilmemiş adımda satırda seçilen firma; undefined iken siparişin kayıtlı tedarikçisi öneri olarak gelir.
interface DonusOnayi { asimOnayi?: AsimOnayi[]; fazlalar?: readonly FasonFazlasiKalemi[] }
interface FasonDurumu { gidisKimligi: string; donusKimligi: string; gidisYazildi: boolean; hizmet: string; firma?: FasonFirmaSecimi | null; donusOnayi?: DonusOnayi | undefined }
// emirYazisi (4809): Emir hücresine yazılmış ama girilebilir emirlerde karşılığı olmayan metin; hücrede durur, d.emir boş kalır.
interface Taslak {
  anahtar: string; d: GirisTaslagi; sunucu: string | null; kimlik: string; duzelt?: Duzeltme; engeller?: readonly ElleEngelSatiri[] | null; fason?: FasonDurumu; emirYazisi?: string;
}
const yeniFasonDurumu = (): FasonDurumu => ({ gidisKimligi: yeniIstekKimligi(), donusKimligi: yeniIstekKimligi(), gidisYazildi: false, hizmet: '' });
const TASLAK_ONEKI = 'taslak-';

// Adlar paylaşılan sabitlerdedir: sunucunun sütun süzgeci aynı metinde arar (4276-3).
const SONUC_TONU: Readonly<Record<UretimAkisiSonucu, RozetTonu>> = {
  yazildi: 'tamam', reddedildi: 'hata', eslenemedi: 'hata', bekliyor: 'uyari', engel_asildi: 'uyari', geri_alindi: 'pasif',
};
const SONUC: Readonly<Record<UretimAkisiSonucu, { ad: string; ton: RozetTonu }>> = Object.fromEntries(
  URETIM_AKISI_SONUCLARI.map((k) => [k, { ad: URETIM_AKISI_SONUC_ADLARI[k], ton: SONUC_TONU[k] }]),
) as Record<UretimAkisiSonucu, { ad: string; ton: RozetTonu }>;
const KAYNAK_SIMGESI: Readonly<Record<UretimAkisiKaynagi, 'laptop' | 'edit' | 'cpu'>> = { terminal: 'laptop', elle: 'edit', smartes: 'cpu' };
const KAYNAK: Readonly<Record<UretimAkisiKaynagi, { ad: string; simge: 'laptop' | 'edit' | 'cpu' }>> = Object.fromEntries(
  URETIM_AKISI_KAYNAKLARI.map((k) => [k, { ad: URETIM_AKISI_KAYNAK_ADLARI[k], simge: KAYNAK_SIMGESI[k] }]),
) as Record<UretimAkisiKaynagi, { ad: string; simge: 'laptop' | 'edit' | 'cpu' }>;
const SAHIP: Readonly<Record<UretimAkisiSahibi, string>> = URETIM_AKISI_SAHIP_ADLARI;
const ARALIKLAR: readonly { deger: UretimAkisiAraligi; baslik: string }[] = [
  { deger: '24s', baslik: 'Son 24 saat' }, { deger: '7g', baslik: 'Son 7 gün' }, { deger: '30g', baslik: 'Son 30 gün' },
  { deger: 'tumu', baslik: 'Tümü' }, { deger: 'ozel', baslik: 'Tarih aralığı' },
];

const SUZULEN: ReadonlySet<string> = new Set(URETIM_AKISI_SUZULEN_SUTUNLAR);
const ARAMA_BEKLEME_MS = 300;

const sorunlu = (s: UretimAkisiSatiri): boolean => SORUNLU_SONUCLAR.includes(s.sonuc);
const sureMetni = (dk: number | null): string | null => (dk === null ? null : dk < 60 ? `${dk} dk` : `${Math.floor(dk / 60)} sa ${String(dk % 60).padStart(2, '0')} dk`);
const sonucMetni = (s: UretimAkisiSatiri): string => (s.sahip === null ? SONUC[s.sonuc].ad : `${SONUC[s.sonuc].ad} · sahip ${SAHIP[s.sahip]}`);
const adimMetni = (s: UretimAkisiSatiri): string | null => (s.adim === null ? null : `OP ${s.adim.opNo} ${s.adim.ad}`);
const ya = (d: string | number | null | undefined): ReactNode => (d === null || d === undefined || d === '' ? YOK : d);
// 4401: nötrlenen üretim satırı eski adedini üstü çizili gösterir (adım sayacından düştü; kayıt durur).
const adetHucresi = (s: UretimAkisiSatiri, d: number | null): ReactNode =>
  (s.asama === 'uretim' && s.sonuc === 'geri_alindi' && d !== null ? <s aria-label={`${String(d)}, nötrlendi`}>{d}</s> : ya(d));
const girenMetni = (s: UretimAkisiSatiri): string | null =>
  (s.giren === null ? null : [s.giren.ad, s.giren.miktar, s.giren.miktar === null ? null : s.giren.birim].filter((x) => x !== null && x !== '').join(' '));
const cikanMetni = (s: UretimAkisiSatiri): string | null => (s.cikan === null ? null : `${String(s.cikan)} ad`);
const yerYazisi = (y: UretimAkisiSatiri['nereden']): string | null => (y === null ? null : yerMetni(y));

function SonucRozeti({ s }: { s: UretimAkisiSatiri }) {
  return <Rozet ton={SONUC[s.sonuc].ton}>{sonucMetni(s)}</Rozet>;
}
function KaynakHucresi({ k }: { k: UretimAkisiKaynagi | null }) {
  if (k === null) return <>{YOK}</>;
  return <span className="tc-ua-kaynak"><Simge ad={KAYNAK[k].simge} boyut="k" />{KAYNAK[k].ad}</span>;
}

const SUTUNLAR: readonly Sutun<UretimAkisiSatiri>[] = [
  { anahtar: 'zaman', baslik: 'Zaman', mono: true, kirilmaz: true, csv: akisZamanMetni, hucre: akisZamanMetni },
  { anahtar: 'durum', kartRozet: true, baslik: 'Sonuç', csv: sonucMetni, hucre: (s) => <SonucRozeti s={s} /> },
  { anahtar: 'asama', baslik: 'Aşama', csv: (s) => URETIM_AKISI_ASAMA_ADLARI[s.asama], hucre: (s) => URETIM_AKISI_ASAMA_ADLARI[s.asama] },
  { anahtar: 'islem', kartta: true, baslik: 'İşlem', hucre: (s) => s.islem },
  { anahtar: 'emir', kartta: true, baslik: 'Emir', mono: true, kirilmaz: true, csv: (s) => s.emir?.no ?? null,
    hucre: (s) => (s.emir === null ? (s.emirsiz === true ? <Rozet ton="pasif" gorunum="cizgi">Emirsiz</Rozet> : YOK) : <Link to={`/uretim-emirleri/${s.emir.id}`} className="tc-emir-kod" onClick={(o) => { o.stopPropagation(); }}>{s.emir.no}</Link>) },
  { anahtar: 'parca', baslik: 'Parça', bossaGizle: true, csv: (s) => (s.parca === null ? null : `${s.parca.no} ${s.parca.ad}`), hucre: (s) => (s.parca === null ? null : `${s.parca.no} ${s.parca.ad}`) },
  { anahtar: 'adim', baslik: 'Adım', bossaGizle: true, hucre: (s) => adimMetni(s) },
  { anahtar: 'makine', baslik: 'Makine', bossaGizle: true, csv: (s) => s.makine?.ad ?? null, hucre: (s) => s.makine?.ad ?? null },
  { anahtar: 'istasyon', baslik: 'İstasyon', bossaGizle: true, csv: (s) => s.istasyon?.ad ?? null, hucre: (s) => s.istasyon?.ad ?? null },
  { anahtar: 'ureten', kartta: true, baslik: 'Üreten', csv: (s) => s.ureten?.ad ?? null, hucre: (s) => ya(s.ureten?.ad) },
  { anahtar: 'baslangic', kartta: true, baslik: 'Başlangıç', mono: true, kirilmaz: true, bossaGizle: true, csv: (s) => zamanMetni(s.baslangic), hucre: (s) => zamanMetni(s.baslangic) },
  { anahtar: 'bitis', baslik: 'Bitiş', mono: true, kirilmaz: true, bossaGizle: true, csv: (s) => zamanMetni(s.bitis), hucre: (s) => zamanMetni(s.bitis) },
  { anahtar: 'sure', baslik: 'Süre', mono: true, kirilmaz: true, bossaGizle: true, csv: (s) => s.sureDk, hucre: (s) => sureMetni(s.sureDk) },
  // CSV sayıyı yazar: hücrede Düzelt düğmesi de durabilir (düğmenin metni sayı değildir).
  { anahtar: 'saglam', baslik: 'Sağlam', hizala: 'sag', mono: true, kirilmaz: true, csv: (s) => s.saglam, hucre: (s) => adetHucresi(s, s.saglam) },
  { anahtar: 'hurda', baslik: 'Hurda', hizala: 'sag', mono: true, kirilmaz: true, csv: (s) => s.hurda, hucre: (s) => adetHucresi(s, s.hurda) },
  { anahtar: 'kaynak', baslik: 'Kaynak', csv: (s) => (s.kaynak === null ? null : KAYNAK[s.kaynak].ad), hucre: (s) => <KaynakHucresi k={s.kaynak} /> },
  { anahtar: 'neden', kartta: true, kartTamSatir: true, baslik: 'Neden / ayrıntı', hucre: (s) => ya(s.neden) },
];

function Ayrinti({ s }: { s: UretimAkisiSatiri }) {
  const satirlar: readonly (readonly [string, ReactNode])[] = [
    ['Sonuç', <SonucRozeti key="s" s={s} />],
    ['Zaman', akisZamanMetni(s)],
    ['Aşama', URETIM_AKISI_ASAMA_ADLARI[s.asama]],
    ['Emir', s.emir?.no ?? YOK],
    ['Parça', s.parca === null ? YOK : `${s.parca.no} ${s.parca.ad}`],
    ['Adım', ya(adimMetni(s))],
    ['Giren', ya(girenMetni(s))],
    ['Nereden', ya(yerYazisi(s.nereden))],
    ['Çıkan', ya(cikanMetni(s))],
    ['Nereye', ya(yerYazisi(s.nereye))],
    ['Makine', ya(s.makine?.ad)],
    ['İstasyon', ya(s.istasyon?.ad)],
    ['Üreten', ya(s.ureten?.ad)],
    ['Başlangıç', ya(zamanMetni(s.baslangic))],
    ['Bitiş', ya(zamanMetni(s.bitis))],
    ['Süre', ya(sureMetni(s.sureDk))],
    ['Sağlam', ya(s.saglam)],
    ['Hurda', ya(s.hurda)],
    ['Kaynak', <KaynakHucresi key="k" k={s.kaynak} />],
    ['Neden / ayrıntı', ya(s.neden)],
  ];
  return (
    <>
      <dl className="tc-emir-liste">
        {satirlar.map(([b, d]) => <div key={b} className="tc-ua-satir"><dt>{b}</dt><dd>{d}</dd></div>)}
      </dl>
      {s.emir !== null && <Link className="tc-dugme" to={`/uretim-emirleri/${s.emir.id}`}><Simge ad="next" />Emri aç</Link>}
    </>
  );
}

type ElleEmri = ElleHareketSecenekleri['emirler'][number];
type ElleAdimi = ElleEmri['adimlar'][number];

// 4394: adımın kalanı (giren - girilen); giren elle girişin aşım sınırıyla aynı hesaptır (sunucu). Önceki adım parça vermediyse giren 0.
// Fason ve dış kontrol adımında kalan yoktur (burada sayılmaz; satır adımın işini gösterir, D3).
const adimKalani = (a: ElleAdimi | undefined): { giren: number; girilen: number; kalan: number } | null =>
  (a === undefined || adimSayilmaz(a) ? null : { giren: a.giren, girilen: a.girilen, kalan: Math.max(a.giren - a.girilen, 0) });

export function UretimAkisi({ ara }: { ara: string }) {
  const [aralik, setAralik] = useState<UretimAkisiAraligi>('24s');
  // 4276-3: tablo içi arama ve sütun süzgeçleri sunucuda; yazarken her harfte istek gitmesin diye kısa beklemeyle gönderilir.
  // Sayfanın üst aramasından gelen metin tablo aramasına yazılır.
  const [arama, setArama] = useState(ara);
  useEffect(() => { setArama(ara); }, [ara]);
  const [sutunSuzgeci, setSutunSuzgeci] = useState<Readonly<Record<string, string>>>({});
  const [giden, setGiden] = useState<{ ara: string; sutun: Readonly<Record<string, string>> }>({ ara, sutun: {} });
  useEffect(() => {
    const z = setTimeout(() => { setGiden({ ara: arama.trim(), sutun: sutunSuzgeci }); setSayfa(1); }, ARAMA_BEKLEME_MS);
    return () => { clearTimeout(z); };
  }, [arama, sutunSuzgeci]);
  // 4276: tarih aralığı tesis günüyle, iki uç dahil; seçilince bugün..bugün başlar.
  const [gunler, setGunler] = useState<{ bas: string; bit: string }>(() => ({ bas: bugun(), bit: bugun() }));
  const gunHatasi = aralik !== 'ozel' ? null : gunler.bas === '' || gunler.bit === '' ? 'İki tarihi de seçin' : gunler.bit < gunler.bas ? 'Bitiş başlangıçtan önce olamaz' : null;
  const [asama, setAsama] = useState<UretimAkisiAsamasi | ''>('');
  const [kaynak, setKaynak] = useState<UretimAkisiKaynagi | ''>('');
  const [yalnizSorunlu, setYalnizSorunlu] = useState(false);
  const [sayfa, setSayfa] = useState(1);
  const [secili, setSecili] = useState<UretimAkisiSatiri | null>(null);
  const [emreGore, setEmreGore] = useCihazTercihi('uretim-akisi-emre-gore');
  const yetki = useYetki();
  const girebilir = yetki.var('uretim-emirleri.uretim-ekle');
  const sayimDuzeltebilir = yetki.var('uretim-emirleri.sayim-duzelt');
  // 4668 D1: fason satırında firma seçimi üretim yeri değişimidir.
  const firmaSecebilir = yetki.var('uretim-emirleri.duzenle');
  const yerYetkisi: YerYetkisi = {
    istek: yetki.var('stok.istek'), fason: yetki.var('uretim-emirleri.fason'), geriAl: yetki.var('stok.geri-al'), istekIptal: yetki.var('stok.transfer'),
  };
  const telefon = useTelefon();
  const bildirim = useBildirim();
  const istemci = useQueryClient();
  const [taslaklar, setTaslaklar] = useState<readonly Taslak[]>([]);
  const [sayac, setSayac] = useState(1);
  const [acilacak, setAcilacak] = useState<{ anahtar: string; sutun: GirisAlani } | null>(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  // verilen: sorulan istekte zaten verilmiş onay; iki soru art arda gelirse ikincinin cevabı ilkini düşürmez.
  const [kabulAsimi, setKabulAsimi] = useState<{ anahtar: string; asimlar: readonly KabulAsimi[]; verilen: DonusOnayi | undefined } | null>(null);
  const [donusSorusu, setDonusSorusu] = useState<{ anahtar: string; kalemler: readonly FasonFazlasiKalemi[]; verilen: DonusOnayi | undefined } | null>(null);
  const q = new URLSearchParams({ sayfa: String(sayfa), aralik, sorunlu: yalnizSorunlu ? '1' : '0' });
  if (asama !== '') q.set('asama', asama);
  if (kaynak !== '') q.set('kaynak', kaynak);
  if (giden.ara !== '') q.set('ara', giden.ara);
  for (const k of URETIM_AKISI_SUZULEN_SUTUNLAR) {
    const d = (giden.sutun[k] ?? '').trim();
    if (d !== '') q.set(`s_${k satisfies UretimAkisiSuzulenSutun}`, d);
  }
  if (aralik === 'ozel') { q.set('bas', gunler.bas); q.set('bit', gunler.bit); }
  const sorgu = useQuery({
    queryKey: anahtarlar.uretimAkisi(q.toString()),
    queryFn: () => api.get<UretimAkisiCevabi>(`/akis/uretim-akisi?${q.toString()}`),
    placeholderData: (onceki) => onceki,
    enabled: gunHatasi === null,
  });
  const ilkSayfa = <T,>(yaz: (d: T) => void) => (d: T) => { yaz(d); setSayfa(1); };
  const veri = sorgu.data;
  const toplam = veri === undefined ? 0 : URETIM_AKISI_ASAMALARI.reduce((t, a) => t + veri.asamalar[a].toplam, 0);
  const sorunluToplam = veri === undefined ? 0 : URETIM_AKISI_ASAMALARI.reduce((t, a) => t + veri.asamalar[a].sorunlu, 0);

  // Seçenekler yalnız taslak varken okunur (giriş yetkisiyle tek okuma).
  const secenek = useQuery({
    queryKey: [...anahtarlar.hepsi, 'uretim-akisi', 'elle-hareket-secenekleri'] as const,
    queryFn: () => api.get<ElleHareketSecenekleri>('/adimli-emirler/elle-hareket/secenekler'),
    // 4394: Emre göre'de başlıktaki "+" yalnız girilebilir emirde ve adımda çıkar; liste o görünümde de okunur.
    enabled: girebilir && (taslaklar.length > 0 || emreGore),
  });
  const sec = secenek.data;
  const emirBul = (id: string) => sec?.emirler.find((e) => String(e.id) === id);
  // 4394 D3: fason ve dış kontrol adımı da listededir; başlık türünü söyler, satır işini gösterir (sayılmaz).
  const turEki = (a: ElleAdimi) => (a.tur === 'fason' ? ' · fason' : a.tur === 'dis-kontrol' ? ' · dış kontrol' : '');
  const adimSecenekleri = (emirId: string) => (emirBul(emirId)?.adimlar ?? []).map((a) => ({ deger: String(a.id), baslik: `${adimBasligi(a)}${turEki(a)}` }));
  const adimBul = (emirId: string, adimId: string) => emirBul(emirId)?.adimlar.find((a) => String(a.id) === adimId);
  const sayilmaz = (t: Taslak | undefined): boolean => t !== undefined && t.duzelt === undefined && adimSayilmaz(adimBul(t.d.emir, t.d.adim));
  // 4560: fason satırı sayılmaz ama yazılır (gidiş ve dönüş); dış kontrol satırı yazılmaz.
  const fasonSatiri = (t: Taslak | undefined): boolean => t !== undefined && t.duzelt === undefined && adimBul(t.d.emir, t.d.adim)?.tur === 'fason';
  const fasonVar = taslaklar.some(fasonSatiri);
  // Fason dönüşünün hizmet sipariş satırları (Mal kabul'deki liste); yalnız fason taslağı varken okunur.
  const hizmetSorgusu = useQuery({
    queryKey: [...anahtarlar.hepsi, 'fason-donus', 'satirlar'] as const,
    queryFn: () => api.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari'), enabled: fasonVar,
  });
  const hizmetSatirlari = (isEmriId: number | undefined) => (hizmetSorgusu.data?.satirlar ?? []).filter((x) => x.isEmriId === isEmriId);
  // Seçim başlıktan geri eşlenir: aynı adlı makineler ayrılsın diye başlık tekil koddur (4278).
  const makineBasligi = (m: { kod: string; ad: string }) => (m.ad === m.kod ? m.kod : `${m.kod} ${m.ad}`);
  const makineSecenekleri = (emirId: string, adimId: string) => (adimBul(emirId, adimId)?.makineler ?? []).map((m) => ({ deger: String(m.id), baslik: makineBasligi(m) }));
  // 4270: Üreten adımın istasyonunda çalışabilen operatörlerdir (sunucu süzer); adım seçilmeden bütün operatörler.
  const uretenSecenekleri = (emirId: string, adimId: string) => {
    const izinli = adimBul(emirId, adimId)?.operatorIdleri;
    return (sec?.operatorler ?? []).filter((k) => izinli === undefined || izinli.includes(k.id)).map((k) => ({ deger: String(k.id), baslik: k.ad }));
  };
  const tumMakineler = [...new Map((sec?.emirler ?? []).flatMap((e) => e.adimlar.flatMap((a) => a.makineler)).map((m) => [m.id, { deger: String(m.id), baslik: makineBasligi(m) }])).values()];
  const duzenSutunlari: readonly DuzenSutunu[] = [
    // 4394: emir yazarak aranır (emir no ya da parça adı, tarayıcının öneri listesiyle); uzun listede açılır liste yavaştı. Başlıkta adet de var (4561).
    // 4809: değer başlığın kendisidir: iç kimlik olsaydı yazılan numara, kimliği aynı rakam olan başka emre eşlenirdi.
    { anahtar: 'emir', baslik: 'Emir', tur: 'secim', secenekler: (sec?.emirler ?? []).map((e) => ({ deger: emirSecenekBasligi(e), baslik: emirSecenekBasligi(e) })) },
    // Bütün emirlerin adımları: yazılan başlık başka emrin aynı adlı adımına eşlenirse `yaz` satırın emrine çevirir.
    { anahtar: 'adim', baslik: 'Adım', tur: 'secim', acilir: true, secenekler: (sec?.emirler ?? []).flatMap((e) => adimSecenekleri(String(e.id))) },
    // 4560: yalnız fason satırında yazılır (fasona giden); sütun fason taslağı varken görünür.
    { anahtar: 'giden', baslik: 'Giden', tur: 'sayi' },
    // 4394: adetler emir ve adımdan hemen sonra (Tab sırası da): 1280'de yazılacak hücreler kaydırmadan görünür.
    { anahtar: 'saglam', baslik: 'Sağlam', tur: 'sayi' },
    { anahtar: 'hurda', baslik: 'Hurda', tur: 'sayi' },
    { anahtar: 'neden', baslik: 'Hurda nedeni', tur: 'secim', acilir: true, secenekler: (sec?.hurdaNedenleri ?? []).map((n) => ({ deger: String(n.id), baslik: n.ad })) },
    { anahtar: 'ureten', baslik: 'Üreten', tur: 'secim', acilir: true, secenekler: (sec?.operatorler ?? []).map((k) => ({ deger: String(k.id), baslik: k.ad })) },
    { anahtar: 'baslangic', baslik: 'Başlangıç' },
    { anahtar: 'bitis', baslik: 'Bitiş' },
    { anahtar: 'makine', baslik: 'Makine', tur: 'secim', acilir: true, secenekler: tumMakineler },
    // Yalnız düzeltme taslağında, Neden sütununda yazılır.
    { anahtar: 'aciklama', baslik: 'Düzeltme nedeni' },
  ];
  const aciklamaSutunu = duzenSutunlari.at(-1)!;
  const taslakBul = (id: string) => taslaklar.find((t) => t.anahtar === id);
  // Taslak, tablonun kendi satır tipinde çizilir; düzenlenir hücreler taslaktan okunur.
  const taslakSatiri = (t: Taslak): UretimAkisiSatiri => {
    if (t.duzelt !== undefined) return { ...t.duzelt.asil, id: t.anahtar, islem: 'Düzeltme', sonuc: 'bekliyor' };
    const e = emirBul(t.d.emir);
    const a = e?.adimlar.find((x) => String(x.id) === t.d.adim) ?? null;
    return {
      id: t.anahtar, zaman: new Date().toISOString(), asama: 'uretim', islem: 'Üretim girişi', sonuc: 'bekliyor', kaynak: 'elle', sahip: null,
      emir: e === undefined ? null : { id: e.id, no: e.no }, parca: null, adim: a, makine: null, istasyon: null, ureten: null,
      baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, neden: null, giren: null, nereden: null, cikan: null, nereye: null,
    };
  };
  const taslakSatirlari = taslaklar.map(taslakSatiri);
  const simdi = new Date();
  const hatalar = (t: Taslak): Partial<Record<GirisAlani, string>> => {
    if (fasonSatiri(t)) {
      const a = adimBul(t.d.emir, t.d.adim)!;
      const h: Partial<Record<GirisAlani, string>> = fasonSatiriHatalari(t.d, a.fason ?? { gonderilebilir: 0, gonderilen: 0, donen: 0 });
      return h;
    }
    if (sayilmaz(t)) return {};
    if (t.duzelt === undefined) {
      const h = taslakHatalari(t.d, simdi);
      // Seçiliyken listeden düşen emir de (kapandı) nedeniyle yazar.
      const yok = t.emirYazisi !== undefined || (t.d.emir !== '' && emirBul(t.d.emir) === undefined);
      return !yok || sec === undefined ? h : { ...h, emir: 'Listede yok; listeden seçin' };
    }
    const h = duzeltmeHatalari(t.d[t.duzelt.tur], t.d.aciklama, t.duzelt.etkin);
    return { ...(h.adet === undefined ? {} : { [t.duzelt.tur]: h.adet }), ...(h.aciklama === undefined ? {} : { aciklama: h.aciklama }) };
  };
  const hucreyiYaz = (t: Taslak, a: GirisAlani, yazilan: string): Taslak => {
    const emir = a === 'emir' ? yazilanEmir(yazilan, sec?.emirler ?? []) : undefined;
    const v = a !== 'emir' ? yazilan : emir === undefined ? '' : String(emir.id);
    const d = { ...t.d, [a]: v };
    if (a === 'emir') { d.adim = ''; d.makine = ''; }
    // Aynı başlıklı adım başka emirde de varsa seçim satırın emrine çevrilir.
    if (a === 'adim' && v !== '' && !adimSecenekleri(d.emir).some((x) => x.deger === v)) {
      const baslik = duzenSutunlari[1]?.secenekler?.find((x) => x.deger === v)?.baslik ?? v;
      d.adim = adimSecenekleri(d.emir).find((x) => x.baslik === baslik)?.deger ?? '';
    }
    // Tek adımlı emirde adım kendiliğinden seçilir (4270).
    if (a === 'emir' && v !== '' && adimSecenekleri(v).length === 1) d.adim = adimSecenekleri(v)[0]!.deger;
    // Adım değişince elle seçilen makine bırakılır; boş makine adımın atanmış makinesidir (sunucu da öyle seçer).
    if (a === 'adim' || a === 'emir') d.makine = '';
    // Üreten adımın listesinde değilse bırakılır; listede tek kişi varsa o seçilir (4270).
    if (a === 'adim' || a === 'emir') {
      const adaylar = uretenSecenekleri(d.emir, d.adim);
      if (!adaylar.some((x) => x.deger === d.ureten)) d.ureten = '';
      if (d.ureten === '' && d.adim !== '' && adaylar.length === 1) d.ureten = adaylar[0]!.deger;
    }
    if (a === 'makine' && v !== '' && !makineSecenekleri(d.emir, d.adim).some((x) => x.deger === v)) {
      const baslik = tumMakineler.find((x) => x.deger === v)?.baslik ?? v;
      d.makine = makineSecenekleri(d.emir, d.adim).find((x) => x.baslik === baslik)?.deger ?? '';
    }
    if (a === 'hurda' && Number(v === '' ? '0' : v) === 0) d.neden = '';
    const { emirYazisi, ...kalan } = t;
    const yazi = a !== 'emir' ? emirYazisi : emir === undefined && yazilan.trim() !== '' ? yazilan : undefined;
    return { ...kalan, ...(yazi === undefined ? {} : { emirYazisi: yazi }), d, sunucu: null, engeller: null, kimlik: yeniIstekKimligi() };
  };
  const duzen = useHucreDuzeni<UretimAkisiSatiri>({
    satirlar: taslakSatirlari, sutunlar: duzenSutunlari, satirAnahtari: (r) => r.id, yazabilir: !kaydediliyor,
    etiket: (r) => (taslakBul(r.id)?.duzelt === undefined ? 'Yeni üretim' : 'Düzeltme'),
    // Düzeltme taslağında yalnız satırın türündeki adet ve neden yazılır; yeni girişte düzeltme nedeni yoktur.
    kapali: (r, a) => {
      // Fason ve dış kontrol satırında yalnız emir ve adım değişir; adet, kişi ve saat yazılmaz.
      // 4560: fason satırında Giden, Sağlam (dönen) ve Hurda (hasarlı dönen) da yazılır.
      if (fasonSatiri(taslakBul(r.id))) {
        const y = fasonYetkileri(yetki);
        return !(a === 'emir' || a === 'adim' || (a === 'giden' && y.gidis) || ((a === 'saglam' || a === 'hurda') && y.donus));
      }
      if (sayilmaz(taslakBul(r.id))) return a !== 'emir' && a !== 'adim';
      if (a === 'giden') return true;
      const z = taslakBul(r.id)?.duzelt;
      return z === undefined ? a === 'aciklama' : a !== z.tur && a !== 'aciklama';
    },
    oku: (r, a) => {
      const d = taslakBul(r.id)?.d;
      if (d === undefined) return '';
      if (a === 'emir') { const e = emirBul(d.emir); return e === undefined ? taslakBul(r.id)?.emirYazisi ?? '' : emirSecenekBasligi(e); }
      if (a === 'makine' && d.makine === '') return String(adimBul(d.emir, d.adim)?.makineId ?? '');
      return d[a as GirisAlani];
    },
    yaz: (k, a, v) => { setTaslaklar((l) => l.map((t) => (t.anahtar === k ? hucreyiYaz(t, a as GirisAlani, v) : t))); },
  });
  // Emir listesi okunmadan yazılan numara, liste gelince bağlanır.
  useEffect(() => {
    if (sec === undefined) return;
    setTaslaklar((l) => (l.some((t) => t.emirYazisi !== undefined && yazilanEmir(t.emirYazisi, sec.emirler) !== undefined)
      ? l.map((t) => (t.emirYazisi === undefined || yazilanEmir(t.emirYazisi, sec.emirler) === undefined ? t : hucreyiYaz(t, 'emir', t.emirYazisi))) : l));
  }, [sec]);
  useEffect(() => {
    if (acilacak === null) return;
    duzen.ac(acilacak.anahtar, acilacak.sutun);
    setAcilacak(null);
  });
  const ekle = (on: Partial<GirisTaslagi> = {}) => {
    const anahtar = `${TASLAK_ONEKI}${String(sayac)}`;
    setSayac((n) => n + 1);
    setTaslaklar((l) => [{ anahtar, d: { ...BOS_TASLAK, ...on }, sunucu: null, kimlik: yeniIstekKimligi() }, ...l]);
    setAcilacak({ anahtar, sutun: on.emir === undefined ? 'emir' : on.adim === undefined ? 'adim' : 'ureten' });
  };
  const duzeltmeAc = async (s: UretimAkisiSatiri) => {
    const aday = duzeltmeAdayi(s, sayimDuzeltebilir);
    if (aday === null) return;
    try {
      const b = await api.get<ElleDuzeltmeBilgisi>(`/adimli-emirler/elle-duzeltme/${String(aday.sayimId)}`);
      if (b.engel !== null) { bildirim.bildir('hata', b.engel); return; }
      const anahtar = `${TASLAK_ONEKI}duzelt-${String(b.sayimId)}`;
      if (taslaklar.some((t) => t.anahtar === anahtar)) { setAcilacak({ anahtar, sutun: b.tur }); return; }
      const duzelt: Duzeltme = { sayimId: b.sayimId, emirId: b.emirId, tur: b.tur, etkin: b.adet, asil: { ...s, [b.tur]: b.adet } };
      setTaslaklar((l) => [{ anahtar, d: { ...BOS_TASLAK, [b.tur]: String(b.adet) }, sunucu: null, kimlik: yeniIstekKimligi(), duzelt }, ...l]);
      setAcilacak({ anahtar, sutun: b.tur });
    } catch (h) {
      bildirim.bildir('hata', hataIletisi(h, 'Kayıt düzeltmeye açılamadı.'));
    }
  };
  const vazgec = () => { duzen.kapat(); setTaslaklar([]); };
  // 4560: dönüş yazılacak ve işin birden çok açık hizmet satırı varken seçim zorunlu; ileti seçim kutusunda.
  const hizmetEksik = (t: Taslak): boolean => {
    if (!fasonSatiri(t)) return false;
    const n = fasonAdetleri(t.d);
    const uygun = hizmetSatirlari(adimBul(t.d.emir, t.d.adim)?.id);
    return n !== null && n.saglam + n.hurda > 0 && uygun.length > 1 && !uygun.some((x) => String(x.id) === t.fason?.hizmet);
  };
  // 4668 D1: firması seçilmemiş adıma gidiş firmayla yazılır.
  const firmaEksik = (t: Taslak): string | null => {
    if (!fasonSatiri(t) || adimBul(t.d.emir, t.d.adim)?.fasonFirma?.id !== null) return null;
    return fasonFirmaHatasi(fasonAdetleri(t.d)?.giden ?? 0, t.fason?.firma ?? null);
  };
  const hataSayisi = taslaklar.reduce((n, t) => n + Object.keys(hatalar(t)).length + (hizmetEksik(t) ? 1 : 0) + (firmaEksik(t) === null ? 0 : 1), 0);
  const kaydedilecek = taslaklar.filter((t) => !sayilmaz(t) || fasonSatiri(t)).length;
  // Taslaklar sırayla gönderilir; reddedilen taslak sunucunun iletisiyle kalır, yazılanlar listeden çıkar. onayli: engel listesi
  // onaylanan taslak (4275), yalnız o engelOnayi ile gider.
  // 4560: fason satırı iki komutla yazılır, ikisi de bugünkü uçlar: önce gidiş (Fasona gönder), sonra dönüş (Mal kabul fason dönüşü,
  // hizmet sipariş satırıyla; satır yoksa siparişsiz, D3). Biri reddedilirse öteki yazılmış kalır; satır hangisinin yazıldığını söyler, tekrar Kaydet yalnız kalanı yazar.
  // 4560 D2: gidiş engelOnayi taşır; gönderilebilir aşımında sunucu Uyarıyla geç'te 409 elleEngelleri döner, satır "Onaylayıp yaz" gösterir.
  // Kesin retten sonra gidişin istek kimliği yenilenir: onaylı istek yeni kimlikle gider.
  // donusOnayi: dönüş hizmet siparişini aşıyorsa (4820) ya da firmada görünenden çoksa (4827) sunucu yazmadan sorar; onay kişinin pencerede
  // gördüğü sayılardır. Yazılmış gidiş yeniden gitmez.
  const fasonYaz = async (t: Taslak, onay: boolean, donusOnayi?: DonusOnayi): Promise<void> => {
    const e = emirBul(t.d.emir)!;
    const a = adimBul(t.d.emir, t.d.adim)!;
    const n = fasonAdetleri(t.d)!;
    let f = t.fason ?? yeniFasonDurumu();
    const onaylanan = donusOnayi ?? f.donusOnayi;
    const yaz = (x: FasonDurumu) => { f = x; setTaslaklar((l) => l.map((y) => (y.anahtar === t.anahtar ? { ...y, fason: x } : y))); };
    const yol = `/adimli-emirler/${String(e.id)}/is-emirleri/${String(a.id)}`;
    if (n.giden > 0 && !f.gidisYazildi) {
      // 4668 D1: firması seçilmemiş adımda firma gidişle aynı işlemde yazılır (işaretsiz tedarikçi onayla işaretlenir).
      const secilen = f.firma ?? null;
      const firma = a.fasonFirma?.id === null && secilen !== null ? { firmaId: Number(secilen.id), ...(secilen.fason ? {} : { fasonIsaretle: secilen.isaretle }) } : {};
      const c = await tekrarKorumaliGonder((d) => api.post<FasonHareketiCevabi>(`${yol}/fason-gidis`, { adet: n.giden, engelOnayi: onay, ...firma }, d), { istekKimligi: f.gidisKimligi })
        .catch((h: unknown) => { yaz({ ...f, gidisKimligi: hatadanSonraKimlik(h, f.gidisKimligi) }); throw h; });
      yaz({ ...f, gidisYazildi: true });
      if ((c.tasinamayan ?? 0) > 0) bildirim.bildir('hata', tasinamayanUyarisi(e.no, c.tasinamayan!));
    }
    if (n.saglam + n.hurda === 0) return;
    try {
      const uygun = hizmetSatirlari(a.id);
      // 4560 D3 (tur 2 a): açık hizmet satırı yoksa dönüş siparişsiz yazılır; bağ Mal kabul'de "Sipariş bağı bekleyen" listesinden kurulur.
      const hizmet = uygun.length === 1 ? uygun[0] : uygun.find((x) => String(x.id) === f.hizmet);
      if (hizmet === undefined && uygun.length > 0) throw new Error('Hizmet sipariş satırını seçin.');
      const is = (await api.get<FasonIsleriCevabi>(`/stok/fason-isleri?isEmriId=${String(a.id)}`)).isler.find((x) => x.isEmriId === a.id);
      if (is === undefined) throw new Error('Fason işi firmada görünmüyor; dönüş yazılamadı.');
      const govde: MalKabulGovdesi = {
        tur: 'satin_alma',
        satirlar: [{
          malzemeId: is.donenKart.malzemeId, miktar: String(n.saglam), parti: null, ...(hizmet === undefined ? {} : { siparisSatirId: hizmet.id }),
          fasonIsi: { isEmriId: a.id, ...(n.hurda > 0 ? { hasarAdet: n.hurda } : {}) }, ambalaj: null,
        }],
        ...(onaylanan?.asimOnayi ? { asimOnayi: onaylanan.asimOnayi } : {}),
      };
      const kabul = await tekrarKorumaliGonder((d) => api.post<MalKabulCevabi>('/stok/mal-kabul', onaylanan?.fazlalar === undefined ? govde : fasonFazlasiniOnayla(govde, onaylanan.fazlalar), d), { istekKimligi: f.donusKimligi })
        .catch((h: unknown) => { yaz({ ...f, donusOnayi: yenidenDenenebilirMi(h) ? onaylanan : undefined }); throw h; });
      for (const u of kabul.uyarilar ?? []) bildirim.bildir('uyari', `${e.no}: ${u}`);
      const fazla = fasonFazlasiSonucu(kabul.fasonFazlalari);
      if (fazla !== null) bildirim.bildir('bilgi', fazla);
      if (hizmet === undefined) bildirim.bildir('bilgi', `${e.no}: dönüş yazıldı; hizmet sipariş bağı bekliyor (Mal kabul).`);
    } catch (h) {
      if (!f.gidisYazildi || n.giden === 0) throw h;
      throw new Error(`Gidiş yazıldı, dönüş yazılmadı: ${hataIletisi(h, 'dönüş yazılamadı.')}`, { cause: h });
    }
  };
  const kaydet = async (onayli?: string, donus?: { anahtar: string; onay: DonusOnayi }) => {
    if (hataSayisi > 0) { bildirim.bildir('hata', `${String(hataSayisi)} hücre eksik; işaretli hücreleri doldurun.`); return; }
    duzen.kapat();
    setKaydediliyor(true);
    let yazilan = 0;
    let duzeltilen = 0;
    let fasonlar = 0;
    try {
      for (const t of taslaklar) {
        const z = t.duzelt;
        if (fasonSatiri(t)) {
          const verilen = t.anahtar === donus?.anahtar ? donus.onay : t.fason?.donusOnayi;
          try {
            await fasonYaz(t, t.anahtar === onayli, verilen);
            fasonlar += 1;
            setTaslaklar((l) => l.filter((x) => x.anahtar !== t.anahtar));
          } catch (h) {
            const ileti = h instanceof ApiHatasi || h instanceof AgHatasi || !(h instanceof Error) ? hataIletisi(h, 'Fason satırı yazılamadı.') : h.message;
            const engeller = elleEngelleri(h);
            const neden = h instanceof Error && h.cause !== undefined ? h.cause : h;
            const asimlar = kabulAsimiBilgisi(neden);
            const kalemler = fasonFazlasiBilgisi(neden);
            setTaslaklar((l) => l.map((x) => (x.anahtar === t.anahtar ? { ...x, sunucu: ileti, engeller } : x)));
            if (asimlar !== null) setKabulAsimi({ anahtar: t.anahtar, asimlar, verilen });
            else if (kalemler !== null) setDonusSorusu({ anahtar: t.anahtar, kalemler, verilen });
            else bildirim.bildir(engeller === null ? 'hata' : 'bilgi', ileti);
            break;
          }
          continue;
        }
        // 4394 D3: dış kontrol satırı kaydedilmez (komut 409 verirdi); kararı Kalite Merkezi'nde girilir.
        if (sayilmaz(t)) continue;
        const g = z === undefined ? taslakGovdesi(t.d, new Date()) : null;
        const dg = z === undefined ? null : duzeltmeGovdesi(z.sayimId, t.d[z.tur], t.d.aciklama, z.etkin);
        if (g === null && dg === null) continue;
        try {
          const c = await elleKomutGonder(z !== undefined && dg !== null
            ? { tur: 'duzeltme', emirId: z.emirId, govde: dg }
            : { tur: 'hareket', emirId: g!.emirId, govde: t.anahtar === onayli ? { ...g!.govde, engelOnayi: true } : g!.govde }, t.kimlik);
          if (z === undefined) yazilan += 1; else duzeltilen += 1;
          setTaslaklar((l) => l.filter((x) => x.anahtar !== t.anahtar));
          if (c.uyari !== null) bildirim.bildir('bilgi', c.uyari);
        } catch (h) {
          const ileti = hataIletisi(h, z === undefined ? 'Üretim girişi yazılamadı.' : 'Düzeltme yazılamadı.');
          const engeller = z === undefined ? elleEngelleri(h) : null;
          setTaslaklar((l) => l.map((x) => (x.anahtar === t.anahtar ? { ...x, sunucu: ileti, engeller, kimlik: hatadanSonraKimlik(h, x.kimlik) } : x)));
          bildirim.bildir(engeller === null ? 'hata' : 'bilgi', ileti);
          break;
        }
      }
    } finally {
      setKaydediliyor(false);
      if (yazilan + duzeltilen + fasonlar > 0) {
        const parcalar = [
          yazilan > 0 ? `${String(yazilan)} üretim girişi` : null, duzeltilen > 0 ? `${String(duzeltilen)} düzeltme` : null, fasonlar > 0 ? `${String(fasonlar)} fason satırı` : null,
        ];
        bildirim.bildir('tamam', `${parcalar.filter((x) => x !== null).join(' ve ')} yazıldı.`);
        await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      }
    }
  };
  const girisKipi = telefon && taslaklar.length > 0;

  // Aşama çipleri: satırı olan aşamalar ve seçili aşama; sorunlu sayısı varsa çip onu gösterir.
  const cipler = veri && (
    <div className="tc-tablo-cipler tc-emir-durum-cipleri tc-ua-cipler" role="group" aria-label="Aşamaya göre süz">
      <Dugme aria-pressed={asama === ''} onClick={() => { ilkSayfa(setAsama)(''); }}>Tüm aşamalar {toplam}</Dugme>
      {URETIM_AKISI_ASAMALARI.filter((a) => veri.asamalar[a].toplam > 0 || a === asama).map((a) => {
        const { toplam: n, sorunlu: h } = veri.asamalar[a];
        return (
          <Dugme key={a} aria-pressed={asama === a} simge={h > 0 ? 'alert' : undefined} data-sorunlu={h > 0 ? '' : undefined}
            aria-label={h > 0 ? `${URETIM_AKISI_ASAMA_ADLARI[a]} ${n}, ${h} sorunlu` : undefined}
            onClick={() => { ilkSayfa(setAsama)(a); }}>
            {URETIM_AKISI_ASAMA_ADLARI[a]} {h > 0 ? `${h} / ${n}` : n}
          </Dugme>
        );
      })}
    </div>
  );
  const satirlar = veri === undefined ? [] : emreGore ? emreGoreSirala(veri.satirlar) : veri.satirlar;
  // Düzeltme taslağı asıl satırın yerinde durur (satırda yerinde düzeltme, kart 4248 madde 1); yeni girişler en üstte.
  const duzeltmeTaslagi = (id: string) => taslaklar.find((t) => t.duzelt?.asil.id === id);
  const yeniTaslaklar = taslakSatirlari.filter((_, i) => taslaklar[i]?.duzelt === undefined);
  const gosterilen = girisKipi ? taslakSatirlari : [...yeniTaslaklar, ...satirlar.map((k) => { const t = duzeltmeTaslagi(k.id); return t === undefined ? k : taslakSatiri(t); })];
  // Toplamlar listelenen satırlardandır (süzgeç ve sayfa); başlıktaki kayıt sayısı ortak sayının yerine kendi rozetindedir.
  const grup: TabloGrubu<UretimAkisiSatiri> | undefined = !emreGore || girisKipi ? undefined : {
    // Yeni giriş taslağı grupsuz en üstte; düzeltme taslağı asıl satırının grubunda kalır.
    yol: (s) => (s.id.startsWith(TASLAK_ONEKI) && taslakBul(s.id)?.duzelt === undefined ? [] : grupYolu(s)),
    // 4394: "+" yalnız girilebilir emirde (emir başlığı: emir seçili taslak) ve girilebilir adımda (operasyon başlığı: emir ve adım seçili).
    // Bitmiş emirde ya da bitmiş adımda çıkmaz: seçeneklerde olmayan taslak açılmasın.
    on: (yol, l) => {
      const ilk = l[0];
      if (!girebilir || ilk?.emir == null || emirBul(String(ilk.emir.id)) === undefined) return null;
      const emir = String(ilk.emir.id);
      if (yol.length === 1) return <Dugme simge="plus" aria-label={`${yol[0]} üretim ekle`} onClick={(o) => { o.stopPropagation(); ekle({ emir }); }} />;
      if (yol.length !== 2 || ilk.adim === null || adimBul(emir, String(ilk.adim.id)) === undefined) return null;
      const adim = String(ilk.adim.id);
      return <Dugme simge="plus" aria-label={`${yol[0]} ${yol[1]} üretim ekle`} onClick={(o) => { o.stopPropagation(); ekle({ emir, adim }); }} />;
    },
    baslik: (yol) => {
      const t = grupToplami(satirlar, yol);
      const kayit = <Rozet ton="pasif">{t.kayit} kayıt</Rozet>;
      if (yol.length === 1) {
        const parca = satirlar.find((s) => s.emir?.no === yol[0] && s.parca !== null)?.parca;
        return (
          <span className="tc-ua-grup">
            <strong>{yol[0]}</strong>{parca ? <span>{parca.ad}</span> : null}
            <span className="tc-ua-grup-toplam" title={t.biten === null ? 'Biten: listede son operasyonun sağlam kaydı yok' : 'Biten: listede son operasyonun sağlamı'}>
              Biten {t.biten ?? YOK} · Hurda {t.hurda}
            </span>
            {kayit}
          </span>
        );
      }
      return <span className="tc-ua-grup">{yol[1]}<span className="tc-ua-grup-toplam">Sağlam {t.saglam} · Hurda {t.hurda}</span>{kayit}</span>;
    },
  };
  const durdur = (o: { stopPropagation: () => void }) => { o.stopPropagation(); };
  const taslakVar = taslaklar.length > 0;
  // Düzeltilebilen sayım satırında Düzelt satırın kendisindedir: geniş ekranda adedin yanında, telefonda kartın ayrıntı satırında
  // (kartta adet sütunu yok). Basınca satır o yerde düzeltme taslağına döner.
  const duzeltDugmesi = (r: UretimAkisiSatiri) => {
    const aday = taslakBul(r.id) === undefined && duzeltmeTaslagi(r.id) === undefined ? duzeltmeAdayi(r, sayimDuzeltebilir) : null;
    if (aday === null) return null;
    // 4401: Nötrle ve öteki düzeltmeler Düzelt'in yanındaki menüdedir; satıra tık (ayrıntı) menüye geçmez.
    return (
      <span className="tc-ua-duzelt-eylem" onClick={durdur} onKeyDown={durdur}>
        <Dugme simge="edit" aria-label={`Düzelt: ${zamanMetni(r.zaman) ?? ''} ${aday.tur === 'saglam' ? 'Sağlam' : 'Hurda'}`} title="Düzelt" disabled={kaydediliyor}
          onClick={(o) => { o.stopPropagation(); void duzeltmeAc(r); }}>Düzelt</Dugme>
        <UretimAkisiKayitDuzelt satir={r} sayimId={aday.sayimId} tur={aday.tur} />
      </span>
    );
  };
  const duzeltSutunu = telefon ? 'neden' : null;
  // Yer hücresi taslakta seçilmez (taslağın adımı henüz yazılmadı).
  // 4500: Malzeme/Stok satırının düzeltmesi Nereye'nin yanındaki Düzelt menüsündedir (karar a, A pencere).
  const yerHucresi = (yon: 'nereden' | 'nereye') => (r: UretimAkisiSatiri): ReactNode => {
    if (taslakBul(r.id) !== undefined) return yerYazisi(r[yon]);
    const d = r.stokDuzelt;
    if (d !== undefined && yon === 'nereye') {
      return <span className="tc-ua-stok-yer"><span>{ya(yerYazisi(r.nereye))}</span><StokDuzeltMenusu satir={r} d={d} /></span>;
    }
    return <UretimAkisiYerHucresi satir={r} yon={yon} yetki={yerYetkisi} />;
  };
  const stokSutunlari: readonly Sutun<UretimAkisiSatiri>[] = [
    { anahtar: 'giren', kartta: true, baslik: 'Giren', csv: girenMetni, hucre: girenMetni },
    { anahtar: 'nereden', kartta: true, baslik: 'Nereden', csv: (r) => yerYazisi(r.nereden), hucre: yerHucresi('nereden') },
    { anahtar: 'cikan', kartta: true, baslik: 'Çıkan', hizala: 'sag', mono: true, kirilmaz: true, csv: (r) => r.cikan, hucre: cikanMetni },
    { anahtar: 'nereye', kartta: true, baslik: 'Nereye', csv: (r) => yerYazisi(r.nereye), hucre: yerHucresi('nereye') },
  ];
  // 4276-3: başlık menüsündeki süzgeç yalnız sunucunun süzdüğü sütunlarda çıkar.
  const akisSutunlari = SUTUNLAR.flatMap((x) => (x.anahtar === 'adim' ? [x, ...stokSutunlari] : [x]))
    .map((x) => (SUZULEN.has(x.anahtar) ? x : { ...x, suzgecsiz: true }));
  const tabanSutunlari: readonly Sutun<UretimAkisiSatiri>[] = !girebilir ? akisSutunlari : akisSutunlari.map((x): Sutun<UretimAkisiSatiri> => {
    if (x.anahtar === duzeltSutunu) {
      // Telefon kartında adet sütunu yok: düzeltilecek adet Düzelt'in yanında görünür.
      return { ...x, hucre: (r) => {
        const d = duzeltDugmesi(r);
        const aday = d === null ? null : duzeltmeAdayi(r, sayimDuzeltebilir);
        if (aday === null) return x.hucre(r);
        return (
          <span className="tc-ua-duzelt-kart">
            {r.neden !== null && <span>{r.neden}</span>}
            <span className="tc-ua-duzelt"><span>{aday.tur === 'saglam' ? 'Sağlam' : 'Hurda'} {ya(r[aday.tur])}</span>{d}</span>
          </span>
        );
      } };
    }
    if (duzeltSutunu !== null || (x.anahtar !== 'saglam' && x.anahtar !== 'hurda')) return x;
    return { ...x, hucre: (r) => {
      const d = duzeltmeAdayi(r, sayimDuzeltebilir)?.tur === x.anahtar ? duzeltDugmesi(r) : null;
      return d === null ? x.hucre(r) : <span className="tc-ua-duzelt">{x.hucre(r)}{d}</span>;
    } };
  });
  // Taslak varken giriş sütunları Sonuç'tan hemen sonra gelir: geniş ekranda yazılacak hücreler kaydırmadan görünür (Arayüz bakışı).
  const sutunSirasi = !taslakVar ? tabanSutunlari : [
    // 4394: geniş ekranda Zaman giriş sütunlarından sonra: taslağın Zaman'ı yalnız "Yeni" rozeti, 1280'de Sağlam ve Hurda kaydırmadan
    // görünsün. Telefonda kartın başı Zaman'dır (düzeltmede düzeltilen kaydın kimliği), yerinde kalır.
    ...tabanSutunlari.filter((x) => x.anahtar === 'durum' || (telefon && x.anahtar === 'zaman')),
    ...duzenSutunlari.flatMap((d) => tabanSutunlari.filter((x) => x.anahtar === d.anahtar)),
    ...tabanSutunlari.filter((x) => x.anahtar !== 'durum' && !(telefon && x.anahtar === 'zaman') && !duzenSutunlari.some((d) => d.anahtar === x.anahtar)),
  ];
  const sutunlar: readonly Sutun<UretimAkisiSatiri>[] = !taslakVar ? tabanSutunlari : sutunSirasi.map((x): Sutun<UretimAkisiSatiri> => {
    if (x.anahtar === 'zaman') {
      return { ...x, hucre: (r) => {
        const t = taslakBul(r.id);
        if (t === undefined) return x.hucre(r);
        if (t.duzelt === undefined) return <Rozet ton="bilgi">Yeni</Rozet>;
        // Düzeltilen kaydın kimliği taslakta kalır: zamanı ve düzeltmeden önceki adet (Arayüz bakışı).
        return (
          <span className="tc-ua-duzelt-kimlik">
            <Rozet ton="bilgi">Düzelt</Rozet>
            <small>{zamanMetni(t.duzelt.asil.zaman)} · eski {t.duzelt.tur === 'saglam' ? 'sağlam' : 'hurda'} {t.duzelt.etkin}</small>
          </span>
        );
      } };
    }
    if (x.anahtar === 'durum') {
      return { ...x, hucre: (r) => {
        const t = taslakBul(r.id);
        if (t === undefined) return x.hucre(r);
        if (t.sunucu === null) return <Rozet ton="pasif">Taslak</Rozet>;
        if (t.engeller) {
          return (
            <span className="tc-ua-taslak-ret tc-ua-taslak-onay">
              <Rozet ton="uyari">Onay bekliyor</Rozet>
              <ul aria-label="Uyarıyla geçilecek engeller">
                {t.engeller.map((e) => <li key={`${e.kod}-${e.metin}`}><b>{ELLE_ENGEL_ADI[e.kod]}</b> {e.metin}</li>)}
              </ul>
              <Dugme tur="birincil" simge="check" disabled={kaydediliyor} onClick={() => { void kaydet(t.anahtar); }}>Onaylayıp yaz</Dugme>
            </span>
          );
        }
        return <span className="tc-ua-taslak-ret"><Rozet ton="hata">Yazılmadı</Rozet><small>{t.sunucu}</small></span>;
      } };
    }
    const d = duzenSutunlari.find((y) => y.anahtar === x.anahtar);
    if (d === undefined) return x;
    // 4394 D3: Adım hücresi fason/dış kontrol satırında ipucu ve düğme taşır; kartta etiketin altında tam satır (dar ekranda sıkışmaz).
    return { ...x, bossaGizle: false, kartta: girisKipi ? true : x.kartta, kartTamSatir: x.anahtar === 'adim' ? true : x.kartTamSatir, hucre: (r) => {
      const t = taslakBul(r.id);
      if (t === undefined) return x.hucre(r);
      if (t.duzelt !== undefined) {
        // Düzeltme taslağı: türündeki adet ve Neden sütununda düzeltme nedeni yazılır, öteki hücreler asıl satırınki.
        const yazilir = d.anahtar === t.duzelt.tur ? d : d.anahtar === 'neden' ? aciklamaSutunu : null;
        if (yazilir === null) return x.hucre(r);
        const hucre = duzen.hucre(r, yazilir, { hata: hatalar(t)[yazilir.anahtar as GirisAlani] });
        return (
          <span className="tc-ua-hucre" onClick={durdur} onKeyDown={durdur}>
            {yazilir === d ? <span className="tc-ua-duzelt"><span className="tc-ua-eski" aria-label={`eski ${String(t.duzelt.etkin)}`}>{t.duzelt.etkin} →</span>{hucre}</span> : hucre}
          </span>
        );
      }
      const satirSutunu = d.anahtar === 'adim' ? { ...d, secenekler: adimSecenekleri(t.d.emir) }
        : d.anahtar === 'makine' ? { ...d, secenekler: makineSecenekleri(t.d.emir, t.d.adim) }
          : d.anahtar === 'ureten' ? { ...d, secenekler: uretenSecenekleri(t.d.emir, t.d.adim) } : d;
      const e = d.anahtar === 'adim' && t.duzelt === undefined ? emirBul(t.d.emir) : undefined;
      const is = e === undefined ? null : <UretimAkisiAdimIsi emirId={e.id} emirNo={e.no} a={adimBul(t.d.emir, t.d.adim)} />;
      // 4560: işin birden çok açık hizmet sipariş satırı varsa dönüşün satırı burada seçilir; tekse kendiliğinden, yoksa dönüş bağ bekler (D3).
      const uygun = d.anahtar === 'adim' && fasonSatiri(t) ? hizmetSatirlari(adimBul(t.d.emir, t.d.adim)?.id) : [];
      const hizmetSecimi = uygun.length < 2 ? null : (
        <Secim etiket="Dönüşün hizmet sipariş satırı" value={t.fason?.hizmet ?? ''} bosSecenek="Seçin" hata={hizmetEksik(t) ? 'Hizmet sipariş satırını seçin' : undefined}
          secenekler={uygun.map((x) => ({ deger: String(x.id), baslik: `${x.siparisNo} · ${x.tedarikciAdi} · kalan ${x.kalanMiktar} ${x.birim}` }))}
          onChange={(o) => { const v = o.target.value; setTaslaklar((l) => l.map((y) => (y.anahtar === t.anahtar ? { ...y, fason: { ...(y.fason ?? yeniFasonDurumu()), hizmet: v } } : y))); }} />
      );
      const fasonFirma = d.anahtar === 'adim' && fasonSatiri(t) ? adimBul(t.d.emir, t.d.adim)?.fasonFirma ?? null : null;
      const firmaAlani = fasonFirma === null ? null : (
        <FasonFirmaAlani f={fasonFirma} secim={t.fason?.firma} yazabilir={firmaSecebilir} hata={firmaEksik(t) ?? undefined}
          sec={(x) => { setTaslaklar((l) => l.map((y) => (y.anahtar === t.anahtar ? { ...y, fason: { ...(y.fason ?? yeniFasonDurumu()), firma: x } } : y))); }} />
      );
      return <span className="tc-ua-hucre" data-sutun={d.anahtar} onClick={durdur} onKeyDown={durdur}>{duzen.hucre(r, satirSutunu, { hata: hatalar(t)[d.anahtar as GirisAlani] })}{is}{firmaAlani}{hizmetSecimi}</span>;
    } };
  });
  // 4394 (kart "b": adetler tablo sütunu): taslak varken Adım'dan sonra Kalan (yazılacak Sağlam'ın sınırı), Hurda'dan sonra Sipariş adedi ve
  // Emir adedi. Yazılmış ve düzeltme satırında boştur (akış satırı adet taşımaz).
  const taslakAdetleri = (r: UretimAkisiSatiri): { e: ElleEmri | undefined; a: ElleAdimi | undefined } | null => {
    const t = taslakBul(r.id);
    if (t === undefined || t.duzelt !== undefined) return null;
    return { e: emirBul(t.d.emir), a: adimBul(t.d.emir, t.d.adim) };
  };
  // 4394: Kalan, Sipariş adedi ve Emir adedi taslağın yerel sütunlarıdır; sunucu süzgeci yok (süzgeç simgesi de yok).
  const siparisSutunu: Sutun<UretimAkisiSatiri> = {
    anahtar: 'siparisAdedi', baslik: 'Sipariş adedi', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, suzgecsiz: true,
    hucre: (r) => {
      const e = taslakAdetleri(r)?.e;
      if (e === undefined) return null;
      if (e.siparis === null) return <span className="tc-ua-ipucu-hucre">Siparişsiz</span>;
      return <span title={`Sipariş ${e.siparis.no} / satır ${String(e.siparis.satirNo)}`}>{sayiYaz(Number(e.siparis.adet))}</span>;
    },
  };
  const emirAdediSutunu: Sutun<UretimAkisiSatiri> = {
    anahtar: 'emirAdedi', baslik: 'Emir adedi', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, suzgecsiz: true,
    hucre: (r) => taslakAdetleri(r)?.e?.adet ?? null,
  };
  const kalanSutunu: Sutun<UretimAkisiSatiri> = {
    anahtar: 'kalan', baslik: 'Kalan', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, suzgecsiz: true,
    hucre: (r) => {
      const k = adimKalani(taslakAdetleri(r)?.a);
      if (k === null) return null;
      if (k.giren === 0) return <span className="tc-ua-ipucu-hucre" data-bos="">Önceki adım parça vermedi</span>;
      return <span title={`Giren ${String(k.giren)} · girilen ${String(k.girilen)}`}>{k.kalan}</span>;
    },
  };
  // 4560: fason taslağı varken Kalan'dan sonra Giden (yalnız fason satırında yazılır).
  const gidenDuzen = duzenSutunlari.find((d) => d.anahtar === 'giden')!;
  const gidenSutunu: Sutun<UretimAkisiSatiri> = {
    anahtar: 'giden', baslik: 'Giden', hizala: 'sag', mono: true, kirilmaz: true, kartta: true, suzgecsiz: true,
    hucre: (r) => {
      const t = taslakBul(r.id);
      if (!fasonSatiri(t)) return null;
      return <span className="tc-ua-hucre" data-sutun="giden" onClick={durdur} onKeyDown={durdur}>{duzen.hucre(r, gidenDuzen, { hata: hatalar(t!).giden })}</span>;
    },
  };
  const adetliSutunlar: readonly Sutun<UretimAkisiSatiri>[] = !taslakVar ? sutunlar : sutunlar.flatMap((x) =>
    (x.anahtar === 'adim' ? (fasonVar ? [x, kalanSutunu, gidenSutunu] : [x, kalanSutunu]) : x.anahtar === 'hurda' ? [x, siparisSutunu, emirAdediSutunu] : [x]));
  const girisDugmeleri = !girebilir ? null : !taslakVar
    ? <Dugme tur="birincil" simge="plus" onClick={() => { ekle(); }}>Üretim ekle</Dugme>
    : (
      <div className="tc-ua-taslak">
        <small role="status">{taslaklar.length} taslak{hataSayisi > 0 ? ` · ${String(hataSayisi)} eksik` : ''}</small>
        <Dugme simge="plus" aria-label="Bir satır daha" disabled={kaydediliyor} onClick={() => { ekle(); }} />
        <Dugme simge="x" disabled={kaydediliyor} onClick={vazgec}>Vazgeç</Dugme>
        <span className="tc-ua-kir" aria-hidden="true" />
        <Dugme tur="birincil" simge="check" disabled={kaydediliyor || kaydedilecek === 0} onClick={() => { void kaydet(); }}>Kaydet ({kaydedilecek})</Dugme>
      </div>
    );
  // 4276-3: CSV ekrandaki süzgeçle bütün eşleşen satırları sunucudan alır (yalnız bu sayfa değil); çok kayıtta sunucu "daraltın" der.
  const [csvAliniyor, setCsvAliniyor] = useState(false);
  const csvIndirTumu = async () => {
    setCsvAliniyor(true);
    try {
      const c = await api.get<UretimAkisiCsvCevabi>(`/akis/uretim-akisi/csv?${q.toString()}`);
      const { basliklar, satirlar: veri } = tabloCsvSatirlari(tabanSutunlari, emreGore ? emreGoreSirala(c.satirlar) : c.satirlar);
      csvIndir('uretim-akisi', basliklar, veri);
    } catch (h) {
      bildirim.bildir('hata', hataIletisi(h, 'CSV alınamadı.'));
    } finally {
      setCsvAliniyor(false);
    }
  };
  const csvDugmesi = girisKipi ? null : (
    <Dugme simge="download" disabled={csvAliniyor || (veri?.toplam ?? 0) === 0} onClick={() => { void csvIndirTumu(); }}>
      {csvAliniyor ? 'CSV hazırlanıyor' : 'CSV'}
    </Dugme>
  );
  const gorunumler = (
    <div className="tc-tablo-cipler tc-ua-gorunum" role="group" aria-label="Görünüm">
      <Dugme aria-pressed={!emreGore} simge="clock" onClick={() => { setEmreGore(false); }}>Saat sırası</Dugme>
      <Dugme aria-pressed={emreGore} simge="layers" onClick={() => { setEmreGore(true); }}>Emre göre</Dugme>
    </div>
  );
  const suzgecler = (
    <div className="tc-ua-suzgec">
      <Secim etiket="Zaman" value={aralik} secenekler={ARALIKLAR} onChange={(o) => { ilkSayfa(setAralik)(o.target.value as UretimAkisiAraligi); }} />
      {aralik === 'ozel' && (
        <>
          <Girdi etiket="Başlangıç" type="date" value={gunler.bas} max={gunler.bit || undefined}
            onChange={(o) => { ilkSayfa(setGunler)({ ...gunler, bas: o.target.value }); }} />
          <Girdi etiket="Bitiş" type="date" value={gunler.bit} min={gunler.bas || undefined} hata={gunHatasi ?? undefined}
            onChange={(o) => { ilkSayfa(setGunler)({ ...gunler, bit: o.target.value }); }} />
        </>
      )}
      <Secim etiket="Kaynak" value={kaynak} bosSecenek="Tümü" secenekler={(Object.keys(KAYNAK) as UretimAkisiKaynagi[]).map((k) => ({ deger: k, baslik: KAYNAK[k].ad }))}
        onChange={(o) => { ilkSayfa(setKaynak)(o.target.value as UretimAkisiKaynagi | ''); }} />
      <IsaretKutusu etiket={`Yalnız sorunlu${veri ? ` (${sorunluToplam})` : ''}`} checked={yalnizSorunlu} onChange={(o) => { ilkSayfa(setYalnizSorunlu)(o.target.checked); }} />
      {gorunumler}
    </div>
  );

  return (
    <>
      {/* Ters aralıkta sorgu gitmez: "Yükleniyor" yazısı görünmez ama yeri kalır (süzgeçler kaymaz). */}
      {/* 4394: telefonda giriş kipinde yalnız taslak kartları; süzgeçler listeyle birlikte gizlenir, ilk kart yukarı gelir. */}
      {!girisKipi && <div className={gunHatasi === null ? 'tc-ua-yenile' : 'tc-ua-yenile tc-ua-gizli'}><Yenile sorgu={sorgu} ad="Üretim akışı" /></div>}
      {!girisKipi && suzgecler}
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && !veri && <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Üretim akışı alınamadı.')} yenile={() => { void sorgu.refetch(); }} />}
      {veri && (
        <>
          {veri.toplamSinirli === true && (
            <p className="tc-ua-not" role="status">
              {`En az ${(veri.toplam ?? 0).toLocaleString('tr-TR')} kayıt var; sayım burada durdu, en yeniler listeleniyor. Aralığı ya da süzgeci daraltın.`}
            </p>
          )}
          {emreGore && <p className="tc-ua-not">Toplamlar listelenen kayıtlardan; süzgeç ve sayfa değişince değişir.</p>}
          {taslakVar && <p className="tc-ua-not tc-ua-taslak-not" role="note">Giriş adımı başlatır; adım giren adede ulaşınca biter. Saat boşsa giriş bugüne, yalnız tarih yazılırsa o günün sonuna yazılır. Adetler sonradan satırın Düzelt'iyle düzeltilir.</p>}
          <div className="tc-ua-liste" data-taslak={taslakVar ? "" : undefined}>
            <Tablo etiket="Üretim akışı" kip="kayit" sutunlar={adetliSutunlar} satirlar={gosterilen} satirAnahtari={(s) => s.id} grup={grup}
              serit={(s) => (taslakBul(s.id) ? (taslakBul(s.id)?.engeller ? 'uyari' : taslakBul(s.id)?.sunucu ? 'hata' : 'bilgi') : sorunlu(s) ? 'hata' : s.sonuc === 'bekliyor' || s.sonuc === 'engel_asildi' ? 'uyari' : null)}
              izgara={{ anahtar: IZGARA, suzgec: girisKipi ? undefined : { degerler: sutunSuzgeci, degistir: (k, d) => { setSutunSuzgeci((o) => ({ ...o, [k]: d })); } } }} arac={{
                sol: girisKipi ? null : cipler, sag: <>{csvDugmesi}{girisDugmeleri}</>, gorunum: { anahtar: IZGARA },
                arama: girisKipi ? undefined : { deger: arama, degistir: setArama, etiket: 'Akışta ara', yerTutucu: 'Emir, parça, kişi, makine, istasyon' },
              }}
              satirSec={(s) => { if (taslakBul(s.id) === undefined) setSecili(s); }} bosMesaj={yalnizSorunlu ? 'Bu aralıkta sorunlu kayıt yok' : 'Bu aralıkta kayıt yok'} mesgul={sorgu.isPlaceholderData}
              sayfalama={girisKipi ? undefined : { sayfa: veri.sayfa, sayfaBoyu: veri.sayfaBoyu, toplam: veri.toplam ?? 0, degistir: setSayfa, etiket: 'Üretim akışı sayfaları' }} />
          </div>
        </>
      )}
      <Pencere acik={secili !== null} kapat={() => { setSecili(null); }} baslik={secili === null ? 'Kayıt' : `${secili.islem}${secili.emir ? ` · ${secili.emir.no}` : ''}`} tur="yan">
        {secili !== null && <Ayrinti s={secili} />}
      </Pencere>
      <KabulAsimiPenceresi asimlar={kabulAsimi?.asimlar ?? null} yazilan={taslaklar.find((t) => t.anahtar === kabulAsimi?.anahtar)?.fason?.gidisYazildi ? 'Gidiş yazıldı.' : undefined} yukleniyor={kaydediliyor} vazgec={() => { setKabulAsimi(null); }}
        onayla={(asimOnayi) => { if (kabulAsimi === null) return; setKabulAsimi(null); void kaydet(undefined, { anahtar: kabulAsimi.anahtar, onay: { ...kabulAsimi.verilen, asimOnayi } }); }} />
      <FasonFazlasiPenceresi kalemler={donusSorusu?.kalemler ?? null} yazilan={taslaklar.find((t) => t.anahtar === donusSorusu?.anahtar)?.fason?.gidisYazildi ? 'Gidiş yazıldı.' : undefined} yukleniyor={kaydediliyor} vazgec={() => { setDonusSorusu(null); }}
        onayla={() => { if (donusSorusu === null) return; setDonusSorusu(null); void kaydet(undefined, { anahtar: donusSorusu.anahtar, onay: { ...donusSorusu.verilen, fazlalar: donusSorusu.kalemler } }); }} />
    </>
  );
}
