// Emirsiz fason (4731 a): üretim emri olmayan parça Depo işleri'nden firmanın fason konumuna gider, dönüşü listede bekler. Kaydın sahibi
// sevkiyattır (sevkiyat/disari); burada stok hareketi ve denetimi durur. Kalem yazısı stok yazısından önce gelir: fason konumunun
// denetimi (ortak.ts bakiyeDegistir) kalan kayıtlı miktarı o yazıdan sonra okur.
import { type Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import type { DepoCikisCevabi, DepoSevkSatiri, EmirsizDonusSecenekleri, EmirsizFasonCevabi, EmirsizFasonKomutu, EmirsizFasonSecenekleriCevabi, FasonHurdaCevabi, FasonHurdaGovdesi, KaliteDurumu, MalKabulKomutu } from '#paylasilan/sozlesme/stok.ts';
import { BITEN_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeKullanilabilirMi, malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { fasonFirmalari, firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { siparisSatirlari } from '../../satin-alma/disari.ts';
import {
  acikUrunSevkliEmirler, alimdanKalan, bekleyenEmirsizDonusler, emirsizDonusAdaylari, emirsizDonusSec, emirsizDonusuAl, emirsizDonusuDus, emirsizDonusVarMi, emirsizFasonAc, emirsizFasonKalani,
  emirsizHurdaKaydiYaz, emirsizHurdayiGeriAl, gonderimleKapsanan,
} from '../../sevkiyat/disari.ts';
import type { BekleyenEmirsizDonus, DepoKalemi, EmirsizDonus } from '../../sevkiyat/disari.ts';
import { emirDurumlari, emirNolari } from '../../uretim-emirleri/disari.ts';
import {
  binde, bindenMetin, EMIRSIZ_FASON_AKISTA, EMIRSIZ_FASON_BAKIYE_YOK, EMIRSIZ_FASON_KARANTINA, EMIRSIZ_FASON_KAYNAK, EMIRSIZ_FASON_NCR, emirsizFasonAciklamasi, emirsizHurdaAciklamasi,
  fasonaCikacakYerler, firmaKonumuMu, kaliteDokumu, kaliteyeDagit, serbestMiktarEngeli, sevkAdediBinde, stoklanirMi,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { acikNcrPartileri, depoCikisiYap, firmaKonumuBul } from './dis-akis.ts';
import { fasonGideni, type FasonGideni } from './giris.ts';
import { hatalisiDusulmus, hataliyiKoru } from './hatali-koruma.ts';
import { kaynakPartisi, tersCevir } from './hareket.ts';
import { aktifKonum, akistan, bakiyeDegistir, hareket, korumali, siraliKilitle } from './ortak.ts';
import { partininSahibi } from './parti-sahibi.ts';
import { hazirlikIstekleriniKapat, hazirlikIstekleriniKilitle, lotuKilitle } from './uretim-lotu.ts';
import { kullanilabilirStatu } from './uretim.ts';

interface Gonderim { malzemeId: number; partiId: number | null; konumId: number; miktar: bigint }

// ---- Gönderme ve çıkış ---------------------------------------------------------------------------------------------------------
// Denetim kilit altındadır ve çıkışı yazan işlemde yinelenir: gönderimle araç yüklemesi arasında parça başka işe gitmiş, ayrılmış ya da kalite
// kararı düşmüş olabilir. Eksiye onay yoktur: olmayan parça firmaya yazılırsa dönüşü hiç kapanmaz.
async function cikisiDenetle(db: Db, g: Gonderim, hedefKonumId: number | null): Promise<{ ilkGiris: string | null; hazirlik: Awaited<ReturnType<typeof hazirlikIstekleriniKilitle>>; uyarilar: string[] }> {
  const konum = await aktifKonum(db, g.konumId, 'konumId');
  if (firmaKonumuMu(konum.tur)) throw dogrulama(EMIRSIZ_FASON_KAYNAK, 'konumId');
  if (konum.tur === 'karantina') throw cakisma(EMIRSIZ_FASON_KARANTINA);
  const uyarilar: string[] = [];
  const parti = g.partiId === null ? null : await sorgular.partiKaynagi(db, g.partiId);
  if (g.partiId !== null && parti?.malzemeId !== g.malzemeId) throw dogrulama('Parti bu malzemeye ait değil.', 'partiId');
  const emirId = parti?.uretimEmriId ?? null;
  if (emirId !== null) {
    const durum = (await emirDurumlari(db, [emirId])).get(emirId);
    if (!(BITEN_EMIR_DURUMLARI as readonly (string | undefined)[]).includes(durum)) throw dogrulama(EMIRSIZ_FASON_AKISTA, 'partiId');
    if ((await acikUrunSevkliEmirler(db, [emirId])).has(emirId)) uyarilar.push(`Emir ${(await emirNolari(db, [emirId])).get(emirId) ?? `#${String(emirId)}`}: ürünü müşteriye sevk bekliyor; bu parça fasona gidiyor.`);
  }
  const lot = await lotuKilitle(db, g.partiId);
  const hazirlik = lot === null ? null : await hazirlikIstekleriniKilitle(db, g.partiId, g.konumId);
  const anahtar = { malzemeId: g.malzemeId, partiId: g.partiId };
  await siraliKilitle(db, { ...anahtar, konumId: g.konumId }, { ...anahtar, konumId: hedefKonumId });
  const b = await sorgular.bakiyeKilitle(db, g.malzemeId, g.konumId, g.partiId);
  const miktar = bindenMetin(g.miktar);
  const yolda = await sorgular.yoldaAyrilan(db, g.malzemeId, g.konumId, g.partiId, null);
  const engel = serbestMiktarEngeli(b?.miktar ?? '0', yolda, miktar, EMIRSIZ_FASON_BAKIYE_YOK);
  if (engel) throw cakisma(engel);
  await hataliyiKoru(db, { ...anahtar, konumId: g.konumId, statuId: null, kaliteDurumu: 'serbest' }, g.miktar, 'gönderilemez', null);
  await sorgular.rezerveKilidi(db, g.malzemeId);
  const ayrilmamis = await kullanilabilirStatu(db, g.malzemeId, null, null, g.miktar, { musteri: await partininSahibi(db, g.partiId) });
  if (ayrilmamis < g.miktar) throw cakisma(`Bu malzemeden başka işe ayrılmamış ${bindenMetin(ayrilmamis > 0n ? ayrilmamis : 0n)} var; ${miktar} fasona çıkamaz.`);
  if (g.partiId !== null && (await acikNcrPartileri(db, [{ partiId: g.partiId }])).has(g.partiId)) throw cakisma(EMIRSIZ_FASON_NCR);
  return { ilkGiris: b?.ilkGiris ?? null, hazirlik, uyarilar };
}
// Sipariş satırı bağlanırsa dönüş o satırın teslimidir: yalnız aynı firmanın, iş emrine bağlı olmayan hizmet satırı.
async function siparisSatiriniDenetle(db: Db, siparisSatirId: number, firmaId: number): Promise<void> {
  const [s] = await siparisSatirlari(db, [siparisSatirId]);
  if (!s) throw dogrulama('Sipariş satırı bulunamadı.', 'siparisSatirId');
  const kart = s.malzemeNo === null ? null : await malzemeOzeti(db, s.malzemeNo);
  if (!kart || stoklanirMi(kart.tur)) throw dogrulama('Fasona gönderim yalnız hizmet sipariş satırına bağlanır.', 'siparisSatirId');
  if (s.firmaId !== null && s.firmaId !== firmaId) throw dogrulama('Sipariş satırı başka bir firmanın.', 'siparisSatirId');
  if (s.isEmriId !== null) throw dogrulama('Bu sipariş satırı bir üretim emrinin fason işine bağlı; üretim emirlerinin Kayıtlar sayfasından gönderin.', 'siparisSatirId');
}
export async function emirsizFasonGonder(db: Db, kisiId: number, g: EmirsizFasonKomutu): Promise<EmirsizFasonCevabi> {
  const malzemeId = Number(g.malzemeId), konumId = Number(g.konumId), firmaId = Number(g.firmaId);
  const o = await malzemeOzeti(db, malzemeId);
  if (!o) throw dogrulama('Malzeme kartı bulunamadı.', 'malzemeId');
  if (!stoklanirMi(o.tur)) throw dogrulama(`${o.ad ?? o.kod}: hizmet stoklanmaz; fasona parça gider.`, 'malzemeId');
  if (!(await malzemeKullanilabilirMi(db, malzemeId))) throw gecersiz(`${o.ad ?? o.kod}: kart kullanılabilir değil.`);
  const miktar = binde(g.miktar);
  if (miktar <= 0n) throw dogrulama('Miktar sıfırdan büyük olmalı.', 'miktar');
  const siparisSatiriId = g.siparisSatirId === undefined ? null : Number(g.siparisSatirId);
  if (siparisSatiriId !== null) await siparisSatiriniDenetle(db, siparisSatiriId, firmaId);
  const { partiId } = await kaynakPartisi(db, malzemeId, konumId, g.partiId === undefined ? undefined : g.partiId === null ? null : Number(g.partiId));
  const { gidisId, donusId } = await emirsizFasonAc(db, kisiId, {
    firmaId, malzemeNo: malzemeId, partiId, cikisKonumId: konumId, adet: bindenMetin(miktar), islem: g.islem, donusTarihi: g.donusTarihi ?? null, tasima: g.tasima, siparisSatiriId,
  });
  // Biz götürürsek stok araç yüklenince çıkar; denetim burada da yapılır ki gidemeyecek parça için iş açılmasın.
  const cikis: DepoCikisCevabi = g.tasima === 'firma' ? await depoCikisiYap(db, kisiId, gidisId)
    : { kalemId: gidisId, hareketIdler: [], uyarilar: (await cikisiDenetle(db, { malzemeId, partiId, konumId, miktar }, null)).uyarilar };
  return { kalemId: gidisId, donusKalemId: donusId, hareketIdler: cikis.hareketIdler, ...(cikis.uyarilar?.length ? { uyarilar: cikis.uyarilar } : {}) };
}
// Gönderme penceresinin seçenekleri. Ön bilgidir: gönderirken hepsi kilit altında yeniden denetlenir (cikisiDenetle, siparisSatiriniDenetle).
export async function emirsizFasonSecenekleri(db: Db, malzemeId: number): Promise<EmirsizFasonSecenekleriCevabi> {
  const o = await malzemeOzeti(db, malzemeId);
  if (!o) throw bulunamadi('Malzeme kartı bulunamadı.');
  const bakiyeler = stoklanirMi(o.tur) && (await malzemeKullanilabilirMi(db, malzemeId))
    ? await hatalisiDusulmus(db, (await sorgular.serbestBakiyeler(db, malzemeId)).map((b) => ({ ...b, malzemeId, statuId: null, kaliteDurumu: 'serbest' as const }))) : [];
  const yolda = new Map((await sorgular.konumlardakiYoldaAyrilanlar(db, malzemeId, [...new Set(bakiyeler.map((b) => b.konumId))]))
    .flatMap((y) => (y.statuId === null && y.kaliteDurumu === 'serbest' ? [[`${String(y.konumId)}:${String(y.partiId)}`, y.miktar] as const] : [])));
  const durumlar = await emirDurumlari(db, [...new Set(bakiyeler.flatMap((b) => (b.uretimEmriId === null ? [] : [b.uretimEmriId])))]);
  const suren = bakiyeler.flatMap((b) => (b.partiId === null || b.uretimEmriId === null || (BITEN_EMIR_DURUMLARI as readonly (string | undefined)[]).includes(durumlar.get(b.uretimEmriId)) ? [] : [b.partiId]));
  const kapali = new Set([...suren, ...await acikNcrPartileri(db, bakiyeler)]);
  const toplam = bakiyeler.reduce((t, b) => t + binde(b.miktar), 0n);
  const kapsanan = await gonderimleKapsanan(db);
  const satirlar = (await siparisSatirlari(db)).filter((s) => s.isEmriId === null && s.firmaId !== null && s.malzemeNo !== null && (s.uygulananMalzemeNo === null || s.uygulananMalzemeNo === malzemeId));
  const kartlar = await malzemeOzetleri(db, [...new Set(satirlar.map((s) => s.malzemeNo!))]);
  const haklar = new Map<number | null, bigint>();
  for (const musteri of new Set(bakiyeler.map((b) => b.sahipFirmaId))) haklar.set(musteri, toplam <= 0n ? 0n : await kullanilabilirStatu(db, malzemeId, null, null, toplam, { musteri }));
  return {
    birim: o.birim ?? null,
    yerler: bakiyeler.flatMap((b) => fasonaCikacakYerler([{ ...b, yolda: yolda.get(`${String(b.konumId)}:${String(b.partiId)}`) ?? '0' }], haklar.get(b.sahipFirmaId) ?? 0n, kapali)),
    firmalar: (await fasonFirmalari(db)).map((f) => ({ id: f.id, ad: f.ad })),
    siparisler: satirlar.flatMap((s) => {
      const kart = kartlar.get(s.malzemeNo!), kalan = alimdanKalan(s.kalanMiktar, kapsanan.get(s.id));
      return kart === undefined || stoklanirMi(kart.tur) || kalan === null ? [] : [{ siparisSatirId: s.id, firmaId: s.firmaId!, siparisNo: s.siparisNo, kalemAdi: s.kalemAdi, kalan: kalan.adet, birim: s.birim }];
    }),
  };
}
// Depo listesinin emirsiz dönüşleri (Depo işleri ve Depo sevk): firmadakiler ve gidişi daha çıkmamış olanlar.
export interface EmirsizDonusSatiri extends BekleyenEmirsizDonus { malzemeAd: string | null; birim: string | null; firmaAd: string | null; siparisNo: string | null }
export async function emirsizDonusSatirlari(db: Db): Promise<EmirsizDonusSatiri[]> {
  const l = await bekleyenEmirsizDonusler(db);
  if (l.length === 0) return [];
  const kartlar = await malzemeOzetleri(db, [...new Set(l.map((d) => d.malzemeNo))]);
  const firmalar = await firmaAdlari(db, [...new Set(l.map((d) => d.firmaId))]);
  const satirIdler = [...new Set(l.flatMap((d) => (d.siparisSatiriId === null ? [] : [d.siparisSatiriId])))];
  const siparisler = new Map((satirIdler.length === 0 ? [] : await siparisSatirlari(db, satirIdler)).map((s) => [s.id, s.siparisNo]));
  return l.map((d) => {
    const k = kartlar.get(d.malzemeNo);
    return { ...d, malzemeAd: k?.ad ?? k?.kod ?? null, birim: k?.birim ?? null, firmaAd: firmalar.get(d.firmaId) ?? null, siparisNo: d.siparisSatiriId === null ? null : siparisler.get(d.siparisSatiriId) || null };
  });
}
// Kabul edilebilen dönüşün depo sevk satırı; mal kabul formu firmadaki parçayı bundan doldurur.
export async function emirsizDonusSevkSatirlari(db: Db): Promise<DepoSevkSatiri[]> {
  const l = (await emirsizDonusSatirlari(db)).flatMap((d) => (d.gonderildi === null ? [] : [{ ...d, gonderildi: d.gonderildi }]));
  const konumlar = await sorgular.firmaFasonKonumlari(db, [...new Set(l.map((d) => d.firmaId))]);
  return l.flatMap((d) => {
    const konumId = konumlar.get(d.firmaId);
    return konumId === undefined ? [] : [{
      kalemId: d.kalemId, is: 'kabul' as const, kaynak: 'elle' as const, uretimEmriId: null, emirNo: null, isEmriId: null, opNo: null, malzemeId: d.malzemeNo, malzemeAd: d.malzemeAd, birim: d.birim, adet: d.adet, kabulAdet: d.kabulAdet,
      firmaId: d.firmaId, firmaAd: d.firmaAd, tasima: d.tasima, tetiklendi: d.gonderildi, erken: false, siparisSatirId: d.siparisSatiriId, emirsizDonus: { konumId, partiId: d.partiId, siparisNo: d.siparisNo },
    }];
  });
}
function kaleminGonderimi(k: DepoKalemi): Gonderim & { firmaId: number } {
  const miktar = k.adet === null ? null : sevkAdediBinde(k.adet);
  if (k.malzemeNo === null || k.cikisKonumId === null || k.firmaId === null || miktar === null) throw new Error(`Emirsiz fason kalemi eksik: ${String(k.kalemId)}`);
  return { malzemeId: k.malzemeNo, partiId: k.partiId, konumId: k.cikisKonumId, firmaId: k.firmaId, miktar };
}
// Depo çıkışı: parça çıkış konumundan firmanın fason konumuna tek transfer hareketiyle geçer. Kalemi çağıran kilitlemiştir.
export const emirsizFasonCikisi = (db: Db, kisiId: number, k: DepoKalemi): Promise<{ hareketIdler: number[]; uyarilar: string[] }> => korumali(() => akistan(db, 'fason', async () => {
  const g = kaleminGonderimi(k);
  const hedef = await firmaKonumuBul(db, g.firmaId, 'fason');
  const { ilkGiris, hazirlik, uyarilar } = await cikisiDenetle(db, g, hedef);
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId: g.malzemeId, miktar: bindenMetin(g.miktar), kisiId, partiId: g.partiId, partiSecimi: g.partiId === null ? null : 'kisi',
    kaynakKonumId: g.konumId, hedefKonumId: hedef, aciklama: emirsizFasonAciklamasi(k.kalemId),
  }));
  await bakiyeDegistir(db, { malzemeId: g.malzemeId, konumId: g.konumId, partiId: g.partiId, fark: -g.miktar });
  await bakiyeDegistir(db, { malzemeId: g.malzemeId, konumId: hedef, partiId: g.partiId, fark: g.miktar, ilkGiris });
  await hazirlikIstekleriniKapat(db, kisiId, hazirlik);
  return { hareketIdler: [id], uyarilar };
}));
// Firmadaki parça kalitesine göre, kilitli: kayıtlı gönderimin dönüşü ve geri alınması serbest satırla sınırlı değildir (Risk K1), karar korunur.
export async function firmadakiPaylar(db: Db, a: { malzemeId: number; konumId: number; partiId: number | null }, miktar: bigint, ne: string): Promise<{ kaliteDurumu: KaliteDurumu; miktar: bigint }[]> {
  const satirlar = await sorgular.kaliteSatirlariniKilitle(db, a.malzemeId, a.konumId, a.partiId);
  const paylar = kaliteyeDagit(satirlar, miktar);
  if (paylar === null) throw cakisma(`Firmada bu parçadan ${bindenMetin(satirlar.reduce((t, x) => t + binde(x.miktar), 0n))} var; ${bindenMetin(miktar)} ${ne}.`);
  return paylar;
}
// Çıkışın geri alınması: dönüşü başlamamış gönderimin parçası çıktığı konuma döner. Kalem önce yazılmıştır (depoCikisiniGeriAl).
export const emirsizFasonCikisiniGeriAl = (db: Db, kisiId: number, k: DepoKalemi): Promise<number[]> => korumali(() => akistan(db, 'fason', async () => {
  const g = kaleminGonderimi(k);
  const id = await sorgular.geriAlinmamisFasonGonderimi(db, g.malzemeId, emirsizFasonAciklamasi(k.kalemId));
  if (id === null) throw cakisma('Bu gönderimin stok hareketi bulunamadı; geri alınamaz.');
  const fason = await firmaKonumuBul(db, g.firmaId, 'fason');
  await siraliKilitle(db, { malzemeId: g.malzemeId, konumId: g.konumId, partiId: g.partiId }, { malzemeId: g.malzemeId, konumId: fason, partiId: g.partiId });
  const paylar = await firmadakiPaylar(db, { malzemeId: g.malzemeId, konumId: fason, partiId: g.partiId }, g.miktar, 'geri alınamaz');
  const aciklama = `Depo çıkışı geri alındı · kalem ${String(k.kalemId)} · emirsiz fason`;
  if (paylar.every((p) => p.kaliteDurumu === 'serbest')) return [await tersCevir(db, kisiId, id, false, aciklama)];
  // Firmadayken kalite kararı düştü: ters hareket parçayı serbest döndürürdü. Her kalite kendi satırıyla taşınır.
  const idler: number[] = [];
  for (const { kaliteDurumu, miktar } of paylar) {
    const anahtar = { malzemeId: g.malzemeId, partiId: g.partiId, kaliteDurumu };
    idler.push(await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: g.malzemeId, miktar: bindenMetin(miktar), kisiId, partiId: g.partiId, partiSecimi: g.partiId === null ? null : 'kisi',
      kaynakKonumId: fason, hedefKonumId: g.konumId, kaynakKaliteDurumu: kaliteDurumu, hedefKaliteDurumu: kaliteDurumu, aciklama,
    })));
    await bakiyeDegistir(db, { ...anahtar, konumId: fason, fark: -miktar });
    await bakiyeDegistir(db, { ...anahtar, konumId: g.konumId, fark: miktar });
  }
  return idler;
}));

// ---- Dönüş (mal kabul satırı) ----------------------------------------------------------------------------------------------------
// Satır hangi yoldan gelirse gelsin (Depo işleri, sipariş satırı, Fason kutusu) firmada bekleyen gönderim burada bulunur. Gönderimi olmayan
// parça (bu özellikten önce taşınmış stok) null döner, satır bugünkü yoldan yazılır.
export interface DonusBagi { donus: EmirsizDonus; giden: FasonGideni; miktarVerildi: boolean }
type KabulSatiri = MalKabulKomutu['satirlar'][number];
export async function emirsizDonusBagi(db: Db, s: KabulSatiri, donenMiktar: string, alan: string, onceki: number[]): Promise<DonusBagi | null> {
  const secilen = s.sevkKalemiId === undefined ? null : await emirsizDonusuAl(db, Number(s.sevkKalemiId));
  if (s.fason === undefined || s.fasonIsi !== undefined) {
    if (secilen !== null) throw dogrulama('Bu kalem emirsiz fason dönüşüdür; satırda firmadaki giden malzemeyi seçin.', `${alan}.fason`);
    return null;
  }
  const firmaId = await sorgular.konumFirmasi(db, Number(s.fason.konumId));
  if (secilen === null && (firmaId === null || !(await emirsizDonusVarMi(db, { firmaId, malzemeNo: Number(s.fason.malzemeId) })))) return null;
  const giden = await fasonGideni(db, secilen !== null && s.fason.partiId === undefined ? { ...s.fason, partiId: secilen.partiId } : s.fason, donenMiktar, `${alan}.fason`, true);
  const siparisSatirId = s.siparisSatirId === undefined ? null : Number(s.siparisSatirId);
  const bag = (donus: EmirsizDonus): DonusBagi => ({ donus, giden, miktarVerildi: s.fason!.miktar !== undefined });
  if (secilen !== null) {
    if (secilen.firmaId !== firmaId || secilen.malzemeNo !== giden.malzemeId || secilen.partiId !== giden.partiId) {
      throw dogrulama('Seçilen gönderim bu firmanın, malzemenin ve partinin değil.', `${alan}.sevkKalemiId`);
    }
    if (siparisSatirId !== null && secilen.siparisSatiriId !== null && secilen.siparisSatiriId !== siparisSatirId) throw dogrulama('Seçilen gönderim başka bir sipariş satırına bağlı.', `${alan}.siparisSatirId`);
    return bag(secilen);
  }
  const secim = emirsizDonusSec(await emirsizDonusAdaylari(db, { firmaId: firmaId!, malzemeNo: giden.malzemeId, partiId: giden.partiId }), siparisSatirId, onceki);
  if (secim.tur === 'yok') return null;
  if (secim.tur === 'siparis-farkli') throw dogrulama('Firmadaki gönderim başka bir sipariş satırına bağlı; o satırla kabul edin.', `${alan}.siparisSatirId`);
  if (secim.tur === 'secim') {
    const birim = (await malzemeOzeti(db, giden.malzemeId))?.birim ?? null;
    throw cakisma('Bu parçanın firmada birden çok gönderimi var; hangisinin döndüğünü seçin.', {
      alan: `${alan}.sevkKalemiId`, kalemler: secim.donusler.map((d) => ({ kalemId: d.kalemId, islem: d.islem, kalan: d.kalan, birim, gonderildi: d.gonderildi, siparisSatirId: d.siparisSatiriId })),
    } satisfies EmirsizDonusSecenekleri);
  }
  const sira = onceki.indexOf(secim.donus.kalemId);
  if (sira >= 0) onceki.splice(sira, 1);
  return bag(secim.donus);
}
// Kaleme giden miktar yazılır, en çok kalanı kadar; fazlası aynı yerdeki kayıtsız stoktandır, o da yetmezse satır reddedilir.
export async function emirsizDonusuYaz(db: Db, kisiId: number, b: DonusBagi): Promise<{ yazilan: string }> {
  const { donus, giden } = b;
  const miktar = binde(giden.miktar), kalan = binde(donus.kalan);
  const yazilan = bindenMetin(miktar < kalan ? miktar : kalan);
  await emirsizDonusuDus(db, kisiId, donus, yazilan);
  if (miktar > kalan) {
    const firmada = (await sorgular.kaliteSatirlariniKilitle(db, giden.malzemeId, giden.konumId, giden.partiId)).reduce((t, x) => t + binde(x.miktar), 0n);
    const baska = binde(await emirsizFasonKalani(db, { firmaId: donus.firmaId, malzemeNo: giden.malzemeId, partiId: giden.partiId }));
    if (firmada - miktar < baska) {
      throw cakisma(baska > 0n ? `Bu gönderimden ${donus.kalan} bekleniyor; fazlası öteki gönderimindir, onu ayrı satırda kabul edin.` : `Firmada bu parçadan ${bindenMetin(firmada)} var; ${giden.miktar} dönemez.`);
    }
  }
  return { yazilan };
}

// ---- Firmada hurda ya da kayıp ---------------------------------------------------------------------------------------------------
export const fasondaHurda = (db: Db, kisiId: number, kalemId: number, g: FasonHurdaGovdesi): Promise<FasonHurdaCevabi> => korumali(() => akistan(db, 'fason', async () => {
  const donus = await emirsizDonusuAl(db, kalemId);
  if (donus === null) throw bulunamadi('Bekleyen fason dönüşü bulunamadı.');
  const miktar = binde(g.miktar);
  if (miktar <= 0n) throw dogrulama('Miktar sıfırdan büyük olmalı.', 'miktar');
  if (miktar > binde(donus.kalan)) throw dogrulama(`Firmadan ${donus.kalan} bekleniyor; fazlası hurda yazılamaz.`, 'miktar');
  const konumId = await firmaKonumuBul(db, donus.firmaId, 'fason');
  const { kalan } = await emirsizDonusuDus(db, kisiId, donus, bindenMetin(miktar));
  // Firmadaki parçaya kalite kararı düşmüş olabilir: hurda kararı bekleyen ya da red parçayı da kapatır, serbest satır önce gelir.
  const satirlar = await sorgular.kaliteSatirlariniKilitle(db, donus.malzemeNo, konumId, donus.partiId);
  const satir = [...satirlar].sort((a, b) => Number(b.kaliteDurumu === 'serbest') - Number(a.kaliteDurumu === 'serbest')).find((x) => binde(x.miktar) >= miktar);
  if (satir === undefined) {
    const firmada = satirlar.map((x) => ({ kaliteDurumu: x.kaliteDurumu, miktar: binde(x.miktar) }));
    throw cakisma(firmada.reduce((t, x) => t + x.miktar, 0n) >= miktar ? `Firmadaki parçanın kalitesi karışık (${kaliteDokumu(firmada)}); hurdayı her kalite için ayrı yazın.`
      : 'Firmanın konumunda bu miktar yok; stoğu düzeltip yeniden deneyin.');
  }
  const hareketId = await sorgular.hareketYaz(db, hareket({
    tur: 'cikis', malzemeId: donus.malzemeNo, miktar: bindenMetin(miktar), kisiId, partiId: donus.partiId, partiSecimi: donus.partiId === null ? null : 'kisi', kaynakKonumId: konumId,
    kaynakKaliteDurumu: satir.kaliteDurumu, cikisNedeni: 'fire', aciklama: emirsizHurdaAciklamasi(kalemId, g.neden),
  }));
  await bakiyeDegistir(db, { malzemeId: donus.malzemeNo, konumId, partiId: donus.partiId, kaliteDurumu: satir.kaliteDurumu, fark: -miktar });
  await emirsizHurdaKaydiYaz(db, kisiId, { kalemId, hareketId, miktar: bindenMetin(miktar), neden: g.neden });
  return { kalemId, hareketId, kalan };
}));
export const fasondaHurdayiGeriAl = (db: Db, kisiId: number, hareketId: number): Promise<FasonHurdaCevabi> => korumali(() => akistan(db, 'fason', async () => {
  const { kalemId, kalan } = await emirsizHurdayiGeriAl(db, kisiId, hareketId);
  return { kalemId, hareketId: await tersCevir(db, kisiId, hareketId, false, `Firmada hurda geri alındı · kalem ${String(kalemId)}`), kalan };
}));
