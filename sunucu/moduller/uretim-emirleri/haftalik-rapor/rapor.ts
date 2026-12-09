import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import type { HaftalikRaporCevabi, HaftalikRaporSorgusu } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denemeIsaretliKimlikler } from '../../ayarlar/disari.ts';
import { istasyonAdlari } from '../../istasyonlar/disari.ts';
import { gecenHafta, haftaAraligi, haftaPenceresi, komsuHaftalar, ozetle, planRiski, sapmaGunu, sonrakiHafta } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4318: haftalık üretim raporu. Gecikenler bölümü gecikme tablosundan sonraki dilimde dolar; plan bitişi plan bağıyla gelir.
export async function haftalikRapor(db: Db, sorgu: HaftalikRaporSorgusu, simdi: Date = new Date()): Promise<HaftalikRaporCevabi> {
  const aralik = sorgu.hafta === undefined ? gecenHafta(simdi) : haftaAraligi(sorgu.hafta);
  if (aralik === null) throw dogrulama('Bu yılda böyle bir hafta yok.', 'hafta');
  const { bas, son } = haftaPenceresi(aralik);
  const gizli = await denemeIsaretliKimlikler(db, 'uretim_emri');
  const biten = await s.tamamlananlar(db, bas, son, gizli);
  const adimlar = await s.bitenAdimlar(db, bas, son, gizli);
  const sonraki = sonrakiHafta(aralik);
  const gelecek = await s.gelecek(db, sonraki.baslangic, sonraki.bitis, gizli);
  const adlar = await istasyonAdlari(db, adimlar.flatMap((a) => (a.istasyonId === null ? [] : [a.istasyonId])));
  return {
    ...aralik,
    ...komsuHaftalar(aralik, simdi),
    ozet: { ...ozetle(biten), bitenAdim: adimlar.reduce((t, a) => t + a.adim, 0), geciken: null, nedensiz: null },
    tamamlananlar: biten.map((e) => ({
      emirId: e.id, emirNo: e.emirNo, parca: e.parca, adet: e.adet, saglam: e.saglam, hurda: e.hurda, termin: e.termin, bitis: tesisGunu(Date.parse(e.bitis)),
      sapma: sapmaGunu(e.bitis, e.termin),
    })),
    gecikenGruplari: [], gecikenler: [],
    gelecek: gelecek.map((e) => ({ emirId: e.id, emirNo: e.emirNo, parca: e.parca, termin: e.termin, kalanAdim: e.kalanAdim, planBitis: null, risk: planRiski(null, e.termin) })),
    istasyonlar: adimlar.map((a) => ({ ad: a.istasyonId === null ? 'İstasyonsuz adım' : adlar.get(a.istasyonId) ?? `İstasyon ${String(a.istasyonId)}`, adim: a.adim })),
  };
}
