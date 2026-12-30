import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { balonOlcumleri } from '#paylasilan/olcum-gecerliligi.ts';
import type { KmIlkParcaOlculeriCevabi, KmIsOlcusu, KmOlcumIsi, KmOlcumIsiCevabi, KmOlcumIsleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { isEmriOzeti, isEmriOzetleri, kapanisSonuclari, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { onaydaAyrilacak } from '../ayirma/servis.ts';
import { enYeni, ilkParcaSatirlari } from '../ilk-parca-olcusu/kurallar.ts';
import { ilkParcaGirdileri } from '../ilk-parca-olcusu/servis.ts';
import { STUDYO_ILETILER } from '../kurallar.ts';
import { olcuCevaplari } from '../olcum-cevabi/servis.ts';
import { etkinBalonlar, ilkParcaSonKararZamanlari, numuneKarariYaz, numuneOlcumleri } from '../sorgular.ts';
import { numuneOku, numuneleriOku } from '../studyo.ts';
import { type AcikNumune, ILK_PARCA_NEDENI, type IlkParcaKararAni, IS_BITTI, ilkParcaNumunesiMi, kapanisNotu, kararinKapattiklari, olcumIsiMi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const LISTE_SINIRI = 200;
const TARAMA_SINIRI = 5000;

// Terminal modülü kalite-merkezi'ni ithal eder; açık isteklerini veren okuyucu kablolamada bağlanır. Bağ yoksa numune nedeninden tanınır.
export type AcikIstekCozucusu = (db: Db) => Promise<{ numuneId: number; ilkParca: boolean }[]>;
let istekCozucusu: AcikIstekCozucusu | null = null;
export const acikIstekCozucusuKaydet = (c: AcikIstekCozucusu | null): void => { istekCozucusu = c; };
const acikIstekler = async (db: Db): Promise<Map<number, boolean>> =>
  new Map((await istekCozucusu?.(db) ?? []).map((i): [number, boolean] => [i.numuneId, i.ilkParca]));

// Adımı silinmiş karar hangi numuneyi bitirdiğini söylemez; sayılmaz, numune listede kalır.
async function kararAnlari(db: Db, emirIdleri: readonly number[]): Promise<IlkParcaKararAni[]> {
  if (emirIdleri.length === 0) return [];
  const satirlar = await ilkParcaSonKararZamanlari(db, [...new Set(emirIdleri)]);
  const adimlar = await isEmriOzetleri(db, satirlar.flatMap((k) => k.isEmriId ?? []));
  return satirlar.flatMap(({ isEmriId, ...k }): IlkParcaKararAni[] => {
    if (isEmriId === null) return [{ ...k, opNo: null }];
    const adim = adimlar.get(isEmriId);
    return adim === undefined ? [] : [{ ...k, opNo: adim.opNo }];
  });
}

async function acikIsler(db: Db, acik: readonly AcikNumune[]): Promise<KmOlcumIsi[]> {
  if (acik.length === 0) return [];
  const emirIdleri = [...new Set(acik.map((n) => n.uretimEmriId))];
  const istekler = await acikIstekler(db);
  const emirler = await uretimEmriOzetleri(db, emirIdleri);
  const kapanislar = await kapanisSonuclari(db, emirIdleri);
  const kararlar = await kararAnlari(db, acik.filter((n) => !istekler.has(n.id) && n.neden === ILK_PARCA_NEDENI).map((n) => n.uretimEmriId));
  const kalan = acik.filter((n) => olcumIsiMi(n, {
    emirDurumu: emirler.get(n.uretimEmriId)?.durum, kapanisTamam: kapanislar.get(n.uretimEmriId) != null, istekler, kararlar,
  })).sort((a, b) => a.id - b.id).slice(0, LISTE_SINIRI);
  const parcalar = await malzemeOzetleri(db, [...new Set(kalan.flatMap((n) => emirler.get(n.uretimEmriId)?.malzemeNo ?? []))]);
  const neden = new Map(kalan.map((n) => [n.id, n]));
  return (await numuneleriOku(db, kalan.map((n) => n.id))).map((n) => {
    const emir = emirler.get(n.uretimEmriId)!;
    const parca = emir.malzemeNo === null ? undefined : parcalar.get(emir.malzemeNo);
    const son = balonOlcumleri(n.olcumler);
    return {
      numuneId: n.id, uretimEmriId: n.uretimEmriId, emirNo: emir.emirNo, opNo: n.opNo, malzemeNo: emir.malzemeNo, parcaNo: parca?.kod ?? '', parcaAd: parca?.ad ?? '',
      ilkParca: ilkParcaNumunesiMi(neden.get(n.id)!, istekler), neden: n.neden, parcaSayisi: n.parcaSayisi, kritik: n.kritik, isteyen: n.isteyen, istendi: n.istendi,
      emirBitti: emir.durum === 'bitti', beklenen: n.balonlar.length, girilen: son.size, sinirDisi: [...son.values()].filter((o) => !o.uygun).length,
    };
  });
}

export async function olcumIsleri(db: Db): Promise<KmOlcumIsleriCevabi> {
  return { isler: await acikIsler(db, await sorgular.acikNumuneBasliklari(db, TARAMA_SINIRI)) };
}

// Kararı verilmiş ya da emri kapanmış iş açılmaz: başkası bitirdiyse ekran bunu söyler, eski değerlerle karar istemez.
export async function olcumIsi(db: Db, kullanici: Kullanici, numuneId: number): Promise<KmOlcumIsiCevabi> {
  const numune = await numuneOku(db, numuneId);
  const is = numune.karar !== null ? undefined : (await acikIsler(db, [{ id: numune.id, uretimEmriId: numune.uretimEmriId, opNo: numune.opNo, neden: numune.neden, istendi: numune.istendi }]))[0];
  if (is === undefined) throw bulunamadi(IS_BITTI);
  const son = balonOlcumleri(await numuneOlcumleri(db, [numuneId]));
  const adlar = await kisiAdlari(db, [...new Set([...son.values()].map((o) => o.kisiId))]);
  const cevaplar = await olcuCevaplari(db, kullanici, [...son.values()], { numuneId });
  const olculer = (await etkinBalonlar(db, numune.balonlar)).sort((a, b) => a.no - b.no).map((b): KmIsOlcusu => {
    const o = son.get(b.id) ?? null;
    const c = cevaplar(b.id, o);
    return {
      balonId: b.id, no: b.no, nominal: b.nominal, alt: b.alt, ust: b.ust, kritik: b.kritik,
      son: o === null || c.son === null ? null : { deger: o.deger, nitel: o.nitel, uygun: o.uygun, kisi: adlar.get(o.kisiId) ?? null, zaman: o.zaman, kaynak: o.kaynak, ...c.son },
      yanlislar: c.yanlislar,
    };
  });
  return { is, olculer, sonOlcumId: enYeni(numune.olcumler) };
}

export async function ilkParcaninOlculeri(db: Db, kullanici: Kullanici, uretimEmriId: number, isEmriId: number): Promise<KmIlkParcaOlculeriCevabi> {
  const adim = await isEmriOzeti(db, isEmriId);
  if (adim === null || adim.uretimEmriId !== uretimEmriId) throw bulunamadi(STUDYO_ILETILER.emirYok);
  const malzemeNo = (await uretimEmriOzetleri(db, [uretimEmriId])).get(uretimEmriId)?.malzemeNo ?? null;
  const [girdi] = await ilkParcaGirdileri(db, [{ uretimEmriId, isEmriId, opNo: adim.opNo, malzemeNo }]);
  const satirlar = ilkParcaSatirlari(girdi!);
  const adlar = await kisiAdlari(db, satirlar.flatMap((s) => (s.son === null ? [] : [s.son.kisiId])));
  const numuneler = kararinKapattiklari(await sorgular.emrinAcikNumuneleri(db, uretimEmriId), adim.opNo, await acikIstekler(db));
  const cevaplar = await olcuCevaplari(db, kullanici, satirlar.flatMap((s) => s.son ?? []), { uretimEmriId, opNo: adim.opNo });
  return {
    malzemeNo, opNo: adim.opNo, numuneId: numuneler.at(-1) ?? null, onaydaAyrilacak: await onaydaAyrilacak(db, uretimEmriId, isEmriId), sonOlcumId: enYeni(satirlar.flatMap((s) => (s.son === null ? [] : [s.son]))),
    olculer: satirlar.map(({ balon, son }) => {
      const c = cevaplar(balon.id, son);
      return {
        balonId: balon.id, no: balon.no, nominal: balon.nominal, alt: balon.alt, ust: balon.ust, kritik: balon.kritik,
        son: son === null || c.son === null ? null : { deger: son.deger, nitel: son.nitel, uygun: son.uygun, kisi: adlar.get(son.kisiId) ?? null, zaman: son.zaman, kaynak: son.kaynak, ...c.son },
        yanlislar: c.yanlislar,
      };
    }),
  };
}

// İlk parça kararı adımın bekleyen ilk parça numunesini de kapatır: yoksa numune kararsız kalır, emrin kapanışı onu bekler.
export async function ilkParcaNumuneleriniKilitle(db: Db, uretimEmriId: number, opNo: number | null): Promise<number[]> {
  const idler = kararinKapattiklari(await sorgular.emrinAcikNumuneleri(db, uretimEmriId), opNo, await acikIstekler(db));
  if (idler.length > 0) await sorgular.numuneleriKilitle(db, idler);
  return idler;
}
export async function ilkParcaNumuneleriniKapat(
  db: Db, g: { numuneler: readonly number[]; karar: 'onay' | 'ret' | 'sapma'; gerekce: string | null; kisiId: number },
): Promise<void> {
  for (const numuneId of g.numuneler) await numuneKarariYaz(db, { numuneId, karar: g.karar, not: kapanisNotu(g.gerekce), kisiId: g.kisiId });
}
