import type { IstasyonSepetiSatiri } from '#paylasilan/sozlesme/stok.ts';

// Aynı lotun serbest ve şartlı kabul edilmiş parçası sepette iki ayrı satırdır; birine basınca öteki gitmesin diye satırın anahtarı ve
// gönderim gövdesi kaliteyi taşır. Serbest satırda kalite yazılmaz.
type Satir = Pick<IstasyonSepetiSatiri, 'malzemeId' | 'partiId' | 'statuId' | 'kaliteDurumu'>;
export const satirAnahtari = (x: Satir): string => `${x.malzemeId}-${x.partiId ?? 0}-${x.statuId ?? 0}${x.kaliteDurumu === undefined ? '' : `-${x.kaliteDurumu}`}`;
export const kaliteGovdesi = (x: Pick<Satir, 'kaliteDurumu'>): { kaliteDurumu?: 'sartli' } => (x.kaliteDurumu === 'sartli' ? { kaliteDurumu: 'sartli' } : {});
// Karar bekleyen ve red parça sepette rozetiyle görünür, teslim edilmez.
export const teslimeUygun = (x: Pick<Satir, 'kaliteDurumu'>): boolean => x.kaliteDurumu === undefined || x.kaliteDurumu === 'serbest' || x.kaliteDurumu === 'sartli';
