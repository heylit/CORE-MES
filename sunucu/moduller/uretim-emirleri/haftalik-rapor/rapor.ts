import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { GECIKME_NEDENI_ADLARI } from '#paylasilan/sozlesme/gecikme-nedenleri.ts';
import type { HaftalikRaporCevabi, HaftalikRaporSorgusu } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denemeIsaretliKimlikler } from '../../ayarlar/disari.ts';
import { gecikmeOzeti } from '../../bildirim/disari.ts';
import { istasyonAdlari } from '../../istasyonlar/disari.ts';
import { planBitisleri } from '../plan-bitisi.ts';
import { haftaninUretimHedefi, hedefOkuyabilir } from './hedef.ts';
import { gecenHafta, gununHaftasi, haftaAraligi, haftaHurdasi, haftaPenceresi, komsuHaftalar, oncekiHafta, ozetle, planBitisGunu, planRiski, sapmaGunu, sonrakiHafta, suruyorMu, type HaftaAraligi } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4318: haftalık üretim raporu. Plan bitişi listedeki canlı plandan gelir (4924); planda yeri olmayan emirde null.
// Gecikenler 4319 gecikme tablosundan, hafta sonu anında açık olanlar; sayılar ve satırlar yalnız okuyanın kaynağını okuyabildiklerinden
// (gecikmeOzeti süzer, Risk 4318 n1). Okuyan verilmezse (bildirim metni) gecikme bölümü null kalır.
// Gecikme günü bugünkü değerdir (takipten); yalnız bu haftanın ve geçen haftanın raporunda verilir, daha eski haftada null.
// 4712: üretim hedefi Günlük hedef'i okuyabilene gelir; önceki haftanın özeti aynı hesapla, süren haftada verilmez (yarım hafta tam haftayla
// kıyaslanmaz).
const GECIKEN_EN_COK = 10;
const ACIK_TAKIPLER = '/bildirim-merkezi/acik-takipler';
async function oncekiOzet(db: Db, aralik: HaftaAraligi, simdi: Date, okuyan: Kullanici, gizli: readonly number[]): Promise<HaftalikRaporCevabi['oncekiOzet']> {
  const { bas, son } = haftaPenceresi(aralik);
  const { tamamlanan, zamaninda, saglam } = ozetle(await s.tamamlananlar(db, bas, son, gizli));
  const hurda = haftaHurdasi(await s.haftaninSayimi(db, bas, son, gizli));
  const gecikme = await gecikmeOzeti(db, okuyan, { an: son, enCok: 1 });
  const hedef = hedefOkuyabilir(okuyan.islemler) ? await haftaninUretimHedefi(db, aralik, simdi) : null;
  return { hafta: aralik.hafta, tamamlanan, zamaninda, saglam, hurda, geciken: gecikme.toplam, hedef: hedef?.hedef ?? null, yapilan: hedef === null || hedef.hedef === null ? null : hedef.yapilan };
}

export async function haftalikRapor(
  db: Db, sorgu: HaftalikRaporSorgusu, simdi: Date = new Date(), okuyan: Kullanici | null = null,
): Promise<HaftalikRaporCevabi> {
  const aralik = sorgu.hafta === undefined ? gecenHafta(simdi) : haftaAraligi(sorgu.hafta);
  if (aralik === null) throw dogrulama('Bu yılda böyle bir hafta yok.', 'hafta');
  const { bas, son } = haftaPenceresi(aralik);
  const gizli = await denemeIsaretliKimlikler(db, 'uretim_emri');
  const biten = await s.tamamlananlar(db, bas, son, gizli);
  const adimlar = await s.bitenAdimlar(db, bas, son, gizli);
  const sonraki = sonrakiHafta(aralik);
  const gelecek = await s.gelecek(db, sonraki.baslangic, sonraki.bitis, gizli);
  const bitisler = await planBitisleri(db, gelecek.flatMap((e) => [e.id, ...e.emirler]));
  const adlar = await istasyonAdlari(db, adimlar.flatMap((a) => (a.istasyonId === null ? [] : [a.istasyonId])));
  const gecikme = okuyan === null ? null : await gecikmeOzeti(db, okuyan, { an: son, enCok: GECIKEN_EN_COK });
  const gunVar = aralik.hafta === gecenHafta(simdi).hafta || aralik.hafta === gununHaftasi(tesisGunu(simdi)).hafta;
  const suruyor = suruyorMu(aralik, simdi);
  return {
    ...aralik,
    suruyor,
    ...komsuHaftalar(aralik, simdi),
    ozet: { ...ozetle(biten), hurda: haftaHurdasi(await s.haftaninSayimi(db, bas, son, gizli)), bitenAdim: adimlar.reduce((t, a) => t + a.adim, 0), geciken: gecikme?.toplam ?? null, nedensiz: gecikme?.nedensiz ?? null },
    hedef: okuyan !== null && hedefOkuyabilir(okuyan.islemler) ? await haftaninUretimHedefi(db, aralik, simdi) : null,
    oncekiOzet: okuyan === null || suruyor ? null : await oncekiOzet(db, oncekiHafta(aralik), simdi, okuyan, gizli),
    tamamlananlar: biten.map((e) => ({
      emirId: e.id, emirNo: e.emirNo, parca: e.parca, adet: e.adet, saglam: e.saglam, hurda: e.hurda, termin: e.termin, bitis: tesisGunu(Date.parse(e.bitis)),
      sapma: sapmaGunu(e.bitis, e.termin),
    })),
    gecikenGruplari: (gecikme?.gruplar ?? []).map((g) => ({ ad: g.grup, sayi: g.sayi })),
    gecikenler: (gecikme?.satirlar ?? []).map((g) => ({
      kaynakAdi: g.kaynakAdi, no: g.no, baslik: g.baslik, yol: g.yol ?? ACIK_TAKIPLER, gecikmeGun: gunVar ? g.gecikmeGun : null,
      neden: g.kokNeden === null ? null : GECIKME_NEDENI_ADLARI[g.kokNeden],
    })),
    gelecek: gelecek.map((e) => {
      const p = bitisler.get(e.id), planBitis = planBitisGunu([p?.bitis]);
      return { emirId: e.id, emirNo: e.emirNo, parca: e.parca, termin: e.termin, kalanAdim: e.isEmirleri.length, planBitis,
        ...(p === undefined ? {} : { planEksikAdim: p.eksikAdim, planDonusuBilinmiyor: p.donusBilinmiyor }),
        risk: planRiski(planBitisGunu([e.id, ...e.emirler].map((id) => bitisler.get(id)?.enAz)), e.termin) };
    }),
    istasyonlar: adimlar.map((a) => ({ ad: a.istasyonId === null ? 'İstasyonsuz adım' : adlar.get(a.istasyonId) ?? `İstasyon ${String(a.istasyonId)}`, adim: a.adim })),
  };
}
