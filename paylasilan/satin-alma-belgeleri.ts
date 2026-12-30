import { kdvKurus, kurusaCevir, kurusTl } from './finans-motor/kdv.ts';
import { yuvarla } from './ondalik.ts';
import type { BelgeLogosu } from './pdf/belge-pdf.ts';
import type { FormBlogu, FormKagidi, KalemSatiri, Kutu } from './satin-alma-form-pdf.ts';
import type { KalemSartnamesi, TeklifIstekFormuIcerigi } from './sozlesme/satin-alma.ts';

// 4425 E5, 4441: satın alma belgelerinin (Satınalma Sipariş Emri, Teklif Talep Formu) kâğıdı; referans form düzeninde, çizimi
// `satin-alma-form-pdf.ts`. Sunucu e-postaya eklenen belgeyi buradan üretir; alanlar ve hesap 4418'in basılan formuyla aynıdır (istemcide `satin-alma/merkez/siparis-emri.ts`, `istek-formu.ts`; eşliği
// istemci testi sınar). Değeri olmayan alan boş kalır; sıfır, tarih ya da ad uydurulmaz. Saf: veritabanı, saat ve DOM yok.

export interface BelgeBandi { dokNo: string; revTarihi: string; revNo: string; gizlilik: string; uyari: string }

const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const birimFiyatBicimi = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const miktarBicimi = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
export const tutarMetni = (n: number): string => nf2.format(n);
export const yuvarla2 = (n: number): number => Math.round((n + (n >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100) / 100;
export const paraAdi = (c: string): string => (c === 'TRY' ? 'TL' : c);
// YYYY-MM-DD -> GG.AA.YYYY; boş ya da biçimsiz değer boş.
export const belgeTarihi = (g: string | null | undefined): string => (g && /^\d{4}-\d{2}-\d{2}/.test(g) ? `${g.slice(8, 10)}.${g.slice(5, 7)}.${g.slice(0, 4)}` : '');

// --- Satınalma Sipariş Emri ----------------------------------------------------------------------------------------------------

export type SiparisEmriAyari = BelgeBandi & { teslimYeri: string; kdvOrani: string; sartname: string; genelSartlar: string[] };
export interface SiparisEmriKalemi {
  ad: string; kod: string; ek: string[]; miktar: number | null; birim: string;
  sartnameler?: readonly KalemSartnamesi[];
  // İskonto düşülmüş net birim fiyat (sipariş para biriminde); fiyatı olmayan kalemde null.
  net: number | null;
  // YYYY-MM-DD; bilinmiyorsa boş.
  teslim: string;
}
export interface SiparisEmriGirdisi {
  siparisNo: string | null; siparisTarihi: string; rfqNo: string | null; talepNo: string;
  // `adres`: siparişte seçilen kayıtlı adres; seçilmediyse boş (satır basılmaz).
  tedarikci: { ad: string; kod: string; adres?: string; eposta: string };
  veren: { kurum: string; birim: string; hazirlayan: string; eposta: string };
  odeme: string; paraBirimi: string; teslimYeri: string; not: string;
  kalemler: SiparisEmriKalemi[];
  // Fiyata dahil değilse nakliye (sipariş para biriminde); yoksa null.
  nakliye: number | null;
  // Tedarikçiye ödenen masraf; yoksa ya da kime ödendiği bilinmiyorsa null (belgeye yazılmaz).
  digerMasraf: number | null;
  // Yüzde; bilinmiyorsa null (KDV boş kalır).
  kdvOrani: number | null;
  // Son onaylayan; onaysız siparişte null. Tarih ve saat çağıranın İstanbul saatine çevirdiği metindir (saf kalsın diye).
  onaylayan: { ad: string; tarih: string; saat: string } | null;
  // 4763: Logo'dan eksik gelen belgede neyin eksik olduğu ("2 satır"); doluysa kâğıt "EKSİK BELGE" ibaresi taşır.
  eksik?: string | null;
}
export interface SiparisEmriToplami { satirlar: { tutar: number | null }[]; ara: number | null; kdv: number | null; genel: number | null }

// Satır tutarı kuruşa yuvarlanır. Çarpımın kayan nokta gürültüsü (ör. 1.0049999999999999) önce atılır: PostgreSQL numeric ile aynı kuruş.
// Gürültü 16. basamaktadır; daha az basamak tutulursa milyonluk tutarda gerçek kesir yarım kuruşa yuvarlanır.
export const siparisSatirTutari = (net: number, miktar: number): number => Number(yuvarla(Number((net * miktar).toPrecision(15)), 2));

// Teklifte tedarikçiye ödenen masrafın belgeye yazılanı. Başkasına ödenen boşsa kayıt eskidir: masrafın kime ödendiği bilinmez, yazılmaz.
export const belgeMasrafi = (digerMasraf: number | null, baskaMasraf: string | number | null | undefined): number | null =>
  ((baskaMasraf ?? null) !== null && digerMasraf !== null && digerMasraf > 0 ? digerMasraf : null);

// Sipariş Emri'nin tek hesabı (basılan form, PDF): ara toplam yuvarlanmış satırların toplamıdır, KDV ondan bir kez alınır (finansla aynı kural).
// Fiyatı ya da miktarı olmayan kalem varsa toplam null (eksik toplam tam sanılmasın).
export function siparisEmriToplami(g: { kalemler: readonly Pick<SiparisEmriKalemi, 'net' | 'miktar'>[]; nakliye: number | null; digerMasraf: number | null; kdvOrani: number | null }): SiparisEmriToplami {
  const satirlar = g.kalemler.map((k) => ({ tutar: k.net === null || k.miktar === null ? null : siparisSatirTutari(k.net, k.miktar) }));
  const tutarlar = [...satirlar.map((s) => s.tutar), ...[g.nakliye, g.digerMasraf].filter((x) => x !== null)];
  if (tutarlar.some((t) => t === null)) return { satirlar, ara: null, kdv: null, genel: null };
  const ara = tutarlar.reduce((t, x) => t + kurusaCevir(x ?? 0), 0n);
  const kdv = g.kdvOrani === null ? null : kdvKurus(ara, g.kdvOrani);
  return { satirlar, ara: kurusTl(ara), kdv: kdv === null ? null : kurusTl(kdv), genel: kdv === null ? null : kurusTl(ara + kdv) };
}

export const SIPARIS_EMRI_BASLIGI = 'SATINALMA SİPARİŞ EMRİ';
// 4763: eksik belgenin başlığı ve uyarısı; ekrandaki kâğıt ile PDF aynı metni basar.
export const siparisEmriBasligi = (eksik: string | null | undefined): string => (eksik ? `EKSİK BELGE · ${SIPARIS_EMRI_BASLIGI}` : SIPARIS_EMRI_BASLIGI);
export const eksikBelgeUyarisi = (eksik: string): string => `EKSİK BELGE: Logo'dan eksik geldi (${eksik}), tedarikçiye gönderilmez.`;

// 4441 madde 9: e-posta ekinin ve "Yazdır / PDF" dosyasının adı (sunucu ve istemci aynı kuralla). Teklif formunda referans form
// paketindeki gibi "Teklif-Talep-Formu-<RFQ no>.pdf"; numaradaki harf, rakam, nokta, alt çizgi ve tire dışındaki her şey tireye döner.
// Sipariş Emri genel PDF adı kuralıyla (`paylasilan/pdf/belge-pdf.ts` pdfDosyaAdi; o dosya pdf-lib ithal ettiği için kural burada da yazılı).
// genel: firmasız boş form (4532) "Genel-Teklif-Talep-Formu-<no>.pdf"; firma formuyla aynı klasöre inince karışmaz.
export function satinAlmaBelgeDosyaAdi(tur: 'teklif-talebi' | 'siparis-emri', no: string, genel = false): string {
  if (tur === 'teklif-talebi') {
    const guvenli = no.normalize('NFC').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 100);
    return `${genel ? 'Genel-' : ''}Teklif-Talep-Formu${guvenli ? `-${guvenli}` : ''}.pdf`;
  }
  return `${`Satınalma Sipariş Emri ${no}`.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 150)}.pdf`;
}
const SIPARIS_GIRISI = 'Aşağıda belirtilen malzeme ve hizmetlerin, yazılı fiyat, miktar ve teslim tarihlerine uygun olarak teslim edilmesini rica ederiz.';

// --- Teklif Talep Formu --------------------------------------------------------------------------------------------------------

export type TeklifTalebiAyari = BelgeBandi & { genelSartlar: string[] };
export type IstekAlani = 'TEDARIKCI' | 'YETKILI' | 'TALEP_NO' | 'KONU' | 'IHTIYAC' | 'SON_TARIH' | 'FIRMA';
export type IstekDegerleri = Partial<Record<IstekAlani, string>>;
const ALAN_ADLARI: ReadonlySet<string> = new Set<IstekAlani>(['TEDARIKCI', 'YETKILI', 'TALEP_NO', 'KONU', 'IHTIYAC', 'SON_TARIH', 'FIRMA']);

// Yer tutucuları doldurur; değeri boş alanın geçtiği satır düşer. Tanınmayan yer tutucu olduğu gibi kalır (yazım hatası görünsün).
export function istekMetniDoldur(metin: string, d: IstekDegerleri): string {
  return metin.split('\n').flatMap((satir) => {
    let eksik = false;
    const dolu = satir.replace(/\{([A-Z_]+)\}/g, (tam, ad: string) => {
      if (!ALAN_ADLARI.has(ad)) return tam;
      const v = (d[ad as IstekAlani] ?? '').trim();
      if (v === '') eksik = true;
      return v;
    });
    return eksik ? [] : [dolu];
  }).join('\n');
}

// 3593: kalem altında malzeme özellikleri; fiyat, firma ve kişi yok. Ekrandaki kâğıt ve PDF aynı metni basar.
export interface MalzemeOzelligi {
  kalite: string | null; durum: string | null; islem: string | null; olcu: string | null; ayrinti: readonly { ad: string; deger: string }[];
  // 4550: kartın dolu Açıklama 1-3 alanları (sırayla) ve stok kodu; eski kopyada yok.
  aciklamalar?: readonly string[]; kod?: string | null;
}
export function malzemeOzelligiMetni(m: MalzemeOzelligi | null | undefined): string {
  if (!m) return '';
  const ana = [m.kalite, m.durum, m.islem ? `işlem ${m.islem}` : null, m.olcu].filter((x): x is string => !!x);
  const adlar = new Set(['kalite', 'durum', 'işlem', 'islem', 'ölçü', 'olcu']);
  return [...ana, ...m.ayrinti.filter((x) => !adlar.has(x.ad.toLocaleLowerCase('tr-TR'))).map((x) => `${x.ad}: ${x.deger}`)].join(' · ');
}
// 4550 (kullanıcı 17.12): teklif formunda kalemin kart bilgileri satır satır: "Açıklama 1..3" (kalem adıyla aynı olan yazılmaz), sonra tek
// özellik satırı (açıklama bu satırda tekrarlanmaz). Alternatif kartları formda yazılmaz. Kartsız kalemde boş.
export function kalemMalzemeSatirlari(m: MalzemeOzelligi | null | undefined, kalemAdi = ''): string[] {
  if (!m) return [];
  const ad = kalemAdi.trim().toLocaleLowerCase('tr-TR');
  const aciklamalar = (m.aciklamalar ?? []).map((x, i) => [i + 1, x.trim()] as const).filter(([, x]) => x !== '' && x.toLocaleLowerCase('tr-TR') !== ad);
  const oz = malzemeOzelligiMetni({ ...m, ayrinti: m.ayrinti.filter((x) => x.ad.toLocaleLowerCase('tr-TR') !== 'açıklama') });
  return [...aciklamalar.map(([n, x]) => `Açıklama ${String(n)}: ${x}`), ...(oz ? [`Malzeme özellikleri: ${oz}`] : [])];
}

export interface TeklifTalebiKalemi { ad: string; kod: string; ek: string[]; miktar: number | null; birim: string; istenenTeslim?: string; sartnameler?: readonly KalemSartnamesi[] }
export interface TeklifTalebiGirdisi {
  baslik: string; rfqNo: string | null; talepNo: string; konu: string;
  // YYYY-MM-DD; boş olabilir.
  tarih: string; sonTarih: string; ihtiyac: string;
  tedarikci: { ad: string; yetkili: string; eposta: string; kod?: string };
  kurum: { unvan: string; antet: string[] };
  // Teklifi isteyen kişi (formu hazırlayan); yoksa kutuda kurum unvanı.
  isteyen?: { ad: string; eposta: string };
  giris: string; kapanis: string; alt: string; istenenler: string[]; imzalar: string[];
  kalemler: TeklifTalebiKalemi[];
  // 4532: firmasız genel form; Tedarikçi kutusu kayıtlı olmayan tedarikçinin elle dolduracağı satırlardır.
  genel?: boolean;
}
export const GENEL_TEKLIF_FORMU_BASLIGI = 'Genel Satın Alma Teklif Talep Formu';
const GENEL_TEDARIKCI_SATIRLARI = ['Firma adı', 'Yetkili', 'Telefon', 'E-posta'] as const;
// --- 4441: eski form düzeninde kâğıt (satin-alma-form-pdf.ts çizer) -----------------------------------------------------------

// 5314: fason adımın şartnamesi kalemde yalnız adıyla, ayrıntısı tablonun altında: tablo satırı sayfaya bölünmez, uzun şartname taşardı.
// Ekrandaki kâğıt ile PDF aynı metni buradan alır.
export const kalemSartnameSatirlari = (l: readonly KalemSartnamesi[] | undefined): string[] =>
  (l ?? []).map((s) => `Şartname: ${s.ad}${s.ayrinti.length ? ' (tablonun altında)' : ''}`);
export const kalemSartnameAyrintilari = (kalemler: readonly { sartnameler?: readonly KalemSartnamesi[] }[]): { baslik: string; satirlar: readonly string[] }[] =>
  kalemler.flatMap((k, i) => (k.sartnameler ?? []).filter((s) => s.ayrinti.length > 0).map((s) => ({ baslik: `Kalem ${String(i + 1)} şartnamesi: ${s.ad}`, satirlar: s.ayrinti })));
const sartnameAyrintiBloklari = (kalemler: Parameters<typeof kalemSartnameAyrintilari>[0]): FormBlogu[] =>
  kalemSartnameAyrintilari(kalemler).flatMap((s) => s.satirlar.map((metin, i): FormBlogu => ({ tur: 'paragraf', parcalar: [{ metin }], ...(i === 0 ? { baslik: s.baslik } : { devamBasligi: `${s.baslik} (devamı)`, aralik: 0.6 }) })));
const kalemHucresi = (k: { ad: string; kod: string; ek: string[]; sartnameler?: readonly KalemSartnamesi[] }) =>
  ({ ad: k.ad, ...(k.kod ? { kod: k.kod } : {}), ek: [...k.ek, ...kalemSartnameSatirlari(k.sartnameler)].filter((x) => x.trim() !== '') });
const kutuSatirlari = (l: readonly string[]) => l.filter((x) => x.trim() !== '').map((metin) => ({ tur: 'satir', metin }) as const);

export function siparisEmriKagidi(g: SiparisEmriGirdisi, a: SiparisEmriAyari, logo: BelgeLogosu | null): FormKagidi {
  const t = siparisEmriToplami(g);
  const para = paraAdi(g.paraBirimi);
  const oran = g.kdvOrani === null ? '' : miktarBicimi.format(g.kdvOrani);
  const sayi = (n: number | null) => (n === null ? '' : tutarMetni(n));
  const on = g.onaylayan;
  const satirlar: KalemSatiri[] = g.kalemler.map((k, i) => ({
    hucreler: [String(i + 1), kalemHucresi(k), k.miktar === null ? '' : miktarBicimi.format(k.miktar), k.birim.toLocaleUpperCase('tr-TR'),
      k.net === null ? '' : birimFiyatBicimi.format(k.net), oran, sayi(t.satirlar[i]?.tutar ?? null), belgeTarihi(k.teslim)],
    kalin: [6, 7],
  }));
  return {
    belgeAdi: `Satınalma Sipariş Emri ${g.siparisNo ?? ''}`.trim(), baslik: siparisEmriBasligi(g.eksik), bant: a, logo,
    kunye: [['Sipariş no', g.siparisNo ?? 'verilince yazılır'], ['Sipariş tarihi', belgeTarihi(g.siparisTarihi)], ['Teklif talep no', g.rfqNo ?? g.talepNo]],
    giris: [
      ...(g.eksik ? [{ tur: 'paragraf' as const, parcalar: [{ metin: eksikBelgeUyarisi(g.eksik), kalin: true }] }] : []),
      { tur: 'kutular', kutular: [
        { baslik: 'Tedarikçi', ogeler: [{ tur: 'ad', metin: g.tedarikci.ad }, ...kutuSatirlari([g.tedarikci.kod ? `Cari kodu: ${g.tedarikci.kod}` : '', g.tedarikci.adres ?? '', g.tedarikci.eposta ? `E-posta: ${g.tedarikci.eposta}` : ''])] },
        { baslik: 'Siparişi veren', ogeler: [{ tur: 'ad', metin: g.veren.kurum }, ...kutuSatirlari([[g.veren.birim, g.veren.hazirlayan].filter(Boolean).join(' · '), g.veren.eposta ? `E-posta: ${g.veren.eposta}` : ''])] },
      ] },
      { tur: 'kutular', kutular: [
        { baslik: 'Ödeme ve fiyat', ogeler: [{ tur: 'bilgi', satirlar: [['Ödeme planı', g.odeme], ['Para birimi', para]] }] },
        { baslik: 'Teslimat', ogeler: [{ tur: 'bilgi', satirlar: [['Teslim yeri', g.teslimYeri], ['Teslim tarihi', 'Kalem bazında, tabloda belirtilmiştir']] }] },
      ] },
      { tur: 'paragraf', parcalar: [{ metin: SIPARIS_GIRISI }] },
    ],
    sutunlar: [
      { baslik: 'No', genislik: 4, hiza: 'orta' }, { baslik: 'Malzeme / hizmet tanımı ve kodu', genislik: 43 }, { baslik: 'Miktar', genislik: 7, hiza: 'sag' },
      { baslik: 'Birim', genislik: 6, hiza: 'orta' }, { baslik: 'Birim fiyat', genislik: 11, hiza: 'sag' }, { baslik: 'KDV %', genislik: 6, hiza: 'orta' },
      { baslik: 'Tutar', genislik: 12, hiza: 'sag' }, { baslik: 'Teslim tarihi', genislik: 11, hiza: 'orta' },
    ],
    satirlar,
    toplamEtiketSutunu: 6,
    toplamlar: [
      ...(g.nakliye === null ? [] : [{ etiket: 'Nakliye', degerler: [sayi(yuvarla2(g.nakliye)), para] }]),
      ...(g.digerMasraf === null ? [] : [{ etiket: 'Diğer masraf', degerler: [sayi(yuvarla2(g.digerMasraf)), para] }]),
      { etiket: 'Ara toplam', degerler: [sayi(t.ara), para] }, { etiket: 'KDV', degerler: [sayi(t.kdv), para] },
      { etiket: 'Genel toplam', degerler: [sayi(t.genel), para], vurgu: true },
    ],
    alt: [
      ...sartnameAyrintiBloklari(g.kalemler),
      { tur: 'kutular', kutular: [
        { baslik: 'Sipariş notu', ogeler: g.not.trim() === '' ? [{ tur: 'bosluk', yukseklik: 9 }] : [{ tur: 'satir', metin: g.not }] },
        { baslik: 'Genel şartlar', ogeler: [
          ...(a.sartname.trim() === '' ? [] : [{ tur: 'paragraf', parcalar: [{ metin: a.sartname }] } as const]),
          ...(a.genelSartlar.length === 0 ? [] : [{ tur: 'bosluk', yukseklik: 1.2 } as const, { tur: 'liste', maddeler: a.genelSartlar, numarali: false } as const]),
        ] },
      ] },
      { tur: 'kutular', kutular: [
        { baslik: 'Hazırlayan', enAz: 0, ogeler: [{ tur: 'ad', metin: g.veren.hazirlayan || ' ' }, { tur: 'satir', metin: g.veren.birim, soluk: true }, { tur: 'bosluk', yukseklik: on ? 4.3 : 0 }, { tur: 'bosluk', yukseklik: 3.5 }, { tur: 'cerceve', yukseklik: 9, etiket: 'İmza' }] },
        { baslik: 'Onaylayan', ogeler: [{ tur: 'ad', metin: on ? on.ad : '—' }, ...(on ? [{ tur: 'zaman', satirlar: [['Tarih', on.tarih], ['Saat', on.saat]] } as const] : [{ tur: 'bosluk', yukseklik: 4.3 } as const]), { tur: 'bosluk', yukseklik: 3.5 }, { tur: 'cerceve', yukseklik: 9, etiket: 'İmza' }] },
        { baslik: 'Tedarikçi teyidi', ogeler: [{ tur: 'ad', metin: ' ' }, { tur: 'satir', metin: 'Ad Soyad / Tarih · 7 gün içinde', soluk: true }, { tur: 'bosluk', yukseklik: on ? 4.3 : 0 }, { tur: 'bosluk', yukseklik: 3.5 }, { tur: 'cerceve', yukseklik: 9, etiket: 'Kaşe / İmza' }] },
      ] },
    ],
    devamAlt: 'Sipariş notu, şartlar ve onay sonraki sayfada',
  };
}

// --- Genel Satınalma Şartnamesi (4581) ---------------------------------------------------------------------------------------

export type SartnameFormuAyari = NonNullable<TeklifIstekFormuIcerigi['sartnameFormu']>;
export const BOS_SARTNAME_FORMU: SartnameFormuAyari = { baslik: '', dokNo: '', revTarihi: '', revNo: '', bolum: '', kisaAd: '', metin: '' };
// Şartname metnindeki firma adları sabit yazılmaz: {FIRMA} kurum unvanı (Sistem Ayarları), {FIRMA_KISA} şartnamenin kısa adı.
export const SARTNAME_YER_TUTUCULARI = ['{FIRMA}', '{FIRMA_KISA}'] as const;
export const sartnameKisaAdi = (s: Pick<SartnameFormuAyari, 'kisaAd'>, kurum: string): string => s.kisaAd?.trim() || kurum.trim().split(/\s+/u)[0] || '';
/** Yer tutucuları doldurur; kurum unvanı girilmemişse "kurum" sözü yazılır (satır düşmez, şartname maddesi kaybolmaz). */
export function sartnameMetniDoldur(metin: string, kurum: string, kisa: string): string {
  const unvan = kurum.trim() || 'kurum';
  return metin.replaceAll('{FIRMA_KISA}', kisa.trim() || unvan).replaceAll('{FIRMA}', unvan);
}
export const SARTNAME_VARSAYILAN_BASLIK = 'GENEL SATINALMA ŞARTNAMESİ';
// Madde başlığı: "1- SİPARİŞ", "5-ÖDEME", "12. FESİH" gibi numarayla başlayan kısa satır.
const MADDE_BASLIGI = /^\d{1,3}\s*[-.)]\s*\S.{0,78}$/u;
// "**" ile başlayan satır kalın paragraftır (şartnamenin giriş cümleleri gibi).
const KALIN = /^\*\*\s*/;

/** Şartname metninden kâğıt blokları: her dolu satır bir paragraf, madde başlığı ardından gelen paragrafla aynı blokta. */
export function sartnameBloklari(metin: string): FormBlogu[] {
  const bloklar: FormBlogu[] = [];
  let baslik: string | null = null;
  for (const ham of metin.replace(/\r\n?/g, '\n').split('\n')) {
    const satir = ham.trim();
    if (satir === '') continue;
    if (MADDE_BASLIGI.test(satir)) {
      if (baslik !== null) bloklar.push({ tur: 'paragraf', parcalar: [], baslik });
      baslik = satir;
      continue;
    }
    const kalin = KALIN.test(satir);
    const parca = { metin: satir.replace(KALIN, ''), ...(kalin ? { kalin: true } : {}) };
    // Maddenin devam paragrafı bir öncekine yakın durur; madde başlığı ve ilk paragraf bloğu öncekinden ayrık.
    bloklar.push({ tur: 'paragraf', parcalar: [parca], ...(baslik === null ? (bloklar.length > 0 ? { aralik: 0.6 } : {}) : { baslik }) });
    baslik = null;
  }
  if (baslik !== null) bloklar.push({ tur: 'paragraf', parcalar: [], baslik });
  return bloklar;
}

// Şartnamenin sonundaki imza alanı (referans şartnamedeki gibi): alıcı kurum adına ve satıcı / tedarikçi, yan yana; çerçeveler aynı çizgide.
const sartnameImzasi = (kurum: string): FormBlogu => ({ tur: 'kutular', kutular: [
  { baslik: 'Alıcı', ogeler: [{ tur: 'ad', metin: kurum.trim() === '' ? ' ' : `${kurum.trim()} adına` }, { tur: 'form', satirlar: [{ etiket: 'Yetkili adı soyadı / Unvanı' }, { etiket: 'Tarih' }] }, { tur: 'bosluk', yukseklik: 1 }, { tur: 'cerceve', yukseklik: 14, etiket: 'Kaşe / İmza' }] },
  { baslik: 'Satıcı / Tedarikçi', ogeler: [{ tur: 'form', satirlar: [{ etiket: 'Firma unvanı' }, { etiket: 'Yetkili adı soyadı / Unvanı' }, { etiket: 'Tarih' }] }, { tur: 'bosluk', yukseklik: 1 }, { tur: 'cerceve', yukseklik: 14, etiket: 'Kaşe / İmza' }] },
] });

/** Şartnamenin kâğıdı: Sipariş Emri'nin bandı ve alt bilgisiyle, kalem tablosu yok, sonunda imza alanı; metin boşsa null (şartname formu basılmaz). */
export function sartnameKagidi(s: SartnameFormuAyari | null | undefined, se: Pick<BelgeBandi, 'gizlilik' | 'uyari'>, logo: BelgeLogosu | null, kurum = ''): FormKagidi | null {
  if (!s || s.metin.trim() === '') return null;
  const baslik = s.baslik.trim() || SARTNAME_VARSAYILAN_BASLIK;
  return {
    belgeAdi: baslik, baslik, bant: { dokNo: s.dokNo, revTarihi: s.revTarihi, revNo: s.revNo, gizlilik: se.gizlilik, uyari: uyariDoldur(se.uyari, { FIRMA: kurum }) }, logo,
    kunye: s.bolum.trim() === '' ? [] : [['Bölüm', s.bolum]],
    giris: [], sutunlar: [], satirlar: [], toplamEtiketSutunu: 0, toplamlar: [],
    alt: [...sartnameBloklari(sartnameMetniDoldur(s.metin, kurum, sartnameKisaAdi(s, kurum))), sartnameImzasi(kurum)], devamAlt: 'Devamı sonraki sayfada',
  };
}

// 4537: kullanıcının referans Teklif Talep Formu. Kurulumdaki ilk şablon (göç 20261119181500) iki sayfalık eski düzendi; o metinler
// değiştirilmeden duruyorsa okumada referansın karşılığı verilir (kayıt yeniden yazılmaz, kullanıcının yazdığı metin olduğu gibi kalır).
// Gizlilik, alt bilgi uyarısı ve genel şartlar boşsa referanstaki gelir (Sipariş Emri'ndeki gibi, 4422); doküman no ve revizyon kurumun
// kendi bilgisidir, yalnız Formlar ayarından gelir.
export const TEKLIF_TALEBI_REFERANSI = {
  baslik: 'TEKLİF TALEP FORMU',
  giris: 'Aşağıda belirtilen malzeme ve hizmetler için fiyat ve termin teklifinizi, boş bırakılan sütunları doldurarak iletmenizi rica ederiz. '
    + 'Her kalemin istenen teslim tarihi tabloda belirtilmiştir; karşılayamıyorsanız verebileceğiniz en erken tarihi “Teklif edilen termin” sütununa yazınız.',
  gizlilik: 'TASNİF DIŞI',
  uyari: 'Bu doküman, {FIRMA} tarafından oluşturulmuştur. Bu dokümanın tamamı veya bir kısmı {FIRMA}’nin izni olmadan çoğaltılamaz, yayınlanamaz, '
    + 'içeriği açıklanamaz ve amacı dışında kullanılamaz. Bu doküman kaydedildiğinde ve/veya çıktı alındığında aksi belirtilmedikçe KONTROLSÜZ KOPYA '
    + 'niteliği taşır. Herhangi bir amaçla kullanılmadan önce güncelliği kontrol edilmelidir.',
  genelSartlar: [
    'Fiyatlar KDV hariç ve teslim yerinde teslim esasına göre verilmelidir.',
    'Teklif, belirtilen son tarihten sonra değerlendirmeye alınmayabilir.',
    'Teklifinizle birlikte proforma faturanızı iletiniz.',
    'Sipariş, yazılı satın alma siparişi ile kesinleşir; bu form sipariş değildir.',
    'Muadil ürün teklif ediliyorsa marka ve model açıkça yazılmalıdır.',
  ],
} as const;
export const ILK_ISTEK_FORMU_SABLONU = {
  baslik: 'TEKLİF İSTEME FORMU',
  giris: 'Sayın {YETKILI},\nAşağıdaki kalemler için fiyat teklifinizi rica ederiz.',
  istenenler: [
    'Her kalem için birim fiyat ve para birimi (KDV hariç)',
    'Ödeme şekli: vade (gün), varsa avans oranı; peşin ödemede ek iskonto',
    'Termin: siparişten teslime kaç gün',
    'Teslim şekli ve yeri; nakliyenin fiyata dahil olup olmadığı',
    'Garanti süresi ve teklif geçerlilik tarihi',
    'Teknik şartlardan sapma veya muadil ürün önerisi varsa açıkça',
  ],
  kapanis: 'Malzemelere en geç {IHTIYAC} tarihinde ihtiyacımız var.\nTekliflerinizi {SON_TARIH} tarihine kadar iletmenizi rica ederiz.\nSaygılarımızla,',
  imza1: 'Satın alma',
} as const;
// Uyarıdaki {FIRMA} kurumun unvanıdır; unvan girilmemişse satır düşmez (yer tutucu kuralı), cümle "kurum" sözüyle kalır.
export const uyariDoldur = (uyari: string, d: IstekDegerleri): string =>
  istekMetniDoldur((d.FIRMA ?? '').trim() === '' ? uyari.replaceAll('{FIRMA}’nin', 'kurumun').replaceAll('{FIRMA}', 'kurum') : uyari, d);
const ayniListe = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
export function istekFormunuReferansaUyarla(i: TeklifIstekFormuIcerigi): TeklifIstekFormuIcerigi {
  const r = TEKLIF_TALEBI_REFERANSI, ilk = ILK_ISTEK_FORMU_SABLONU;
  const tt = i.teklifTalebi;
  return {
    ...i,
    baslik: i.baslik === ilk.baslik ? r.baslik : i.baslik,
    giris: i.giris === ilk.giris ? r.giris : i.giris,
    istenenler: ayniListe(i.istenenler, ilk.istenenler) ? [] : i.istenenler,
    kapanis: i.kapanis === ilk.kapanis ? '' : i.kapanis,
    imza1: i.imza1 === ilk.imza1 && i.imza2 === '' ? '' : i.imza1,
    teklifTalebi: {
      dokNo: tt?.dokNo ?? '', revTarihi: tt?.revTarihi ?? '', revNo: tt?.revNo ?? '',
      gizlilik: tt?.gizlilik || r.gizlilik, uyari: tt?.uyari || r.uyari,
      genelSartlar: tt?.genelSartlar.length ? tt.genelSartlar : [...r.genelSartlar],
    },
  };
}

const PARA_SECENEKLERI = ['TL', 'USD', 'EUR', 'Diğer ....'] as const;
// Şablondaki imza satırları (boş olan basılmaz); referans formda yoktur, şablon boşsa blok da yoktur.
function imzaBloklari(imzalar: readonly string[]): FormBlogu[] {
  const kutular: Kutu[] = imzalar.filter((x) => x.trim() !== '').map((baslik) => ({ baslik, ogeler: [{ tur: 'cerceve', yukseklik: 9, etiket: 'İmza / tarih' }] }));
  return kutular.length ? [{ tur: 'kutular', kutular }] : [];
}
// Referans formdaki gibi kalem tablosu en az bu kadar satır: eksik kalan satırlar boş basılır (tedarikçi elle ekleyebilsin).
// 4550: tek kalemli form tek sayfaya sığsın; tedarikçinin ek kalem yazacağı iki boş satır kalır.
export const TEKLIF_FORMU_ENAZ_SATIR = 2;
export function teklifTalebiKagidi(g: TeklifTalebiGirdisi, a: TeklifTalebiAyari, logo: BelgeLogosu | null): FormKagidi {
  const d: IstekDegerleri = {
    TEDARIKCI: g.tedarikci.ad, YETKILI: g.tedarikci.yetkili || (g.tedarikci.ad ? `${g.tedarikci.ad} yetkilisi` : ''), TALEP_NO: g.talepNo,
    KONU: g.konu, IHTIYAC: belgeTarihi(g.ihtiyac), SON_TARIH: belgeTarihi(g.sonTarih), FIRMA: g.kurum.unvan,
  };
  // Girişte son teklif tarihi kalın (eski formdaki gibi).
  const kalinTarih = (m: string) => { const t = belgeTarihi(g.sonTarih); return t && m.includes(t) ? m.split(t).flatMap((p, i) => (i === 0 ? [{ metin: p }] : [{ metin: t, kalin: true }, { metin: p }])) : [{ metin: m }]; };
  const giris = istekMetniDoldur(g.giris, d);
  const kapanis = istekMetniDoldur(g.kapanis, d);
  const alt = istekMetniDoldur(g.alt, d);
  const bos = ['', '', '', ''];
  return {
    // 4537: genel form kâğıtta referans formun başlığını taşır (aynı doküman); yalnız belge adı ve dosya adı "Genel" der.
    belgeAdi: `${g.genel ? GENEL_TEKLIF_FORMU_BASLIGI : g.baslik} ${g.rfqNo ?? g.talepNo}`, baslik: g.baslik.toLocaleUpperCase('tr-TR'), bant: { ...a, uyari: uyariDoldur(a.uyari, d) }, logo,
    kunye: [['Teklif talep no', g.rfqNo ?? g.talepNo], ['Tarih', belgeTarihi(g.tarih)], ['Son teklif tarihi', belgeTarihi(g.sonTarih)]],
    giris: [
      { tur: 'kutular', kutular: [
        g.genel
          ? { baslik: 'Tedarikçi', baslikEk: '(tedarikçi doldurur)', ogeler: [{ tur: 'form', satirlar: GENEL_TEDARIKCI_SATIRLARI.map((etiket) => ({ etiket })) }] }
          : { baslik: 'Tedarikçi', ogeler: [{ tur: 'ad', metin: g.tedarikci.ad }, ...kutuSatirlari([g.tedarikci.kod ? `Cari kodu: ${g.tedarikci.kod}` : '', g.tedarikci.eposta ? `E-posta: ${g.tedarikci.eposta}` : ''])] },
        g.isteyen
          ? { baslik: 'Teklifi isteyen', ogeler: [{ tur: 'ad', metin: g.isteyen.ad }, ...kutuSatirlari(['Satın Alma', g.isteyen.eposta ? `E-posta: ${g.isteyen.eposta}` : ''])] }
          : { baslik: 'Teklifi isteyen', ogeler: [{ tur: 'ad', metin: g.kurum.unvan }, ...kutuSatirlari(g.kurum.antet)] },
      ] },
      ...(giris.trim() === '' ? [] : [{ tur: 'paragraf', parcalar: kalinTarih(giris) } as const]),
    ],
    sutunlar: [
      { baslik: 'No', genislik: 4, hiza: 'orta' }, { baslik: 'Malzeme / hizmet tanımı ve kodu', genislik: 35.5 }, { baslik: 'Miktar', genislik: 6.5, hiza: 'sag' },
      { baslik: 'Birim', genislik: 6, hiza: 'orta' }, { baslik: 'İstenen teslim tarihi', genislik: 10, hiza: 'orta' },
      { baslik: 'Birim fiyat', genislik: 10.5, dolacak: true }, { baslik: 'KDV %', genislik: 5.5, dolacak: true },
      { baslik: 'Teklif edilen termin', genislik: 11, dolacak: true }, { baslik: 'Tutar', genislik: 11, dolacak: true },
    ],
    satirlar: g.kalemler.map((k, i): KalemSatiri => ({
      hucreler: [String(i + 1), kalemHucresi(k), k.miktar === null ? '' : miktarBicimi.format(k.miktar), k.birim.toLocaleUpperCase('tr-TR'), belgeTarihi(k.istenenTeslim ?? g.ihtiyac), ...bos],
      kalin: [4],
    })).concat(Array.from({ length: Math.max(0, TEKLIF_FORMU_ENAZ_SATIR - g.kalemler.length) }, (): KalemSatiri => ({ hucreler: ['', '', '', '', '', ...bos] }))),
    toplamEtiketSutunu: 8,
    toplamlar: [{ etiket: 'Ara toplam', degerler: [''] }, { etiket: 'KDV', degerler: [''] }, { etiket: 'Genel toplam', degerler: [''], vurgu: true }],
    tabloAlti: 'Birim fiyat, KDV, teklif edilen termin ve tutar sütunları tedarikçi tarafından doldurulur. Miktara göre kademeli fiyatınız varsa ayrıca belirtiniz.',
    alt: [
      ...sartnameAyrintiBloklari(g.kalemler),
      { tur: 'kutular', kutular: [
        { baslik: 'Teklif koşulları', baslikEk: '(tedarikçi doldurur)', ogeler: [{ tur: 'form', satirlar: [
          { etiket: 'Para birimi', para: PARA_SECENEKLERI },
          ...['Ödeme planı / vade', 'Teslim şekli ve yeri', 'Teklif geçerlilik tarihi', 'Garanti / menşe', ...g.istenenler.map((x) => istekMetniDoldur(x, d))]
            .filter((x) => x.trim() !== '').map((etiket) => ({ etiket })),
        ] }] },
        { baslik: 'Genel şartlar', ogeler: a.genelSartlar.length ? [{ tur: 'liste', maddeler: a.genelSartlar, numarali: true }] : [] },
      ] },
      ...(kapanis.trim() === '' ? [] : [{ tur: 'paragraf', parcalar: [{ metin: kapanis }] } as const]),
      { tur: 'kutular', kutular: [
        // Not kutusu başlığın hemen altında durur (onay kutusunun kaşe çerçevesiyle aynı çizgiye inmez): sondaki boşluk hizalamayı kapatır.
        { baslik: 'Tedarikçi notu', ogeler: [{ tur: 'cerceve', yukseklik: 17 }, { tur: 'bosluk', yukseklik: 0 }] },
        { baslik: 'Tedarikçi onayı', ogeler: [{ tur: 'form', satirlar: [{ etiket: 'Ad Soyad / Unvan' }, { etiket: 'Tarih' }] }, { tur: 'bosluk', yukseklik: 1 }, { tur: 'cerceve', yukseklik: 9, etiket: 'Kaşe / İmza' }] },
      ] },
      ...imzaBloklari(g.imzalar),
      ...(alt.trim() === '' ? [] : [{ tur: 'not', metin: alt } as const]),
    ],
    devamAlt: 'Teklif koşulları ve onay sonraki sayfada',
  };
}
