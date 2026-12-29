import type { Db } from '#cekirdek/db.ts';
import { bildirimGonder } from '../bildirim/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { acilanEmirEpostasi, type EmirEpostaBilgisi } from './emir-epostasi-kurallar.ts';
import * as s from './sorgular.ts';

export async function emirEpostaBilgisi(db: Db, e: s.UstEmirSatiri, kisiId: number): Promise<EmirEpostaBilgisi> {
  const kalem = e.siparisSatiriId === null ? undefined : (await siparisSatiriOzetleri(db, [e.siparisSatiriId])).get(e.siparisSatiriId);
  return {
    parcaNo: e.parcaNo, parcaAd: e.parcaAd, adet: e.adet, teslim: e.teslim, siparisNo: kalem?.siparisNo ?? null, siparisTermini: kalem?.termin ?? null,
    yapan: (await kisiAdlari(db, [kisiId])).get(kisiId) ?? null,
  };
}

// UE-EP-1 (4686): açılan emir planlamaya haberdir (olay varsayılan kapalı); rotalı, rotasız ve rota bekleyen emir aynı haberi verir.
// Bölünen kol yeni emir sayılmaz. SmartES'ten toplu alınan emir haber vermez: ilk okumada yüzlerce emir açılır.
export async function acilanEmriHaberVer(db: Db, uretimEmriId: number, kisiId: number): Promise<void> {
  const e = await s.ustEmirBul(db, uretimEmriId);
  if (e === null || e.acilisKaynagi === 'smartes') return;
  const b = await emirEpostaBilgisi(db, e, kisiId);
  await bildirimGonder(db, {
    tur: 'uretim-emirleri.emir-acildi', kayitNo: e.emirNo, baslik: `Açılan üretim emri: ${e.emirNo}`, metin: `${e.parcaAd} (${e.parcaNo}), ${String(e.adet)} adet.`,
    yol: `/uretim-emirleri/${String(e.id)}`, kaynakKimlik: `emir:${String(e.id)}`, haric: kisiId, eposta: { ayrinti: acilanEmirEpostasi(b) },
  });
}
