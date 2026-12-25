import type { Db } from '#cekirdek/db.ts';
import { oncekiAdim } from './is-emri-servis.ts';
import { adimOnculleri, canliGidisler, fasonMu } from './kurallar.ts';
import * as s from './sorgular.ts';

// 5136: parçayı depoya düşüren son kayıt (an ve yazan); Depo işlerinin "ne zaman, kimden" bilgisi. Kaydı olmayan kimlik haritada yoktur.
export interface SonKayit { zaman: string; kisiId: number }
const yeni = (l: readonly (SonKayit | undefined)[]): SonKayit | undefined =>
  l.reduce<SonKayit | undefined>((a, b) => (b !== undefined && (a === undefined || Date.parse(b.zaman) > Date.parse(a.zaman)) ? b : a), undefined);

// Adımın son sağlam girişi; fason adımın sayımı yoktur, orada son dönüşüdür.
async function adimKayitlari(db: Db, adimlar: readonly s.IsEmriSatiri[]): Promise<Map<number, SonKayit>> {
  const sayim = await s.sonSaglamGirisleriGetir(db, adimlar.map((a) => a.id));
  const donus = (await s.fasonHareketleriGetir(db, adimlar.filter((a) => fasonMu(a)).map((a) => a.id))).filter((h) => h.yon === 'donus' && h.adet > 0);
  const sonuc = new Map<number, SonKayit>();
  for (const { isEmriId, zaman, kisiId } of [...sayim, ...donus]) sonuc.set(isEmriId, yeni([sonuc.get(isEmriId), { zaman, kisiId }])!);
  return sonuc;
}

// Verilen adımlara parça getiren son kayıt: öncüllerinin en yenisi. İlk adımda (öncül yok) kayıt yoktur.
export async function adimaGelenSonUretim(db: Db, adimlar: readonly { isEmriId: number; uretimEmriId: number }[]): Promise<Map<number, SonKayit>> {
  if (adimlar.length === 0) return new Map();
  const hepsi = (await s.isEmirleriGetir(db, [...new Set(adimlar.map((a) => a.uretimEmriId))])).filter((i) => i.durum !== 'iptal');
  const onculler = new Map(adimlar.map(({ isEmriId, uretimEmriId }) => {
    const kendi = hepsi.filter((i) => i.uretimEmriId === uretimEmriId);
    const adim = kendi.find((i) => i.id === isEmriId);
    return [isEmriId, adim === undefined ? [] : adim.onculler === null ? [oncekiAdim(kendi, adim)].filter((o) => o !== undefined) : adimOnculleri(kendi, adim).map((o) => o.adim)] as const;
  }));
  const kayitlar = await adimKayitlari(db, [...onculler.values()].flat());
  return new Map([...onculler].flatMap(([id, l]) => { const k = yeni(l.map((o) => kayitlar.get(o.id))); return k === undefined ? [] : [[id, k] as const]; }));
}

// Emrin ürününü çıkaran son kayıt: son adımınındır.
export async function emirlerinSonUretimi(db: Db, emirIdleri: readonly number[]): Promise<Map<number, SonKayit>> {
  if (emirIdleri.length === 0) return new Map();
  const sonAdimlar = new Map<number, s.IsEmriSatiri>();
  for (const i of await s.isEmirleriGetir(db, [...new Set(emirIdleri)])) {
    if (i.durum !== 'iptal' && i.sira > (sonAdimlar.get(i.uretimEmriId)?.sira ?? -1)) sonAdimlar.set(i.uretimEmriId, i);
  }
  const kayitlar = await adimKayitlari(db, [...sonAdimlar.values()]);
  return new Map([...sonAdimlar].flatMap(([emirId, a]) => { const k = kayitlar.get(a.id); return k === undefined ? [] : [[emirId, k] as const]; }));
}

// Fason adımın firmaya son duran gidişi (tamamı ters edilen sayılmaz).
export async function sonFasonGidisleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, SonKayit>> {
  if (isEmriIdleri.length === 0) return new Map();
  const sonuc = new Map<number, SonKayit>();
  for (const h of canliGidisler(await s.fasonHareketleriGetir(db, isEmriIdleri))) sonuc.set(h.isEmriId, yeni([sonuc.get(h.isEmriId), { zaman: h.zaman, kisiId: h.kisiId }])!);
  return sonuc;
}
