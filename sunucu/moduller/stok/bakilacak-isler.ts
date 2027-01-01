import { setImmediate as siraBirak } from 'node:timers/promises';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import type { BakilacakIs, BakilacakIslerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { acikHatalilar, aileSayimKayitlari, butunKokler, eksikKalanDallar, emirNolari } from '../uretim-emirleri/disari.ts';
import { atlananSatirlari, donenMalzemeSatiri, eksikDalSatiri, eksikTeslimSatiri, gecenSatiri, girmeyenSatiri, islemeyenLotSatiri, kararBekleyeniDus, karisanSatiri, kirmizisizUrunSatiri, onceMi, satirSirasi } from './bakilacak-isler-kurallar.ts';
import { GECE_IS_KARSILASTIRMA_SAATI } from './gece-karsilastirma.ts';
import { emirAilesi } from './servis/kol-emri.ts';
import * as sorgular from './sorgular.ts';

// 5515: yazılım hatasından etkilenmiş olabilecek işler. Gecede bir kez hesaplanır, kayıt yazmaz; iki ekran (Kalite Merkezi, Defter farkları) aynı sonucu okur.
// Grup boyu sorgunun okuma sınırındandır: karar geçişi hesabı iş sayısının karesiyle büyür.
const GRUP = 300;
export const BAKILACAK_IS_SINIRI = 500;

// Uygunsuzluklar Kalite Merkezi'nindir; stok onu ithal edemez, bağı sunucu/kablolama kurar. birakti: "olduğu gibi kullan" ya da tamir kararıyla kapanmış;
// hareketler: bırakan kararın stoktan ayırmış olduğu hareketler. Kayıtlar yeniden eskiye sıralıdır, lot büyük harflidir.
export interface LotUygunsuzlugu { no: string; lot: string; birakti: boolean; hareketler: number[] }
export type LotUygunsuzluklariCozucusu = (db: Db) => Promise<LotUygunsuzlugu[]>;
let uygunsuzlukCozucu: LotUygunsuzluklariCozucusu | null = null;
export function lotUygunsuzluklariCozucusuKaydet(c: LotUygunsuzluklariCozucusu | null): void { uygunsuzlukCozucu = c; }

type Satir = Omit<BakilacakIs, 'emirNo' | 'birim' | 'once'>;
export async function bakilacakIsleriHesapla(db: Db, grup = GRUP): Promise<BakilacakIs[]> {
  const kayitlar = uygunsuzlukCozucu === null ? [] : await uygunsuzlukCozucu(db);
  const birakan = kayitlar.flatMap((k) => k.hareketler);
  const kokler = await butunKokler(db);
  const eksikler = await sorgular.eksikTeslimdenDusenler(db);
  const yanlisDusulen = (d: sorgular.DonusAkisi): number => eksikler.filter((x) => x.emirId === d.emirId && x.malzemeId === d.malzemeId && x.yer === d.yer && x.hedef === d.hedef).reduce((t, x) => t + Number(x.miktar ?? 0), 0);
  const donenler = (await sorgular.donusAkislari(db)).flatMap((d) => donenMalzemeSatiri(d, yanlisDusulen(d)) ?? []);
  const satirlar: Satir[] = [...(await sorgular.islemeyenLotlar(db, kayitlar)).map(islemeyenLotSatiri), ...eksikler.map(eksikTeslimSatiri), ...donenler];
  satirlar.push(...(await eksikKalanDallar(db)).map(eksikDalSatiri));
  satirlar.push(...await atlananlar(db), ...await kirmizisizUrunler(db));
  for (let i = 0; i < kokler.length; i += grup) {
    const grubun = kokler.slice(i, i + grup), aileler = await aileSayimKayitlari(db, grubun);
    satirlar.push(...(await sorgular.karisanIsler(db, aileler)).map(karisanSatiri));
    const hatalilar = await acikHatalilar(db, grubun), lotlar = await sorgular.hataliLotlari(db, hatalilar.map((h) => h.id));
    const gecen = kararBekleyeniDus(await sorgular.gecenIsler(db, aileler, birakan), hatalilar.map((h) => ({ ...h, lotlar: lotlar.filter((l) => l.kayitId === h.id).map((l) => l.lot) })));
    // Parçayı kullanan öteki iş başka grupta olabilir.
    const kullanan = await emirNolari(db, gecen.flatMap((g) => g.yerler.flatMap((y) => y.isler ?? [])));
    satirlar.push(...gecen.map((g) => gecenSatiri(g, kullanan)));
    satirlar.push(...(await sorgular.girmeyenUrunler(db, aileler.isler)).map(girmeyenSatiri));
    await siraBirak();
  }
  const nolar = await emirNolari(db, satirlar.flatMap((s) => (s.emirId === null ? [] : [s.emirId])));
  const kartlar = await malzemeOzetleri(db, [...new Set(satirlar.flatMap((s) => (s.malzemeId === null ? [] : [s.malzemeId])))]);
  return satirlar.map((s) => ({ ...s, once: onceMi(s.neden), emirNo: s.emirId === null ? null : nolar.get(s.emirId) ?? null, birim: s.malzemeId === null ? null : kartlar.get(s.malzemeId)?.birim ?? null })).sort(satirSirasi);
}

let sonuc: { gun: string; zaman: string; satirlar: BakilacakIs[] } | null = null;
// Bütün okumalar tek anlık görüntüdendir. Hata eski sonucu bırakır: yarım liste gösterilmez, ekran listenin eski olduğunu söyler.
export async function bakilacakIslerIsi(vt: Pick<Veritabani, 'okumaTx'>, saat = GECE_IS_KARSILASTIRMA_SAATI): Promise<void> {
  sonuc = await vt.okumaTx(async (db) => {
    const { gun, zaman } = await sorgular.geceGunu(db, saat);
    return sonuc?.gun === gun ? sonuc : { gun, zaman, satirlar: await bakilacakIsleriHesapla(db) };
  });
}
export async function bakilacakIsler(db: Db, saat = GECE_IS_KARSILASTIRMA_SAATI): Promise<BakilacakIslerCevabi> {
  if (sonuc === null) return { zaman: null, guncel: false, satirSayisi: 0, satirlar: [] };
  const s = sonuc;
  return { zaman: s.zaman, guncel: s.gun === (await sorgular.geceGunu(db, saat)).gun, satirSayisi: s.satirlar.length, satirlar: s.satirlar.slice(0, BAKILACAK_IS_SINIRI) };
}
export function bakilacakIsleriUnut(): void { sonuc = null; }

// Aile bir kez yazılır: ürün, eksinin kapandığı kolun katıldığı işte olabilir.
async function kirmizisizUrunler(db: Db): Promise<Satir[]> {
  const kapananlar = await sorgular.kirmiziylaKapananlar(db);
  if (kapananlar.length === 0) return [];
  const { uyeler, ustleri } = await emirAilesi(db, kapananlar), koku = (e: number): number => ustleri(e).at(-1) ?? e;
  const aileler = new Map(kapananlar.map((emirId) => [koku(emirId), emirId]));
  return (await sorgular.kirmiziyaAlinamayanlar(db, [...aileler].map(([kok, emirId]) => ({ emirId, emirler: [...new Set([kok, ...kapananlar, ...uyeler])].filter((e) => koku(e) === kok) })))).map(kirmizisizUrunSatiri);
}
async function atlananlar(db: Db): Promise<ReturnType<typeof atlananSatirlari>> {
  const kirmizilar = await sorgular.duranKirmizilar(db);
  if (kirmizilar.length === 0) return [];
  const emirler = [...new Set(kirmizilar.map((k) => k.emirId))], { uyeler, ustleri } = await emirAilesi(db, emirler);
  const koku = (e: number): number => ustleri(e).at(-1) ?? e;
  const eksiler = await sorgular.islerinAcikEksileri(db, [...new Set([...emirler, ...uyeler])], [...new Set(kirmizilar.map((k) => k.malzemeId))]);
  const ilerleyen = await sorgular.kirmiziOlmadanIlerleyenler(db, eksiler.map((e) => ({ ...e, emirler: [e.emirId, ...uyeler.filter((x) => x !== e.emirId && koku(x) === koku(e.emirId))] })));
  return atlananSatirlari(kirmizilar, eksiler.filter((_e, n) => ilerleyen.has(n)), koku);
}
