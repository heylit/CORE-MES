import type { Db } from '#cekirdek/db.ts';
import { type KapanisEnCok, type TutmaHareketOlayi, tutmaHareketiniYaz, tutmaKapanisiniYaz, type TutanHukmu } from '../stok/disari.ts';
import { serbestBirakanMrb } from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import { yenidenIsleMi } from './yapilmis-parca-kurallar.ts';

// Uygunsuzluğun stokta yaptığı her kalite hareketi iki yere yazılır: kendi defterine ve stoktaki tutma kaydına (5563, gölge; stok işlemini düşürmez).
// olay: karar için çekme ve geri verme kaliteden anlaşılmaz, stok söyler.
export async function deftereYaz(db: Db, ncrKimlik: string, stokHareketiId: number, kisiId: number, olay: TutmaHareketOlayi | 'kaliteden' = 'kaliteden'): Promise<void> {
  await sorgular.karantinaYaz(db, ncrKimlik, stokHareketiId, kisiId);
  await tutmaHareketiniYaz(db, { tur: 'uygunsuzluk', kayit: ncrKimlik, hareketId: stokHareketiId, kisiId, olay });
}
// Firmada lotsuz duran ret kapanışta deftere yazılmadan bırakılır; tutma kaydı yine de öğrenir.
export const birakmayiBildir = (db: Db, ncrKimlik: string, hareketId: number, kisiId: number): Promise<boolean> =>
  tutmaHareketiniYaz(db, { tur: 'uygunsuzluk', kayit: ncrKimlik, hareketId, kisiId, olay: 'kaliteden' });
// Kapanan kaydın parçası hakkındaki hükmü: Hurda ve İade bırakmaz; "Yeniden işle" lotun sonraki kaydı bırakana dek tutar.
export const kapanisHukmu = (govde: Record<string, unknown>): TutanHukmu =>
  (yenidenIsleMi(govde) ? 'yeniden_isle' : serbestBirakanMrb(govde) !== null ? 'birakan' : 'birakmayan');
// enCok: bırakmadan önceki plan; kapanış satırı bırakmalardan sonra yazılır, orada yeniden hesaplanamaz. null: bırakma sorulmadı.
export const kapanisiYaz = (db: Db, ncrKimlik: string, govde: Record<string, unknown>, kisiId: number, enCok: KapanisEnCok | null): Promise<boolean> =>
  tutmaKapanisiniYaz(db, { tur: 'uygunsuzluk', kayit: ncrKimlik, hukum: kapanisHukmu(govde), kisiId, enCok });
