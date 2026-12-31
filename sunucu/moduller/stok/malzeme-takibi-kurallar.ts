// Malzemenin izi (5768): isteğin hangi operasyon için açıldığı, teslimin hangi hâlde olduğu ve isteğin kalanı.
import type { MalzemeIstegiDurumu, TeslimDurumu } from '#paylasilan/sozlesme/stok.ts';
import type { ParcaHali } from '#paylasilan/sozlesme/stok-malzeme-takibi.ts';
import { binde, bindenMetin } from './kurallar.ts';

// Kaynak onayı olmadan alınan teslimin açıklaması bu sözle biter; okutarak bırakılandan yalnız bununla ayrılır.
export const KAYNAK_ONAYI_YOK = 'kaynak onayı yok';
export const SURE_DOLDU = 'Süre doldu';

// Adımın istekten önce var olup olmadığı kayıtta durmaz ve silinen adımın numarası yeni adıma geçebilir: istekte operasyonun adı değil numarası yazılır.
export interface IstekKaynagi { kaynakKimligi: string; aciklama: string | null; istasyonId: number | null; malzemeId: number }
export interface TakipAdimi { opNo: number; istasyonId: number | null; malzemeler: readonly number[] }
// Kaynak kimliğindeki operasyon; kişinin serbest açıklamasından okunmaz.
export function kaynaktakiOp(i: IstekKaynagi): number | null {
  const uretim = /^uretim:\d+:(\d+):\d+:/.exec(i.kaynakKimligi);
  if (uretim) return Number(uretim[1]);
  const depo = i.kaynakKimligi.startsWith('emir:') && !i.kaynakKimligi.includes('~k') ? /^Depo hazırladı \(emir .+, OP (\d+)\)\.$/.exec(i.aciklama ?? '') : null;
  return depo ? Number(depo[1]) : null;
}
// Aynı malzemeyi isteyen adımlardan istasyonu tutan tek adım; tek değilse adayların hepsi yazılır, tahmin edilmez.
export function istegiAcanOplar(i: IstekKaynagi, kokun: IstekKaynagi, adimlar: readonly TakipAdimi[]): number[] {
  const kesin = kaynaktakiOp(kokun);
  if (kesin !== null) return [kesin];
  const adaylar = adimlar.filter((a) => a.malzemeler.includes(i.malzemeId));
  const tutan = i.istasyonId === null ? [] : adaylar.filter((a) => a.istasyonId === i.istasyonId);
  return [...new Set((tutan.length > 0 ? tutan : adaylar).map((a) => a.opNo))].sort((a, b) => a - b);
}
export const opMetni = (oplar: readonly number[]): string | null =>
  (oplar.length === 0 ? null : `OP ${oplar.length === 1 ? String(oplar[0]) : `${oplar.slice(0, -1).join(', ')} ya da ${String(oplar.at(-1))}`}`);

// duzeltildi: yerine akıştan yenisi yazıldı; alınmadan da alındıktan sonra da olabilir.
export function teslimHali(t: { durum: TeslimDurumu; hareketId: number | null; aciklama: string | null; duzeltildi: boolean }): ParcaHali {
  if (t.durum === 'yolda') return 'yolda';
  if (t.durum === 'teslim') return 'alindi';
  if (t.durum === 'red') return 'red';
  if (t.duzeltildi) return 'duzeltildi';
  if (t.hareketId !== null) return 'geri_alindi';
  return (t.aciklama ?? '').startsWith(SURE_DOLDU) ? 'sure' : 'geri';
}

// Kapanan isteğin bekleyeni yoktur: karşılanmayan kısmı yeni istek taşır. Sepetteki, kapanmış isteğe bağlı kalsa da zincirin bekleyeninden düşer.
export interface ZincirUyesi { durum: MalzemeIstegiDurumu; miktar: string; gonderilen: bigint }
export const ISTEK_ACIK: readonly MalzemeIstegiDurumu[] = ['acik', 'stok_yok', 'hazirlaniyor', 'hazirlandi'];
export function zincirinBekleyeni(uyeler: readonly ZincirUyesi[], sepette: bigint): bigint {
  const acik = uyeler.filter((u) => ISTEK_ACIK.includes(u.durum)).reduce((t, u) => { const k = binde(u.miktar) - u.gonderilen; return t + (k > 0n ? k : 0n); }, 0n);
  return acik > sepette ? acik - sepette : 0n;
}
// İptal görünen isteğin yerine açılan kalanlar varsa istek onların durumundadır: biri açıksa o, hepsi kapandıysa alınanların toplamı.
export function iptalinDurumu(i: { durum: MalzemeIstegiDurumu; karsilanan: string | null }, kalanlar: readonly { durum: MalzemeIstegiDurumu; karsilanan: string | null }[]): { durum: MalzemeIstegiDurumu; karsilanan: string | null } {
  const acik = kalanlar.find((x) => ISTEK_ACIK.includes(x.durum)), alinan = kalanlar.filter((x) => x.durum === 'teslim');
  if (acik) return { durum: acik.durum, karsilanan: acik.karsilanan };
  return alinan.length === 0 ? { durum: i.durum, karsilanan: i.karsilanan } : { durum: 'teslim', karsilanan: bindenMetin(alinan.reduce((t, x) => t + binde(x.karsilanan ?? '0'), 0n)) };
}

// Başkasının isteğini kim görür: depo hepsini; ötekiler kendi açtığını ve bir ucu kapsamındaki istasyonda olanı. istasyonlar null: kapsam sınırsız.
export interface TakipGorusu { kisiId: number; hepsi: boolean; istasyonlar: ReadonlySet<number> | null }
export function istegiGorurMu(g: TakipGorusu, i: { kisiId: number; istasyonId: number | null; kaynakIstasyonId: number | null }): boolean {
  if (g.hepsi || i.kisiId === g.kisiId) return true;
  return [i.istasyonId, i.kaynakIstasyonId].some((x) => x !== null && (g.istasyonlar === null || g.istasyonlar.has(x)));
}
