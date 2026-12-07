import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { UretimAkisiCevabi, UretimAkisiSatiri, UretimAkisiSorgusu, UretimAkisiYerleriCevabi, UretimAkisiYerleriSorgusu } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { URETIM_AKISI_ARALIK_SAATI, URETIM_AKISI_KAYNAK_SINIRI, URETIM_AKISI_SAYFA_BOYU } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { durusNedenleriniListele, hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { istasyonAdlari, makineler } from '../istasyonlar/disari.ts';
import { uretimAkisiKaliteKayitlari } from '../kalite-merkezi/disari.ts';
import type { KaliteAkisSatiri } from '../kalite-merkezi/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { KAYNAK_DEGISTI_ILETISI, uretimAkisiHareketleri } from '../smartes/disari.ts';
import type { SmartesAkisSatiri } from '../smartes/disari.ts';
import {
  adimGirdisi, adimNeredenYerleri, adimRotaYerleri, adimYerOzetleri, akisGonderilecek, akisHedefKonumlari, akisKonumlariOku, istasyonKonumuOku, stokAkisKayitlari,
} from '../stok/disari.ts';
import type { StokAkisSatiri } from '../stok/disari.ts';
import { adimSaglamlari, emirAdimlari, isEmriOzeti, isEmriOzetleri, KAPANIS_OKUMA_ISLEMLERI, SMARTES_URETIMI, uretimAkisiAsamaKayitlari, uretimAkisiEmirleri, uretimAkisiKayitlari } from '../uretim-emirleri/disari.ts';
import type { AkisKaynakSatiri, AsamaKaynakSatiri } from '../uretim-emirleri/disari.ts';
import { adimYerleri, akisiSuz, akisSatiri, asamaAkisSatiri, konumYeri, smartesAkisSatiri, stokAkisSatiri, yansimaAkisSatiri } from './uretim-akisi-kurallar.ts';
import type { AdliKimlik } from './uretim-akisi-kurallar.ts';
import * as sorgular from './sorgular.ts';

const SAAT = 3_600_000;
const ILETILER = { smartes: SMARTES_URETIMI, terminal: KAYNAK_DEGISTI_ILETISI };
const tekil = (d: readonly (number | null)[]): number[] => [...new Set(d.filter((x): x is number => x !== null))];
const adli = (adlar: ReadonlyMap<number, string>, id: number | null, yedek: string): AdliKimlik | null =>
  (id === null ? null : { id, ad: adlar.get(id) ?? `${yedek} ${String(id)}` });

// 4248 G4: terminal yansımaları Arkon'dadır; Arkon akışla aynı kattadır (ADR 0006), okuyucuyu kablolama.ts kaydeder. Arkon'un kapsam
// ve gizli tür süzgeci okuyucunun içindedir; yetkiyi (arkon.yansima-oku) akış denetler.
export interface UretimAkisiYansimasi {
  id: number; tur: string; sonuc: 'bekliyor' | 'reddedildi' | 'eslenemedi' | 'hatali'; neden: string | null;
  emirId: number | null; emirNo: string | null; istasyonId: number | null; istasyonKodu: string | null; makineKodu: string | null;
  kisiId: number; zaman: string;
}
export type UretimAkisiYansimaOkuyucusu = (db: Db, kullanici: Kullanici, bas: string, sinir: number) => Promise<UretimAkisiYansimasi[]>;
let yansimaOkuyucusu: UretimAkisiYansimaOkuyucusu | null = null;
export function uretimAkisiYansimaOkuyucusuKaydet(o: UretimAkisiYansimaOkuyucusu | null): void { yansimaOkuyucusu = o; }
function yansimalariOku(db: Db, kullanici: Kullanici, bas: string, sinir: number): Promise<UretimAkisiYansimasi[]> {
  // Bağsız süreçte satırları sessizce düşürmek yetkili kişiye eksik akış gösterirdi.
  if (yansimaOkuyucusu === null) throw new Error('Üretim akışı: terminal yansıması okuyucusu kablolanmadı');
  return yansimaOkuyucusu(db, kullanici, bas, sinir);
}

// 4218 dilim 1: pencere içindeki satırlar bir kez okunur, adlandırılır, süzülür ve sayfalanır (kaynak başına en çok
// URETIM_AKISI_KAYNAK_SINIRI satır; aşan pencerede en yeniler, cevap `kesildi` der). Yetki uçtadır; veri kapsamı son olaylarla aynıdır.
// 4248 G1: kapanış defteri (onay, ret, muafiyet gerekçesi) kapanışı okuyamayan kişiye gelmez; aşama sayısına da girmez.
// 4248 G3: ilk parça ve numune satırları Kalite Merkezi'ni okuyamayan kişiye gelmez (numune ekranlarıyla aynı yetki); hatalı parça
// satırları hatalı parça listesiyle aynı yetkidedir (akışı okuyan görür).
// 4248 G4: CORE'a yazılamayan terminal kayıtları yalnız TMI yansımalarını okuyabilene (arkon.yansima-oku), o ekranın kapsamı ve gizli
// türleriyle; yetkisizde kaynak okunmaz, sayılara girmez. SmartES hareketleri (kullanıcı adı taşır) yalnız SmartES sayfasını görene.
export async function uretimAkisi(
  db: Db, sorgu: UretimAkisiSorgusu, kullanici: Kullanici, sinir = URETIM_AKISI_KAYNAK_SINIRI,
): Promise<UretimAkisiCevabi> {
  const simdi = Date.parse(await sorgular.simdi(db));
  const bas = new Date(simdi - URETIM_AKISI_ARALIK_SAATI[sorgu.aralik] * SAAT).toISOString();
  const kaynaklar = await uretimAkisiKayitlari(db, bas, sinir);
  const stoklar = await stokAkisKayitlari(db, bas, sinir);
  const kapanisOkur = KAPANIS_OKUMA_ISLEMLERI.some((i) => islemVarMi(kullanici, i));
  const asamaKayitlari = await uretimAkisiAsamaKayitlari(db, bas, sinir);
  const asamalar = kapanisOkur ? asamaKayitlari : asamaKayitlari.filter((k) => !k.tur.startsWith('kapanis_'));
  const kaliteKayitlari = islemVarMi(kullanici, 'kalite-merkezi.oku') ? await uretimAkisiKaliteKayitlari(db, bas, sinir) : [];
  const yansimalar = islemVarMi(kullanici, 'arkon.yansima-oku') ? await yansimalariOku(db, kullanici, bas, sinir) : [];
  const hareketler = islemVarMi(kullanici, 'sayfa.smartes') ? await uretimAkisiHareketleri(db, bas, sinir) : [];
  const kisiler = await kisiAdlari(db, tekil([
    ...kaynaklar.map((k) => k.kisiId), ...stoklar.map((k) => k.kisiId), ...asamalar.map((k) => k.kisiId), ...kaliteKayitlari.map((k) => k.kisiId),
    ...yansimalar.map((k) => k.kisiId), ...hareketler.map((k) => k.kisiId),
  ]));
  const istasyonlar = await istasyonAdlari(db, tekil([
    ...kaynaklar.map((k) => k.istasyonId), ...stoklar.flatMap((k) => [k.istasyonId, k.kaynakIstasyonId]), ...asamalar.map((k) => k.istasyonId),
  ]));
  const tumMakineler = kaynaklar.some((k) => k.makineId !== null) || yansimalar.some((k) => k.makineKodu !== null)
    || hareketler.some((k) => k.makineKodu !== null)
    ? await makineler(db, { pasiflerDahil: true }) : [];
  const makineAdlari = new Map(tumMakineler.map((m) => [m.id, m.ad]));
  const durusNedenleri = kaynaklar.some((k) => k.durusNedeniId !== null)
    ? new Map((await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]))
    : new Map<number, string>();
  const hurdaNedenleri = kaynaklar.some((k) => k.hurdaNedeniId !== null) || asamalar.some((k) => k.hurdaNedeniId !== null)
    ? new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]))
    : new Map<number, string>();
  const nedenAdi = (k: AkisKaynakSatiri): string | null =>
    (k.durusNedeniId !== null ? durusNedenleri.get(k.durusNedeniId) ?? null : k.hurdaNedeniId !== null ? hurdaNedenleri.get(k.hurdaNedeniId) ?? null : null);
  const satirlar = kaynaklar.map((k) => akisSatiri({
    id: k.id, tur: k.tur, zaman: k.zaman,
    emir: k.emirId === null || k.emirNo === null ? null : { id: k.emirId, no: k.emirNo },
    parca: k.parcaNo === null || k.parcaAd === null ? null : { no: k.parcaNo, ad: k.parcaAd },
    adim: k.isEmriId === null || k.opNo === null || k.isEmriAd === null ? null : { id: k.isEmriId, opNo: k.opNo, ad: k.isEmriAd },
    makine: adli(makineAdlari, k.makineId, 'Makine'),
    istasyon: adli(istasyonlar, k.istasyonId, 'İstasyon'),
    ureten: adli(kisiler, k.kisiId, 'Kişi'),
    adet: k.adet, kaynak: k.kaynak, baslangic: k.baslangic, adimBaslama: k.adimBaslama, saatsiz: k.saatsiz, nedenAdi: nedenAdi(k),
    ret: k.tur === 'ret' && k.retKodu !== null && k.retNedeni !== null && k.retModulu !== null && k.retYolu !== null
      ? { kod: k.retKodu, neden: k.retNedeni, modul: k.retModulu, yol: k.retYolu, girilen: k.retGirilen } : null,
  }, ILETILER));
  satirlar.push(...await stokSatirlari(db, stoklar, kisiler, istasyonlar));
  satirlar.push(...await asamaSatirlari(db, asamalar, kisiler, istasyonlar, hurdaNedenleri));
  satirlar.push(...await kaliteSatirlari(db, kaliteKayitlari, kisiler));
  satirlar.push(...await yansimaSatirlari(db, yansimalar, kisiler, tumMakineler));
  satirlar.push(...await smartesSatirlari(db, hareketler, kisiler, tumMakineler));
  // Kaynakların birleşimi de en yeni önce; sıralama kararlıdır: eşit anda her kaynağın kendi sırası korunur, üretim önce.
  satirlar.sort((a, b) => Date.parse(b.zaman) - Date.parse(a.zaman));
  const suzulen = akisiSuz(satirlar, sorgu);
  const liste = await sayfaliListe(sorgu, {
    say: () => Promise.resolve(suzulen.satirlar.length),
    satirlar: (d) => Promise.resolve(suzulen.satirlar.slice(d.atla, d.atla + d.sinir)),
    sayfaBoyu: { varsayilan: URETIM_AKISI_SAYFA_BOYU, azami: URETIM_AKISI_SAYFA_BOYU },
  });
  return { ...liste, satirlar: await adimYerleriniDoldur(db, liste.satirlar), asamalar: suzulen.asamalar, kesildi: kaynaklar.length >= sinir || stoklar.length >= sinir || asamaKayitlari.length >= sinir || kaliteKayitlari.length >= sinir
      || yansimalar.length >= sinir || hareketler.length >= sinir,
  };
}

// 4248 G2: stok satırı yalnız emir ve iş emri kimliği taşır; emir no, parça ve adım üretim emirlerinden adlandırılır.
async function stokSatirlari(
  db: Db, stoklar: readonly StokAkisSatiri[], kisiler: ReadonlyMap<number, string>, istasyonlar: ReadonlyMap<number, string>,
): Promise<UretimAkisiSatiri[]> {
  if (stoklar.length === 0) return [];
  const emirler = new Map((await uretimAkisiEmirleri(db, tekil(stoklar.map((k) => k.emirId)))).map((e) => [e.id, e]));
  const adimlar = await isEmriOzetleri(db, tekil(stoklar.map((k) => k.isEmriId)));
  return stoklar.map((k) => {
    const e = emirler.get(k.emirId);
    const a = k.isEmriId === null ? undefined : adimlar.get(k.isEmriId);
    return stokAkisSatiri({
      ...k,
      emir: e === undefined ? null : { id: e.id, no: e.emirNo },
      parca: e?.parcaNo == null || e.parcaAd === null ? null : { no: e.parcaNo, ad: e.parcaAd },
      adim: a === undefined ? null : { id: a.id, opNo: a.opNo, ad: a.ad },
      ureten: adli(kisiler, k.kisiId, 'Kişi'),
      istasyon: adli(istasyonlar, k.istasyonId, 'İstasyon'),
      kaynakIstasyon: adli(istasyonlar, k.kaynakIstasyonId, 'İstasyon'),
    });
  });
}

// 4248 G1: Emir, Hazırlık, Fason ve Kapanış satırları; fason firması adıyla.
async function asamaSatirlari(
  db: Db, asamalar: readonly AsamaKaynakSatiri[], kisiler: ReadonlyMap<number, string>, istasyonlar: ReadonlyMap<number, string>,
  hurdaNedenleri: ReadonlyMap<number, string>,
): Promise<UretimAkisiSatiri[]> {
  if (asamalar.length === 0) return [];
  const firmaIdleri = tekil(asamalar.map((k) => k.firmaId));
  const firmalar = firmaIdleri.length === 0 ? new Map<number, string>() : await firmaAdlari(db, firmaIdleri);
  return asamalar.map((k) => asamaAkisSatiri({
    id: k.id, tur: k.tur, zaman: k.zaman, emir: { id: k.emirId, no: k.emirNo },
    parca: k.parcaNo === null || k.parcaAd === null ? null : { no: k.parcaNo, ad: k.parcaAd },
    adim: k.isEmriId === null || k.opNo === null || k.isEmriAd === null ? null : { id: k.isEmriId, opNo: k.opNo, ad: k.isEmriAd },
    istasyon: adli(istasyonlar, k.istasyonId, 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi'),
    adet: k.adet, hurda: k.hurda, madde: k.madde, gerekce: k.gerekce, firma: adli(firmalar, k.firmaId, 'Firma'),
    nedenAdi: k.hurdaNedeniId === null ? null : hurdaNedenleri.get(k.hurdaNedeniId) ?? null,
  }));
}

// 4248 G3: Kalite Merkezi satırı emir ve adım kimliği (numunede OP no) taşır; emir no, parça, adım ve istasyon üretim emirlerinden.
async function kaliteSatirlari(db: Db, kayitlar: readonly KaliteAkisSatiri[], kisiler: ReadonlyMap<number, string>): Promise<UretimAkisiSatiri[]> {
  if (kayitlar.length === 0) return [];
  const emirIdleri = tekil(kayitlar.map((k) => k.emirId));
  const emirler = new Map((await uretimAkisiEmirleri(db, emirIdleri)).map((e) => [e.id, e]));
  const adimlar = await isEmriOzetleri(db, tekil(kayitlar.map((k) => k.isEmriId)));
  // Emirde OP numarası tekildir (uretim_emirleri_is_emri_op_tekil): emir ve OP adımı tek başına belirler.
  const oplar = new Map<string, { id: number; opNo: number; ad: string; istasyonId: number | null }>();
  if (kayitlar.some((k) => k.isEmriId === null && k.opNo !== null)) {
    for (const a of await emirAdimlari(db, tekil(kayitlar.filter((k) => k.isEmriId === null).map((k) => k.emirId)))) {
      oplar.set(`${String(a.uretimEmriId)}:${String(a.opNo)}`, { id: a.isEmriId, opNo: a.opNo, ad: a.ad, istasyonId: a.istasyonId });
    }
  }
  const istasyonlar = await istasyonAdlari(db, tekil([...adimlar.values(), ...oplar.values()].map((a) => a.istasyonId)));
  return kayitlar.flatMap((k) => {
    const e = emirler.get(k.emirId);
    if (e === undefined) return [];
    const a = k.isEmriId !== null ? adimlar.get(k.isEmriId) : k.opNo === null ? undefined : oplar.get(`${String(k.emirId)}:${String(k.opNo)}`);
    return [asamaAkisSatiri({
      id: k.id, tur: k.tur, zaman: k.zaman, emir: { id: e.id, no: e.emirNo },
      parca: e.parcaNo === null || e.parcaAd === null ? null : { no: e.parcaNo, ad: e.parcaAd },
      adim: a === undefined ? null : { id: a.id, opNo: a.opNo, ad: a.ad },
      istasyon: adli(istasyonlar, a?.istasyonId ?? null, 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi'),
      adet: k.adet, hurda: null, madde: null, gerekce: k.gerekce, firma: null, balon: k.balon, kritik: k.kritik,
    })];
  });
}

// 4248 G4: terminal kaydının makinesi Arkon kodudur (CORE makine koduyla aynı); emir kimlikle adlandırılır. Emri ya da makinesi
// bulunamayan kaydın Arkon'daki emir numarası ve makine kodu nedenin başına yazılır (eşlenemeyen kaydın en önemli bilgisi).
async function yansimaSatirlari(
  db: Db, yansimalar: readonly UretimAkisiYansimasi[], kisiler: ReadonlyMap<number, string>,
  tumMakineler: readonly { id: number; kod: string; ad: string; istasyonId: number | null }[],
): Promise<UretimAkisiSatiri[]> {
  if (yansimalar.length === 0) return [];
  const emirler = new Map((await uretimAkisiEmirleri(db, tekil(yansimalar.map((k) => k.emirId)))).map((e) => [e.id, e]));
  const kodla = new Map(tumMakineler.map((m) => [m.kod, m]));
  const istasyonIdsi = (k: UretimAkisiYansimasi): number | null =>
    k.istasyonId ?? (k.makineKodu === null ? null : kodla.get(k.makineKodu)?.istasyonId ?? null);
  const istasyonlar = await istasyonAdlari(db, tekil(yansimalar.map(istasyonIdsi)));
  return yansimalar.map((k) => {
    const e = k.emirId === null ? undefined : emirler.get(k.emirId);
    const m = k.makineKodu === null ? undefined : kodla.get(k.makineKodu);
    // CORE'da karşılığı bulunamayan kod uydurma kimlikle değil, metniyle Neden'de söylenir.
    const bulunamayan = [
      e === undefined && k.emirNo !== null ? `Emir ${k.emirNo}` : null,
      k.istasyonId === null && k.istasyonKodu !== null ? `İstasyon ${k.istasyonKodu}` : null,
      m === undefined && k.makineKodu !== null ? `Makine ${k.makineKodu}` : null,
    ];
    return yansimaAkisSatiri({
      id: `ty${String(k.id)}`, tur: k.tur, sonuc: k.sonuc, zaman: k.zaman,
      neden: [...bulunamayan, k.neden].filter((x): x is string => x !== null && x !== '').join(' · ') || null,
      emir: e === undefined ? null : { id: e.id, no: e.emirNo },
      parca: e?.parcaNo == null || e.parcaAd === null ? null : { no: e.parcaNo, ad: e.parcaAd },
      makine: m === undefined ? null : { id: m.id, ad: m.ad },
      istasyon: adli(istasyonlar, istasyonIdsi(k), 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi'),
    });
  });
}

// 4248 G4: SmartES hareketinin adımı giden kutusundaki iş emridir (emir, parça, istasyon oradan); makine SmartES kodundan.
async function smartesSatirlari(
  db: Db, hareketler: readonly SmartesAkisSatiri[], kisiler: ReadonlyMap<number, string>,
  tumMakineler: readonly { id: number; kod: string; ad: string; istasyonId: number | null }[],
): Promise<UretimAkisiSatiri[]> {
  if (hareketler.length === 0) return [];
  const adimlar = await isEmriOzetleri(db, tekil(hareketler.map((k) => k.isEmriId)));
  const emirler = new Map((await uretimAkisiEmirleri(db, tekil([...adimlar.values()].map((a) => a.uretimEmriId)))).map((e) => [e.id, e]));
  const kodla = new Map(tumMakineler.map((m) => [m.kod, m]));
  const istasyonlar = await istasyonAdlari(db, tekil(hareketler.map((k) => {
    const a = k.isEmriId === null ? undefined : adimlar.get(k.isEmriId);
    return a?.istasyonId ?? (k.makineKodu === null ? null : kodla.get(k.makineKodu)?.istasyonId ?? null);
  })));
  return hareketler.map((k) => {
    const a = k.isEmriId === null ? undefined : adimlar.get(k.isEmriId);
    const e = a === undefined ? undefined : emirler.get(a.uretimEmriId);
    const m = k.makineKodu === null ? undefined : kodla.get(k.makineKodu);
    return smartesAkisSatiri({
      id: `sh${String(k.smartesId)}-${String(k.sira)}`, tur: k.tur, durum: k.durum, durusEslenmemis: k.durusEslenmemis,
      aktiviteAdi: k.aktiviteAdi, smartesKullanici: k.smartesKullanici, zaman: k.zaman,
      emir: e === undefined ? null : { id: e.id, no: e.emirNo },
      parca: e?.parcaNo == null || e.parcaAd === null ? null : { no: e.parcaNo, ad: e.parcaAd },
      adim: a === undefined ? null : { id: a.id, opNo: a.opNo, ad: a.ad },
      makine: m === undefined ? null : { id: m.id, ad: m.ad },
      istasyon: adli(istasyonlar, a?.istasyonId ?? m?.istasyonId ?? null, 'İstasyon'), ureten: adli(kisiler, k.kisiId, 'Kişi'),
    });
  });
}

// 4248 G5: yalnız sayfadaki üretim satırlarına adım düzeyinde Giren/Nereden/Çıkan/Nereye yazılır (stok okuması sayfa başına).
async function adimYerleriniDoldur(db: Db, satirlar: UretimAkisiSatiri[]): Promise<UretimAkisiSatiri[]> {
  const adimIdleri = tekil(satirlar.map((x) => (x.asama === 'uretim' ? x.adim?.id ?? null : null)));
  if (adimIdleri.length === 0) return satirlar;
  const ozetler = await isEmriOzetleri(db, adimIdleri);
  const adimlar = [...ozetler.values()].map((a) => ({ isEmriId: a.id, uretimEmriId: a.uretimEmriId, istasyonId: a.istasyonId }));
  const yerler = await adimYerOzetleri(db, adimlar);
  const saglamlar = await adimSaglamlari(db, adimIdleri);
  const rotalar = await adimRotaYerleri(db, adimlar);
  const istasyonlar = await istasyonAdlari(db, tekil([...yerler.values()].map((y) => y.neredenIstek?.kaynakIstasyonId ?? null)));
  return satirlar.map((x) => {
    const y = x.asama === 'uretim' && x.adim !== null ? yerler.get(x.adim.id) : undefined;
    if (x.adim === null || y === undefined) return x;
    const istek = y.neredenIstek === null ? null
      : { id: y.neredenIstek.id, durum: y.neredenIstek.durum, kaynakIstasyon: adli(istasyonlar, y.neredenIstek.kaynakIstasyonId, 'İstasyon') };
    const r = rotalar.get(x.adim.id);
    return adimYerleri(x, { ...y, neredenIstek: istek }, saglamlar.get(x.adim.id) ?? null,
      { girisKonumId: r?.girisKonumId ?? null, nereyeKonumId: r?.nereyeKonumId ?? null });
  });
}

// 4248 G5 STK-UA1/STK-UA2: hücreye basınca açılan yer listesi. Nereden: girdinin bulunduğu yerler (rota yeri adımın giriş yeri, yoksa
// istasyonu); Nereye: rota hedefi önde (adımın çıkış yeri, sonraki adımın girişi ya da fason firması), sonra öteki istasyonlar ve ara alanlar.
export async function uretimAkisiYerleri(db: Db, sorgu: UretimAkisiYerleriSorgusu): Promise<UretimAkisiYerleriCevabi> {
  const adim = await isEmriOzeti(db, sorgu.isEmriId);
  if (adim === null) throw bulunamadi('Adım bulunamadı.');
  const a = { isEmriId: adim.id, uretimEmriId: adim.uretimEmriId, istasyonId: adim.istasyonId };
  const istasyonKonumId = adim.istasyonId === null ? null : await istasyonKonumuOku(db, adim.istasyonId);
  const rota = (await adimRotaYerleri(db, [a])).get(adim.id);
  if (sorgu.yon === 'nereden') {
    const girdi = await adimGirdisi(db, a);
    if (girdi === null) return { yerler: [], onay: null };
    return {
      yerler: (await adimNeredenYerleri(db, a, girdi)).map((y) => {
        const { islem: _islem, ...yer } = konumYeri(y.konum)!;
        return { ...yer, rota: rota?.girisKonumId != null && y.konum.id === rota.girisKonumId, serbest: y.serbest, pasif: y.pasif };
      }),
      onay: { malzemeId: girdi.malzemeId, statuId: girdi.statuId, istasyonId: adim.istasyonId, kaynakKonumId: null, serbest: null, fasonIsEmriId: null },
    };
  }
  const fason = rota?.sonrakiFasonIsEmriId != null ? await fasonYeri(db, rota.sonrakiFasonIsEmriId) : [];
  const hedefId = rota?.nereyeKonumId ?? null;
  const hedefler = await akisHedefKonumlari(db);
  // Rota yeri (raf gözü, depo zemini) teslim hedefleri listesinde olmayabilir: ayrıca okunur.
  const ek = hedefId === null || hedefId === istasyonKonumId || hedefler.some((k) => k.id === hedefId) ? [] : await akisKonumlariOku(db, [hedefId]);
  const ic = [...hedefler, ...ek].filter((k) => k.id !== istasyonKonumId).map((k) => {
    const { islem: _islem, ...yer } = konumYeri(k)!;
    return { ...yer, rota: k.id === hedefId, serbest: null, pasif: null };
  });
  const parca = await akisGonderilecek(db, a, istasyonKonumId);
  return {
    yerler: [...fason, ...ic.filter((y) => y.rota), ...ic.filter((y) => !y.rota)],
    onay: parca === null ? null : { ...parca, istasyonId: adim.istasyonId, fasonIsEmriId: rota?.sonrakiFasonIsEmriId ?? null },
  };
}
async function fasonYeri(db: Db, isEmriId: number): Promise<UretimAkisiYerleriCevabi['yerler']> {
  const kaynak = (await isEmriOzeti(db, isEmriId))?.kaynak ?? null;
  const firmaId = kaynak?.tur === 'fason' ? kaynak.id : null;
  const ad = firmaId === null ? null : (await firmaAdlari(db, [firmaId])).get(firmaId) ?? null;
  return [{
    tur: 'fason', ad: ad ?? 'Fason firması', konumId: null, istasyonId: null, firmaId, rota: true, serbest: null,
    pasif: firmaId === null ? 'Fason firması seçilmedi' : null,
  }];
}
