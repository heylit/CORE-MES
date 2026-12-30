import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { acikFasonSaglami, adimaGiren, emirdenGiren, emrinFasonYolu, fasonOzeti, topluGirenOkumasi } from './is-emri-servis.ts';
import { gorunenIsEmirleri } from './gizli-adim.ts';
import { katilacakKollar } from './katilacak-kollar.ts';
import { adimOnculleri, adimTuketimi, bizdeMuayeneMi, fasonMu, grupla, kontrolAdimiMi } from './kurallar.ts';
import * as s from './sorgular.ts';
import { beklemedenBiter, donusKilitleri, katilacakBilgisi, toplamKilidi } from './toplam-kurallar.ts';
import { adimSayimKayitlari, smartesBagliAdimIdleri, type AdimSayimKaydi } from './sorgular/uretim-girisi/sorgular.ts';

// 4770: üretim girişi tablosunun emir ve adım okuması. Açık emirler ile bitmiş, kapanışı onaylanmamış emirler; üst kayıt gelmez (partileri
// kendi satırıdır). Sayılar komutların kullandığı hesaptandır (adimaGiren, adimTuketimi). Yetki denetlemez; çağıran uç denetler.

// Adımın önceki adıma bağı: 'ilk' emirden, 'onceki' hemen önceki adımdan beslenir; ötekilerde gelen tek adımın sağlamı değildir.
export type GirisBagi = 'ilk' | 'onceki' | 'bagimsiz' | 'dal' | 'carpan' | 'iptal';
export interface GirisAdimi {
  isEmriId: number; opNo: number; ad: string; durum: 'bekliyor' | 'calisiyor' | 'tamam';
  istasyonId: number | null; makineId: number | null; fason: boolean; fasonFirmaId: number | null; smartes: boolean; kontrol: boolean;
  bag: GirisBagi;
  // Bağımsız adımda null.
  gelen: number | null;
  // Sayımı ya da fason hareketi olmayan adımda null (sıfır uydurulmaz). ayrilan: karar bekleyen, emirde kalan hatalı ve reddedilen.
  giden: number | null; saglam: number | null; hurda: number | null; ayrilan: number | null;
  // Toplamı tablodan yazılamayan adımda neden.
  kilit: string | null;
  // Bu operasyonda katılacak açık kollar: adetleri ve ne bekledikleri; yoksa null.
  // planlama: aralarında planlamanın ayırdığı kol var; o katılmadan operasyon bitirilemez.
  katilacak: { adet: number; metin: string; planlama: boolean } | null;
}
export interface GirisEmri {
  id: number; emirNo: string; parcaNo: string; parcaAd: string; adet: number; smartes: boolean; kapanista: boolean; adimlar: GirisAdimi[];
}

type Adim = Awaited<ReturnType<typeof s.isEmirleriGetir>>[number];

export function adimBagi(hepsi: readonly Adim[], adim: Adim): GirisBagi {
  const once = hepsi.filter((i) => i.sira < adim.sira).at(-1);
  if (once !== undefined && adim.bagimlilik === 'bagimsiz') return 'bagimsiz';
  if ((adim.adetCarpani ?? 1) !== 1 || (once?.adetCarpani ?? 1) !== 1) return 'carpan';
  const onculler = adimOnculleri(hepsi, adim).map((o) => o.adim.id);
  if (once === undefined) return 'ilk';
  if (onculler.length !== 1 || onculler[0] !== once.id) return 'dal';
  return once.durum === 'iptal' ? 'iptal' : 'onceki';
}

// yalniz verilirse o emirler okunur (kayıttan önceki ve sonraki hâl).
export async function uretimGirisiEmirleri(db: Db, yalniz: readonly number[] | null = null): Promise<GirisEmri[]> {
  const kimlikler: number[] = [];
  if (yalniz === null) for (const durum of ACIK_EMIR_DURUMLARI) kimlikler.push(...(await s.emirleriGetir(db, durum, false)).map((e) => e.id));
  const kapanista = new Set(await s.kapanisiAcikEmirler(db));
  const emirler = (await s.ustEmirlerBul(db, yalniz === null ? [...new Set([...kimlikler, ...kapanista])] : [...yalniz])).filter((e) => !e.ustKayit && !e.arsiv);
  const hepsi = await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, emirler.map((e) => e.id)), (i) => i.uretimEmriId);
  const emrin = grupla(hepsi, (i) => i.uretimEmriId);
  const sayaclar = new Map((await s.adimSayaclariGetir(db, hepsi.map((i) => i.id))).map((x) => [x.isEmriId, x]));
  const hareketler = grupla(await s.fasonHareketleriGetir(db, hepsi.filter(fasonMu).map((i) => i.id)), (h) => h.isEmriId);
  const smartesli = emirler.filter((e) => e.acilisKaynagi === 'smartes').map((e) => e.id);
  const bagli = await smartesBagliAdimIdleri(db, smartesli);
  const okuma = topluGirenOkumasi(db, hepsi);
  // Bitmiş adımın sağlamı kapanış adedidir (sonraki adıma o girer), açığınki sayımdır; fasonda dönen, fason bitmeden de.
  const saglami = (i: Adim): number | null => {
    if (fasonMu(i)) return hareketler.has(i.id) ? fasonOzeti(hareketler.get(i.id)!).donenSaglam : null;
    return i.durum === 'tamam' ? i.saglamAdet : sayaclar.get(i.id)?.saglam ?? null;
  };
  const katilacaklar = await katilacakKollar(db, emirler.map((e) => e.id), okuma.altPartiler);
  const sonuc: GirisEmri[] = [];
  for (const e of emirler) {
    const kendi = emrin.get(e.id) ?? [];
    const ardilaGiren = (i: Adim): number => (i.durum === 'tamam' ? i.saglamAdet : fasonMu(i) ? acikFasonSaglami(e.kontrolModeli, kendi, i, hareketler.get(i.id) ?? []) : saglami(i)) ?? 0;
    const adimlar: GirisAdimi[] = [];
    for (const i of kendi) {
      if (i.durum === 'iptal') continue;
      const bag = adimBagi(kendi, i);
      const x = sayaclar.get(i.id);
      const kollar = i.durum === 'tamam' ? [] : katilacaklar.get(e.id)?.get(i.opNo) ?? [];
      const f = fasonMu(i) && hareketler.has(i.id) ? fasonOzeti(hareketler.get(i.id)!) : null;
      adimlar.push({
        isEmriId: i.id, opNo: i.opNo, ad: i.ad, durum: i.durum, istasyonId: i.istasyonId, makineId: i.makineId, fason: fasonMu(i), fasonFirmaId: i.fasonFirmaId,
        smartes: bagli.has(i.id), kontrol: kontrolAdimiMi(i), bag,
        gelen: bag === 'bagimsiz' ? null : (await adimaGiren(db, e.id, kendi, i, ardilaGiren, okuma)) ?? await emirdenGiren(db, e, kendi, i, okuma),
        giden: f?.gonderilen ?? null, saglam: saglami(i),
        hurda: fasonMu(i) ? f?.donenHurda ?? null : x?.hurda ?? null,
        kilit: toplamKilidi({
          fason: fasonMu(i), kontrol: kontrolAdimiMi(i), muayene: bizdeMuayeneMi(i), istasyonId: i.istasyonId, bag, kol: e.birlesmeOpNo !== null,
          bitmis: i.durum === 'tamam',
        }),
        katilacak: kollar.length === 0 ? null : { adet: kollar.reduce((n, k) => n + k.adet, 0), metin: katilacakBilgisi(kollar, e.emirNo), planlama: !beklemedenBiter(kollar) },
        ayrilan: fasonMu(i) || x === undefined ? null : adimTuketimi(x) - x.saglam - x.hurda + x.red,
      });
    }
    sonuc.push({
      id: e.id, emirNo: e.emirNo, parcaNo: e.parcaNo, parcaAd: e.parcaAd, adet: e.adet, smartes: e.smartesYonetiyor, kapanista: kapanista.has(e.id), adimlar,
    });
  }
  return sonuc.sort((a, b) => b.id - a.id);
}

// Verilen emirlerin fason adımlarında dönen ve hasarlı hücresinin kendi kilidi; yalnız ekrandaki sayfa için sorulur.
export async function donusHucresiKilitleri(db: Db, emirIdleri: readonly number[]): Promise<Map<number, ReturnType<typeof donusKilitleri>>> {
  const hepsi = grupla(await s.isEmirleriGetir(db, [...emirIdleri]), (i) => i.uretimEmriId);
  const sonuc = new Map<number, ReturnType<typeof donusKilitleri>>();
  for (const e of await s.ustEmirlerBul(db, [...emirIdleri])) {
    const adimlar = hepsi.get(e.id) ?? [];
    for (const i of adimlar.filter(fasonMu)) sonuc.set(i.id, donusKilitleri(await fasonunYolu(db, e.kontrolModeli, adimlar, i)));
  }
  return sonuc;
}
export const fasonunYolu = (db: Db, model: Parameters<typeof emrinFasonYolu>[1], hepsi: readonly Adim[], i: Adim): ReturnType<typeof emrinFasonYolu> =>
  emrinFasonYolu(db, model, hepsi, i, hepsi.filter((a) => a.sira > i.sira && a.tur === 'rota').sort((a, b) => a.sira - b.sira)[0]);

export interface GirisKayitlari {
  emirNo: string; opNo: number; ad: string; fasonFirmaId: number | null; sayimlar: AdimSayimKaydi[];
  fason: { id: number; kaynak: 'hareket' | 'aktarim'; yon: 'gidis' | 'donus'; adet: number; hurdaAdet: number | null; ters: boolean; kisiId: number; zaman: string; firmasiz: boolean }[];
}
export async function uretimGirisiKayitlari(db: Db, isEmriId: number): Promise<GirisKayitlari | null> {
  const i = await s.isEmriBul(db, isEmriId);
  const e = i === null ? null : await s.ustEmirBul(db, i.uretimEmriId);
  if (i === null || e === null) return null;
  return {
    emirNo: e.emirNo, opNo: i.opNo, ad: i.ad, fasonFirmaId: i.fasonFirmaId, sayimlar: await adimSayimKayitlari(db, i.id),
    fason: (await s.fasonHareketleriGetir(db, [i.id])).map((h) => ({
      id: h.id, kaynak: h.kaynak, yon: h.yon, adet: h.adet, hurdaAdet: h.hurdaAdet, ters: h.tersHareketId !== null, kisiId: h.kisiId, zaman: h.zaman, firmasiz: h.firmasiz,
    })),
  };
}
