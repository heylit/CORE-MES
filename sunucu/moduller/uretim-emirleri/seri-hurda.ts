import type { Db } from '#cekirdek/db.ts';
import { fasonMu, KAPANIS_KILITLI, UST_KAYIT_ISLEM } from './kurallar.ts';
import * as s from './sorgular.ts';
import { adiminAsilSayimlari, emirleriSiraylaKilitle, smartesBagliAdimIdleri } from './sorgular/uretim-girisi/sorgular.ts';
import { uretimGirisiEmirleri } from './uretim-girisi-okumasi.ts';

// 4961: sonradan hurdaya ayrılan markalı parçanın emirdeki yeri. Yalnız okur ve kilitler; hurdayı üretim girişi tablosunun yazması yazar.
export const SERI_SMARTES = 'SmartES sayıyor; farkı Üretim girişi tablosundan yazın.';
export const SERI_FASON = 'Fason operasyon; dönen parça kendi ekranından yazılır.';
const EMIR_KAPALI = 'Emir kapalı; sayımı değişmez.';

export interface SeriHurdaAdimi {
  isEmriId: number; opNo: number; ad: string; sira: number; operasyonId: number | null;
  saglam: number | null; hurda: number | null;
  // Gelip henüz işlenmeyen adet; bilinmiyorsa null.
  kalan: number | null;
  // İlk parça onayı bekleyen sağlam.
  kararBekleyen: number;
  // Hurda bu operasyona yazılamıyorsa nedeni; istasyonsuz: kaynağı seçilince yazılır.
  kilit: string | null; smartes: boolean; istasyonsuz: boolean;
  // Son sağlam (yoksa hurda) sayımı yazan; sayım yoksa null.
  sonSayan: number | null;
}
export interface SeriHurdaEmri {
  // Emrin hiçbir operasyonuna yazılamıyorsa.
  kapali: { neden: 'emir-kapali' | 'dagitilmis' | 'kol'; ileti: string } | null;
  adimlar: SeriHurdaAdimi[];
}

// Üst emir, sonra emir: sayımı yazan bütün komutların sırası.
export async function emriUstuyleKilitle(db: Db, emirId: number): Promise<void> {
  const ust = (await s.ustEmirBul(db, emirId))?.ustEmirId ?? null;
  if (ust !== null) await emirleriSiraylaKilitle(db, [ust]);
  await emirleriSiraylaKilitle(db, [emirId]);
}

export async function seriHurdaEmri(db: Db, emirId: number): Promise<SeriHurdaEmri | null> {
  const e = await s.ustEmirBul(db, emirId);
  if (e === null) return null;
  const hepsi = (await s.isEmirleriGetir(db, [emirId])).filter((i) => i.durum !== 'iptal');
  const idler = hepsi.map((i) => i.id);
  const sayac = new Map((await s.adimSayaclariGetir(db, idler)).map((x) => [x.isEmriId, x]));
  const operasyon = new Map((await s.isEmriOperasyonlari(db, idler)).map((x) => [x.isEmriId, x.operasyonId]));
  const giris = new Map((await uretimGirisiEmirleri(db, [emirId])).flatMap((x) => x.adimlar).map((a) => [a.isEmriId, a]));
  const smartesli = await smartesBagliAdimIdleri(db, [emirId]);
  const adimlar: SeriHurdaAdimi[] = [];
  for (const i of hepsi) {
    const g = giris.get(i.id);
    const x = sayac.get(i.id);
    const saglam = fasonMu(i) ? g?.saglam ?? null : i.durum === 'tamam' ? i.saglamAdet : x?.saglam ?? null;
    const son = (await adiminAsilSayimlari(db, i.id, 'saglam')).find((k) => k.etkin > 0) ?? (await adiminAsilSayimlari(db, i.id, 'hurda'))[0];
    adimlar.push({
      isEmriId: i.id, opNo: i.opNo, ad: i.ad, sira: i.sira, operasyonId: operasyon.get(i.id) ?? null, saglam, hurda: fasonMu(i) ? g?.hurda ?? null : x?.hurda ?? null,
      kalan: g === undefined || g.gelen === null ? null : g.gelen - (g.saglam ?? 0) - (g.hurda ?? 0) - (g.ayrilan ?? 0), kararBekleyen: x?.kararBekliyor ?? 0,
      kilit: fasonMu(i) ? SERI_FASON : smartesli.has(i.id) ? SERI_SMARTES : g?.kilit ?? null, smartes: smartesli.has(i.id),
      istasyonsuz: !fasonMu(i) && i.istasyonId === null, sonSayan: son?.kisiId ?? null,
    });
  }
  const kapali = e.ustKayit ? { neden: 'dagitilmis' as const, ileti: UST_KAYIT_ISLEM }
    : e.malzemeNo === null || e.arsiv || !['planli', 'basladi', 'bitti'].includes(e.durum) ? { neden: 'emir-kapali' as const, ileti: EMIR_KAPALI }
      : (await s.kapanisBul(db, emirId))?.durum === 'tamam' ? { neden: 'emir-kapali' as const, ileti: KAPANIS_KILITLI }
        : e.birlesmeOpNo !== null ? { neden: 'kol' as const, ileti: 'Bölünmüş emrin kolu; adedi buradan değiştirilmez.' } : null;
  return { kapali, adimlar: adimlar.sort((a, b) => a.sira - b.sira) };
}
