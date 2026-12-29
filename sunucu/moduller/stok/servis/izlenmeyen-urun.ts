import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type AdimGecisi, adimGecisi, sonAdimaSartliGelen } from '../../uretim-emirleri/disari.ts';
import { type GirdiKusuru, SARTLI_GELDI, sartliGiren, type UrunGirisi, urunGirisleri, yansiyanKusurlu } from '../gecen-karar-kurallar.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { type DonenSayimi, donenHavuzu, donenParcayiGeriTasi, reddiSayildigiHaleCevir } from './donen-parca.ts';
import { enAzi } from './miras.ts';

const adetten = (n: number): bigint => BigInt(n) * 1000n;

// 5401: girdisiz rotanın son adımında sayılan, parçaların önceki adımlardaki kararına göre bölünür: kırmızı, bekleyen, kalan. Hiçbir adımda karar
// beklenmemişse tek satırdır. sinir: "Stoğa girişi sınırlar"da adımın bu olaydan önce stoğa yansıyanı; sayimli: olayı bir sayım satırı doğurdu.
export async function urunHalleri(
  db: Db, g: { uretimEmriId: number; isEmriId: number; kalite: KaliteDurumu; fark: bigint; sinir: { once: bigint; sayimli: boolean } | null },
): Promise<{ girisler: UrunGirisi[]; kusur: GirdiKusuru }> {
  const gecis = await adimGecisi(db, g.uretimEmriId, { sayimda: true });
  if (gecis === null) return { girisler: [{ kalite: g.kalite, miktar: g.fark, ek: '' }], kusur: { bekleyen: 0n, red: 0n } };
  const yansiyan = (h: AdimGecisi, n: bigint) => yansiyanKusurlu(h.sayilanlar(g.isEmriId), Number(n) / 1000);
  const once = g.sinir === null ? { bekleyen: 0, red: 0 } : yansiyan(g.sinir.sayimli ? gecis.sonSatirsiz() : gecis, g.sinir.once);
  const sonra = g.sinir === null ? yansiyanKusurlu(gecis.sonSayim(g.isEmriId), Number(g.fark) / 1000) : yansiyan(gecis, g.sinir.once + g.fark);
  const artan = (hal: 'bekleyen' | 'red'): bigint => adetten(Math.max(0, sonra[hal] - once[hal]));
  // Kendi kararını bekleyen sayımın hepsi bekler; önceki adımı bekleyen kadarı ayrılmaz.
  const kusur = { bekleyen: g.kalite === 'karar_bekliyor' ? 0n : artan('bekleyen'), red: artan('red') };
  return { girisler: urunGirisleri(g.fark, { sayim: g.kalite, taban: g.kalite, ...kusur }).reverse(), kusur };
}

// 5536: ürünün sağlam girecek ya da kendi kararını bekleyecek kadarından, önceki adımlarda şartlı kabul edilmiş parçaya düşeni ayrı girer. Fasondan dönmüş parça kendi kalitesiyle
// sayılır (3871), burada bölünmez. isEmriId: parçanın geçtiği son adım.
export async function sartlisiniAyir(db: Db, d: DonenSayimi, isEmriId: number, girisler: readonly UrunGirisi[]): Promise<UrunGirisi[]> {
  const ayrilan = girisler.find((x) => x.kalite === 'serbest' || (d.kalite === 'karar_bekliyor' && x.kalite === 'karar_bekliyor')), gelen = ayrilan === undefined ? null : await sonAdimaSartliGelen(db, isEmriId);
  if (ayrilan === undefined || gelen === null || await donenHavuzu(db, d) !== null) return [...girisler];
  const urun = await sorgular.sayimGirisKaliteleri(db, d.malzemeId, [...new Set([...gelen.emirler, ...d.emirler])]);
  const fark = girisler.reduce((t, x) => t + x.miktar, 0n);
  const sartli = enAzi(ayrilan.miktar, sartliGiren(fark, gelen, binde(urun.toplam), binde(urun.sartli)));
  const sartlisi: UrunGirisi = ayrilan.kalite === 'serbest' ? { kalite: 'sartli', miktar: sartli, ek: '' } : { kalite: 'karar_bekliyor', miktar: sartli, ek: SARTLI_GELDI };
  return girisler.flatMap((x) => (x !== ayrilan ? [x] : [sartlisi, { ...x, miktar: x.miktar - sartli }].filter((y) => y.miktar > 0n)));
}

// Azaltılan sayımın fasondan dönmüş parçası hâl hâl geri taşınır: bekler ya da kırmızı sayılmış olan da sayımdan önceki yerine ve kalitesine döner.
export async function donenleriGeriTasi(db: Db, g: { isEmriId: number; kisiId: number }, d: DonenSayimi, azalan: bigint): Promise<{ geri: bigint; havuzda: boolean }> {
  const sayilan = (await adimGecisi(db, d.uretimEmriId, { verilmisler: true, sayimda: true }))?.sonSayim(g.isEmriId) ?? [], { bekleyen, red } = yansiyanKusurlu(sayilan, Number(azalan) / 1000);
  if (bekleyen + red === 0) return donenParcayiGeriTasi(db, g.kisiId, d, azalan);
  // Dönmüş parçadan önce sayımın yeni girişleri düşer (donenParcayiGeriTasi); o pay hâllere bir kez dağıtılır.
  const havuzda = await donenHavuzu(db, d) !== null, girisler = havuzda ? binde(await sorgular.sayimGirisleri(db, d.malzemeId, d.emirler)) : 0n;
  let geri = 0n;
  const tasi = async (kalite: KaliteDurumu, miktar: bigint): Promise<void> => {
    if (miktar > 0n) geri += (await donenParcayiGeriTasi(db, g.kisiId, { ...d, kalite, onceki: d.onceki - geri }, miktar + girisler)).geri;
  };
  for (const x of [...urunGirisleri(azalan, { sayim: d.kalite, taban: d.kalite, bekleyen: adetten(bekleyen), red: adetten(red) }), { kalite: d.kalite, miktar: azalan }]) {
    const istenen = enAzi(azalan - girisler - geri, x.miktar);
    // Kararını beklerken sayılıp sonra reddedilen, sayıldığı hâle çevrilir; oradan döner.
    const reddedilen = x.kalite === 'red' && istenen > 0n ? await reddiSayildigiHaleCevir(db, g.kisiId, d, istenen) : 0n;
    await tasi('karar_bekliyor', reddedilen);
    await tasi(x.kalite, istenen - reddedilen);
  }
  return { geri, havuzda };
}
