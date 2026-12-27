// 5217: emrin bitişi, iç işlerinin plandaki bitişi ile sondaki dış işlerin (fason, dış kontrol) dönüşünün en geçidir. Dönüşü çalışma planı bilir ve
// taslakla birlikte kaydeder; kaydı olmayan dönüş gün sayısından hesaplanır (uretim-emirleri emirSonuDonusu). Zamanlar ms.
import type { EmirSonu } from '../uretim-emirleri/disari.ts';
import type { CalismaPlani } from './plan-girdisi.ts';

export interface DonusKaydi { isEmriId: number; onculler: number[]; izi: string; cikis: number; donus: number }
type Son = Pick<EmirSonu, 'isEmriId' | 'oncullerIdleri' | 'bitenIdleri' | 'izi' | 'zincirdeGiden'>;

const enGec = (l: readonly (number | null)[]): number | null =>
  l.reduce<number | null>((t, x) => (t === null || x === null ? null : Math.max(t, x)), -Infinity);

// Kayıt bugünkü işe aittir: kayıttan sonra yalnız biten adım eksilmiş olabilir; eklenen, kalkan ya da değişen adım kaydı eskitir.
function kayitGecerli(son: Son, kayit: DonusKaydi): { gecerli: boolean; zincirKisaldi: boolean } {
  const biten = new Set(son.bitenIdleri), eski = kayit.izi.split('|'), yeni = son.izi.split('|');
  const eksilen = eski.filter((x) => !yeni.includes(x)).map((x) => Number(x.slice(0, x.indexOf(':'))));
  return {
    gecerli: yeni.every((x) => eski.includes(x)) && son.oncullerIdleri.every((x) => kayit.onculler.includes(x))
      && [...eksilen, ...kayit.onculler.filter((x) => !son.oncullerIdleri.includes(x))].every((x) => biten.has(x)),
    zincirKisaldi: eksilen.length > 0,
  };
}

// Kayıtlı dönüş, öncülü firmaya çıkışı kaçırmadıkça değişmez; kaçırırsa kaçırdığı kadar kayar (bitmiş öncülün dayanağı şimdidir: parça daha
// çıkmamıştır). Firmaya gitmiş parçanın dönüşü öncüle bağlı değildir. Art arda fasonun ilki dönmüşse kalan kendi süresinden önce dönmez.
// Geçerli kayıt yoksa gün sayısından çıkan hesap; null: öncülün plandaki yeri yok, dönüş bilinmez.
export function sondakiDonus(son: Son, kayit: DonusKaydi | undefined, bitisi: (isEmriId: number) => number | null, simdi: number, hesap: () => number | null): number | null {
  const { gecerli, zincirKisaldi } = kayit === undefined ? { gecerli: false, zincirKisaldi: false } : kayitGecerli(son, kayit);
  if (kayit === undefined || !gecerli) return hesap();
  if (son.zincirdeGiden) return Math.max(simdi, kayit.donus);
  if (zincirKisaldi) return enGec([kayit.donus, hesap()]);
  const hazir = enGec([simdi, ...son.oncullerIdleri.map(bitisi)]);
  return hazir === null ? null : kayit.donus + Math.max(0, hazir - kayit.cikis);
}

// Emrin birden çok kolu dışarıda bitebilir: en geç dönüş; biri bilinmiyorsa emrin bitişi de bilinmez.
export function emirDonusu(donusler: readonly { uretimEmriId: number; donus: number | null }[]): Map<number, number | null> {
  const m = new Map<number, number | null>();
  for (const x of donusler) m.set(x.uretimEmriId, enGec([m.get(x.uretimEmriId) === undefined ? -Infinity : m.get(x.uretimEmriId)!, x.donus]));
  return m;
}

// Çalışma planındaki dış işin firmaya çıkışı ve dönüşü, planın saat ekseninde; ardındaki bekleme (<sipariş>.b<adım>) dönüşe girer.
export function plandakiDisIsler(plan: Pick<CalismaPlani, 'ops' | 'kimlik'>): Map<string, { S: number; C: number }> {
  const m = new Map<string, { S: number; C: number }>();
  const bekleme = new Map((plan.ops ?? []).map((o) => [o.id, o.C]));
  for (const o of plan.ops ?? []) {
    const anahtar = plan.kimlik[o.id];
    if (anahtar === undefined || o.bitti || !o.m.startsWith('@')) continue;
    const n = o.id.lastIndexOf('.'), eski = m.get(anahtar);
    const C = Math.max(o.C, bekleme.get(`${o.id.slice(0, n)}.b${o.id.slice(n + 1)}`) ?? -Infinity);
    m.set(anahtar, { S: Math.min(eski?.S ?? Infinity, o.S), C: Math.max(eski?.C ?? -Infinity, C) });
  }
  return m;
}

// Süren işin çalışma planındaki bitişi, planın saat ekseninde; bölünmüş işte son payınki.
export function plandaSurenler(plan: Pick<CalismaPlani, 'ops' | 'kimlik'>, calisanlar: ReadonlySet<string>): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of plan.ops ?? []) {
    const anahtar = plan.kimlik[o.id];
    if (anahtar === undefined || o.bitti || o.m.startsWith('@') || !calisanlar.has(anahtar)) continue;
    m.set(anahtar, Math.max(m.get(anahtar) ?? -Infinity, o.C));
  }
  return m;
}

// Gün sayısından hesaplanan dönüş plandakiyle aynıysa kayıt tutulmaz: sonradan değişen gerçeği kayıt örtmesin. Siparişteki gün iki yanda da
// günün belli bir saatidir; bir günden az fark saat farkıdır.
const AYNI_MS = 15 * 60_000, GUN_MS = 86_400_000;
export const kayitGerekir = (plandaki: number, hesap: { an: number; siparisten: boolean } | null): boolean =>
  hesap === null || Math.abs(plandaki - hesap.an) > (hesap.siparisten ? GUN_MS - 1 : AYNI_MS);

// Planlanacak iç işleri (hepsi yerleşmişse) ve dönüşüyle emrin bitişi; donus undefined: sonda dış iş yok. Bilinmiyorsa null.
export function emrinBitisi(e: { isSayisi: number; donusDk?: number | null | undefined }, yerler: readonly { isEmriId: number; bitis: number }[]): number | null {
  if (new Set(yerler.map((x) => x.isEmriId)).size !== e.isSayisi || (e.isSayisi === 0 && e.donusDk === undefined) || e.donusDk === null) return null;
  return Math.max(e.donusDk ?? -Infinity, ...yerler.map((x) => x.bitis));
}
