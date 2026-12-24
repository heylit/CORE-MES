import { olcekle, olcekliMetin } from '#paylasilan/ondalik.ts';
import { ISKONTO_ONAY_ESIGI } from '#paylasilan/sozlesme/siparisler.ts';

// 291 a, 4935 (SIP-5 a): sürüm üç nedenle onay bekler: %10'u aşan iskonto, önceki fiyata göre %10'u aşan indirim, sınırı aşan tutar.
// İndirim ve tutar nedeni sürüm verilirken bir kez hesaplanıp yazılır; sınır, kur ya da fiyat sonradan değişince verilmiş sürüm değişmez.

const FIYAT = 4;
const MIKTAR = 4;
const KUR = 6;

export interface OnayKalemi { id: number; malzemeNo: number | null; tanim: string; birim: string | null; miktar: string }
// onay: sürüm onay istemedi, onaylandı ya da onayı hiç verilmedi (müşteriye gitmedi).
export interface OncekiSurum { onay: 'gerekmez' | 'onayli' | 'bekliyor'; fiyatlar: readonly { satirId: number; birimFiyat: string; iskontoluFiyat: string }[] }
export interface TutarNedeni {
  tutar: string; sinir: string; paraBirimi: string;
  // Para birimleri aynıysa ikisi de null; farklıysa biri null ise o paranın kayıtlı kuru yoktur.
  kur: string | null; sinirKuru: string | null; kurGunu: string | null;
}
export interface OnayNedenleri { indirim: string | null; tutar: TutarNedeni | null }

export const iskontoOnayiGerekir = (iskontoOrani: string): boolean => olcekle(iskontoOrani, 2) > BigInt(ISKONTO_ONAY_ESIGI) * 100n;

// Sürümün onayı bekleniyor mu: neden satırı olmayan (4935'ten önceki ya da nedensiz) sürüm yalnız iskontosuyla okunur.
export const surumOnayiGerekir = (v: { iskontoOrani: string; nedenVar: boolean }): boolean => v.nedenVar || iskontoOnayiGerekir(v.iskontoOrani);

const duz = (s: string): string => s.trim().toLocaleLowerCase('tr');
// Kalemler değiştiyse karşılık karttan, kartsızda tanımdan bulunur; birimi farklı kalemin fiyatı karşılaştırılmaz.
const ayniKalem = (a: OnayKalemi, b: OnayKalemi): boolean =>
  (a.malzemeNo !== null && b.malzemeNo !== null ? a.malzemeNo === b.malzemeNo : duz(a.tanim) === duz(b.tanim))
  && (a.birim === null || b.birim === null || a.birim === b.birim);

// Aynı kart birden çok miktarla teklif edildiyse yeni miktarı geçmeyen en büyük kademe, yoksa en küçük kademe.
function karsiligi(kalem: OnayKalemi, adaylar: readonly OnayKalemi[]): OnayKalemi | undefined {
  const kendi = adaylar.find((a) => a.id === kalem.id);
  if (kendi !== undefined) return kendi;
  const miktar = olcekle(kalem.miktar, MIKTAR);
  const sirali = adaylar.filter((a) => ayniKalem(kalem, a)).map((a) => ({ a, m: olcekle(a.miktar, MIKTAR) })).sort((x, y) => (x.m < y.m ? -1 : x.m > y.m ? 1 : 0));
  return (sirali.findLast((x) => x.m <= miktar) ?? sirali[0])?.a;
}

export const iskontoluFiyat = (birimFiyat: string, iskontoOrani: string): bigint =>
  olcekle(olcekliMetin(olcekle(birimFiyat, FIYAT) * (10_000n - olcekle(iskontoOrani, 2)), FIYAT + 4), FIYAT);

// Önceki fiyata göre indirim yüzdesi; eşiği aşmıyorsa ya da karşılaştırılacak fiyat yoksa null. Dayanak, son onaylanan sürümden bu yana
// verilmiş en yüksek fiyattır: küçük indirimler birikir, onaylanmış fiyat yeniden sorulmaz. Müşteriye gitmemiş sürüm dayanak olmaz; yalnız
// hiç verilmiş sürüm yokken olur, yoksa bekleyen iskonto aynı fiyat elle yazılarak onaysız geçerdi.
export function fiyatIndirimi(
  yeni: { fiyatlar: readonly { satirId: number; birimFiyat: string }[]; iskontoOrani: string }, oncekiler: readonly OncekiSurum[], kalemler: readonly OnayKalemi[],
): string | null {
  const kalem = new Map(kalemler.map((k) => [k.id, k]));
  const verilmis = oncekiler.filter((v) => v.onay !== 'bekliyor');
  const sayilan = verilmis.length > 0 ? verilmis : oncekiler;
  const dayanaklar = sayilan.slice(Math.max(sayilan.findLastIndex((v) => v.onay === 'onayli'), 0)).map((v) => ({
    adaylar: v.fiyatlar.flatMap((f) => kalem.get(f.satirId) ?? []),
    fiyat: new Map(v.fiyatlar.map((f) => [f.satirId, olcekle(v.onay === 'onayli' ? f.iskontoluFiyat : f.birimFiyat, FIYAT)])),
  }));
  let onceki = 0n;
  let simdiki = 0n;
  for (const f of yeni.fiyatlar) {
    const k = kalem.get(f.satirId);
    if (k === undefined) continue;
    let dayanak: bigint | null = null;
    for (const d of dayanaklar) {
      const es = karsiligi(k, d.adaylar);
      const fiyat = es === undefined ? undefined : d.fiyat.get(es.id);
      if (fiyat !== undefined && (dayanak === null || fiyat > dayanak)) dayanak = fiyat;
    }
    if (dayanak === null) continue;
    const miktar = olcekle(k.miktar, MIKTAR);
    onceki += dayanak * miktar;
    // Bir kalemin fiyat artışı ötekinin indirimini örtmez.
    const fiyat = iskontoluFiyat(f.birimFiyat, yeni.iskontoOrani);
    simdiki += (fiyat < dayanak ? fiyat : dayanak) * miktar;
  }
  if ((onceki - simdiki) * 100n <= BigInt(ISKONTO_ONAY_ESIGI) * onceki) return null;
  // Yukarı yuvarlanır: eşiği binde birle aşan indirim ekranda eşiğin kendisi gibi görünmesin.
  return olcekliMetin(((onceki - simdiki) * 10_000n + onceki - 1n) / onceki, 2);
}

// İskonto öncesi, KDV hariç toplam; satır tutarı formdaki gibi iki ondalığa yuvarlanır.
export function araToplam(fiyatlar: readonly { satirId: number; birimFiyat: string }[], kalemler: readonly OnayKalemi[]): string {
  const miktar = new Map(kalemler.map((k) => [k.id, k.miktar]));
  const toplam = fiyatlar.reduce((t, f) => t + olcekle(olcekliMetin(olcekle(f.birimFiyat, FIYAT) * olcekle(miktar.get(f.satirId) ?? '0', MIKTAR), FIYAT + MIKTAR), 2), 0n);
  return olcekliMetin(toplam, 2);
}

// eski: kur, finansın kayıt kuralındaki süreden eskidir; tutarı küçük gösterebileceği için sınır karşılaştırmasında yeterli sayılmaz.
export interface KayitliKur { kur: string; tarih: string; eski: boolean }
const tlSiniriAsar = (tutar: string, kur: string, sinir: string, sinirKuru: string): boolean =>
  olcekle(tutar, 2) * olcekle(kur, KUR) > olcekle(sinir, 2) * olcekle(sinirKuru, KUR);
// Sınır aşılmıyorsa null. Farklı para birimlerinde ikisi de TL'ye çevrilir; kuru kayıtlı olmayan ya da eskimiş para sınırı aşmış sayılır.
export function tutarNedeni(
  teklif: { tutar: string; paraBirimi: string; kur: KayitliKur | null }, sinir: { tutar: string; paraBirimi: string; kur: KayitliKur | null },
): TutarNedeni | null {
  const ortak = { tutar: teklif.tutar, sinir: sinir.tutar, paraBirimi: sinir.paraBirimi };
  if (teklif.paraBirimi === sinir.paraBirimi) return olcekle(teklif.tutar, 2) > olcekle(sinir.tutar, 2) ? { ...ortak, kur: null, sinirKuru: null, kurGunu: null } : null;
  const { kur: k, tarih: gun } = teklif.kur ?? { kur: null, tarih: null };
  const { kur: s, tarih: sinirGunu } = sinir.kur ?? { kur: null, tarih: null };
  const eski = teklif.kur?.eski === true || sinir.kur?.eski === true;
  if (k !== null && s !== null && !eski && !tlSiniriAsar(teklif.tutar, k, sinir.tutar, s)) return null;
  // Lira tarafının günü kur günü değildir; iki döviz varsa eskisi yazılır.
  const gunler = [teklif.paraBirimi === 'TRY' ? null : gun, sinir.paraBirimi === 'TRY' ? null : sinirGunu].filter((g) => g !== null).sort();
  return { ...ortak, kur: k, sinirKuru: s, kurGunu: gunler[0] ?? null };
}

// Tutar sınırı aşmadığı hâlde kuru eski diye onaya giden sürüm; ekran nedeni "sınırın üstünde" diye yazmasın.
export const yalnizKurEski = (n: Pick<TutarNedeni, 'tutar' | 'sinir' | 'kur' | 'sinirKuru'>): boolean =>
  n.kur !== null && n.sinirKuru !== null && !tlSiniriAsar(n.tutar, n.kur, n.sinir, n.sinirKuru);

export const nedenVar = (n: OnayNedenleri): boolean => n.indirim !== null || n.tutar !== null;

const yuzde = (oran: string): string => `%${oran.includes('.') ? oran.replace(/\.?0+$/, '') : oran}`.replace('.', ',');
// Bildirim metni; alıcısı ayardan genişletilebilir, bu yüzden tutar, sınır, kur ve indirimin yüzdesi yazılmaz.
export function onayNedeniMetni(iskontoOrani: string, n: OnayNedenleri): string {
  return [
    ...(iskontoOnayiGerekir(iskontoOrani) ? [`${yuzde(iskontoOrani)} iskonto`] : []),
    ...(n.indirim === null ? [] : ['önceki fiyata göre indirim']),
    ...(n.tutar === null ? [] : ['tutar sınırı']),
  ].join(', ');
}

export const SURUM_ONAYSIZ_GITMEZ = 'Sürüm onay bekliyor; onaylanmadan müşteriye gönderilmez.';
export const ESKI_SURUM_TERMINI_BILINMIYOR = 'Bu eski sürümün termin onayı bilinmiyor; son sürümü ya da kabul edilen sürümü gönderin.';
