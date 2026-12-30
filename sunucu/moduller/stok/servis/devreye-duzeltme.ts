import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import type { DevreyeDuzeltKomutu, DevreyeHareketiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kisininRolleri } from '../../kisiler/disari.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { devreyeEmriKilitle, isEmriPlanBilgileri, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import type { KaynakAdayi } from '../devreye-alma-kurallar.ts';
import { devreyeGonderiminiKapat } from '../devreye-fisi.ts';
import { binde, bindenMetin, malzemeFisiNo } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { DEVREYE_STOK_DEGISTI, girdiAdaylari, istasyonKonumu, yerAdlari } from './devreye-alma.ts';
import { tersCevir } from './hareket.ts';
import { bakiyeDegistir, hareket, kilitliEksik, korumali, siraliKilitle } from './ortak.ts';
import { rezerveDegistir, rezerveyiAsmasin } from './uretim.ts';
import { yoldakiniKoru } from './yoldaki.ts';

// 4760 D4: devreye almanın yazdığı stok satırının düzeltmesi. Eski hareket geri alınır, yenisi aynı fişe yazılır; karara bağlanan adet değişmez.
export const DUZELTME_YALNIZ_YONETICI = 'Devreye alma fişini yalnız yönetici düzeltir.';
export const DUZELTME_YOK = 'Devreye alma satırı bulunamadı.';
export const DUZELTME_GERI_ALINMIS = 'Bu satır arada düzeltilmiş ya da geri alınmış; sayfayı yenileyin.';
export const DUZELTME_AYNI = 'Satırda değişen bir şey yok.';
export const DUZELTME_KAYNAK_YOK = 'Bu satırda yalnız miktar düzeltilir.';
export const DUZELTME_YER_GECERSIZ = 'Seçilen yerde bu malzemenin kullanılabilir stoğu yok; sayfayı yenileyin.';
export const duzeltmeCokFazla = (enCok: string, birim: string | null): string =>
  `Miktar devreye alırken onaylanan ${bindenMetin(binde(enCok))}${birim === null ? '' : ` ${birim}`} değerini aşamaz; eksik kalanı yeniden devreye alarak yazın.`;

type Satir = sorgular.DuzeltilecekHareket;
async function yoneticiDenetle(db: Db, kisiId: number): Promise<void> {
  if (!(await kisininRolleri(db, kisiId)).some((r) => r.yonetici)) throw yetkiYok(DUZELTME_YALNIZ_YONETICI);
}
async function satirOku(db: Db, id: number): Promise<Satir> {
  const h = await sorgular.duzeltilecekHareket(db, id);
  if (h === null) throw bulunamadi(DUZELTME_YOK);
  if (h.geriAlindi) throw cakisma(DUZELTME_GERI_ALINMIS);
  return h;
}
const kaynakSecilir = (h: Satir): boolean => h.fisTuru === 'devreye_sarf';

// Malzemenin alınabileceği yerler. Satırın kendi miktarı geri geleceği için kendi yerinde ona eklenir; yeri boşalmışsa da listede kalır.
async function yerler(db: Db, h: Satir, malzemeId: number): Promise<DevreyeHareketiCevabi['adaylar']> {
  const adim = h.isEmriId === null ? undefined : (await isEmriPlanBilgileri(db, [h.isEmriId])).get(h.isEmriId);
  const l: KaynakAdayi[] = await girdiAdaylari(db, { malzemeId, statuId: null, konumId: await istasyonKonumu(db, adim?.istasyonId ?? null), uretimEmriId: h.uretimEmriId, heryer: false });
  if (malzemeId === h.malzemeId) {
    const kendi = l.find((x) => x.konumId === h.konumId && x.partiId === h.partiId);
    if (kendi === undefined) l.unshift({ konumId: h.konumId, partiId: h.partiId, serbest: binde(h.miktar) });
    else kendi.serbest += binde(h.miktar);
  }
  return l.map(await yerAdlari(db, l));
}

// Satırın kendi malzemesi satır yazıldıktan, yerine seçilen malzeme devreye almadan sonra sayılmışsa stok düzeltmeden sonra sayımla uyuşmayabilir.
async function sonrakiSayim(db: Db, h: Satir, malzemeId: number): Promise<string | null> {
  const sayim = (await sorgular.malzemeSayimTarihleri(db, [malzemeId])).get(malzemeId)?.sonSayim ?? null;
  return sayim !== null && Date.parse(sayim) > Date.parse(malzemeId === h.malzemeId ? h.zaman : h.asilZaman) ? sayim : null;
}

export async function devreyeHareketi(db: Db, kisiId: number, id: number, malzemeId: number | null): Promise<DevreyeHareketiCevabi> {
  await yoneticiDenetle(db, kisiId);
  const h = await satirOku(db, id);
  const m = await malzemeOzeti(db, malzemeId ?? h.malzemeId);
  if (m === null) throw bulunamadi('Malzeme bulunamadı.');
  if (malzemeId !== null && malzemeId !== h.malzemeId && !kaynakSecilir(h)) throw dogrulama(DUZELTME_KAYNAK_YOK, 'malzemeId');
  return {
    id, fisNo: malzemeFisiNo({ id: h.fisId, tur: h.fisTuru }), yon: h.tur, malzemeId: malzemeId ?? h.malzemeId, malzemeKod: m.kod, malzemeAd: m.ad, birim: m.birim, miktar: bindenMetin(binde(h.miktar)),
    konumId: h.konumId, konum: h.konum, partiId: h.partiId, enCok: kaynakSecilir(h) ? null : bindenMetin(binde(h.asilMiktar)), kaynakSecilir: kaynakSecilir(h),
    sonSayim: await sonrakiSayim(db, h, malzemeId ?? h.malzemeId),
    adaylar: kaynakSecilir(h) ? await yerler(db, h, malzemeId ?? h.malzemeId) : [],
  };
}

export async function devreyeHareketiDuzelt(db: Db, kisiId: number, id: number, g: DevreyeDuzeltKomutu): Promise<{ hareketId: number }> {
  await yoneticiDenetle(db, kisiId);
  const okunan = await satirOku(db, id);
  if (g.kaynak !== null && !kaynakSecilir(okunan)) throw dogrulama(DUZELTME_KAYNAK_YOK, 'kaynak');
  // Devreye almanın yazımı ve geri alınmasıyla aynı kilit (stok, sonra emir): satır ve emrin durumu işlem bitene kadar değişmez.
  await devreyeEmriKilitle(db, okunan.uretimEmriId);
  await devreyeGonderiminiKapat(db, [okunan.fisId], false);
  const h = await satirOku(db, id);
  const yer = g.kaynak ?? { malzemeId: h.malzemeId, konumId: h.konumId, partiId: h.partiId };
  const [eski, yeni] = [binde(h.miktar), binde(g.miktar)];
  const ayniYer = yer.malzemeId === h.malzemeId && yer.konumId === h.konumId && yer.partiId === h.partiId;
  if (ayniYer && eski === yeni) throw dogrulama(DUZELTME_AYNI, 'miktar');
  if (!kaynakSecilir(h) && yeni > binde(h.asilMiktar)) throw dogrulama(duzeltmeCokFazla(h.asilMiktar, (await malzemeOzeti(db, h.malzemeId))?.birim ?? null), 'miktar');
  if (!ayniYer && !(await yerler(db, h, yer.malzemeId)).some((x) => x.konumId === yer.konumId && x.partiId === yer.partiId)) throw dogrulama(DUZELTME_YER_GECERSIZ, 'kaynak');
  // Kapanmış emrin ayrılanı çözülmüştür: düzeltme ona yeniden stok ayırmaz.
  const emir = await uretimEmriOzeti(db, h.uretimEmriId);
  const acik = emir !== null && !emir.arsiv && (ACIK_EMIR_DURUMLARI as readonly string[]).includes(emir.durum);
  await sorgular.akisAyarla(db, 'emir');
  const hareketId = await korumali(async () => {
    for (const m of [...new Set([h.malzemeId, yer.malzemeId])].sort((a, b) => a - b)) await sorgular.rezerveKilidi(db, m);
    await siraliKilitle(db, { malzemeId: h.malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId }, { malzemeId: yer.malzemeId, konumId: yer.konumId, partiId: yer.partiId, statuId: h.statuId });
    const cikis = h.tur === 'cikis';
    await yoldakiniKoru(db, [
      { malzemeId: h.malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId, kaliteDurumu: 'serbest', fark: cikis ? eski : -eski },
      { ...yer, statuId: h.statuId, kaliteDurumu: 'serbest', fark: cikis ? -yeni : yeni },
    ]);
    const geriAl = (): Promise<number> => tersCevir(db, kisiId, h.id, false, `Devreye alma düzeltmesi · ${malzemeFisiNo({ id: h.fisId, tur: h.fisTuru })}`);
    return cikis ? cikisDuzelt(db, { h, yer, miktar: g.miktar, kisiId, acik, geriAl }) : girisDuzelt(db, { h, miktar: g.miktar, kisiId, geriAl });
  });
  await sorgular.akisAyarla(db, '');
  await sorgular.devreyeDuzeltmesiYaz(db, { eskiHareketId: h.id, yeniHareketId: hareketId, asilHareketId: h.asilId, gerekce: g.gerekce, kisiId });
  return { hareketId };
}

async function cikisDuzelt(
  db: Db, g: { h: Satir; yer: { malzemeId: number; konumId: number; partiId: number | null }; miktar: string; kisiId: number; acik: boolean; geriAl: () => Promise<number> },
): Promise<number> {
  const { h, yer } = g;
  const miktar = binde(g.miktar);
  await g.geriAl();
  // Ayrılandan yalnız gerçekten düşen geri gelir.
  if (g.acik) await rezerveDegistir(db, { malzemeId: h.malzemeId, statuId: h.statuId, uretimEmriId: h.uretimEmriId, fark: binde(h.rezerve ?? '0') });
  await rezerveyiAsmasin(db, yer.malzemeId, h.statuId, h.uretimEmriId, miktar, { alinan: { konumId: yer.konumId, partiId: yer.partiId, kalite: 'serbest' } });
  const k = { ...yer, statuId: h.statuId, kaliteDurumu: 'serbest' as const };
  if (await kilitliEksik(db, k, miktar) > 0n) throw cakisma(DEVREYE_STOK_DEGISTI);
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'cikis', malzemeId: yer.malzemeId, miktar: g.miktar, kisiId: g.kisiId, partiId: yer.partiId, partiSecimi: yer.partiId === null ? null : 'kisi', kaynakKonumId: yer.konumId, kaynakStatuId: h.statuId,
    kaynakKaliteDurumu: 'serbest', cikisNedeni: h.cikisNedeni, uretimEmriId: h.uretimEmriId, isEmriId: h.isEmriId, aciklama: h.aciklama, devreye: { almaId: h.devreyeAlmaId, tur: h.fisTuru },
  }));
  await bakiyeDegistir(db, { ...k, fark: -miktar });
  await sorgular.devreyeRezerveDususuYaz(db, id, g.acik ? await sorgular.rezerveAzalt(db, { malzemeId: yer.malzemeId, statuId: h.statuId, uretimEmriId: h.uretimEmriId, miktar: g.miktar }) : '0');
  return id;
}

// Yenisi önce yazılır: parçanın bir kısmı kullanılmışsa da yalnız fark kadarının yerinde durması yeter.
async function girisDuzelt(db: Db, g: { h: Satir; miktar: string; kisiId: number; geriAl: () => Promise<number> }): Promise<number> {
  const { h } = g;
  const [eski, yeni] = [binde(h.miktar), binde(g.miktar)];
  const k = { malzemeId: h.malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId, kaliteDurumu: 'serbest' as const };
  if (yeni < eski) {
    if (await kilitliEksik(db, k, eski - yeni) > 0n) throw cakisma(DEVREYE_STOK_DEGISTI);
    await rezerveyiAsmasin(db, h.malzemeId, h.statuId, null, eski - yeni, { parti: h.partiId });
  }
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'giris', malzemeId: h.malzemeId, miktar: g.miktar, kisiId: g.kisiId, partiId: h.partiId, partiSecimi: 'giris', hedefKonumId: h.konumId, hedefStatuId: h.statuId, hedefKaliteDurumu: 'serbest',
    girisKaynagi: 'uretim', uretimEmriId: h.uretimEmriId, isEmriId: h.isEmriId, aciklama: h.aciklama, devreye: { almaId: h.devreyeAlmaId, tur: h.fisTuru },
  }));
  await bakiyeDegistir(db, { ...k, fark: yeni });
  await g.geriAl();
  return id;
}
