import type { Db } from '#cekirdek/db.ts';
import type { BildirimTuru } from '#paylasilan/sozlesme/bildirim.ts';
import { tekilAnahtar } from './kurallar.ts';
import * as s from './sorgular/gonderim/sorgular.ts';

// 4318: dönemsel olay (haftalık rapor gibi) bir kez gider. Tekil anahtar okununca yeni satır açılabildiğinden (BIL-4) gönderen iş
// önce bunu sorar; okunmuş ve arşivlenmiş satır da gönderilmiş sayılır. Kaynak kimliği yoksa olay tekil değildir: false.
export async function bildirimYazildiMi(db: Db, tur: BildirimTuru, kaynakKimlik: string): Promise<boolean> {
  const anahtar = tekilAnahtar(tur, kaynakKimlik);
  return anahtar !== null && await s.tekilYazildiMi(db, tur, anahtar);
}

// 5415: süren bir durumu bildiren görev, durum bitene (`bildirimKapat`) kadar yeniden gönderilmez; bitip yeniden başlayınca gider.
export async function gorevAcikMi(db: Db, tur: BildirimTuru, kaynakKimlik: string): Promise<boolean> {
  const anahtar = tekilAnahtar(tur, kaynakKimlik);
  return anahtar !== null && await s.tekilAcikMi(db, tur, anahtar);
}
