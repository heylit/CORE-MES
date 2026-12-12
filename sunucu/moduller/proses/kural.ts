import type { Db } from '#cekirdek/db.ts';
import type { OperasyonKurali, OperasyonKurallariCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import { operasyonTipleri } from '../istasyonlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import * as sorgular from './sorgular.ts';

// Operasyon kuralları (4406, CAPP K2): atölyenin "özellik -> operasyon" tablosu. Tip katalogda pasifse kural listede kalır, operasyonTipi.aktif false
// döner (öneri vermez, ekran "kullanımdan kalktı" yazar). Pasif tipler de okunur ki eski kuralın tipi adıyla görünsün.
export async function operasyonKurallariListesi(db: Db): Promise<OperasyonKurallariCevabi> {
  const satirlar = await sorgular.operasyonKurallari(db);
  if (satirlar.length === 0) return { kurallar: [] };
  const tipler = new Map((await operasyonTipleri(db, { pasiflerDahil: true })).map((t) => [t.id, t]));
  const adlar = await kisiAdlari(db, satirlar.map((s) => s.guncelleyenId));
  return {
    kurallar: satirlar.flatMap((s): OperasyonKurali[] => {
      const t = tipler.get(s.operasyonTipiId);
      // Yabancı anahtar tipin silinmesini engeller; tip bulunmazsa (olmamalı) satır uydurulmaz, atlanır.
      if (t === undefined) return [];
      return [{
        id: s.id, sira: s.sira, kosul: s.kosul, esik: s.esik === null ? null : Number(s.esik), deger: s.deger,
        operasyonTipi: { id: t.id, kod: t.kod, ad: t.ad, grup: t.grup, aktif: t.aktif }, tanim: s.tanim, aktif: s.aktif, surum: s.surum,
        guncelleme: s.guncelleme, guncelleyen: adlar.get(s.guncelleyenId) ?? null,
      }];
    }),
  };
}
