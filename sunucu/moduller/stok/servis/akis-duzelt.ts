import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { AkisDuzeltGovdesi, AkisDuzeltYerleriCevabi } from '#paylasilan/sozlesme/stok-akis-duzelt.ts';
import type { HareketCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { UretimAkisiStokDuzeltmeTuru } from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';

// 4500: üretim akışından stok hareketi ve yoldaki teslim düzeltmesi. D1 iskelet: uçlar ve yetkileri kayıtlı, işlem D3'te açılır.
export const AKIS_DUZELT_ACILMADI = 'Akıştan stok düzeltmesi henüz açılmadı.';

export function akisDuzeltYerleri(_db: Db, _k: Kullanici, _s: { tur: UretimAkisiStokDuzeltmeTuru; id: number; eylem: 'nereye' | 'nereden' }): Promise<AkisDuzeltYerleriCevabi> {
  return Promise.reject(cakisma(AKIS_DUZELT_ACILMADI));
}
export function akisHareketiDuzelt(_db: Db, _k: Kullanici, _hareketId: number, _g: AkisDuzeltGovdesi): Promise<HareketCevabi> {
  return Promise.reject(cakisma(AKIS_DUZELT_ACILMADI));
}
export function akisTeslimiDuzelt(_db: Db, _k: Kullanici, _teslimId: number, _g: AkisDuzeltGovdesi): Promise<HareketCevabi> {
  return Promise.reject(cakisma(AKIS_DUZELT_ACILMADI));
}
