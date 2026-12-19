import type { ZamanindaCevabi } from '#paylasilan/sozlesme/plan.ts';

// Ana ölçü (hedef farkı 2): varsayılan tolerans bir vardiya (plan.zamaninda-tolerans-saat), net çalışma dakikası (sapma.ts ile aynı eksen).
export const ZAMANINDA_TOLERANS_DK = 480;
export const ZAMANINDA_GUN = 7;

export interface ZamanindaGirdisi { tabanVar: boolean; tabanKaymaDk: number | null }

// Emrin tamamlanan bir adımı: ilk plandaki (taban) bitişi, gerçek bitişi (ms) ve taban bitişine göre net kayması.
export interface EmirAdimi { tabanBitis: number | null; tabanSurumu: number | null; gercekBitis: number; tabanKaymaDk: number | null }

// Saf (4625 a, plan 3): birim emirdir. Ölçü emrin ilk planındaki (en küçük plan sürümlü taban satırları; sonradan plana giren adım
// hedefi kaydırmaz, Risk D3 notu) son adımından alınır; emrin başka bir adımı o adımdan sonra
// bittiyse aradaki duvar saati kaymaya eklenir (net dakika yalnız tek adımın takviminden bilinir; fark büyütülerek sayılır).
export function emirGirdisi(adimlar: readonly EmirAdimi[]): ZamanindaGirdisi {
  const tabanlilar = adimlar.filter((a) => a.tabanBitis !== null && a.tabanSurumu !== null);
  if (tabanlilar.length === 0) return { tabanVar: false, tabanKaymaDk: null };
  const ilk = Math.min(...tabanlilar.map((a) => a.tabanSurumu!));
  const tabanli = tabanlilar.filter((a) => a.tabanSurumu === ilk);
  const son = tabanli.reduce((x, y) => (y.tabanBitis! > x.tabanBitis! ? y : x));
  if (son.tabanKaymaDk === null) return { tabanVar: true, tabanKaymaDk: null };
  const emirBitisi = Math.max(...adimlar.map((a) => a.gercekBitis));
  return { tabanVar: true, tabanKaymaDk: son.tabanKaymaDk + Math.max(0, (emirBitisi - son.gercekBitis) / 60_000) };
}

// Saf: veri yoksa oran null, sıfır uydurulmaz.
export function zamanindaOrani(isler: readonly ZamanindaGirdisi[], toleransDk = ZAMANINDA_TOLERANS_DK): Omit<ZamanindaCevabi, 'gun'> {
  let zamaninda = 0;
  let toplam = 0;
  let plansiz = 0;
  let olculemeyen = 0;
  for (const i of isler) {
    if (!i.tabanVar) plansiz++;
    else if (i.tabanKaymaDk === null) olculemeyen++;
    else {
      toplam++;
      if (i.tabanKaymaDk <= toleransDk) zamaninda++;
    }
  }
  return { toleransDk, oran: toplam === 0 ? null : zamaninda / toplam, zamaninda, toplam, plansiz, olculemeyen };
}
