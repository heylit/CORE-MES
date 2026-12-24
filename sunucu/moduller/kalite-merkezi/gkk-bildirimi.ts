import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { KmGirisKaydi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { gkkTalepBilgileri } from '../satin-alma/disari.ts';
import { fasonGkkOzeti, girisKontroluSatirlari, type gkkBelgesi } from '../stok/disari.ts';
import { fasonGkkAnahtari, fasonGkkBaglamlari, isEmriOzeti } from '../uretim-emirleri/disari.ts';
import {
  fasonGkkEpostasi, gkkKarariAdi, hataliLotEpostasi, kabulEpostasi, kabulEpostasiGerekirMi, kabulKayitNo, kararBekleyenEpostasi, kararEpostasi, type GkkLotu,
} from './gkk-epostasi-kurallar.ts';
import { iadeOnaySonucu } from './iade-karari-kurallar.ts';

// 4686: giriş kontrolünün sonucu. Hatalı lot anında, kabul belgenin bekleyen lotu kalmayınca bir kez, kalite kararı verilince duyurulur;
// hatalı lot ayrıca karar verecek kaliteye görev açar. Çağıran mal kabul belgesini kilitli tutar (`gkkBelgesi`).
type Belge = NonNullable<Awaited<ReturnType<typeof gkkBelgesi>>>;
const lotKaynagi = (id: number, asama: 'gkk' | 'karar'): string => `mal-kabul-satiri:${String(id)}:${asama}`;
const malzemeAdi = (x: GkkLotu): string => x.malzemeAd ?? x.malzemeKod ?? 'malzeme';

// Siparişsiz kabulde talep yoktur; o zaman yalnız türün alıcıları alır.
async function talepEdenler(db: Db, satirIdler: readonly number[]): Promise<number[]> {
  const siparisSatirlari = (await girisKontroluSatirlari(db, satirIdler)).flatMap((x) => (x.siparisSatirId === null ? [] : [x.siparisSatirId]));
  return [...new Set([...(await gkkTalepBilgileri(db, siparisSatirlari)).values()].flatMap((t) => (t.talepEdenKisiId === null ? [] : [t.talepEdenKisiId])))];
}
const ortak = (belge: Belge, kullanici: Kullanici) => ({ tur: 'kalite-merkezi.gkk-yapildi' as const, yol: `/stok/mal-kabul/${String(belge.id)}` as const, haric: kullanici.id });

export async function gkkYapildiBildir(db: Db, kullanici: Kullanici, belge: Belge, lotlar: readonly KmGirisKaydi[], id: number): Promise<void> {
  const lot = lotlar.find((x) => x.malKabulSatirId === id);
  if (lot?.durum === 'karar_bekliyor') {
    const metin = `${lot.hataliMiktar ?? ''} ${lot.birim ?? ''} hatalı, ${lot.malKabulNo}. Kalite kararı bekliyor.`.trim();
    await bildirimGonder(db, {
      ...ortak(belge, kullanici), kayitNo: lot.gkkNo, baslik: `GKK hatalı: ${malzemeAdi(lot)}`.slice(0, 200), metin, kaynakKimlik: lotKaynagi(id, 'gkk'),
      kisiler: await talepEdenler(db, [id]), eposta: { ayrinti: hataliLotEpostasi(lot, kullanici.ad) },
    });
    await bildirimGonder(db, {
      tur: 'kalite-merkezi.gkk-karar-bekliyor', kayitNo: lot.gkkNo, baslik: `GKK kararı bekliyor: ${malzemeAdi(lot)}`.slice(0, 200), metin, haric: kullanici.id,
      kaynakKimlik: lotKaynagi(id, 'karar'), eposta: { ayrinti: kararBekleyenEpostasi(lot, kullanici.ad) },
    });
  }
  if (!kabulEpostasiGerekirMi(lotlar)) return;
  await bildirimGonder(db, {
    ...ortak(belge, kullanici), kayitNo: kabulKayitNo(lotlar, belge.no), baslik: `GKK yapıldı: ${lotlar.length === 1 && lot !== undefined ? malzemeAdi(lot) : belge.no}`.slice(0, 200),
    metin: `${belge.no} belgesinin giriş kontrolü bitti.`, kaynakKimlik: `mal-kabul:${String(belge.id)}`, kisiler: await talepEdenler(db, belge.satirIdler),
    eposta: { ayrinti: kabulEpostasi(lotlar, kullanici.ad) },
  });
}

export async function gkkKarariBildir(db: Db, kullanici: Kullanici, belge: Belge, lot: KmGirisKaydi): Promise<void> {
  const id = lot.malKabulSatirId;
  const sonuc = lot.iadeKarari ? iadeOnaySonucu(lot.iadeKarari.satirlar) : lot.karar === 'red' ? 'reddedildi' : 'onaylandi';
  await bildirimKapat(db, { tur: 'kalite-merkezi.gkk-karar-bekliyor', kaynakKimlik: lotKaynagi(id, 'karar'), karar: { sonuc, kisiId: kullanici.id } });
  await bildirimGonder(db, {
    ...ortak(belge, kullanici), kayitNo: lot.gkkNo, baslik: `GKK kararı: ${malzemeAdi(lot)}`.slice(0, 200),
    metin: `${lot.karar === null ? '' : `${gkkKarariAdi(lot)}: `}${lot.hataliMiktar ?? ''} ${lot.birim ?? ''}, ${lot.malKabulNo}.`, kaynakKimlik: lotKaynagi(id, 'karar'),
    kisiler: await talepEdenler(db, [id]), eposta: { ayrinti: kararEpostasi(lot, kullanici.ad) },
  });
}

// Fason adımının karar bekleyen dönüşü kalmadı; sayılar adımın bütün dönüşlerinin toplamıdır. Sonraki dönüşün kontrolü bitince yeniden gider.
export async function fasonGkkBildir(db: Db, kullanici: Kullanici, isEmriId: number): Promise<void> {
  const is = await isEmriOzeti(db, isEmriId);
  if (is === null) return;
  const o = await fasonGkkOzeti(db, isEmriId);
  const b = (await fasonGkkBaglamlari(db, [is])).get(fasonGkkAnahtari(is));
  const firmaId = b?.firmaId ?? null;
  const ayrinti = fasonGkkEpostasi({
    opNo: is.opNo, adimAdi: is.ad, firma: firmaId === null ? null : (await firmaAdlari(db, [firmaId])).get(firmaId) ?? null, parcaNo: b?.parcaNo ?? null, parcaAd: b?.parcaAd ?? null,
    kabul: o.serbest, sartli: o.sartli, red: o.red, yapan: kullanici.ad,
  });
  await bildirimGonder(db, {
    tur: 'kalite-merkezi.fason-gkk-yapildi', kayitNo: is.emirNo, baslik: `Fason GKK yapıldı: ${is.emirNo} · OP ${String(is.opNo)}`.slice(0, 200),
    metin: `Kabul ${String(o.serbest ?? '-')}, şartlı ${String(o.sartli ?? '-')}, ret ${String(o.red ?? '-')} adet.`, haric: kullanici.id,
    kaynakKimlik: `fason:${String(isEmriId)}:${String((o.serbest ?? 0) + (o.sartli ?? 0) + (o.red ?? 0))}`, eposta: { ayrinti },
  });
}
