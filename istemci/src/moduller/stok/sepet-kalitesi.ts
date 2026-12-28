import type { IstasyonSepetiSatiri } from '#paylasilan/sozlesme/stok.ts';

// Aynı lotun serbest ve şartlı kabul edilmiş parçası sepette iki ayrı satırdır; birine basınca öteki gitmesin diye satırın anahtarı ve
// gönderim gövdesi kaliteyi taşır. Serbest satırda kalite yazılmaz.
type Satir = Pick<IstasyonSepetiSatiri, 'malzemeId' | 'partiId' | 'statuId' | 'kaliteDurumu'>;
export const satirAnahtari = (x: Satir): string => `${x.malzemeId}-${x.partiId ?? 0}-${x.statuId ?? 0}${x.kaliteDurumu === undefined ? '' : `-${x.kaliteDurumu}`}`;
export const kaliteGovdesi = (x: Pick<Satir, 'kaliteDurumu'>): { kaliteDurumu?: 'sartli' } => (x.kaliteDurumu === 'sartli' ? { kaliteDurumu: 'sartli' } : {});
// Karar bekleyen ve red parça sepette rozetiyle görünür, teslim edilmez.
export const teslimeUygun = (x: Pick<Satir, 'kaliteDurumu'>): boolean => x.kaliteDurumu === undefined || x.kaliteDurumu === 'serbest' || x.kaliteDurumu === 'sartli';
// 5031: burada işlenip fasona gidecek parça. Hammadde (teslim alınan) önce işlenir; kararı bekleyen ve red parça yerinden oynamaz.
export const fasonaHazir = (x: Pick<IstasyonSepetiSatiri, 'sonrakiYok' | 'koken' | 'miktar' | 'kaliteDurumu'>): boolean =>
  x.sonrakiYok === 'fason' && x.koken === 'uretim' && Number(x.miktar) > 0 && teslimeUygun(x);
// Sevkiyat alanına taşımanın yazılacağı fason adımı; taşınamıyorsa ya da haritada çizili sevkiyat alanı yoksa null.
export const fasonIsEmri = (x: Pick<IstasyonSepetiSatiri, 'sonrakiYok' | 'sonrakiAdim' | 'koken' | 'miktar' | 'kaliteDurumu'>): number | null =>
  (fasonaHazir(x) && (x.sonrakiAdim?.fason?.alanlar.length ?? 0) > 0 ? x.sonrakiAdim!.fason!.isEmriId : null);
