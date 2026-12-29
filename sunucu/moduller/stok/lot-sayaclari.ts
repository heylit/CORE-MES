import { setImmediate as siraBirak } from 'node:timers/promises';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import { isBekliyor, type IsBekliyor } from '#cekirdek/zamanlayici.ts';
import type { LotSayaclari } from '#paylasilan/sozlesme/stok.ts';
import { komutGovdeleri } from '../denetim/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { aileKararlari, aileKayitlari, type AileKarari, karsilastirilacakKokler, malzemeliAdimlar } from '../uretim-emirleri/disari.ts';
import { ayarAcikMi, GECE_IS_KAPSAMI_GUN, GECE_IS_KARSILASTIRMA_SAATI } from './gece-karsilastirma.ts';
import { stoklanirMi } from './kurallar.ts';
import { kolluEmirler, lotSecilenOzeti, lotsuzKararOzeti, lotsuzOzeti, satirOzetleri, type UrunHesabi, urunHesabi, urunOzetleri, yazilamayanOzeti } from './lot-sayaclari-kurallar.ts';
import * as sorgular from './sorgular.ts';

// 5522: lot akışına girmiş işlerde lotun kaç kez kaybolduğu ve stok kuralının kaç kez bozulduğu. Gecede bir kez sayılır, kayıt yazmaz.
export type LotSayaciSonucu = NonNullable<LotSayaclari['sayaclar']>;
const OBEK = 25;
const SAYIM_LOTU_YOLU = '/stok/uretim-lotlari/sayim-lotu';

// SmartES stoktan üst kattadır; yazılamayan sayımlarını sunucu/kablolama bağlar. null: bağlantı kapalı.
export type YazilamayanSayimCozucusu = (db: Db) => Promise<{ isEmriId: number; neden: string }[] | null>;
let yazilamayanCozucu: YazilamayanSayimCozucusu | null = null;
export function yazilamayanSayimCozucusuKaydet(c: YazilamayanSayimCozucusu | null): void { yazilamayanCozucu = c; }

const grupla = <T>(l: readonly T[], anahtar: (x: T) => number | undefined): Map<number, T[]> => {
  const m = new Map<number, T[]>();
  for (const x of l) { const k = anahtar(x); if (k === undefined) continue; const v = m.get(k); if (v === undefined) m.set(k, [x]); else v.push(x); }
  return m;
};
export async function lotSayaclariniHesapla(db: Db, kokler: readonly number[]): Promise<LotSayaciSonucu> {
  const emirKoku = new Map<number, number>(), adimKoku = new Map<number, number>(), nolar = new Map<number, string>(), urunler = new Map<number, number | null>(), kollu = new Set<number>();
  const lotsuz: sorgular.LotsuzIs[] = [], kararlar: AileKarari[] = [], hesaplar: UrunHesabi[] = [];
  for (let i = 0; i < kokler.length; i += OBEK) {
    const hepsi = await aileKayitlari(db, kokler.slice(i, i + OBEK));
    const isaretli = new Set(await sorgular.lotAkisindakiEmirler(db, hepsi.emirler.map((e) => e.id)));
    const girenler = new Set(hepsi.emirler.flatMap((e) => (isaretli.has(e.id) ? [e.kokId] : [])));
    const emirler = hepsi.emirler.filter((e) => girenler.has(e.kokId));
    if (emirler.length === 0) continue;
    const idler = emirler.map((e) => e.id);
    for (const e of emirler) { emirKoku.set(e.id, e.kokId); if (e.id === e.kokId) { nolar.set(e.id, e.no); urunler.set(e.id, e.malzemeNo); } }
    for (const a of hepsi.adimlar) { const k = emirKoku.get(a.emirId); if (k !== undefined) adimKoku.set(a.id, k); }
    const karar = await aileKararlari(db, idler);
    kararlar.push(...karar);
    for (const id of kolluEmirler(emirler, karar)) kollu.add(id);
    lotsuz.push(...await sorgular.lotsuzHareketliIsler(db, { emirler: idler, kokler: emirler.map((e) => e.kokId) }));

    const aileler = [...grupla(emirler, (e) => e.kokId)].filter(([, l]) => l.every((e) => e.durum === 'bitti' || e.durum === 'iptal') && l.some((e) => e.durum === 'bitti'));
    const biten = aileler.flatMap(([, l]) => l), bitenIdler = biten.map((e) => e.id);
    if (biten.length > 0) {
      const urun = (kok: number): number => urunler.get(kok) ?? 0;
      const girisler = new Map((await sorgular.urunGirisleri(db, { emirler: bitenIdler, kokler: biten.map((e) => e.kokId), urunler: biten.map((e) => urun(e.kokId)) })).map((g) => [g.kokId, g]));
      const kartlar = await malzemeOzetleri(db, [...new Set(biten.map((e) => urun(e.kokId)))].filter((id) => id > 0));
      const malzemeli = new Set(await malzemeliAdimlar(db, bitenIdler));
      const adimlar = grupla(hepsi.adimlar, (a) => adimKoku.get(a.id)), hatalilar = grupla(hepsi.hatalilar, (h) => adimKoku.get(h.isEmriId)), kararlari = grupla(karar, (k) => adimKoku.get(k.isEmriId));
      const fasonRed = new Set(await sorgular.fasonRediDonenIsler(db, { emirler: bitenIdler, kokler: biten.map((e) => e.kokId) }));
      for (const [kokId, l] of aileler) hesaplar.push(urunHesabi({
        kokId, emirler: l, adimlar: adimlar.get(kokId) ?? [], hatalilar: hatalilar.get(kokId) ?? [], hareketler: [{ fasonRed: fasonRed.has(kokId) }], kararlar: kararlari.get(kokId) ?? [],
        malzemeli, stoklanir: stoklanirMi(kartlar.get(urun(kokId))?.tur ?? ''), giren: girisler.get(kokId)?.giren ?? '0', sartli: girisler.get(kokId)?.sartli ?? '0',
      }));
    }
    await siraBirak();
  }
  const kapsam = { emirler: [...emirKoku.keys()], kokler: [...emirKoku.values()] };
  const yazilamayan = yazilamayanCozucu === null ? null : await yazilamayanCozucu(db);
  return {
    bakilan: nolar.size, gun: GECE_IS_KAPSAMI_GUN,
    lotsuz: lotsuzOzeti(lotsuz, nolar),
    ...satirOzetleri(await sorgular.lotSayaciSatirlari(db, kapsam), kollu, urunler, nolar),
    lotSecilen: lotSecilenOzeti(await komutGovdeleri(db, { yol: SAYIM_LOTU_YOLU, gun: GECE_IS_KAPSAMI_GUN }), emirKoku, nolar),
    lotsuzKarar: lotsuzKararOzeti(await sorgular.kararsizLotlar(db, kapsam), kararlar, nolar),
    yazilamayan: yazilamayan === null ? null : yazilamayanOzeti(yazilamayan, adimKoku, nolar),
    ...urunOzetleri(hesaplar, nolar),
  };
}

let sonuc: { gun: string; zaman: string; sayaclar: LotSayaciSonucu } | null = null;
// Bütün okumalar tek anlık görüntüdendir. Hata eski sonucu bırakır: ekran sayıların eski olduğunu söyler.
export async function lotSayaclariIsi(vt: Pick<Veritabani, 'okumaTx'>, saat = GECE_IS_KARSILASTIRMA_SAATI): Promise<IsBekliyor | undefined> {
  sonuc = await vt.okumaTx(async (db) => {
    if (!(await ayarAcikMi(db))) return null;
    const { gun, zaman } = await sorgular.geceGunu(db, saat);
    return sonuc?.gun === gun ? sonuc : { gun, zaman, sayaclar: await lotSayaclariniHesapla(db, (await karsilastirilacakKokler(db, GECE_IS_KAPSAMI_GUN)).map((k) => k.id)) };
  });
  return sonuc === null ? isBekliyor('Gece iş ve stok karşılaştırması ayarı kapalı') : undefined;
}
// null: ayar kapalı; bellekteki eski sonuç da gösterilmez.
export async function lotSayaclari(db: Db, saat = GECE_IS_KARSILASTIRMA_SAATI): Promise<LotSayaclari | null> {
  if (!(await ayarAcikMi(db))) return null;
  if (sonuc === null) return { zaman: null, guncel: false, sayaclar: null };
  const s = sonuc;
  return { zaman: s.zaman, guncel: s.gun === (await sorgular.geceGunu(db, saat)).gun, sayaclar: s.sayaclar };
}
export function lotSayaclariniUnut(): void { sonuc = null; }
