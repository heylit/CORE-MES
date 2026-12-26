import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { rotaKontrollu } from '#paylasilan/fason-kontrol.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { emirAilesi } from './kol-emri.ts';
import { emirlerinIsEmriIdleri, emirlerinKatildigi, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, type DonenPayi, enKotuKalite, RAFA_HEDEF_TURLERI, sayilmamisDonen } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { FASON_KALITELERI } from './fason-payi.ts';
import { bakiyeDegistir, hareket, kilitliOlan, siraliKilitle } from './ortak.ts';
import { depoIstasyonlari } from './rafa.ts';
import { adimBilgileri, oncekiSayilan, statuCevir } from './uretim.ts';

// 3871 a, 5231: girdisiz rotada fasondan dönen parça zaten stoktadır; son adımın sayımı onu yeni ürün olarak yazmaz, yoksa stok iki kez sayılır.
// Kaç adedin yeni olmadığını yer değil toplam söyler: elle girilen ve dönen eksi sayılan (sayilmamis). Parça yolda ya da bulunamıyorsa da yeni
// giriş yazılmaz. Bulunan son istasyona alınır: önce istasyonda duran, sonra işin, sonra üst işin adıyla kabulde, depoda
// ve öteki istasyonlarda duran.
// onceki: son adımın bu sayımdan önceki sağlam, karar bekleyen ve red toplamı. emirler: iş ve ona katılmış kolları (4335).
export interface DonenSayimi {
  malzemeId: number; konumId: number; uretimEmriId: number; statuId: number | null; kalite: KaliteDurumu; aciklama: string; emirler: readonly number[]; onceki: bigint;
}
const enAz = (...x: bigint[]): bigint => x.reduce((a, b) => (b < a ? b : a));
const art = (x: bigint): bigint => (x > 0n ? x : 0n);
const anahtari = (x: { konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu }): string =>
  `${String(x.konumId)}|${String(x.partiId)}|${String(x.statuId)}|${x.kaliteDurumu}`;

// Kolların payı birbirinin sayımına bağlıdır: ailenin son adım sayımları sıraya girer. Üst iş satırını kollar paylaşımlı tuttuğundan o satır
// yükseltilmez (iki kol birbirini kilitler); bakiyeler okunmadan önce alınır.
export async function donenAilesiniKilitle(db: Db, emirler: readonly number[]): Promise<void> {
  await islemKilidiAl(db, 'stok.donen-parca', Math.min(...emirler, ...(await emirAilesi(db, emirler)).uyeler));
}
// Ailenin sayılmamış dönen parçasından işe düşen; iş fasondan dönmüş ürünle yürümüyorsa null (eski kural).
async function sayilmamis(db: Db, d: DonenSayimi): Promise<bigint | null> {
  const aile = await emirAilesi(db, d.emirler);
  const uyeler = [...new Set([...d.emirler, ...aile.uyeler])];
  const akis = await sorgular.donenAkislari(db, d.malzemeId, uyeler);
  if (!akis.some((x) => x.dondu) || !akis.some((x) => binde(x.girilen) > 0n)) return null;
  const adimlar = await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, uyeler)).values()].flat());
  const katildigi = await emirlerinKatildigi(db, uyeler);
  const paylar: DonenPayi[] = [];
  for (const id of uyeler) {
    const son = [...adimlar].find(([, b]) => b.uretimEmriId === id && b.sonAdim && !b.zincirDisi)?.[0];
    const x = akis.find((y) => y.uretimEmriId === id);
    const saglam = id === d.uretimEmriId ? d.onceki : son === undefined ? 0n : await oncekiSayilan(db, id, son, 'saglam', 0n);
    const hurda = son === undefined ? 0n : await oncekiSayilan(db, id, son, 'hurda', 0n);
    paylar.push({
      id, ustleri: aile.ustleri(id), katildigi: katildigi.get(id)?.emirId ?? null, eldeki: binde(x?.eldeki ?? '0'), usttenAlinan: binde(x?.usttenAlinan ?? '0'),
      sayilan: art(saglam + hurda - binde(await sorgular.sayimGirisleri(db, d.malzemeId, [id]))),
    });
  }
  return sayilmamisDonen(d.uretimEmriId, paylar);
}
// Hareketi yazılmadan, istasyonda durduğu yerde sayılmış parça: sayılan toplamdan yeni girişler ve başka yerden alınanlar çıkınca kalan.
async function yerindeSayilan(db: Db, d: DonenSayimi): Promise<bigint> {
  const alinan = (await sorgular.alinmisDonenler(db, d.malzemeId, d.emirler)).reduce((t, x) => t + binde(x.miktar), 0n);
  return art(d.onceki - alinan - binde(await sorgular.sayimGirisleri(db, d.malzemeId, d.emirler)));
}
// Parçanın lotu işin ya da (bölünen işte) üst işlerinindir.
const lotlari = (soy: readonly number[]) => (b: { partiEmriId: number | null }): boolean => b.partiEmriId !== null && soy.includes(b.partiEmriId);

// Alınan döner. cevrilen: bu sayımın istasyonda başka statüden çevirdiği kadarı.
export async function donenParcayiAl(db: Db, kisiId: number, d: DonenSayimi, giris: bigint, cevrilen: bigint): Promise<bigint> {
  const duran = await sayilmamis(db, d);
  const miktar = duran === null ? giris : enAz(giris, art(duran - cevrilen));
  let kalan = miktar;
  const ustler = (await emirAilesi(db, d.emirler)).ustleri(d.uretimEmriId);
  const soy = duran === null ? d.emirler : [...d.emirler, ...ustler];
  const gelenler = await sorgular.istasyonaGelenler(db, d.malzemeId, d.konumId, d.emirler);
  let istasyondaki = duran === null ? 0n : art(gelenler.reduce((t, g) => t + binde(g.gelen), 0n) - await yerindeSayilan(db, d) - cevrilen);
  if (istasyondaki > 0n) {
    const emrinki = new Map((await sorgular.emrinKonumdakiNeti(db, d.emirler, [], d.konumId, d.malzemeId, d.statuId)).map((n) => [`${String(n.partiId)}|${n.kaliteDurumu}`, binde(n.miktar)]));
    for (const b of (await sorgular.konumdakiParcaBakiyeleri(db, d.konumId, d.malzemeId, d.statuId, FASON_KALITELERI)).filter(lotlari(soy))) {
      const al = enAz(kalan, istasyondaki, binde(b.miktar) - binde(b.ayrilan), emrinki.get(`${String(b.partiId)}|${b.kaliteDurumu}`) ?? 0n);
      if (al <= 0n) continue;
      const hedefKalite = enKotuKalite(d.kalite, b.kaliteDurumu);
      if (hedefKalite !== b.kaliteDurumu) {
        await statuCevir(db, kisiId, { ...d, partiId: b.partiId!, kaynakStatuId: d.statuId, hedefStatuId: d.statuId, kaynakKalite: b.kaliteDurumu, hedefKalite, miktar: al });
      }
      kalan -= al;
      istasyondaki -= al;
    }
  }
  const aciklama = `${d.aciklama}${sorgular.DONEN_ALINDI}`;
  const istasyonaAl = async (b: { konumId: number; partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }, sinir: bigint): Promise<void> => {
    if (sinir <= 0n) return;
    const anahtar = { malzemeId: d.malzemeId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu };
    await siraliKilitle(db, { ...anahtar, konumId: b.konumId }, { ...anahtar, konumId: d.konumId });
    const alinan = await kilitliOlan(db, { ...anahtar, konumId: b.konumId }, b.miktar, sinir);
    if (alinan <= 0n) return;
    await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: d.malzemeId, miktar: bindenMetin(alinan), kisiId, partiId: b.partiId, partiSecimi: 'kisi', kaynakKonumId: b.konumId, hedefKonumId: d.konumId,
      kaynakStatuId: b.statuId, hedefStatuId: b.statuId, kaynakKaliteDurumu: b.kaliteDurumu, hedefKaliteDurumu: b.kaliteDurumu, uretimEmriId: d.uretimEmriId, aciklama,
    }));
    await bakiyeDegistir(db, { ...anahtar, konumId: b.konumId, fark: -alinan });
    await bakiyeDegistir(db, { ...anahtar, konumId: d.konumId, fark: alinan, ilkGiris: new Date().toISOString() });
    const hedefKalite = enKotuKalite(d.kalite, b.kaliteDurumu);
    if (b.statuId !== d.statuId || hedefKalite !== b.kaliteDurumu) {
      await statuCevir(db, kisiId, { ...d, aciklama, partiId: b.partiId, kaynakStatuId: b.statuId, hedefStatuId: d.statuId, kaynakKalite: b.kaliteDurumu, hedefKalite, miktar: alinan });
    }
    kalan -= alinan;
  };
  // 3888 a: yalnız GKK'nın kabule bıraktığı fason dönüşü alınır (anahtar başına, alınmış olan düşülür); kabuldeki başka parça kalır.
  // 4298 (D4 h, Risk k2): 'rota' emirde dönüş GKK'sız da kabule girer; alınabilir, emrin kabule net girişidir (giren eksi çıkan, son adımın
  // aldığı ve geri taşıdığı dahil). Kol kendi adıyla getirdiğini, yetmezse üst işin adıyla duranı alır; kardeş partininkine dokunmaz.
  const rota = rotaKontrollu((await uretimEmriOzeti(db, d.uretimEmriId))?.kontrolModeli);
  const kabuldenAl = async (adiyla: readonly number[]): Promise<void> => {
    const alinabilir = new Map((await (rota ? sorgular.emrinKabuldekiNeti : sorgular.alinabilirDonenler)(db, d.malzemeId, adiyla)).map((x) => [anahtari(x), binde(x.miktar)]));
    for (const b of await sorgular.kabuldekiEmirBakiyeleri(db, d.malzemeId, soy)) {
      await istasyonaAl(b, enAz(kalan, binde(b.miktar) - binde(b.ayrilan), alinabilir.get(anahtari(b)) ?? 0n));
    }
  };
  if (duran === null) {
    await kabuldenAl(d.emirler);
    return miktar - kalan;
  }
  // Rafa kaldırılmış ya da başka istasyona alınmış dönüş. Bu istasyondan oraya giden, sayılıp bitmiş parçadır; bir daha alınmaz.
  const yerler = { turler: [...RAFA_HEDEF_TURLERI, 'istasyon' as const], istasyonlar: await depoIstasyonlari(db), konumlar: [] };
  const biten = new Map(gelenler.map((g) => [g.konumId, enAz(binde(g.giden), d.onceki)]));
  for (const adiyla of [d.emirler, ...ustler.map((u) => [u])]) {
    if (kalan === 0n) return miktar;
    await kabuldenAl(adiyla);
    for (const emirId of adiyla) for (const kalite of FASON_KALITELERI) {
      if (kalan === 0n) return miktar;
      for (const b of await sorgular.emrinDepodakiPaylari(db, d.malzemeId, null, emirId, yerler, kalite)) {
        if (b.partiId === null || b.konumId === d.konumId) continue;
        const bitmis = d.emirler.includes(emirId) ? biten.get(b.konumId) ?? 0n : 0n;
        await istasyonaAl({ ...b, partiId: b.partiId, statuId: null }, enAz(kalan, binde(b.miktar) - binde(b.ayrilan), art(binde(b.pay) - bitmis)));
      }
    }
  }
  return miktar;
}

// 3888 a: son adım sayımı geri alınınca (eksi fark) başka yerden alınan fason dönüşü önce alındığı yere geri taşınır: istasyonda adımın statüsü ve
// sayımın kalitesiyle duran parça alındığı statü ve kaliteye döner, sonra taşınır. Yalnız istasyonda kalan (teslim edilmemiş) taşınır. Yerinde
// sayılmış parça yerinde kalır (5231). Yeni girişe düşen kısım önce, sayımın eski geri alma yoluyla düşer; burada geri alınan döner.
export async function donenParcayiGeriTasi(db: Db, kisiId: number, d: DonenSayimi, azalan: bigint): Promise<{ geri: bigint; havuzda: boolean }> {
  const havuzda = await sayilmamis(db, d) !== null;
  const miktar = havuzda ? art(azalan - binde(await sorgular.sayimGirisleri(db, d.malzemeId, d.emirler))) : azalan;
  let kalan = miktar;
  const yerinde = await yerindeSayilan(db, d);
  const aciklama = `${d.aciklama}${sorgular.DONEN_GERI}`;
  const istasyonda = async (kalite: KaliteDurumu) => sorgular.konumdakiParcaBakiyeleri(db, d.konumId, d.malzemeId, d.statuId, [kalite]);
  for (const a of await sorgular.alinmisDonenler(db, d.malzemeId, d.emirler)) {
    if (kalan === 0n) break;
    const istasyonKalitesi = enKotuKalite(d.kalite, a.kaliteDurumu);
    const yerde = (await istasyonda(istasyonKalitesi)).filter((b) => b.partiId === a.partiId).reduce((t, b) => t + binde(b.miktar) - binde(b.ayrilan), 0n);
    const tasinacak = enAz(binde(a.miktar), kalan, yerde);
    if (tasinacak <= 0n) continue;
    if (d.statuId !== a.statuId || istasyonKalitesi !== a.kaliteDurumu) {
      await statuCevir(db, kisiId, { ...d, aciklama, partiId: a.partiId, kaynakStatuId: d.statuId, hedefStatuId: a.statuId, kaynakKalite: istasyonKalitesi, hedefKalite: a.kaliteDurumu, miktar: tasinacak });
    }
    const anahtar = { malzemeId: d.malzemeId, partiId: a.partiId, statuId: a.statuId, kaliteDurumu: a.kaliteDurumu };
    await siraliKilitle(db, { ...anahtar, konumId: d.konumId }, { ...anahtar, konumId: a.konumId });
    await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: d.malzemeId, miktar: bindenMetin(tasinacak), kisiId, partiId: a.partiId, partiSecimi: 'kisi', kaynakKonumId: d.konumId, hedefKonumId: a.konumId,
      kaynakStatuId: a.statuId, hedefStatuId: a.statuId, kaynakKaliteDurumu: a.kaliteDurumu, hedefKaliteDurumu: a.kaliteDurumu, uretimEmriId: d.uretimEmriId, aciklama,
    }));
    await bakiyeDegistir(db, { ...anahtar, konumId: d.konumId, fark: -tasinacak });
    await bakiyeDegistir(db, { ...anahtar, konumId: a.konumId, fark: tasinacak, ilkGiris: new Date().toISOString() });
    kalan -= tasinacak;
  }
  const tasinan = { geri: miktar - kalan, havuzda };
  if (!havuzda) return tasinan;
  // Statüsü istasyonda çevrilen eski yoldan döner; yerinde sayılan yalnız ondan sonra kalandır.
  const cevrilen = (await sorgular.netStatuDonusumleri(db, d.konumId, d.malzemeId, d.emirler, d.statuId)).reduce((t, x) => t + binde(x.miktar), 0n);
  const yerindeki = art(kalan - cevrilen);
  if (yerindeki === 0n || yerindeki > yerinde) return tasinan;
  const { ustleri } = await emirAilesi(db, d.emirler);
  const satirlar = (await istasyonda(d.kalite)).filter(lotlari([...d.emirler, ...ustleri(d.uretimEmriId)]));
  const duran = satirlar.reduce((t, b) => t + binde(b.miktar) - binde(b.ayrilan), 0n);
  // İstasyondan çıkmış bitmiş parça geri alınamaz; istasyona henüz gelmemiş (yoldaki) parçanın sayımı geri alınır.
  const giden = (await sorgular.istasyonaGelenler(db, d.malzemeId, d.konumId, d.emirler)).reduce((t, x) => t + binde(x.giden), 0n);
  if (duran < yerindeki && giden > 0n) return tasinan;
  let cevrilecek = d.kalite === 'serbest' ? 0n : yerindeki;
  for (const b of satirlar) {
    const m = enAz(cevrilecek, binde(b.miktar) - binde(b.ayrilan));
    if (m <= 0n) continue;
    await statuCevir(db, kisiId, { ...d, aciklama, partiId: b.partiId!, kaynakStatuId: d.statuId, hedefStatuId: d.statuId, kaynakKalite: d.kalite, hedefKalite: 'serbest', miktar: m });
    cevrilecek -= m;
  }
  return { geri: miktar - kalan + yerindeki, havuzda };
}
