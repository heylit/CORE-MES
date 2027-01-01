import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { donusGkkdaMetni } from '#paylasilan/fason-kontrol.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type {
  KmFasonGkkKarari, KmFasonGkkKararCevabi, KmFasonGkkOzetiCevabi, KmFasonGkkSatiri, KmKaynaktaMuayeneSatiri,
} from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { malzemeSatinAlmaAyrintilari } from '../malzemeler/disari.ts';
import { kararinEtiketleri } from './karar-etiketi/kurallar.ts';
import { fasonGkkBildir } from './gkk-bildirimi.ts';
import { isKunyeleri } from './giris-kunyesi.ts';
import { fasonGkkDurumu, fasonGkkKarari, fasonGkkKararHareketleri, fasonGkkOzeti, fasonGkkSatirlari, kapanisUyarilariAl, kararHareketlerininSatirlari } from '../stok/disari.ts';
import {
  donenParcaHali, fasonEmriniKilitle, fasonGkkAnahtari, fasonGkkBaglamlari, fasonGkkKarariniIsle, fasonParcaHalleri, karantinaGkkAdimiMi, kaynaktaMuayeneGorevleri, kaynaktaMuayeneOnayla,
} from '../uretim-emirleri/disari.ts';

// 3809: fason dönüşünün GKK'sı ve kaynağında muayene Kalite Merkezi'ndedir. Stok parçanın karantinadaki adedini ve kararın hareketini,
// üretim emirleri fason ve kontrol adımlarını tutar; burada ikisi tek satırda birleşir. Yetkiyi uç (kalite-merkezi.onayla) denetler.

const emirKunyeleri = (db: Db, satirlar: readonly { uretimEmriId: number }[]) =>
  isKunyeleri(db, [...new Set(satirlar.map((s) => s.uretimEmriId))].map((id) => ({ anahtar: id, uretimEmriId: id })));

export async function fasonGkkBekleyenleri(db: Db): Promise<KmFasonGkkSatiri[]> {
  const satirlar = await fasonGkkSatirlari(db);
  const baglam = await fasonGkkBaglamlari(db, satirlar);
  const firmalar = await firmaAdlari(db, [...baglam.values()].flatMap((b) => (b.firmaId === null ? [] : [b.firmaId])));
  const haller = await fasonParcaHalleri(db, satirlar.map((s) => s.fasonIsEmriId));
  const kunyeler = await emirKunyeleri(db, satirlar);
  const kartlar = await malzemeSatinAlmaAyrintilari(db, satirlar.map((s) => s.malzemeId));
  return satirlar.flatMap((s) => {
    const hal = haller.get(s.fasonIsEmriId);
    const b = baglam.get(fasonGkkAnahtari(s));
    if (b === undefined) return [];
    return [{
      fasonIsEmriId: s.fasonIsEmriId, uretimEmriId: s.uretimEmriId, emirNo: b.emirNo, opNo: s.opNo, parcaNo: b.parcaNo, parcaAd: b.parcaAd,
      firmaAdi: b.firmaId === null ? null : (firmalar.get(b.firmaId) ?? null), malzemeKod: s.malzemeKod, malzemeAd: s.malzemeAd, birim: s.birim,
      gelen: s.gelen, bekleyen: s.bekleyen, gelenAdet: s.gelenAdet, bekleyenAdet: s.bekleyenAdet, redDonenAdet: s.redDonenAdet, sonZaman: s.sonZaman, malKabulNo: s.malKabulNo, gkkAdimi: b.gkkAdimId !== null,
      irsaliyeNo: s.irsaliyeNo, olcu: kartlar.get(s.malzemeId)?.olcu ?? null, projeKodu: kunyeler.get(s.uretimEmriId)?.projeKodu ?? null, musteriAdi: kunyeler.get(s.uretimEmriId)?.musteriAdi ?? null,
      // Karar bekleyen parça dönmüştür; adımın kalanı firmada olsa da.
      ...(hal === undefined ? {} : { parcaHali: donenParcaHali(hal) }),
    }];
  });
}

export async function kaynaktaMuayeneBekleyenleri(db: Db): Promise<KmKaynaktaMuayeneSatiri[]> {
  const gorevler = await kaynaktaMuayeneGorevleri(db);
  const firmalar = await firmaAdlari(db, gorevler.flatMap((g) => (g.firmaId === null ? [] : [g.firmaId])));
  return gorevler.map(({ firmaId, ...g }) => ({ ...g, firmaAdi: firmaId === null ? null : (firmalar.get(firmaId) ?? null) }));
}

// Karar stokta yazılır (serbest ve şartlı mal kabul alanına, red karantinada red), ardından aynı işlemde GKK adımı yürür; fason
// adımı tamamsa ve bekleyen kalmadıysa adım kapanır. Üç sonuç sırayla yazılır; toplam bekleyeni aşarsa ilk aşan sonuç reddedilir ve
// bütün işlem geri alınır.
export async function fasonGkkKarariVer(
  db: Db, kullanici: Kullanici, isEmriId: number, g: { serbest: number; sartli: number; red: number; not: string | null },
): Promise<KmFasonGkkKararCevabi> {
  await fasonEmriniKilitle(db, isEmriId);
  let son: Awaited<ReturnType<typeof fasonGkkKarari>> | null = null;
  for (const sonuc of ['serbest', 'sartli', 'red'] as const) {
    if (g[sonuc] <= 0) continue;
    son = await fasonGkkKarari(db, kullanici.id, { isEmriId, adet: g[sonuc], sonuc, not: g.not });
  }
  if (son === null) throw dogrulama('Karar adedi sıfırdan büyük olmalı.', 'serbest');
  const adim = await fasonGkkKarariniIsle(db, kullanici.id, isEmriId, { saglamToplam: son.kabulAdet, bekleyen: son.bekleyenAdet });
  if (son.bekleyenAdet === 0) await fasonGkkBildir(db, kullanici, isEmriId);
  const uyari = [...new Set(kapanisUyarilariAl(db))].join(' ');
  return { bekleyenAdet: son.bekleyenAdet, adimKapandi: adim.kapandi, acikKaldi: adim.acikKaldi, ...(uyari === '' ? {} : { uyari }) };
}

// Fason adımı "Fasonu tamamla" ile kapandı: dönüşlerin hepsine karar önceden verildiyse (bekleyen 0) arkadaki GKK adımı burada kapanır.
// Bekleyen varsa adımı son karar kapatır. Otomatik GKK adımı yoksa (eski emir ya da kaynakta/kontrolsüz yol) hiçbir şey yazılmaz.
export async function fasonTamamlandiYansit(db: Db, olay: { isEmriId: number; kisiId: number }): Promise<void> {
  const d = await fasonGkkDurumu(db, olay.isEmriId);
  // 4477: 'karantina' emirde GKK'ya dönen fason karar bekleyen varken tamamlanmaz (adım son kararla kendiliğinden biter).
  if (d.bekleyenAdet !== 0 && (await karantinaGkkAdimiMi(db, olay.isEmriId))) throw cakisma(`${donusGkkdaMetni(d.bekleyenAdet ?? 0)}; fason adımı son GKK kararıyla kendiliğinden biter.`);
  if (d.bekleyenAdet !== 0) return;
  await fasonGkkKarariniIsle(db, olay.kisiId, olay.isEmriId, { saglamToplam: d.kabulAdet, bekleyen: 0 });
}

// 4477: emir sayfasının fason GKK özeti (kişi adıyla).
export async function fasonGkkOzetiOku(db: Db, isEmriId: number): Promise<KmFasonGkkOzetiCevabi> {
  const { son, ...o } = await fasonGkkOzeti(db, isEmriId);
  const ad = son === null ? null : ((await kisiAdlari(db, [son.kisiId])).get(son.kisiId) ?? null);
  return { ...o, son: son === null ? null : { kisiAd: ad, zaman: son.zaman } };
}

export async function kaynaktaMuayeneOnayVer(db: Db, kullanici: Kullanici, isEmriId: number, g: { saglam: number; red: number; bekleyen?: number | undefined }): Promise<{ uretimEmriId: number }> {
  const s = await kaynaktaMuayeneOnayla(db, kullanici, isEmriId, g);
  return { uretimEmriId: s.uretimEmriId };
}

export async function fasonGkkYapilanlar(db: Db, a: { baslangic: string; bitis: string; sinir: number }): Promise<KmFasonGkkKarari[]> {
  const satirlar = await fasonGkkKararHareketleri(db, a);
  const kisiler = await kisiAdlari(db, satirlar.map((s) => s.kisiId));
  const kunyeler = await emirKunyeleri(db, satirlar);
  const baglam = await fasonGkkBaglamlari(db, satirlar);
  const firmalar = await firmaAdlari(db, [...baglam.values()].flatMap((b) => b.firmaId ?? []));
  const duran = new Map((await kararHareketlerininSatirlari(db, satirlar.map((s) => s.hareketId))).map((x) => [x.hareketId, x]));
  return satirlar.flatMap((s) => {
    if (s.hedef !== 'serbest' && s.hedef !== 'sartli' && s.hedef !== 'red') return [];
    const b = baglam.get(fasonGkkAnahtari(s));
    const kunye = kunyeler.get(s.uretimEmriId);
    const yer = duran.get(s.hareketId);
    return [{
      uretimEmriId: s.uretimEmriId, emirNo: kunye?.emirNo ?? null, opNo: s.opNo, sonuc: s.hedef, miktar: s.miktar,
      kisiAd: kisiler.get(s.kisiId) ?? null, zaman: s.zaman, parcaNo: b?.parcaNo ?? kunye?.parcaNo ?? null, projeKodu: kunye?.projeKodu ?? null, musteriAdi: kunye?.musteriAdi ?? null,
      firmaAdi: b?.firmaId == null ? null : firmalar.get(b.firmaId) ?? null, etiket: yer === undefined ? null : kararinEtiketleri([yer])[0] ?? null,
    }];
  });
}
