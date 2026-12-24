import { isTanimi } from '#cekirdek/zamanlayici.ts';
import { aksiyonHatirlatmalari, bitenGorevlerinAksiyonlariniKapat } from './servis.ts';

// 3842 a: toplantı aksiyonu hatırlatması saatte bir; her aksiyona son tarihten bir gün önce ve gecikince birer kez gider.
// Önce görevi bitmiş aksiyonlar kapanır: biten işe hatırlatma gitmez. İz toplantilar_aksiyon.hatirlatma_oncesi ve hatirlatma_gecikti sütunlarındadır.
export const isler = [
  isTanimi({ ad: 'toplantilar-aksiyon-hatirlatma', aralikMs: 60 * 60_000, calis: async (db) => { await bitenGorevlerinAksiyonlariniKapat(db); await aksiyonHatirlatmalari(db); } }),
];
