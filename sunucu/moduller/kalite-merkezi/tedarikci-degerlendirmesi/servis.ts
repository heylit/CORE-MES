import type { Db } from '#cekirdek/db.ts';
import type { TdFirmaDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import type { TdListeCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { tedarikciFirmaSecenekleri, tedarikciOnayDurumlari } from '../servis.ts';
import { kaliteKaydindanDurum, listeSatiri } from './kurallar.ts';

// İstenen firmaların değerlendirme durumu. Durumu olmayan firma haritada yoktur ("değerlendirme yok").
export async function tedarikciDegerlendirmeDurumlari(db: Db, firmaIdler: readonly number[]): Promise<Map<number, TdFirmaDurumu>> {
  const eski = await tedarikciOnayDurumlari(db, firmaIdler);
  return new Map([...eski].map(([id, d]) => [id, kaliteKaydindanDurum(d)]));
}

// 4513 D1: değerlendirme listesi. Aktif tedarikçi firmalar, ada göre; durum D3'e kadar eski Kalite kaydından.
export async function liste(db: Db): Promise<TdListeCevabi> {
  const firmalar = await tedarikciFirmaSecenekleri(db);
  const durumlar = await tedarikciDegerlendirmeDurumlari(db, firmalar.map((f) => f.id));
  return { firmalar: firmalar.map((f) => listeSatiri(f, durumlar.get(f.id) ?? null)) };
}
