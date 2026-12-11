import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { GECIKME_NEDENI_ADLARI } from '#paylasilan/sozlesme/gecikme-nedenleri.ts';
import type { HaftalikRaporCevabi, HaftalikRaporSorgusu } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denemeIsaretliKimlikler } from '../../ayarlar/disari.ts';
import { gecikmeOzeti } from '../../bildirim/disari.ts';
import { istasyonAdlari } from '../../istasyonlar/disari.ts';
import { gecenHafta, haftaAraligi, haftaPenceresi, komsuHaftalar, ozetle, planRiski, sapmaGunu, sonrakiHafta } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4318: haftalık üretim raporu. Plan bitişi plan bağıyla gelir (şimdilik null).
// Gecikenler 4319 gecikme tablosundan, hafta sonu anında açık olanlar; sayılar ve satırlar yalnız okuyanın kaynağını okuyabildiklerinden
// (gecikmeOzeti süzer, Risk 4318 n1). Okuyan verilmezse (bildirim metni) gecikme bölümü null kalır.
// Gecikme günü bugünkü değerdir (takipten); yalnız geçen haftanın raporunda verilir, daha eski haftada null.
const GECIKEN_EN_COK = 10;
const ACIK_TAKIPLER = '/bildirim-merkezi/acik-takipler';
export async function haftalikRapor(
  db: Db, sorgu: HaftalikRaporSorgusu, simdi: Date = new Date(), okuyan: Kullanici | null = null,
): Promise<HaftalikRaporCevabi> {
  const aralik = sorgu.hafta === undefined ? gecenHafta(simdi) : haftaAraligi(sorgu.hafta);
  if (aralik === null) throw dogrulama('Bu yılda böyle bir hafta yok.', 'hafta');
  const { bas, son } = haftaPenceresi(aralik);
  const gizli = await denemeIsaretliKimlikler(db, 'uretim_emri');
  const biten = await s.tamamlananlar(db, bas, son, gizli);
  const ustKayitHurdasi = await s.ustKayitHurdasi(db, bas, son, gizli);
  const adimlar = await s.bitenAdimlar(db, bas, son, gizli);
  const sonraki = sonrakiHafta(aralik);
  const gelecek = await s.gelecek(db, sonraki.baslangic, sonraki.bitis, gizli);
  const adlar = await istasyonAdlari(db, adimlar.flatMap((a) => (a.istasyonId === null ? [] : [a.istasyonId])));
  const gecikme = okuyan === null ? null : await gecikmeOzeti(db, okuyan, { an: son, enCok: GECIKEN_EN_COK });
  const gunVar = aralik.hafta === gecenHafta(simdi).hafta;
  return {
    ...aralik,
    ...komsuHaftalar(aralik, simdi),
    ozet: { ...ozetle(biten, ustKayitHurdasi), bitenAdim: adimlar.reduce((t, a) => t + a.adim, 0), geciken: gecikme?.toplam ?? null, nedensiz: gecikme?.nedensiz ?? null },
    tamamlananlar: biten.map((e) => ({
      emirId: e.id, emirNo: e.emirNo, parca: e.parca, adet: e.adet, saglam: e.saglam, hurda: e.hurda, termin: e.termin, bitis: tesisGunu(Date.parse(e.bitis)),
      sapma: sapmaGunu(e.bitis, e.termin),
    })),
    gecikenGruplari: (gecikme?.gruplar ?? []).map((g) => ({ ad: g.grup, sayi: g.sayi })),
    gecikenler: (gecikme?.satirlar ?? []).map((g) => ({
      kaynakAdi: g.kaynakAdi, no: g.no, baslik: g.baslik, yol: g.yol ?? ACIK_TAKIPLER, gecikmeGun: gunVar ? g.gecikmeGun : null,
      neden: g.kokNeden === null ? null : GECIKME_NEDENI_ADLARI[g.kokNeden],
    })),
    gelecek: gelecek.map((e) => ({ emirId: e.id, emirNo: e.emirNo, parca: e.parca, termin: e.termin, kalanAdim: e.kalanAdim, planBitis: null, risk: planRiski(null, e.termin) })),
    istasyonlar: adimlar.map((a) => ({ ad: a.istasyonId === null ? 'İstasyonsuz adım' : adlar.get(a.istasyonId) ?? `İstasyon ${String(a.istasyonId)}`, adim: a.adim })),
  };
}
