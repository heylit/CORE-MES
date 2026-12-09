import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import type { HaftalikRaporCevabi, HaftalikRaporSorgusu } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { gecenHafta, haftaAraligi, komsuHaftalar } from './kurallar.ts';

// 4318: haftalık üretim raporu. Bölümler sonraki dilimde dolar; iskelet haftayı çözer ve boş rapor verir.
export async function haftalikRapor(_db: Db, sorgu: HaftalikRaporSorgusu, simdi: Date = new Date()): Promise<HaftalikRaporCevabi> {
  const aralik = sorgu.hafta === undefined ? gecenHafta(simdi) : haftaAraligi(sorgu.hafta);
  if (aralik === null) throw dogrulama('Bu yılda böyle bir hafta yok.', 'hafta');
  return {
    ...aralik,
    ...komsuHaftalar(aralik, simdi),
    ozet: { tamamlanan: 0, zamaninda: null, terminiYok: 0, saglam: null, hurda: null, bitenAdim: 0, geciken: null, nedensiz: null },
    tamamlananlar: [], gecikenGruplari: [], gecikenler: [], gelecek: [], istasyonlar: [],
  };
}
