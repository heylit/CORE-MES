import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import { kapsamdaMi } from '#cekirdek/kapsam.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { FasonTasimaCevabi, FasonTasiGovdesi, FasonTasiCevabi, KaliteDurumu, KonumAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { istasyonlar as tumIstasyonlar } from '../../istasyonlar/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { bolunmeAilesi, emriStoktanOnceKilitle, fasonGonderimleri, fasonIsEmirleri } from '../../uretim-emirleri/disari.ts';
import { adetMiktari, binde, bindenMetin, CIZILI_ALAN_DEGIL, FASON_ICIN_TASINDI, type OrtakPay, ortakPayiBol, tamAdetSayisi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { BakiyeHam } from '../sorgular.ts';
import { sevkiyatAlanlari } from './depo.ts';
import { fasonaGidenParcalar } from './dis-akis.ts';
import { fasonaAyrilanlar, type FasonPayi, fasonuKalkanlariOku } from './fason-korumasi.ts';
import { FASON_KALITELERI, fasonPartiEmirleri, fasonYariSatirlari } from './fason-payi.ts';
import { emirNoHaritasi } from './ortak.ts';
import { adimRotaYerleri, birakilanYerler } from './rota-yeri.ts';
import { kapsamOku, teslimOku } from './teslim.ts';
import { teslimGonder } from './uretim.ts';

// 5031: önceki adımı biten parça firmaya gitmeden sevkiyat alanında bekler. Depo ya da operatör aynı komutla taşır; ekranın kaynağı ile
// komutun aldığı satır aynı okumadandır. Taşıma teslim kaydıdır (bırakılır, yolda kalmaz) ve fason adımına bağlanır.
interface Durus { konumId: number; malzemeId: number; statuId: number | null; birim: string; dallar: number[]; lotlar: { partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }[] }
interface FasonIsi { isEmriId: number; uretimEmriId: number; malzemeNo: number; adet: number; emirNo: string; opNo: number; adim: string | null; firmaId: number | null }

async function fasonIsi(db: Db, isEmriId: number): Promise<FasonIsi> {
  const f = (await fasonIsEmirleri(db)).find((x) => x.isEmriId === isEmriId);
  if (f === undefined) throw bulunamadi('Bu iş fasonda beklemiyor; sayfayı yenileyin.');
  if (f.malzemeNo === null) throw dogrulama('Üretim emrinin malzemesi yok; parça stokta izlenmiyor.');
  return { ...f, malzemeNo: f.malzemeNo };
}
// Sevkiyat alanlarının ortak lotundaki (emri partisinden okunmayan) işlenmiş parça. Satırın sahipsiz kısmı da adımın payına girer, bölünen işte pay
// adede değil reçete ihtiyacına göre ayrılır. Burada aile birlikte okunur: her adım firmaya gitmemiş adedi kadarını alır, fazlası kimseye yazılmaz;
// yazılsaydı fasonu kalkmış parça geri alınacak görünmezdi.
type AlanLotu = Durus['lotlar'][number] & { konumId: number };
type OrtakParca = Pick<Awaited<ReturnType<typeof fasonaGidenParcalar>>[number], 'malzemeId' | 'statuId' | 'birim' | 'emirPartisi'>;
type AcikFason = Awaited<ReturnType<typeof fasonIsEmirleri>>[number];
export interface AlanPaylari { alanlar: readonly number[]; oku: (f: Pick<FasonIsi, 'isEmriId' | 'uretimEmriId'>, p: OrtakParca) => Promise<AlanLotu[]> }
export async function alanPaylari(db: Db): Promise<AlanPaylari> {
  const alanlar = (await sorgular.sevkiyatKonumlari(db)).map((a) => a.id);
  const okunan = new Map<string, AlanLotu[]>();
  let acik: Promise<AcikFason[]> | null = null;
  const anahtar = (isEmriId: number, p: OrtakParca): string => [isEmriId, p.malzemeId, p.statuId].join(':');
  const oku: AlanPaylari['oku'] = async (f, p) => {
    const hazir = okunan.get(anahtar(f.isEmriId, p));
    if (hazir !== undefined) return hazir;
    const uyeler = (await bolunmeAilesi(db, f.uretimEmriId)).map((e) => e.emirId);
    const adimlar: (AcikFason & { birim: string })[] = [];
    for (const k of (await (acik ??= fasonIsEmirleri(db))).filter((x) => uyeler.includes(x.uretimEmriId) && x.malzemeNo !== null)) {
      const parca = k.isEmriId === f.isEmriId ? p
        : (await fasonaGidenParcalar(db, k.uretimEmriId, k.malzemeNo!, k.isEmriId)).find((x) => !x.emirPartisi && x.malzemeId === p.malzemeId && x.statuId === p.statuId);
      if (parca !== undefined) adimlar.push({ ...k, birim: parca.birim });
    }
    adimlar.sort((a, b) => a.isEmriId - b.isEmriId);
    const gonderimler = await fasonGonderimleri(db, adimlar);
    const paylar: OrtakPay[] = [];
    for (const [adim, a] of adimlar.entries()) for (const konumId of alanlar) {
      for (const b of await fasonYariSatirlari(db, konumId, p, a, FASON_KALITELERI)) {
        paylar.push({ adim, konumId, partiId: b.partiId, kaliteDurumu: b.kaliteDurumu, serbest: binde(b.miktar) - binde(b.ayrilan), pay: binde(b.pay) });
      }
    }
    const gidecekler = adimlar.map((a) => {
      const g = gonderimler.get(a.isEmriId);
      return g === undefined || g.gonderilebilir <= g.gonderilen ? 0n : adetMiktari(BigInt(g.gonderilebilir - g.gonderilen) * 1000n, a.birim, 1, BigInt(g.gonderilen) * 1000n);
    });
    const bolunen = ortakPayiBol(paylar, gidecekler);
    for (const [i, a] of adimlar.entries()) okunan.set(anahtar(a.isEmriId, p), bolunen[i]!);
    return okunan.get(anahtar(f.isEmriId, p)) ?? [];
  };
  return { alanlar, oku };
}
// Adımın fasona gidecek parçası, durduğu yer başına: önceki adımın yeri, bırakıldığı yer, depo ve sevkiyat alanı.
export async function duruslar(db: Db, f: Pick<FasonIsi, 'isEmriId' | 'uretimEmriId' | 'malzemeNo'>, alan: AlanPaylari): Promise<Durus[]> {
  const adim = { uretimEmriId: f.uretimEmriId, isEmriId: f.isEmriId };
  const rota = (await adimRotaYerleri(db, [adim])).get(f.isEmriId);
  if (rota === undefined || rota.oncekiAdimlar.length === 0) return [];
  const sonuc: Durus[] = [];
  const ekle = (p: Omit<Durus, 'konumId' | 'lotlar'>, konumId: number, lot: Durus['lotlar'][number]): void => {
    if (lot.miktar <= 0n) return;
    const d = sonuc.find((x) => x.konumId === konumId && x.malzemeId === p.malzemeId && x.statuId === p.statuId);
    if (d === undefined) sonuc.push({ konumId, malzemeId: p.malzemeId, statuId: p.statuId, birim: p.birim, dallar: p.dallar, lotlar: [lot] });
    else d.lotlar.push(lot);
  };
  const partiler = await fasonPartiEmirleri(db, adim);
  const yerler = [...new Set([...rota.oncekiIstasyonKonumlari, ...await birakilanYerler(db, adim)])].filter((id) => !alan.alanlar.includes(id));
  for (const p of await fasonaGidenParcalar(db, f.uretimEmriId, f.malzemeNo, f.isEmriId)) {
    if (p.emirPartisi) {
      for (const b of await fasonaAyrilanlar(db, p.malzemeId, partiler)) {
        if (b.isEmriId === f.isEmriId && b.statuId === p.statuId) ekle(p, b.konumId, { partiId: b.partiId, kaliteDurumu: b.kaliteDurumu, miktar: b.pay });
      }
    } else {
      for (const { konumId, ...lot } of await alan.oku(adim, p)) ekle(p, konumId, lot);
      for (const konumId of yerler) {
        for (const b of await fasonYariSatirlari(db, konumId, p, adim, FASON_KALITELERI)) ekle(p, konumId, { partiId: b.partiId, kaliteDurumu: b.kaliteDurumu, miktar: binde(b.pay) });
      }
    }
  }
  return sonuc;
}
interface Kaynak extends Durus { kalan: number; hepsi: boolean }
// Taşınabilecek adet, üretilip firmaya gitmemiş adedin alanda olmayan kadarıdır; ortak satırda sahipsiz duran parça onu aşırmaz.
async function kaynaklariOku(db: Db, f: FasonIsi): Promise<{ kaynaklar: Kaynak[]; alanda: number }> {
  const sevkiyat = await sorgular.sevkiyatKonumlari(db);
  const alanlar = sevkiyat.filter((a) => a.alanId !== null).map((a) => a.id);
  const g = (await fasonGonderimleri(db, [f])).get(f.isEmriId);
  const gidecek = g === undefined ? 0 : Math.max(0, g.gonderilebilir - g.gonderilen);
  const adedi = (d: Durus): number => Number(tamAdetSayisi(d.lotlar.reduce((t, l) => t + l.miktar, 0n), d.birim, 1));
  const duran = await duruslar(db, f, await alanPaylari(db));
  const ayni = (a: Durus, b: Durus): boolean => a.malzemeId === b.malzemeId && a.statuId === b.statuId;
  const alandaki = (p: Durus): number => duran.filter((d) => alanlar.includes(d.konumId) && ayni(d, p)).reduce((t, d) => t + adedi(d), 0);
  const kaynaklar: Kaynak[] = [];
  for (const d of duran.filter((x) => !alanlar.includes(x.konumId))) {
    const bos = gidecek - alandaki(d) - kaynaklar.filter((k) => ayni(k, d)).reduce((t, k) => t + k.kalan, 0);
    const kalan = Math.min(adedi(d), bos);
    if (kalan > 0) kaynaklar.push({ ...d, kalan, hepsi: kalan === adedi(d) });
  }
  // Birleştirmede bir adet her daldan bir parçadır; alandaki adet en az gelen dalınkidir.
  const parcalar = duran.filter((d, i) => duran.findIndex((x) => ayni(x, d)) === i);
  return { kaynaklar, alanda: parcalar.length === 0 ? 0 : Math.min(gidecek, ...parcalar.map(alandaki)) };
}
export async function fasonTasimaOku(db: Db, k: Kullanici, isEmriId: number): Promise<FasonTasimaCevabi> {
  const f = await fasonIsi(db, isEmriId);
  const { kaynaklar, alanda } = await kaynaklariOku(db, f);
  const uclar = new Map((await sorgular.teslimUclari(db, kaynaklar.map((x) => x.konumId))).map((u) => [u.konumId, u]));
  const kapsam = await kapsamOku(db, k.id);
  const isMerkezi = new Map((await tumIstasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.isMerkeziId]));
  return {
    isEmriId, emirNo: f.emirNo, opNo: f.opNo, adim: f.adim, firmaAd: f.firmaId === null ? null : (await firmaAdlari(db, [f.firmaId])).get(f.firmaId) ?? null, alanda,
    kaynaklar: kaynaklar.map((x) => {
      const u = uclar.get(x.konumId)!;
      const alinir = u.istasyonId !== null ? kapsamdaMi(kapsam, isMerkezi.get(u.istasyonId) ?? null) : u.tur === 'ara_alan' || islemVarMi(k, 'stok.transfer');
      return { konumId: x.konumId, istasyonId: u.istasyonId, ad: `${u.ad ?? u.kod}${u.tur === 'sevkiyat' ? ' (haritada çizili değil)' : ''}`, malzemeId: x.malzemeId, statuId: x.statuId, dallar: x.dallar, kalan: x.kalan, alinir };
    }),
    alanlar: await sevkiyatAlanlari(db),
  };
}
// Çok lotlu taşımanın her lotu ayrı teslimdir; kimlik sırayla türetilir, yinelenen istek ilk lotundan tanınır.
export async function fasonuAlanaTasi(db: Db, k: Kullanici, isEmriId: number, g: FasonTasiGovdesi): Promise<FasonTasiCevabi> {
  const kimlik = (i: number): string => `${g.kaynakKimligi}:f${String(i + 1)}`;
  const yazilan = async (): Promise<FasonTasiCevabi | null> => {
    const teslimler: FasonTasiCevabi['teslimler'] = [];
    for (;;) {
      const t = await sorgular.teslimKaynaktan(db, `kisi:${k.id}:${kimlik(teslimler.length)}`.slice(0, 120));
      if (!t) break;
      teslimler.push((await teslimOku(db, t.id)).teslim);
    }
    return teslimler.length === 0 ? null : { teslimler };
  };
  const onceki = await yazilan();
  if (onceki !== null) return onceki;
  const f = await fasonIsi(db, isEmriId);
  const hedef = (await sorgular.sevkiyatKonumlari(db)).find((a) => a.id === Number(g.hedefKonumId));
  if (hedef === undefined) throw dogrulama('Sevkiyat alanı bulunamadı ya da kapalı.', 'hedefKonumId');
  if (hedef.alanId === null) throw dogrulama(CIZILI_ALAN_DEGIL, 'hedefKonumId');
  await emriStoktanOnceKilitle(db, f.uretimEmriId);
  await sorgular.parcaSatirlariniKilitle(db, (await fasonaGidenParcalar(db, f.uretimEmriId, f.malzemeNo, f.isEmriId)).map((p) => ({ malzemeId: p.malzemeId, statuId: p.statuId })), null);
  const beklerken = await yazilan();
  if (beklerken !== null) return beklerken;
  const kaynak = (await kaynaklariOku(db, await fasonIsi(db, isEmriId))).kaynaklar
    .find((x) => x.konumId === Number(g.kaynakKonumId) && x.malzemeId === Number(g.malzemeId) && x.statuId === (g.statuId === null ? null : Number(g.statuId)));
  if (kaynak === undefined) throw cakisma('Bu yerde fasona gidecek parça kalmadı; parça az önce taşınmış ya da gönderilmiş olabilir.');
  // İki kişinin aynı parçayı ayrı ayrı yazması miktardan anlaşılmaz; ekranın gördüğü adetle karşılaştırılır.
  if (kaynak.kalan !== g.gorulenKalan) throw cakisma(`Burada şimdi ${String(kaynak.kalan)} adet var, ekranınızda ${String(g.gorulenKalan)} yazıyordu. Adedi yeniden bakıp yazın.`);
  if (g.adet > kaynak.kalan) throw dogrulama(`Burada ${String(kaynak.kalan)} adet var; fazlası taşınamaz.`, 'adet');
  let kalan = kaynak.hepsi && g.adet === kaynak.kalan ? kaynak.lotlar.reduce((t, l) => t + l.miktar, 0n) : adetMiktari(BigInt(g.adet) * 1000n, kaynak.birim);
  const teslimler: FasonTasiCevabi['teslimler'] = [];
  for (const l of kaynak.lotlar) {
    const miktar = l.miktar < kalan ? l.miktar : kalan;
    if (miktar <= 0n) break;
    const c = await teslimGonder(db, k, {
      malzemeId: kaynak.malzemeId, miktar: bindenMetin(miktar), partiId: l.partiId, statuId: kaynak.statuId, kaliteDurumu: l.kaliteDurumu, kaynak: { konumId: kaynak.konumId },
      hedef: { konumId: Number(g.hedefKonumId) }, uretimEmriId: f.uretimEmriId, isEmriId, birak: true, kartOnayi: true, not: FASON_ICIN_TASINDI, kaynakKimligi: kimlik(teslimler.length),
    });
    teslimler.push(c.teslim, ...c.ekTeslimler ?? []);
    kalan -= miktar;
  }
  return { teslimler };
}

// Sevkiyat alanındaki satırların fasona gidecek kısmı: gönderimin orada bulacağı parça ve fasonu kalkmış, geri alınmayı bekleyen.
export async function alandakiFasonlar(db: Db, konumId: number, satirlar: readonly BakiyeHam[]): Promise<NonNullable<KonumAyrintiCevabi['fasonlar']>> {
  const emirleri = await sorgular.konumaGelenEmirler(db, konumId);
  const paylar: { bakiyeId: number; uretimEmriId: number; isEmriId: number | null; miktar: bigint }[] = [];
  const ekle = (b: Pick<FasonPayi, 'partiId' | 'statuId' | 'kaliteDurumu'> & { malzemeId: number }, p: { uretimEmriId: number; isEmriId: number | null; miktar: bigint }): void => {
    const s = satirlar.find((x) => x.malzemeId === b.malzemeId && x.partiId === b.partiId && x.statuId === b.statuId && x.kaliteDurumu === b.kaliteDurumu);
    if (s === undefined) return;
    const bos = binde(s.miktar) - paylar.filter((x) => x.bakiyeId === s.id).reduce((t, x) => t + x.miktar, 0n);
    const miktar = p.miktar < bos ? p.miktar : bos;
    if (miktar > 0n) paylar.push({ bakiyeId: s.id, uretimEmriId: p.uretimEmriId, isEmriId: p.isEmriId, miktar });
  };
  const fasonlar = await fasonIsEmirleri(db);
  const alan = await alanPaylari(db);
  for (const malzemeId of new Set(satirlar.map((s) => s.malzemeId))) {
    const gelen = emirleri.filter((e) => e.malzemeId === malzemeId).map((e) => e.uretimEmriId);
    for (const p of await fasonaAyrilanlar(db, malzemeId, gelen)) if (p.konumId === konumId) ekle(p, { uretimEmriId: p.uretimEmriId, isEmriId: p.isEmriId, miktar: p.pay });
    // Ortak satın alma lotundaki işlenmiş parça; emri partisinden okunmaz. 5415: iş alana geldikten sonra bölündüyse fason adımı kolundadır.
    const aile = new Set(gelen);
    for (const id of gelen) for (const e of await bolunmeAilesi(db, id)) aile.add(e.emirId);
    for (const f of fasonlar.filter((x) => aile.has(x.uretimEmriId) && x.malzemeNo !== null)) {
      for (const p of (await fasonaGidenParcalar(db, f.uretimEmriId, f.malzemeNo!, f.isEmriId)).filter((x) => !x.emirPartisi && x.malzemeId === malzemeId)) {
        for (const b of await alan.oku(f, p)) {
          if (b.konumId === konumId) ekle({ ...b, malzemeId, statuId: p.statuId }, { uretimEmriId: f.uretimEmriId, isEmriId: f.isEmriId, miktar: b.miktar });
        }
      }
    }
    const alandaGidecek = async (statuId: number | null, isler: readonly (typeof fasonlar)[number][]): Promise<bigint> => {
      let toplam = 0n;
      for (const f of isler) {
        for (const d of await duruslar(db, { ...f, malzemeNo: f.malzemeNo! }, alan)) {
          if (d.malzemeId === malzemeId && d.statuId === statuId && alan.alanlar.includes(d.konumId)) toplam += d.lotlar.reduce((t, l) => t + l.miktar, 0n);
        }
      }
      return toplam;
    };
    for (const t of await fasonuKalkanlariOku(db, malzemeId, [...aile], fasonlar, alandaGidecek)) {
      let kalan = t.miktar;
      for (const s of satirlar.filter((x) => x.malzemeId === malzemeId && x.statuId === t.statuId && x.uretimEmriId === null)) {
        const m = binde(s.miktar) < kalan ? binde(s.miktar) : kalan;
        ekle(s, { uretimEmriId: t.uretimEmriId, isEmriId: null, miktar: m });
        kalan -= m;
      }
    }
  }
  const nolar = await emirNoHaritasi(db, paylar.map((p) => p.uretimEmriId));
  const firmalar = await firmaAdlari(db, fasonlar.flatMap((f) => (f.firmaId === null ? [] : [f.firmaId])));
  return paylar.map((p) => {
    const f = fasonlar.find((x) => x.isEmriId === p.isEmriId);
    return {
      bakiyeId: p.bakiyeId, miktar: bindenMetin(p.miktar), emirNo: nolar.get(p.uretimEmriId) ?? null, opNo: f?.opNo ?? null, adim: f?.adim ?? null,
      firmaAd: f?.firmaId == null ? null : firmalar.get(f.firmaId) ?? null, kapali: p.isEmriId === null,
    };
  });
}
