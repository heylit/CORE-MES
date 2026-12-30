import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { KAPANIS_ADLARI, kapanisYazisi } from '#paylasilan/siparis-kapanisi.ts';
import { fazlaMetni } from '#paylasilan/fazla-miktari.ts';
import type { SiparisLogoOzeti } from '#paylasilan/sozlesme/logo.ts';
import type { KayitKaynagi, LogoBekleyenHali, LogoEksigi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { BilgiListesi, type BilgiSatiri, Dugme, DurumKutusu, KaynakSuzgeci, Pencere, kayitIziSutunu, KilitliSutunNotu, onaylayanSutunu, kaynakMi, kaynakSutunu, LOGO_DURUM_ADI, LOGO_DURUM_TONU, Rozet, SayfaBasligi, Simge, Tablo, YETKI_ADI, type RozetTonu, type SiraDegeri, type Sutun, type TabloGrupSecenegi } from '../../../ortak/arayuz/index.ts';
import type { TopluEylem } from '../../../ortak/arayuz/Tablo.tsx';
import { useAdresAramasi } from '../../../ortak/veri/adres-aramasi.ts';
import type { Siralama } from '../../../ortak/veri/liste-durumu.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import {
  BEKLEYEN_HALI, EksikDugmesi, LogoAynaTablosu, LogoBelgePenceresi, LogoSenkronDugmesi, SiparisinLogoEksikleri, TopluMalzemePenceresi, eksikHucreMetni, eksikOzeti, logoPenceresiIpucu, logodaKalanSatir, useLogoBekleyenleri,
} from '../../logo/disari.ts';
import { LogoSiparisBelgesi } from './LogoSiparisBelgesi.tsx';
import {
  logoAranan, logoBelgeNo, logoBelgesininEmri, logoCsv, logoFirmaAdi, logoHucresi, logoKalemSatirlari, logoSatiri, logoSatiriMi, logoSiraDegeri, logoSuzgecMetni, useLogoDegisinceYenile, type LogoSatiri,
} from './logo-satiri.tsx';
import { GRUP_LOGO_NOTU, siparisGrubuNedeni } from '../merkez/siparis-grubu.ts';
import { faturaOzeti, iptalFaturaOzeti, irsaliyeOzeti, logoOzetleriniOku, type LogoOzetiOkumasi } from '../merkez/logo-ozeti.ts';
import { siparisAc, toast } from '../merkez/ui.ts';
import { CizimSayisi } from './KalemOzeti.tsx';
import { IadeBekliyor, iadeBekleyenMetni, KalemFazlasi, SiparisFazlasi } from './SiparisFazlasi.tsx';
import { siparisKalemBilgileri, type KalemBilgisi } from './SatirAyrintisi.tsx';
import { KapanisRozeti } from './KapanisRozeti.tsx';
import { SiparisGrubuKarti } from './SiparisGrubuKarti.tsx';
import { dayDiff, fiyatKilitli, fmtDate, money, nfx, norm, todayStr } from '../merkez/util.ts';
import { islemSutunu } from './islem-sutunu.tsx';
import { saSirala, useSaIzgara } from './izgara.tsx';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { S, backend, settings, yenile } from '../merkez/store.ts';
import { awardOrders, iadeliBekleme, orderDue, siparisBitti, siparisListesi, siparisEtiketi, type SiparisSatiri } from '../merkez/calc.ts';
import { siparisEmriAyari, siparisEmriGirdisi, siparisEmriHTML } from '../merkez/siparis-emri.ts';
import { BelgeEpostasiPenceresi, useBelgeEpostasiAcik, type BelgeEpostasiIstegi } from './BelgeEpostasiPenceresi.tsx';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import { bosBantAyarlari, type HazirBelge } from '../merkez/belge-pdf.ts';
import { YeniSiparisPenceresi } from './YeniSiparisPenceresi.tsx';
import { onaysizDurumAdi, onaysizMetni } from '../merkez/onaysiz-tedarikci.ts';
import { siparisVerAc } from '../merkez/siparis-penceresi.ts';
import { kayitsizFirmaAc } from '../merkez/kayitsiz-firma-kopru.ts';
import { SiparisDegerlendirPenceresi } from './SiparisDegerlendirPenceresi.tsx';
import './siparis-grubu.css';
import { emirIptaliMetni } from '../talep/EmirIptali.tsx';
import { SEBEP_SIMGESI, SIPARIS_SEBEBI_ADI } from '../talep/TalepListesi.tsx';

// Siparişler (2430): tedarikçiye verilen her sipariş bir satır; satıra basınca siparişin kendi sayfası açılır (4453), geri tuşu buraya döner.
// Veri merkezin açılış verisidir (ayrı uç yok); tanımlar iş kutusuyla aynı (2425).
type Bolum = 'onaylandi' | 'degerlendirme' | 'acik' | 'geciken' | 'logo-fark' | 'hafta' | 'fasonda' | 'fazla' | 'tamam' | 'hepsi' | LogoBolumu;
// 4763: Logo'dan eksik gelenlerin seçenekleri; yalnız karşılığı varken (ya da seçiliyken) çizilir.
type LogoBolumu = 'logo-eksik' | 'logo-oneri' | 'logo-cift' | 'logo-gecmis';
const LOGO_BOLUMLERI: readonly (readonly [LogoBolumu, string])[] = [
  ['logo-eksik', 'Eksiği olanlar'], ['logo-oneri', "Logo'da öneri"], ['logo-cift', 'Çift sayım şüphesi'], ['logo-gecmis', 'Senkron öncesi'],
];
// Sipariş olmayacak belge (Logo'da iptal, açık satırı yok) açık iş değildir; yalnız Tümü'nde durur.
const ACIK_HALLER: ReadonlySet<LogoBekleyenHali> = new Set(['eksik', 'oneri', 'cift-sayim', 'okunamadi']);
// Sade liste: durum sekme değil, araç satırında seçim; sayısı seçenekte yazar (Geciken sayısı da orada).
const BOLUMLER: readonly [Bolum, string, (s: SiparisSatiri) => boolean][] = [
  // 4418 D6: onaylanmış, siparişi verilmemiş karar; Açık, Geciken, Bu hafta ve Tamamlanan'a girmez.
  ['onaylandi', 'Onaylandı', (s) => s.onaylandi],
  // 4509: teslimi tamamlanmış, değerlendirilmemiş sipariş (ayrı şerit yok, Durum seçimi; Onaylandı ilk kalır, 4418 Test 3-3).
  ['degerlendirme', 'Değerlendirme bekliyor', (s) => s.degerlendirme?.bekliyor === true],
  ['acik', 'Açık', (s) => !siparisBitti(s) && !s.onaylandi],
  ['geciken', 'Geciken', (s) => s.gecikme !== null],
  ['hafta', 'Bu hafta gelecek', (s) => s.buHafta],
  // 4708: parçası şu an fason firmada olan sipariş.
  ['fasonda', 'Fasonda', (s) => (s.fason?.firmada ?? 0) > 0],
  // 4827: siparişten fazla gelen; hata çoğunlukla teslimi kapanmış siparişte olduğundan tamamlananları da getirir.
  ['fazla', 'Fazla olanlar', (s) => s.fazlalar.some((f) => f.ozet.durum !== 'karsilastirilamadi')],
  // 3384 a: süzgeci Logo özetiyle aşağıda kurulur; seçenek yalnız irsaliye okuması açık ve özeti görebilene çıkar.
  ['logo-fark', "Logo'da fark", () => false],
  ['tamam', 'Tamamlanan', siparisBitti],
  ['hepsi', 'Tümü', () => true],
];
const nfm = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
// 4438: açılan siparişin kalemleri ayrı alt tablo değil, aynı tablonun satırlarıdır (aynı sütunlar, aynı yatay kaydırma).
// Kalem satırı siparişin alanlarını taşır (gruplama, satıra basınca sipariş adımı); hücreler `kalemi` varken kalemin değerini yazar.
type CoreSatiri = SiparisSatiri & { kalemi?: KalemBilgisi };
// 4763: siparişlerle eksiği yüzünden henüz sipariş olmamış Logo belgeleri aynı tabloda.
type ListeSatiri = CoreSatiri | LogoSatiri;
const kalemMiktari = (k: KalemBilgisi, x: number | null) => (x === null ? '–' : `${nfx.format(x)} ${k.birim}`.trim());
const fasonAdedi = (s: SiparisSatiri, alan: 'giden' | 'donen') => (s.fason === null ? null
  : <span {...(s.fason.ortak ? { title: 'Adımın toplamı; bu adımın birden çok siparişi var.' } : {})}>{nfm.format(s.fason[alan])}</span>);
const kalemGecikmesi = (k: KalemBilgisi, bugun: string) => {
  const gun = iadeliBekleme(k.termin, k.iadeBekleme);
  return k.kapanis === null && gun && gun < bugun && (k.gelen ?? 0) < (k.miktar ?? 0) ? dayDiff(gun, bugun) : null;
};
// 3798: Görünüm menüsünden gruplama; varsayılan Yok.
const GRUPLAR: TabloGrupSecenegi<ListeSatiri>[] = [
  { anahtar: 'tedarikci', baslik: 'Tedarikçi', yol: (s) => [logoSatiriMi(s) ? logoFirmaAdi(s) : s.tedarikci] },
  // 4615: siparişin projesi talebinin projesidir; projesizler kendi grubunda.
  { anahtar: 'proje', baslik: 'Proje', yol: (s) => [!logoSatiriMi(s) && s.proje ? `${s.proje.kod} · ${s.proje.ad}` : 'Projesiz'] },
  { anahtar: 'durum', baslik: 'Durum', yol: (s) => [logoSatiriMi(s) ? BEKLEYEN_HALI[s.hal].metin : s.kapanis ? KAPANIS_ADLARI[s.kapanis.tur] : s.teslim ? 'Geldi' : s.gecikme !== null ? 'Geciken' : s.buHafta ? 'Bu hafta gelecek' : 'Bekleniyor'] },
];

function logoDurumu(s: SiparisSatiri): [RozetTonu, string, string] | null {
  // 4247 a: gruptaki sipariş Logo'ya tek başına gitmez; kendi kalan kuyruk durumu yerine grubun durumu yazılır.
  if (s.grup?.logo) return grupLogoDurumu(s);
  const l = s.logo;
  if (!l) return null;
  if (l.iptalDurumu === 'gonderildi') return ['pasif', 'İptal edildi', l.kayitNo ?? ''];
  if (l.iptalDurumu === 'hata') return ['hata', 'İptal hatası', l.iptalHata ?? ''];
  if (l.kapatmaDurumu === 'bekliyor') return ['uyari', "Kapatma Logo'ya gidiyor", ''];
  if (l.kapatmaDurumu === 'hata') return ['hata', 'Kapatma hatası', l.kapatmaHata ?? ''];
  if (l.kapatmaDurumu === 'gonderildi') return ['pasif', "Logo'da kapatıldı", l.kayitNo ?? ''];
  if (l.bekletmeDurumu === 'hata') return ['hata', l.bekletmeIstegi === 'beklet' ? 'Bekletme hatası' : 'Serbest bırakma hatası', l.bekletmeHata ?? ''];
  if (l.bekletmeIstegi === 'beklet' && l.bekletmeDurumu === 'gonderildi') return ['uyari', "Logo'da bekletiliyor", l.kayitNo ?? ''];
  // 3344: temel üç durum ortak Logo rozetinin ad ve tonuyla (öteki belgelerle aynı görünür).
  if (l.durum === 'gonderildi') return [LOGO_DURUM_TONU.logoda, LOGO_DURUM_ADI.logoda, l.kayitNo ?? ''];
  if (l.durum === 'hata') return [LOGO_DURUM_TONU.durdu, LOGO_DURUM_ADI.durdu, l.hata ?? ''];
  return [LOGO_DURUM_TONU.sirada, LOGO_DURUM_ADI.sirada, ''];
}
// 4247 a: grup tek fiş olarak gider; satırda grubun durumu yazılır, hata metni grup kartındadır.
function grupLogoDurumu(s: SiparisSatiri): [RozetTonu, string, string] | null {
  const g = s.grup?.logo;
  if (!g || !s.grup) return null;
  if (g.durum === 'gonderildi') return [LOGO_DURUM_TONU.logoda, LOGO_DURUM_ADI.logoda, `${s.grup.no} grubuyla, Logo kayıt ${g.kayitNo ?? ''}`];
  if (g.durum === 'hata') return [LOGO_DURUM_TONU.durdu, LOGO_DURUM_ADI.durdu, ''];
  return [LOGO_DURUM_TONU.sirada, LOGO_DURUM_ADI.sirada, `${s.grup.no} grubuyla`];
}
// 2449 kalıbı: üstte gelen / sipariş, altta kalan; tek kalemde miktarla, çok kalemde kalem sayısıyla.
const gelenYaz = (n: number | null) => (n === null ? '—' : nfm.format(n));
const gelenUst = (s: SiparisSatiri) => (s.tek ? `${gelenYaz(s.tek.gelen)} / ${nfm.format(s.tek.miktar)} ${s.tek.birim}` : `${s.gelenKalem} / ${s.kalem} kalem`);
const kalanSayi = (s: SiparisSatiri) => (s.teslim !== '' ? 0 : s.tek ? Math.max(0, s.tek.miktar - (s.tek.gelen ?? 0)) : s.kalem - s.gelenKalem);
const gelenMetni = (s: SiparisSatiri) => `${gelenUst(s)}, ${nfm.format(kalanSayi(s))} kalan`;
const kalanKapandi = (s: SiparisSatiri) => (s.kapanis && kalanSayi(s) > 0 ? ', kapatıldı' : '');
// 3384 a: Logo rozetinin altında Logo'daki irsaliye ve fatura özeti; okunmayan taraf yazılmaz.
function LogoOzeti({ o, okuma }: { o: SiparisLogoOzeti | undefined; okuma: LogoOzetiOkumasi | undefined }) {
  if (!o || !okuma) return null;
  const irs = irsaliyeOzeti(o, okuma);
  const fat = faturaOzeti(o);
  const iptal = iptalFaturaOzeti(o);
  if (!irs && !fat && !iptal) return null;
  return (
    <span className="sa-sp-logo-ozet">
      {irs && <span data-fark={irs.fark ? '' : undefined}><Simge ad={irs.fark ? 'alert' : 'truck'} boyut="k" />{irs.metin}</span>}
      {fat && <span><Simge ad="file" boyut="k" />{fat}</span>}
      {iptal && <Rozet ton="pasif" gorunum="cizgi">{iptal}</Rozet>}
    </span>
  );
}
const logoOzetiMetni = (o: SiparisLogoOzeti | undefined, okuma: LogoOzetiOkumasi | undefined): string =>
  (o && okuma ? [irsaliyeOzeti(o, okuma)?.metin, faturaOzeti(o), iptalFaturaOzeti(o)].filter(Boolean).join(' · ') : '');
// 4438: Logo hücresi yalnız rozet; açıklama (kayıt no, hata nedeni, grup, irsaliye ve fatura özeti) rozete basınca bu pencerede.
function LogoAyrintisi({ s, o, okuma }: { s: SiparisSatiri; o: SiparisLogoOzeti | undefined; okuma: LogoOzetiOkumasi | undefined }) {
  const l = logoDurumu(s);
  if (!l) return null;
  const satirlar: BilgiSatiri[] = [
    ['Durum', <Rozet key="d" ton={l[0]}>{l[1]}</Rozet>],
    ...(l[2] && l[2] !== s.logo?.kayitNo ? [[l[0] === 'hata' ? 'Neden' : 'Açıklama', l[2]] as const] : []),
    ['Logo kayıt no', s.logo?.kayitNo ?? null],
    ...(s.logo?.logodanAlindi ? [['Kaynak', "Logo'dan alındı"] as const] : []),
    ['İrsaliye ve fatura', logoOzetiMetni(o, okuma) ? <LogoOzeti key="o" o={o} okuma={okuma} /> : null],
  ];
  return <BilgiListesi satirlar={satirlar} />;
}
// Teslimi bitmiş, kalanı kapatılmış ya da iptali istenmiş siparişe Logo'da kalan satır eklenmez.
export const siparisKapaliMi = (s: SiparisSatiri): boolean => siparisBitti(s) || (s.logo?.kapatmaDurumu ?? null) !== null || (s.logo?.iptalDurumu ?? null) !== null;
const kismi = (s: SiparisSatiri) => !siparisBitti(s) && s.teslimVar;
// 4509: değerlendirilmiş siparişin puanı (Geldi yanında).
const puanMetni = (s: SiparisSatiri) => (s.degerlendirme?.kayit ? `Puan ${String(s.degerlendirme.kayit.puan)}` : '');
// Telefon kartının şeridi Durum rozetinin tonuyla aynı (kart 3676).
const siparisSeridi = (s: SiparisSatiri): RozetTonu | null => (s.onaylandi ? 'bilgi' : s.kapanis ? 'pasif' : s.teslim ? 'tamam' : s.gecikme !== null ? 'hata' : kismi(s) ? 'bilgi' : s.buHafta ? 'uyari' : 'pasif');
// Termin hücresi yalnız gecikmeyi söyler; durum kendi sütunundadır. Onaylandı satırının termini yoktur (calc: termin boş, bu hafta değil).
const gecikmeMetni = (s: SiparisSatiri) => (s.gecikme !== null ? `${s.gecikme} gün gecikti` : s.buHafta ? 'Bu hafta' : '');
// Kalemi bilinmeyen satır (fiyat görmeyende sipariş satırı henüz yok) "0 kalem" değil boş yazar.
const miktarMetni = (s: SiparisSatiri) => (s.tek ? `${nfm.format(s.tek.miktar)} ${s.tek.birim}` : s.kalem ? `${s.kalem} kalem` : '–');

// 4812 (kullanıcı 23.12): son sipariş en üstte. Onaylanmış, verilmemiş kararın sipariş tarihi yoktur, sonda kalır (Talepler'deki ön talep gibi).
const ILK_SIRALAMA: Siralama = { alan: 'tarih', yon: 'azalan' };
const listeTarihi = (s: ListeSatiri): string => (logoSatiriMi(s) ? s.tarih : s.siparisTarihi || '');
const listeNo = (s: ListeSatiri): string => (logoSatiriMi(s) ? logoBelgeNo(s) : s.orderNo);
const varsayilanSira = (a: ListeSatiri, b: ListeSatiri) =>
  listeTarihi(b).localeCompare(listeTarihi(a)) || listeNo(b).localeCompare(listeNo(a), 'tr', { numeric: true }) || a.anahtar.localeCompare(b.anahtar);
const IZ_SUTUNU = kayitIziSutunu<SiparisSatiri>((s) => s.iz);
const ONAYLAYAN = onaylayanSutunu<SiparisSatiri>((s) => s.onaylar);
// Ekrandaki metin ya da CSV değeri sıraya uymayan sütunlar; ötekiler CSV değeriyle sıralanır.
const SIRA_DEGERI: Record<string, (s: SiparisSatiri) => SiraDegeri> = {
  no: (s) => s.orderNo, ted: (s) => s.tedarikci,
  // Termin: bu hafta gelecek sipariş 0 gün gecikmiş sayılır, gecikmeyenle karışmaz.
  gecikme: (s) => s.gecikme ?? (s.buHafta ? 0 : null),
  // Birimler farklıdır (adet, kg, kalem); sıra gelenin siparişe oranıdır.
  gelen: (s) => (s.tek ? (s.tek.miktar > 0 && s.tek.gelen !== null ? s.tek.gelen / s.tek.miktar : null) : s.kalem ? s.gelenKalem / s.kalem : null),
  kalan: (s) => (s.onaylandi || (!s.tek && !s.kalem) ? null : kalanSayi(s)),
  logo: (s) => logoDurumu(s)?.[1],
  tutar: (s) => s.tutar, beklenen: (s) => s.termin, tarih: (s) => s.siparisTarihi, kayitIzi: IZ_SUTUNU.siraDegeri!, onaylayan: ONAYLAYAN.siraDegeri!,
};
const LISTE_SIRASI: Record<string, (s: ListeSatiri) => SiraDegeri> = Object.fromEntries(Object.entries(SIRA_DEGERI)
  .map(([k, deger]) => [k, (s: ListeSatiri) => (logoSatiriMi(s) ? logoSiraDegeri(k, s) : deger(s))]));

// 4418 D6: satırın Sipariş Emri belgesi; veri merkezin açılış verisinden (yeni uç yok). Kurum ve şablon yalnız yazana gelir; okuyanda boş hücre.
// 4441: verilmiş siparişte yazana "Yazdır / PDF" sunucunun PDF'ini (e-posta ekiyle aynı) verir; onaylanmış ama verilmemiş siparişi sunucu
// üretmez, kâğıt tarayıcıda basılır.
// `kalan`: siparişe girmemiş Logo satırı sayısı (4763); varsa kâğıt "EKSİK BELGE" ibaresi taşır (sunucunun PDF'i de).
export function siparisEmriBelgesi(s: SiparisSatiri, logo: string | null, yazar = false, kalan = 0): HazirBelge | null {
  const r = S.requests[s.talepId];
  const o = r ? awardOrders(r).find((x) => `${r.id}:${x.qid}` === s.anahtar) : undefined;
  if (!r || !o) return null;
  const f = S.istekFormu;
  const ted = S.suppliers[o.supplierId];
  const g = siparisEmriGirdisi(r, o, s.onaylandi ? '' : orderDue(o), {
    tedarikci: { ad: s.tedarikci, eposta: ted?.email ?? '', kod: ted?.cariKodu ?? '' },
    kurum: { unvan: f?.kurum.unvan || settings().company || '', eposta: f?.kurum.eposta ?? '' },
    ayar: siparisEmriAyari(f?.icerik),
  });
  const html = siparisEmriHTML(kalan > 0 ? { ...g, eksik: `${String(kalan)} satır` } : g, siparisEmriAyari(f?.icerik), logo);
  const firmaId = Number(s.supplierId);
  const pdf = yazar && !s.onaylandi && Number.isInteger(firmaId) && firmaId > 0
    ? { tur: 'siparis-emri' as const, talepId: s.talepId, firmaId, no: o.orderNo || r.no } : null;
  return { html, pdf, bosAyarlar: bosBantAyarlari(siparisEmriAyari(f?.icerik), logo) };
}

const EKSIK_YOK: LogoEksigi = { malzeme: 0, satir: 0, eklenecek: 0, fiyat: 0, firma: false, termin: false, diger: false, logodaDegisti: false };
const kaynagi = (s: ListeSatiri): KayitKaynagi => (logoSatiriMi(s) || s.logo?.logodanAlindi === true ? 'logo' : 'core');
const satirNo = (s: ListeSatiri): string => (logoSatiriMi(s) ? logoBelgeNo(s) : siparisEtiketi(s) || s.talepNo);

// 4763: ?logo=<Logo kayıt no> henüz sipariş olmamış belgenin sayfasıdır.
export function Siparisler() {
  const logoKayitNo = Number(useSearchParams()[0].get('logo') ?? '');
  return Number.isSafeInteger(logoKayitNo) && logoKayitNo > 0 ? <LogoSiparisBelgesi logoKayitNo={logoKayitNo} /> : <SiparisListesi />;
}

function SiparisListesi() {
  const [bolum, bolumYaz] = useState<Bolum>('acik');
  const [ara, araYaz] = useAdresAramasi();
  const [kaynak, kaynakYaz] = useState<KayitKaynagi | ''>('');
  const [siralama, siralamaYaz] = useState<Siralama | null>(ILK_SIRALAMA);
  const bugun = todayStr();
  const hepsi = siparisListesi(bugun);
  const yetki = useYetki();
  // 4419 S1: Logo senkronu şeridindeki "son alınanlar" bağlantısı (?siparis=<kimlik>) o siparişin talebini Sipariş adımında açar.
  // Açmayı merkez yapar (Ctrl K'nın ?talep=&bolum= adresi): burada go çağrılırsa merkez, adreste talep olmadığını görüp ayrıntıyı
  // hemen kapatır. Adres yerine yazılır; geri tuşu bağlantıya değil listeye döner.
  const [adres, adresYaz] = useSearchParams();
  const istenen = Number(adres.get('siparis') ?? '');
  const hedefTalep = Number.isInteger(istenen) && istenen > 0 ? hepsi.find((s) => s.siparisId === istenen)?.talepId : undefined;
  useEffect(() => {
    if (hedefTalep !== undefined) adresYaz({ talep: hedefTalep, bolum: 'order' }, { replace: true });
  }, [hedefTalep, adresYaz]);
  // Mini panonun teslim kutucukları listeyi saydığı süzgeçle açar (?durum=geciken); seçim uygulanınca adresten düşer.
  const istenenDurum = BOLUMLER.find(([a]) => a === adres.get('durum'))?.[0];
  useEffect(() => {
    if (istenenDurum === undefined) return;
    bolumYaz(istenenDurum);
    adresYaz((eski) => { const y = new URLSearchParams(eski); y.delete('durum'); return y; }, { replace: true });
  }, [istenenDurum, adresYaz]);
  // 4217-2: grup kurmak sipariş vermekle aynı işlemdir (satin-alma.yaz); seçim kutuları ve düğme yalnız yazana görünür.
  const yazar = yetki.var('satin-alma.yaz');
  // 4763: eksiği yüzünden sipariş olmamış Logo belgesi listede satırdır ve orada tamamlanır; senkrondan önceki fişler kendi seçeneğindedir.
  const okur = yazar || yetki.var('satin-alma.oku') || yetki.var('satin-alma.onayla');
  const bekleyenler = useLogoBekleyenleri('satin-alma-siparisi', okur);
  const belgeler = (bekleyenler.data?.belgeler ?? []).map(logoSatiri);
  const logoEksikleri = new Map((bekleyenler.data?.eksikler ?? []).map((x) => [x.siparisId, x.eksik]));
  useLogoDegisinceYenile(bekleyenler.data === undefined ? undefined
    : JSON.stringify([bekleyenler.data.belgeler.map((b) => b.logoKayitNo), bekleyenler.data.eksikler]));
  // Siparişin eksiği: Logo'da kalan satırları ve (Logo'dan alınan açık siparişte) boş termini.
  const eksigi = (s: ListeSatiri): LogoEksigi | null => {
    if (logoSatiriMi(s)) return s.eksik;
    const kalan = s.siparisId === null ? null : logoEksikleri.get(s.siparisId) ?? null;
    const terminsiz = s.logo?.logodanAlindi === true && !s.termin && !siparisBitti(s);
    return kalan === null && !terminsiz ? null : { ...EKSIK_YOK, ...kalan, termin: terminsiz };
  };
  const [eksigiAcik, eksigiAcikYaz] = useState<ListeSatiri | null>(null);
  const [malzemesiEklenecek, malzemesiEklenecekYaz] = useState<readonly ListeSatiri[] | null>(null);
  const istemci = useQueryClient();
  const [tazeleniyor, tazeleniyorYaz] = useState(false);
  // Logo durumu ve yenile tek kutu: yenile siparişleri ve Logo satırlarını tazeler, yazanda Logo turunu da ister.
  const listeyiTazele = () => {
    tazeleniyorYaz(true);
    void istemci.invalidateQueries({ queryKey: ['logo', 'ayna', 'satin-alma-siparisi'] });
    void yenile().finally(() => { tazeleniyorYaz(false); });
  };
  const [grupluyor, grupluyorYaz] = useState(false);
  const [yeniSiparis, yeniSiparisYaz] = useState(false);
  const [belge, belgeYaz] = useState<ListeSatiri | null>(null);
  const [logoAyrinti, logoAyrintiYaz] = useState<SiparisSatiri | null>(null);
  const [degerlendir, degerlendirYaz] = useState<SiparisSatiri | null>(null);
  // 4425 E6: verilmiş siparişin emri sistemden e-postayla gider; onaylanmış ama verilmemiş kararın sipariş no'su yoktur.
  const epostaAcik = useBelgeEpostasiAcik();
  const [eposta, epostaYaz] = useState<BelgeEpostasiIstegi | null>(null);
  // Seçim ortak tablonun içindedir; başarılı gruplamadan sonra tablo yeniden kurulup seçim sıfırlanır.
  const [tabloSurumu, tabloSurumuYaz] = useState(0);
  const nolar = [...new Set(hepsi.filter((s) => s.logo !== null && s.orderNo !== '').map((s) => s.orderNo))].sort();
  const ozetler = useQuery({
    queryKey: ['satin-alma', 'logo-ozeti', nolar],
    queryFn: () => logoOzetleriniOku(nolar),
    enabled: yetki.var('logo.irsaliye-oku') && nolar.length > 0,
    staleTime: 60_000,
  });
  const okuma = ozetler.data?.okuma;
  const ozet = (s: SiparisSatiri): SiparisLogoOzeti | undefined => ozetler.data?.siparisler.get(s.orderNo);
  const logoFarkli = (s: SiparisSatiri) => (ozet(s)?.farkliKalem ?? 0) > 0 && okuma?.irsaliye === true;
  const farkSekmesi = okuma?.irsaliye === true;
  const bolumler = BOLUMLER.filter(([k]) => (k !== 'logo-fark' || farkSekmesi) && (k !== 'fasonda' || hepsi.some((s) => s.fason !== null)) && (k !== 'fazla' || hepsi.some(BOLUMLER.find(([x]) => x === 'fazla')![2])))
    .map(([k, l, f]): (typeof BOLUMLER)[number] => (k === 'logo-fark' ? [k, l, logoFarkli] : [k, l, f]));
  const uyar = (bolumler.find(([k]) => k === bolum) ?? bolumler[0]!)[2];
  const bolumunSatirlari = (b: Bolum, suz: (s: SiparisSatiri) => boolean): ListeSatiri[] => {
    if (b === 'logo-eksik') return [...hepsi, ...belgeler].filter((s) => (logoSatiriMi(s) ? s.hal === 'eksik' || (s.hal === 'oneri' && eksikOzeti(s.eksik) !== null) : eksigi(s) !== null));
    if (b === 'logo-oneri' || b === 'logo-cift') return belgeler.filter((s) => s.hal === (b === 'logo-oneri' ? 'oneri' : 'cift-sayim'));
    return [...hepsi.filter(suz), ...(b === 'hepsi' ? belgeler : b === 'acik' ? belgeler.filter((s) => ACIK_HALLER.has(s.hal)) : [])];
  };
  const bolumSayisi = (b: Bolum, suz: (s: SiparisSatiri) => boolean): number => (b === 'logo-gecmis' ? bekleyenler.data?.senkronOncesi ?? 0 : bolumunSatirlari(b, suz).length);
  const secenekler: readonly (readonly [Bolum, string, number])[] = [
    ...bolumler.map(([k, l, f]) => [k, l, bolumSayisi(k, f)] as const),
    ...LOGO_BOLUMLERI.map(([k, l]) => [k, l, bolumSayisi(k, () => false)] as const).filter(([k, , n]) => n > 0 || k === bolum),
  ];
  const aranan = norm(ara.trim());
  const liste = bolumunSatirlari(bolum, uyar)
    .filter((s) => kaynak === '' || kaynagi(s) === kaynak)
    .filter((s) => !aranan || (logoSatiriMi(s) ? logoAranan(s) : norm([s.orderNo, s.poNo, s.tedarikci, s.talepNo, s.talepAdi, s.proje?.kod ?? '', s.proje?.ad ?? '', s.kalemAdlari].join(' '))).includes(aranan))
    .sort(varsayilanSira);

  const kilit = fiyatKilitli();
  const logo = useKurumLogosu(!kilit && belge !== null);
  // Her bilgi kendi sütununda, tek satır (4435): hücre sıralanır, süzülür ve CSV'ye tek değer gider. Önce no, işlem, durum, tedarikçi, talep,
  // beklenen teslim, termin, gelen, tutar, Logo ve PDF; ikincil sütunlar (kalan, RFQ) sağda. 4812: sipariş tarihi numaranın yanında. Gecikme ayrı "Termin" sütunu; durumda tek rozet.
  const tumSutunlar: Sutun<SiparisSatiri>[] = [
    {
      anahtar: 'no', baslik: 'Sipariş no', mono: true, sirala: true, sabit: 'sol', kirilmaz: true, csv: (s) => siparisEtiketi(s),
      // Onaylanmış, verilmemiş kararda numara yok: yerinde siparişi veren düğme (talebin Sipariş adımı, kurallar aynen).
      // 4547: onaylanmış, verilmemiş kararın "Siparişi ver" düğmesi İşlem sütunundadır; numarası yoktur.
      hucre: (s) => s.orderNo || null,
    },
    { anahtar: 'tarih', baslik: 'Sipariş tarihi', sirala: true, kirilmaz: true, kartta: true, csv: (s) => s.siparisTarihi, suzgecMetni: (s) => (s.siparisTarihi ? fmtDate(s.siparisTarihi) : null),
      hucre: (s) => (s.siparisTarihi ? fmtDate(s.siparisTarihi) : null) },
    {
      anahtar: 'durum', baslik: 'Durum', sirala: true, kirilmaz: true, kartRozet: true,
      csv: (s) => [s.kapanis ? kapanisYazisi(s.kapanis.tur, s.kapanis.gelen) : '', s.degerlendirme?.bekliyor ? 'Değerlendirme bekliyor' : s.kapanis ? '' : s.onaylandi ? 'Onaylandı' : s.teslim ? 'Geldi' : kismi(s) ? 'Kısmi geldi' : 'Bekleniyor', s.iadeler.length > 0 ? iadeBekleyenMetni(s.iadeler) : '', puanMetni(s)].filter(Boolean).join(' · '),
      hucre: (s) => (s.degerlendirme?.bekliyor ? <span className="sa-sd-durum">{s.kapanis && <><KapanisRozeti {...s.kapanis} />{' '}</>}<Rozet ton="uyari">Değerlendirme bekliyor</Rozet></span> : (
        <span className="sa-sp-nowrap">
          {s.onaylandi ? <Rozet ton="bilgi">Onaylandı</Rozet> : s.kapanis ? <KapanisRozeti {...s.kapanis} /> : s.teslim ? <Rozet ton="tamam">Geldi</Rozet> : kismi(s) ? <Rozet ton="bilgi">Kısmi geldi</Rozet> : <Rozet ton="pasif" gorunum="cizgi">Bekleniyor</Rozet>}
          {s.iadeler.length > 0 && <>{' '}<IadeBekliyor iadeler={s.iadeler} /></>}
          {s.degerlendirme?.kayit ? <>{' '}<Rozet ton="bilgi" gorunum="cizgi">{puanMetni(s)}</Rozet></> : null}
        </span>
      )),
    },
    { anahtar: 'emir-iptali', baslik: 'Emir durumu', sirala: true, kirilmaz: true, kartta: true, bossaGizle: true, csv: (s) => emirIptaliMetni(s.emirIptali ?? undefined) ?? '',
      hucre: (s) => (s.emirIptali === null ? null : <Rozet ton="uyari">{emirIptaliMetni(s.emirIptali)}</Rozet>) },
    // 4827: durumun yanında kendi sütunu; yalnız listede fazla gelen sipariş varken çizilir.
    { anahtar: 'fazla', baslik: 'Fazla', sirala: true, kirilmaz: true, kartta: true, bossaGizle: true, csv: (s) => s.fazlalar.map((f) => `${f.item}: ${fazlaMetni(f.ozet)}`).join('; '),
      suzgecMetni: (s) => (s.fazlalar.length === 0 ? null : s.fazlalar.some((f) => f.ozet.durum === 'acik') ? 'Fazla' : s.fazlalar.some((f) => f.ozet.durum === 'kabul') ? 'Fazla, kabul edildi' : 'Karşılaştırılamadı'),
      hucre: (s) => (s.fazlalar.length === 0 ? null : <SiparisFazlasi fazlalar={s.fazlalar} />) },
    // 4661 a madde 8: kayıtlı olmayan firmaya verilmiş (kart öncesi) sipariş rozetle görünür; "Firmaya bağla" İşlem sütunundadır.
    { anahtar: 'ted', baslik: 'Tedarikçi', sirala: true, kartta: true, kes: true, csv: (s) => (s.supplierId ? s.tedarikci : `${s.tedarikci} (firma kayıtlı değil)`),
      hucre: (s) => (s.supplierId ? <b>{s.tedarikci}</b> : <span className="sa-ekran-govde sa-sp-kayitsiz"><b>{s.tedarikci}</b><span><Rozet ton="uyari" gorunum="cizgi">Firma kayıtlı değil</Rozet></span></span>) },
    { anahtar: 'sebep', baslik: 'Sipariş sebebi', sirala: true, kirilmaz: true, kartta: true, csv: (s) => (s.sebep ? SIPARIS_SEBEBI_ADI[s.sebep] : ''),
      hucre: (s) => (s.sebep ? <span className="sa-tl-sebep"><Simge ad={SEBEP_SIMGESI[s.sebep]} boyut="k" />{SIPARIS_SEBEBI_ADI[s.sebep]}</span> : null) },
    // 4708: yalnız listede fason siparişi varken çizilir; fason olmayan siparişte boştur. Her sefer siparişin sayfasındadır.
    { anahtar: 'giden', baslik: 'Giden', sirala: true, hizala: 'sag', kirilmaz: true, kartta: true, bossaGizle: true, csv: (s) => s.fason?.giden ?? null, hucre: (s) => fasonAdedi(s, 'giden') },
    { anahtar: 'donen', baslik: 'Dönen', sirala: true, hizala: 'sag', kirilmaz: true, kartta: true, bossaGizle: true, csv: (s) => s.fason?.donen ?? null, hucre: (s) => fasonAdedi(s, 'donen') },
    { anahtar: 'konu', baslik: 'Konu', sirala: true, kes: true, kartta: true, csv: (s) => s.talepAdi, hucre: (s) => s.talepAdi },
    { anahtar: 'talep', baslik: 'Talep', sirala: true, mono: true, kirilmaz: true, csv: (s) => s.talepNo, hucre: (s) => <span className="sa-sp-nowrap">{s.talepNo}<CizimSayisi sayi={s.cizimSayisi} /></span> },
    // 4615: talepteki proje siparişte de görünür (Talepler ve Teklifler'deki sütunla aynı); yalnız listede projeli sipariş varken çizilir.
    { anahtar: 'proje', baslik: 'Proje', sirala: true, kes: true, kartta: true, bossaGizle: true, csv: (s) => s.proje?.kod ?? null,
      hucre: (s) => (s.proje ? <span title={s.proje.ad}>{s.proje.kod}</span> : null) },
    { anahtar: 'beklenen', baslik: 'Beklenen teslim', sirala: true, kirilmaz: true, kartta: true, csv: (s) => s.termin, suzgecMetni: (s) => (s.termin ? fmtDate(s.termin) : null), hucre: (s) => (s.termin ? fmtDate(s.termin) : null) },
    {
      anahtar: 'gecikme', baslik: 'Termin', kirilmaz: true, sirala: true, kartta: true, csv: gecikmeMetni,
      hucre: (s) => (s.gecikme !== null ? <Rozet ton="hata">{`${s.gecikme} gün gecikti`}</Rozet> : s.buHafta ? <Rozet ton="uyari">Bu hafta</Rozet> : null),
    },
    {
      anahtar: 'gelen', baslik: 'Gelen / sipariş', sirala: true, hizala: 'sag', kirilmaz: true, kartta: true, csv: (s) => `${gelenMetni(s)} / ${miktarMetni(s)}`,
      hucre: (s) => (!s.tek && !s.kalem ? null : s.onaylandi ? miktarMetni(s) : s.tek ? `${gelenYaz(s.tek.gelen)} / ${nfm.format(s.tek.miktar)} ${s.tek.birim}` : `${String(s.gelenKalem)} / ${String(s.kalem)} kalem`),
    },
    { anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag', kirilmaz: true, sirala: true, kartta: true, hucre: (s) => money(s.tutar, 'TRY', 0), csv: (s) => s.tutar ?? '' },
    {
      anahtar: 'logo', baslik: 'Logo', sirala: true, kartta: true,
      csv: (s) => { const l = logoDurumu(s); return [l ? [l[1], l[0] === 'hata' ? l[2] : ''].filter(Boolean).join(': ') : '', logoOzetiMetni(ozet(s), okuma)].filter(Boolean).join(' · '); },
      // 4438: hücrede yalnız durum rozeti (satır uzamaz); hata nedeni, kayıt no, irsaliye ve fatura özeti rozete basınca açılan pencerede.
      hucre: (s) => {
        const l = logoDurumu(s);
        if (!l) return null;
        const fark = (ozet(s)?.farkliKalem ?? 0) > 0 && okuma?.irsaliye === true;
        return (
          <button type="button" className="sa-sp-logo-dugme" data-uyari={l[0] === 'hata' || fark ? '' : undefined} aria-haspopup="dialog" aria-label={`Logo: ${l[1]}${fark ? ", irsaliyede fark var" : ''}. Ayrıntı`}
            onClick={(e) => { e.stopPropagation(); logoAyrintiYaz(s); }}>
            <Rozet ton={l[0]}>{l[1]}</Rozet>{fark && <Simge ad="alert" boyut="k" />}
          </button>
        );
      },
    },
    // Kullanıcı 20:56 (4418): PDF sütunu; Sipariş Emri fiyatlı belgedir, fiyat görmeyende sütun yoktur (aşağıda süzülür).
    // 4441 madde 9: verilmiş siparişte yazana yanında zarf (e-posta penceresi; eksik şartı pencere söyler).
    {
      anahtar: 'pdf', baslik: 'PDF', kirilmaz: true, kartta: true, csv: false,
      hucre: (s) => (
        <span className="sa-sp-belge">
          <Dugme simge="file" aria-label={`${siparisEtiketi(s) || s.talepNo} sipariş emri PDF`} title="Sipariş emri (PDF)" onClick={(e) => { e.stopPropagation(); belgeYaz(s); }} />
          {epostaAcik && !s.onaylandi && (
            <Dugme simge="mail" aria-label={`${siparisEtiketi(s) || s.talepNo} sipariş emrini e-postayla gönder`} title="Sipariş emrini e-postayla gönder"
              onClick={(e) => { e.stopPropagation(); epostaYaz({ tur: 'siparis-emri', talepId: s.talepId, firmaId: Number(s.supplierId), firma: s.tedarikci }); }} />
          )}
        </span>
      ),
    },
    { anahtar: 'kalan', baslik: 'Kalan', sirala: true, hizala: 'sag', kirilmaz: true, csv: (s) => (s.onaylandi ? '' : `${nfm.format(kalanSayi(s))}${kalanKapandi(s)}`), hucre: (s) => (s.onaylandi || (!s.tek && !s.kalem) ? null : `${nfm.format(kalanSayi(s))} ${s.tek?.birim ?? 'kalem'}${kalanKapandi(s)}`) },
    // 4921 (4872 madde 17 a): denetimde listelenen kayıt; yalnız listede onaylı olmayan tedarikçiye verilmiş sipariş varken çizilir.
    { anahtar: 'onaysiz', baslik: 'Onaylı olmayan tedarikçi', sirala: true, kirilmaz: true, kartta: true, bossaGizle: true,
      csv: (s) => (s.onaysizTedarikci ? onaysizMetni(s.onaysizTedarikci) : ''),
      hucre: (s) => (s.onaysizTedarikci ? <span title={onaysizMetni(s.onaysizTedarikci)}>{onaysizDurumAdi(s.onaysizTedarikci)}</span> : null) },
    { anahtar: 'rfq', baslik: 'RFQ no', sirala: true, mono: true, kirilmaz: true, csv: (s) => s.rfqNo ?? '', hucre: (s) => s.rfqNo ?? null },
    { anahtar: 'grup', baslik: 'Grup', sirala: true, kirilmaz: true, kartta: false, hucre: (s) => (s.grup ? <Rozet ton="bilgi">{s.grup.no}</Rozet> : null), csv: (s) => s.grup?.no ?? '' },
    { ...IZ_SUTUNU, sirala: true }, { ...ONAYLAYAN, sirala: true },
    // 4547: satırın sıradaki işi son sütunda, geniş ekranda sağda yapışık (Talepler gibi). Onaylanmış kararda Siparişi ver; teslimli siparişte
    // 4509 değerlendirmesi (bekleyen Değerlendir, değerlendirilmiş Düzelt, bekleme dışı teslimli Değerlendir).
    islemSutunu<SiparisSatiri>((s) => [
      yazar && s.onaylandi && { etiket: 'Siparişi ver', simge: 'cart', yap: () => { siparisVerAc(s.talepId); } },
      yazar && !s.onaylandi && !s.supplierId && { etiket: 'Firmaya bağla', simge: 'user', yap: () => { kayitsizFirmaAc({ talepId: s.talepId, teklifIdler: [s.anahtar.slice(s.talepId.length + 1)] }); } },
      yazar && s.degerlendirme && s.siparisId !== null && (s.degerlendirme.bekliyor || !!s.degerlendirme.kayit || !!s.teslim || s.kapanis?.tur === 'kalani')
        && { etiket: s.degerlendirme.kayit && !s.degerlendirme.bekliyor ? 'Düzelt' : 'Değerlendir', simge: 'edit', yap: () => { degerlendirYaz(s); } },
    ]),
  ];
  // 3401-1 a: fiyat görmeyen okuyucuda tutar sütunu ve açık sipariş tutarı çizilmez; üstte tek kilit notu durur.
  // Grup sütunu yalnız grup varken (4217-2); yoksa sade listede boş sütun durmaz.
  const siparisSutunlari = tumSutunlar.filter((x) => !(kilit && (x.anahtar === 'tutar' || x.anahtar === 'pdf')) && (x.anahtar !== 'grup' || hepsi.some((s) => s.grup)));
  // Kalem satırında yalnız kaleme ait hücreler dolar; ötekiler boş kalır (tire değil: siparişin değeri üstteki satırdadır).
  const kalemHucresi: Record<string, (k: KalemBilgisi) => ReactNode> = {
    no: (k) => <span className="sa-sp-kalem-no">{`${String(k.sira)}. kalem`}</span>,
    durum: (k) => (k.miktar !== null && (k.gelen ?? 0) >= k.miktar ? <Rozet ton="tamam">Geldi</Rozet> : k.kapanis !== null ? <KapanisRozeti tur={k.kapanis} /> : k.iade !== null ? <IadeBekliyor iadeler={[k.iade]} /> : (k.gelen ?? 0) > 0 ? <Rozet ton="bilgi">Kısmi geldi</Rozet> : null),
    fazla: (k) => (k.fazla === null ? null : <KalemFazlasi f={k.fazla} />),
    konu: (k) => k.ad,
    beklenen: (k) => (k.termin ? fmtDate(k.termin) : null),
    gecikme: (k) => { const g = kalemGecikmesi(k, bugun); return g !== null ? <Rozet ton="hata">{`${String(g)} gün gecikti`}</Rozet> : null; },
    gelen: (k) => `${k.gelen === null ? '—' : nfx.format(k.gelen)} / ${kalemMiktari(k, k.miktar)}`,
    tutar: (k) => (k.tutar !== null ? money(k.tutar, k.para) : null),
    kalan: (k) => (k.miktar === null ? null : kalemMiktari(k, k.kapanis !== null ? 0 : Math.max(0, k.miktar - (k.gelen ?? 0)))),
  };
  // 4763: neyin eksik olduğu; Logo'da kalan satır ya da bekleyen belgede düğme, eksiği tamamlama penceresini açar.
  const eksikHucresi = (s: ListeSatiri): ReactNode => {
    const e = eksigi(s);
    const metin = eksikHucreMetni(e);
    const ipucu = logoPenceresiIpucu(e);
    if (logoSatiriMi(s)) return <EksikDugmesi no={satirNo(s)} metin={metin ?? BEKLEYEN_HALI[s.hal].metin} ipucu={s.nedenler.join('\n') || undefined} ac={() => { eksigiAcikYaz(s); }} />;
    if (metin === null) return null;
    return ipucu !== null ? <EksikDugmesi no={satirNo(s)} metin={metin} ipucu={ipucu} ac={() => { eksigiAcikYaz(s); }} /> : metin;
  };
  const eksikSutunu: Sutun<ListeSatiri> = {
    anahtar: 'eksik', baslik: 'Eksik', sirala: true, bossaGizle: true, kirilmaz: true, kartta: true, csv: (s) => eksikHucreMetni(eksigi(s)) ?? '',
    hucre: (s) => (logoSatiriMi(s) ? (s.logoKalemi === undefined ? eksikHucresi(s) : logoHucresi('eksik', s)) : s.kalemi ? null : eksikHucresi(s)),
  };
  const kaynakSut: Sutun<ListeSatiri> = { ...kaynakSutunu<ListeSatiri>((s) => ((logoSatiriMi(s) ? s.logoKalemi : s.kalemi) ? null : kaynagi(s))), sirala: true };
  const belgePdfDugmesi = (b: LogoSatiri): ReactNode => (b.logoKalemi !== undefined ? null : (
    <span className="sa-sp-belge">
      <Dugme simge="file" aria-label={`${satirNo(b)} eksik belge PDF`} title="Eksik belge (PDF); tedarikçiye gönderilmez" onClick={(e) => { e.stopPropagation(); belgeYaz(b); }} />
    </span>
  ));
  const sutunlar: Sutun<ListeSatiri>[] = siparisSutunlari.flatMap((x) => {
    const { csv, hucre, suzgecMetni, ...oteki } = x;
    const s: Sutun<ListeSatiri> = {
      ...oteki as Omit<Sutun<ListeSatiri>, 'hucre' | 'csv' | 'suzgecMetni'>,
      ...(typeof csv === 'function' ? { csv: (r: ListeSatiri) => (logoSatiriMi(r) ? logoCsv(x.anahtar, r) : csv(r)) } : csv === undefined ? {} : { csv }),
      ...(suzgecMetni === undefined ? {} : { suzgecMetni: (r: ListeSatiri) => (logoSatiriMi(r) ? logoSuzgecMetni(x.anahtar, r) : suzgecMetni(r)) }),
      hucre: (r) => (logoSatiriMi(r) ? (x.anahtar === 'pdf' ? belgePdfDugmesi(r) : logoHucresi(x.anahtar, r))
        : r.kalemi ? (kalemHucresi[x.anahtar]?.(r.kalemi) ?? null) : hucre(r)),
    };
    return x.anahtar === 'ted' ? [s, eksikSutunu] : x.anahtar === 'no' ? [s, kaynakSut] : [s];
  });
  // 3906 b: her genişlikte ızgara (Malzeme Kataloğu gibi); Sipariş sütunu solda yapışık kalır.
  const izgara = useSaIzgara('satin-alma-siparisler', sutunlar, {
    simdiki: () => ({ bolum, ara, kaynak, siralama }),
    uygula: (d) => {
      // Logo okuması kapalıyken "Logo'da fark" seçeneği yoktur; o değeri taşıyan eski görünüm seçimi bozmasın.
      if (typeof d.bolum === 'string' && [...bolumler, ...LOGO_BOLUMLERI].some(([k]) => k === d.bolum)) bolumYaz(d.bolum as Bolum);
      if (typeof d.ara === 'string') araYaz(d.ara);
      kaynakYaz(kaynakMi(d.kaynak) ? d.kaynak : '');
      if (d.siralama === null) siralamaYaz(null);
      else if (typeof d.siralama === 'object' && typeof (d.siralama as Siralama).alan === 'string') siralamaYaz(d.siralama as Siralama);
    },
  });
  // 4812: her sütun sıralanır; boş değer iki yönde de sonda. Yetkide olmayan sütuna göre (eski kayıtlı görünüm) sıralanmaz.
  const sirali = saSirala(liste, sutunlar, siralama, LISTE_SIRASI);
  const gorunen = izgara.suz(sirali);
  const satiriAc = (s: ListeSatiri) => {
    if (logoSatiriMi(s)) adresYaz((eski) => { const y = new URLSearchParams(eski); y.set('logo', String(s.logoKayitNo)); return y; });
    else if (s.onaylandi) siparisVerAc(s.talepId);
    else siparisAc(s.talepId, s.anahtar.slice(s.talepId.length + 1));
  };
  // Tek kalemli siparişin satırı zaten kalemin kendisidir; açılacak alt satır yoktur.
  const kalemSatirlari = (s: ListeSatiri): ListeSatiri[] | null => (logoSatiriMi(s) ? logoKalemSatirlari(s) : s.kalemi || s.kalem <= 1 ? null
    : siparisKalemBilgileri(s.talepId, s.anahtar).map((k): ListeSatiri => ({ ...s, anahtar: `${s.anahtar}#${String(k.sira)}`, kalemi: k })));
  const grupla = (secilen: readonly ListeSatiri[]) => {
    const secilenler = secilen.filter((s): s is CoreSatiri => !logoSatiriMi(s));
    if (secilenler.length < secilen.length) { toast('Logo\'dan eksik gelen belge henüz sipariş değil, gruplanmaz; seçimden çıkarın.'); return; }
    const neden = siparisGrubuNedeni(secilenler);
    if (neden !== null) { toast(neden); return; }
    if (grupluyor) return;
    grupluyorYaz(true);
    void backend.siparisGrubuBirlestir(secilenler.flatMap((s) => (s.siparisId === null ? [] : [s.siparisId]))).then((g) => {
      grupluyorYaz(false);
      if (g === null) return;
      tabloSurumuYaz((n) => n + 1);
      toast(`${g.no} siparişi grubu açıldı. ${GRUP_LOGO_NOTU}`);
    });
  };
  // Düğme her zaman görünür: gruplanmayan seçimde istek gitmez, neden bildirim olarak söylenir (ortak toplu çubukta pasif durum yok).
  const topluEylemler: TopluEylem<ListeSatiri>[] = [
    ...(yazar ? [{ anahtar: 'grupla', baslik: 'Grupla', simge: 'layers' as const, ton: 'birincil' as const, yap: grupla }] : []),
    ...(bolum === 'logo-eksik' && yetki.var('malzemeler.yaz') ? [{ anahtar: 'malzeme', baslik: 'Malzemeleri ekle', simge: 'box' as const, yap: malzemesiEklenecekYaz }] : []),
  ];
  const toplu = topluEylemler.length > 0 ? { eylemler: topluEylemler, buyukSecim: true } : undefined;

  return (
    <div className="sa-ekran sa-ekran-siparisler">
      <SayfaBasligi baslik="Siparişler" simge="cart" alt="Tedarikçiye verilen her sipariş bir satır." {...(okur ? { ek: <LogoSenkronDugmesi tur="satin-alma-siparisi" turIster={yazar} tazeleniyor={tazeleniyor} yenilendi={listeyiTazele} tabloda={() => { bolumYaz('logo-eksik'); araYaz(''); }} /> } : {})}
        {...(yazar ? { birincil: { etiket: 'Yeni sipariş', simge: 'plus', yap: () => { yeniSiparisYaz(true); } } } : {})} />
      {degerlendir && degerlendir.siparisId !== null && degerlendir.degerlendirme && (
        <SiparisDegerlendirPenceresi siparisId={degerlendir.siparisId} siparisNo={siparisEtiketi(degerlendir)} tedarikci={degerlendir.tedarikci}
          degerlendirme={degerlendir.degerlendirme} kapat={() => { degerlendirYaz(null); }} />
      )}
      {yazar && <YeniSiparisPenceresi acik={yeniSiparis} kapat={() => { yeniSiparisYaz(false); }} onaylananlar={hepsi.filter((s) => s.onaylandi)} />}
      {bekleyenler.isError && <DurumKutusu durum="hata" mesaj="Logo'dan eksik gelen siparişler alınamadı" hata={bekleyenler.error} yenile={() => { void bekleyenler.refetch(); }} />}
      {bolum === 'logo-gecmis' ? (
        <>
          <div><Dugme simge="chev-left" onClick={() => { bolumYaz('acik'); }}>Siparişlere dön</Dugme></div>
          <LogoAynaTablosu tur="satin-alma-siparisi" alabilir={yazar} />
        </>
      ) : <>
      {kilit && <KilitliSutunNotu ne="Fiyat sütunları" yetki={YETKI_ADI.satinAlmaFiyati} />}
      <Tablo key={tabloSurumu} {...(toplu ? { toplu } : {})} kip="kayit" serit={(s) => (logoSatiriMi(s) ? BEKLEYEN_HALI[s.hal].ton : siparisSeridi(s))} satirTuru={(s) => ((logoSatiriMi(s) ? s.logoKalemi : s.kalemi) ? 'kalem' : undefined)}
        izgara={izgara.izgara} etiket="Siparişler" sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(s) => s.anahtar}
        satirSec={satiriAc}
        altSatirlar={kalemSatirlari}
        {...(hepsi.some((s) => s.grup) ? { ayrinti: (s: ListeSatiri) => (!logoSatiriMi(s) && s.grup && !s.kalemi ? <SiparisGrubuKarti grupId={s.grup.id} yazar={yazar} /> : null) } : {})}
        siralama={siralama} siralamaDegistir={siralamaYaz}
        bosMesaj={hepsi.length + belgeler.length === 0 ? 'Henüz verilmiş sipariş yok.' : 'Bu süzgece uyan sipariş yok.'}
        arac={{
          arama: { deger: ara, degistir: araYaz, etiket: 'Siparişlerde ara', yerTutucu: 'No, tedarikçi, talep, proje, kalem' },
          sol: <KaynakSuzgeci dardaPencerede secili={kaynak} sec={kaynakYaz} />,
          csv: { ad: 'siparisler', satirlar: gorunen },
          gorunum: { anahtar: 'satin-alma-siparisler', gruplar: GRUPLAR, varsayilanGrup: 'yok' },
          // 4547: durum çipleri sayısıyla (Talepler gibi); tedarikçi süzgeci Tedarikçi sütununun başlık menüsünde.
          suzgec: { etiket: 'Durum', secili: bolum, sec: (d) => { bolumYaz(d as Bolum); },
            secenekler: secenekler.map(([k, l, n]) => ({ deger: k, baslik: `${l} ${String(n)}` })) },
          ...izgara.arac,
        }} />
      </>}
      <BelgePenceresi baslik="Satınalma Sipariş Emri" html={!belge || kilit ? null : logoSatiriMi(belge) ? logoBelgesininEmri(belge, logo.data?.logo ?? null)
        : siparisEmriBelgesi(belge, logo.data?.logo ?? null, yazar, logodaKalanSatir(eksigi(belge)))} kapat={() => { belgeYaz(null); }}
        {...(belge && !logoSatiriMi(belge) && belge.onaylandi ? { uyari: <p className="sa-ekran-not sa-belge-uyari" role="note">Sipariş henüz verilmedi: sipariş no "verilince yazılır". Sipariş verilince belge numarasıyla yeniden üretilir.</p> } : {})}
        {...(epostaAcik && belge && !logoSatiriMi(belge) && !belge.onaylandi ? { eposta: () => { epostaYaz({ tur: 'siparis-emri', talepId: belge.talepId, firmaId: Number(belge.supplierId), firma: belge.tedarikci }); belgeYaz(null); } } : {})} />
      <Pencere acik={logoAyrinti !== null} kapat={() => { logoAyrintiYaz(null); }} baslik={`Logo: ${logoAyrinti ? siparisEtiketi(logoAyrinti) || logoAyrinti.talepNo : ''}`}>
        {logoAyrinti && <LogoAyrintisi s={logoAyrinti} o={ozet(logoAyrinti)} okuma={okuma} />}
      </Pencere>
      {malzemesiEklenecek !== null && (
        <TopluMalzemePenceresi tur="satin-alma-siparisi" kapat={() => { malzemesiEklenecekYaz(null); }} bitti={listeyiTazele}
          secili={malzemesiEklenecek.map((s) => (logoSatiriMi(s) ? { satirlar: s.kalemler } : { siparisId: s.siparisId ?? undefined }))} />
      )}
      <Pencere acik={eksigiAcik !== null} kapat={() => { eksigiAcikYaz(null); }} tur="yan" genis baslik={eksigiAcik === null ? 'Eksik' : `${satirNo(eksigiAcik)} eksiği`}
        alt={<Dugme simge="chev-right" onClick={() => { if (eksigiAcik !== null) satiriAc(eksigiAcik); }}>{eksigiAcik !== null && logoSatiriMi(eksigiAcik) ? 'Belgeyi aç' : 'Siparişi aç'}</Dugme>}>
        {eksigiAcik !== null && (logoSatiriMi(eksigiAcik) ? <LogoBelgePenceresi tur="satin-alma-siparisi" logoKayitNo={eksigiAcik.logoKayitNo} />
          : eksigiAcik.siparisId !== null && (
            <SiparisinLogoEksikleri tur="satin-alma-siparisi" siparisId={eksigiAcik.siparisId} durum={siparisKapaliMi(eksigiAcik) ? 'kapali' : 'taslak'} onaylayabilir={false}
              bosMetni="Siparişe girmemiş Logo satırı kalmadı." />
          ))}
      </Pencere>
      <BelgeEpostasiPenceresi istek={eposta} kapat={() => { epostaYaz(null); }} />
      <p className="sa-ekran-not">{`${kilit ? '' : 'Tutarlar ₺, KDV hariç; '}bugün ${fmtDate(bugun)}. Geciken: teslimi bitmemiş ve beklenen teslimi geçmiş sipariş.`}{farkSekmesi
        ? ` Logo'da fark: aynı sipariş satırında CORE mal kabul miktarı ile Logo irsaliye miktarı tutmuyor.${okuma?.sonOkuma ? ` Logo son okuma ${new Date(okuma.sonOkuma).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Istanbul' })}.` : ''}`
        : ''}</p>
    </div>
  );
}
