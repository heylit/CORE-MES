import { planBitisiNedeni, type PlanBitisiEksigi } from '../../ortak/veri/plan-bitisi.ts';
import { URETIM_EMRI_YAZMA_ISLEMLERI } from '#paylasilan/islemler.ts';
import type {
  ADIMLI_OKUMA_ISLEMLERI as SUNUCUDAKI_LISTE, Emir, EmirDurumu, IlerlemeEsasi, IzlemeEmri, KayitOlayi, UretimKaydi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { EmirTamamlamaCevabi } from '#paylasilan/sozlesme/stok.ts';
import { EMIR_DURUMU, emirDurumuGosterimi, kararOlayiMi, type DurumGosterimi, type KapanisSonucu } from '#paylasilan/sozlesme/emir-durumu.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';

// Ad ve ton tek sözlükten (1389 a); bu modül ve başka ekranlar aynı adı yazar.
export const DURUM_ETIKETI = Object.fromEntries(Object.entries(EMIR_DURUMU).map(([d, g]) => [d, g.etiket])) as Record<EmirDurumu, string>;
// İş emirli emri okuyabilen işlemler; tip sözleşmedeki listeye birebir eşit olmak zorundadır (sapma derlemede yakalanır).
export const ADIMLI_OKUMA_ISLEMLERI: typeof SUNUCUDAKI_LISTE = ['sayfa.uretim-emirleri', 'sayfa.rota', ...URETIM_EMRI_YAZMA_ISLEMLERI, 'uretim-emirleri.fason', 'plan.yaz'];

export const OLAY_ETIKETI: Record<KayitOlayi, string> = {
  ayar: 'Hazırlık başladı', baslat: 'Başlatıldı', bitir: 'Bitirildi', duraklat: 'Duraklatıldı', durdur: 'Durduruldu', devam: 'Devam edildi',
  hurda: 'Hurda', duzeltme: 'Düzeltme', kalite_onay: 'Kalite kararı (onay)', kalite_red: 'Kalite kararı (red)',
  kalite_ayirma: 'Sınır dışı ölçüm: kaliteye ayrıldı',
};

// Zaman sunucudan ISO metni gelir; yoksa null kalır (tabloda "yok" yazılır).
export function zamanMetni(iso: string | null): string | null {
  return iso === null ? null : new Date(iso).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
}

// Emrin planlanan bitişi, bilinmiyorsa nedeni. Biten ve iptal emirde plan yoksa boştur (null); eski cevapta neden gelmez.
export const planBitisiMetni = (e: PlanBitisiEksigi & { planBitis?: string | null | undefined; bitis: string | null; iptal: unknown }): string | null =>
  zamanMetni(e.planBitis ?? null) ?? (e.bitis === null && e.iptal === null ? planBitisiNedeni(e) ?? 'Planda yok' : null);

// 4276: saat girilmeden yazılmış elle sayımın anı üretim saati değildir (giriş anı ya da günün sonu); yalnız tarih gösterilir.
export function akisZamanMetni(s: { zaman: string; saatsiz?: true | undefined }): string | null {
  return s.saatsiz === true ? new Date(s.zaman).toLocaleDateString('tr-TR', { dateStyle: 'medium' }) : zamanMetni(s.zaman);
}

// Bitmemiş emirde sağlam adet yoktur; fark yalnız bitince anlamlıdır.
export function farkMetni(adet: number, saglamAdet: number | null): string | null {
  if (saglamAdet === null) return null;
  const fark = saglamAdet - adet;
  if (fark === 0) return 'Emir adedine eşit';
  return fark < 0 ? `Emir adedinden ${-fark} eksik` : `Emir adedinden ${fark} fazla`;
}

export type KapanisSonucuAlani = { kapanisSonucu?: KapanisSonucu | null } & Pick<IzlemeEmri, 'bekleyenHatali'>;

// Başlamış emirde canlı çalışma durumu adın ikinci parçasıdır ("Başladı · Duraklı"); canlı bilgi yoksa yalnız "Başladı".
// Birleşen parti iptal değildir: adedi birleştiği emre geçmiştir (sunucu onu iptal kapanışıyla yazar).
// Bütün adedi ayrılan kolda dönen parça yoktur: kararın adı yazılır (4924).
export type BirlesmeAlani = { birlestigiEmir?: IzlemeEmri['birlestigiEmir'] };
const AYRILAN_KOL = { hurda: { etiket: 'Hurda', ton: 'hata' }, red: { etiket: 'Reddedildi', ton: 'hata' } } as const;
export const durumGosterimi = (emir: Pick<Emir, 'durum' | 'canli'> & KapanisSonucuAlani & BirlesmeAlani): DurumGosterimi =>
  (emir.birlestigiEmir?.ayrilan ? AYRILAN_KOL[emir.birlestigiEmir.ayrilan] : emir.birlestigiEmir
    ? { etiket: `Birleşti: ${emir.birlestigiEmir.emirNo}`, ton: 'pasif' }
    : emirDurumuGosterimi({ durum: emir.durum, kapanisSonucu: emir.kapanisSonucu ?? null, bekleyenHatali: emir.bekleyenHatali, calisma: emir.canli?.calisma ?? null }));

// Emrin durum rozetleri. Parçası kalmayan emrin yapacağı iş yoktur: "Başladı" yerine bunu yazar, operatörün durdurması yanında kalır. Yalnız bir
// dalı kesilen emir sürer: işaret asıl durumun önüne eklenir.
type ParcaKalmadiAlani = Pick<IzlemeEmri, 'parcaKalmadi'>;
export const PARCA_KALMADI: DurumGosterimi = { etiket: 'Parça kalmadı', ton: 'hata' };
export const DALDA_PARCA_KALMADI: DurumGosterimi = { etiket: 'Bir dalda parça kalmadı', ton: 'uyari' };
export function durumRozetleri(emir: Parameters<typeof durumGosterimi>[0] & ParcaKalmadiAlani): DurumGosterimi[] {
  const durum = durumGosterimi(emir);
  if (emir.parcaKalmadi == null) return [durum];
  if (emir.parcaKalmadi === 'dal') return [DALDA_PARCA_KALMADI, durum];
  const durduruldu = emir.durum === 'basladi' && (emir.canli?.calisma === 'durakli' || emir.canli?.calisma === 'durdu');
  return durduruldu ? [PARCA_KALMADI, durum] : [PARCA_KALMADI];
}
export const durumMetni = (emir: Parameters<typeof durumRozetleri>[0]): string => durumRozetleri(emir).map((r) => r.etiket).join(', ');

// Telefon kartının sol şeridi (kart 3676): rozet renkleri her ekranda ortak sözlükten gelir ve değişmez; şerit yerel eşlemedir.
// Yeşil yalnız tamam: planlı gri (pasif), çalışan emir mavi (bilgi), diğerleri rozetin tonudur.
export const seritTonu = (emir: Parameters<typeof durumRozetleri>[0]): DurumGosterimi['ton'] => {
  if (emir.parcaKalmadi === 'hepsi') return PARCA_KALMADI.ton;
  if (emir.durum === 'planli') return 'pasif';
  if (emir.durum === 'basladi' && emir.canli?.calisma === 'calisiyor') return 'bilgi';
  return durumGosterimi(emir).ton;
};

// Başlamışta canlı sayaç, bitmişte kapanış adedi; öbürlerinde yok (sıfır uydurulmaz).
export function saglamSayisi(emir: Pick<Emir, 'durum' | 'canli' | 'saglamAdet'>): number | null {
  if (emir.durum === 'bitti') return emir.saglamAdet;
  return emir.durum === 'basladi' && emir.canli ? emir.canli.saglam : null;
}

// 4710, 4922: biten ürünü sunucu hesaplar (emrin kendi son adımından çıkan sağlam); liste ve emir sayfası aynı alanı gösterir, o anki adımın
// sayacı burada gösterilmez.
type BitenUrun = NonNullable<IzlemeEmri['bitenUrun']>;
export const bitenUrun = (emir: Pick<IzlemeEmri, 'bitenUrun'>): BitenUrun => emir.bitenUrun ?? { adet: null, opNo: null };

// Defterde tek "Adet" sütunu: bitişte kapanış adedi, hurdada +N, düzeltmede işaretli fark, kaliteye ayrılanda parça sayısı.
export function kayitAdedi(k: Pick<UretimKaydi, 'olay' | 'saglamAdet' | 'adet'>): string | number | null {
  if (k.olay === 'bitir') return k.saglamAdet;
  if (k.adet === null || k.adet === undefined) return null;
  return k.adet > 0 && k.olay !== 'kalite_ayirma' ? `+${k.adet}` : String(k.adet);
}

// Kalite kararında kişi kararı verendir; kararı veren tutulmadan önceki satırda bilinmez.
export const kayitKisisi = (k: Pick<UretimKaydi, 'olay' | 'kisi' | 'kararVeren'>): string =>
  kararOlayiMi(k.olay) ? (k.kararVeren?.ad ?? '—') : k.kisi.ad;

export const kayitNedeni = (k: Pick<UretimKaydi, 'durusNedeni' | 'hurdaNedeni'>): string | null =>
  k.durusNedeni?.ad ?? k.hurdaNedeni?.ad ?? null;

// 1944: rota yüzdesinin esası ekranda yazılır (1945); hesap sunucudadır.
export const ILERLEME_ESASI_METNI: Record<IlerlemeEsasi, string> = {
  sure: 'adımların planlı süresiyle ağırlıklı', adet: 'adım yüzdelerinin ortalaması', adim: 'biten adım oranı',
};

// Emir sayfasındaki "Üretim emirleri" düğmesi listeyi bu adresle (sayfa, çip, arama) açar; emre geçerken gezinme durumunda taşınır.
export interface ListedenGelis { liste: string }

export interface ReceteIlerlemesi {
  yuzde: number | null;
  bilesenler: { malzemeId: number; ad: string; verilen: string; brut: string; yuzde: number; ikame: EmirTamamlamaCevabi['bilesenler'][number]['ikame'] }[];
}
// Reçete ilerlemesi: bileşen başına emre verilen (net sarf) / brüt ihtiyaç; hizmet ve ihtiyacı sıfır olan bileşen sayılmaz. Birimler
// (kg, adet, metre) toplanamadığı için emrin yüzdesi bileşen yüzdelerinin ortalamasıdır. Sayılacak bileşen yoksa yüzde yoktur (null).
export function receteIlerlemesi(c: Pick<EmirTamamlamaCevabi, 'bilesenler'>): ReceteIlerlemesi {
  const bilesenler = c.bilesenler.flatMap((b) => {
    const brut = Number(b.brut);
    if (b.hizmet || !(brut > 0)) return [];
    const yuzde = Math.min(100, Math.max(0, Math.floor((Number(b.verilen) / brut) * 100 + 1e-9)));
    return [{ malzemeId: b.malzemeId, ad: b.malzemeAd ?? `#${String(b.malzemeId)}`, verilen: b.verilen, brut: b.brut, yuzde, ikame: b.ikame ?? null }];
  });
  const yuzde = bilesenler.length === 0 ? null : Math.floor(bilesenler.reduce((t, b) => t + b.yuzde, 0) / bilesenler.length);
  return { yuzde, bilesenler };
}

export { parcaRevMetni } from '#paylasilan/sozlesme/emir-durumu.ts';

// 4484: emrin açıldığı rota, listede tek hücre: "Standart · Rev B". Rotasız emirde null (tabloda tire).
export function rotaMetni(r: { ad: string; harf: string } | null | undefined): string | null {
  return r == null ? null : `${r.ad} · Rev ${r.harf}`;
}

// 4702: emrin teslim gününün altındaki not. Siparişsiz emirde not yoktur (gün emrin kendi teslimidir).
export function musteriTerminiNotu(e: Pick<IzlemeEmri, 'termin' | 'musteriTermini'>): string | null {
  if (e.musteriTermini == null) return null;
  return e.musteriTermini === e.termin ? 'Sipariş termini' : `Sipariş termini ${tarihMetni(e.musteriTermini)}`;
}

// `date` sütunu ('GGGG-AA-GG') bir gündür: saat dilimine çevrilmeden okunur. Tarih kutusunun biçimini tarayıcı seçtiği için gün adıyla da yazılır.
const gunYaz = (gun: string, ek: Intl.DateTimeFormatOptions = {}): string =>
  new Date(`${gun}T00:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC', ...ek });
export const gunMetni = (gun: string): string => gunYaz(gun);
export const gunAdliMetni = (gun: string): string => gunYaz(gun, { weekday: 'long' });
// "6 / 6"; sonradan gelen varsa "6 + 1 = 7".
export const adimAdedi = (a: { yapilan: number; hedef: number; sonradan?: number | undefined }): string =>
  (a.sonradan === undefined ? `${String(a.yapilan)} / ${String(a.hedef)}` : `${String(a.yapilan)} + ${String(a.sonradan)} = ${String(a.yapilan + a.sonradan)}`);
