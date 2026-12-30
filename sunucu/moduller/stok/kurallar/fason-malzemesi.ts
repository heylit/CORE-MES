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
  bakiyeId: number; konumId: number; konumKod: string; konumTur: string; partiId: number | null; parti: string | null; kaliteDurumu: KaliteDurumu; ilkGiris: string; sonKullanma: string | null; kendi: boolean; musterinin?: true; serbest: bigint;
  // Ana işin adına verilmiş üretim lotu: işin kendi lotundan sonra gelir, ana işin kalan ihtiyacından fazlası alınır.
  ustten?: boolean;
}
const ISTASYON_YERLERI: readonly string[] = ['istasyon', 'ara_alan'] satisfies KonumTuru[];
const ALINMAZ: readonly string[] = ['uretim_cikisi', 'kisi'] satisfies KonumTuru[];
// Önce sağlam, sonra şartlı; aynı kalitede sevkiyat alanındaki ve işin adına duran, depo, en son istasyon; aynı yerde önce bozulan, önce giren.
// hak: başka işlere ayrılmamış miktar; işin adına duran ondan düşmez, o zaten bu işindir. ustHakki: ana işin lotlarından alınabilecek.
// bizden (5459): müşterinin partisi olmayan satırlardan alınabilecek; işin müşterisinin partisi aynı kalitede işin adına durandan hemen sonra gelir.
export function fasonMalzemeSirasi(adaylar: readonly Aday[], istenen: bigint, hak: bigint, bugun: string, ustHakki = 0n, bizden: bigint = hak): FasonMalzemeSatiri[] {
  const yer = (a: Aday): number => (a.konumTur === 'sevkiyat' ? 0 : a.kendi ? 1 : a.musterinin === true ? 1.5 : ISTASYON_YERLERI.includes(a.konumTur) ? 3 : 2);
  const kalite = (a: Aday): number => (a.kaliteDurumu === 'serbest' ? 0 : 1);
  const uygun = adaylar.filter((a) => (a.konumTur === 'sevkiyat' ? a.kendi : SERBEST_YERLER[a.konumTur as KonumTuru] && !ALINMAZ.includes(a.konumTur)) && !sktGecmisMi(a.sonKullanma, bugun))
    .sort((a, b) => kalite(a) - kalite(b) || yer(a) - yer(b) || Number(a.ustten === true) - Number(b.ustten === true) || sktSirasi(a.sonKullanma, b.sonKullanma) || Date.parse(a.ilkGiris) - Date.parse(b.ilkGiris) || a.bakiyeId - b.bakiyeId);
  const secilen: FasonMalzemeSatiri[] = [];
  let [kalan, ortak, bizim, ust] = [istenen, hak, bizden, ustHakki];
  for (const a of uygun) {
    if (kalan <= 0n) break;
    const sinir = a.ustten === true ? ust : a.kendi ? a.serbest : a.musterinin === true || ortak < bizim ? ortak : bizim;
    const alinabilir = a.serbest < sinir ? a.serbest : sinir;
    const miktar = alinabilir < kalan ? alinabilir : kalan;
    if (miktar <= 0n) continue;
    kalan -= miktar;
    if (a.ustten === true) ust -= miktar;
    if (a.konumTur !== 'sevkiyat') ortak = ortak > miktar ? ortak - miktar : 0n;
    if (a.konumTur !== 'sevkiyat' && a.musterinin !== true) bizim = bizim > miktar ? bizim - miktar : 0n;
    const ayni = secilen.find((s) => s.konumId === a.konumId && s.partiId === a.partiId && s.kaliteDurumu === a.kaliteDurumu);
    if (ayni !== undefined) ayni.miktar += miktar;
    else secilen.push({ konumId: a.konumId, konum: a.konumKod, partiId: a.partiId, parti: a.parti, kaliteDurumu: a.kaliteDurumu, miktar });
  }
  return secilen;
}
// Ana işlerin lotlarındaki sağlam, kırmızı ve kararını bekleyen miktarın, kendi kalan ihtiyaçlarından fazlası. Önce sağlamı kendilerinindir.
export interface UstFazlasi { iyi: bigint; red: bigint; bekleyen: bigint }
export function ustFazlasi(lotlarda: UstFazlasi, gereken: bigint): UstFazlasi {
  const sifirdan = (a: bigint): bigint => (a > 0n ? a : 0n);
  const kalan = sifirdan(gereken), acik = sifirdan(kalan - lotlarda.iyi);
  const kotu = sifirdan(lotlarda.red + lotlarda.bekleyen - acik);
  const red = lotlarda.red < kotu ? lotlarda.red : kotu;
  return { iyi: sifirdan(lotlarda.iyi - kalan), red, bekleyen: kotu - red };
}
// Kişi neyin nereden düşeceğini görerek onaylar; arada satırlar değiştiyse soru yenilenir.
export function malzemeCevabiTutar(gorulen: NonNullable<FasonMalzemeCevabi['satirlar']>, satirlar: readonly FasonMalzemeSatiri[]): boolean {
  const anahtar = (s: { konumId: number; partiId: number | null; kaliteDurumu: string; miktar: string }): string => `${String(s.konumId)}:${String(s.partiId)}:${s.kaliteDurumu}:${s.miktar}`;
  const a = gorulen.map((s) => anahtar({ ...s, konumId: Number(s.konumId), partiId: s.partiId === null ? null : Number(s.partiId), miktar: bindenMetin(binde(s.miktar)) })).sort();
  const b = satirlar.map((s) => anahtar({ ...s, miktar: bindenMetin(s.miktar) })).sort();
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

// ---- Gönderimde firmaya geçen ham madde ------------------------------------------------------------------------------------------------
// Gerekeni eldekini aşmayan en çok adet; gereken adetle artar.
export function yetenAdet(adet: number, gereken: (n: number) => bigint, olan: bigint): number {
  let [alt, ust] = [0, adet];
  while (alt < ust) {
    const orta = Math.ceil((alt + ust) / 2);
    if (gereken(orta) <= olan) alt = orta; else ust = orta - 1;
  }
  return alt;
}
export const gonderilenMalzemeYok = (g: { emirNo: string; opNo: number; adet: number; kalemler: readonly { ad: string; miktar: string }[] }): string =>
  `${g.emirNo} OP ${String(g.opNo)}: ${String(g.adet)} adedin malzemesi boşta yok (${g.kalemler.map((k) => `${k.ad}: ${k.miktar}`).join('; ')}). Gönderim yazıldı; malzemesi dönüşte sorulur.`;
// Kırmızı ve kararını bekleyen malzeme parça gibidir (5432): eksiği o açıklıyorsa gönderim yazılmaz.
export function kotuMalzemeGitmez(g: { ad: string; adet: number; hazir: number; red: number; bekleyen: number }): string | null {
  const eksik = g.adet - g.hazir;
  if (eksik <= 0 || g.red + g.bekleyen <= 0) return null;
  const red = Math.min(g.red, eksik), bekleyen = Math.min(g.bekleyen, eksik - red);
  const nedenler = ([[red, 'kırmızı'], [bekleyen, 'kararını bekliyor'], [eksik - red - bekleyen, 'boşta yok']] as const).filter(([n]) => n > 0);
  return `Gönderilemedi: ${g.hazir > 0 ? `${String(g.hazir)} adet gönderilebilir` : 'gönderilebilecek malzeme yok'}. ${g.ad}: ${nedenler.map(([n, neden]) => `${String(n)} adetlik malzeme ${neden}`).join(', ')}.`;
}
// Gidişi azalan malzeme son alındığı yerden başlayarak geri konur; önceki düzeltmelerin geri koyduğu da son alınandan düşülür.
export function hamDonusYerleri<T extends { partiId: number | null; giden: string; donen: string }>(kaynaklar: readonly T[], miktar: bigint): { kaynak: T; miktar: bigint }[] {
  const donmus = new Map(kaynaklar.map((k) => [k.partiId, binde(k.donen)]));
  let kalan = miktar;
  return kaynaklar.flatMap((kaynak) => {
    const giden = binde(kaynak.giden), once = donmus.get(kaynak.partiId) ?? 0n, dusen = once < giden ? once : giden;
    donmus.set(kaynak.partiId, once - dusen);
    const m = giden - dusen < kalan ? giden - dusen : kalan;
    if (m <= 0n) return [];
    kalan -= m;
    return [{ kaynak, miktar: m }];
  });
}
export const malzemesiDondu = (kalemler: readonly { ad: string; miktar: string }[], yerler: readonly string[]): string => `Geldiği yere dönen malzeme: ${kalemler.map((k) => `${k.ad} ${k.miktar}`.trim()).join('; ')} (${yerler.join(', ')}).`;
export const FIRMADAKI_AYRILAN = (firmada: string): string => `Ayrılanın ${firmada} kadarı fason firmasında bu iş için duruyor; o kısım kaldırılamaz.`;
