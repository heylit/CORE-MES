import type { KmEmirAdimi, KmEmirPartisi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KontrolLotlariCevabi, LotBolmeEngeli } from '#paylasilan/sozlesme/kontrol-lotu.ts';
import { aqlPlani } from '../aql.ts';
import { sayiMetni } from '../bicim.ts';

export type LotBolmeHali = NonNullable<KontrolLotlariCevabi['bolme']>;
const BOLME_ENGELI: Readonly<Record<LotBolmeEngeli, string>> = {
  kapandi: 'Emir kapandı, lotlar değişmez', iptal: 'İş iptal edildi, lotlar değişmez', partilerde: 'Lotlar partinin kendi emrinde belirlenir',
  'planda-bolunmus': 'Planda bölünmüş; lotlara bölmek için planda birleştirin', 'kayit-var': 'Kayıt girildi, lotlar artık değişmez', bitti: 'Operasyon bitti, lotlar değişmez',
};
// İki lot, her biri en az iki parça.
const EN_AZ = 4;
export const bolmeEngeli = (b: LotBolmeHali): string | null => (b.engel !== null ? BOLME_ENGELI[b.engel] : b.adet < EN_AZ && !b.bolunmus ? 'Dört parçadan az iş lotlara bölünmez' : null);

const AQL_ALANI = { Kritik: 'kr', Majör: 'mj', Minör: 'mn' } as const;
type Planli = { plan: Pick<NonNullable<KmEmirAdimi['plan']>, 'aql' | 'siddet'> | null };
type Numuneli = Pick<KmEmirPartisi, 'siniflar' | 'adet'>;
function hesapla(plan: Planli['plan'], siniflar: KmEmirPartisi['siniflar'], lot: number): number | null {
  const istenen = (siniflar ?? []).filter((s) => s.n !== null);
  if (plan?.aql == null || istenen.length === 0) return null;
  if (lot < 2) return lot;
  const sayilar = istenen.map((s) => aqlPlani(lot, plan.aql!.seviye, plan.aql![AQL_ALANI[s.sinif]], plan.siddet ?? 'Normal')?.n);
  return sayilar.some((n) => n === undefined) ? null : Math.max(...(sayilar as number[]));
}
// Verilen büyüklükte lottan ölçülecek parça. Kuralı bugünkü lota uygulayınca sunucunun istediği sayı çıkmıyorsa öneri yazılmaz.
export function lotNumunesi({ plan }: Planli, parti: Numuneli | undefined, lot: number): number | null {
  if (parti === undefined) return null;
  const bugun = Math.max(0, ...(parti.siniflar ?? []).map((s) => s.n ?? 0));
  return hesapla(plan, parti.siniflar, parti.adet) === bugun ? hesapla(plan, parti.siniflar, lot) : null;
}
export const lotSayisiOku = (yazi: string): number => (/^\d{1,7}$/.test(yazi.trim()) ? Number(yazi) : Number.NaN);
export const numuneFarki = (bugun: number, sonra: number): string =>
  (bugun === sonra ? `Ölçülecek parça değişmez: ${sayiMetni(bugun)}.` : `Bugün ${sayiMetni(bugun)} parça ölçülür, böyle ${sayiMetni(sonra)}.`);
