// Mal kabulü kalkmış, reddedilmiş, bekleyen ya da şartlı parça yeniden girilince giriş kontrolüne gider.
import { aramaMetni } from '#paylasilan/kayit-aramasi.ts';
import { birimli } from './eksi-kalite.ts';
import { binde } from './ortak.ts';

// Kabul gününden sonra bu kadar gün aranır.
export const YENIDEN_GIRIS_GUN = 30;

export interface KabulKimligi { malzemeId: number; partiId: number | null; irsaliyeNo: string | null; siparisSatirId: number | null; tedarikciPartiNo: string | null; dokumNo: string | null }
// gun: kabulün tesisteki günü. hareketId: girişin hareketi; henüz yazılmamışsa null.
export interface GirilenSatir extends KabulKimligi { gun: string; hareketId: number | null }
// Düzeltme ya da iptalle kabulü kalkmış satır; sonGun: yeniden girişin arandığı son gün, tersId: girişi geri alan hareket.
export interface KalkanSatir extends KabulKimligi {
  satirId: number; belgeId: number; belgeNo: string; duzeltenId: number; lotNo: string | null; miktar: string; tersId: number; sonGun: string;
}
export interface YururluktekiGiris extends KabulKimligi { belgeId: number; miktar: string }
export interface YenidenGiris { belgeNo: string; miktar: bigint; kararAlan: bigint; lotlar: { partiId: number; lotNo: string | null }[] }

const ayniNo = (a: string | null, b: string | null): boolean => { const x = aramaMetni(a); return x !== null && x === aramaMetni(b); };
const ayniKimlik = (a: number | null, b: number | null): boolean => a !== null && a === b;
export const ayniKabul = (a: KabulKimligi, b: KabulKimligi): boolean => a.malzemeId === b.malzemeId && (ayniKimlik(a.partiId, b.partiId) || ayniKimlik(a.siparisSatirId, b.siparisSatirId)
  || ayniNo(a.irsaliyeNo, b.irsaliyeNo) || ayniNo(a.tedarikciPartiNo, b.tedarikciPartiNo) || ayniNo(a.dokumNo, b.dokumNo));
// Kabul, giriş yazılmadan önce kalkmış ve süresi geçmemiş olmalı.
export const yenidenGirisAdayi = (g: GirilenSatir, k: KalkanSatir): boolean =>
  ayniKabul(g, k) && g.gun <= k.sonGun && (g.hareketId === null || k.tersId < g.hareketId);

// kararAlan: satırın lotunda kabul kalkmadan hemen önce serbest olmayan miktar (satır kimliğiyle). Birden çok kabul eşleşirse en son kalkanı anlatılır.
export function yenidenGirisBul(g: GirilenSatir, kalkanlar: readonly KalkanSatir[], kararAlan: ReadonlyMap<number, bigint>): YenidenGiris | null {
  const eslesen = kalkanlar.filter((k) => (kararAlan.get(k.satirId) ?? 0n) > 0n && yenidenGirisAdayi(g, k));
  const son = eslesen.reduce<KalkanSatir | null>((s, k) => (s === null || k.duzeltenId > s.duzeltenId ? k : s), null);
  if (son === null) return null;
  const satirlar = eslesen.filter((k) => k.belgeId === son.belgeId);
  const lotlar = [...new Map(satirlar.map((k) => [k.partiId!, { partiId: k.partiId!, lotNo: k.lotNo, satirId: k.satirId }])).values()];
  const miktar = satirlar.reduce((t, k) => t + binde(k.miktar), 0n), karar = lotlar.reduce((t, l) => t + kararAlan.get(l.satirId)!, 0n);
  // Lotun başka kabulü de olabilir; bu kabulle gelenden çoğu yazılmaz.
  return { belgeNo: son.belgeNo, miktar, kararAlan: karar < miktar ? karar : miktar, lotlar: lotlar.map(({ partiId, lotNo }) => ({ partiId, lotNo })) };
}
// Kalkan miktar yeniden girildiyse aynı siparişin ya da irsaliyenin sonraki partisi yeni maldır, beklemez.
export function yenidenGirecekVarMi(g: GirilenSatir, kalkanlar: readonly KalkanSatir[], kararAlan: ReadonlyMap<number, bigint>, girenler: readonly YururluktekiGiris[]): boolean {
  const belgeler = new Set(kalkanlar.filter((k) => (kararAlan.get(k.satirId) ?? 0n) > 0n && yenidenGirisAdayi(g, k)).map((k) => k.belgeId));
  const kalkan = kalkanlar.filter((k) => k.malzemeId === g.malzemeId && belgeler.has(k.belgeId));
  if (kalkan.length === 0) return false;
  const ilk = Math.min(...kalkan.map((k) => k.duzeltenId));
  const giren = girenler.filter((y) => y.belgeId >= ilk && kalkan.some((k) => ayniKabul(y, k))).reduce((t, y) => t + binde(y.miktar), 0n);
  return kalkan.reduce((t, k) => t + binde(k.miktar), 0n) > giren;
}

// Düzeltme belgesindeki malzeme yeni gelen mal mıdır. Düzeltilen belgenin karar almış ya da bekleyen satırı yoksa yalnız toplamı büyüten düzeltme öyledir;
// yoksa sağlam kabulün irsaliye numarasını düzeltmek parçayı bekletirdi.
export function duzeltmeYalnizDuzeltir(malzemeId: number, x: { kararliVar: boolean; eskiler: readonly { malzemeId: number; miktar: string }[]; yeniler: readonly { malzemeId: number; miktar: string }[] }): boolean {
  const topla = (l: readonly { malzemeId: number; miktar: string }[]): bigint => l.reduce((t, s) => (s.malzemeId === malzemeId ? t + binde(s.miktar) : t), 0n);
  return !x.kararliVar && topla(x.yeniler) <= topla(x.eskiler);
}

// eskiLotta: eski lotta bugün de duran serbest olmayan miktar.
export function yenidenGirisMetni(y: YenidenGiris, birim: string | null, eskiLotta: bigint): string {
  const nolar = y.lotlar.flatMap((l) => (l.lotNo === null ? [] : [l.lotNo])), lotlar = nolar.length > 3 ? [...nolar.slice(0, 3), `${String(nolar.length - 3)} lot daha`] : nolar;
  return `Bu parça ${y.belgeNo} ile ${birimli(y.miktar, birim)} girmişti; ${birimli(y.kararAlan, birim)} reddedilmiş, karar bekliyor ya da şartlıydı ve o kabul kalktı.${eskiLotta <= 0n ? ''
    : ` Eski lotta${lotlar.length === 0 ? '' : ` (${lotlar.join(', ')})`} ${birimli(eskiLotta, birim)} hâlâ duruyor; aynı parçaysa önce orada serbest bırakın, sonra burada karar verin.`}`;
}
// Kabulü yazana: eski lotta duranı serbest bırakmak Kalite'nin işidir, burada yazılmaz. Dar terminalde bildirim üç satırdır, asıl cümle uzun malzeme adından önce gelir.
// yer: kişinin seçtiği, karantina olmayan kabul yeri; rafsa kararla önerilecek raf olarak saklanır.
export const yenidenGirisUyarisi = (malzeme: string, neden: string, yer: { kod: string; raf: boolean } | null): string =>
  `Kalite bakana kadar karantinada bekler: ${malzeme}. ${neden}${yer === null ? '' : yer.raf ? ` ${yer.kod}, kabulden sonra gideceği raf olarak yazıldı.` : ` Seçilen yer (${yer.kod}) kullanılmadı.`}`;
