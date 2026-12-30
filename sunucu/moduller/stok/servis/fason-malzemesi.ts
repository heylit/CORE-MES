import type { Db } from '#cekirdek/db.ts';
import { onayGerekli } from '#cekirdek/hata.ts';
import type { FasonMalzemeCevabi, FasonMalzemeKalemi, KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emrinBirlesmisKollari, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import {
  binde, bindenMetin, dusulmemisDonusAciklamasi, dusulmemisDonusUyarisi, fasonMalzemeSirasi, fasonMalzemesiMetni, malzemeCevabiTutar, partiEtiketi, type FasonMalzemeSatiri,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { bakiyeDegistir, emirNoDe, emirNoHaritasi, hareket, kilitliOlan, siraliKilitle, sktBugun } from './ortak.ts';
import { musteriyeGore } from './parti-sahibi.ts';
import { stokHakki } from './rezerve.ts';
import { emreDusenKaynaklar } from './uretim-hazirligi.ts';
import { ustMalzemesi } from './ust-malzemesi.ts';

// 5464: ilk operasyonu fason olan işin ham maddesi gönderimle firmaya taşınmamışsa dönüşte stoktan düşer. Neyin, nereden düşeceği kişiye
// sorulur (stoktan zaten düşülmüş olabilir); bulunmayan ya da zaten düşülmüş malzemenin dönüşü de yazılır, açıklamasıyla ayırt edilir.
export interface MalzemeSorusu { cevaplar: readonly FasonMalzemeCevabi[]; sorulan: FasonMalzemeKalemi['malzemeler']; dusulmemis: { malzemeId: number; miktar: bigint }[] }
export const malzemeSorusu = (cevaplar: readonly FasonMalzemeCevabi[] | undefined): MalzemeSorusu => ({ cevaplar: cevaplar ?? [], sorulan: [], dusulmemis: [] });
type Istek = { uretimEmriId: number; malzemeId: number; miktar: bigint };

// İşin (üste katılmış kollarıyla) firmada duran ham maddesi. Ayrılanı stoktan düşülene kadar durur, bu miktarın altına inmez.
export async function firmadakiHam(db: Db, malzemeId: number, emirler: readonly number[]): Promise<bigint> {
  return (await sorgular.firmadakiHamlar(db, [malzemeId])).filter((x) => emirler.includes(x.uretimEmriId)).reduce((t, x) => t + binde(x.miktar), 0n);
}

// Satırların sırası: işin adına duran, sonra depo, en son istasyon; sağlam şartlıdan önce, lotlar son kullanma ve girişe göre. Başka işin
// payı ve başka işlere ayrılmış miktar alınmaz.
export async function dusulecekSatirlar(db: Db, g: Istek & { yalnizOku?: true }): Promise<FasonMalzemeSatiri[]> {
  if (g.yalnizOku !== true) await sorgular.rezerveKilidi(db, g.malzemeId);
  const bakiyeler = await sorgular.hammaddeBakiyeleri(db, g.malzemeId);
  const lotEmirleri = await sorgular.hammaddeLotEmirleri(db, bakiyeler.flatMap((b) => (b.partiId === null ? [] : [b.partiId])));
  const emirler = [g.uretimEmriId, ...await emrinBirlesmisKollari(db, g.uretimEmriId)];
  const ust = await ustMalzemesi(db, g.malzemeId, g.uretimEmriId);
  // Ana işin sevkiyat alanında bekleyeni onun gönderimi içindir.
  const ustten = (b: { uretimEmriId: number | null; konumTur: string }): boolean => b.uretimEmriId !== null && b.konumTur !== 'sevkiyat' && ust.ustler.includes(b.uretimEmriId);
  const uygun = bakiyeler.filter((b) => b.partiId === null || !lotEmirleri.has(b.partiId) || emirler.includes(lotEmirleri.get(b.partiId)!) || ustten(b));
  const nolar = await emirNoHaritasi(db, uygun.map((b) => b.uretimEmriId));
  const paylar = (await emreDusenKaynaklar(db, [{
    malzemeId: g.malzemeId, statuId: null, emirler,
    kaynaklar: uygun.map((b) => ({ konumId: b.konumId, partiId: b.partiId, partiEmriId: b.uretimEmriId, donen: false, kaliteDurumu: b.kaliteDurumu, serbest: bindenMetin(binde(b.miktar) - binde(b.ayrilan)) })),
  }]))[0]!;
  const adaylar = paylar.flatMap((p) => {
    const b = uygun.find((x) => x.konumId === p.konumId && x.partiId === p.partiId && x.kaliteDurumu === p.kaliteDurumu)!;
    return binde(p.serbest) <= 0n || (b.uretimEmriId !== null && !emirler.includes(b.uretimEmriId) && !ustten(b)) ? [] : [{
      konumId: b.konumId, konumKod: b.konumKod, konumTur: b.konumTur, partiId: b.partiId, kaliteDurumu: b.kaliteDurumu, ilkGiris: b.ilkGiris, sonKullanma: b.sonKullanma, bakiyeId: b.id,
      parti: b.partiId === null ? null : partiEtiketi(b, emirNoDe(nolar, b.uretimEmriId)), kendi: p.sira < 2 || ustten(b), ...(ustten(b) ? { ustten: true } : {}), serbest: binde(p.serbest),
    }];
  });
  const h = await stokHakki(db, g.malzemeId, null, g.uretimEmriId, g.miktar);
  return fasonMalzemeSirasi(h.musteri === undefined ? adaylar : await musteriyeGore(db, adaylar, h.musteri), g.miktar, h.toplam, sktBugun(), ust.fazla.iyi, h.bizden);
}

// Düşecek satırlar ve bulunmayan kısım. Cevap yoksa ya da kişinin gördüğü satırlar değiştiyse soru listeye yazılır; çağıran soruyu işlemin
// sonunda sorar ve yazılanların hepsi geri sarılır.
export async function malzemeyiSec(db: Db, g: Istek, soru: MalzemeSorusu): Promise<{ satirlar: FasonMalzemeSatiri[]; eksik: bigint }> {
  if (g.miktar <= 0n) return { satirlar: [], eksik: 0n };
  const cevap = soru.cevaplar.find((c) => Number(c.malzemeId) === g.malzemeId);
  let satirlar = await dusulecekSatirlar(db, g);
  // Onaylanan malzemeyi o anda başka bir kayıt alıyorsa beklenir ve yeniden seçilir; değiştiyse soru yenilenir.
  if (cevap?.karar === 'dussun' && satirlar.length > 0) {
    await sorgular.malzemeBakiyeleriniKilitle(db, g.malzemeId);
    satirlar = await dusulecekSatirlar(db, g);
  }
  if (satirlar.length === 0) return { satirlar, eksik: g.miktar };
  if (cevap?.karar === 'dusuldu') return { satirlar: [], eksik: g.miktar };
  const eksik = g.miktar - satirlar.reduce((t, s) => t + s.miktar, 0n);
  if (cevap === undefined || !malzemeCevabiTutar(cevap.satirlar ?? [], satirlar)) {
    const kart = await malzemeOzeti(db, g.malzemeId);
    soru.sorulan.push({
      malzemeId: g.malzemeId, kod: kart?.kod ?? null, ad: kart?.ad ?? null, birim: kart?.birim ?? null, gereken: bindenMetin(g.miktar), eksik: bindenMetin(eksik),
      satirlar: satirlar.map((s) => ({ konumId: s.konumId, konum: s.konum, partiId: s.partiId, parti: s.parti, kaliteDurumu: s.kaliteDurumu, miktar: bindenMetin(s.miktar) })),
    });
  }
  return { satirlar, eksik };
}

// Satırların başından `miktar` kadarını ayırır (null: kalanın hepsi); alınan satırlardan düşer.
export function basindanAl(satirlar: readonly FasonMalzemeSatiri[], miktar: bigint | null): FasonMalzemeSatiri[] {
  let kalan = miktar;
  return satirlar.flatMap((s) => {
    const al = kalan === null || s.miktar < kalan ? s.miktar : kalan;
    if (al <= 0n) return [];
    s.miktar -= al;
    if (kalan !== null) kalan -= al;
    return [{ ...s, miktar: al }];
  });
}

export interface MalzemeYazimi { uretimEmriId: number; isEmriId: number; malzemeId: number; kisiId: number }
export async function firmayaTasi(db: Db, y: MalzemeYazimi, satirlar: readonly { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }[], hedef: number, aciklama: string): Promise<bigint> {
  let toplam = 0n;
  for (const s of satirlar) {
    const anahtar = { malzemeId: y.malzemeId, partiId: s.partiId, statuId: null, kaliteDurumu: s.kaliteDurumu };
    await siraliKilitle(db, { ...anahtar, konumId: s.konumId }, { ...anahtar, konumId: hedef });
    const miktar = await kilitliOlan(db, { ...anahtar, konumId: s.konumId }, bindenMetin(s.miktar), s.miktar);
    if (miktar <= 0n) continue;
    await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: y.malzemeId, miktar: bindenMetin(miktar), kisiId: y.kisiId, partiId: s.partiId, partiSecimi: s.partiId === null ? null : 'kisi', kaynakKonumId: s.konumId, hedefKonumId: hedef,
      kaynakKaliteDurumu: s.kaliteDurumu, hedefKaliteDurumu: s.kaliteDurumu, uretimEmriId: y.uretimEmriId, aciklama,
    }));
    await bakiyeDegistir(db, { ...anahtar, konumId: s.konumId, fark: -miktar });
    await bakiyeDegistir(db, { ...anahtar, konumId: hedef, fark: miktar, ilkGiris: new Date().toISOString() });
    toplam += miktar;
  }
  return toplam;
}
export function fasonMalzemesiniSor(kalemler: readonly FasonMalzemeKalemi[], metin = fasonMalzemesiMetni): void {
  const sorulan = kalemler.filter((k) => k.malzemeler.length > 0);
  if (sorulan.length > 0) throw onayGerekli(sorulan.map((k) => metin(k)).join(' '), { fasonMalzemesi: sorulan });
}
// Belgenin bütün satırları yazıldıktan sonra sorulur; başka bir engel varsa önce o söylenir. Soru işlemin tamamını geri sardırır.
export interface SorulacakIs { satir: number; isEmriId: number; adet: number; soru: MalzemeSorusu }
export async function malzemeyiSor(db: Db, isler: readonly SorulacakIs[]): Promise<string[]> {
  const ozetler = await isEmriOzetleri(db, isler.map((x) => x.isEmriId));
  const kalemler = isler.filter((x) => x.soru.sorulan.length > 0).map((x): FasonMalzemeKalemi => {
    const is = ozetler.get(x.isEmriId)!;
    return { satir: x.satir, isEmriId: x.isEmriId, emirNo: is.emirNo, opNo: is.opNo, adet: x.adet, malzemeler: x.soru.sorulan };
  });
  fasonMalzemesiniSor(kalemler);
  const kartlar = await malzemeOzetleri(db, isler.flatMap((x) => x.soru.dusulmemis.map((d) => d.malzemeId)));
  return isler.filter((x) => x.soru.dusulmemis.length > 0).map((x) => {
    const is = ozetler.get(x.isEmriId)!;
    return dusulmemisDonusUyarisi(is.emirNo, is.opNo, x.soru.dusulmemis.map((d) => ({ ad: kartlar.get(d.malzemeId)?.kod ?? kartlar.get(d.malzemeId)?.ad ?? '', miktar: `${bindenMetin(d.miktar)} ${kartlar.get(d.malzemeId)?.birim ?? ''}`.trim() })));
  });
}
// Stokta karşılığı olmayan malzeme: parça gerçekten işlendi, sonraki adımlar onu stokta arar. Partisiz girer ve aynı işlemde işe düşer.
export async function dusulmemisGiris(db: Db, y: MalzemeYazimi & { emirNo: string; opNo: number }, konumId: number, miktar: bigint, soru: MalzemeSorusu): Promise<void> {
  if (miktar <= 0n) return;
  await sorgular.hareketYaz(db, hareket({
    tur: 'giris', malzemeId: y.malzemeId, miktar: bindenMetin(miktar), kisiId: y.kisiId, partiId: null, partiSecimi: null, hedefKonumId: konumId, hedefKaliteDurumu: 'serbest', girisKaynagi: 'uretim',
    uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId, aciklama: dusulmemisDonusAciklamasi(y.emirNo, y.opNo),
  }));
  await bakiyeDegistir(db, { malzemeId: y.malzemeId, konumId, partiId: null, statuId: null, kaliteDurumu: 'serbest', fark: miktar, ilkGiris: new Date().toISOString() });
  // "Zaten düşüldü" diyene düşülmedi uyarısı cevabıyla çelişir, malzemeyi ikinci kez düşmeye götürür.
  if (soru.cevaplar.find((c) => Number(c.malzemeId) === y.malzemeId)?.karar !== 'dusuldu') soru.dusulmemis.push({ malzemeId: y.malzemeId, miktar });
}
