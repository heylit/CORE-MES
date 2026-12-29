import type { Db } from '#cekirdek/db.ts';
import { BEKLEYEN_ISLER_YOLU } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import { bildirimGonder, bildirimKapat } from '../../bildirim/disari.ts';
import { emirlerinOnerileriniKapat, oneriKonusu } from './sorgular.ts';

const ONAY = 'uretim-emirleri.rework-onay-bekliyor' as const;

// Öneri planlamanın önüne düştü. Öneren kişi planlama yetkisini de taşısa kendi önerisinin bildirimini almaz.
export async function onayaDustuBildir(db: Db, oneriId: number): Promise<void> {
  const k = (await oneriKonusu(db, oneriId))!;
  await bildirimGonder(db, {
    tur: ONAY, kayitNo: k.emirNo, baslik: `${k.emirNo}: ${String(k.adet)} adet için rework önerildi`,
    metin: `${k.parcaAd} (${k.parcaNo}), OP ${String(k.opNo)}. Onaylayın ya da nedeniyle kaliteye geri verin.`, yol: BEKLEYEN_ISLER_YOLU, kaynakKimlik: String(oneriId), haric: k.onerenKisiId,
  });
}
export const onayGoreviniKapat = async (db: Db, oneriId: number): Promise<void> => { await bildirimKapat(db, { tur: ONAY, kaynakKimlik: String(oneriId) }); };

// Uygulanmayan öneri: parça yeniden kalite kararını bekler, öneren kişi nedeni görür.
export async function geriDonduBildir(db: Db, oneriId: number, neden: string, yapan: number): Promise<void> {
  const k = (await oneriKonusu(db, oneriId))!;
  await onayGoreviniKapat(db, oneriId);
  await bildirimGonder(db, {
    tur: 'uretim-emirleri.rework-onerisi-dondu', kayitNo: k.emirNo, baslik: `${k.emirNo}: ${String(k.adet)} adetlik rework önerisi geri döndü`,
    metin: `${neden}. Parça yeniden kalite kararını bekliyor.`, yol: `/kalite-merkezi/hatali-parcalar?ac=${String(k.hataliKaydiId)}`, kaynakKimlik: String(oneriId),
    kisiler: [k.onerenKisiId], haric: yapan,
  });
}

export async function emirlerinOnerileriniDusur(db: Db, hedefEmirIdleri: readonly number[], kisiId: number, neden: string): Promise<void> {
  for (const id of await emirlerinOnerileriniKapat(db, hedefEmirIdleri, kisiId, neden)) await geriDonduBildir(db, id, neden, kisiId);
}
