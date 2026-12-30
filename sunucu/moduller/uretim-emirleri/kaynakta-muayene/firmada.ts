import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { MuayeneKarari } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { bildirimKapat } from '../../bildirim/disari.ts';
import { siradakiIstasyonuYaz } from '../is-emri-servis.ts';
import { kaynaktaMuayeneKaynagi, muayeneGoreviniAc } from '../is-olayi-bildirimi.ts';
import { kontrolAdiminiBitir, muayeneninFasonu } from '../kontrol-adimi.ts';
import { acikEmirIhlali, adetOnculleri, muayeneOnaySonucu } from '../kurallar.ts';
import { stokUzlastir } from '../sayim-olayi.ts';
import * as s from '../sorgular.ts';
import type { IsEmriSatiri } from '../sorgular.ts';
import { firmaMuayeneHesabi, firmaMuayeneHesaplari } from './hesap.ts';
import { FASON_YOK, GERI_PARCA_DONDU, GERI_UYGUNSUZLUK } from './kurallar.ts';
import { firmadaRetIsle } from './ret-cozucusu.ts';
import * as q from './sorgular.ts';

// 5526: firmadaki muayene. Parça fasonun yanındadır, terminalde sayılmaz: ilk karar adımı bitirir, sonraki kararlar sağlamına eklenir (5529).
const MUAYENE_GOREVI = 'uretim-emirleri.kaynakta-muayene-bekliyor';
export function firmadakiFason(hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri): IsEmriSatiri {
  const fason = muayeneninFasonu(hepsi, adim);
  if (fason === undefined) throw cakisma(FASON_YOK);
  return fason;
}

// kararNo verilirse geri alınmış kararda null: parçası zaten ret öncesi hâline dönmüştür.
export async function muayeneninFasonAdimi(db: Db, muayeneIsEmriId: number, kararNo?: number): Promise<number | null> {
  if (kararNo !== undefined && (await q.kararlar(db, [muayeneIsEmriId])).find((k) => k.kararNo === kararNo)?.geriNeden !== null) return null;
  const adim = await s.isEmriBul(db, muayeneIsEmriId);
  return adim === null ? null : muayeneninFasonu(await s.isEmirleriGetir(db, [adim.uretimEmriId]), adim)?.id ?? null;
}

// Mal kabulde sayılacak: fason adımı -> firmada duran kabul edilmiş, ret edilmiş ve kararı beklenen adet. Yalnız rotada tanımlı muayenesi olan fason.
export async function firmadakiMuayeneler(db: Db, fasonlar: readonly { isEmriId: number; uretimEmriId: number }[]): Promise<Map<number, { kabul: number; ret: number; bekleyen: number }>> {
  const adimlar = fasonlar.length === 0 ? [] : await s.isEmirleriGetir(db, [...new Set(fasonlar.map((f) => f.uretimEmriId))]);
  const ciftler = fasonlar.flatMap(({ isEmriId, uretimEmriId }) => {
    const emrin = adimlar.filter((i) => i.uretimEmriId === uretimEmriId);
    const muayene = emrin.find((i) => i.muayene?.yer === 'firmada' && muayeneninFasonu(emrin, i)?.id === isEmriId);
    return muayene === undefined ? [] : [{ muayene, fasonId: isEmriId }];
  });
  const hesaplar = await firmaMuayeneHesaplari(db, ciftler);
  return new Map(ciftler.map((c) => { const h = hesaplar.get(c.muayene.id)!; return [c.fasonId, { kabul: Math.max(0, h.onayli), ret: Math.max(0, h.ret), bekleyen: h.bekleyen }]; }));
}

// Ret önce yazılır: firmadaki stok kırmızı olamıyorsa karar da yazılmaz.
export async function firmadaRetYaz(db: Db, kullanici: Kullanici, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri, g: MuayeneKarari): Promise<void> {
  if (g.red === 0) return;
  await firmadaRetIsle(db, kullanici, {
    islem: 'ret', muayeneIsEmriId: adim.id, kararNo: g.kararNo, fasonIsEmriId: firmadakiFason(hepsi, adim).id, uretimEmriId: adim.uretimEmriId, opNo: adim.opNo,
    adet: g.red, hurdaNedeniKodu: g.hurdaNedeniKodu!, aciklama: g.aciklama,
  });
}
// Karar satırı yazıldıktan sonra: adımın sağlamı ve bekleyeni kalmayan muayene görevi.
export async function firmadaKarariIsle(db: Db, kisiId: number, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri, saglam: number, an: string): Promise<void> {
  const fason = firmadakiFason(hepsi, adim);
  if (adim.durum === 'tamam') await saglamiDegistir(db, kisiId, adim, saglam);
  else {
    if (adim.durum === 'bekliyor') await s.isEmriBaslat(db, adim.id, an);
    await kontrolAdiminiBitir(db, kisiId, adim.uretimEmriId, adim, saglam, an);
  }
  const guncel = await s.isEmriBul(db, adim.id);
  if (guncel === null || (await firmaMuayeneHesabi(db, guncel, fason.id)).bekleyen > 0) return;
  const red = (await s.muayeneRedleri(db, [adim.id])).get(adim.id) ?? 0;
  await bildirimKapat(db, { tur: MUAYENE_GOREVI, kaynakKimlik: kaynaktaMuayeneKaynagi(adim.id), karar: { sonuc: muayeneOnaySonucu(guncel.saglamAdet ?? 0, red), kisiId } });
}
async function saglamiDegistir(db: Db, kisiId: number, adim: IsEmriSatiri, fark: number): Promise<void> {
  if (fark === 0) return;
  await s.muayeneSaglaminaEkle(db, adim.id, fark);
  await stokUzlastir(db, { uretimEmriId: adim.uretimEmriId, kisiId, istasyonId: null }, adim.sira);
}

// Geri alma satırı yazılmıştır; hesap kararsız hâliyle okunur. Kabul edilen parça döndüyse hesap eksiye düşer.
export async function firmadaGeriAl(db: Db, kullanici: Kullanici, hepsi: readonly IsEmriSatiri[], adim: IsEmriSatiri, karar: q.MuayeneKararKaydi, neden: string): Promise<void> {
  if (await s.muayeneSerbestiVarMi(db, karar.id)) throw cakisma(GERI_UYGUNSUZLUK);
  const kalan = (await q.kararlar(db, [adim.id])).some((k) => k.geriNeden === null);
  const saglam = (adim.saglamAdet ?? 0) - karar.saglam;
  const hesap = await firmaMuayeneHesabi(db, { ...adim, saglamAdet: saglam }, firmadakiFason(hepsi, adim).id);
  if (hesap.onayli < 0 || hesap.ret < 0) throw cakisma(GERI_PARCA_DONDU);
  if (karar.red > 0) await firmadaRetIsle(db, kullanici, { islem: 'geri-al', muayeneIsEmriId: adim.id, kararNo: karar.kararNo, neden });
  if (kalan) { await saglamiDegistir(db, kullanici.id, adim, -karar.saglam); return; }
  await s.muayeneyiBekletir(db, adim.id);
  await stokUzlastir(db, { uretimEmriId: adim.uretimEmriId, kisiId: kullanici.id, istasyonId: null }, adim.sira);
  await siradakiIstasyonuYaz(db, adim.uretimEmriId);
}

// Ret parçanın uygunsuzluğu kapanıp parça serbest kaldı: kabul edilen, ikinci muayene istemeden adımın sağlamına girer; firmada yeniden işlenen
// yeniden karar bekler. Sonraki adımı ya da emri bitmiş işin sayısı değişmez. Çağıran stok yazımıyla aynı işlemdedir.
export async function muayeneRetiSerbest(db: Db, kisiId: number, g: { muayeneIsEmriId: number; kararNo: number; adet: number; firmada: number; yenidenIslendi: boolean }): Promise<void> {
  const karar = (await q.kararlar(db, [g.muayeneIsEmriId])).find((k) => k.kararNo === g.kararNo);
  const adim = await s.isEmriBul(db, g.muayeneIsEmriId);
  if (karar === undefined || karar.geriNeden !== null || adim === null || g.adet <= 0) return;
  const an = await s.anAl(db);
  const yeniden = g.yenidenIslendi ? g.firmada : 0;
  const kabul = g.adet - yeniden;
  if (yeniden > 0) {
    await s.muayeneSerbestYaz(db, { onayId: karar.id, tur: 'yeniden', adet: yeniden, firmada: yeniden, kisiId, an });
    const fasonId = await muayeneninFasonAdimi(db, g.muayeneIsEmriId);
    if (fasonId !== null) await muayeneGoreviniAc(db, fasonId);
  }
  if (kabul === 0) return;
  const emir = await s.ustEmirBul(db, adim.uretimEmriId);
  const hepsi = await s.isEmirleriGetir(db, [adim.uretimEmriId]);
  const kapali = emir === null || acikEmirIhlali(emir.durum, emir.arsiv) !== null || adim.durum !== 'tamam'
    || hepsi.some((i) => i.durum === 'tamam' && adetOnculleri(hepsi, i).some((o) => o.id === adim.id));
  if (kapali && g.firmada === yeniden) return;
  await s.muayeneSerbestYaz(db, { onayId: karar.id, tur: 'kabul', adet: kabul, firmada: g.firmada - yeniden, kisiId, an });
  if (!kapali) await saglamiDegistir(db, kisiId, adim, kabul);
}
