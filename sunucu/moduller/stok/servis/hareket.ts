import { type Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { bulunamadi, cakisma, dogrulama, gecersiz, onayGerekli, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import { birlikteSayilmayanlar, GOZ_DEGISTI_NEDENI, karisanVarMi, karisirMi, serbestYiginMi, yalnizSerbestSayilirMi, yiginAnahtari, type SayimYigini } from '#paylasilan/sayim-yigini.ts';
import type { KaliteDurumu, CikisKomutu, HareketCevabi, SayimCevabi, SayimFarklariCevabi, SayimKomutu, TasimaKomutu, StatuDegistirKomutu, TopluGeriAlKomutu } from '#paylasilan/sozlesme/stok.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { acikSevkFaturaNolari } from '../../finans/disari.ts';
import { emirDurumlari } from '../../uretim-emirleri/disari.ts';
import {
  binde, DOGRUDAN_SEVK_GERI_ALMA, bindenMetin, dusumKarari, FIRMA_GECISI_KALIR, firmaSecimiGecisiMi, geriAlmaEngeli, partiEtiketi, statuDegisimiEngeli, stoklanirMi, partiSec, sayimFarki, sayimKarariEngeli, sayimOnayaGiderMi, tersYon, serbestMiktarEngeli,
  cikisKaliteKarari, halliCikisEngeli, kaliteDegisimiEngeli, kaliteKarariHareketiMi, karantinaEngeli, gozTamSayildiMi, kendiSayimiOnayaGiderMi, eksiKaliteEngeli, statuKartEngeli, sevkTeslimIsi, faturaliSevkEngeli, sevkCikisEngeli,
  sktGecmisMi, SKT_GECMIS_ONAY_GEREKLI, sifirlamaKartEngeli, firmaKonumuMu, fasonRedBolumleri,
  SAYIM_FAZLASI_ONAY_ENGELI, YOLDAKI_NE_YAPMALI, type IslenmisParcaIslemi,
} from '../kurallar.ts';
import {
  azOnceCiktiEngeli, bekleyenFarkEngeli, birlikteSayimEngeli, durumKaymasi, EKSI_DEGISTI_ENGELI, eksiOnayEngeli, eksiYiginEngeli, FASON_SAYIM_ENGELI, fasonFazlasiEngeli, KARAR_DEGISTI_ENGELI, ONAYDA_YETMEZ_ENGELI, onaydaYetmezMi,
  SAYIM_DEGISTI, sayimFarkiNotlari, yiginAdi, YALNIZ_RET_ENGELI, type SayimOlayi,
} from '../sayim-kurallar.ts';
import { CIKIS_KARARDAN_ONCE, SAYIM_KARARLA_DUZELDI } from '../hatali-farki-kurallar.ts';
import type { RedYeri } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { HareketHam } from '../sorgular/depo/sorgular.ts';
import { gkkRediHaric } from '../uygunsuzluk-kapanisi-kurallar.ts';
import { baskaIsiSorarak, sarftaEksilen, sorulaninAyrilaniDus, type BaskaIsSorusu } from './baska-is-payi.ts';
import { elleCikisDenetle } from './musteri-mali.ts';
import { cikisOnerisiOku } from './malzeme.ts';
import { iadeliSevkDenetle, karantinadakiIadeDenetle } from './musteri-iadesi.ts';
import { sayimOnayBekliyorBildir, sayimSonucuBildir } from './sayim-bildirimi.ts';
import { korumali, adlar, emirNoDe, emirNoHaritasi, aktifKonum, elleHedefKonumu, kabulKonumu, konumAcikKilitle, bakiyeDegistir, siraliKilitle, hareket, sktBugun } from './ortak.ts';
import { karantinadakiFasonPaylari } from './fason-gkk.ts';
import { hataliyiKoru } from './hatali-koruma.ts';
import { eksiKapanisiDenetle, teslimParcasiDenetle } from './geri-alma-engeli.ts';
import { islenmisParcaNedeni } from './islenmis-parca.ts';
import { lotunPaylariniAyir } from './bolunen-lot.ts';
import { hazirlikIstekleriniKapat, hazirlikIstekleriniKilitle, lotuKilitle } from './uretim-lotu.ts';
import { kararAlaniKoru, serbestOlmayaniKoru } from './eksi-kalite.ts';
import { elleGeriAlmayla } from './elle-geri-al.ts';
import { geriDonenLotuKilitle, geriDoneniAyir } from './geri-donen.ts';
import { elleVerilebilirMi } from './elle-payi.ts';
import { eksiSahipleriniKilitle, eksiSatiriEngeli, eksininSahipleri } from './sayim-eksi.ts';
import { kalanlariniIptalEt } from './teslim.ts';
import { farktanSonraKalan } from './rezerve.ts';
import { hataliLotaGireniTut } from './tutan.ts';
import { sarfEmriDenetle, statuler, rezerveyiAsmasin, rezerveDegistir } from './uretim.ts';
import { besledigiIzlesin } from './rezerve.ts';
import { onaylananiPartilereAyir } from './rezerve-paylastir.ts';
import { tersFarklari, yoldakiEngeli } from './yoldaki.ts';

// ---- Düşüm: çıkış ve taşıma (DEP-02…DEP-06, DEP-09, DEP-23) ---------------------------------------------------------------------
export async function kaynakPartisi(db: Db, malzemeId: number, konumId: number, istenen: number | null | undefined, alan = 'partiId', kalite: KaliteDurumu | null = 'serbest') {
  const s = partiSec(await sorgular.gozdekiPartiler(db, malzemeId, konumId, kalite), istenen);
  if (s.tur === 'secim-gerekli') throw dogrulama('Bu gözde birden çok parti var; partiyi seçin.', alan, { partiler: s.partiler });
  return s;
}
// Denetim #35: yoldaki teslime ayrılan miktar elle çıkış, taşıma ve statü değişimiyle düşülmez (eksi onayı da bunu açmaz); teslim alınınca kaynaktan düşer.
async function yoldakiniYemesin(db: Db, bakiye: string, a: { malzemeId: number; konumId: number; partiId: number | null; statuId?: number | null; kalite: KaliteDurumu }, miktar: string, neYapmali = ''): Promise<void> {
  const yolda = await sorgular.yoldaAyrilan(db, a.malzemeId, a.konumId, a.partiId, a.statuId ?? null, a.kalite);
  if (binde(yolda) <= 0n) return;
  const engel = serbestMiktarEngeli(bakiye, yolda, miktar, `yoldaki teslime ayrılmış${neYapmali}`);
  if (engel) throw dogrulama(engel, 'miktar');
}
// Soru 98 a: mamul ve yarı mamulün sevki sevkiyat işinden düşer; elle sevk çıkışı ikinci kez düşürürdü.
export async function sevkCikisiniDenetle(db: Db, malzemeIdler: readonly number[], cikisNedeni: string): Promise<void> {
  if (cikisNedeni !== 'sevk') return;
  for (const [id, o] of await malzemeOzetleri(db, [...malzemeIdler])) {
    const engel = sevkCikisEngeli(o.tur, cikisNedeni);
    if (engel) throw gecersiz(`${o.ad ?? o.kod ?? `#${id}`}: ${engel}`);
  }
}
// 16.1: eksik varken gözdeki red ya da karar bekleyen parça eksi onayıyla da serbest yazılmaz; işlem görmüş parça da işlenmemiş yazılmaz (5419).
export async function eksiKaliteDenetle(db: Db, a: { malzemeId: number; konumId: number; partiId: number | null }, mevcut: string, miktar: string, islem: IslenmisParcaIslemi): Promise<void> {
  if (binde(mevcut) >= binde(miktar)) return;
  const engel = eksiKaliteEngeli(await sorgular.gozdekiKullanilamazKalite(db, a.malzemeId, a.konumId, a.partiId));
  if (engel) throw gecersiz(engel);
  const islenmis = await islenmisParcaNedeni(db, a, { istenen: miktar, islenmemis: mevcut, islem });
  if (islenmis) throw dogrulama(islenmis, 'miktar');
}
export function dusumDenetle(mevcut: string, miktar: string, eksiOnay: boolean): boolean {
  const k = dusumKarari(mevcut, miktar, eksiOnay);
  if (k.tur === 'onay-gerekli') throw onayGerekli(`Yetersiz stok. Mevcut: ${k.mevcut}. Yine de yazmak için onaylayın; bakiye eksiye düşer.`, { mevcut: k.mevcut });
  return k.onayliEksi;
}
// Kişinin elle çıkışı; "Üretime sarf"ta süren işin depodaki lotu sorulur (5594). İçeriden yazılan çıkışlar sormaz.
export const elleCikisYap = (db: Db, kisiId: number, g: CikisKomutu): Promise<HareketCevabi> => baskaIsiSorarak(db, g.baskaIsOnayi, 'ver', (soru) => cikisYap(db, kisiId, g, soru));
export async function cikisYap(db: Db, kisiId: number, g: CikisKomutu, soru: BaskaIsSorusu | null = null): Promise<HareketCevabi> {
  const malzemeId = Number(g.malzemeId);
  const konumId = Number(g.konumId);
  // Kalite engeli tür engelinden önce: karar bekleyen parça her türde aynı nedenle durur.
  const kalite = g.kaliteDurumu ?? 'serbest';
  const karar = cikisKaliteKarari(kalite, g.cikisNedeni);
  if (karar !== null && 'engel' in karar) throw gecersiz(karar.engel);
  const statuId = g.statuId === undefined || g.statuId === null ? null : Number(g.statuId);
  const halli = halliCikisEngeli(statuId, kalite, g.cikisNedeni);
  if (halli) throw gecersiz(halli);
  await sevkCikisiniDenetle(db, [malzemeId], g.cikisNedeni);
  const konum = await aktifKonum(db, konumId, 'konumId');
  const karantina = karantinaEngeli(konum.tur, { cikisNedeni: g.cikisNedeni });
  if (karantina) throw gecersiz(karantina);
  await sarfEmriDenetle(db, kisiId, g.uretimEmriId === undefined || g.uretimEmriId === null ? null : Number(g.uretimEmriId));
  await elleVerilebilirMi(db, g.uretimEmriId === undefined || g.uretimEmriId === null ? null : Number(g.uretimEmriId), g.cikisNedeni);
  const p = await kaynakPartisi(db, malzemeId, konumId, g.partiId === undefined ? undefined : g.partiId === null ? null : Number(g.partiId), 'partiId', kalite);
  const baskasinin = await elleCikisDenetle(db, [{ malzemeId, partiId: p.partiId }], g.uretimEmriId === undefined || g.uretimEmriId === null ? null : Number(g.uretimEmriId), g.cikisNedeni);
  await karantinadakiIadeDenetle(db, konum.tur, p.partiId);
  const sktNotu = await sktGecmisDenetle(db, p.partiId, g.sktOnay === true);
  const miktar = bindenMetin(binde(g.miktar));
  return korumali(async () => {
    const b = await sorgular.bakiyeKilitle(db, malzemeId, konumId, p.partiId, statuId, kalite);
    await yoldakiniYemesin(db, b?.miktar ?? '0', { malzemeId, konumId, partiId: p.partiId, statuId, kalite }, miktar);
    await hataliyiKoru(db, { malzemeId, konumId, partiId: p.partiId, statuId, kaliteDurumu: kalite }, binde(miktar), 'çıkarılamaz', null);
    if (kalite === 'serbest') await eksiKaliteDenetle(db, { malzemeId, konumId, partiId: p.partiId }, b?.miktar ?? '0', miktar, 'cikis');
    else await serbestOlmayaniKoru(db, malzemeId, kalite, b?.miktar ?? '0', miktar, 'çıkarılamaz');
    const onayliEksi = dusumDenetle(b?.miktar ?? '0', miktar, g.eksiOnay === true);
    const emir = g.uretimEmriId === undefined || g.uretimEmriId === null ? null : Number(g.uretimEmriId);
    // Karar bekleyen ve red parça rezerveye girmez (135): ayrılanı ne yer ne düşürür.
    if (kalite === 'serbest') {
      if (g.cikisNedeni === 'uretime_sarf') await sorulaninAyrilaniDus(db, soru, kisiId, { malzemeId, konumId, partiId: p.partiId, statuId, kalite, miktar: binde(miktar), uretimEmriId: emir });
      await rezerveyiAsmasin(db, malzemeId, null, emir, binde(miktar), { parti: p.partiId });
    }
    const verilen = await sarftaEksilen(db, soru, { malzemeId, konumId, partiId: p.partiId, statuId, kaliteDurumu: kalite, miktar: binde(miktar), uretimEmriId: emir, cikisNedeni: g.cikisNedeni });
    const not = [karar?.not ?? null, sktNotu, verilen].filter(Boolean).join(' · ') || null;
    const id = await sorgular.hareketYaz(db, hareket({
      tur: 'cikis', malzemeId, miktar, kisiId, partiId: p.partiId, partiSecimi: p.secim, kaynakKonumId: konumId, onayliEksi, kaynakStatuId: statuId, kaynakKaliteDurumu: kalite,
      cikisNedeni: g.cikisNedeni, uretimEmriId: emir, aciklama: not === null ? g.aciklama ?? null : [not, g.aciklama].filter(Boolean).join(' · ').slice(0, 200),
    }));
    await bakiyeDegistir(db, { malzemeId, konumId, partiId: p.partiId, statuId, kaliteDurumu: kalite, fark: -binde(miktar) });
    if (kalite === 'serbest') await rezerveDegistir(db, { malzemeId, statuId: null, uretimEmriId: emir, fark: -binde(miktar) });
    return { hareketIdler: [id], onayliEksi, ...(karar === null && baskasinin === null ? {} : { uyari: [karar?.uyari, baskasinin].filter(Boolean).join(' ') }) };
  });
}
// CNC takım stoğu (153 a, 164 b): kurulumda değişen takım ya da kullanılan uç seti kartın serbest bakiyesinden, ilk giren önce
// (çıkış önerisiyle) düşer. Yetmezse hiç düşülmez, eksiye inilmez; mevcut miktar döner. Yetkiyi çağıran korur.
export type CncTakimCikisiSonucu = { yeterli: true; hareketIdler: number[] } | { yeterli: false; mevcut: string };
// 3613 K2: takım raftan istasyona (ya da kişiye) çıktıktan sonra değişim önce istasyon konumundaki bakiyeden düşer; yoksa raftan
// düşerek raf iki kez azalırdı. İstasyon belli değilse (iş emri bilinmiyor) başka
// tezgâhın bakiyesine dokunulmaz: yalnız bugünkü gibi çıkış önerisiyle (raf, kabul, zemin) düşer. Belliyse önce o istasyondan, kalanı öneriden.
export async function cncTakimCikisi(db: Db, kisiId: number, g: { malzemeId: number; miktar: string; aciklama: string; istasyonId?: number | null }): Promise<CncTakimCikisiSonucu> {
  const hareketIdler: number[] = [];
  let kalan = binde(g.miktar);
  // Öneri kilitten sonra okunur: aynı anda alan kişi önerilen lotu bitirirse öteki lotta stok varken "yetersiz" denirdi.
  await sorgular.malzemeBakiyeleriniKilitle(db, g.malzemeId);
  const istasyonlar = g.istasyonId == null ? [] : await sorgular.istasyonBakiyeleri(db, g.malzemeId, g.istasyonId);
  const istasyondaki = istasyonlar.reduce((t, b) => t + binde(b.miktar), 0n);
  const oneri = await cikisOnerisiOku(db, g.malzemeId, bindenMetin(kalan > istasyondaki ? kalan - istasyondaki : 0n));
  if (kalan > istasyondaki && !oneri.yeterli) return { yeterli: false, mevcut: bindenMetin(istasyondaki + binde(oneri.mevcut)) };
  for (const b of istasyonlar) {
    if (kalan <= 0n) break;
    const al = binde(b.miktar) < kalan ? binde(b.miktar) : kalan;
    const c = await cikisYap(db, kisiId, { malzemeId: g.malzemeId, konumId: b.konumId, partiId: b.partiId, miktar: bindenMetin(al), cikisNedeni: 'diger', aciklama: g.aciklama.slice(0, 200) });
    hareketIdler.push(...c.hareketIdler);
    kalan -= al;
  }
  if (kalan <= 0n) return { yeterli: true, hareketIdler };
  for (const o of oneri.oneriler) {
    const c = await cikisYap(db, kisiId, { malzemeId: g.malzemeId, konumId: o.konumId, partiId: o.partiId, miktar: o.miktar, cikisNedeni: 'diger', aciklama: g.aciklama.slice(0, 200) });
    hareketIdler.push(...c.hareketIdler);
  }
  return { yeterli: true, hareketIdler };
}
export async function tasimaYap(db: Db, kisiId: number, g: TasimaKomutu): Promise<HareketCevabi> {
  const malzemeId = Number(g.malzemeId);
  const kaynak = Number(g.kaynakKonumId);
  const hedef = Number(g.hedefKonumId);
  if (kaynak === hedef) throw dogrulama('Kaynak ve hedef konum aynı.', 'hedefKonumId');
  const kaynakKonum = await aktifKonum(db, kaynak, 'kaynakKonumId');
  const hedefKonum = await elleHedefKonumu(db, hedef, 'hedefKonumId');
  const karantina = karantinaEngeli(kaynakKonum.tur, { hedefTuru: hedefKonum.tur });
  if (karantina) throw gecersiz(karantina);
  const p = await kaynakPartisi(db, malzemeId, kaynak, g.partiId === undefined ? undefined : g.partiId === null ? null : Number(g.partiId));
  const miktar = bindenMetin(binde(g.miktar));
  return korumali(async () => {
    // 4620 D4: lot partisi elle taşınırken de lot satırı bakiyeden önce kilitlenir; hazırlık konumundan çıkan son lot isteği kapatır.
    const lot = await lotuKilitle(db, p.partiId);
    const hazirlik = lot === null ? null : await hazirlikIstekleriniKilitle(db, p.partiId, kaynak);
    await siraliKilitle(db, { malzemeId, konumId: kaynak, partiId: p.partiId }, { malzemeId, konumId: hedef, partiId: p.partiId });
    const b = await sorgular.bakiyeKilitle(db, malzemeId, kaynak, p.partiId);
    await yoldakiniYemesin(db, b?.miktar ?? '0', { malzemeId, konumId: kaynak, partiId: p.partiId, kalite: 'serbest' }, miktar);
    await hataliyiKoru(db, { malzemeId, konumId: kaynak, partiId: p.partiId, statuId: null, kaliteDurumu: 'serbest' }, binde(miktar), 'taşınamaz', hedef);
    await eksiKaliteDenetle(db, { malzemeId, konumId: kaynak, partiId: p.partiId }, b?.miktar ?? '0', miktar, 'gonderme');
    const onayliEksi = dusumDenetle(b?.miktar ?? '0', miktar, g.eksiOnay === true);
    const id = await sorgular.hareketYaz(db, hareket({ tur: 'transfer', malzemeId, miktar, kisiId, partiId: p.partiId, partiSecimi: p.secim, kaynakKonumId: kaynak, hedefKonumId: hedef, onayliEksi, aciklama: g.aciklama ?? null }));
    await bakiyeDegistir(db, { malzemeId, konumId: kaynak, partiId: p.partiId, fark: -binde(miktar) });
    const ambalaj = b?.ambalajTur ? { tur: b.ambalajTur, olcu: b.ambalajOlcu ?? '', uzunluk: null, genislik: null, yukseklik: null, adet: null } : null;
    await bakiyeDegistir(db, { malzemeId, konumId: hedef, partiId: p.partiId, fark: binde(miktar), ilkGiris: b?.ilkGiris ?? null, ambalaj: ambalaj?.olcu === 'ozel' ? null : ambalaj });
    await hazirlikIstekleriniKapat(db, kisiId, hazirlik);
    if (lot !== null) await lotunPaylariniAyir(db, kisiId, [p.partiId]);
    return { hareketIdler: [id], onayliEksi };
  });
}

// ---- Statü değişimi (#1108, STK-S1) ------------------------------------------------------------------------------------------
// Aynı konumda transfer hareketi; yeni statü satırı değişim anıyla açılır (bekleme süresi statüye girişten, STK-S4). Statü kimliği
// Reçete ve Rota'nın tanımıdır; yoksa yabancı anahtar reddeder.
export async function statuDegistir(db: Db, kisiId: number, g: StatuDegistirKomutu): Promise<HareketCevabi> {
  const malzemeId = Number(g.malzemeId), konumId = Number(g.konumId), partiId = g.partiId === null ? null : Number(g.partiId);
  const kaynakStatuId = g.kaynakStatuId === null ? null : Number(g.kaynakStatuId), hedefStatuId = g.hedefStatuId === null ? null : Number(g.hedefStatuId);
  await aktifKonum(db, konumId, 'konumId');
  if (hedefStatuId !== null) {
    const statuKarti = (await statuler(db)).statuler.find((x) => x.id === hedefStatuId)?.malzemeNo;
    const kartEngeli = statuKartEngeli(statuKarti, (await malzemeOzeti(db, malzemeId))?.kod ?? null);
    if (kartEngeli) throw dogrulama(kartEngeli, 'hedefStatuId');
  }
  const miktar = bindenMetin(binde(g.miktar));
  return korumali(async () => {
    await siraliKilitle(db, { malzemeId, konumId, partiId, statuId: kaynakStatuId }, { malzemeId, konumId, partiId, statuId: hedefStatuId });
    const b = await sorgular.bakiyeKilitle(db, malzemeId, konumId, partiId, kaynakStatuId);
    const engel = statuDegisimiEngeli(kaynakStatuId, hedefStatuId, b?.miktar ?? '0', miktar);
    if (engel) throw dogrulama(engel, kaynakStatuId === hedefStatuId ? 'hedefStatuId' : 'miktar');
    await yoldakiniYemesin(db, b?.miktar ?? '0', { malzemeId, konumId, partiId, statuId: kaynakStatuId, kalite: 'serbest' }, miktar, YOLDAKI_NE_YAPMALI);
    await hataliyiKoru(db, { malzemeId, konumId, partiId, statuId: kaynakStatuId, kaliteDurumu: 'serbest' }, binde(miktar), 'değiştirilemez', null);
    await rezerveyiAsmasin(db, malzemeId, kaynakStatuId, null, binde(miktar), { parti: partiId });
    const id = await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId, miktar, kisiId, partiId, partiSecimi: partiId === null ? null : 'kisi', kaynakKonumId: konumId, hedefKonumId: konumId,
      kaynakStatuId, hedefStatuId, aciklama: g.aciklama ?? null,
    }));
    await bakiyeDegistir(db, { malzemeId, konumId, partiId, statuId: kaynakStatuId, fark: -binde(miktar) });
    await bakiyeDegistir(db, { malzemeId, konumId, partiId, statuId: hedefStatuId, fark: binde(miktar), ilkGiris: new Date().toISOString() });
    return { hareketIdler: [id], onayliEksi: false };
  });
}

// ---- Kalite durumu (134 a) ---------------------------------------------------------------------------------------------------
// Aynı konumda transfer hareketi (statüdeki gibi); parça yerinde kalır, statüsü ve ilk girişi değişmez. Kararın sahibi kalite ve
// Arkon'dur; stok yalnız hareketi yazar. Yolda teslime ayrılan miktar değişmez.
export interface KaliteDegisimi {
  malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaynak: KaliteDurumu; hedef: KaliteDurumu; miktar: bigint;
  uretimEmriId: number | null; aciklama: string; payKendi?: number;
  // Aynı işlemde satıra konmuş miktar geri alınıyor: satırın yoldaki teslime ayrılanı ona dokunmaz.
  azOnceKondu?: boolean;
  // Miktarın, üst işe ayrılması burada izlenmeyen kadarı (5629): işlemden önce de sonra da uygunsuzlukta kırmızı durur ya da çağıran kendisi ayırır.
  izlenmeyen?: bigint;
}
export async function kaliteDegistir(db: Db, kisiId: number, d: KaliteDegisimi): Promise<number> {
  const anahtar = { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.statuId };
  const miktar = bindenMetin(d.miktar);
  await siraliKilitle(db, { ...anahtar, kaliteDurumu: d.kaynak }, { ...anahtar, kaliteDurumu: d.hedef });
  const b = await sorgular.bakiyeKilitle(db, d.malzemeId, d.konumId, d.partiId, d.statuId, d.kaynak);
  const yolda = d.azOnceKondu === true ? 0n : binde(await sorgular.yoldaAyrilan(db, d.malzemeId, d.konumId, d.partiId, d.statuId, d.kaynak));
  const engel = kaliteDegisimiEngeli(d.kaynak, d.hedef, bindenMetin(binde(b?.miktar ?? '0') - yolda), miktar);
  if (engel) throw dogrulama(engel, 'miktar');
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId: d.malzemeId, miktar, kisiId, partiId: d.partiId, partiSecimi: d.partiId === null ? null : 'kisi', kaynakKonumId: d.konumId, hedefKonumId: d.konumId,
    kaynakStatuId: d.statuId, hedefStatuId: d.statuId, kaynakKaliteDurumu: d.kaynak, hedefKaliteDurumu: d.hedef, uretimEmriId: d.uretimEmriId, aciklama: d.aciklama,
    ...(d.payKendi === undefined ? {} : { payKendi: d.payKendi }),
  }));
  await bakiyeDegistir(db, { ...anahtar, kaliteDurumu: d.kaynak, fark: -d.miktar, yerindeKaliyor: true });
  await bakiyeDegistir(db, { ...anahtar, kaliteDurumu: d.hedef, fark: d.miktar, ilkGiris: b?.ilkGiris ?? null });
  const izlenen = d.miktar - (d.izlenmeyen ?? 0n);
  await besledigiIzlesin(db, kisiId, { ...d, miktar: izlenen });
  // Reddedilmiş parça sonradan kabul edilince ayrılanı, onaylanmış gibi partilerin olur (5720). Ara operasyonda ayrılan yalnız serbest parçayı tutar.
  const isi = d.statuId === null || d.kaynak !== 'red' || d.hedef !== 'serbest' || izlenen <= 0n ? null
    : d.uretimEmriId ?? (d.partiId === null ? null : (await sorgular.partiBul(db, d.partiId))?.uretimEmriId ?? null);
  if (isi !== null) await onaylananiPartilereAyir(db, { uretimEmriId: isi, kisiId }, { malzemeId: d.malzemeId, statuId: d.statuId, miktar: izlenen });
  return id;
}

// Kalite Merkezi'nin parti kararı (229 a): partinin bütün konum ve statülerdeki bakiyesi hedef kaliteye geçer; yoldaki teslime ayrılan
// miktar dokunulmaz kalır. Satır verilirse (320 a, NCR kısmi serbest bırakma) yalnız o bakiyeler o miktarla çevrilir; bulunmayan, sıfır ya da
// kullanılabilir miktarı aşan satırda hiçbir şey yazılmaz. Değişen satır yoksa boş dizi. Yetkiyi çağıran korur.
export async function partiKaliteDurumuYap(db: Db, kisiId: number, g: {
  partiId: number; hedef: KaliteDurumu; aciklama: string; uretimEmriId?: number | null;
  satirlar?: { konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }[];
  // KM-11 a (kart 1848): satır verilmezse bakiyeler sırayla en çok bu toplama kadar değişir; yoksa bütün bakiye.
  enCok?: string;
}): Promise<{ konumId: number; statuId: number | null; kaynak: KaliteDurumu; miktar: string; hareketId: number }[]> {
  const sonuc: { konumId: number; statuId: number | null; kaynak: KaliteDurumu; miktar: string; hareketId: number }[] = [];
  const bakiyeler = await sorgular.partininBakiyeleri(db, g.partiId, g.hedef);
  const ayni = (a: { konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu }, b: typeof a) =>
    a.konumId === b.konumId && a.statuId === b.statuId && a.kaliteDurumu === b.kaliteDurumu;
  const istenen = g.satirlar?.map((x) => {
    const miktar = binde(x.miktar);
    if (miktar <= 0n) throw gecersiz('Kalitesi değişecek miktar sıfırdan büyük olmalı.');
    const b = bakiyeler.find((s) => ayni(s, x));
    if (!b) throw gecersiz('Partinin bu konum ve kalitede bakiyesi yok.');
    if (g.satirlar!.filter((y) => ayni(y, x)).length > 1) throw gecersiz('Aynı bakiye için tek satır verilir.');
    return { s: b, miktar };
  });
  const satirlar = istenen?.map((x) => x.s) ?? bakiyeler;
  await siraliKilitle(db, ...satirlar.flatMap((s) => [s, { ...s, kaliteDurumu: g.hedef }].map((x) => ({ ...x, partiId: g.partiId }))));
  const plan: { s: (typeof bakiyeler)[number]; miktar: bigint }[] = [];
  if (g.enCok !== undefined && istenen) throw gecersiz('Satır ve en çok miktar birlikte verilmez.');
  let kalan = g.enCok === undefined ? null : binde(g.enCok);
  if (kalan !== null && kalan <= 0n) throw gecersiz('Kalitesi değişecek miktar sıfırdan büyük olmalı.');
  for (const [i, s] of satirlar.entries()) {
    const b = await sorgular.bakiyeKilitle(db, s.malzemeId, s.konumId, g.partiId, s.statuId, s.kaliteDurumu);
    const eldeki = binde(b?.miktar ?? '0') - binde(await sorgular.yoldaAyrilan(db, s.malzemeId, s.konumId, g.partiId, s.statuId, s.kaliteDurumu));
    let miktar = istenen ? istenen[i]!.miktar : eldeki;
    if (istenen && miktar > eldeki) throw gecersiz('Kalitesi değişecek miktar bakiyenin kullanılabilir miktarını aşıyor.');
    if (kalan !== null) { if (miktar > kalan) miktar = kalan; kalan -= miktar; }
    if (miktar > 0n) plan.push({ s, miktar });
  }
  for (const { s, miktar } of plan) {
    const hareketId = await kaliteDegistir(db, kisiId, {
      malzemeId: s.malzemeId, konumId: s.konumId, partiId: g.partiId, statuId: s.statuId, kaynak: s.kaliteDurumu, hedef: g.hedef, miktar,
      uretimEmriId: g.uretimEmriId ?? null, aciklama: g.aciklama,
    });
    sonuc.push({ konumId: s.konumId, statuId: s.statuId, kaynak: s.kaliteDurumu, miktar: bindenMetin(miktar), hareketId });
  }
  return sonuc;
}

// KM-11 a (kart 1848): partilerin malzeme kartı numarası; olmayan parti haritada yok.
export const partilerinMalzemeleri = async (db: Db, partiIdler: readonly number[]): Promise<Map<number, number>> =>
  new Map([...await sorgular.partilerinKaynagi(db, partiIdler)].map(([id, p]) => [id, p.malzemeId]));

// Denetim #15: karantinadan serbest bırakma yalnız Kalite Merkezi kararıyla (stok/disari); depo karantinadaki parçayı yalnız imha eder.
// Partinin karantina konumlarındaki bakiyesi statü ve kalitesi korunarak hedefe geçer (kaliteyi Kalite Merkezi ayrıca yazar); yoldaki
// teslime ayrılan dokunulmaz. Hedef verilmezse her karantina satırı partinin o karantinaya geldiği konuma döner (MRB kapanışında
// kullanıcıya ek adım yok), fasondan geldiyse mal kabul alanına; biri bilinmiyorsa hiçbir şey yazılmadan reddedilir. Bırakılacak bakiye yoksa boş dizi. Yetkiyi çağıran korur.
// 4825 fasonDonusu (uygunsuzluk "kullan" diye kapanıyor): hesabı açık fason adımının dönüşünden duran bölüm emriyle ve verilen kalitede çıkar;
// adımın sağlamına girer, sonraki adım onu alır. Giriş kontrolünde (GKK) hatalı bulunan bölüm bunun dışındadır, kırmızı kalır (5383).
// satir verilirse partinin yalnız o karantina satırı.
export async function karantinadanBirak(db: Db, kisiId: number, g: {
  partiId: number; hedefKonumId?: number | null; aciklama: string; miktar?: string; kaliteDurumu?: KaliteDurumu; satir?: RedYeri; fasonDonusu?: 'serbest' | 'sartli';
}): Promise<BirakilanParca[]> {
  const sonuc: BirakilanParca[] = [];
  const istenen = g.miktar === undefined ? null : binde(g.miktar);
  if (istenen !== null && istenen <= 0n) throw gecersiz('Serbest bırakılacak miktar sıfırdan büyük olmalı.');
  const satirlar: (Awaited<ReturnType<typeof sorgular.partininKarantinaBakiyeleri>>[number] & { hedefKonumId: number })[] = [];
  for (const s of await sorgular.partininKarantinaBakiyeleri(db, g.partiId)) {
    // 320 a: kalite verilirse aynı karantinadaki başka kalitedeki bakiye ne taşınır ne aşım hesabına girer.
    if (g.kaliteDurumu !== undefined && s.kaliteDurumu !== g.kaliteDurumu) continue;
    if (g.satir !== undefined && (s.konumId !== g.satir.konumId || s.statuId !== g.satir.statuId)) continue;
    const onceki = g.hedefKonumId == null ? await sorgular.karantinaOncesiKonumu(db, g.partiId, s.konumId) : null;
    // 4825: fasondan dönen parça firmaya geri yazılmaz, mal kabul alanına çıkar (GKK kabulündeki yer). 5380: sonradan pasife alınan yere
    // stok yazılamaz; o da bilinmiyor sayılır ki kullanıcı konum seçebilsin.
    const hedefKonumId = g.hedefKonumId ?? (onceki !== null && firmaKonumuMu(onceki.tur) ? await kabulKonumu(db) : onceki?.aktif === true ? onceki.id : null);
    if (hedefKonumId === null) throw gecersiz('Partinin karantinadan önceki konumu bilinmiyor; serbest bırakılacak konumu seçin.');
    satirlar.push({ ...s, hedefKonumId });
  }
  for (const id of new Set(satirlar.map((s) => s.hedefKonumId).concat(g.hedefKonumId ?? []))) {
    const hedef = await elleHedefKonumu(db, id, 'hedefKonumId');
    if (hedef.tur === 'karantina') throw gecersiz('Serbest bırakılan parça karantina dışında bir konuma gider.');
  }
  await siraliKilitle(db, ...satirlar.flatMap((s) => [s, { ...s, konumId: s.hedefKonumId }, ...(g.fasonDonusu === undefined ? [] : [{ ...s, konumId: s.hedefKonumId, kaliteDurumu: g.fasonDonusu }, { ...s, kaliteDurumu: 'karar_bekliyor' as const }])]
    .map((x) => ({ ...x, partiId: g.partiId }))));
  const kullanilabilir: { s: (typeof satirlar)[number]; b: Awaited<ReturnType<typeof sorgular.bakiyeKilitle>>; miktar: bigint }[] = [];
  for (const s of satirlar) {
    const b = await sorgular.bakiyeKilitle(db, s.malzemeId, s.konumId, g.partiId, s.statuId, s.kaliteDurumu);
    kullanilabilir.push({ s, b, miktar: binde(b?.miktar ?? '0') - binde(await sorgular.yoldaAyrilan(db, s.malzemeId, s.konumId, g.partiId, s.statuId, s.kaliteDurumu)) });
  }
  // Miktar verilmezse partinin bütün karantina bakiyesi gider; verilirse bakiyeler sırayla tüketilir, kalan karantinada kalır.
  let kalan = istenen;
  if (kalan !== null && kalan > kullanilabilir.reduce((t, x) => t + (x.miktar > 0n ? x.miktar : 0n), 0n)) {
    throw gecersiz('Serbest bırakılacak miktar karantinadaki kullanılabilir miktarı aşıyor.');
  }
  for (const { s, b, miktar: eldeki } of kullanilabilir) {
    if (kalan !== null && kalan <= 0n) break;
    const miktar = kalan !== null && kalan < eldeki ? kalan : eldeki;
    if (miktar <= 0n) continue;
    if (kalan !== null) kalan -= miktar;
    const anahtar = { malzemeId: s.malzemeId, partiId: g.partiId, statuId: s.statuId, kaliteDurumu: s.kaliteDurumu };
    const birak = async (pay: bigint, fason: Awaited<ReturnType<typeof karantinadakiFasonPaylari>>[number] | null): Promise<void> => {
      const hedefKalite = fason === null ? s.kaliteDurumu : g.fasonDonusu ?? s.kaliteDurumu;
      const ek = fason === null ? '' : sorgular.fasonNcrEki(fason.opNo);
      const hareketId = await sorgular.hareketYaz(db, hareket({
        tur: 'transfer', malzemeId: s.malzemeId, miktar: bindenMetin(pay), kisiId, partiId: g.partiId, partiSecimi: 'kisi', kaynakKonumId: s.konumId, hedefKonumId: s.hedefKonumId,
        kaynakStatuId: s.statuId, hedefStatuId: s.statuId, kaynakKaliteDurumu: s.kaliteDurumu, hedefKaliteDurumu: hedefKalite, aciklama: `${g.aciklama}${ek}`,
        ...(fason === null ? {} : { uretimEmriId: fason.uretimEmriId, isEmriId: fason.isEmriId }),
      }));
      await bakiyeDegistir(db, { ...anahtar, konumId: s.konumId, fark: -pay });
      await bakiyeDegistir(db, { ...anahtar, konumId: s.hedefKonumId, kaliteDurumu: hedefKalite, fark: pay, ilkGiris: b?.ilkGiris ?? null });
      sonuc.push({
        konumId: s.konumId, hedefKonumId: s.hedefKonumId, statuId: s.statuId, kaliteDurumu: hedefKalite, miktar: bindenMetin(pay), hareketId,
        ...(fason === null ? {} : { fason: { isEmriId: fason.isEmriId } }),
      });
    };
    let kalanPay = miktar;
    const adimlar = g.fasonDonusu === undefined ? [] : gkkRediHaric(await karantinadakiFasonPaylari(db, { malzemeId: s.malzemeId, konumId: s.konumId, partiId: g.partiId, statuId: s.statuId }));
    const bekleyen = adimlar.length === 0 ? null : await sorgular.bakiyeKilitle(db, s.malzemeId, s.konumId, g.partiId, s.statuId, 'karar_bekliyor');
    for (const [i, pay] of fasonRedBolumleri(miktar, binde(bekleyen?.miktar ?? '0'), adimlar).entries()) {
      if (pay <= 0n) continue;
      await birak(pay, adimlar[i]!);
      kalanPay -= pay;
    }
    if (kalanPay > 0n) await birak(kalanPay, null);
  }
  return sonuc;
}
export interface BirakilanParca {
  konumId: number; hedefKonumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; hareketId: number; fason?: { isEmriId: number };
}

// 335: emir başına sarf ve üretimden giriş fişinin satırları; sarf hurdanın fire çıkışını da içerir, hurda ayrıca verilir. Her istenen emir
// anahtardır (hareketsiz emir boş fiş). Kart ya da stok birimi yoksa null (uydurulmaz). Salt okur.
export interface EmirFisSatiri { malzemeId: number; stokKodu: string | null; birim: string | null; miktar: string }
export async function emirMalzemeFisleri(db: Db, emirIdler: readonly number[]): Promise<Map<number, { sarf: EmirFisSatiri[]; giris: EmirFisSatiri[]; hurda: EmirFisSatiri[] }>> {
  const sonuc = new Map(emirIdler.map((id) => [id, { sarf: [] as EmirFisSatiri[], giris: [] as EmirFisSatiri[], hurda: [] as EmirFisSatiri[] }]));
  if (emirIdler.length === 0) return sonuc;
  const satirlar = await sorgular.emirlerinFisHareketleri(db, emirIdler);
  const kartlar = await malzemeOzetleri(db, satirlar.map((x) => x.malzemeId));
  for (const x of satirlar) {
    const f = sonuc.get(x.emirId);
    const kart = kartlar.get(x.malzemeId);
    if (!f) continue;
    const satir = (miktar: string): EmirFisSatiri => ({ malzemeId: x.malzemeId, stokKodu: kart?.kod ?? null, birim: kart?.birim ?? null, miktar: bindenMetin(binde(miktar)) });
    if (binde(x.miktar) !== 0n) f[x.fis].push(satir(x.miktar));
    if (binde(x.hurda) !== 0n) f.hurda.push(satir(x.hurda));
  }
  return sonuc;
}

// ---- Sayım (DEP-16) ------------------------------------------------------------------------------------------------------------
// Kör sayım (1279 a, 1691 teyit): beklenen verilmezse sistem miktarı kilit altında okunur. Fark deponun eşiğini aşarsa stoğa yazılmaz,
// onaya gider (stok_sayim_farki); aynı gözde bekleyen fark varsa yeni sayım reddedilir. Eşik içi fark hemen yazılır; dört göz açıkken
// sayım onay yetkisi olanın kendi farkı eşiğe bakılmadan onaya gider (4815). 4997: işlem görmüş ve serbest olmayan satır da kendi durumunda
// sayılır, her farkı onaya gider; sistem miktarından yola çıkan parça düşülür.
export async function sayimYap(db: Db, kullanici: Kullanici, g: SayimKomutu, gunluk?: Gunluk): Promise<SayimCevabi> {
  const kisiId = kullanici.id;
  const konumId = Number(g.konumId);
  const konum = await aktifKonum(db, konumId, 'konumId', true);
  const satirlar = g.satirlar.map((s) => ({
    malzemeId: Number(s.malzemeId), partiId: s.partiId === null ? null : Number(s.partiId), statuId: s.statuId === null || s.statuId === undefined ? null : Number(s.statuId),
    kaliteDurumu: s.kaliteDurumu ?? 'serbest' as const, sayilan: s.sayilanMiktar, beklenen: s.beklenenMiktar, beklenenYolda: s.beklenenYolda,
  }));
  if (new Set(satirlar.map(yiginAnahtari)).size !== satirlar.length) throw dogrulama('Aynı satır iki kez sayılmış; sayfayı yenileyip yeniden sayın.', 'satirlar');
  const yalnizSerbest = yalnizSerbestSayilirMi(konum.tur);
  if (yalnizSerbest && !satirlar.every(serbestYiginMi)) throw gecersiz(FASON_SAYIM_ENGELI);
  const esik = await sorgular.konumunSayimEsigi(db, konumId);
  const hareketIdler: number[] = [];
  let onayaGiden = 0;
  await korumali(async () => {
    await sorgular.gozunSatirlariniKilitle(db, konumId, [...new Set(satirlar.map((s) => s.malzemeId))]);
    // Kilit beklenirken ayar açılmış olabilir: kilitlerden sonra okunur.
    const herFark = kendiSayimiOnayaGiderMi(await sistemAyariOku(db, 'stok.sayim-dort-goz'), islemVarMi(kullanici, 'stok.sayim-onayla'));
    const yoldakiler = new Map((await sorgular.konumdakiYoldaAyrilanlar(db, konumId)).map((y) => [yiginAnahtari(y), binde(y.miktar)]));
    const goz = (await sorgular.konumBakiyeleri(db, konumId)).map((b) => {
      const yolda = yoldakiler.get(yiginAnahtari(b)) ?? 0n;
      return { malzemeId: b.malzemeId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu, bakiye: binde(b.miktar), yolda, sistem: binde(b.miktar) - yolda };
    });
    const gozde = new Map(goz.map((b) => [yiginAnahtari(b), b]));
    // 5013: kendiliğinden kapanma yolu kalmamış eksi satır da sayılır ve ötekilerle birlikte istenir. Yoldaki payı olan satır teslimini bekler.
    const sayilanMalzemeler = new Set(satirlar.map((s) => s.malzemeId));
    const eksiEngelleri = new Map<string, string | null>();
    for (const b of yalnizSerbest ? [] : goz) {
      if (!serbestYiginMi(b) && b.bakiye < 0n && sayilanMalzemeler.has(b.malzemeId)) eksiEngelleri.set(yiginAnahtari(b), await eksiSatiriEngeli(db, { ...b, konumId }));
    }
    const dolular = goz.filter((b) => b.sistem > 0n || eksiEngelleri.get(yiginAnahtari(b)) === null);
    const adlandir = async (y: SayimYigini): Promise<[string, string]> => {
      const o = await malzemeOzeti(db, y.malzemeId);
      return [o?.ad ?? o?.kod ?? `Kart ${String(y.malzemeId)}`, yiginAdi(y, new Map((await statuler(db)).statuler.map((x) => [x.id, x.ad])))];
    };
    const farklar: ((typeof satirlar)[number] & { sistem: bigint; fark: bigint; kayitli: boolean })[] = [];
    for (const s of satirlar) {
      const b = gozde.get(yiginAnahtari(s));
      const ayrinti = { malzemeId: s.malzemeId, partiId: s.partiId, neden: GOZ_DEGISTI_NEDENI };
      if (!serbestYiginMi(s) && b === undefined) throw cakisma(SAYIM_DEGISTI, ayrinti);
      const eksiEngeli = eksiEngelleri.get(yiginAnahtari(s)) ?? null;
      if (eksiEngeli !== null) throw cakisma(eksiYiginEngeli(...await adlandir(s), eksiEngeli), ayrinti);
      const degisti = (s.beklenen !== undefined && binde(s.beklenen) !== (b?.bakiye ?? 0n)) || (s.beklenenYolda !== undefined && binde(s.beklenenYolda) !== (b?.yolda ?? 0n));
      if (degisti) throw cakisma(SAYIM_DEGISTI, { ...ayrinti, guncel: bindenMetin(b?.bakiye ?? 0n) });
      farklar.push({ ...s, sistem: b?.sistem ?? 0n, fark: binde(s.sayilan) - (b?.sistem ?? 0n), kayitli: b !== undefined });
    }
    const eksikYigin = yalnizSerbest ? undefined : birlikteSayilmayanlar(satirlar, dolular)[0];
    if (eksikYigin !== undefined) throw cakisma(birlikteSayimEngeli(...await adlandir(eksikYigin)), { malzemeId: eksikYigin.malzemeId, partiId: eksikYigin.partiId, neden: GOZ_DEGISTI_NEDENI });
    // Okuduğu miktarı göndermeyen ekran durumları ayırt etmiyordur; ayrılmamış sayım yazılmaz.
    const korSatir = satirlar.find((s) => (s.beklenen === undefined && karisanVarMi(s, dolular)) || (s.beklenenYolda === undefined && (yoldakiler.get(yiginAnahtari(s)) ?? 0n) !== 0n));
    if (korSatir) throw cakisma(SAYIM_DEGISTI, { malzemeId: korSatir.malzemeId, partiId: korSatir.partiId, neden: GOZ_DEGISTI_NEDENI });
    const kayma = durumKaymasi(farklar.map((s) => (serbestYiginMi(s) || s.sistem >= 0n ? s : { ...s, eksiKapanisi: -s.sistem })));
    const sonHareketId = await sorgular.sonHareketKimligi(db);
    for (const s of farklar) {
      const { malzemeId, partiId, statuId, kaliteDurumu } = s;
      const sistem = bindenMetin(s.sistem);
      const f = sayimFarki(sistem, s.sayilan);
      if (f.tur === 'yok') continue;
      if (yalnizSerbest && f.tur === 'sayim_fazla' && binde(s.sayilan) > 0n && karisanVarMi(s, dolular)) throw cakisma(fasonFazlasiEngeli((await adlandir(s))[0]), { malzemeId, partiId });
      // Eksiye düşmüş serbest satırı kapatan 0'da başka satırın parçası sayılmış olamaz.
      const kapatan = s.sistem < 0n && binde(s.sayilan) === 0n;
      if (serbestYiginMi(s) && !kapatan && (g.okunanHareketId !== undefined || f.tur === 'sayim_fazla')
        && await sorgular.sayarkenDegistiMi(db, { malzemeId, konumId, partiId, okunanHareketId: g.okunanHareketId ?? null })) {
        if (g.okunanHareketId === undefined) throw cakisma(azOnceCiktiEngeli((await adlandir(s))[0]), { malzemeId, partiId });
        throw cakisma(SAYIM_DEGISTI, { malzemeId, partiId, neden: GOZ_DEGISTI_NEDENI });
      }
      // Gönderilip henüz alınmamış parça gözde durabilir: serbeste katılmışsa teslim alınınca ikinci kez yazılırdı.
      const yoldakiKatilmis = f.tur === 'sayim_fazla' && goz.some((b) => b.yolda > 0n && yiginAnahtari(b) !== yiginAnahtari(s) && karisirMi(s, b));
      if (sayimOnayaGiderMi(sistem, s.sayilan, esik, herFark || !serbestYiginMi(s) || yoldakiKatilmis || kayma.ters.has(yiginAnahtari(s)))) {
        // Onayda yazılamayacak fark beklemeye alınmaz: hizmet kartı bakiye açmaz (KD-013).
        if (!s.kayitli) {
          const o = await malzemeOzeti(db, malzemeId);
          if (o && !stoklanirMi(o.tur)) throw dogrulama(`${o.ad ?? o.kod}: hizmet stoklanmaz; hizmetten çıkan malzeme kendi kartıyla girer.`, 'malzemeId');
        }
        await konumAcikKilitle(db, konumId);
        const id = await sorgular.sayimFarkiEkle(db, {
          konumId, malzemeId, partiId, sistemMiktar: sistem, sayilanMiktar: bindenMetin(binde(s.sayilan)), sayanKisiId: kisiId, statuId, kaliteDurumu, sonHareketId,
          yalnizRet: kayma.yalnizRet.has(yiginAnahtari(s)),
        });
        if (id === null) throw cakisma(bekleyenFarkEngeli(...await adlandir(s)), { malzemeId, partiId });
        onayaGiden += 1;
        continue;
      }
      const yon = f.tur === 'sayim_fazla' ? { hedefKonumId: konumId } : { kaynakKonumId: konumId };
      hareketIdler.push(await sorgular.hareketYaz(db, hareket({ tur: f.tur, malzemeId, miktar: f.miktar, kisiId, partiId, partiSecimi: partiId === null ? null : 'kisi', ...yon })));
      await bakiyeDegistir(db, { malzemeId, konumId, partiId, fark: s.fark });
    }
    // Sayılamayan eksi satır, tamamı yola çıkmış satır ve firmadaki işlem görmüş parça sayılmaz; göz onlarsız sayılmış olur.
    const sayilacaklar = goz.filter((b) => b.sistem !== 0n && (serbestYiginMi(b) || (!yalnizSerbest && dolular.includes(b))));
    if (gozTamSayildiMi(sayilacaklar.map((b) => ({ ...b, miktar: bindenMetin(b.sistem) })), satirlar)) await sorgular.konumSayildi(db, konumId);
  });
  if (onayaGiden > 0) await sayimOnayBekliyorBildir(db, kisiId, gunluk);
  return { hareketIdler, farkSayisi: hareketIdler.length, onayaGiden };
}

// ---- Sayım farkı onayı (1279 a, 1691 teyit) ------------------------------------------------------------------------------
export async function sayimFarklari(db: Db): Promise<SayimFarklariCevabi> {
  const l = await sorgular.sayimFarklari(db);
  const ad = await adlar(db, l.map((f) => f.malzemeId));
  const kisiler = await kisiAdlari(db, [...new Set(l.flatMap((f) => (f.kararKisiId === null ? [f.sayanKisiId] : [f.sayanKisiId, f.kararKisiId])))]);
  const nolar = await emirNoHaritasi(db, l.map((f) => f.partiEmirId));
  const emirDurumu = await emirDurumlari(db, l.flatMap((f) => (f.durum === 'bekliyor' && f.partiEmirId !== null ? [f.partiEmirId] : [])));
  const acikEmirNo = (f: sorgular.SayimFarkiHam): string | null => {
    const durum = f.partiEmirId === null ? undefined : emirDurumu.get(f.partiEmirId);
    if (durum === undefined || !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(durum)) return null;
    return emirNoDe(nolar, f.partiEmirId) ?? `#${String(f.partiEmirId)}`;
  };
  const ek = await bekleyenEkleri(db, l.filter((f) => f.durum === 'bekliyor'));
  return {
    farklar: l.map((f) => ({
      id: f.id, konumId: f.konumId, konumKod: f.konumKod, depoId: f.depoId, malzemeId: f.malzemeId, malzemeAd: ad.get(f.malzemeId) ?? null, partiId: f.partiId,
      partiEtiketi: f.partiId === null ? null : partiEtiketi({ lotNo: f.lotNo, tedarikciPartiNo: f.tedarikciPartiNo, dokumNo: f.dokumNo, uretimEmriId: f.partiEmirId }, emirNoDe(nolar, f.partiEmirId)),
      sistemMiktar: f.sistemMiktar, sayilanMiktar: f.sayilanMiktar, fark: bindenMetin(binde(f.sayilanMiktar) - binde(f.sistemMiktar)), guncelMiktar: f.guncelMiktar,
      sayanKisiId: f.sayanKisiId, sayanAd: kisiler.get(f.sayanKisiId) ?? null, sayimZamani: f.sayimZamani, durum: f.durum,
      kararAd: f.kararKisiId === null ? null : kisiler.get(f.kararKisiId) ?? null, kararZamani: f.kararZamani, kararNotu: f.kararNotu, hareketId: f.hareketId, surum: f.surum,
      kaynak: f.kaynak, neden: f.neden, aciklama: f.aciklama, dortGozsuz: f.dortGozsuz, acikEmirNo: acikEmirNo(f), baskaDurumda: f.baskaDurumda,
      statuId: f.statuId, kaliteDurumu: f.kaliteDurumu, yalnizRet: f.yalnizRet, ayiranlar: ek.get(f.id)?.ayiranlar ?? [], notlar: ek.get(f.id)?.notlar ?? [],
    })),
    dortGoz: await sistemAyariOku(db, 'stok.sayim-dort-goz'),
    esikler: await sorgular.sayimEsikleri(db),
  };
}
const eksiFarkiMi = (f: sorgular.SayimFarkiHam): boolean => !serbestYiginMi(f) && binde(f.sistemMiktar) < 0n;
// 5013: verilen farklardan eksi satırı kapatanların işleri; toplu onayda ilk stok kilidinden önce hepsi birden.
export async function eksiFarkSahipleriniKilitle(db: Db, idler: readonly number[]): Promise<Set<number>> {
  const farklar: sorgular.SayimFarkiHam[] = [];
  for (const id of idler) { const f = await sorgular.sayimFarkiBul(db, id, false); if (f !== null && f.durum === 'bekliyor' && eksiFarkiMi(f)) farklar.push(f); }
  return eksiSahipleriniKilitle(db, farklar);
}
// 4997: onaylayanın görmesi gerekenler; bekleyen fark başına.
async function bekleyenEkleri(db: Db, l: readonly sorgular.SayimFarkiHam[]): Promise<Map<number, { ayiranlar: { emirNo: string; miktar: string }[]; notlar: string[] }>> {
  if (l.length === 0) return new Map();
  const partiler = [...new Set(l.flatMap((f) => (f.partiId === null ? [] : [f.partiId])))];
  const statuAdlari = new Map((await statuler(db)).statuler.map((x) => [x.id, x.ad]));
  const yazilmis: (SayimOlayi & { id: null })[] = (await sorgular.lotlarinSayimHareketleri(db, partiler)).map((h) => ({ ...h, id: null, fark: h.fazla ? binde(h.miktar) : -binde(h.miktar) }));
  const bekleyen = l.map((f) => ({
    id: f.id, malzemeId: f.malzemeId, partiId: f.partiId, statuId: f.statuId, kaliteDurumu: f.kaliteDurumu, konumId: f.konumId, konumKod: f.konumKod,
    fark: binde(f.sayilanMiktar) - binde(f.sistemMiktar), tarih: null,
  }));
  const kararli = (await sorgular.lotlarinKararliBakiyeleri(db, partiler)).map((k) => ({ ...k, miktar: binde(k.miktar) }));
  const yolda = new Map((await sorgular.farklarinYoldakisi(db, l.map((f) => f.id))).map((y) => [y.id, binde(y.miktar)]));
  const rezerveler = await sorgular.rezerveler(db, [...new Set(l.map((f) => f.malzemeId))]);
  const nolar = await emirNoHaritasi(db, rezerveler.map((r) => r.uretimEmriId));
  const sonuc = new Map<number, { ayiranlar: { emirNo: string; miktar: string }[]; notlar: string[] }>();
  for (const [i, f] of l.entries()) {
    const olay = bekleyen[i]!;
    const ayiranlar = olay.fark >= 0n ? [] : rezerveler.filter((r) => r.malzemeId === f.malzemeId && r.statuId === f.statuId);
    const ayrilan = ayiranlar.reduce((t, r) => t + binde(r.miktar), 0n);
    const kalan = ayiranlar.length === 0 ? null : f.statuId === null ? await farktanSonraKalan(db, f.malzemeId, f.partiId, olay.fark, ayrilan) : binde(await sorgular.statuToplami(db, f.malzemeId, f.statuId)) + olay.fark;
    sonuc.set(f.id, {
      ayiranlar: ayiranlar.map((r) => ({ emirNo: emirNoDe(nolar, r.uretimEmriId) ?? `#${String(r.uretimEmriId)}`, miktar: r.miktar })),
      notlar: sayimFarkiNotlari({ ...olay, yalnizRet: f.yalnizRet, eksiKapanisi: eksiFarkiMi(f) }, {
        olaylar: [...bekleyen.filter((x) => x.id !== f.id), ...yazilmis], kararli: kararli.filter((k) => k.malzemeId === f.malzemeId && k.partiId === f.partiId),
        yolda: yolda.get(f.id) ?? 0n, ayrilan, kalan, eskiYontem: f.kaynak === 'sayim' && f.sonHareketId === null, statuAdlari,
      }),
    });
  }
  return sonuc;
}
async function bekleyenSayimFarki(db: Db, kisiId: number, id: number): Promise<sorgular.SayimFarkiHam> {
  const f = await sorgular.sayimFarkiBul(db, id, true);
  if (!f) throw bulunamadi('Sayım farkı bulunamadı.');
  // Karar anındaki ayar geçerlidir (4745): fark kilitlendikten sonra, kararla aynı işlemde okunur.
  const engel = sayimKarariEngeli(f, kisiId, await sistemAyariOku(db, 'stok.sayim-dort-goz'));
  if (engel !== null) throw f.sayanKisiId === kisiId && f.durum === 'bekliyor' ? yetkiYok(engel) : cakisma(engel);
  return f;
}
// Onayda sayımdaki fark (sayılan - sistem) hareketle yazılır; sayım ile onay arasındaki hareketler korunur. Hareketin kişisi
// onaylayandır; sayanı fark kaydı taşır.
export async function sayimFarkiOnayla(db: Db, kisiId: number, id: number, g: { surum: number; not?: string | null | undefined }, gunluk?: Gunluk): Promise<SayimFarklariCevabi> {
  const sayan = await sayimFarkiOnayYaz(db, kisiId, id, g);
  await sayimSonucuBildir(db, [{ id, sayan }], 'onaylandi', kisiId, gunluk);
  return sayimFarklari(db);
}
// Tek farkın onayı; toplu onay (3417 a) her fark için ayrı ara kayıtta çağırır. Farkı sayan kişiyi döner (sonuç bildirimi ona gider).
export async function sayimFarkiOnayYaz(db: Db, kisiId: number, id: number, g: { surum: number; not?: string | null | undefined }): Promise<number> {
  return korumali(async () => {
    // Sıfırlama "gözü 0 yap" demektir (3417 a): gönderimden sonra stok değiştiyse ya da emre ayrıldıysa eski farkla yazılmaz.
    // Kilit sırası sıfırlama komutuyla aynı: kartın rezerve kilidi farkın satır kilidinden ve bakiyeden önce (kilitlenme olmasın).
    const on = await sorgular.sayimFarkiBul(db, id, false);
    if (on?.kaynak === 'sifirlama') await sorgular.rezerveKilidi(db, on.malzemeId);
    const kilitliler = await eksiFarkSahipleriniKilitle(db, [id]);
    const f = await bekleyenSayimFarki(db, kisiId, id);
    await aktifKonum(db, f.konumId, 'id', true);
    if (f.kaynak === 'sifirlama') {
      const r = await sorgular.rezerveler(db, [f.malzemeId]);
      const nolar = await emirNoHaritasi(db, r.map((x) => x.uretimEmriId));
      const engel = sifirlamaKartEngeli(r.map((x) => ({ statuId: x.statuId, uretimEmriId: x.uretimEmriId, emirNo: emirNoDe(nolar, x.uretimEmriId) })), await sorgular.acikAyirmaIstekleri(db, f.malzemeId));
      if (engel !== null) throw gecersiz(engel);
    }
    const fark = binde(f.sayilanMiktar) - binde(f.sistemMiktar);
    if (f.yalnizRet) throw cakisma(YALNIZ_RET_ENGELI, { id: f.id });
    await sorgular.gozunSatirlariniKilitle(db, f.konumId, [f.malzemeId]);
    const b = await sorgular.bakiyeKilitle(db, f.malzemeId, f.konumId, f.partiId, f.statuId, f.kaliteDurumu);
    if (f.kaynak === 'sifirlama' && binde(b?.miktar ?? '0') !== binde(f.sistemMiktar)) {
      throw cakisma(`${f.konumKod}: sıfırlamaya gönderildikten sonra stok değişti (${bindenMetin(binde(b?.miktar ?? '0'))}); farkı reddedip yeniden gönderin.`, { id: f.id });
    }
    if (eksiFarkiMi(f)) {
      // Fark kayıttaki miktara göredir; satır o arada değiştiyse (kapandı, başka iş yazdı) aynı fark yanlış sonuç bırakır.
      if (binde(b?.miktar ?? '0') !== binde(f.sistemMiktar) || (await eksininSahipleri(db, f)).some((e) => !kilitliler.has(e))) throw cakisma(EKSI_DEGISTI_ENGELI, { id: f.id });
      const neden = await eksiSatiriEngeli(db, f);
      if (neden !== null) throw cakisma(eksiOnayEngeli(neden), { id: f.id });
    }
    if (f.sonHareketId !== null) {
      if (await sorgular.sonrakiKaliteKarariVarMi(db, { ...f, sonHareketId: f.sonHareketId }) || await sorgular.hataliFarkiDuzeldiMi(db, { ...f, sonHareketId: f.sonHareketId })) throw cakisma(KARAR_DEGISTI_ENGELI, { id: f.id });
      const yolda = binde(await sorgular.yoldaAyrilan(db, f.malzemeId, f.konumId, f.partiId, f.statuId, f.kaliteDurumu));
      if (onaydaYetmezMi(f, { bakiye: binde(b?.miktar ?? '0'), yolda, fark })) throw cakisma(ONAYDA_YETMEZ_ENGELI, { id: f.id });
    } else if (f.kaynak === 'sayim' && fark > 0n && binde(f.sayilanMiktar) > 0n && await sorgular.gozdeBaskaDurumVar(db, f)) throw cakisma(SAYIM_FAZLASI_ONAY_ENGELI, { id: f.id });
    const yon = fark > 0n ? { tur: 'sayim_fazla' as const, hedefKonumId: f.konumId, hedefStatuId: f.statuId, hedefKaliteDurumu: f.kaliteDurumu }
      : { tur: 'sayim_eksik' as const, kaynakKonumId: f.konumId, kaynakStatuId: f.statuId, kaynakKaliteDurumu: f.kaliteDurumu };
    const hareketId = await sorgular.hareketYaz(db, hareket({
      ...yon, malzemeId: f.malzemeId, miktar: bindenMetin(fark < 0n ? -fark : fark), kisiId, partiId: f.partiId, partiSecimi: f.partiId === null ? null : 'kisi',
      aciklama: `${f.kaynak === 'sifirlama' ? 'Sıfırlama' : 'Sayım farkı'} #${f.id} onayı${f.sayanKisiId === kisiId ? ' (dört gözsüz)' : ''}`,
    }));
    await bakiyeDegistir(db, { malzemeId: f.malzemeId, konumId: f.konumId, partiId: f.partiId, statuId: f.statuId, kaliteDurumu: f.kaliteDurumu, fark });
    if (fark > 0n && f.kaliteDurumu !== 'serbest') await hataliLotaGireniTut(db, { hareketId, kisiId });
    await surumluGuncelle({
      guncelle: () => sorgular.sayimFarkiKarar(db, id, g.surum, { durum: 'onaylandi', kisiId, not: g.not ?? null, hareketId }),
      varMi: () => sorgular.sayimFarkiVarMi(db, id), bulunamadiIletisi: 'Sayım farkı bulunamadı.',
    });
    return f.sayanKisiId;
  });
}
export async function sayimFarkiReddet(db: Db, kisiId: number, id: number, g: { surum: number; neden: string }, gunluk?: Gunluk): Promise<SayimFarklariCevabi> {
  const f = await bekleyenSayimFarki(db, kisiId, id);
  await surumluGuncelle({
    guncelle: () => sorgular.sayimFarkiKarar(db, id, g.surum, { durum: 'reddedildi', kisiId, not: g.neden, hareketId: null }),
    varMi: () => sorgular.sayimFarkiVarMi(db, id), bulunamadiIletisi: 'Sayım farkı bulunamadı.',
  });
  await sayimSonucuBildir(db, [{ id, sayan: f.sayanKisiId }], 'reddedildi', kisiId, gunluk);
  return sayimFarklari(db);
}
export async function sayimEsigiDegistir(db: Db, depoId: number, g: { surum: number; esikYuzde: string }): Promise<SayimFarklariCevabi> {
  await surumluGuncelle({
    guncelle: () => sorgular.sayimEsigiYaz(db, depoId, g.surum, g.esikYuzde),
    varMi: () => sorgular.depoVarMi(db, depoId), bulunamadiIletisi: 'Depo bulunamadı.',
  });
  return sayimFarklari(db);
}

// ---- Geri alma (DEP-17, DEP-18, DEP-19, DEP-53) --------------------------------------------------------------------------------
// Soru 186 a: ürün sevkinin teslim çıkışı, iş faturalıyken ne elle ne sevkiyatın teslim geri almasıyla çevrilir. Fatura işe bağlıdır
// (Finans).
async function faturaliSevkDenetle(db: Db, h: { tur: string; cikisNedeni: string | null; aciklama: string | null }): Promise<void> {
  const isId = sevkTeslimIsi(h);
  if (isId === null) return;
  const engel = faturaliSevkEngeli(await acikSevkFaturaNolari(db, { isId, kalemId: null }));
  if (engel) throw cakisma(engel);
}
// 1387 a: elle eksiye düşüm onayı ayrı işlemdir (stok.eksi-onayla, yalnız müdür). Terminalin ve akışların kendi eksisi bu onayı istemez;
// onlar uçtan değil, çağıranın işleminden yazar.
// 2099-5 a: SKT'si geçmiş lot müdür onayı olmadan çıkmaz; onay ayrı işlemdir (stok.skt-onayla), eksi onayını açmaz.
// Onaylı çıkışta hareketin açıklamasına yazılacak not döner (onay hareketle kalır); geçmemiş lotta null.
export async function sktGecmisDenetle(db: Db, partiId: number | null, onayli: boolean): Promise<string | null> {
  if (partiId === null) return null;
  const skt = await sorgular.partiSonKullanma(db, partiId);
  if (!sktGecmisMi(skt, sktBugun())) return null;
  if (!onayli) throw onayGerekli(SKT_GECMIS_ONAY_GEREKLI, { sonKullanma: skt, sktOnayi: true });
  return `SKT ${skt} geçmiş, müdür onayıyla`;
}
export function sktOnayiDenetle(k: Kullanici, g: { sktOnay?: boolean | undefined }): void {
  if (g.sktOnay === true && !islemVarMi(k, 'stok.skt-onayla')) throw yetkiYok('Son kullanma tarihi geçmiş lotu çıkarma onayı yetkiniz yok; müdür onaylar.');
}
export function eksiOnayiDenetle(k: Kullanici, g: { eksiOnay?: boolean | undefined }): void {
  if (g.eksiOnay === true && !islemVarMi(k, 'stok.eksi-onayla')) throw yetkiYok('Stoğu eksiye düşürme onayı yetkiniz yok; müdür onaylar.');
}
// Geri almayı isteyen. stok-merkezi akışın yazdığı hareketi almaz (1388 a); kişinin iki yolu da (stok-merkezi, uretim-akisi) sayımın dayandığı
// hareketi almaz (5007). kendi: akışların ve belge düzeltmesinin kendi geri alması.
export type GeriAlan = 'kendi' | 'stok-merkezi' | 'uretim-akisi';
const geriAlinmazNedeni = (h: HareketHam, belgeden: boolean, geriAlan: GeriAlan): string | null => geriAlmaEngeli({
  tur: h.tur, geriAlindi: h.geriAlindi, malKabulSatiriMi: h.malKabulSatiriMi && !belgeden, disCagriMi: kaliteKarariHareketiMi(h) && !belgeden, elleAkis: geriAlan === 'stok-merkezi' ? h.akis : null,
});
export async function tersCevir(db: Db, kisiId: number, hareketId: number, eksiOnay: boolean, aciklama: string | null, malKabulDuzeltmesi = false, geriAlan: GeriAlan = 'kendi'): Promise<number> {
  const h = await sorgular.hareketBul(db, hareketId);
  if (!h) throw bulunamadi('Hareket bulunamadı.');
  const engel = geriAlinmazNedeni(h, malKabulDuzeltmesi, geriAlan);
  if (geriAlan !== 'kendi' && h.tur !== 'geri_alma' && !h.geriAlindi) await eksiKapanisiDenetle(db, h);
  if (geriAlan !== 'kendi' && firmaSecimiGecisiMi(h.aciklama)) throw cakisma(FIRMA_GECISI_KALIR);
  if (engel) throw cakisma(engel);
  if (geriAlan !== 'kendi' && await sorgular.kararlaKapandiMi(db, h)) throw cakisma(h.tur === 'cikis' ? CIKIS_KARARDAN_ONCE : SAYIM_KARARLA_DUZELDI);
  await faturaliSevkDenetle(db, h);
  await iadeliSevkDenetle(db, h);
  const y = tersYon(h.kaynakKonumId, h.hedefKonumId);
  return korumali(async () => {
    let onayliEksi = false;
    // Statü ve kalite de ters döner: hareketin hedefinden kaynağına (boş kalite serbesttir).
    const ks = h.hedefStatuId, hs = h.kaynakStatuId;
    const kq = h.hedefKaliteDurumu ?? 'serbest', hq = h.kaynakKaliteDurumu ?? 'serbest';
    // 4620 D2: lot devrinde parti de ters döner (Risk koşul 5): hedef partiden kaynak partiye.
    const kp = h.hedefPartiId ?? h.partiId, hp = h.partiId;
    await siraliKilitle(db, { malzemeId: h.malzemeId, konumId: y.kaynak, partiId: kp, statuId: ks, kaliteDurumu: kq },
      { malzemeId: h.malzemeId, konumId: y.hedef, partiId: hp, statuId: hs, kaliteDurumu: hq });
    if (geriAlan !== 'kendi') await teslimParcasiDenetle(db, h);
    if (y.kaynak !== null) {
      const b = await sorgular.bakiyeKilitle(db, h.malzemeId, y.kaynak, kp, ks, kq);
      // 4298 g: doğrudan sevk komutunun hareketi (giriş, çevirme, sarf) eksi onayıyla da geri alınmaz; çıkışı duran girişi silmek parçayı iki yerde sayar.
      if (await sorgular.dogrudanSevkMi(db, h.id) && binde(b?.miktar ?? '0') < binde(h.miktar)) throw cakisma(DOGRUDAN_SEVK_GERI_ALMA);
      onayliEksi = dusumDenetle(b?.miktar ?? '0', h.miktar, eksiOnay);
    }
    const id = await sorgular.hareketYaz(db, hareket({
      tur: 'geri_alma', malzemeId: h.malzemeId, miktar: h.miktar, kisiId, partiId: kp, partiSecimi: kp === null ? null : 'kisi', hedefPartiId: h.hedefPartiId === null ? null : hp,
      kaynakKonumId: y.kaynak, hedefKonumId: y.hedef, onayliEksi, uretimEmriId: h.uretimEmriId, geriAlinanId: h.id, aciklama,
      kaynakStatuId: y.kaynak === null ? null : ks, hedefStatuId: y.hedef === null ? null : hs,
      kaynakKaliteDurumu: y.kaynak === null ? null : h.hedefKaliteDurumu, hedefKaliteDurumu: y.hedef === null ? null : h.kaynakKaliteDurumu,
    }));
    if (y.kaynak !== null) await bakiyeDegistir(db, { malzemeId: h.malzemeId, konumId: y.kaynak, partiId: kp, statuId: ks, kaliteDurumu: kq, fark: -binde(h.miktar) });
    if (y.hedef !== null) await bakiyeDegistir(db, { malzemeId: h.malzemeId, konumId: y.hedef, partiId: hp, statuId: hs, kaliteDurumu: hq, fark: binde(h.miktar) });
    // Teslimin hareketi geri alındıysa teslim iptal olur ve kapattığı istek yeniden açılır: sayım ve istek teslim edilmiş saymasın.
    const t = await sorgular.teslimGeriAlindi(db, h.id, kisiId);
    const istek = t?.istekId == null ? null : await sorgular.istekBul(db, t.istekId, true);
    if (istek?.durum === 'teslim') {
      await sorgular.istekGecir(db, istek.id, istek.surum, { kaynaklar: ['teslim'], durum: 'acik', karsilanan: null, kapatanKisiId: null });
      await kalanlariniIptalEt(db, istek, kisiId);
    }
    return id;
  });
}
export async function geriAlinandaYoldakiniKoru(db: Db, hareketler: readonly HareketHam[], geriAlan: GeriAlan): Promise<void> {
  const yoldaki = await yoldakiEngeli(db, hareketler.flatMap(tersFarklari));
  if (yoldaki === null) {
    if (geriAlan !== 'kendi' && hareketler.every((h) => geriAlinmazNedeni(h, false, geriAlan) === null)) await kararAlaniKoru(db, hareketler);
    return;
  }
  // Yoldaki teslim kapanınca da geri alınmayacak hareket kendi nedenini söyler.
  for (const h of hareketler) {
    const engel = geriAlinmazNedeni(h, geriAlan === 'kendi', geriAlan);
    if (engel !== null) throw cakisma(engel);
    if (geriAlan === 'kendi') continue;
    await eksiKapanisiDenetle(db, h);
    await teslimParcasiDenetle(db, h, true);
  }
  throw cakisma(yoldaki);
}
export async function geriAl(db: Db, kisiId: number, hareketId: number, g: { eksiOnay?: boolean | undefined; aciklama?: string | null | undefined }): Promise<HareketCevabi> {
  const eski = await sorgular.hareketBul(db, hareketId);
  await geriDonenLotuKilitle(db, [eski]);
  const id = await elleGeriAlmayla(db, kisiId, eski === null ? [] : [eski], async () => {
    if (eski !== null) await geriAlinandaYoldakiniKoru(db, [eski], 'stok-merkezi');
    return tersCevir(db, kisiId, hareketId, g.eksiOnay === true, g.aciklama ?? null, false, 'stok-merkezi');
  });
  const h = await sorgular.hareketBul(db, id);
  return geriDoneniAyir(db, kisiId, [eski], { hareketIdler: [id], onayliEksi: h?.onayliEksi ?? false });
}
// Toplu geri alma (ilk sistemdeki "İşlemi geri al"): uç tek işlemdedir; biri reddedilirse hiçbiri yazılmaz. Yeniden eskiye geri
// alınır: önce yapılan hareket sonra geri alınırsa (taşıma, ardından o konumdan çıkış) ara bakiye eksiye düşmez.
export async function topluGeriAl(db: Db, kisiId: number, g: TopluGeriAlKomutu): Promise<HareketCevabi> {
  const idler = g.hareketIdler;
  if (new Set(idler).size !== idler.length) throw dogrulama('Aynı hareket iki kez seçilmiş.', 'hareketIdler');
  const yazilan: number[] = [];
  const hareketler: NonNullable<Awaited<ReturnType<typeof sorgular.hareketBul>>>[] = [];
  for (const id of idler) { const h = await sorgular.hareketBul(db, id); if (h) hareketler.push(h); }
  await geriDonenLotuKilitle(db, hareketler);
  await elleGeriAlmayla(db, kisiId, hareketler, async () => {
    await siraliKilitle(db, ...hareketler.flatMap((h) => [
      { malzemeId: h.malzemeId, konumId: h.kaynakKonumId, partiId: h.partiId, statuId: h.kaynakStatuId },
      { malzemeId: h.malzemeId, konumId: h.hedefKonumId, partiId: h.partiId, statuId: h.hedefStatuId },
    ]));
    await geriAlinandaYoldakiniKoru(db, hareketler, 'stok-merkezi');
    for (const id of [...idler].sort((a, b) => b - a)) yazilan.push(await tersCevir(db, kisiId, id, g.eksiOnay === true, g.aciklama ?? null, false, 'stok-merkezi'));
  });
  // İşlem tek bağlantıdadır: sorgular sırayla gider (pg aynı istemcide eşzamanlı sorguyu reddedecek).
  let onayliEksi = false;
  for (const id of yazilan) if ((await sorgular.hareketBul(db, id))?.onayliEksi === true) { onayliEksi = true; break; }
  return geriDoneniAyir(db, kisiId, hareketler, { hareketIdler: yazilan, onayliEksi });
}
