import type { Db } from '#cekirdek/db.ts';
import { KM_KARAR_OZETI_SINIRI, type KmFasonOzeti, type KmGirisOzeti, type KmKararOzetleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { siparisSatirlari } from '../../satin-alma/disari.ts';
import { girisKontroluSatirlari, iadeSatirlari } from '../../stok/disari.ts';
import { emirParcalari, hataliKararOzetleri } from '../../uretim-emirleri/disari.ts';
import { fasonGkkYapilanlar } from '../fason-giris.ts';
import { girisSonucu, iadeKararMetni } from '../iade-karari-kurallar.ts';
import { type IadeKarariHam, iadeKararlari } from '../sorgular.ts';
import * as sorgular from './sorgular.ts';

// Sınırdan bir fazlası okunur: fazlası varsa liste kesilmiştir.
const kes = <T>(l: readonly T[], sinir: number): { satirlar: T[]; kesildi: boolean } => ({ satirlar: l.slice(0, sinir), kesildi: l.length > sinir });
const varOlan = <T>(l: readonly (T | null)[]): T[] => l.filter((x): x is T => x !== null);

async function girisler(db: Db, gkkler: readonly sorgular.GirisSatiri[]): Promise<KmGirisOzeti[]> {
  const satirlar = new Map((await girisKontroluSatirlari(db, gkkler.map((g) => g.satirId))).map((s) => [s.malKabulSatirId, s]));
  const okunan = [...satirlar.values()];
  const iadeIdler = okunan.flatMap((s) => (s.malKabulTuru === 'iade' ? [s.malKabulSatirId] : []));
  const adetliler = new Map<number, IadeKarariHam[]>();
  for (const k of await iadeKararlari(db, iadeIdler)) adetliler.set(k.malKabulSatirId, [...(adetliler.get(k.malKabulSatirId) ?? []), k]);
  const iadeler = await iadeSatirlari(db, iadeIdler);
  const malzemeler = await malzemeOzetleri(db, okunan.map((s) => s.malzemeId));
  const siparisler = new Map((await siparisSatirlari(db, varOlan(okunan.map((s) => s.siparisSatirId)))).map((s) => [s.id, s]));
  const kapananlar = gkkler.flatMap((g) => {
    const s = satirlar.get(g.satirId);
    if (s === undefined) return [];
    const tek = g.karar === null ? null : { karar: g.karar, ncrNo: g.ncrNo, kisiId: g.kararKisiId, zaman: g.kararZaman };
    const adetli = adetliler.get(g.satirId) ?? [];
    const { durum, adetliKarar } = girisSonucu(s.malKabulTuru === 'iade', g, tek, adetli);
    if (durum !== 'kapandi') return [];
    return [{ g, s, adetli, karar: tek ?? (adetliKarar === null ? null : { karar: adetliKarar.ozet.karar, ncrNo: adetliKarar.son.ncrNo, kisiId: adetliKarar.son.kisiId, zaman: adetliKarar.son.zaman }) }];
  });
  const kisiler = await kisiAdlari(db, [...new Set(kapananlar.flatMap((k) => varOlan([k.g.kisiId, k.karar?.kisiId ?? null])))]);
  return kapananlar.map(({ g, s, adetli, karar }) => {
    const m = malzemeler.get(s.malzemeId), sp = s.siparisSatirId === null ? undefined : siparisler.get(s.siparisSatirId);
    return {
      malKabulSatirId: g.satirId, gkkNo: g.gkkNo, malKabulNo: s.malKabulNo, iade: s.malKabulTuru === 'iade', malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null, birim: m?.birim ?? null,
      partiEtiketi: s.partiEtiketi, tedarikciAdi: sp?.tedarikciAdi ?? null, musteriAdi: iadeler.get(g.satirId)?.musteriAdi ?? null, siparisNo: sp?.siparisNo ?? null, miktar: s.miktar,
      kabulMiktar: g.kabulMiktar, hataliMiktar: g.hataliMiktar, gkkKisiAd: kisiler.get(g.kisiId) ?? null, gkkZaman: g.zaman,
      karar: karar?.karar ?? null, ncrNo: karar?.ncrNo ?? null, kararKisiAd: karar?.kisiId == null ? null : kisiler.get(karar.kisiId) ?? null, kararZaman: karar?.zaman ?? null,
      iadeKarari: adetli.length === 0 ? null : { ozet: iadeKararMetni(adetli, m?.birim ?? null) || null, satirlar: adetli.map((a) => ({ karar: a.karar, miktar: a.miktar, saglam: a.saglam })) },
    };
  });
}

async function fasonlar(db: Db, sinir: number): Promise<KmFasonOzeti[]> {
  const kararlar = await fasonGkkYapilanlar(db, { baslangic: '2000-01-01', bitis: '9999-12-31', sinir });
  const parcalar = await emirParcalari(db, kararlar.map((k) => k.uretimEmriId));
  return kararlar.map((k) => ({ ...k, parcaNo: parcalar.get(k.uretimEmriId)?.parcaNo ?? null, parcaAd: parcalar.get(k.uretimEmriId)?.parcaAd ?? null }));
}

// Yetki denetlemez: uç denetler. Sınır yalnız denemede verilir.
export async function kararOzetleri(db: Db, sinir: number = KM_KARAR_OZETI_SINIRI): Promise<KmKararOzetleriCevabi> {
  const gkkler = kes(await sorgular.sonGirisler(db, sinir + 1), sinir);
  const fason = kes(await fasonlar(db, sinir + 1), sinir);
  const hatalilar = kes(await hataliKararOzetleri(db, sinir + 1), sinir);
  return {
    girisler: await girisler(db, gkkler.satirlar), fason: fason.satirlar, hatalilar: hatalilar.satirlar,
    kesilen: [...(gkkler.kesildi ? ['giris' as const] : []), ...(fason.kesildi ? ['fason' as const] : []), ...(hatalilar.kesildi ? ['hatali' as const] : [])],
  };
}
