import type { Db } from '#cekirdek/db.ts';
import { siparisAyrintisi } from '../siparisler/disari.ts';
import { enGecTermin } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// 4020 c: sipariş çıkarılırken kalemlerine bağlı emir aranır. Emirler üretim emirlerindedir; o modül projeleri ithal eder, tersi döngü
// olurdu (ADR 0006). Karşılık kablolama.ts'te kaydedilir. Yazma yolu kayıtsız çözücüyle geçmez; okuma yolu kayıtsızsa emirsiz sayar.
export type SiparisEmirCozucusu = (db: Db, satirIdleri: readonly number[]) => Promise<ReadonlySet<number>>;

let cozucu: SiparisEmirCozucusu | null = null;
export function siparisEmirCozucusuKaydet(c: SiparisEmirCozucusu | null): void { cozucu = c; }

export async function emreBagliSatirlar(db: Db, satirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  if (cozucu === null) throw new Error('Projeden sipariş çıkarmak için emre bağlı kalem çözücüsü kayıtlı değil (kablolama.ts).');
  return satirIdleri.length === 0 ? new Set() : cozucu(db, satirIdleri);
}

export async function emreBagliSatirlarOku(db: Db, satirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  return cozucu === null || satirIdleri.length === 0 ? new Set() : cozucu(db, satirIdleri);
}

// Bağlı ve aktif projenin bitişi bütün siparişlerinin en geç terminine kayar (koşullar sorgudadır).
export async function bagliBitisiYansit(db: Db, projeId: number, siparisIdleri: readonly number[], kisiId: number): Promise<void> {
  const terminler: (string | null)[] = [];
  for (const id of siparisIdleri) terminler.push((await siparisAyrintisi(db, id)).termin);
  const termin = enGecTermin(terminler);
  if (termin !== null) await sorgular.bagliBitisiKaydir(db, projeId, termin, kisiId);
}
