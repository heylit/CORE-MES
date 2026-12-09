// Hafta görünümü (4316): sevkiyatçı haftanın yedi gününde ne gidecek, ne gelecek tek bakışta görür. Kalemler Sevk taleplerinin
// hesabından gelir (aynı aşama, aynı gün); Sevk planında elle açılan kalemsiz işler de eklenir. Yalnız okur.
import type { Db } from '#cekirdek/db.ts';
import type { HaftaCevabi, HaftaOgesi, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { gunKaydir, gunPlaniDurumu, haftaBasi, haftaDurumu, haftaGecikti, haftaGunu, isYonu, kalemsizIsDurumu, type HaftaSatiri } from './kurallar.ts';
import * as sorgu from './sorgular.ts';
import type { KalemsizIsSatiri } from './sorgular.ts';
import { tumIsler } from './tum-isler.ts';

function kalemOgesi(r: TumIsSatiri, bugun: string): HaftaOgesi {
  const s: HaftaSatiri = {
    asama: r.asama, isTarihi: r.is?.tarih ?? null, depoGunu: r.depo?.zaman?.slice(0, 10) ?? null, hazirTarihi: r.hazirTarihi, istenenTarih: r.istenenTarih,
  };
  const durum = haftaDurumu(r.asama, r.is !== null);
  return {
    anahtar: r.anahtar, kalemId: r.kalemId, isId: r.is?.id ?? null, gun: haftaGunu(s), yon: r.yon, kaynak: r.kaynak, durum, tasima: r.tasima,
    firmaAd: r.firmaAd, parca: r.malzemeAd ?? r.aciklama, adet: r.adet, birim: r.birim, belge: r.emirNo ?? r.siparisNo,
    istenenTarih: r.istenenTarih, gecikti: haftaGecikti(s, durum, bugun),
  };
}

function isOgesi(i: KalemsizIsSatiri, firmalar: ReadonlyMap<number, string>, bugun: string): HaftaOgesi {
  const durum = kalemsizIsDurumu(i.durum);
  const s: HaftaSatiri = { asama: i.durum, isTarihi: i.tarih, depoGunu: null, hazirTarihi: null, istenenTarih: i.istenenTarih };
  return {
    anahtar: `is:${String(i.id)}`, kalemId: null, isId: i.id, gun: i.tarih, yon: isYonu(i.tur), kaynak: null, durum, tasima: 'biz',
    firmaAd: (i.firmaId === null ? null : firmalar.get(i.firmaId) ?? null) ?? i.noktaAd, parca: i.aciklama, adet: null, birim: null, belge: i.belgeNo,
    istenenTarih: i.istenenTarih, gecikti: haftaGecikti(s, durum, bugun),
  };
}

// Haftada görünenler: o haftanın günündeki her şey, günü verilmemiş plana alınacak kalemler (şerit) ve geçmiş günden kalmış
// açık işler (gecikmiş). bugun parametresi testin sabit günüdür; verilmezse veritabanının günü.
export async function hafta(db: Db, gun: string, verilenBugun?: string): Promise<HaftaCevabi> {
  const baslangic = haftaBasi(gun);
  const aralik = { baslangic, bitis: gunKaydir(baslangic, 6) };
  const bugun = verilenBugun ?? await sorgu.bugun(db);
  const kalemsiz = await sorgu.kalemsizIsler(db, aralik);
  const firmalar = await firmaAdlari(db, kalemsiz.flatMap((i) => (i.firmaId === null ? [] : [i.firmaId])));
  const hepsi = [
    ...(await tumIsler(db, aralik)).map((r) => kalemOgesi(r, bugun)),
    ...kalemsiz.map((i) => isOgesi(i, firmalar, bugun)),
  ];
  const haftada = (o: HaftaOgesi) => o.gun !== null && o.gun >= aralik.baslangic && o.gun <= aralik.bitis;
  const ogeler = hepsi.filter((o) => o.durum === 'plana-alinacak' || haftada(o) || (o.gecikti && o.durum !== 'tamamlandi'));
  const planlar = new Map((await sorgu.haftaPlanlari(db, aralik)).map((p) => [p.tarih, p]));
  const gunler = Array.from({ length: 7 }, (_, i) => {
    const tarih = gunKaydir(baslangic, i);
    const p = planlar.get(tarih);
    return { tarih, plan: gunPlaniDurumu({ var: p !== undefined, onayli: p?.onayli ?? false }), aracSayisi: p?.aracSayisi ?? 0 };
  });
  return { baslangic, bugun, gunler, ogeler };
}
