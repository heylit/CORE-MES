// 4414: Talepler tek tablodur (kullanıcı yazısı 12.12 19:36): ön talepler (fason adım, plan ihtiyacı, satış siparişi) ve bütün talepler aynı
// tabloda, hangi kısımdan geldiği "Talep sebebi" sütununda. Talebe basınca talebin sayfası açılır (TalepSayfasi); ön talep satırında
// "Talebe çevir" ve "Yoksay" durur. RFQ ve sipariş numarası herkese görünür; bağlantı yalnız satın alma okuyabilene (satin-alma.oku).
import { emirIptaliMetni } from './EmirIptali.tsx';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KAPANIS_ADLARI, statuKapanisi } from '#paylasilan/siparis-kapanisi.ts';
import { parcaStatusuMetni } from '#paylasilan/fason-parca-metni.ts';
import type { FasonOnTalep, MusteridenBeklenen, OnTalep, PlanOnTalep, Talebim, TALEP_SEBEPLERI } from '#paylasilan/sozlesme/satin-alma.ts';
import { Dugme, FiltreCipleri, KaynakSuzgeci, kaynakSutunu, LOGO_DURUM_ADI, LogoRozetHucresi, Pencere, Rozet, Simge, Tablo, kayitIziSutunu, useBildirim, useIzgaraListesi, useLogoRozetleri, useTelefon, type FiltreCipi, type RozetTonu, type Sutun } from '../../../ortak/arayuz/index.ts';
import type { KayitKaynagi, LogoBekleyenBelge, LogoBekleyenHali, LogoBekleyenlerCevabi, LogoEksigi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { BEKLEYEN_HALI, LogoAynaTablosu, LogoBelgePenceresi, SiparisinLogoEksikleri, TopluMalzemePenceresi, eksikHucreMetni, eksikHucresi } from '../../logo/disari.ts';
import { logoBelgeNo, logoCsv, logoHucresi, logoSatiri, type LogoSatiri } from '../ekran/logo-satiri.tsx';
import { useYetkiVarMi } from '../fiyat-yetkisi.ts';
import { kisaTalep } from './kisa-talep.tsx';
import type { EskiTalepler } from './eski-talepler.ts';
import { EskiTalepNotu } from './EskiTalepNotu.tsx';
import { kalemNerede, talepTermini } from './nerede.ts';
import { MusteridenBeklenenler, OnTalepAyrintisi, Yoksayilanlar, onTalepAnahtari, onTalepTuru } from './OnTalepler.tsx';
import { aramaAlani, aramadaVar, aramaSozcukleri, beklenenAramasi, eslesenFirmalar, eslesenKalemler, logoAramasi, onTalepAramasi, talepAramasi, talepBasiAramasi, type AramaAlani } from './talep-arama.ts';
import { kalemAdi, kalemHucresi, kalemSatiriMi, kalemSatirlari, TerminHucresi, type TalepKalemi } from './talep-kalem-satiri.tsx';
import { DURUM, beklemeIpucu, beklemeMetni, incelemeRozeti, talepMusteriTermini } from './ortak.ts';
import { useAdresAramasi } from '../../../ortak/veri/adres-aramasi.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { talepEylemi } from './eylem-adresi.ts';
import { onaylarMetni } from './onay-adimlari.ts';
import { OnaylarHucresi } from './OnayAdimlari.tsx';
import { islemSutunu, type SatirIslemi } from '../ekran/islem-sutunu.tsx';
import { statuMetni, useFiyatOnayiPenceresi } from './TalepOnayiBandi.tsx';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { tarihMetni } from '../../../ortak/veri/zaman-metni.ts';
import type { HazirBelge } from '../merkez/belge-pdf.ts';
import { BelgePenceresi } from '../ekran/BelgePenceresi.tsx';

export const SATIN_ALMA_OKUR = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'] as const;
const ONCELIK: Record<NonNullable<Talebim['oncelik']>, { metin: string; ton: RozetTonu }> = {
  acil: { metin: 'Acil', ton: 'hata' }, normal: { metin: 'Normal', ton: 'bilgi' }, dusuk: { metin: 'Düşük', ton: 'pasif' },
};
type Kapsam = 'herkes' | 'benim' | 'sorumlu';
const KAPSAMDA: Record<Exclude<Kapsam, 'herkes'>, (t: Talebim) => boolean> = { benim: (t) => t.benim === true, sorumlu: (t) => t.satinAlmaSorumlusu?.benim === true };
type TalepDurumSuzgeci = 'on' | 'sizde' | 'acik' | 'talep-onayi' | 'satin' | 'yolda' | 'geldi' | 'kapandi' | 'iptal' | 'hepsi';
// 4763: Logo'dan eksik gelenlerin seçenekleri; yalnız karşılığı varken (ya da seçiliyken) çizilir.
type LogoDurumu = 'logo-eksik' | 'logo-cift' | 'logo-gecmis';
// 'musteriden': talep değildir, kendi tablosu vardır; yalnız müşteriden beklenen malzeme varken (ya da seçiliyken) çizilir.
export type Durum = TalepDurumSuzgeci | LogoDurumu | 'musteriden';
// Listenin kaynakları; gelmeyenin sayısı yazılmaz.
export type TalepKaynagi = 'talep' | 'on' | 'logo';
const HEPSI_GELSIN: readonly TalepKaynagi[] = ['talep', 'on', 'logo'];
const DURUM_KAYNAKLARI: Record<Durum, readonly TalepKaynagi[]> = {
  on: ['on'], sizde: ['talep'], acik: HEPSI_GELSIN, 'talep-onayi': ['talep'], satin: ['talep'], yolda: ['talep'], geldi: ['talep'], kapandi: ['talep'], iptal: ['talep', 'logo'], hepsi: HEPSI_GELSIN,
  musteriden: ['on'], 'logo-eksik': ['talep', 'logo'], 'logo-cift': ['logo'], 'logo-gecmis': ['logo'],
};
const BEKLENEN_YOK: readonly MusteridenBeklenen[] = [];
const HEPSI_GELDI: ReadonlySet<TalepKaynagi> = new Set();
const sayili = (ad: string, n: number | null): string => (n === null ? ad : `${ad} ${String(n)}`);
const LOGO_DURUMLARI: readonly (readonly [LogoDurumu, string])[] = [['logo-eksik', 'Eksiği olanlar'], ['logo-cift', 'Çift sayım şüphesi'], ['logo-gecmis', 'Senkron öncesi']];
// Talep olmayacak belge (Logo'da iptal, açık satırı yok) açık iş değildir.
const ACIK_HALLER: ReadonlySet<LogoBekleyenHali> = new Set(['eksik', 'oneri', 'cift-sayim', 'okunamadi']);
// Sizi bekliyor: kendi talebinde onayınızı bekleyen şartlı alternatif (bugünkü kalem grubu talep satırına taşındı).
export const bekleyenIzin = (t: Talebim): number => (t.benim ? t.kalemler.reduce((n, k) => n + (k.sartliAlternatifler ?? []).filter((a) => a.izin === null).length, 0) : 0);
// Rozet dar sütunda üç satıra inmesin diye listede kısa ad yazar; "Kısmi geldi" talebin sayfasındadır.
const listeStatusu = (t: Talebim) => { const k = statuKapanisi(t.statu); return k === null ? statuMetni(t) : KAPANIS_ADLARI[k]; };
const durumGrubu = (t: Talebim): Exclude<TalepDurumSuzgeci, 'on' | 'acik' | 'hepsi'> => (bekleyenIzin(t) > 0 ? 'sizde' : t.durum === 'iptal' ? 'iptal' : t.durum === 'teslim_alindi' ? (statuKapanisi(t.statu) === null ? 'geldi' : 'kapandi') : t.durum === 'siparis_verildi' ? 'yolda' : t.durum === 'talep_onayda' ? 'talep-onayi' : 'satin');
const DURUM_ADI: Record<Exclude<TalepDurumSuzgeci, 'hepsi'>, string> = { on: 'Ön talep', sizde: 'Sizi bekliyor', acik: 'Açık', 'talep-onayi': 'Talep onayında', satin: 'Satın almada', yolda: 'Siparişte', geldi: 'Geldi', kapandi: 'Kapatıldı', iptal: 'İptal' };

// Sunucunun birleştirme kuralının (birlestirmeReddi) "Satın almada" süzgecindeki talepte bilinen kısmı; son sözü sunucu söyler.
function birlesmezNedeni(t: Pick<Talebim, 'durum' | 'birlesme' | 'teklifOzeti' | 'kalemler'>): string | null {
  if (t.birlesme) return `${t.birlesme.no} ile birleştirildi`;
  if ((t.durum !== 'taslak' && t.durum !== 'teklif_isteniyor') || t.teklifOzeti) return 'Teklif istendi; birleştirilemez';
  return t.kalemler.length === 0 ? 'Kalemi yok; birleştirilemez' : null;
}

// "3 kalem · 1 açık · 2 siparişte": kalem kalem nerede olduğu (talep edenin dili; fiyatlı kalem sayısı yok).
export function kalemOzeti(t: Talebim): string {
  const n = t.kalemler.map((k) => kalemNerede(t, k).grup);
  const siparis = n.filter((g) => g === 'yolda').length;
  const geldi = n.filter((g) => g === 'geldi').length;
  const kapandi = n.filter((g) => g === 'kapandi').length;
  const acik = n.filter((g) => g === 'sizde' || g === 'satin').length;
  return [`${String(t.kalemler.length)} kalem`, acik > 0 ? `${String(acik)} açık` : null, siparis > 0 ? `${String(siparis)} siparişte` : null,
    geldi > 0 ? `${String(geldi)} geldi` : null, kapandi > 0 ? `${String(kapandi)} kapatıldı` : null].filter(Boolean).join(' · ');
}

const tedarikciMetni = (t: Talebim): string | null => (t.tedarikciler?.length ? t.tedarikciler.join(', ') : null);
const teklifAdresi = (t: Talebim) => `/satin-alma/talepler?talep=${encodeURIComponent(t.id)}&bolum=quotes`;
const siparisAdresi = (t: Talebim) => `/satin-alma/talepler?talep=${encodeURIComponent(t.id)}&bolum=order`;

export const teklifMetni = (t: Talebim) => (t.teklifOzeti ? `${String(t.teklifOzeti.soruldu)} firma · ${String(t.teklifOzeti.fiyatVeren)} fiyat` : null);
// RFQ no ilk teklif isteğinde verilir; teklif sütunu kaç firmaya sorulduğunu ve kaçının fiyat verdiğini yazar.
function RfqHucresi({ t, baglanti }: { t: Talebim; baglanti: boolean }) {
  if (!t.rfqNo) return null;
  return baglanti ? <Link to={teklifAdresi(t)} className="sa-tl-bag">{t.rfqNo}</Link> : <span>{t.rfqNo}</span>;
}
function SiparisHucresi({ t, baglanti }: { t: Talebim; baglanti: boolean }) {
  const l = (t.siparisler ?? []).filter((s) => s.no !== null);
  if (l.length === 0) return null;
  const ilk = l[0]!.no!;
  const ek = l.length > 1 ? ` +${String(l.length - 1)}` : '';
  return (
    <span className="sa-tl-siparis" title={l.map((s) => s.no).join(', ')}>
      {baglanti ? <Link to={siparisAdresi(t)} className="sa-tl-bag mono">{ilk}</Link> : <span className="mono">{ilk}</span>}
      {ek && <span className="sa-talep-not">{ek}</span>}
    </span>
  );
}

type Sebep = (typeof TALEP_SEBEPLERI)[number];
export const SEBEP_ADI: Record<Sebep, string> = { elle: 'Serbest talep', fason: 'Fason adım', plan: 'Plan ihtiyacı', siparis: 'Satış siparişi', emir: 'Üretim emri' };
// 4708: siparişin sebebi talebinin sebebidir; yalnız serbest olanın adı değişir.
export const SIPARIS_SEBEBI_ADI: Record<Sebep, string> = { ...SEBEP_ADI, elle: 'Serbest sipariş' };
export const SEBEP_SIMGESI = { elle: 'edit', fason: 'wrench', plan: 'box', siparis: 'file', emir: 'layers' } as const;
const talepSebebi = (t: Talebim): Sebep => t.sebep ?? (t.kaynak === 'fason' ? 'fason' : t.uretimEmriNo ? 'emir' : 'elle');
// `kalemi`: talebin altında açılan kalem satırı; hücrelerini talep-kalem-satiri.tsx verir.
export type TalepSatiri = { tur: 'talep'; t: Talebim; kalemi?: TalepKalemi } | { tur: 'on'; o: OnTalep } | { tur: 'logo'; b: LogoSatiri };
const miktarYaz = (m: number | string) => (typeof m === 'string' ? m.replace('.', ',') : m.toLocaleString('tr-TR', { maximumFractionDigits: 4 }));
// 4473 (kullanıcı 14.12): tarihler tam yazılır (20.12.2026); talep tarihi açılış anının tesisteki günüdür.
const gunYaz = tarihMetni;
const acilisGunu = (t: Talebim) => tesisSaati(Date.parse(t.olusturma)).slice(0, 10);
const talepGunu = (t: Talebim) => tarihMetni(acilisGunu(t));
const onBaslik = (o: OnTalep) => (o.kaynak === 'fason' ? `${o.emirNo} Op ${String(o.opNo)}${o.adim ? ` ${o.adim}` : ''}` : `${o.malzeme.kod} · ${o.malzeme.ad}`);
// 4702: ihtiyaç tarihi plandan gelir; boşsa sipariş termini tarih yerine geçmez, yalnız bilgi olarak yazılır.
export const onTermini = (o: OnTalep): string | null => (o.kaynak === 'plan' ? null : o.musteriTermini ?? null);
export const siparisReferansi = (termin: string | null): string | null => (termin === null ? null : `Sipariş termini ${gunYaz(termin)}`);
const ihtiyacHucresi = (gun: string | null | undefined, termin: string | null): ReactNode =>
  (gun ? gunYaz(gun) : termin === null ? null : <small title="Müşteri siparişinin termini; ihtiyaç tarihi boş">{siparisReferansi(termin)}</small>);
// 5455: parçanın kodu hangi operasyondan çıktığını söylemez.
const onParca = (o: FasonOnTalep): string | null => [o.parca?.kod, o.parcaHali && parcaStatusuMetni(o.parcaHali)].filter(Boolean).join(' · ') || null;
// 4433: ön talebin Kalemler hücresi miktar ve kaynağın numarası; gereken tarih İhtiyaç tarihi sütunundadır.
const onKalem = (o: OnTalep) => [`${miktarYaz(o.miktar)} ${o.birim}`,
  o.kaynak === 'fason' ? onParca(o) : o.kaynak === 'plan' ? (o.emirler.length ? o.emirler[0]! + (o.emirler.length > 1 ? ` +${String(o.emirler.length - 1)}` : '') : null) : o.siparisNo,
].filter(Boolean).join(' · ');
const ONCELIK_SIRASI: Record<NonNullable<Talebim['oncelik']>, number> = { acil: 0, normal: 1, dusuk: 2 };
// Sıralama değeri gösterilen metinden farklı olanlar: ihtiyaç tarihi ISO, öncelik önem sırası, kalem sayısı sayı.
// 4571 (kullanıcı 17.12 08:00Z): son açılan talep en üstte. Ön talep henüz açılmamıştır, talep tarihi yoktur: iki yönde de açılmış
// taleplerin altında kalır (boş değer sonda).
const IZ_SUTUNU = kayitIziSutunu<TalepSatiri>((x) => (x.tur === 'talep' ? x.t.iz : null));
const SIRA_DEGERI = {
  kayitIzi: IZ_SUTUNU.siraDegeri!,
  tarih: (x: TalepSatiri) => (x.tur === 'talep' ? x.t.olusturma : x.tur === 'logo' ? x.b.tarih : null),
  ihtiyac: (x: TalepSatiri) => (x.tur === 'talep' ? x.t.ihtiyacTarihi : x.tur === 'logo' ? x.b.termin : x.o.gerekenTarih) ?? null,
  termin: (x: TalepSatiri) => (x.tur === 'talep' ? talepTermini(x.t)?.gun ?? null : null),
  oncelik: (x: TalepSatiri) => (x.tur === 'talep' && x.t.oncelik ? ONCELIK_SIRASI[x.t.oncelik] : null),
  kalem: (x: TalepSatiri) => (x.tur === 'talep' ? x.t.kalemler.length : x.tur === 'logo' ? x.b.kalemler.length : null),
};
// 4473: yeni açılan talep üstte; kullanıcı başka sütuna göre sıralayabilir.
const ILK_SIRALAMA = { alan: 'tarih', yon: 'azalan' } as const;
const birlesmezSatir = (x: TalepSatiri) => (x.tur === 'talep' ? birlesmezNedeni(x.t) : null);
const satirAnahtari = (x: TalepSatiri) => (x.tur === 'talep' ? (x.kalemi ? `${x.t.id}#${String(x.kalemi.sira)}` : x.t.id) : x.tur === 'logo' ? x.b.anahtar : `on-${onTalepAnahtari(x.o)}`);
// Logo'daki belgenin sebebi bilinmez; talep olunca belli olur.
const sebebi = (x: TalepSatiri): Sebep | null => (x.tur === 'talep' ? talepSebebi(x.t) : x.tur === 'logo' ? null : x.o.kaynak);
// Ön talep henüz kayıt değildir, kaynağı yoktur.
const kaynagi = (x: TalepSatiri): KayitKaynagi | null => (x.tur === 'on' ? null : x.tur === 'logo' || x.t.logodanAlindi === true ? 'logo' : 'core');
// Taslaktaki talebe Logo'nun eksik satırı kendiliğinden girer; bitmiş ya da iptal talebe girmez.
export const logoEklemeDurumu = (t: Talebim): 'taslak' | 'islemde' | 'kapali' => (t.durum === 'taslak' ? 'taslak' : ['siparis_verildi', 'teslim_alindi', 'iptal'].includes(t.durum) ? 'kapali' : 'islemde');

// 4532 (kullanıcı 16.12): firmasız boş Teklif Talep Formu; kayıtlı olmayan tedarikçiye elden ya da kendi postasıyla verilir. Talebin bütün
// kalemlerini taşır, Tedarikçi kutusu elle doldurulur. Formu sunucu üretir (firmalı formla aynı düzen); iptal ve kalemsiz talepte yok.
export const genelFormVar = (t: Talebim): boolean => t.durum !== 'iptal' && t.kalemler.length > 0;
// 4551 madde 2: genel (firmasız) form da firmalı formla aynı pencerede açılır; yanda düzenleme paneli, Yazdır / PDF panelde yazılanı basar.
function GenelFormHucresi({ t }: { t: Talebim }) {
  const [acik, acikYaz] = useState(false);
  if (!genelFormVar(t)) return null;
  const belge: HazirBelge = { html: '', pdf: { tur: 'teklif-talebi', talepId: t.id, firmaId: null, no: t.rfqNo ?? t.no }, formTalepId: t.id,
    kilitli: ['onayda', 'siparis_verildi', 'teslim_alindi', 'iptal'].includes(t.durum) };
  return (
    <>
      <button type="button" className="sa-tl-genel-form" title="Genel satın alma teklif talep formu: düzenle ve PDF al"
        onClick={(e) => { e.stopPropagation(); acikYaz(true); }}><Simge ad="file" boyut="k" /> Form</button>
      {/* Pencere tabloya taşınır (portal); tıklama satırı açmasın. */}
      <span className="sa-tl-pencere-kabi" onClick={(e) => { e.stopPropagation(); }}>
        <BelgePenceresi baslik={`Genel Teklif Talep Formu · ${t.rfqNo ?? t.no}`} html={acik ? belge : null} kapat={() => { acikYaz(false); }} />
      </span>
    </>
  );
}

// 4417: talebin o anki adımının tuşu Talep hücresinin altında; basmak talebin sayfasını açmaz, yalnız hedefe gider.
// 4557: teklif fiyat onayında satırda iki düğme: Onayla ve Reddet; ikisi de karar penceresini açar.
// 4665: talep onayında tek düğme (1. onayı ver, İncele ve onayla, Beklemeden onayla) talebin sayfasını açar; karar sayfadaki bantta verilir, satırdan karar yazılmaz.
function talepIslemi(t: Talebim, islemler: readonly string[], git: (adres: string) => void, onayAc: (t: Talebim, odak: 'onay' | 'ret') => void): SatirIslemi[] {
  const e = talepEylemi(t, islemler);
  if (!e) return [];
  if (e.etiket === 'Teklifi onayla') {
    return [
      { etiket: 'Onayla', simge: 'check', ad: `${t.no} fiyatı onayla`, yap: () => { onayAc(t, 'onay'); } },
      { etiket: 'Reddet', simge: 'x', ton: 'ret', ad: `${t.no} fiyatı reddet`, yap: () => { onayAc(t, 'ret'); } },
    ];
  }
  return [{ etiket: e.etiket, simge: e.simge, yap: () => { git(e.adres); } }];
}

export function TalepDurumu({ t, kisa = false }: { t: Talebim; kisa?: boolean }) {
  const i = incelemeRozeti(t);
  if (!i) return <Rozet ton={t.statu === 'teklif_onaylandi' ? 'tamam' : statuKapanisi(t.statu) !== null ? 'pasif' : DURUM[t.durum].ton}>{kisa ? listeStatusu(t) : statuMetni(t)}</Rozet>;
  return <span className="sa-tl-durum" title={beklemeIpucu(i)}><Rozet ton={i.ton}>{i.metin}</Rozet>{i.bekleyenGun !== null && <span className="sa-talep-not">{beklemeMetni(i.bekleyenGun)}</span>}</span>;
}

// Kalemleri birlikte açılan en çok talep: aramayla kendiliğinden ve menüden.
const KENDILIGINDEN_ACILAN = 20;
const TOPLU_ACILAN = 100;
// Eski talepler de okununca binlerce satır bir arada çizilmesin diye liste sayfalanır; en yeni 500 talep tek sayfadır.
const SAYFA_BOYU = 500;
// Sınırı bu kadar aşan liste bölünmez: 500 talebin yanındaki birkaç ön talep ikinci sayfaya düşmesin.
const SAYFA_PAYI = 50;
export interface SayfaYeri { imza: string; sayfa: number }
export const ILK_SAYFA: SayfaYeri = { imza: '', sayfa: 1 };

const talepteYazan = (t: Talebim) => [listeStatusu(t), incelemeRozeti(t)?.metin, t.oncelik ? ONCELIK[t.oncelik].metin : null, SEBEP_ADI[talepSebebi(t)], emirIptaliMetni(t.emirIptali)];
// Satırın aranan metni kayıt değişmedikçe bir kez kurulur: binlerce eski talepte her harfte yeniden kurmak yazmayı yavaşlatır.
const aramaMetinleri = new WeakMap<object, AramaAlani>();
function aranan(x: TalepSatiri): AramaAlani {
  const kayit = x.tur === 'talep' ? x.t : x.tur === 'on' ? x.o : x.b;
  const hazir = aramaMetinleri.get(kayit);
  if (hazir !== undefined) return hazir;
  const a = x.tur === 'logo' ? aramaAlani(logoAramasi(x.b), [logoCsv('durum', x.b)])
    : x.tur === 'on' ? aramaAlani(onTalepAramasi(x.o), [onBaslik(x.o), 'Ön talep', SEBEP_ADI[x.o.kaynak]])
      : aramaAlani(talepAramasi(x.t, acilisGunu(x.t)), talepteYazan(x.t));
  aramaMetinleri.set(kayit, a);
  return a;
}

export function TalepListesi({ talepler, onTalepler, musteriden = BEKLENEN_YOK, logo: logodan = null, yukleniyor, gelmeyen = HEPSI_GELDI, durum, durumYaz, sec, cevir, yoksay, birlestir, eski, yer }: {
  talepler: readonly Talebim[]; onTalepler: readonly OnTalep[]; musteriden?: readonly MusteridenBeklenen[]; yukleniyor: boolean; sec: (t: Talebim) => void;
  gelmeyen?: ReadonlySet<TalepKaynagi>;
  // 4763: eksiği yüzünden henüz talep olmamış Logo belgeleri ve taleplerin Logo'da kalan satırları; okuyamayanda null.
  logo?: { veri: LogoBekleyenlerCevabi; belgeAc: (b: LogoBekleyenBelge) => void; tazele: () => void } | null;
  durum: Durum; durumYaz: (d: Durum) => void;
  cevir: ((l: readonly OnTalep[]) => void) | null; yoksay: ((o: FasonOnTalep | PlanOnTalep) => void) | null;
  // 2414 a: talepleri birleştirme satin-alma.yaz'dadır; yalnız "Satın almada" süzgecinde seçilir (birleşebilen durumlar).
  birlestir: ((l: readonly Talebim[]) => void) | null;
  // En yeni 500'den eski talepler; okunmuş olanları `talepler`in içindedir.
  eski?: EskiTalepler;
  // Sayfa numarası ekranda durur: talebi açıp dönen kişi aynı sayfada kalır.
  yer?: readonly [SayfaYeri, (y: SayfaYeri) => void];
}) {
  const satinAlma = useYetkiVarMi(SATIN_ALMA_OKUR) === true;
  const satinAlmaYazar = useYetkiVarMi(['satin-alma.yaz']) === true;
  const islemler = useOturum().data?.islemler ?? [];
  const git = useNavigate();
  const { bildir } = useBildirim();
  const onay = useFiyatOnayiPenceresi();
  const [kapsam, kapsamYaz] = useState<Kapsam>('herkes');
  const logoVerisi = logodan?.veri ?? null;
  const malzemeYazar = useYetkiVarMi(['malzemeler.yaz']) === true;
  const [eksigiAcik, eksigiAcikYaz] = useState<TalepSatiri | null>(null);
  const [malzemesiEklenecek, malzemesiEklenecekYaz] = useState<readonly TalepSatiri[] | null>(null);
  // Basılan "Hepsinde göster" kalkınca odak arama kutusuna döner.
  const kap = useRef<HTMLDivElement>(null);
  const [ara, araYaz] = useAdresAramasi();
  const [kaynak, kaynakYaz] = useState<KayitKaynagi | ''>('');
  const hepsi = useMemo<TalepSatiri[]>(() => [...onTalepler.map((o) => ({ tur: 'on' as const, o })), ...talepler.map((t) => ({ tur: 'talep' as const, t })),
    ...(logoVerisi?.belgeler ?? []).map((b) => ({ tur: 'logo' as const, b: logoSatiri(b) }))], [talepler, onTalepler, logoVerisi]);
  const logoEksikleri = useMemo(() => new Map((logoVerisi?.eksikler ?? []).map((x) => [x.siparisId, x.eksik])), [logoVerisi]);
  const eksigi = (x: TalepSatiri): LogoEksigi | null => (x.tur === 'logo' ? x.b.eksik : x.tur === 'talep' && x.t.sayi !== undefined ? logoEksikleri.get(x.t.sayi) ?? null : null);
  // Ön talebin sahibi yoktur (sistem önerir), Logo belgesininki bilinmez; "Benim"de yalnız kişinin kendi talepleri.
  const kapsamda = useMemo(() => hepsi.filter((x) => kapsam === 'herkes' || (x.tur === 'talep' && KAPSAMDA[kapsam](x.t))), [hepsi, kapsam]);
  const uyar = (x: TalepSatiri, d: Durum): boolean => {
    if (d === 'logo-gecmis' || d === 'musteriden') return false;
    if (d === 'logo-eksik') return x.tur === 'logo' ? x.b.hal === 'eksik' : eksigi(x) !== null;
    if (x.tur === 'logo') return d === 'hepsi' || (d === 'acik' ? ACIK_HALLER.has(x.b.hal) : d === 'iptal' ? x.b.hal === 'iptal' : d === 'logo-cift' && x.b.hal === 'cift-sayim');
    if (d === 'logo-cift') return false;
    if (x.tur === 'on') return d === 'on' || d === 'acik' || d === 'hepsi';
    const t = x.t;
    return d === 'hepsi' ? true : d === 'on' ? false : d === 'acik' ? ['sizde', 'talep-onayi', 'satin', 'yolda'].includes(durumGrubu(t)) : durumGrubu(t) === d;
  };
  // Ekranda yazan durum, sebep ve öncelik adları da aranır; kayıttaki değerleri `talep-arama.ts` verir.
  const sozcukler = aramaSozcukleri(ara);
  const aramayaUyar = (x: TalepSatiri) => (kaynak === '' || kaynagi(x) === kaynak) && (sozcukler.length === 0 || aramadaVar(sozcukler, aranan(x)));
  const firmalari = (t: Talebim) => eslesenFirmalar(sozcukler, t, () => aramaAlani(talepAramasi(t, acilisGunu(t), false), talepteYazan(t))).join(', ');
  const beklenenler = musteriden.filter((x) => sozcukler.length === 0 || aramadaVar(sozcukler, aramaAlani(beklenenAramasi(x), ['Müşteriden beklenen'])));
  const satirlar = kapsamda.filter((x) => uyar(x, durum) && aramayaUyar(x));
  // Aranan talep başka durumdaysa kişi "böyle talep yok" sanmasın.
  const baskaDurumda = sozcukler.length > 0 && satirlar.length === 0 ? kapsamda.filter(aramayaUyar).length : 0;
  // "Benim"de yalnız kişinin kendi talepleri sayılır; öteki kaynakların eksiği o sayıyı değiştirmez.
  const bilinir = (l: readonly TalepKaynagi[]) => !l.some((k) => gelmeyen.has(k) && (kapsam === 'herkes' || k === 'talep'));
  const say = (d: Durum): number | null => (!bilinir(DURUM_KAYNAKLARI[d]) ? null : d === 'logo-gecmis' ? logoVerisi?.senkronOncesi ?? 0 : d === 'musteriden' ? musteriden.length : kapsamda.filter((x) => uyar(x, d)).length);
  const durumlar: FiltreCipi<Durum>[] = [...(['on', 'sizde', 'acik', 'talep-onayi', 'satin', 'yolda', 'geldi', 'kapandi', 'iptal', 'hepsi'] as const)
    // Talep açan "Ön talep" süzgecini ön talep kalmasa da görür: Yoksayılanlar o süzgecin altındadır.
    .filter((d) => (d !== 'sizde' || (say('sizde') ?? 0) > 0) && ((d !== 'talep-onayi' && d !== 'kapandi') || d === durum || (say(d) ?? 0) > 0) && (d !== 'on' || onTalepler.length > 0 || cevir !== null))
    .map((d) => ({ deger: d, baslik: sayili(d === 'hepsi' ? 'Hepsi' : DURUM_ADI[d], say(d)) })),
  ...(musteriden.length > 0 || durum === 'musteriden' ? [{ deger: 'musteriden' as const, baslik: sayili('Müşteriden beklenen', say('musteriden')) }] : []),
  ...LOGO_DURUMLARI.filter(([d]) => d === durum || (say(d) ?? 0) > 0).map(([d, ad]) => ({ deger: d, baslik: sayili(ad, say(d)) }))];
  const kapsamlar: FiltreCipi<Kapsam>[] = [
    { deger: 'herkes', baslik: sayili('Herkes', gelmeyen.size > 0 ? null : hepsi.length) },
    { deger: 'benim', baslik: sayili('Benim', gelmeyen.has('talep') ? null : talepler.filter(KAPSAMDA.benim).length) },
    // Yalnız bir kategorinin satın alma sorumlusuna görünür; ötekinde hep boş dönen bir süzgeç olurdu.
    ...(kapsam === 'sorumlu' || talepler.some(KAPSAMDA.sorumlu) ? [{ deger: 'sorumlu' as const, baslik: sayili('Sorumlusu benim', talepler.filter(KAPSAMDA.sorumlu).length) }] : []),
  ];
  const onIslemleri = (o: OnTalep): (SatirIslemi | null)[] => (cevir ? [
    { etiket: 'Talebe çevir', simge: 'edit', yap: () => { cevir([o]); } },
    yoksay && o.kaynak !== 'siparis' ? { etiket: 'Yoksay', simge: 'x', yalnizSimge: true, yap: () => { yoksay(o); } } : null,
  ] : []);
  // `alan`: Logo belgesinin o sütunda gösterilen alanı (ekran/logo-satiri.tsx); verilmeyen sütun belgede boştur.
  const talepte = (f: (t: Talebim) => ReactNode, on: (o: OnTalep) => ReactNode, alan?: string) => (x: TalepSatiri): ReactNode =>
    (x.tur === 'talep' ? f(x.t) : x.tur === 'on' ? on(x.o) : alan === undefined ? null : logoHucresi(alan, x.b));
  const talepteCsv = (f: (t: Talebim) => string | null, on: (o: OnTalep) => string | null, alan?: string) => (x: TalepSatiri): string | null =>
    (x.tur === 'talep' ? f(x.t) : x.tur === 'on' ? on(x.o) : alan === undefined ? null : logoCsv(alan, x.b));
  // 4763: neyin eksik olduğu; yalnız Logo'da eksiği olan varken çizilir.
  const eksikSutunu: Sutun<TalepSatiri> = { anahtar: 'eksik', baslik: 'Eksik', sirala: true, kirilmaz: true, kartta: true, bossaGizle: true, csv: (x) => eksikHucreMetni(eksigi(x)),
    hucre: (x) => (x.tur === 'on' ? null
      : eksikHucresi({ no: x.tur === 'logo' ? logoBelgeNo(x.b) : x.t.no, eksik: eksigi(x), bekleyen: x.tur === 'logo' ? x.b : null, ac: () => { eksigiAcikYaz(x); } })) };
  const ustSutunlar: Sutun<TalepSatiri>[] = [
    // Ön talebin numarası yoktur; CSV ve seçim kutusunun adı ön talebin başlığını taşır ("Seç: UE-000031 Op 30 ...").
    { anahtar: 'no', baslik: 'Talep no', sirala: true, mono: true, kirilmaz: true, sabit: 'sol', hucre: talepte((t) => t.no, () => <span className="sa-talep-not">—</span>, 'no'), csv: talepteCsv((t) => t.no, onBaslik, 'no') },
    // Kaynak süzgeci tablonun üstündedir; sütun yer kaplamasın diye kapalı gelir, Görünüm menüsünden açılır.
    { ...kaynakSutunu(kaynagi), sirala: true, ilkGizli: true },
    // 4433: her bilgi kendi sütununda; hücre tek satırdır. Sığmayan sütunlar kayar (Talep no solda, İşlem sağda sabit), dar ekranda gizlenmez.
    { anahtar: 'talep', baslik: 'Talep', sirala: true, kes: true, kartta: true, csv: talepteCsv((t) => t.baslik, onBaslik, 'konu'), hucre: talepte((t) => (
      <>
        <span className="sa-tl-tek">
          {bekleyenIzin(t) > 0 && <span className="sa-talep-uyari" role="img" aria-label="Alternatif onayınızda" title="Alternatif onayınızda"><Simge ad="alert" boyut="k" /></span>}
          <b>{t.baslik}</b>
        </span>
        {firmalari(t) !== '' && <span className="sa-talep-not sa-tl-firma" title={firmalari(t)}>{firmalari(t)}</span>}
      </>
    ), (o) => <b>{onBaslik(o)}</b>, 'konu') },
    // 4507 (madde 6), 4665: taslak talep İşlemde; onayda bekleyen talep süre dolunca İşleme alınmadı ve bekleme günü (CSV'de aynı metin).
    { anahtar: 'durum', baslik: 'Durum', sirala: true, kirilmaz: true, kartRozet: true, csv: talepteCsv((t) => {
      const i = incelemeRozeti(t);
      return i === null ? listeStatusu(t) : i.bekleyenGun === null ? i.metin : `${i.metin} (${beklemeMetni(i.bekleyenGun)})`;
    }, () => 'Ön talep', 'durum'),
      hucre: talepte((t) => <TalepDurumu t={t} kisa />, () => <Rozet ton="pasif" gorunum="cizgi">Ön talep</Rozet>, 'durum') },
    // Eksiği olanların süzgecinde aranan bilgi budur, Durum'un yanındadır.
    ...(durum === 'logo-eksik' ? [eksikSutunu] : []),
    { anahtar: 'ihtiyac', baslik: 'İhtiyaç tarihi', sirala: true, kirilmaz: true, kartta: true, csv: talepteCsv((t) => t.ihtiyacTarihi ?? null, (o) => o.gerekenTarih ?? null, 'beklenen'),
      suzgecMetni: (x) => { const g = SIRA_DEGERI.ihtiyac(x); return g ? gunYaz(g) : null; },
      hucre: talepte((t) => ihtiyacHucresi(t.ihtiyacTarihi, talepMusteriTermini(t)), (o) => ihtiyacHucresi(o.gerekenTarih, onTermini(o)), 'beklenen') },
    // Termin tedarikçiye verilen siparişin teslim günüdür, müşterinin termini değil.
    { anahtar: 'termin', baslik: 'Termin tarihi', sirala: true, kirilmaz: true, kartta: true, csv: SIRA_DEGERI.termin,
      suzgecMetni: (x) => { const g = SIRA_DEGERI.termin(x); return g ? gunYaz(g) : null; }, hucre: talepte((t) => (talepTermini(t) === null ? null : <TerminHucresi t={t} />), () => null) },
    // 1. onay (planlama) ve 2. onay tek sütunda; onayın hâline göre süzmek Durum sütunundadır.
    { anahtar: 'onaylar', baslik: 'Onaylar', kirilmaz: true, kartta: true, bossaGizle: true, suzgecsiz: true, csv: talepteCsv((t) => onaylarMetni(t.onayAdimlari), () => null),
      hucre: talepte((t) => (t.onayAdimlari ? <OnaylarHucresi l={t.onayAdimlari} /> : null), () => null) },
    { anahtar: 'tarih', baslik: 'Talep tarihi', sirala: true, kirilmaz: true, kartta: true, csv: (x) => (x.tur === 'logo' ? gunYaz(x.b.tarih) : talepteCsv(talepGunu, () => null)(x)), suzgecMetni: (x) => (x.tur === 'logo' ? gunYaz(x.b.tarih) : talepteCsv(talepGunu, () => null)(x)),
      hucre: talepte((t) => <time dateTime={t.olusturma}>{talepGunu(t)}</time>, () => null, 'tarih') },
    // 4898: yalnız listede emri iptal edilmiş talep varken çizilir; başlık menüsündeki değer listesinden süzülür.
    { anahtar: 'emir-iptali', baslik: 'Emir durumu', sirala: true, kirilmaz: true, kartta: true, bossaGizle: true, csv: talepteCsv((t) => emirIptaliMetni(t.emirIptali), () => null),
      hucre: talepte((t) => { const m = emirIptaliMetni(t.emirIptali); return m === null ? null : <Rozet ton="uyari">{m}</Rozet>; }, () => null) },
    ...(durum === 'logo-eksik' ? [] : [eksikSutunu]),
    // Aramayla bulunan talebin firması görülebilsin diye; ikisi de yalnız alan geldiyse (sunucu yetkiliye yollar) vardır ve kapalı başlar.
    ...(talepler.some((t) => t.tedarikciler !== undefined) ? [{ anahtar: 'tedarikci', baslik: 'Tedarikçiler', sirala: true, kes: true, kartta: true, ilkGizli: true, csv: talepteCsv((t) => tedarikciMetni(t), () => null),
      hucre: talepte((t) => (tedarikciMetni(t) === null ? null : <span title={`Teklif istenen ve sipariş verilen firmalar: ${tedarikciMetni(t)!}`}>{tedarikciMetni(t)}</span>), () => null) }] : []),
    ...(talepler.some((t) => t.musteri !== undefined) ? [{ anahtar: 'musteri', baslik: 'Müşteri', sirala: true, kes: true, kartta: true, ilkGizli: true, csv: talepteCsv((t) => t.musteri ?? null, () => null),
      hucre: talepte((t) => t.musteri ?? null, () => null) }] : []),
    // 4507: emirli talepte emrin projesi; yalnız listede projeli talep varken çizilir.
    { anahtar: 'proje', baslik: 'Proje', sirala: true, kes: true, kartta: true, bossaGizle: true, csv: talepteCsv((t) => t.proje?.kod ?? null, () => null),
      hucre: talepte((t) => (t.proje ? <span title={t.proje.ad}>{t.proje.kod}</span> : null), () => null) },
    { anahtar: 'kalem', baslik: 'Kalemler', sirala: true, kes: true, kartta: true, csv: talepteCsv(kalemOzeti, onKalem, 'gelen'), hucre: talepte((t) => kalemOzeti(t), (o) => onKalem(o), 'gelen') },
    // Ön talebin hesabı (firma, gidiş, stok); yalnız listede ön talep varken çizilir.
    { anahtar: 'ayrinti', baslik: 'Ön talep ayrıntısı', kes: true, kartta: true, kartTamSatir: true, bossaGizle: true, suzgecsiz: true, csv: false,
      hucre: talepte(() => null, (o) => <span className="sa-tl-ayrinti"><OnTalepAyrintisi o={o} talepler={talepler} talepteGit={sec} /></span>) },
    { anahtar: 'eden', baslik: 'Talep eden', sirala: true, kes: true, kartta: true, csv: talepteCsv((t) => t.talepEdenAdi ?? null, () => null), hucre: talepte((t) => (
      <span className="sa-tl-eden">{t.talepEdenAdi}{t.benim && <Rozet ton="bilgi" gorunum="cizgi">Siz</Rozet>}</span>
    ), () => null) },
    { anahtar: 'oncelik', baslik: 'Öncelik', sirala: true, kirilmaz: true, kartta: true, csv: talepteCsv((t) => (t.oncelik ? ONCELIK[t.oncelik].metin : null), () => null),
      hucre: talepte((t) => (t.oncelik && t.oncelik !== 'normal' ? <Rozet ton={ONCELIK[t.oncelik].ton} gorunum="cizgi">{ONCELIK[t.oncelik].metin}</Rozet> : t.oncelik ? ONCELIK[t.oncelik].metin : null), () => null) },
    { anahtar: 'sebep', baslik: 'Talep sebebi', sirala: true, kirilmaz: true, kartta: true, csv: (x) => { const n = sebebi(x); return n === null ? null : SEBEP_ADI[n]; },
      hucre: (x) => { const n = sebebi(x); return n === null ? null : <span className="sa-tl-sebep"><Simge ad={SEBEP_SIMGESI[n]} boyut="k" />{SEBEP_ADI[n]}</span>; } },
    // 4543 a: talebin kategorisi (ayardaki liste ya da serbest ad); kategorisiz talepte boş. Sütun süzgeci değere göre süzer.
    { anahtar: 'kategori', baslik: 'Kategori', sirala: true, kirilmaz: true, kartta: true, csv: talepteCsv((t) => t.kategori ?? null, () => null),
      hucre: talepte((t) => t.kategori ?? null, () => null) },
    { anahtar: 'rfq', baslik: 'RFQ no', sirala: true, mono: true, kirilmaz: true, kartta: true, csv: talepteCsv((t) => t.rfqNo ?? null, () => null), hucre: talepte((t) => <RfqHucresi t={t} baglanti={satinAlma} />, () => null) },
    { anahtar: 'teklif', baslik: 'Teklif', sirala: true, kirilmaz: true, kartta: true, csv: talepteCsv(teklifMetni, () => null), hucre: talepte(teklifMetni, () => null) },
    // Belge ucu satin-alma.yaz ister; yetkisi olmayana sütun çizilmez.
    ...(satinAlmaYazar ? [{ anahtar: 'genel-form', baslik: 'Genel teklif formu', kirilmaz: true, kartta: true, suzgecsiz: true, csv: false as const,
      hucre: talepte((t) => <GenelFormHucresi t={t} />, () => null) }] : []),
    { anahtar: 'siparis', baslik: 'Sipariş no', sirala: true, kirilmaz: true, kartta: true, csv: talepteCsv((t) => (t.siparisler ?? []).map((s) => s.no).filter(Boolean).join(' ') || null, () => null),
      hucre: talepte((t) => <SiparisHucresi t={t} baglanti={satinAlma} />, () => null) },
    // Rozet yalnız çizilen sayfanın taleplerine sorulur; hücre sayfa belli olunca dolar (cizilenSutunlar).
    ...(satinAlma ? [{ anahtar: 'logo', baslik: 'Logo', kirilmaz: true, kartta: true, suzgecsiz: true, hucre: talepte(() => null, () => null, 'logo') }] : []),
    // 5047: ön talebi sistem önerir, Logo belgesinin açanı bilinmez; ikisinde çizgi.
    { ...IZ_SUTUNU, sirala: true },
    islemSutunu<TalepSatiri>((x) => (x.tur === 'talep' ? talepIslemi(x.t, islemler, (a) => { void git(a); }, onay.ac) : x.tur === 'on' ? onIslemleri(x.o) : [])),
  ];
  const sutunlar = ustSutunlar.map((s): Sutun<TalepSatiri> => {
    const { csv } = s;
    return {
      ...s, hucre: (x) => (kalemSatiriMi(x) ? kalemHucresi(s.anahtar, x) : s.hucre(x)),
      // Kesilen hücrenin ipucu bu değerdir: kalem satırında talebin başlığını değil kalemin adını söyler.
      ...(typeof csv === 'function' ? { csv: (x: TalepSatiri) => (!kalemSatiriMi(x) ? csv(x) : s.anahtar === 'talep' ? kalemAdi(x) : null) } : {}),
    };
  });
  // 4433 (kullanıcı 06:17 "ortak tablo yapısında olsun"): ortak veri ızgarası; başlık menüsünde sıralama, süzgeç ve değer listesi,
  // sütun genişliği, sırası, sabitleme ve gizleme (4070, 4284). Kimin/Durum çipleri ve arama ızgaradan önce süzer.
  const izgara = useIzgaraListesi<TalepSatiri>({ anahtar: 'satin-alma-talepler', sutunlar, satirlar, degerListesi: true, siraDegeri: SIRA_DEGERI,
    ilkSiralama: ILK_SIRALAMA });
  // Arama ya da süzgeç değişince ilk sayfaya dönülür.
  const suzgecImzasi = JSON.stringify([ara, durum, kapsam, kaynak, izgara.izgara.suzgec?.degerler, izgara.izgara.suzgec?.secim]);
  const icYer = useState(ILK_SAYFA);
  const [sayfaYeri, sayfaYeriYaz] = yer ?? icYer;
  const sayfaBoyu = izgara.satirlar.length <= SAYFA_BOYU + SAYFA_PAYI ? SAYFA_BOYU + SAYFA_PAYI : SAYFA_BOYU;
  const sayfa = sayfaYeri.imza === suzgecImzasi ? Math.min(sayfaYeri.sayfa, Math.max(1, Math.ceil(izgara.satirlar.length / sayfaBoyu))) : 1;
  const cizilen = izgara.satirlar.slice((sayfa - 1) * sayfaBoyu, sayfa * sayfaBoyu);
  // 4540 (6): Logo durumu (giden kutusu ya da Logo'dan alınan talep); rozet satın almayı görene, çizilen satırlar için.
  const sorulan = new Set(cizilen.flatMap((x) => (x.tur === 'talep' && x.t.sayi !== undefined ? [x.t.sayi] : [])));
  const logo = useLogoRozetleri('talep', [...sorulan], satinAlma);
  const logoBilgisi = (t: Talebim) => (t.sayi === undefined ? null : logo.durum(t.sayi));
  const cizilenSutunlar = sutunlar.map((s): Sutun<TalepSatiri> => (s.anahtar !== 'logo' ? s : {
    ...s, hucre: (x) => (kalemSatiriMi(x) || x.tur !== 'talep' ? s.hucre(x) : <LogoRozetHucresi bilgi={logoBilgisi(x.t)} hata={logo.hata} />),
    // Dosya bütün sayfaları yazar; başka sayfadaki talebin rozeti sorulmamıştır, "gönderilmedi" gibi boş bırakılmaz.
    csv: (x) => (kalemSatiriMi(x) ? null : talepteCsv((t) => {
      const b = logoBilgisi(t);
      return b !== null ? LOGO_DURUM_ADI[b.durum] : t.sayi !== undefined && !sorulan.has(t.sayi) ? 'Okunmadı' : null;
    }, () => null, 'logo')(x)),
  }));
  // Kalemler kapalı başlar. Aranan şey yalnız kalemde yazıyorsa talep kendiliğinden açılır; kullanıcının açıp kapattığı satır önce gelir ve
  // arama değişince unutulur.
  const eslesen = new Map(sozcukler.length === 0 ? [] : satirlar.flatMap((x) => {
    const l = x.tur === 'talep' ? eslesenKalemler(sozcukler, aramaAlani(talepBasiAramasi(x.t, acilisGunu(x.t)), talepteYazan(x.t)), x.t.kalemler) : null;
    return l !== null && l.size > 0 ? [[satirAnahtari(x), l] as const] : [];
  }));
  const [elle, elleYaz] = useState<{ ara: string; hepsi: boolean; satir: ReadonlyMap<string, boolean> }>({ ara: '', hepsi: false, satir: new Map() });
  const elleAcilan = elle.ara === ara ? elle.satir : null;
  // Telefonda açılan kayıt uzundur, eşleşen kalem ekranın altında kalır: orada açılmaz, kısa kayda yazılır.
  const telefon = useTelefon();
  // İlk harfler çok talebin kalemiyle eşleşir; hepsi açılsa binlerce satır çizilir ve yazmak yavaşlar.
  const kendiliginden = !telefon && eslesen.size <= KENDILIGINDEN_ACILAN;
  const hepsiAcik = elle.hepsi && izgara.satirlar.length <= TOPLU_ACILAN;
  const acikMi = (k: string) => elleAcilan?.get(k) ?? (hepsiAcik || (kendiliginden && eslesen.has(k)));
  const acikSatir = {
    acik: new Set(cizilen.map(satirAnahtari).filter(acikMi)),
    degistir: (k: string) => { elleYaz({ ara, hepsi: elle.hepsi, satir: new Map(elleAcilan ?? []).set(k, !acikMi(k)) }); },
  };
  const kalemEslesti = (x: TalepSatiri) => x.tur === 'talep' && x.kalemi !== undefined && eslesen.get(x.t.id)?.has(x.kalemi.k) === true;
  // Seçim sütunu yalnız birleşebilen satırların süzgecinde: "Ön talep"te ön talepler (bugünkü kural: yalnız aynı tür), "Satın almada"
  // satın almanın talep birleştirmesi (2414 a). Öteki görünümde seçim sütunu yoktur, sütunlar 1280'de ilk ekranda kalır.
  const onBirlestir = (s: readonly TalepSatiri[]) => {
    const on = s.flatMap((x) => (x.tur === 'on' ? [x.o] : []));
    if (!cevir) return;
    if (on.length < 2) { bildir('uyari', 'En az iki ön talep seçin.'); return; }
    if (new Set(on.map(onTalepTuru)).size > 1) { bildir('uyari', 'Fason adım ile malzeme ihtiyacı ayrı talep olur.'); return; }
    cevir(on);
  };
  const talepBirlestir = (s: readonly TalepSatiri[]) => {
    const l = s.flatMap((x) => (x.tur === 'talep' ? [x.t] : []));
    if (!birlestir) return;
    if (l.length < 2) { bildir('uyari', 'En az iki talep seçin.'); return; }
    birlestir(l);
  };
  const toplu = durum === 'on' && cevir
    ? { eylemler: [{ anahtar: 'on-birlestir', baslik: 'Tek talepte birleştir', simge: 'layers' as const, ton: 'birincil' as const, yap: onBirlestir }] }
    : durum === 'satin' && birlestir
      ? { eylemler: [{ anahtar: 'birlestir', baslik: 'Birleştir', simge: 'layers' as const, ton: 'birincil' as const, yap: talepBirlestir }], buyukSecim: true,
        secilmez: { neden: birlesmezSatir, bildir: (x: TalepSatiri, neden: string) => { bildir('uyari', x.tur === 'talep' ? `${x.t.no}: ${neden}` : neden); } } }
      : durum === 'logo-eksik' && malzemeYazar
        ? { eylemler: [{ anahtar: 'malzeme', baslik: 'Malzemeleri ekle', simge: 'box' as const, yap: malzemesiEklenecekYaz }], buyukSecim: true }
        : undefined;
  const ac = (x: TalepSatiri) => { if (x.tur === 'talep') sec(x.t); else if (x.tur === 'logo') logodan?.belgeAc(x.b); else if (cevir) cevir([x.o]); };
  const ustArac = {
    arama: { deger: ara, degistir: (d: string) => { araYaz(d); elleYaz({ ara: d, hepsi: elle.hepsi, satir: new Map() }); }, yerTutucu: `Talep, proje, kalem,${talepler.some((t) => t.tedarikciler !== undefined) ? ' tedarikçi,' : ''} kişi, emir, sipariş` },
    suzgec: { etiket: 'Durum', secili: durum, sec: (d: string) => durumYaz(d as Durum), secenekler: durumlar },
  };
  const araniyor = sozcukler.length > 0 || kaynak !== '' || izgara.suzuluyor;
  const eskiNotu = eski !== undefined && DURUM_KAYNAKLARI[durum].includes('talep') ? eski : null;
  return (
    <div className="sa-taleplerim" ref={kap}>
      {durum === 'logo-gecmis' ? (
        <>
          <div><Dugme simge="chev-left" onClick={() => { durumYaz('acik'); }}>Taleplere dön</Dugme></div>
          <LogoAynaTablosu tur="satin-alma-talebi" alabilir={satinAlmaYazar} />
        </>
      ) : durum === 'musteriden' ? <MusteridenBeklenenler satirlar={beklenenler} arac={ustArac} /> : <Tablo
        etiket="Talepler" kip={toplu && durum !== 'logo-eksik' ? 'kaydir' : 'kayit'} kisa={kisaTalep(logoBilgisi, (t) => [...eslesen.get(t.id) ?? []])} sutunlar={cizilenSutunlar} satirlar={cizilen} satirAnahtari={satirAnahtari} yukleniyor={yukleniyor} izgara={izgara.izgara}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} {...(toplu ? { toplu } : {})}
        bosMesaj={!bilinir(DURUM_KAYNAKLARI[durum]) ? (gelmeyen.has('talep') ? 'Talepler gösterilemiyor.' : 'Gelen kısımda bu süzgece uyan talep yok.') : izgara.suzuluyor ? 'Sütun süzgecine uyan talep yok.' : baskaDurumda > 0 ? `Bu durumda yok; öteki durumlarda ${String(baskaDurumda)} tane var.` : 'Bu süzgeçle talep yok.'}
        bosEylem={baskaDurumda === 0 && sozcukler.length > 0 && durum !== 'on' && beklenenler.length > 0 ? <Dugme simge="search" onClick={() => { durumYaz('musteriden'); }}>{`Müşteriden beklenende ${String(beklenenler.length)} tane var`}</Dugme>
          : baskaDurumda > 0 ? <Dugme simge="search" onClick={() => { kap.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus(); durumYaz('hepsi'); }}>Hepsinde göster</Dugme> : undefined}
        serit={(x) => (x.tur === 'on' ? null : x.tur === 'logo' ? BEKLEYEN_HALI[x.b.hal].ton : bekleyenIzin(x.t) > 0 ? 'uyari' : x.t.durum === 'iptal' ? 'pasif' : x.t.oncelik === 'acil' ? 'hata' : x.t.durum === 'onayda' ? 'uyari' : null)}
        {...(izgara.satirlar.length > sayfaBoyu ? { sayfalama: { sayfa, sayfaBoyu, toplam: izgara.satirlar.length, degistir: (n: number) => { sayfaYeriYaz({ imza: suzgecImzasi, sayfa: n }); } } } : {})}
        satirSec={ac} altSatirlar={kalemSatirlari} acikSatir={acikSatir}
        satirTuru={(x) => (kalemSatiriMi(x) ? (kalemEslesti(x) ? 'kalem eslesen' : 'kalem') : undefined)}
        arac={{
          ...ustArac,
          sol: <><FiltreCipleri etiket="Kimin" secenekler={kapsamlar} secili={kapsam} sec={kapsamYaz} /><KaynakSuzgeci dardaPencerede secili={kaynak} sec={kaynakYaz} />
            {/* Not tablonun altındadır; çok sonuç gelen aramada oraya inmeden de bilinsin. */}
            {araniyor && (eskiNotu?.hal === 'okunmadi' || eskiNotu?.hal === 'eksik') && <span className="sa-talep-not">Eski talepler aranmadı</span>}</>,
          csv: { ad: 'talepler', satirlar: izgara.satirlar },
          secenekler: [{ anahtar: 'kalemler', baslik: hepsiAcik ? 'Kalemleri kapat' : 'Kalemleri aç', simge: 'layers', sec: () => {
            if (!hepsiAcik && izgara.satirlar.length > TOPLU_ACILAN) bildir('uyari', `En çok ${String(TOPLU_ACILAN)} talebin kalemleri birlikte açılır; önce arayın ya da süzün.`);
            else elleYaz({ ara, hepsi: !hepsiAcik, satir: new Map() });
          } }],
          gorunum: izgara.gorunum,
        }}
      />}
      {eskiNotu !== null && <EskiTalepNotu eski={eskiNotu} araniyor={araniyor} sayili={kapsam === 'herkes'} />}
      {onay.pencere}
      {malzemesiEklenecek !== null && (
        <TopluMalzemePenceresi tur="satin-alma-talebi" kapat={() => { malzemesiEklenecekYaz(null); }} bitti={() => { logodan?.tazele(); }}
          secili={malzemesiEklenecek.map((x) => (x.tur === 'logo' ? { satirlar: x.b.kalemler } : { siparisId: x.tur === 'talep' ? x.t.sayi : undefined }))} />
      )}
      <Pencere acik={eksigiAcik !== null} kapat={() => { eksigiAcikYaz(null); }} tur="yan" genis
        baslik={eksigiAcik?.tur === 'logo' ? `${logoBelgeNo(eksigiAcik.b)} eksiği` : eksigiAcik?.tur === 'talep' ? `${eksigiAcik.t.no} eksiği` : 'Eksik'}
        alt={<Dugme simge="chev-right" onClick={() => { if (eksigiAcik !== null) ac(eksigiAcik); }}>{eksigiAcik?.tur === 'logo' ? 'Belgeyi aç' : 'Talebi aç'}</Dugme>}>
        {eksigiAcik?.tur === 'logo' && <LogoBelgePenceresi tur="satin-alma-talebi" logoKayitNo={eksigiAcik.b.logoKayitNo} no={eksigiAcik.b.no} />}
        {eksigiAcik?.tur === 'talep' && eksigiAcik.t.sayi !== undefined && (
          <SiparisinLogoEksikleri tur="satin-alma-talebi" siparisId={eksigiAcik.t.sayi} durum={logoEklemeDurumu(eksigiAcik.t)} bosMetni="Talebe girmemiş Logo satırı kalmadı." />
        )}
      </Pencere>
      {durum === 'on' && cevir && <><MusteridenBeklenenler satirlar={beklenenler} /><Yoksayilanlar /></>}
      {!satinAlma && <p className="sa-talep-not sa-ts-kilit"><Simge ad="lock" boyut="k" /> RFQ ve sipariş numaraları görünür; açmak satın alma yetkisiyle.</p>}
    </div>
  );
}
