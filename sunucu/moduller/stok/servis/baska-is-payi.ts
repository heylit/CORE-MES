import type { Db } from '#cekirdek/db.ts';
import { onayGerekli } from '#cekirdek/hata.ts';
import type { BaskaIsAyrintisi, BaskaIsOnayi, BaskaIsPayi, KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirMalzemeleri } from '../../uretim-emirleri/disari.ts';
import { baskaIsMetni, baskaIsNotu, bindenMetin, onaydanCokMu, YUVARLAMA_ARTIGI, type BaskaIsEksigi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { hamKullanilir, hamPayiKaybi } from './ham-payi.ts';
import { katildigiEmir } from './kol-emri.ts';
import { emirNoDe, emirNoHaritasi } from './ortak.ts';
import { depoIstasyonlari } from './rafa.ts';
import { lotuVerileninAyrilaniDus, verilenLottanEksilen } from './verilen-lot.ts';

// 5279 (kullanıcı 26.12, "Sorsun, onaylanınca gitsin"): bir iş için istasyona getirilen hammadde başka istasyona başka iş için ya da işi
// yazılmadan giderken sorulur. 5594 (kullanıcı 30.12): süren işin depodaki lotu başka işe verilirken de. Soruyu yalnız kişinin komutları açar;
// içeriden yazılan teslim ve çıkışlarda null'dır. Bölünen gönderimin parçaları ve sepetin satırları aynı soruya eklenir.
type BaskaIsEylemi = BaskaIsAyrintisi['eylem'];
export interface BaskaIsSorusu { eksilen: (BaskaIsEksigi & { depoda: boolean })[] }
interface VerilenSatir { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint; uretimEmriId: number | null }

async function soruyaYaz(db: Db, soru: BaskaIsSorusu, malzemeId: number, kayip: ReadonlyMap<number, bigint>, depoda: boolean): Promise<string | null> {
  const isler = [...kayip].filter(([, m]) => m > YUVARLAMA_ARTIGI);
  if (isler.length === 0) return null;
  for (const [uretimEmriId, miktar] of isler) {
    const x = soru.eksilen.find((y) => y.malzemeId === malzemeId && y.uretimEmriId === uretimEmriId && y.depoda === depoda);
    if (x) x.miktar += miktar;
    else soru.eksilen.push({ malzemeId, uretimEmriId, miktar, depoda });
  }
  const nolar = await emirNoHaritasi(db, isler.map(([is]) => is));
  return baskaIsNotu(isler.map(([is]) => emirNoDe(nolar, is) ?? String(is)), depoda);
}
const depodakiLottan = async (db: Db, soru: BaskaIsSorusu, g: VerilenSatir): Promise<string | null> =>
  soruyaYaz(db, soru, g.malzemeId, await verilenLottanEksilen(db, { ...g, kalite: g.kaliteDurumu }), true);

// Kaynak satır kilitlendikten sonra, teslim yazılmadan çağrılır. Dönen, malzeme başka işten gidiyorsa teslimin notudur.
export async function baskaIstenEksilen(db: Db, soru: BaskaIsSorusu | null, g: VerilenSatir & { hedefKonumId: number }): Promise<string | null> {
  if (soru === null || g.statuId !== null || !hamKullanilir(g.kaliteDurumu)) return null;
  const depolar = await depoIstasyonlari(db);
  const uclar = await sorgular.teslimUclari(db, [g.konumId, g.hedefKonumId]);
  const istasyonda = (k: number): boolean => uclar.some((u) => u.konumId === k && u.istasyonId !== null && !depolar.includes(u.istasyonId));
  if (!istasyonda(g.konumId)) return depodakiLottan(db, soru, g);
  // Depoya bırakılan başka işe verilmiyordur.
  if (!istasyonda(g.hedefKonumId)) return null;
  const emir = g.uretimEmriId ?? (g.partiId === null ? null : await katildigiEmir(db, (await sorgular.partiBul(db, g.partiId))?.uretimEmriId ?? null));
  const kayip = await hamPayiKaybi(db, { ...g, emir });
  // İşin kendi ürünü ona getirilmiş malzeme değildir; sonraki işe gitmesi olağandır.
  const urunler = await emirMalzemeleri(db, [...kayip.keys()]);
  return soruyaYaz(db, soru, g.malzemeId, new Map([...kayip].filter(([is]) => urunler.get(is)?.malzemeNo !== g.malzemeId)), false);
}
// Ayrılan denetiminden önce: soruyu açan komutta lotu verilen süren işin ayrılanı, verilen kadar çözülür. Onaysız işlem bütünüyle geri döner.
export const sorulaninAyrilaniDus = async (db: Db, soru: BaskaIsSorusu | null, kisiId: number, g: Omit<VerilenSatir, 'kaliteDurumu'> & { kalite: KaliteDurumu }): Promise<void> => {
  if (soru !== null) await lotuVerileninAyrilaniDus(db, kisiId, g);
};
// "Üretime sarf": yalnız depodaki lot sorulur; öteki çıkış nedenlerinde malzeme başka işe verilmiyordur.
export const sarftaEksilen = async (db: Db, soru: BaskaIsSorusu | null, g: VerilenSatir & { cikisNedeni: string }): Promise<string | null> =>
  (soru === null || g.cikisNedeni !== 'uretime_sarf' ? null : depodakiLottan(db, soru, g));

// Bütün parçalar yazıldıktan sonra tek seferde sorulur; onaysızsa işlemin tamamı geri döner. Onay kişinin gördüğü iş ve miktarlardır: o arada
// artmışsa yeniden sorulur.
export async function baskaIsiSorarak<T>(db: Db, onay: BaskaIsOnayi | undefined, eylem: BaskaIsEylemi, yap: (soru: BaskaIsSorusu) => Promise<T>): Promise<T> {
  const soru: BaskaIsSorusu = { eksilen: [] };
  const sonuc = await yap(soru);
  if (!onaydanCokMu(soru.eksilen, onay ?? [])) return sonuc;
  const nolar = await emirNoHaritasi(db, soru.eksilen.map((x) => x.uretimEmriId));
  const malzemeler = await malzemeOzetleri(db, [...new Set(soru.eksilen.map((x) => x.malzemeId))]);
  const baskaIs = soru.eksilen.map((x): BaskaIsPayi => {
    const m = malzemeler.get(x.malzemeId);
    return {
      uretimEmriId: x.uretimEmriId, emirNo: emirNoDe(nolar, x.uretimEmriId) ?? String(x.uretimEmriId), miktar: bindenMetin(x.miktar), birim: m?.birim ?? null,
      ...(malzemeler.size > 1 ? { malzemeId: x.malzemeId, malzemeAd: m?.ad ?? m?.kod ?? null } : {}),
    };
  });
  throw onayGerekli(baskaIsMetni(baskaIs.map((x, i) => ({ ...x, depoda: soru.eksilen[i]!.depoda })), eylem), { eylem, baskaIs });
}
