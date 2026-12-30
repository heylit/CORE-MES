import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { bolunmeAileleri, emirAdimlari, emrinBirlesmisKollari, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { sonrakiEk } from '../uretim-lotu-kurallar.ts';
import { cozumKapsaminda, hesapKapsaminda } from './adim-okumasi.ts';
import { eksiKapananYerMi, ilerleyinceEksiyiKapat, lotlaEksiyiKapat } from './eksi-kapat.ts';
import { cikar } from './hurda-takasi.ts';
import { siraliKilitle } from './ortak.ts';
import { partininSahibi } from './parti-sahibi.ts';
import { isPayiniDevret } from './pay.ts';
import { cikislariGeriAl, rezerveDegistir } from './rezerve.ts';
import { adimGirdiPayi, adimStatusu, degismeyenParca } from './uretim.ts';
import { lotaDevret, lotKilitle, lotPartisiSagla, lotuBol } from './uretim-lotu.ts';

type Girdi = { malzemeId: number; statuId: number | null };
interface Uye { id: number; birim: number[]; isEmriId: number | null; bekler: (g: Girdi) => boolean }
interface Fazla extends Girdi { uyeId: number; lotId: number; partiId: number; konumId: number; miktar: bigint }

const ayni = (a: Girdi, b: Girdi): boolean => a.malzemeId === b.malzemeId && a.statuId === b.statuId;
async function adiminGirdileri(db: Db, uretimEmriId: number, isEmriId: number): Promise<Girdi[]> {
  const gecen = await degismeyenParca(db, { uretimEmriId, isEmriId }, 1000n);
  return [...await adimGirdiPayi(db, uretimEmriId, isEmriId, 1) ?? [], ...(gecen === null ? [] : [gecen])].map(({ malzemeId, statuId }) => ({ malzemeId, statuId }));
}

// Partilerin kutusu karışmış, biri fazla biri eksik saymıştır: operasyonu sonuncusu da bitirince fazla sayanın eksisini kardeşin duran parçası
// kapatır. Daha erken kapanmaz: kardeş parçasını henüz sayacak olabilir. Bölünen işin kendisi de sayılır, geri dönen parti parçasını ona bırakır.
type Biten = { uretimEmriId: number; isEmriId: number; kisiId: number };
export const kardesEksisiniKapat = (db: Db, g: Biten): Promise<void> => cozumKapsaminda(db, () => bitenOperasyonuKapat(db, g));
async function bitenOperasyonuKapat(db: Db, g: Biten): Promise<void> {
  if (!await sorgular.emirLotAkisinda(db, g.uretimEmriId)) return;
  const aile = await bolunmeAileleri(db, [g.uretimEmriId], true);
  const ben = aile.find((x) => x.id === g.uretimEmriId);
  if (ben === undefined || aile.length < 2) return;
  const opNo = (await emirAdimlari(db, [g.uretimEmriId])).find((a) => a.isEmriId === g.isEmriId)?.opNo;
  if (opNo === undefined) return;
  await kendiEksisiniKapat(db, g.kisiId, [ben.id]);
  for (const kokId of [ben.id, ...(ben.ustId === null || ben.ayrildigiEmirId !== null ? [] : [ben.ustId])]) {
    const partiler = aile.filter((x) => x.ustId === kokId && x.ayrildigiEmirId === null).map((x) => x.id);
    if (partiler.length === 0) continue;
    // İki parti aynı anda bitirirse ikincisi birincinin bitişini görür; okuma kilitten sonradır.
    await islemKilidiAl(db, 'stok_kardes_kapanisi', kokId);
    const uyeler = await sonuncuysaUyeler(db, aile.filter((x) => x.id === kokId || partiler.includes(x.id)), opNo);
    if (uyeler !== null) await sonuncusuBitirdi(db, g.kisiId, uyeler, opNo);
  }
}
// Lotu iki istasyona bölünmüş işin saydığı parça öteki istasyonda duruyor yazar: operasyon bitmişse orada kalan, işin kendi eksisidir. Parça
// teslim alınınca, geri dönünce ve kol katılınca yeniden bakılır: eksi ya da parça o zaman işin olur.
export async function kendiEksisiniKapat(db: Db, kisiId: number, isler: readonly number[]): Promise<void> {
  const okunan = new Set<number>();
  for (const id of isler) {
    if (!await sorgular.emirLotAkisinda(db, id)) continue;
    const aile = await bolunmeAileleri(db, [id], true);
    for (const x of aile.length < 2 ? [] : aile.filter((y) => y.id === id || (y.ustId === id && y.ayrildigiEmirId === null))) {
      if (okunan.has(x.id)) continue;
      okunan.add(x.id);
      const malzemeler = await sorgular.emirlerinEksiMalzemeleri(db, [x.id, ...await emrinBirlesmisKollari(db, x.id)]);
      if (malzemeler.length === 0) continue;
      const { uye } = await uyesi(db, x, null);
      const girdiler: Girdi[] = [];
      for (const a of await emirAdimlari(db, [x.id])) if (a.durum === 'tamam') for (const g of await adiminGirdileri(db, x.id, a.isEmriId)) if (malzemeler.includes(g.malzemeId) && !girdiler.some((y) => ayni(y, g))) girdiler.push(g);
      for (const g of girdiler) for (const f of await fazlalar(db, [uye], g)) await lotlaEksiyiKapat(db, kisiId, { ...g, uretimEmriId: x.id, partiId: f.partiId, konumId: f.konumId });
    }
  }
}
// Kardeşin fazlası yolda olabilir, eksi de hurda kararıyla sonradan doğabilir: parça teslim alınınca, geri dönünce, kol katılınca ve hurdadan sonra
// işin ailesinde partilerinin hepsi bitmiş operasyonlara yeniden bakılır.
export const ailedeEksileriKapat = (db: Db, kisiId: number, isler: readonly number[]): Promise<void> => cozumKapsaminda(db, () => aileyiKapat(db, kisiId, isler));
async function aileyiKapat(db: Db, kisiId: number, isler: readonly number[]): Promise<void> {
  await kendiEksisiniKapat(db, kisiId, isler);
  const bakilan = new Set<number>();
  for (const id of isler) {
    if (!await sorgular.emirLotAkisinda(db, id)) continue;
    const aile = await bolunmeAileleri(db, [id], true);
    const ben = aile.find((x) => x.id === id);
    if (ben === undefined || aile.length < 2) continue;
    for (const kokId of [ben.id, ...(ben.ustId === null ? [] : [ben.ustId])]) {
      const isleri = aile.filter((x) => x.id === kokId || (x.ustId === kokId && x.ayrildigiEmirId === null));
      if (isleri.length < 2 || bakilan.has(kokId)) continue;
      bakilan.add(kokId);
      if ((await sorgular.emirlerinEksiMalzemeleri(db, aile.map((x) => x.id))).length === 0) continue;
      await islemKilidiAl(db, 'stok_kardes_kapanisi', kokId);
      for (const opNo of [...new Set((await emirAdimlari(db, isleri.map((x) => x.id))).filter((a) => a.durum === 'tamam').map((a) => a.opNo))].sort((a, b) => a - b)) {
        const uyeler = await sonuncuysaUyeler(db, isleri, opNo);
        if (uyeler !== null) await sonuncusuBitirdi(db, kisiId, uyeler, opNo);
      }
    }
  }
}
type AileIsi = { id: number; ustKayit: boolean; iptal: boolean };
// Partilere dağıtılan iş artık üretmez, operasyonları beklenmez.
const uyesi = (db: Db, is: AileIsi, opNo: number | null): Promise<{ uye: Uye; suruyor: boolean }> => hesapKapsaminda(db, () => uyeyiOku(db, is, opNo));
async function uyeyiOku(db: Db, { id, ustKayit, iptal }: AileIsi, opNo: number | null): Promise<{ uye: Uye; suruyor: boolean }> {
  const acik = ustKayit || iptal ? [] : (await emirAdimlari(db, [id])).filter((a) => a.durum !== 'iptal');
  const adim = acik.find((a) => a.opNo === opNo);
  const beklenen: Girdi[] = [];
  for (const a of acik) if (a.durum !== 'tamam') beklenen.push(...await adiminGirdileri(db, id, a.isEmriId));
  return {
    suruyor: adim !== undefined && adim.durum !== 'tamam',
    uye: { id, birim: [id, ...await emrinBirlesmisKollari(db, id)], isEmriId: adim?.isEmriId ?? null, bekler: (g) => beklenen.some((b) => ayni(b, g)) },
  };
}
// Operasyonu bitirmemiş üye varsa null.
async function sonuncuysaUyeler(db: Db, isler: readonly AileIsi[], opNo: number): Promise<Uye[] | null> {
  const uyeler: Uye[] = [];
  for (const x of isler) {
    const { uye, suruyor } = await uyesi(db, x, opNo);
    if (suruyor) return null;
    uyeler.push(uye);
  }
  return uyeler;
}

async function fazlalar(db: Db, uyeler: readonly Uye[], g: Girdi): Promise<Fazla[]> {
  const sonuc: Fazla[] = [];
  for (const u of uyeler) {
    if (u.bekler(g)) continue;
    for (const lotId of await sorgular.islerinAcikLotlari(db, u.birim)) for (const p of await sorgular.lotPartileri(db, lotId)) {
      if (p.malzemeId !== g.malzemeId) continue;
      for (const b of await sorgular.lotBakiyeleri(db, p.partiId)) {
        if (b.statuId !== g.statuId || b.kaliteDurumu !== 'serbest') continue;
        const miktar = binde(b.miktar) - binde(await sorgular.yoldaAyrilan(db, g.malzemeId, b.konumId, p.partiId, g.statuId, 'serbest'));
        if (miktar > 0n) sonuc.push({ ...g, uyeId: u.id, lotId, partiId: p.partiId, konumId: b.konumId, miktar });
      }
    }
  }
  return sonuc;
}

// Kardeşin parçasının gireceği lot: önce aynı lottan bölünen, sonra işin öteki lotları. Bizim ve müşterinin hammaddesi bir lotta toplanmaz
// (5459); sahibi uyan lot yoksa null.
async function girecegiLot(db: Db, k: Fazla, adaylar: readonly number[]): Promise<number | null> {
  if (k.statuId !== null) return adaylar[0]!;
  const sahibi = await partininSahibi(db, k.partiId);
  for (const id of adaylar) {
    const parti = (await sorgular.lotPartileri(db, id)).find((p) => p.malzemeId === k.malzemeId);
    if (parti === undefined || await partininSahibi(db, parti.partiId) === sahibi) return id;
  }
  return null;
}
async function bolunurMu(db: Db, lotId: number): Promise<boolean> {
  const kok = await sorgular.kokSayaclariKilitle(db, (await sorgular.lotunKoku(db, lotId)) ?? lotId);
  return kok !== null && sonrakiEk(kok, 'bolme').tamam;
}
async function eksileriKapat(db: Db, kisiId: number, uyeler: readonly Uye[]): Promise<void> {
  const girdiler: Girdi[] = [];
  for (const u of uyeler) if (u.isEmriId !== null) for (const g of await adiminGirdileri(db, u.id, u.isEmriId)) if (!girdiler.some((x) => ayni(x, g))) girdiler.push(g);
  for (const g of girdiler) {
    const eksiOku = async () => (await sorgular.emirlerinAcikEksileri(db, { emirler: uyeler.flatMap((u) => u.birim), ...g, teslimId: null })).map((e) => ({ ...e, kalan: binde(e.miktar) }));
    const ilk = await eksiOku();
    if (ilk.length === 0) continue;
    const oku = (): Promise<Fazla[]> => fazlalar(db, uyeler, g);
    const lotlar = [...(await oku()).map((f) => f.lotId), ...await sorgular.islerinAcikLotlari(db, uyeler.filter((u) => ilk.some((e) => u.birim.includes(e.uretimEmriId))).flatMap((u) => u.birim))];
    for (const id of [...new Set(lotlar)].sort((a, b) => a - b)) await lotKilitle(db, id);
    await siraliKilitle(db, ...(await oku()).map((f) => ({ malzemeId: f.malzemeId, konumId: f.konumId, partiId: f.partiId, statuId: f.statuId, kaliteDurumu: 'serbest' as const })));
    // Kilit beklenirken eksi de fazla da başka yoldan kapanmış olabilir.
    const kaynaklar = await oku(), eksiler = await eksiOku();
    for (const e of eksiler) {
      const sahibi = uyeler.find((u) => u.birim.includes(e.uretimEmriId))!;
      // Hurdaya çıkan parçanın eksisi, lotu olmayan hatalı kolun adındadır; parçayı ayrıldığı işin lotu taşır.
      const [kendisinin, biriminin] = [await sorgular.islerinAcikLotlari(db, [e.uretimEmriId]), await sorgular.islerinAcikLotlari(db, sahibi.birim)];
      const kendi = kendisinin.length > 0 ? kendisinin : biriminin;
      if (kendi.length === 0) continue;
      const ustleri = new Map((await sorgular.lotUstleri(db, [...kendi, ...kaynaklar.map((k) => k.lotId)])).map((x) => [x.alt, x.ust]));
      const hedefi = (lotId: number): number => kendi.find((id) => ustleri.get(id) === lotId || (ustleri.has(id) && ustleri.get(id) === ustleri.get(lotId))) ?? kendi[0]!;
      // İki tedarik lotunda önce aynı lottan bölünmüş kardeş: başka lotun parçası kaynak gösterilmez.
      const yakin = (k: Fazla): number => Number(!kendi.some((id) => ustleri.get(id) === k.lotId || (ustleri.has(id) && ustleri.get(id) === ustleri.get(k.lotId))));
      // Önce eksinin durduğu yerdeki fazla. Yola çıkıp geri dönen parça öteki istasyonda durur, eksisi sayıldığı istasyondadır.
      const uzak = (k: Fazla): number => Number(k.konumId !== e.konumId);
      for (const k of kaynaklar.filter((x) => x.uyeId !== sahibi.id).sort((a, b) => uzak(a) - uzak(b) || yakin(a) - yakin(b) || a.lotId - b.lotId)) {
        const miktar = k.miktar < e.kalan ? k.miktar : e.kalan;
        if (miktar <= 0n || (uzak(k) === 1 && !await eksiKapananYerMi(db, k.konumId))) continue;
        const onceki = hedefi(k.lotId), hedefLot = await girecegiLot(db, k, [onceki, ...kendi.filter((id) => id !== onceki)]);
        const h = (await sorgular.refakatPartisiBul(db, hedefLot ?? onceki))!;
        let hedefParti: number;
        if (hedefLot === null) {
          // Harf eki biten lot bölünmez: eksi açık kalır, bitiş durmaz.
          if (!await bolunurMu(db, k.lotId)) continue;
          const yeni = await lotuBol(db, kisiId, (await sorgular.refakatPartisiBul(db, k.lotId))!, { ...g, partiId: k.partiId, konumId: k.konumId, kalite: 'serbest', miktar }, h.uretimEmriId);
          kendi.push(yeni.id);
          ustleri.set(yeni.id, k.lotId);
          hedefParti = yeni.partiId;
        } else {
          const lot = { id: h.id, lotNo: h.uretimLotNo!, uretimEmriId: h.uretimEmriId, malzemeId: h.malzemeId };
          hedefParti = await lotPartisiSagla(db, kisiId, lot, g.malzemeId);
          const hareketId = await lotaDevret(db, kisiId, {
            malzemeId: g.malzemeId, konumId: k.konumId, kaynakParti: k.partiId, hedefParti, miktar: bindenMetin(miktar), uretimEmriId: lot.uretimEmriId,
            lotNo: lot.lotNo, statuId: g.statuId, kalite: 'serbest',
          });
          await sorgular.tuketimSoyuYaz(db, { ustId: k.lotId, altId: lot.id, miktar: bindenMetin(miktar), kisiId, hareketId });
        }
        await isPayiniDevret(db, { ...g, kaynakId: k.uyeId, hedefId: h.uretimEmriId, miktar, neden: 'kardes', kisiId });
        k.miktar -= miktar;
        e.kalan -= miktar;
        if (uzak(k) === 1) await lotlaEksiyiKapat(db, kisiId, { ...g, uretimEmriId: e.uretimEmriId, partiId: hedefParti, konumId: k.konumId });
      }
      await ilerleyinceEksiyiKapat(db, kisiId, e.uretimEmriId, g.malzemeId);
    }
  }
}

const beklenenHurdalar = async (db: Db, emirler: readonly number[]): Promise<sorgular.AileHurdasi[]> =>
  (await sorgular.ailedenHurdalar(db, emirler, false)).filter((h) => h.onayliEksi && h.partiId === null && h.aciklama.includes(sorgular.KARDESTEN_BEKLENEN));
// Partinin payını aşan hurdası kardeşin hammaddesinden olabilir mi: kardeş operasyonu sürdürüyor ya da elinde artan var. hamGeldi: işin
// hammaddesi istasyona girmeden saydığı yoktur; beklenen hurda varken okunan eksi onundur.
export const kardestenGelebilir = (db: Db, y: { uretimEmriId: number; isEmriId?: number | null; malzemeId: number }, hamGeldi: boolean): Promise<boolean> => cozumKapsaminda(db, async () => {
  if (y.isEmriId == null || !await sorgular.emirLotAkisinda(db, y.uretimEmriId)) return false;
  const aile = await bolunmeAileleri(db, [y.uretimEmriId], true), ben = aile.find((x) => x.id === y.uretimEmriId);
  const opNo = aile.length < 2 ? undefined : (await emirAdimlari(db, [y.uretimEmriId])).find((a) => a.isEmriId === y.isEmriId)?.opNo;
  if (ben === undefined || ben.ayrildigiEmirId !== null || opNo === undefined) return false;
  if (!hamGeldi && (await beklenenHurdalar(db, [ben.id])).length === 0) return false;
  for (const x of aile) {
    if (x.id === ben.id || x.ayrildigiEmirId !== null || (x.id !== ben.ustId && x.ustId !== ben.id && (ben.ustId === null || x.ustId !== ben.ustId))) continue;
    const { uye, suruyor } = await uyesi(db, x, opNo);
    if (suruyor || (await fazlalar(db, [uye], { malzemeId: y.malzemeId, statuId: null })).length > 0) return true;
  }
  return false;
});

async function sonuncusuBitirdi(db: Db, kisiId: number, uyeler: readonly Uye[], opNo: number): Promise<void> {
  await eksileriKapat(db, kisiId, uyeler);
  await artmayanHurdayiKendindenDus(db, kisiId, uyeler, opNo);
}
// Kardeşte artan çıkmadı: hurda, partinin sağlam sayılmış parçasındandır. Yoldaki hammadde alınınca yeniden bakılır.
async function artmayanHurdayiKendindenDus(db: Db, kisiId: number, uyeler: readonly Uye[], opNo: number): Promise<void> {
  const emirler = uyeler.flatMap((u) => u.birim), bekleyenler = await beklenenHurdalar(db, emirler);
  if (bekleyenler.length === 0) return;
  for (const h of bekleyenler) {
    let yolda = 0n;
    for (const uretimEmriId of emirler) yolda += binde((await sorgular.emrinGelecekHammaddesi(db, { malzemeId: h.malzemeId, konumId: h.konumId, uretimEmriId })).yolda);
    if (yolda > 0n) continue;
    const uye = uyeler.find((u) => u.birim.includes(h.uretimEmriId))!, malzemeNo = (await uretimEmriOzeti(db, h.uretimEmriId))?.malzemeNo ?? null;
    if ((await emirAdimlari(db, [h.uretimEmriId])).find((a) => a.isEmriId === h.isEmriId)?.opNo !== opNo) continue;
    const statuId = malzemeNo === null || adimStatusu === null ? null : await adimStatusu(db, { malzemeNo, opNo, uretimEmriId: h.uretimEmriId });
    if (statuId === null) continue;
    const g = { malzemeId: h.malzemeId, statuId }, oku = (): Promise<Fazla[]> => fazlalar(db, [{ ...uye, bekler: () => false }], g);
    await siraliKilitle(db, ...[h, ...await oku()].map((x) => ({ malzemeId: h.malzemeId, konumId: x.konumId, partiId: x.partiId, statuId: x.statuId, kaliteDurumu: 'serbest' as const })));
    const y = { uretimEmriId: h.uretimEmriId, isEmriId: h.isEmriId, kisiId, konumId: h.konumId, malzemeId: h.malzemeId, aciklama: h.aciklama.replace(sorgular.KARDESTEN_BEKLENEN, '') };
    let kalan = binde(h.miktar);
    const alinan: { f: Fazla; miktar: bigint }[] = [];
    for (const f of (await oku()).sort((a, b) => Number(a.konumId !== h.konumId) - Number(b.konumId !== h.konumId))) {
      const miktar = f.miktar < kalan ? f.miktar : kalan;
      if (miktar > 0n) alinan.push({ f, miktar });
      kalan -= miktar;
    }
    if (alinan.length === 0) continue;
    // Karşılanmayan eksi, beklenen hurda olarak kalır.
    await cikislariGeriAl(db, { ...y, aciklama: h.aciklama }, h.malzemeId, [h], binde(h.miktar) - kalan, 'fire');
    for (const { f, miktar } of alinan) {
      await cikar(db, y, { konumId: f.konumId, partiId: f.partiId, statuId, miktar });
      await rezerveDegistir(db, { ...g, uretimEmriId: h.uretimEmriId, fark: -miktar });
    }
  }
}
