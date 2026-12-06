import type { Db } from '#cekirdek/db.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import type { UretimAkisiCevabi, UretimAkisiSatiri, UretimAkisiSorgusu, UretimAkisiYerleriCevabi, UretimAkisiYerleriSorgusu } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { URETIM_AKISI_ARALIK_SAATI, URETIM_AKISI_KAYNAK_SINIRI, URETIM_AKISI_SAYFA_BOYU } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { durusNedenleriniListele, hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { istasyonAdlari, makineler } from '../istasyonlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { KAYNAK_DEGISTI_ILETISI } from '../smartes/disari.ts';
import { stokAkisKayitlari } from '../stok/disari.ts';
import type { StokAkisSatiri } from '../stok/disari.ts';
import { isEmriOzetleri, SMARTES_URETIMI, uretimAkisiEmirleri, uretimAkisiKayitlari } from '../uretim-emirleri/disari.ts';
import type { AkisKaynakSatiri } from '../uretim-emirleri/disari.ts';
import { akisiSuz, akisSatiri, stokAkisSatiri } from './uretim-akisi-kurallar.ts';
import type { AdliKimlik } from './uretim-akisi-kurallar.ts';
import * as sorgular from './sorgular.ts';

const SAAT = 3_600_000;
const ILETILER = { smartes: SMARTES_URETIMI, terminal: KAYNAK_DEGISTI_ILETISI };
const tekil = (d: readonly (number | null)[]): number[] => [...new Set(d.filter((x): x is number => x !== null))];
const adli = (adlar: ReadonlyMap<number, string>, id: number | null, yedek: string): AdliKimlik | null =>
  (id === null ? null : { id, ad: adlar.get(id) ?? `${yedek} ${String(id)}` });

// 4218 dilim 1: pencere içindeki satırlar bir kez okunur, adlandırılır, süzülür ve sayfalanır (kaynak başına en çok
// URETIM_AKISI_KAYNAK_SINIRI satır; aşan pencerede en yeniler, cevap `kesildi` der). Yetki uçtadır; veri kapsamı son olaylarla aynıdır.
export async function uretimAkisi(db: Db, sorgu: UretimAkisiSorgusu, sinir = URETIM_AKISI_KAYNAK_SINIRI): Promise<UretimAkisiCevabi> {
  const simdi = Date.parse(await sorgular.simdi(db));
  const bas = new Date(simdi - URETIM_AKISI_ARALIK_SAATI[sorgu.aralik] * SAAT).toISOString();
  const kaynaklar = await uretimAkisiKayitlari(db, bas, sinir);
  const stoklar = await stokAkisKayitlari(db, bas, sinir);
  const kisiler = await kisiAdlari(db, tekil([...kaynaklar.map((k) => k.kisiId), ...stoklar.map((k) => k.kisiId)]));
  const istasyonlar = await istasyonAdlari(db, tekil([...kaynaklar.map((k) => k.istasyonId), ...stoklar.flatMap((k) => [k.istasyonId, k.kaynakIstasyonId])]));
  const makineAdlari = kaynaklar.some((k) => k.makineId !== null)
    ? new Map((await makineler(db, { pasiflerDahil: true })).map((m) => [m.id, m.ad]))
    : new Map<number, string>();
  const durusNedenleri = kaynaklar.some((k) => k.durusNedeniId !== null)
    ? new Map((await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]))
    : new Map<number, string>();
  const hurdaNedenleri = kaynaklar.some((k) => k.hurdaNedeniId !== null)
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
    adet: k.adet, kaynak: k.kaynak, baslangic: k.baslangic, nedenAdi: nedenAdi(k),
    ret: k.tur === 'ret' && k.retKodu !== null && k.retNedeni !== null && k.retModulu !== null && k.retYolu !== null
      ? { kod: k.retKodu, neden: k.retNedeni, modul: k.retModulu, yol: k.retYolu } : null,
  }, ILETILER));
  satirlar.push(...await stokSatirlari(db, stoklar, kisiler, istasyonlar));
  // İki kaynağın birleşimi de en yeni önce; sıralama kararlıdır: eşit anda her kaynağın kendi sırası korunur, üretim önce.
  satirlar.sort((a, b) => Date.parse(b.zaman) - Date.parse(a.zaman));
  const suzulen = akisiSuz(satirlar, sorgu);
  const liste = await sayfaliListe(sorgu, {
    say: () => Promise.resolve(suzulen.satirlar.length),
    satirlar: (d) => Promise.resolve(suzulen.satirlar.slice(d.atla, d.atla + d.sinir)),
    sayfaBoyu: { varsayilan: URETIM_AKISI_SAYFA_BOYU, azami: URETIM_AKISI_SAYFA_BOYU },
  });
  return { ...liste, asamalar: suzulen.asamalar, kesildi: kaynaklar.length >= sinir || stoklar.length >= sinir };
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

// 4248 G5 iskelet: yer listesi D3'te stok ve rota yerlerinden dolar; şimdilik boştur.
export function uretimAkisiYerleri(_db: Db, _sorgu: UretimAkisiYerleriSorgusu): Promise<UretimAkisiYerleriCevabi> {
  return Promise.resolve({ yerler: [] });
}
