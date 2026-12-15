import type { Db } from '#cekirdek/db.ts';
import type { TdFirmaDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import { tedarikciOnayDurumlari } from '../servis.ts';
import { kaliteKaydindanDurum } from './kurallar.ts';

// İstenen firmaların değerlendirme durumu. Durumu olmayan firma haritada yoktur ("değerlendirme yok").
export async function tedarikciDegerlendirmeDurumlari(db: Db, firmaIdler: readonly number[]): Promise<Map<number, TdFirmaDurumu>> {
  const eski = await tedarikciOnayDurumlari(db, firmaIdler);
  return new Map([...eski].map(([id, d]) => [id, kaliteKaydindanDurum(d)]));
}
