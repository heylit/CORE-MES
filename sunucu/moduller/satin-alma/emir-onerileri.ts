import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import type { EmirOnerileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { kisininMalzemeCizimleri } from '../belge-merkezi/disari.ts';
import { malzemeOzetleri, musterininKartlari } from '../malzemeler/disari.ts';
import { bilesenIkameleri, emirDurumlari, emirlerinIsEmriIdleri, emirNolari, emrinParcaRevizyonu, ihtiyaciBitenEmirler, isEmriOzetleri, uretimEmriOzeti, ustKayitAtalari } from '../uretim-emirleri/disari.ts';
import { alimEmriHali, bekleyenPaylari, emirOnerisi, planinIlkGunu, type AcikAlim, type EmirIhtiyaciGirdisi } from './emir-onerisi-kurallar.ts';
import { emirAcikMi, ILETILER, onTalepGorur } from './kurallar.ts';
import { canliYerlesimler, fasonOnTalepleri } from './servis.ts';
import { acikAlimlar, giristeBekleyenAlimlar } from './sorgular.ts';

// 5442: talepte emir seçilince önerilen malzeme ve hizmet. Emirlerin ihtiyacı Reçete ve Rota'da, girişte karar bekleyen mal stoktadır; ikisi de
// satın almayı ithal ettiği için bağları kablolama kurar.
export type EmirIhtiyaciCozucusu = (db: Db) => Promise<readonly (EmirIhtiyaciGirdisi & { uyarilar: readonly string[] })[]>;
export type GiristeBekleyenCozucusu = (db: Db) => Promise<ReadonlyMap<number, number>>;
let ihtiyacCozucu: EmirIhtiyaciCozucusu | null = null;
let bekleyenCozucu: GiristeBekleyenCozucusu | null = null;
export function emirIhtiyaciCozucusuKaydet(cozucu: EmirIhtiyaciCozucusu | null): void { ihtiyacCozucu = cozucu; }
export function giristeBekleyenCozucusuKaydet(cozucu: GiristeBekleyenCozucusu | null): void { bekleyenCozucu = cozucu; }

const STOK_OKUMA: readonly string[] = ['sayfa.stok', ...STOK_ISLEMLERI];
const okur = (k: Kullanici, islemler: readonly string[]): boolean => islemler.some((i) => k.islemler.includes(i as never));

// Bağ yoksa hata: karar bekleyen mal görünmezse aynı malzeme ikinci kez istenir.
async function bekleyenAlimlar(db: Db, kartlar: ReadonlySet<number>, emirler: ReadonlySet<number>, birimler: ReadonlyMap<number, string | null>): Promise<AcikAlim[]> {
  if (bekleyenCozucu === null) throw new Error('Girişte karar bekleyen mal bağı kurulmamış (sunucu/kablolama/satin-alma.ts).');
  const bekleyen = await bekleyenCozucu(db);
  return bekleyenPaylari(await giristeBekleyenAlimlar(db, [...bekleyen.keys()]), bekleyen)
    .filter((x) => (x.kartNo !== null && kartlar.has(x.kartNo)) || (x.emirId !== null && emirler.has(x.emirId)))
    // Stok miktarı kartın stok birimindedir.
    .map((x) => ({ tur: 'kalite', no: x.no, kartNo: x.kartNo, istenenKartNo: x.istenenKartNo, birim: (x.kartNo === null ? null : birimler.get(x.kartNo)) ?? '', emirId: x.emirId, miktar: x.miktar, termin: null }));
}

async function ilkGun(db: Db, emirId: number): Promise<string | null> {
  const adimlar = [...(await isEmriOzetleri(db, (await emirlerinIsEmriIdleri(db, [emirId])).get(emirId) ?? [])).values()].filter((i) => i.durum !== 'tamam' && i.durum !== 'iptal').map((i) => i.id);
  return planinIlkGunu(adimlar, await canliYerlesimler(db, adimlar), (an) => tesisGunu(new Date(an)));
}

async function malzemeOnerisi(db: Db, k: Kullanici, emirId: number): Promise<EmirOnerileriCevabi['malzeme']> {
  if (!okur(k, ADIMLI_OKUMA_ISLEMLERI)) return { durum: 'yetki-yok' };
  if (ihtiyacCozucu === null) throw new Error('Emir ihtiyacı bağı kurulmamış (sunucu/kablolama/satin-alma.ts).');
  const ihtiyaclar = await ihtiyacCozucu(db);
  const kendi = ihtiyaclar.find((x) => x.emirId === emirId);
  if (kendi === undefined || !kendi.hesaplandi) return { durum: 'hesaplanamadi' };
  const istenen = kendi.kalemler.map((x) => x.malzemeNo);
  const hesaplananlar = ihtiyaclar.filter((x) => x.hesaplandi).map((x) => x.emirId);
  const emirIkameleri = await bilesenIkameleri(db, hesaplananlar);
  // İkame edilmiş kartla yapılan alım da istenen kartın alımıdır; başka emirlerinki ortak toplama girer.
  const kartlar = new Set([...istenen, ...emirIkameleri.filter((x) => istenen.includes(x.anaMalzemeNo)).map((x) => x.alternatifMalzemeNo)]);
  const satirlar = await acikAlimlar(db, [...kartlar], [emirId]);
  const tumKartlar = [...new Set([...kartlar, ...satirlar.flatMap((x) => (x.kartNo === null ? [] : [x.kartNo]))])];
  const stokBirimleri = new Map([...(await malzemeOzetleri(db, tumKartlar))].map(([no, m]) => [no, m.birim]));
  const alimlar: AcikAlim[] = [...satirlar.map((x) => ({ ...x, miktar: Number(x.miktar) })), ...(await bekleyenAlimlar(db, kartlar, new Set([emirId]), stokBirimleri))];
  const baglilar = [...new Set(alimlar.flatMap((x) => (x.emirId === null ? [] : [x.emirId])))];
  const durumlar = await emirDurumlari(db, baglilar);
  const oneri = emirOnerisi({
    emirId, ihtiyaclar, alimlar, birimler: stokBirimleri, ustKayitlar: await ustKayitAtalari(db, hesaplananlar), ikameler: emirIkameleri,
    acikEmirler: new Set(baglilar.filter((id) => { const d = durumlar.get(id); return d !== undefined && d !== 'bitti' && d !== 'iptal'; })),
  });
  const ozetler = await malzemeOzetleri(db, [...new Set([...istenen, ...oneri.listeDisi.map((x) => x.kartNo)])]);
  // Müşterinin göndereceği malzeme satın alınmaz; eksiği "Müşteriden beklenen" listesindedir.
  const musterinin = await musterininKartlari(db, istenen);
  const beklenen = oneri.malzemeler.filter((x) => musterinin.has(x.malzemeNo) && x.miktar > 0).map((x) => `${ozetler.get(x.malzemeNo)?.kod ?? String(x.malzemeNo)} müşterinin göndereceği malzeme; satın alınmaz.`);
  const stokGorur = okur(k, STOK_OKUMA);
  const alimEmirleri = [...new Set(oneri.malzemeler.flatMap((x) => x.baskaAlimlar.map((a) => a.emirId)))];
  const [alimEmriNolari, ihtiyaciBitenler] = [await emirNolari(db, alimEmirleri), await ihtiyaciBitenEmirler(db, alimEmirleri)];
  return {
    durum: 'hesaplandi', gerekenTarih: await ilkGun(db, emirId), uyarilar: [...kendi.uyarilar, ...beklenen], kartsiz: oneri.kartsiz,
    satirlar: oneri.malzemeler.filter((x) => !musterinin.has(x.malzemeNo)).map(({ malzemeNo, gereken, verilen, stoktan, baskaAlimlar, dusulen, ...x }) => {
      const m = ozetler.get(malzemeNo);
      return {
        malzeme: { no: malzemeNo, kod: m?.kod ?? String(malzemeNo), ad: m?.ad ?? '' }, birim: m?.birim ?? '', ...x,
        ...(stokGorur ? { hesap: { gereken, verilen, stoktan } } : {}),
        ...(baskaAlimlar.length === 0 ? {} : { baskaAlimlar: { dusulen, satirlar: baskaAlimlar.map(({ emirId: id, ...a }) => ({
          ...a, emirNo: alimEmriNolari.get(id) ?? `#${String(id)}`, emirHali: alimEmriHali(durumlar.get(id), ihtiyaciBitenler.has(id)),
        })) } }),
      };
    }),
    // Hizmet kartı emrin malzeme listesinde zaten olmaz.
    listeDisi: oneri.listeDisi.flatMap(({ kartNo, ...x }) => { const m = ozetler.get(kartNo); return m === undefined || m.tur === 'hizmet' ? [] : [{ kod: m.kod, ...x }]; }),
  };
}

// Parçanın kişinin gördüğü çizimlerinden biri emre sabitlenmişse revizyonu; çizim okuyamayana hiçbir şey dönmez.
async function sabitCizim(db: Db, k: Kullanici, emirId: number, malzemeNo: number | null): Promise<EmirOnerileriCevabi['sabitCizim']> {
  const sabit = malzemeNo === null ? null : await emrinParcaRevizyonu(db, emirId);
  if (sabit === null || malzemeNo === null) return null;
  const gorulen = (await kisininMalzemeCizimleri(db, k, [malzemeNo])).get(malzemeNo) ?? [];
  return gorulen.some((c) => c.belgeId === sabit.belgeId) ? { belgeId: sabit.belgeId, revizyonId: sabit.revizyonId, revKodu: sabit.kod } : null;
}

export async function emirOnerileri(db: Db, k: Kullanici, emirId: number): Promise<EmirOnerileriCevabi> {
  const e = await uretimEmriOzeti(db, emirId);
  if (e === null || e.ustKayit || !emirAcikMi(e.durum)) throw bulunamadi(ILETILER.emirKapali);
  return {
    emirId, emirNo: e.emirNo,
    malzeme: await malzemeOnerisi(db, k, emirId),
    hizmet: onTalepGorur(k.islemler) ? (await fasonOnTalepleri(db, emirId)).onTalepler : null,
    sabitCizim: await sabitCizim(db, k, emirId, e.malzemeNo),
  };
}
