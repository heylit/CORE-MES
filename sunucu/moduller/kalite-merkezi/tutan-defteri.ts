import type { Db } from '#cekirdek/db.ts';
import { tutmaHareketiniYaz, tutmaKapanisiniYaz, type TutanHukmu } from '../stok/disari.ts';
import { serbestBirakanMrb } from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import { yenidenIsleMi } from './yapilmis-parca-kurallar.ts';

// Uygunsuzluğun stokta yaptığı her kalite hareketi iki yere yazılır: kendi defterine ve stoktaki tutma kaydına (5563, gölge; stok işlemini düşürmez).
export async function deftereYaz(db: Db, ncrKimlik: string, stokHareketiId: number, kisiId: number): Promise<void> {
  await sorgular.karantinaYaz(db, ncrKimlik, stokHareketiId, kisiId);
  await tutmaHareketiniYaz(db, { tur: 'uygunsuzluk', kayit: ncrKimlik, hareketId: stokHareketiId, kisiId });
}
// Kapanan kaydın parçası hakkındaki hükmü: Hurda ve İade bırakmaz; "Yeniden işle" lotun sonraki kaydı bırakana dek tutar.
export const kapanisHukmu = (govde: Record<string, unknown>): TutanHukmu =>
  (yenidenIsleMi(govde) ? 'yeniden_isle' : serbestBirakanMrb(govde) !== null ? 'birakan' : 'birakmayan');
export const kapanisiYaz = (db: Db, ncrKimlik: string, govde: Record<string, unknown>, kisiId: number): Promise<boolean> =>
  tutmaKapanisiniYaz(db, { tur: 'uygunsuzluk', kayit: ncrKimlik, hukum: kapanisHukmu(govde), kisiId });
