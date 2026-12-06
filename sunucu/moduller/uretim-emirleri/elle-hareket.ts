import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { ElleHareketGirdisi, ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import { hurdaNedeniGetir, hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { istasyondakiMakineler } from '../istasyonlar/disari.ts';
import { kisiSecenekleri } from '../kisiler/disari.ts';
import { ELLE_OPERATOR, elleAdetIhlali, elleAdimIhlali, elleZamanIhlali } from './elle-hareket-kurallar.ts';
import { EMIR_YOK, fasonMu, hurdaNedeniIhlali, IS_EMRI_YOK } from './kurallar.ts';
import { adimliListe } from './is-emri-servis.ts';
import * as servis from './servis.ts';
import * as s from './sorgular.ts';
import { hareketEkle } from './sorgular/elle-hareket/sorgular.ts';

// 4248 E1 (madde 4 a): web'den saatle üretim girişi. Terminal komutlarından geçer: adım operatörle başlangıç anında başlar, bitiş anında
// hurda ve sağlam sayılır, adım biter. Süre, OEE, stok, sonraki adıma geçiş ve son adımın emri bitirmesi olağan yoldandır; sayım
// 'elle' kanalıyla yazılır. Komutun her reddi (kapsam, yetkinlik, makine dolu, SmartES makinesi, ilk parça) aynen döner.
// Defter yalnız izdir: kim girdi, hangi saat aralığı, not.
// İlk parça isteği terminaldeki gibi adım başınadır (744 a); kural Arkon'dadır, kablolama.ts kaydeder.
export type ElleIlkParcaCozucusu = (db: Db, isEmriId: number, istasyonId: number | null) => Promise<'gerekli' | 'gerekmez'>;
let ilkParcaCozucusu: ElleIlkParcaCozucusu | null = null;
export function elleIlkParcaCozucusuKaydet(c: ElleIlkParcaCozucusu | null): void { ilkParcaCozucusu = c; }

export async function elleHareketGir(db: Db, kullanici: Kullanici, id: number, g: ElleHareketGirdisi): Promise<{ hareketId: number; uyari: string | null }> {
  const e = await s.ustEmirBul(db, id, true);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  const adim = (await s.isEmirleriGetir(db, [id])).find((a) => a.id === g.isEmriId);
  if (adim === undefined) throw bulunamadi(IS_EMRI_YOK);
  const adimIhlali = elleAdimIhlali({ durum: adim.durum, fason: fasonMu(adim), istasyonId: adim.istasyonId });
  if (adimIhlali !== null) throw cakisma(adimIhlali);
  if (adim.istasyonId !== null) await servis.kapsaminda(db, kullanici.id, adim.istasyonId);
  const zaman = elleZamanIhlali(Date.parse(await s.anAl(db)), g.baslangic, g.bitis);
  if (zaman !== null) throw dogrulama(zaman.ileti, zaman.alan);
  const adet = elleAdetIhlali(g);
  if (adet !== null) throw dogrulama(adet.ileti, adet.alan);
  if (g.hurdaNedeniId !== null) {
    const n = hurdaNedeniIhlali(await hurdaNedeniGetir(db, g.hurdaNedeniId));
    if (n !== null) throw dogrulama(n, 'hurdaNedeniId');
  }
  // Seçenek listesindeki gibi yalnız etkin kişi üretir (pasif kişi API'den de giremez; Risk bakışı).
  if (!(await kisiSecenekleri(db)).some((k) => k.id === g.operatorId)) throw dogrulama(ELLE_OPERATOR, 'operatorId');

  const makineler = g.makineId === null ? undefined : [g.makineId];
  const ilkParca = ilkParcaCozucusu === null ? undefined : await ilkParcaCozucusu(db, adim.id, adim.istasyonId);
  const uyarilar: (string | null)[] = [];
  await servis.komutOnbellegiyle(db, () => servis.sayimKanaliyla(db, 'elle', async () => {
    uyarilar.push((await servis.kayitAniyla(db, g.baslangic, () => servis.emirBaslat(db, g.operatorId, id, makineler, g.isEmriId))).uyari);
    if (g.hurda > 0) {
      const hurda = { tur: 'hurda' as const, adet: g.hurda, hurdaNedeniId: g.hurdaNedeniId ?? undefined };
      uyarilar.push((await servis.kayitAniyla(db, g.bitis, () => servis.emirSayim(db, g.operatorId, id, hurda, { isEmriId: g.isEmriId }))).uyari);
    }
    // Sağlam olağan sayım olarak yazılır (bitişte adet verilseydi defterde "düzeltme" görünürdü); bitiş sayacın toplamıyla kapanır.
    if (g.saglam > 0) {
      const saglam = { tur: 'saglam' as const, adet: g.saglam };
      uyarilar.push((await servis.kayitAniyla(db, g.bitis, () => servis.emirSayim(db, g.operatorId, id, saglam, { isEmriId: g.isEmriId, ilkParca }))).uyari);
    }
    uyarilar.push((await servis.kayitAniyla(db, g.bitis, () => servis.emirBitir(db, g.operatorId, id, undefined, null, undefined, g.isEmriId))).uyari);
  }));
  const hareketId = await hareketEkle(db, {
    uretimEmriId: id, isEmriId: g.isEmriId, tur: 'uretim', baslangic: g.baslangic, bitis: g.bitis, saglamAdet: g.saglam, hurdaAdet: g.hurda,
    hurdaNedeniId: g.hurdaNedeniId, operatorId: g.operatorId, makineId: g.makineId, neden: g.not === '' ? null : g.not, duzeltilenId: null, girenId: kullanici.id,
  });
  const dolu = uyarilar.filter((u): u is string => u !== null);
  return { hareketId, uyari: dolu.length === 0 ? null : dolu.join(' ') };
}

// Açık (planlı ya da başlamış) emirler açık liste kuralıyla (kişiye göre süzülmez; kapsam girişte denetlenir); girilebilir adımı olmayan emir listede yoktur.
export async function elleHareketSecenekleri(db: Db): Promise<ElleHareketSecenekleri> {
  const acik = (await adimliListe(db, false, null, false)).emirler.filter((e) => e.durum === 'planli' || e.durum === 'basladi');
  const adimlar = await s.isEmirleriGetir(db, acik.map((e) => e.id));
  const uygun = adimlar.filter((a) => elleAdimIhlali({ durum: a.durum, fason: fasonMu(a), istasyonId: a.istasyonId }) === null);
  const istasyonMakineleri = new Map<number, { id: number; ad: string }[]>();
  for (const id of new Set(uygun.flatMap((a) => (a.istasyonId === null ? [] : [a.istasyonId])))) {
    istasyonMakineleri.set(id, (await istasyondakiMakineler(db, id)).map((m) => ({ id: m.id, ad: m.ad })));
  }
  const emirler = acik.flatMap((e) => {
    const girilebilir = uygun.filter((a) => a.uretimEmriId === e.id).sort((a, b) => a.sira - b.sira).map((a) => ({
      id: a.id, opNo: a.opNo, ad: a.ad, makineId: a.makineId, makineler: a.istasyonId === null ? [] : (istasyonMakineleri.get(a.istasyonId) ?? []),
    }));
    return girilebilir.length === 0 ? [] : [{ id: e.id, no: e.emirNo, parca: e.urun.ad, adimlar: girilebilir }];
  });
  const operatorler = (await kisiSecenekleri(db)).map((k) => ({ id: k.id, ad: k.ad }));
  const hurdaNedenleri = (await hurdaNedenleriniListele(db, { yalnizAktif: true })).map((n) => ({ id: n.id, ad: n.ad }));
  return { emirler, operatorler, hurdaNedenleri };
}
