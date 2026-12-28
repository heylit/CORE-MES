import type { FasonMalzemeCevabi, KaliteDurumu, KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { SERBEST_YERLER } from './depo.ts';
import { bindenMetin, binde, sktGecmisMi } from './ortak.ts';
import { sktSirasi } from './yardimci.ts';

// 5464: ilk operasyonu fason olan işin, gönderimle firmaya taşınmamış ham maddesi.
export const DUSULMEMIS_DONUS = 'Malzemesi stoktan düşülmemiş fason dönüşü';
export const dusulmemisDonusAciklamasi = (emirNo: string, opNo: number): string => `${DUSULMEMIS_DONUS} · emir ${emirNo} · OP ${String(opNo)}`;
export const dusulmemisDonusUyarisi = (emirNo: string, opNo: number, kalemler: readonly { ad: string; miktar: string }[]): string =>
  `${emirNo} OP ${String(opNo)}: dönüş yazıldı ama malzemesi stoktan düşülmedi (${kalemler.map((k) => `${k.ad}: ${k.miktar}`).join('; ')}). Eksik, işin stok hareketlerinde görünür.`;
export const fasonMalzemesiMetni = (k: { emirNo: string; opNo: number; adet: number | null; malzemeler: readonly { kod: string | null; ad: string | null; birim: string | null; gereken: string }[] }): string =>
  `${k.emirNo} OP ${String(k.opNo)}: dönen ${String(k.adet ?? '')} adedin malzemesinin stoktan düşüldüğüne dair kayıt yok (${k.malzemeler.map((m) => `${m.kod ?? m.ad ?? ''}: ${m.gereken} ${m.birim ?? ''}`.trim()).join('; ')}). Şimdi düşülsün mü, zaten düşüldü mü?`;

// Dönüşte düşülen malzemenin firmaya geçişi gidişin kendi taşıması gibi yazılır; açıklaması onu gidişte taşınandan ayırır.
export const DONUSTE_DUSULEN = 'malzemesi dönüşte düşüldü';
// Dönüşteki cevabın düzeltmesi ayrı harekettir, düzelttiği satırın kimliğini taşır; kendisi geri alınınca satır yeniden düzeltilebilir.
export const SONRADAN_DUSULEN = 'Fason dönüşünün malzemesi sonradan düşüldü';
export const GERI_KONAN = 'Fason dönüşünde düşülen malzeme geri kondu';
export const malzemeDuzeltmesiAciklamasi = (eylem: MalzemeDuzeltmesi, emirNo: string, opNo: number | null, hareketId: number): string =>
  `${eylem === 'dus' ? SONRADAN_DUSULEN : GERI_KONAN} · emir ${emirNo}${opNo === null ? '' : ` · OP ${String(opNo)}`} · hareket ${String(hareketId)}`;
export const sonradanDusmeMetni = (k: { emirNo: string; opNo: number; malzemeler: readonly { kod: string | null; ad: string | null; gereken: string }[] }): string =>
  `${k.emirNo} OP ${String(k.opNo)}: fason dönüşünün düşülmemiş malzemesi (${k.malzemeler.map((m) => `${m.kod ?? m.ad ?? ''}: ${m.gereken}`).join('; ')}) aşağıdaki yerlerden düşülür.`;
export type MalzemeDuzeltmesi = 'dus' | 'geri_koy';
export function malzemeDuzeltmesi(h: { tur: string; geriAlindi: boolean; aciklama: string | null }): MalzemeDuzeltmesi | null {
  if (h.geriAlindi || h.aciklama === null) return null;
  if (h.tur === 'giris' && h.aciklama.startsWith(DUSULMEMIS_DONUS)) return 'dus';
  return h.tur === 'transfer' && h.aciklama.includes(` · ${DONUSTE_DUSULEN} · `) ? 'geri_koy' : null;
}

export interface FasonMalzemeSatiri { konumId: number; konum: string; partiId: number | null; parti: string | null; kaliteDurumu: KaliteDurumu; miktar: bigint }
interface Aday {
  bakiyeId: number; konumId: number; konumKod: string; konumTur: string; partiId: number | null; parti: string | null; kaliteDurumu: KaliteDurumu; ilkGiris: string; sonKullanma: string | null; kendi: boolean; serbest: bigint;
}
const ISTASYON_YERLERI: readonly string[] = ['istasyon', 'ara_alan'] satisfies KonumTuru[];
const ALINMAZ: readonly string[] = ['uretim_cikisi', 'kisi'] satisfies KonumTuru[];
// Önce sağlam, sonra şartlı; aynı kalitede sevkiyat alanındaki ve işin adına duran, depo, en son istasyon; aynı yerde önce bozulan, önce giren.
// hak: başka işlere ayrılmamış miktar; işin adına duran ondan düşmez, o zaten bu işindir.
export function fasonMalzemeSirasi(adaylar: readonly Aday[], istenen: bigint, hak: bigint, bugun: string): FasonMalzemeSatiri[] {
  const yer = (a: Aday): number => (a.konumTur === 'sevkiyat' ? 0 : a.kendi ? 1 : ISTASYON_YERLERI.includes(a.konumTur) ? 3 : 2);
  const kalite = (a: Aday): number => (a.kaliteDurumu === 'serbest' ? 0 : 1);
  const uygun = adaylar.filter((a) => (a.konumTur === 'sevkiyat' ? a.kendi : SERBEST_YERLER[a.konumTur as KonumTuru] && !ALINMAZ.includes(a.konumTur)) && !sktGecmisMi(a.sonKullanma, bugun))
    .sort((a, b) => kalite(a) - kalite(b) || yer(a) - yer(b) || sktSirasi(a.sonKullanma, b.sonKullanma) || Date.parse(a.ilkGiris) - Date.parse(b.ilkGiris) || a.bakiyeId - b.bakiyeId);
  const secilen: FasonMalzemeSatiri[] = [];
  let [kalan, ortak] = [istenen, hak];
  for (const a of uygun) {
    if (kalan <= 0n) break;
    const alinabilir = a.kendi || a.serbest < ortak ? a.serbest : ortak;
    const miktar = alinabilir < kalan ? alinabilir : kalan;
    if (miktar <= 0n) continue;
    kalan -= miktar;
    if (a.konumTur !== 'sevkiyat') ortak = ortak > miktar ? ortak - miktar : 0n;
    const ayni = secilen.find((s) => s.konumId === a.konumId && s.partiId === a.partiId && s.kaliteDurumu === a.kaliteDurumu);
    if (ayni !== undefined) ayni.miktar += miktar;
    else secilen.push({ konumId: a.konumId, konum: a.konumKod, partiId: a.partiId, parti: a.parti, kaliteDurumu: a.kaliteDurumu, miktar });
  }
  return secilen;
}
// Kişi neyin nereden düşeceğini görerek onaylar; arada satırlar değiştiyse soru yenilenir.
export function malzemeCevabiTutar(gorulen: NonNullable<FasonMalzemeCevabi['satirlar']>, satirlar: readonly FasonMalzemeSatiri[]): boolean {
  const anahtar = (s: { konumId: number; partiId: number | null; kaliteDurumu: string; miktar: string }): string => `${String(s.konumId)}:${String(s.partiId)}:${s.kaliteDurumu}:${s.miktar}`;
  const a = gorulen.map((s) => anahtar({ ...s, konumId: Number(s.konumId), partiId: s.partiId === null ? null : Number(s.partiId), miktar: bindenMetin(binde(s.miktar)) })).sort();
  const b = satirlar.map((s) => anahtar({ ...s, miktar: bindenMetin(s.miktar) })).sort();
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
