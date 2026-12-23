import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { IsSatiri, ParcaHazirlaCevabi, ParcaHazirlaGovdesi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { istasyonAdlari } from '../../istasyonlar/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { acikEmirKimlikleri, emirYoluEmirleri, fasonGonderimleri, type EmirYoluEmri } from '../../uretim-emirleri/disari.ts';
import {
  PARCA_ARTIK_YOK, adedinMiktari, binde, bindenMetin, karardanSonrakiAdim, parcaDepodaMi, parcaHazirlaEngeli, parcaHedefleri, parcaIsi, payAdedi, rafaKaynakEngeli, type ParcaAdimi,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { EmirParcaYeri } from '../sorgular.ts';
import { fasonGidisleri } from './fason-gidis.ts';
import { emirYerleri } from './parca-yeri.ts';
import { depoIstasyonlari } from './rafa.ts';
import { teslimOku } from './teslim.ts';
import { adimBilgisi, adimlariHazirla, emirlerinParcaBirimleri, parcaBirimi, tasinanGirdileri, teslimGonder } from './uretim.ts';

// 4746: depoda duran, sıradaki istasyon adımını bekleyen emir parçası. Depo işleri, Üretim emri işleri, pencere ve komut aynı
// hesaptandır; komut kilitten sonra yeniden hesaplar, hedef adım ve istasyon istemciden alınmaz (Risk K2).
type DepoParcasi = Omit<EmirParcaYeri, 'miktar' | 'yolda'> & { miktar: bigint; yolda: bigint };
interface Aday { emir: EmirYoluEmri; parca: DepoParcasi; adim: ParcaAdimi | null; adet: bigint; yolda: bigint; pay: bigint; birAdet: bigint }

// Emrin rotası: iptal olmayan adımlar sırasıyla, her adımın aldığı parça ve fasona ayrılan adet.
async function adimlariCoz(db: Db, emirler: readonly EmirYoluEmri[]): Promise<Map<number, ParcaAdimi[]>> {
  await adimlariHazirla(db, emirler.flatMap((e) => e.adimlar.map((a) => a.isEmriId)));
  const fasonlar = emirler.flatMap((e) => e.adimlar.filter((a) => a.fason && a.durum !== 'tamam').map((a) => ({ isEmriId: a.isEmriId, uretimEmriId: e.id, adet: e.adet })));
  const gonderimler = await fasonGonderimleri(db, fasonlar);
  const cikacak = new Map(fasonlar.length === 0 ? [] : (await fasonGidisleri(db)).map((g) => [g.isEmriId, g.cikacak] as const));
  const sonuc = new Map<number, ParcaAdimi[]>();
  for (const e of emirler) {
    const l: ParcaAdimi[] = [];
    for (const a of e.adimlar) {
      const bilgi = a.durum === 'tamam' || e.malzemeNo === null ? null : await adimBilgisi(db, a.isEmriId);
      const g = gonderimler.get(a.isEmriId);
      l.push({
        isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, istasyonId: a.istasyonId, acik: bilgi !== null,
        girdiler: bilgi === null ? [] : await tasinanGirdileri(db, e.malzemeNo!, bilgi, e.id),
        fasonaAyrilan: a.fason ? (g === undefined ? 0 : g.gonderilebilir - g.gonderilen) + (cikacak.get(a.isEmriId) ?? 0) : null,
      });
    }
    sonuc.set(e.id, l);
  }
  return sonuc;
}
async function adaylariBul(db: Db, emirIdleri: readonly number[]): Promise<Aday[]> {
  const depoIst = new Set(await depoIstasyonlari(db));
  const parcalar = new Map([...await emirYerleri(db, emirIdleri)].map(([emir, l]) => [emir, l
    .filter((y) => parcaDepodaMi(y.konumTur, y.istasyonId !== null && depoIst.has(y.istasyonId)))
    .map((y): DepoParcasi => ({ ...y, miktar: binde(y.miktar), yolda: binde(y.yolda) }))] as const));
  const emirler = await emirYoluEmirleri(db, [...parcalar].flatMap(([id, l]) => (l.length === 0 ? [] : [id])));
  const adimlar = await adimlariCoz(db, emirler);
  const birimler = await emirlerinParcaBirimleri(db, emirler.map((e) => e.id));
  return emirler.flatMap((e): Aday[] => {
    const rota = adimlar.get(e.id) ?? [];
    const kendi = parcalar.get(e.id) ?? [];
    const kurulan = (parca: DepoParcasi, adim: ParcaAdimi | null, pay: bigint, birAdet: bigint): Aday =>
      ({ emir: e, parca, adim, pay, birAdet, adet: payAdedi(pay, birAdet), yolda: parca.yolda === 0n ? 0n : payAdedi(parca.yolda, birAdet) });
    const kararda = kendi.filter((p) => p.kalite === 'karar_bekliyor' && p.miktar > p.yolda).flatMap((p) => {
      const adim = karardanSonrakiAdim(p, rota);
      const birAdet = parcaBirimi(p, birimler.get(e.id) ?? []) ?? (p.malzemeId === e.malzemeNo ? 1 : null);
      return birAdet === null ? [] : [kurulan(p, adim, p.miktar - p.yolda, BigInt(Math.max(1, Math.round(birAdet * 1000))))];
    });
    return [...parcaHedefleri(kendi, rota).map((h) => kurulan(h.parca, h.adim, h.pay, h.birAdet)), ...kararda];
  });
}

export type ParcaIsSatiri = IsSatiri & { emirId: number; opNo: number | null; isEmriId: number | null; malzemeId: number; parcaMiktari?: bigint };
export async function parcaIsleri(db: Db): Promise<ParcaIsSatiri[]> {
  const adaylar = await adaylariBul(db, (await acikEmirKimlikleri(db)).map((e) => e.id));
  if (adaylar.length === 0) return [];
  const kartlar = await malzemeOzetleri(db, [...new Set(adaylar.map((a) => a.parca.malzemeId))]);
  const istasyonlar = await istasyonAdlari(db, adaylar.flatMap((a) => (a.adim?.istasyonId == null ? [] : [a.adim.istasyonId])));
  const depoIst = new Set(await depoIstasyonlari(db));
  return adaylar.map(({ emir, parca, adim, adet, yolda, pay }) => {
    const kart = kartlar.get(parca.malzemeId);
    const s = parcaIsi({
      emirId: emir.id, emirNo: emir.emirNo, bakiyeId: parca.bakiyeId, malzemeAd: kart?.ad ?? kart?.kod ?? null, adet: bindenMetin(adet), yolda: yolda === 0n ? null : bindenMetin(yolda),
      yer: parca.yer, partiId: parca.partiId, lotNo: parca.lotNo, kalite: parca.kalite, konumaGelis: parca.konumaGelis,
      opNo: adim?.opNo ?? null, adimAd: adim?.ad ?? null, istasyonAd: adim?.istasyonId == null ? null : istasyonlar.get(adim.istasyonId) ?? null,
      rafaKalkar: rafaKaynakEngeli(parca.konumTur, parca.kalite, parca.istasyonId !== null && depoIst.has(parca.istasyonId)) === null,
    });
    // Son adımdan çıkan parça da emrin son adımının altında görünür.
    const isEmriId = adim?.isEmriId ?? emir.adimlar.at(-1)?.isEmriId ?? null;
    return { ...s, emirId: emir.id, opNo: adim?.opNo ?? null, isEmriId, malzemeId: parca.malzemeId, ...(s.eylemler.some((e) => e.anahtar === 'rafa-yerlestir') ? { parcaMiktari: pay } : {}) };
  });
}

const adayi = async (db: Db, emirId: number, bakiyeId: number): Promise<(Aday & { adim: ParcaAdimi }) | undefined> =>
  (await acikEmirKimlikleri(db, emirId)).length === 0 ? undefined
    : (await adaylariBul(db, [emirId])).find((a): a is Aday & { adim: ParcaAdimi } => a.parca.bakiyeId === bakiyeId && a.adim !== null && a.parca.kalite !== 'karar_bekliyor');

export async function parcaHazirlaBilgisi(db: Db, bakiyeId: number, emirId: number): Promise<ParcaHazirlaCevabi> {
  const a = await adayi(db, emirId, bakiyeId);
  if (a === undefined) throw cakisma(PARCA_ARTIK_YOK);
  const kart = (await malzemeOzetleri(db, [a.parca.malzemeId])).get(a.parca.malzemeId);
  return {
    bakiyeId, emirId, emirNo: a.emir.emirNo, malzemeAd: kart?.ad ?? kart?.kod ?? null, lotNo: a.parca.lotNo, yer: a.parca.yer, kaliteDurumu: a.parca.kalite, adet: bindenMetin(a.adet),
    opNo: a.adim.opNo, adimAd: a.adim.ad, istasyonAd: a.adim.istasyonId === null ? null : (await istasyonAdlari(db, [a.adim.istasyonId])).get(a.adim.istasyonId) ?? null,
    engel: parcaHazirlaEngeli({ istasyonId: a.adim.istasyonId, adet: a.adet }, 0n),
  };
}

// Gönderim var olan teslim yoludur (lot, kart, rezerve ve bakiye denetimleri orada). Emir başına sıraya girilir: aynı parçaya aynı anda
// basan ikinci depocu kalan payı görür. Aynı kimlikle yinelenen istek, pay o sırada bitmiş olsa da ilk teslimi döner.
export async function parcaHazirla(db: Db, k: Kullanici, g: ParcaHazirlaGovdesi): Promise<TeslimCevabi> {
  if (!islemVarMi(k, 'stok.istek')) throw yetkiYok();
  const emirId = Number(g.emirId);
  await islemKilidiAl(db, 'stok.parca-hazirla', emirId);
  const kaynakKimligi = `parca:${String(emirId)}:${g.kaynakKimligi.trim()}`;
  const onceki = await sorgular.teslimKaynaktan(db, `kisi:${String(k.id)}:${kaynakKimligi}`.slice(0, 120));
  if (onceki) return teslimOku(db, onceki.id);
  const istenen = binde(g.adet);
  if (istenen <= 0n) throw dogrulama('Adet sıfırdan büyük olmalı.', 'adet');
  const a = await adayi(db, emirId, Number(g.bakiyeId));
  const engel = parcaHazirlaEngeli(a === undefined ? undefined : { istasyonId: a.adim.istasyonId, adet: a.adet }, istenen);
  if (a === undefined || a.adim.istasyonId === null || engel !== null) throw cakisma(engel ?? PARCA_ARTIK_YOK);
  return teslimGonder(db, k, {
    malzemeId: a.parca.malzemeId, miktar: bindenMetin(adedinMiktari(istenen, a)), partiId: a.parca.partiId, statuId: a.parca.statuId, kaliteDurumu: a.parca.kalite,
    kaynak: { konumId: a.parca.konumId }, hedef: { istasyonId: a.adim.istasyonId }, uretimEmriId: emirId, isEmriId: a.adim.isEmriId, not: null, kaynakKimligi,
  });
}
