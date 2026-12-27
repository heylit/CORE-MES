import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { hataOzeti } from '#cekirdek/zamanlayici.ts';
import type { AyarAnahtari } from '#paylasilan/ayarlar.ts';
import type { LogoAlinamayanDurumu, LogodakiDurum, LogodakiHal, LogodakiSatir, LogoOtomatikAlmaTuru, LOGODAN_ALMA_SATIR_DURUMLARI } from '#paylasilan/sozlesme/logo.ts';
import type { LogoBekleyenHali, LogoEksigi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { DOVIZ_FIYATI_ILETILERI, logoBirimFiyati, LOGO_DOVIZ_TURLERI } from '../kurallar.ts';
import type { LogoFiyatliSatir } from '../kurallar.ts';

import type { SatisSiparisiIcerigi } from '../satis-siparisi-sozlesmesi.ts';

type LogodanAlmaSatirDurumu = (typeof LOGODAN_ALMA_SATIR_DURUMLARI)[number];

// 4422: Logo'dan otomatik alma; satış siparişi, satış teklifi ve (4419) satın alma siparişi aynı iş, aynı tablo ve aynı sabitlerle döner.
export const OTOMATIK_ALMA_ARALIGI_MS = 5 * 60_000;
// 4458: "Logo'dan yenile" türün turunu beş dakikayı beklemeden ister; iş bu aralıkla uyanıp sırası gelen ya da istenen türü döndürür.
export const OTOMATIK_ALMA_UYANMA_MS = 5_000;
// Elle istenen tur, türün son turundan bu kadar geçmeden başlamaz (Logo'ya tür başına dakikada en çok bir ek okuma).
export const ELLE_TUR_EN_AZ_ARA_MS = 60_000;
// Risk k2: küçük kayıt no alıp geç kaydedilen Logo fişi kaçmasın diye her tur imleçten bu kadar geriden okur; günde bir kez baştan.
export const GERI_PENCERE = 200;
export const TAM_OKUMA_ARALIGI_MS = 24 * 3_600_000;
// Eksikli fiş bu aralıkla yeniden denenir; bu kadar gün sonra yalnız listede kalır, denenmez.
export const YENIDEN_DENEME_MS = 30 * 60_000;
export const DENEME_SURESI_GUN = 30;
// 4763: CORE'da numarasıyla bekleyen belge (numara ayrılan tür) süre dolunca bırakılmaz, günde bir denenir.
export const SEYREK_DENEME_MS = 24 * 3_600_000;
// 4552 Risk notu: Logo satır açıklaması tabloda gösterilir; çok uzun metin listeyi şişirmesin diye bu kadar karakterde kesilir ("…" ile).
export const AYNA_ACIKLAMA_EN_COK = 500;

export function aynaAciklamasi(metin: string | null | undefined): string | null {
  if (metin == null) return null;
  const k = [...metin];
  return k.length <= AYNA_ACIKLAMA_EN_COK ? metin : `${k.slice(0, AYNA_ACIKLAMA_EN_COK - 1).join('')}…`;
}

// Türün anahtarı; null: tür henüz bağlanmadı (4419 satın alma kendi anahtarıyla ekler).
export const OTOMATIK_ALMA_AYARI: Readonly<Record<LogoOtomatikAlmaTuru, AyarAnahtari | null>> = {
  'satis-siparisi': 'logo.satis-siparisi-otomatik-alma',
  'satis-teklifi': 'logo.satis-teklifi-otomatik-alma',
  'satin-alma-siparisi': 'logo.satin-alma-siparisi-otomatik-alma',
  'satin-alma-talebi': 'logo.satin-alma-talebi-otomatik-alma',
};

export type OtomatikAlmaDurumu = 'calisiyor' | 'kapali' | 'durdu' | 'yardimci-eski';

// Şerit durumu: anahtar kapalı, köprü ya da ana bağlantı yoksa "kapali"; tür bağlı değilse (kodu gelmemiş) de "kapali" (açık anahtar iş yapmaz).
export function otomatikAlmaDurumu(d: {
  turBagli: boolean; anahtarAcik: boolean; baglantiAcik: boolean; kopruVar: boolean; yardimcidaYok: boolean; durduNedeni: string | null;
}): OtomatikAlmaDurumu {
  if (!d.turBagli || !d.anahtarAcik || !d.baglantiAcik || !d.kopruVar) return 'kapali';
  if (d.yardimcidaYok) return 'yardimci-eski';
  return d.durduNedeni === null ? 'calisiyor' : 'durdu';
}

// Türün turu bu uyanışta döner mi: istendiyse ya da son başlamasından beri beş dakika geçtiyse (hiç başlamadıysa hemen).
export function turSirasiGeldi(sonBaslama: number | null, istendi: boolean, simdi: number): boolean {
  return istendi || sonBaslama === null || simdi - sonBaslama >= OTOMATIK_ALMA_ARALIGI_MS;
}

// "Logo'dan yenile" neden başlamaz; null: başlar. Durdu türde yeniden deneme serbesttir (neden giderilmiş olabilir).
export function elleTurReddi(d: { durum: OtomatikAlmaDurumu; siradaMi: boolean; sonTur: Date | null; simdi: Date }): string | null {
  if (d.durum === 'kapali') return 'Logo senkronu kapalı; açmak için Sistem Ayarları > Logo (muhasebe).';
  if (d.durum === 'yardimci-eski') return 'Logo yardımcısı güncel değil; Logo\'dan alma için güncellenmeli.';
  if (d.siradaMi) return 'Logo turu zaten sürüyor; bitince liste yenilenir.';
  const gecen = d.sonTur === null ? Infinity : d.simdi.getTime() - d.sonTur.getTime();
  if (gecen < ELLE_TUR_EN_AZ_ARA_MS) return `Son tur az önce yapıldı; ${String(Math.ceil((ELLE_TUR_EN_AZ_ARA_MS - gecen) / 1000))} sn sonra yeniden deneyin.`;
  return null;
}

// Alınamayan fiş yeniden denenir mi: salt, bekleyen ve okunamayan; ilk görülmeden 30 gün geçmişse denenmez (sürekli türde günde bir).
// Logo'da iptal fiş denenmez; iptali kalkarsa değişenler yolundan gelir.
export function yenidenDenenirMi(s: { durum: LogoAlinamayanDurumu | 'alindi' | 'bagli'; ilkGorulme: Date; sonDeneme: Date }, simdi: Date, surekli = false): boolean {
  if (s.durum === 'alindi' || s.durum === 'bagli' || s.durum === 'iptal') return false;
  const { sonDeneme, ilkGorulme, seyrekDeneme } = denemeSinirlari(simdi, surekli);
  if (s.sonDeneme > sonDeneme) return false;
  return s.ilkGorulme >= ilkGorulme || (seyrekDeneme !== null && s.sonDeneme <= seyrekDeneme);
}
// Aynı kuralın sınırları (sorgu zamanı gelmeyen satırı okumasın): son deneme en geç sonDeneme; ilk görülme ilkGorulme'den eskiyse son deneme en
// geç seyrekDeneme (null: hiç denenmez).
export function denemeSinirlari(simdi: Date, surekli: boolean): { sonDeneme: Date; ilkGorulme: Date; seyrekDeneme: Date | null } {
  const once = (ms: number): Date => new Date(simdi.getTime() - ms);
  return { sonDeneme: once(YENIDEN_DENEME_MS), ilkGorulme: once(DENEME_SURESI_GUN * 24 * 3_600_000), seyrekDeneme: surekli ? once(SEYREK_DENEME_MS) : null };
}

// Okunacak ilk kayıt no: imleçten geri pencere kadar önce; günlük tam okuma zamanı geldiyse baştan.
export function okumaBaslangici(imlec: { sonRef: number; sonTamOkuma: Date | null }, simdi: Date): { since: number; tam: boolean } {
  const tam = imlec.sonTamOkuma === null || simdi.getTime() - imlec.sonTamOkuma.getTime() >= TAM_OKUMA_ARALIGI_MS;
  return { since: tam ? 0 : Math.max(0, imlec.sonRef - GERI_PENCERE), tam };
}

// 4422 D2 (SENKRON S2): satış siparişi. VARSAYIM (ölçülmedi, 4419 ile aynı): Logo sipariş STATUS 4 sevk edilebilir, 1 öneri.
export const LOGO_SATIS_SEVK_EDILEBILIR = 4;
export const LOGO_SATIS_ONERI = 1;
export const SATIS_SIPARISI_ILETILERI = {
  oneri: 'Logo\'da öneri durumunda; sevk edilebilir yapılınca alınır.',
  numaraCoreda: 'Bu numara CORE\'da bir siparişin numarası: CORE\'un gönderdiği ama bağlanmamış fiş olabilir. Logo gönderimi sayfasında elle bağlayın.',
  bilinmeyenGonderim: 'Bu firmaya sonucu bilinmeyen bir CORE sipariş gönderimi var; çift sayılmasın diye gönderimin sonucu bekleniyor.',
  yetkisiz: 'Anahtarı açan kişinin satış siparişi açma ve fiyat görme yetkisi yok; anahtarı yetkili biri yeniden açmalı.',
  logodaYok: 'Logo\'da bu numarayla satış siparişi bulunamadı.',
  icerikYok: 'Logo içeriği aynada yok; sonraki turda yeniden okunur.',
  paraDegismis: 'Siparişin para birimi Logo\'dakinden farklı; satır eklenmez.',
} as const;
// Eksiği giderilmiş ama siparişe henüz girmemiş Logo satırının kısa adı.
export const SATIR_BEKLIYOR = 'Eklenmeyi bekliyor';
// Onaylı siparişe fiyatsız satır eklenmez; "Siparişe ekle" bu satırı saymaz.
export const SATIR_FIYATSIZ = 'Logo\'da fiyatı yok';

// Çift sayım şüphesi (SENKRON kesin cevaplar 2): ikisinden biri varsa alınmaz, "bekliyor".
export function satisSiparisiBekler(d: { numaraCoreda: boolean; bilinmeyenGonderimVar: boolean }): string[] {
  return [...(d.numaraCoreda ? [SATIS_SIPARISI_ILETILERI.numaraCoreda] : []), ...(d.bilinmeyenGonderimVar ? [SATIS_SIPARISI_ILETILERI.bilinmeyenGonderim] : [])];
}

const KALEM_EKSIGI: Readonly<Record<LogodanAlmaSatirDurumu, string | null>> = {
  eslesti: null, 'kart-yok': 'CORE\'da yok', 'birim-farkli': 'Birim farklı', 'fiyat-yok': 'Fiyat yok', hizmet: 'Hizmet satırı', kapali: 'Logo\'da kapalı', iptal: 'İptal',
  'sevk-edildi': 'Sevk edilmiş',
};
export const kalemEksigi = (durum: LogodanAlmaSatirDurumu | undefined): string | null => (durum === undefined ? null : KALEM_EKSIGI[durum]);

// Tür kaydının kullanıcıya gösterilebilir okuma hatası (köprü cevabından); başka hatanın iletisi gösterilmez, yalnız özeti yazılır.
export class LogoOkumaHatasi extends Error {
  readonly ileti: string;
  constructor(ileti: string) { super(ileti); this.name = 'LogoOkumaHatasi'; this.ileti = ileti; }
}

// Belge Logo'da yok (silinmiş); okunamayan belgeden ayrılır.
export class LogodaYokHatasi extends LogoOkumaHatasi {
  constructor(ileti: string) { super(ileti); this.name = 'LogodaYokHatasi'; }
}
// Kural reddinin iletisi kullanıcı içindir, gösterilir (satır neyin eksik olduğunu söyler); beklenmeyen hatanın yalnız özeti yazılır.
export const hataNedeni = (e: unknown): string =>
  (e instanceof LogoOkumaHatasi ? e.ileti : e instanceof UygulamaHatasi && e.durum < 500 ? e.message : hataOzeti(e));

// Ayna yalnız Logo'nun yerel saatini bölgesiz tutar (imleç karşılaştırması); yardımcının eklediği bölge ve eksik milisaniye düzeltilir,
// tanınmayan biçim boş kalır (sıfır uydurulmaz).
export function logoDegismesi(m: string | null): string | null {
  const r = m === null ? null : /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3})\d*)?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(m.trim());
  return r ? `${r[1]!}.${(r[2] ?? '').padEnd(3, '0')}` : null;
}

// 4635: Logo satırının durumu (aynanın logo_satir_durumlari dizisi).
export interface LogoSatirDurumu {
  ref: number; kod: string | null; miktar: string; sevkEdilen: string; kapali: boolean; iptal: boolean; onayDurumu: number | null;
}

// 4635: satış siparişi içeriğinden satır durumları (Logo'nun okunduğu hali; CORE kalemlerine yazılmaz).
export function satisSatirDurumlari(i: SatisSiparisiIcerigi): LogoSatirDurumu[] {
  return i.satirlar.map((x) => ({
    ref: x.logoKayitNo, kod: x.kod, miktar: x.miktar, sevkEdilen: x.sevkEdilen, kapali: x.kapali, iptal: x.iptal, onayDurumu: x.onayDurumu ?? null,
  }));
}

// 4635 D3: siparişin Logo'daki hali satırlarından çıkar. İptal satır sayılmaz; kapanan ya da bütünü sevk edilen satır kapalıdır. Satırı
// okunmamış siparişte null (Logo'daki hali bilinmiyor).
export const LOGO_SATIS_SEVK_EDILEMEZ = 2;
type LogodakiOzet = Pick<LogodakiDurum, 'hal' | 'oneri' | 'sevkEdilemez'>;
export function siparisinLogodakiHali(g: { yok: boolean; iptal: boolean | null; satirlar: readonly LogoSatirDurumu[] | null }): LogodakiOzet | null {
  const duz = (hal: LogodakiHal): LogodakiOzet => ({ hal, oneri: 0, sevkEdilemez: 0 });
  if (g.yok) return duz('yok');
  if (g.iptal === true) return duz('iptal');
  if (g.satirlar === null || g.satirlar.length === 0) return null;
  const gecerli = g.satirlar.filter((x) => !x.iptal);
  if (gecerli.length === 0) return duz('iptal');
  const acik = gecerli.filter((x) => !x.kapali && !(Number(x.sevkEdilen) > 0 && Number(x.sevkEdilen) >= Number(x.miktar)));
  if (acik.length === 0) return duz('kapandi');
  const oneri = acik.filter((x) => x.onayDurumu === LOGO_SATIS_ONERI).length;
  const sevkEdilemez = acik.filter((x) => x.onayDurumu === LOGO_SATIS_SEVK_EDILEMEZ).length;
  const kismi = acik.length < gecerli.length || acik.some((x) => Number(x.sevkEdilen) > 0);
  const hal = kismi ? 'kismi' : oneri === acik.length ? 'oneri' : sevkEdilemez === acik.length ? 'sevk-edilemez' : 'acik';
  return { hal, oneri, sevkEdilemez };
}
export function siparisLogodanFarkli(core: 'taslak' | 'onayli' | 'kapandi' | 'iptal', hal: LogodakiHal): boolean {
  const logodaBitti = hal === 'kapandi' || hal === 'iptal' || hal === 'yok';
  return core === 'iptal' ? hal !== 'iptal' && hal !== 'yok' : core === 'kapandi' ? hal !== 'kapandi' : logodaBitti;
}
export function satirinLogoOnayi(onayDurumu: number | null): LogodakiSatir['onay'] {
  return onayDurumu === LOGO_SATIS_ONERI ? 'oneri' : onayDurumu === LOGO_SATIS_SEVK_EDILEMEZ ? 'sevk-edilemez'
    : onayDurumu === LOGO_SATIS_SEVK_EDILEBILIR ? 'sevk-edilebilir' : null;
}

// 4635 D4: teklifin Logo'daki onay durumu; tanınmayan kod null (uydurulmaz).
const TEKLIF_HALI: Readonly<Record<number, LogodakiHal>> = { 0: 'teklif-oneri', 1: 'onay-bekliyor', 2: 'onaylanmadi', 4: 'onaylandi' };
export function teklifinLogodakiHali(g: { yok: boolean; iptal: boolean | null; logoDurumu: number | null }): LogodakiHal | null {
  return g.yok ? 'yok' : g.iptal === true ? 'iptal' : g.logoDurumu === null ? null : TEKLIF_HALI[g.logoDurumu] ?? null;
}
// beklenen: CORE'daki teklifin Logo'da olması gereken onay durumu (1, 2, 4). Öneri ve onay bekliyor ikisi de karar verilmemiş demektir.
export function teklifLogodanFarkli(beklenen: 1 | 2 | 4, hal: LogodakiHal): boolean {
  if (hal === 'iptal' || hal === 'yok') return beklenen !== 2;
  return beklenen === 1 ? hal !== 'teklif-oneri' && hal !== 'onay-bekliyor' : hal !== (beklenen === 4 ? 'onaylandi' : 'onaylanmadi');
}

// 4635: başlıktaki Logo iptali (türler ek.iptal'e yazar); bilinmiyorsa null.
export function baslikIptali(ek: Record<string, unknown> | undefined): boolean | null {
  const v = ek?.['iptal'];
  return typeof v === 'boolean' ? v : null;
}

// 4605: listedeki arama. i/ı/I/İ aynı harf, büyük-küçük farkı yok, boşluk teke iner; % ve _ harf olarak aranır. Sorgu alanı aynı
// biçimle karşılaştırır (lower(translate(alan, 'İIı', 'iii'))). Boş arama: null (hepsi).
export function aynaAramaKalibi(ara: string): string | null {
  const m = ara.trim().replace(/\s+/g, ' ').replace(/[İIı]/g, 'i').toLocaleLowerCase('tr');
  return m === '' ? null : `%${m.replace(/[\\%_]/g, (k) => `\\${k}`)}%`;
}
// Alınmayı durdurmayan kalem eksikleri (Logo'da sevk edilmiş ya da karşılanmış satır, teklifin kartsız kalemi): "Kalem eksik" kümesine girmez.
export const DURDURMAYAN_KALEM_EKSIKLERI: readonly string[] = ['Sevk edilmiş', 'Karşılanmış', 'CORE\'da yok, tanım olur', 'İptal', 'Logo\'da kapalı', 'Hizmet satırı', 'Malzeme dışı satır', 'Malzeme ya da hizmet değil'];
const KART_EKSIKLERI: ReadonlySet<string> = new Set(['CORE\'da yok', 'CORE\'da pasif']);

// 4763 S2 (saf): listedeki "Eksik" sütunu. Kalem sayıları ayna kalemlerinin eksik adlarından; hiçbir başlığa girmeyen eksik "diger" olur.
export function belgeEksigi(
  satirlar: readonly { eksik: string | null }[], b: { firma: boolean; termin: boolean; fiyat: number; bekler: boolean },
): LogoEksigi {
  const say = (uyar: (e: string) => boolean): number => satirlar.filter((k) => k.eksik !== null && uyar(k.eksik)).length;
  const malzeme = say((e) => KART_EKSIKLERI.has(e));
  const eklenecek = say((e) => e === SATIR_BEKLIYOR);
  const satir = say((e) => !KART_EKSIKLERI.has(e) && e !== SATIR_BEKLIYOR && !DURDURMAYAN_KALEM_EKSIKLERI.includes(e));
  const bulunan = malzeme + eklenecek + satir + b.fiyat > 0 || b.firma || b.termin;
  return { malzeme, satir, eklenecek, fiyat: b.fiyat, firma: b.firma, termin: b.termin, diger: b.bekler && !bulunan, logodaDegisti: false };
}

// Bekleyen belgenin hali. Numara yalnız tamamlanınca sipariş olacak belgeye ayrılır; numarasız "salt" belgenin alınacak satırı yoktur.
// Öneri yalnız siparişin Logo durumudur; talep ve teklifin durum kodları başka anlamdadır.
export function bekleyenHali(tur: LogoOtomatikAlmaTuru, a: { durum: LogoAlinamayanDurumu; logoDurumu: number | null; ayrilanNo: string | null }): LogoBekleyenHali {
  if (a.durum === 'iptal') return 'iptal';
  if (a.durum === 'hata') return 'okunamadi';
  if (a.durum === 'bekliyor') return 'cift-sayim';
  if (a.ayrilanNo === null) return 'alinmaz';
  return (tur === 'satis-siparisi' || tur === 'satin-alma-siparisi') && a.logoDurumu === LOGO_SATIS_ONERI ? 'oneri' : 'eksik';
}

// Logo'daki belge no elle yazılır (boşluk, küçük harf); CORE numaraları büyük harf ve boşluksuzdur. Karşılaştırma bu biçimde.
export const coreNumarasi = (no: string): string => no.trim().toUpperCase();

// Uçsuz açılışın denetim kaydı (iş adıyla; gerçek uç yolu değildir).
export const OTOMATIK_ALMA_DENETIM_YOLU = '/is/logo-senkron';
export const OTOMATIK_ALMA_KAYNAGI = 'Logo otomatik alma';

// 4422 D4: Logo satış teklifi CORE teklifine. Firma Logo cari koduyla eşleşmeli; kalem kartla eşleşirse kartlı, eşleşmezse Logo kodu ve adıyla
// tanım satırı (CORE teklifi kartsız parça tutar, siparişe dönüşmeden kart bağlanır). Birim fiyat Logo satır tutarı / miktar (satır iskontosu
// fiyata girer; VARSAYIM), KDV satırlar tek oranlıysa o oran, değilse sürüm oransız. İptal teklif ve kalemsiz teklif alınmaz.
export const SATIS_TEKLIFI_ILETILERI = {
  kartYokTanim: 'CORE\'da yok, tanım olur',
  kartGirmezTanim: 'Kart teklife girmez, tanım olur',
  iptal: 'Teklif Logo\'da iptal edilmiş; alınmaz.',
  kalemYok: 'Teklifte kalem yok.',
  miktar: (sira: number) => `${sira}. kalemde miktar sıfır ya da okunamadı.`,
  fiyat: (sira: number) => `${sira}. kalemde birim fiyat okunamadı.`,
  numaraCoreda: 'Bu numarada CORE\'da teklif var (CORE\'un gönderdiği teklif olabilir); çift kayıt olmasın diye bekler. Logo gönderimi sayfasında bağlayın.',
  bilinmeyenGonderim: 'Bu müşteriye CORE\'dan gönderilen bir teklifin Logo sonucu bilinmiyor; çift kayıt olmasın diye bekler.',
  icerikYok: 'Teklif içeriği okunmamış.',
  yetkisiz: 'Anahtarı açan kişinin teklif yazma ya da fiyat görme yetkisi yok; anahtarı yetkili biri yeniden açmalı.',
  logodaYok: 'Logo\'da bu kayıt numarasıyla satış teklifi yok.',
  verilmis: 'teklif müşteriye verilmiş görünüyor. Geçerliliği kalmadıysa teklifte müşterinin reddettiğini işaretleyin.',
} as const;

export interface LogoTeklifKalemi extends LogoFiyatliSatir { kod: string | null; ad: string | null; miktar: string; birim: string | null; tutar: string | null; kdvOrani: string | null }
export interface LogoTeklifi { no: string | null; iptal: boolean; dovizTuru: number | null; kur?: string | null; satirlar: readonly LogoTeklifKalemi[] }
export interface TeklifTaslagi {
  satirlar: { malzemeNo: number | null; tanim: string; miktar: string; birim: string | null }[];
  birimFiyatlar: string[];
  kdvOrani: string | null;
  paraBirimi: string;
}

// 4763 (saf): ekranda görünen teklifin para birimi, tutarı ve fiyatları. Dövizli teklifte belge dövizindeki Logo fiyatı; Logo'nun TL tutarı
// döviz diye gösterilmez.
export function teklifGosterimi(t: { dovizTuru: number | null; kur?: string | null; net: string | null; satirlar: readonly (LogoFiyatliSatir & { tutar: string | null })[] }): {
  paraBirimi: string | null; net: string | null; satirlar: { birimFiyat: string | null; tutar: string | null }[];
} {
  const paraBirimi = t.dovizTuru === null || t.dovizTuru === 0 ? 'TRY' : Object.entries(LOGO_DOVIZ_TURLERI).find(([, v]) => v === t.dovizTuru)?.[0] ?? null;
  if (paraBirimi === 'TRY') return { paraBirimi, net: t.net, satirlar: t.satirlar.map((k) => ({ birimFiyat: k.fiyat, tutar: k.tutar })) };
  return {
    paraBirimi, net: null,
    satirlar: t.satirlar.map((k) => ({ birimFiyat: paraBirimi === null ? null : logoBirimFiyati(paraBirimi, t.dovizTuru, k, t.kur ?? null).fiyat, tutar: null })),
  };
}

const ayniBirim = (a: string | null, b: string | null): boolean => a !== null && b !== null && a.trim().toLocaleUpperCase('tr') === b.trim().toLocaleUpperCase('tr');
const dortOndalik = (n: number): string => n.toFixed(4).replace(/\.?0+$/, '');

export function logoTeklifiDegerlendir(
  t: LogoTeklifi, b: {
    firmaVar: boolean; firmaEksigi: string | null; kartlar: ReadonlyMap<string, { no: number; aktif: boolean; birim: string | null }>; paraBirimi: string | null; paraEksigi: string | null;
    // 4763: kartı teklife giremeyen satırların sırası (satılmayan tür, kesirli adet).
    kartsizSatirlar?: ReadonlySet<number>;
  },
): { eksikler: string[]; kalemEksikleri: (string | null)[]; taslak: TeklifTaslagi | null; bekler: boolean } {
  const eksikler: string[] = [];
  if (t.iptal) eksikler.push(SATIS_TEKLIFI_ILETILERI.iptal);
  if (b.firmaEksigi !== null) eksikler.push(b.firmaEksigi);
  if (b.paraEksigi !== null) eksikler.push(b.paraEksigi);
  if (t.satirlar.length === 0) eksikler.push(SATIS_TEKLIFI_ILETILERI.kalemYok);
  const kalemEksikleri: (string | null)[] = [];
  const satirlar: TeklifTaslagi['satirlar'] = [];
  const birimFiyatlar: string[] = [];
  t.satirlar.forEach((k, i) => {
    const miktar = Number(k.miktar);
    const tutar = k.tutar === null ? null : Number(k.tutar);
    const tlFiyat = tutar !== null && Number.isFinite(tutar) && miktar > 0 ? tutar / miktar : k.fiyat === null ? null : Number(k.fiyat);
    // 4464: dövizli teklifte TL tutar ve fiyat yerine belge dövizindeki Logo fiyatı (PRPRICE).
    const doviz = b.paraBirimi === null || b.paraBirimi === 'TRY' ? null : logoBirimFiyati(b.paraBirimi, t.dovizTuru, k, t.kur ?? null);
    const fiyat = doviz === null ? tlFiyat : doviz.fiyat === null ? null : Number(doviz.fiyat);
    let eksik: string | null = null;
    if (!(miktar > 0)) eksik = SATIS_TEKLIFI_ILETILERI.miktar(i + 1);
    else if (doviz !== null && doviz.eksik !== null) eksik = DOVIZ_FIYATI_ILETILERI[doviz.eksik](`${String(i + 1)}. kalem`, b.paraBirimi ?? '');
    else if (fiyat === null || !Number.isFinite(fiyat) || fiyat < 0) eksik = SATIS_TEKLIFI_ILETILERI.fiyat(i + 1);
    kalemEksikleri.push(eksik);
    if (eksik !== null) { eksikler.push(eksik); return; }
    const kart = k.kod === null ? undefined : b.kartlar.get(k.kod);
    // Birimi farklı ya da teklife giremeyen karta bağlanmaz (miktar kartın biriminde sayılırdı); tanım satırı olur, kart siparişe dönüşmeden bağlanır. Kartsız satırda
    // Logo birimi tanımda yazar (CORE birim listesinde olmayabilir).
    const malzemeNo = kart?.aktif === true && ayniBirim(kart.birim, k.birim) && b.kartsizSatirlar?.has(i) !== true ? kart.no : null;
    const ad = [k.kod, k.ad].filter((x) => x !== null && x !== '').join(' · ') || `${String(i + 1)}. kalem`;
    const tanim = malzemeNo === null && k.birim !== null ? `${ad} (${k.birim})` : ad;
    satirlar.push({ malzemeNo, tanim: tanim.slice(0, 200), miktar: k.miktar, birim: null });
    birimFiyatlar.push(doviz?.fiyat ?? dortOndalik(fiyat!));
  });
  const oranlar = new Set(t.satirlar.map((k) => k.kdvOrani));
  const kdv = oranlar.size === 1 ? [...oranlar][0] ?? null : null;
  // Kalemsiz ve iptal teklif açılmaz; ötekinin eksiği giderilebilir (4763).
  const bekler = !t.iptal && t.satirlar.length > 0;
  const taslak = eksikler.length === 0 && b.firmaVar && b.paraBirimi !== null ? { satirlar, birimFiyatlar, kdvOrani: kdv, paraBirimi: b.paraBirimi } : null;
  return { eksikler, kalemEksikleri, taslak, bekler };
}

// 4515 (soru 1 a): senkron anahtarı açılmadan önceki tarihli fiş de aynaya başlıkla girer; içeriği okunmaz, kendiliğinden alınmaz, kişi
// "CORE'a al" ile tek tek alır. Okumanın alt sınırı yalnız tarihtir: Logo yardımcısı açık dönemin dışını zaten vermez.
export const OKUMA_ILK_TARIHI = '2000-01-01';
export const gecmisFisMi = (tarih: string, ilkGun: string): boolean => tarih < ilkGun;
// 4763: numara ayrılmış belge, anahtar sonradan kapatılıp yeniden açılsa da geçmiş sayılmaz; yoksa numarasıyla sonsuza dek beklerdi.
export const gecmisKayitMi = (a: { tarih: string; ayrilanNo: string | null }, ilkGun: string): boolean => a.ayrilanNo === null && gecmisFisMi(a.tarih, ilkGun);
export const firmaYokMu = (neden: string, cari: string): boolean => neden.includes(`CORE'da yok (Logo cari ${cari})`);
export const CORE_A_AL_ILETILERI = {
  gecmis: 'Senkron açılmadan önceki tarihli; "CORE\'a al" ile alınır.',
  turYok: 'Bu belge türü Logo\'dan elle alınamıyor.',
  kopruYok: 'Logo bağlantısı bu sunucuda tanımlı değil.',
  yok: 'Logo satırı bulunamadı; liste yenilenmiş olabilir.',
  zatenAlindi: (no: string) => `Bu fiş zaten CORE'da: ${no}.`,
  gecmisDegil: 'Bu fiş senkronla kendiliğinden alınır; eksiği giderin, sonraki turda (ya da Yenile ile) gelir.',
  coredaVar: (no: string) => `Bu fiş CORE'da var: ${no}. Yeniden alınmadı (çift sayım).`,
  alinamadi: 'CORE\'a alınamadı; eksikler satırda yazılı.',
  olasi: (no: string) => `CORE'da aynı firmanın ${no} kaydında aynı kart ve miktar var; aynı kayıt değilse onaylayarak alın.`,
} as const;
export const CIFT_SAYIM_ILETILERI = {
  turYok: 'Bu belge türünde çift sayım kararı verilmiyor.',
  supheYok: 'Belgede çift sayım şüphesi yok; liste yenilenmiş olabilir.',
  firmaYok: 'Logo carisi CORE\'da bir firmaya bağlı değil; önce firmayı bağlayın.',
  farkDegisti: 'Belge bu arada Logo\'da yeniden değişti ya da fark kapandı; sayfayı yenileyin.',
  gonderiliyor: 'Seçilen CORE belgesi şu an Logo\'ya gönderiliyor; sonuç gelince yeniden bakın.',
  musteriNoBos: (no: string, siparis: string) => `Müşteri sipariş no ${no} ${siparis} siparişinde kullanıldığı için boş bırakıldı.`,
} as const;
// R1 (4515 Risk): geçmiş fişte aynı firmanın açık CORE kaydında aynı kart ve miktar varsa olası eşleşmedir; kişi o numarayı onaylamadan alınmaz.
export function olasiEslesmeReddi(olasi: string | null, onay: string | null): string | null {
  if (olasi === null) return null;
  return onay !== null && coreNumarasi(onay) === coreNumarasi(olasi) ? null : olasi;
}

// 4515 madde 4: değişenler imleci. Yardımcı değişme zamanını dilimli verir ve dilimsiz "after"ı UTC sayar (EkDegisenler.cs AssumeUniversal);
// imleç sütunu dilimsiz biçim ister: imleç UTC tutulur, istekte "Z" eklenir. İlk turda imleç turun biraz gerisine kurulur (iki sunucunun
// saat farkı); o turda Logo bütün başlıklar zaten okunduğu için değişenler okunmaz.
export const DEGISEN_ILK_GERI_MS = 10 * 60_000;
export function degisenImleci(m: string | null): string | null {
  if (m === null) return null;
  const t = Date.parse(m);
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 23);
}
export const degisenAfter = (imlec: string): string => `${imlec}Z`;
export const SIPARISE_EKLE_ILETILERI = {
  turYok: 'Bu belge türünde satır siparişe elle eklenmez.',
  kapali: 'Logo senkronu kapalı; Logo\'daki son hali bilinmeden satır eklenmez. Açmak için Sistem Ayarları > Logo (muhasebe).',
  acilmadi: 'Bu Logo siparişi CORE\'da henüz açılmadı; önce eksikleri giderin.',
  eksikYok: 'Siparişte eksik satır yok.',
  icerikEski: 'Sipariş Logo\'da değişti, içeriği henüz okunamadı; yeniden okununca eklenebilir.',
  eklenemedi: 'Eklenecek satır yok.',
} as const;
export const LOGODA_YOK_ILETISI = 'Logo\'da artık yok (silinmiş).';
