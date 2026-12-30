import { type Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { KisitEslemesi } from '#cekirdek/kisit.ts';
import { yiginAnahtari } from '#paylasilan/sayim-yigini.ts';
import type { NumaraAnahtari } from '#paylasilan/ayarlar.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { BakiyeSatiri, KaliteDurumu, Hareket } from '#paylasilan/sozlesme/stok.ts';
import { numaraAl } from '../../ayarlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeAdlari, malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirsizFasonKalani } from '../../sevkiyat/disari.ts';
import { emirNolari, emrinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { MAL_KABUL_ALANI_YOK, binde, bindenMetin, elleHedefEngeli, FIRMASIZ_FASON_ELLE, etiketPayiDagit, ilkGirisBirlesik, kalanAmbalajAdedi, partiEtiketi, stoklanirMi, takimYeriMi, teslimAdimiBul, kayitliFasonEngeli } from '../kurallar.ts';
import { geriAlinmazKapanislar } from './geri-alma-engeli.ts';
import { eksiSatirEngelleri } from './sayim-eksi.ts';
import { teslimRotasi } from './teslim-rotasi.ts';
import * as sorgular from '../sorgular.ts';
import { satirinAcikEtiketleri } from './etiket-payi.ts';
import type { BakiyeHam, BelgeTablosu, HareketHam, HareketYeni } from '../sorgular.ts';

// Numara kayıtla aynı işlemde alınır: kayıt geri alınırsa sıra da geri alınır.
export const belgeNo = (db: Db, anahtar: NumaraAnahtari, tablo: BelgeTablosu): Promise<string> =>
  numaraAl(db, anahtar, { varMi: (no) => sorgular.belgeNoVarMi(db, tablo, no) });

// 1647: parti açıldığı anda yürürlükteki parça revizyonunu taşır. Revizyonun sahibi değişiklik yönetimidir ve bu modülü okur; bağı
// kablolama.ts kurar. Bağ yoksa ya da parçanın revizyonu yoksa boş kalır.
export type ParcaRevizyonuCozucusu = (db: Db, malzemeIdleri: readonly number[]) => Promise<Map<number, string>>;
let parcaRevizyonuCozucu: ParcaRevizyonuCozucusu = async () => new Map();
export function parcaRevizyonuCozucusuKaydet(cozucu: ParcaRevizyonuCozucusu): void { parcaRevizyonuCozucu = cozucu; }
// Mal kabul (2877): sipariş satırının revizyonu yürürlüktekiyle aynı kaynaktan karşılaştırılır.
export const yururluktekiRevizyonlar = (db: Db, malzemeIdleri: readonly number[]): Promise<Map<number, string>> =>
  malzemeIdleri.length === 0 ? Promise.resolve(new Map()) : parcaRevizyonuCozucu(db, [...new Set(malzemeIdleri)]);
export const partiRevizyonu = async (db: Db, malzemeId: number): Promise<string | null> => (await parcaRevizyonuCozucu(db, [malzemeId])).get(malzemeId) ?? null;

// Her mal kabul gelişi ayrı lottur, aynı tedarikçi parti/döküm no gelse de (#124); yalnız üretim girişi emrin partisine eklenir.
// Siparişli mal kabulde revizyon sipariş satırınındır (sipariş verilirken yürürlükte olan); yoksa açılış anında yürürlükteki.
export async function partiBulVeyaAc(db: Db, p: sorgular.PartiAnahtari, siparisRevizyonu: string | null = null): Promise<number> {
  const varOlan = p.uretimEmriId !== null ? await sorgular.emirPartisiBul(db, p.malzemeId, p.uretimEmriId) : null;
  if (varOlan !== null) return varOlan;
  const lotNo = await numaraAl(db, 'stok.lot-no', { varMi: (no) => sorgular.lotNoVarMi(db, no) });
  return (await sorgular.partiAc(db, { ...p, lotNo, parcaRevizyonu: siparisRevizyonu ?? await partiRevizyonu(db, p.malzemeId) })) ?? (await sorgular.emirPartisiBul(db, p.malzemeId, p.uretimEmriId!))!;
}
// 3129: başlangıç stoğunda lot no dosyadan gelir (eski sistemin lotu); boşsa partiBulVeyaAc numarayı verir.
export async function partiyiNoylaAc(db: Db, p: Omit<sorgular.PartiAnahtari, 'uretimEmriId'>, lotNo: string): Promise<number> {
  return (await sorgular.partiAc(db, { ...p, uretimEmriId: null, lotNo, parcaRevizyonu: await partiRevizyonu(db, p.malzemeId) }))!;
}
// 2099-5 a: SKT karşılaştırması tesis günüyle yapılır; gün sunucudan, istemciden alınmaz.
export const sktBugun = (): string => tesisGunu(Date.now());
// Üretim girişinin partisi: refakat kartıyla sayılan parça kartın partisine, kartsız sayım emrin partisine girer (#126).
export async function uretimPartisi(db: Db, p: { malzemeId: number; uretimEmriId: number; refakatPartisiId: number | null; kisiId: number }): Promise<number> {
  if (p.refakatPartisiId === null) {
    return partiBulVeyaAc(db, { malzemeId: p.malzemeId, tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, uretimEmriId: p.uretimEmriId, kisiId: p.kisiId });
  }
  const varOlan = await sorgular.refakatCiktiPartisiBul(db, p.malzemeId, p.refakatPartisiId);
  if (varOlan !== null) return varOlan;
  const lotNo = await numaraAl(db, 'stok.lot-no', { varMi: (no) => sorgular.lotNoVarMi(db, no) });
  return (await sorgular.refakatCiktiPartisiAc(db, { ...p, refakatPartisiId: p.refakatPartisiId, lotNo, parcaRevizyonu: await partiRevizyonu(db, p.malzemeId) }))
    ?? (await sorgular.refakatCiktiPartisiBul(db, p.malzemeId, p.refakatPartisiId))!;
}

// ---- Kısıt → ileti (kisitKorumali); adlar göçtedir ---------------------------------------------------------------
const ESLEME: KisitEslemesi = {
  stok_konum_kod_tek: { ileti: 'Bu konum kodu kullanılıyor.', alan: 'kod' },
  stok_konum_raf_gozu_tek: 'Bu rafta bu bölme ve kat zaten var.',
  stok_bakiye_aktif_konumda: 'Bu konumda stok var ya da konum pasif; önce stoğu taşıyın.',
  stok_bakiye_tek: 'Aynı anda başka bir stok işlemi yazıldı; yeniden deneyin.',
  stok_sepet_satiri_tek: 'Sepetiniz az önce değişti; yeniden okutun.',
  stok_parti_tanimli: { ileti: 'Parti için tedarikçi parti no ya da döküm no gerekli.', alan: 'parti' },
  stok_parti_emir_tek: 'Bu parti az önce açıldı; yeniden deneyin.',
  stok_parti_lot_tek: 'Bu lot numarası kullanılıyor; yeniden deneyin.',
  stok_bakiye_parti_malzemesi: { ileti: 'Parti bu malzemeye ait değil.', alan: 'partiId' },
  stok_hareketi_parti_malzemesi: { ileti: 'Parti bu malzemeye ait değil.', alan: 'partiId' },
  stok_mal_kabul_satiri_parti_malzemesi: { ileti: 'Parti bu malzemeye ait değil.', alan: 'partiId' },
  stok_hareketi_tek_geri_alma: 'Bu hareket zaten geri alındı.',
  stok_hareketi_sarf_emirli: { ileti: 'Üretime sarf için üretim emri seçin.', alan: 'uretimEmriId' },
  stok_hareketi_emir_yalniz_uretimde: { ileti: 'Üretim emri yalnız üretime sarf çıkışında girilir.', alan: 'uretimEmriId' },
  stok_hareketi_malzeme_var: { ileti: 'Malzeme kartı bulunamadı.', alan: 'malzemeId' },
  stok_bakiye_malzeme_var: { ileti: 'Malzeme kartı bulunamadı.', alan: 'malzemeId' },
  stok_malzeme_ayari_malzeme_var: { ileti: 'Malzeme kartı bulunamadı.', alan: 'malzemeId' },
  stok_mal_kabul_tek_duzeltme: 'Bu belge az önce düzeltildi.',
  stok_depo_logo_ambar_tek: { ileti: 'Bu Logo ambarı başka bir bölüme atanmış.', alan: 'ambarNo' },
  stok_raf_zemin_tek_kat: { ileti: 'Zemin istif alanı tek katlıdır.', alan: 'katSayisi' },
  stok_mal_kabul_satiri_siparis_satiri_var: { ileti: 'Sipariş satırı bulunamadı.', alan: 'siparisSatirId' },
};
export const korumali = <T>(is: () => Promise<T>): Promise<T> => kisitKorumali(ESLEME, is, { BAGIMLI_KAYIT: 'Bu kayıt kullanımda; değiştirilemez.' });

// ---- Yardımcılar --------------------------------------------------------------------------------------------------
export async function adlar(db: Db, malzemeIdler: number[]): Promise<Map<number, string>> {
  return malzemeAdlari(db, [...new Set(malzemeIdler)]);
}
type EmirNolari = ReadonlyMap<number, string>;
export const emirNoDe = (nolar: EmirNolari, id: number | null | undefined): string | null => (id === null || id === undefined ? null : nolar.get(id) ?? null);
// Tek sorguyla (N+1 yok); kimlik listesi boşsa sorgu atılmaz.
export const emirNoHaritasi = (db: Db, idler: readonly (number | null | undefined)[]): Promise<EmirNolari> =>
  emirNolari(db, idler.filter((x): x is number => x !== null && x !== undefined));
// Sayılacak göz: satırlar, satırdan yola çıkan miktarla. Son hareket satırlardan önce okunur: arada yazılan hareket sayımda "sonradan"
// sayılır, tersi kaçardı.
interface SayilacakSatirEki { yolda?: string; goturulen?: string; sayilmazNedeni?: string | null }
export async function gozBakiyeleri(db: Db, konumId: number): Promise<{ sonHareketId: number; bakiyeler: (BakiyeHam & SayilacakSatirEki)[] }> {
  const sonHareketId = await sorgular.sonHareketKimligi(db);
  const b = await sorgular.konumBakiyeleri(db, konumId);
  const yoldakiler = new Map((await sorgular.konumdakiYoldaAyrilanlar(db, konumId)).map((y) => [yiginAnahtari(y), y.miktar]));
  const engeller = await eksiSatirEngelleri(db, b);
  return {
    sonHareketId,
    bakiyeler: b.map((x) => {
      const [yolda, sayilmazNedeni] = [yoldakiler.get(yiginAnahtari(x)), engeller.get(x)];
      return { ...x, ...(yolda === undefined ? {} : { yolda }), ...(sayilmazNedeni === undefined ? {} : { sayilmazNedeni }) };
    }),
  };
}
export function bakiyeSatiri(b: BakiyeHam & SayilacakSatirEki, ad: Map<number, string>, nolar: EmirNolari): BakiyeSatiri {
  return {
    id: b.id, malzemeId: b.malzemeId, malzemeAd: ad.get(b.malzemeId) ?? null, konumId: b.konumId, konumKod: b.konumKod, partiId: b.partiId,
    partiEtiketi: b.partiId === null ? null : partiEtiketi({ lotNo: b.lotNo, tedarikciPartiNo: b.tedarikciPartiNo, dokumNo: b.dokumNo, uretimEmriId: b.uretimEmriId }, emirNoDe(nolar, b.uretimEmriId)),
    miktar: b.miktar, ilkGiris: b.ilkGiris,
    ambalaj: b.ambalajTur === null ? null : { tur: b.ambalajTur, olcu: b.ambalajOlcu ?? '', adet: b.ambalajAdet }, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu,
    sonKullanma: b.sonKullanma, konumaGelis: b.konumaGelis, ...(b.yolda === undefined ? {} : { yolda: b.yolda }), ...(b.goturulen === undefined ? {} : { goturulen: b.goturulen }), ...(b.sayilmazNedeni === undefined ? {} : { sayilmazNedeni: b.sayilmazNedeni }),
  };
}
export async function hareketleriCevir(db: Db, satirlar: HareketHam[]): Promise<Hareket[]> {
  const ad = await adlar(db, satirlar.map((h) => h.malzemeId));
  const kartlar = await malzemeOzetleri(db, satirlar.map((h) => h.malzemeId));
  const kisiler = await kisiAdlari(db, [...new Set(satirlar.map((h) => h.kisiId))]);
  const nolar = await emirNoHaritasi(db, satirlar.flatMap((h) => [h.partiEmirId, h.uretimEmriId]));
  const kapanislar = await geriAlinmazKapanislar(db, satirlar);
  return satirlar.map((h) => ({
    id: h.id, zaman: h.zaman, tur: h.tur, malzemeId: h.malzemeId, malzemeAd: ad.get(h.malzemeId) ?? null, partiId: h.partiId,
    partiEtiketi: h.partiId === null ? null : partiEtiketi({ lotNo: h.lotNo, tedarikciPartiNo: h.tedarikciPartiNo, dokumNo: h.dokumNo, uretimEmriId: h.partiEmirId }, emirNoDe(nolar, h.partiEmirId)),
    kaynakKonumKod: h.kaynakKonumKod, hedefKonumKod: h.hedefKonumKod, miktar: h.miktar, onayliEksi: h.onayliEksi, girisKaynagi: h.girisKaynagi, baslangicBelgeNo: h.baslangicBelgeNo,
    cikisNedeni: h.cikisNedeni, uretimEmriId: h.uretimEmriId, emirNo: emirNoDe(nolar, h.uretimEmriId), geriAlinanId: h.geriAlinanId, geriAlindi: h.geriAlindi, fisId: h.fisId, fisNo: h.fisNo,
    hareketFisiId: h.hareketFisiId, hareketFisiNo: h.hareketFisiNo, otomatik: h.akis !== null || kapanislar.has(h.id),
    kisiAd: kisiler.get(h.kisiId) ?? null, aciklama: h.aciklama, kaynakStatuId: h.kaynakStatuId, hedefStatuId: h.hedefStatuId,
    kaynakKaliteDurumu: h.kaynakKaliteDurumu, hedefKaliteDurumu: h.hedefKaliteDurumu,
    is: h.is, birim: kartlar.get(h.malzemeId)?.birim ?? null, malKabulId: h.malKabulId, malKabulNo: h.malKabulNo,
  }));
}
// takimYeri: bileme yerleri yalnız Takımhane'nin komutuna ve sayıma açıktır (4968).
export async function aktifKonum(db: Db, id: number, alan: string, takimYeri = false) {
  const k = await sorgular.konumBul(db, id);
  if (!k) throw dogrulama('Konum bulunamadı.', alan);
  if (!k.aktif) throw gecersiz('Konum pasif; stok yazılamaz.');
  if (k.tur === 'fason' && id === await sorgular.firmasizFasonKonumu(db)) throw gecersiz(FIRMASIZ_FASON_ELLE);
  if (!takimYeri && takimYeriMi(k.tur)) throw gecersiz('Bu yerdeki takım yalnız Takımhane ekranından taşınır.');
  return k;
}
// 4731: kişinin elle seçtiği hedef. Fason gidişi ve dönüşü hareketini kendi akışı yazar, buradan geçmez.
export async function elleHedefKonumu(db: Db, id: number, alan: string, takimYeri = false) {
  const k = await aktifKonum(db, id, alan, takimYeri);
  const engel = elleHedefEngeli(k.tur);
  if (engel !== null) throw dogrulama(engel, alan);
  return k;
}
// 4684: konuma açık iş bağlanmadan önce; aynı anda pasife alınan konuma teslim, sayım farkı ya da toplama hedefi yazılmaz.
export async function konumAcikKilitle(db: Db, id: number): Promise<void> {
  if (!(await sorgular.konumAcikKilitle(db, id))) throw gecersiz('Konum pasif; stok yazılamaz.');
}
export async function varsayilanKonum(db: Db, kod: 'URETIM'): Promise<number> {
  const k = await sorgular.konumKoduyla(db, kod);
  if (!k) throw new Error(`Sabit konum yok: ${kod}`);
  return k.id;
}
// 4604 D4 (kart S3 a): mal kabulün hedefi Fabrika Haritası'ndaki mal kabul alanıdır; alan yoksa mal kabul durur.
export async function malKabulAlani(db: Db): Promise<number> {
  const id = await sorgular.haritaKabulKonumu(db);
  if (id === null) throw gecersiz(MAL_KABUL_ALANI_YOK);
  return id;
}
// Mal kabul dışındaki akışlar (sepetin kaynaksız satırı, fason GKK kabulü, karantinadan bırakma) durmaz: haritadaki alan yoksa haritasız
// KABUL'e yazar (Konumlar'da "Haritada yok" görünür, iz hareketin hedefidir); o da kapalıysa durur.
export async function kabulKonumu(db: Db): Promise<number> {
  const id = await sorgular.ilkKabulKonumu(db);
  if (id === null) throw gecersiz(MAL_KABUL_ALANI_YOK);
  return id;
}

// Akışın yazdığı hareket (1388 a) fişinde akış adını taşır; Stok Merkezi'nden elle geri alınmaz. Ayar işlem yereldir ve yazıcı
// bitince boşaltılır: aynı işlemde sonradan yazılan elle hareket akışa sayılmaz.
type Akis = 'terminal' | 'fason' | 'sevk' | 'kalite' | 'cnc' | 'emir';
export async function akistan<T>(db: Db, akis: Akis, yaz: () => Promise<T>): Promise<T> {
  await sorgular.akisAyarla(db, akis);
  const sonuc = await yaz();
  await sorgular.akisAyarla(db, '');
  return sonuc;
}
// Akışın içinde başka akışın hareketi yazılır; dıştaki akış sonra sürer.
export async function icAkista<T>(db: Db, akis: Akis, yaz: () => Promise<T>): Promise<T> {
  const distaki = await sorgular.akisOku(db);
  const sonuc = await akistan(db, akis, yaz);
  await sorgular.akisAyarla(db, distaki);
  return sonuc;
}

// Bu işlemde karar bekleyen ya da kırmızı satırı azalan partiler: bölünmüş işin payı karar verilince, kırmızısı kalkınca ayrılır.
const karariCikanlar = new WeakMap<Db, Set<number>>();
export function karariCikanlariAl(db: Db): number[] {
  const partiler = [...karariCikanlar.get(db) ?? []];
  karariCikanlar.delete(db);
  return partiler;
}

interface BakiyeDegisimi {
  malzemeId: number; konumId: number; partiId: number | null; statuId?: number | null; kaliteDurumu?: KaliteDurumu; fark: bigint; ilkGiris?: string | null;
  ambalaj?: { tur: string; olcu: string; uzunluk: string | null; genislik: string | null; yukseklik: string | null; adet: number | null } | null;
  // Parça yerinde kalıyor (kalite çevirme): konumdaki toplam değişmez, fasonda kayıtlı miktar denetlenmez.
  yerindeKaliyor?: boolean;
  konumaGelis?: string | null;
}
// 4731: fason konumundan her düşüş (taşıma, çıkış, sayım eksiği, geri alma) tek yerden geçer. Kaydı kapatan yollar (mal kabul, firmada
// hurda, çıkışı geri alma) kalemi önce yazdığı için kalan kayıtlı miktar düşmüş okunur.
async function kayitliFasonuKoru(db: Db, d: BakiyeDegisimi, konumTuru: string | undefined): Promise<void> {
  if (d.fark >= 0n || (d.statuId ?? null) !== null || d.yerindeKaliyor === true) return;
  if ((konumTuru ?? (await sorgular.konumBul(db, d.konumId))?.tur) !== 'fason') return;
  const firmaId = await sorgular.konumFirmasi(db, d.konumId);
  if (firmaId === null) return;
  const firmada = (await sorgular.kaliteSatirlariniKilitle(db, d.malzemeId, d.konumId, d.partiId)).reduce((t, x) => t + binde(x.miktar), 0n);
  const engel = kayitliFasonEngeli(firmada, -d.fark, binde(await emirsizFasonKalani(db, { firmaId, malzemeNo: d.malzemeId, partiId: d.partiId })));
  if (engel !== null) throw cakisma(engel);
}
// Bakiye (malzeme, konum, parti, statü, kalite) satırı kilitlenir; sıfıra inen satır silinir (DEP-01). Önceki miktar döner.
export async function bakiyeDegistir(db: Db, d: BakiyeDegisimi): Promise<BakiyeHam | null> {
  if ((d.kaliteDurumu === 'karar_bekliyor' || d.kaliteDurumu === 'red') && d.fark < 0n && d.partiId !== null) karariCikanlar.set(db, (karariCikanlar.get(db) ?? new Set()).add(d.partiId));
  let b = await sorgular.bakiyeKilitle(db, d.malzemeId, d.konumId, d.partiId, d.statuId ?? null, d.kaliteDurumu ?? 'serbest');
  await kayitliFasonuKoru(db, d, b?.konumTur);
  if (!b) {
    if (d.fark === 0n) return null;
    // Hizmet kartı hiçbir komutla (sayım fazlası, eksiye onaylı çıkış dahil) bakiye açmaz; hizmetten çıkan malzeme kendi kartıyla girer.
    const o = await malzemeOzeti(db, d.malzemeId);
    if (o && !stoklanirMi(o.tur)) throw dogrulama(`${o.ad ?? o.kod}: hizmet stoklanmaz; hizmetten çıkan malzeme kendi kartıyla girer.`, 'malzemeId');
    const a = d.ambalaj ?? null;
    const acilan = await sorgular.bakiyeEkle(db, {
      malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.statuId ?? null, kaliteDurumu: d.kaliteDurumu ?? 'serbest', miktar: bindenMetin(d.fark), ilkGiris: d.ilkGiris ?? null,
      ambalajTur: a?.tur ?? null, ambalajOlcu: a?.olcu ?? null, uzunluk: a?.uzunluk ?? null, genislik: a?.genislik ?? null, yukseklik: a?.yukseklik ?? null, ambalajAdet: a?.adet ?? null, konumaGelis: d.konumaGelis ?? null,
    });
    const yeniSatir = (acilan as { id: number }[])[0];
    if (yeniSatir) { await sorgular.konumaGelisYenile(db, yeniSatir.id); return null; }
    // Aynı satırı eşzamanlı başka komut açtı (ON CONFLICT bekleyip boş döndü): onun satırı kilitlenip üstüne yazılır.
    b = await sorgular.bakiyeKilitle(db, d.malzemeId, d.konumId, d.partiId, d.statuId ?? null, d.kaliteDurumu ?? 'serbest');
    if (!b) throw cakisma('Stok bu sırada değişti; yeniden deneyin.');
  }
  const yeni = binde(b.miktar) + d.fark;
  if (yeni === 0n) { await sorgular.bakiyeSil(db, b.id); return b; }
  const ilk = d.fark > 0n && d.ilkGiris ? ilkGirisBirlesik(b.ilkGiris, d.ilkGiris) : b.ilkGiris;
  const adet = d.fark < 0n ? kalanAmbalajAdedi(b.ambalajAdet, b.miktar, bindenMetin(yeni))
    : b.ambalajAdet !== null && d.ambalaj?.adet ? b.ambalajAdet + d.ambalaj.adet : b.ambalajAdet;
  await sorgular.bakiyeGuncelle(db, b.id, bindenMetin(yeni), ilk, adet);
  // 2224-2 b: miktar değişince eldeki miktarın konuma gelişi de değişir (eklenen yeni geliş, düşülen en eski geliş).
  await sorgular.konumaGelisYenile(db, b.id);
  return b;
}
export const siraliKilitle = async (db: Db, ...a: { malzemeId: number; konumId: number | null; partiId: number | null; statuId?: number | null; kaliteDurumu?: KaliteDurumu }[]): Promise<void> => {
  await sorgular.bakiyeleriKilitle(db, a.flatMap((x) => (x.konumId === null ? []
    : [{ malzemeId: x.malzemeId, konumId: x.konumId, partiId: x.partiId, statuId: x.statuId ?? null, kaliteDurumu: x.kaliteDurumu ?? 'serbest' }])));
};
type BakiyeAnahtari = { malzemeId: number; konumId: number; partiId: number | null; statuId?: number | null; kaliteDurumu?: KaliteDurumu };
// 1059 a: seçim kilitsiz okunur. Kilitten sonra satırda istenenden az kaldıysa başka lota geçilmez, seçilen lot bu konumda eksiye düşer
// (sonraki giriş tamamlar); eksiye düşen miktar döner, hareket onaylı eksi işaretlenir.
export async function kilitliEksik(db: Db, a: BakiyeAnahtari, miktar: bigint): Promise<bigint> {
  const b = await sorgular.bakiyeKilitle(db, a.malzemeId, a.konumId, a.partiId, a.statuId ?? null, a.kaliteDurumu ?? 'serbest');
  const olan = b === null ? 0n : binde(b.miktar);
  const eksik = miktar - (olan > 0n ? olan : 0n);
  return eksik > 0n ? eksik : 0n;
}
// Olan kadar taşınan yollar (fason) için: kilitsiz okunan satır kilit beklerken azaldıysa azalan kadar az alınır, satır eksiye inmez.
export async function kilitliOlan(db: Db, a: BakiyeAnahtari, okunan: string, secilen: bigint): Promise<bigint> {
  const b = await sorgular.bakiyeKilitle(db, a.malzemeId, a.konumId, a.partiId, a.statuId ?? null, a.kaliteDurumu ?? 'serbest');
  const azalan = binde(okunan) - (b === null ? 0n : binde(b.miktar));
  const alinan = azalan > 0n ? secilen - azalan : secilen;
  return alinan > 0n ? alinan : 0n;
}
export const hareket = (h: Partial<HareketYeni> & Pick<HareketYeni, 'tur' | 'malzemeId' | 'miktar' | 'kisiId'>): HareketYeni => ({
  partiId: null, partiSecimi: null, kaynakKonumId: null, hedefKonumId: null, onayliEksi: false, girisKaynagi: null, cikisNedeni: null,
  uretimEmriId: null, geriAlinanId: null, aciklama: null, kaynakStatuId: null, hedefStatuId: null, kaynakKaliteDurumu: null, hedefKaliteDurumu: null, isEmriId: null, ...h,
});
// 142 a, 4666: kişi adım seçmediyse emre yapılan teslimin adımı parçanın rotadaki yerinden bulunur (teslimAdimiBul); istasyon dışı
// hedefte, adım çıktısı parçanın hemen sonraki adımı başka yerdeyse ya da adım yoksa teslim yalnız emre bağlıdır.
async function teslimAdimi(db: Db, uretimEmriId: number | null, hedefKonumId: number, statuId: number | null): Promise<number | null> {
  if (uretimEmriId === null) return null;
  const istasyonId = await sorgular.konumIstasyonu(db, hedefKonumId);
  if (istasyonId === null) return null;
  return teslimAdimiBul(await teslimRotasi(db, uretimEmriId, statuId !== null), statuId, istasyonId)?.id ?? null;
}
type TeslimYenisi = Omit<Parameters<typeof sorgular.teslimAc>[1], 'isEmriId'> & { isEmriId?: number | null };
// 4570: her teslim (gönderim, çekme, alma, fason) önce kaynak satırın teslimsiz etiketli payını tüketir (eski etiket önce); bağ yazılır,
// etiketin açık payı düşer. Satır anahtarı etiket basımındaki kilitle kilitlenir (Risk D1 not 2): eşzamanlı iki teslim ya da basımla
// teslim aynı payı iki kez saymaz. Emirsiz teslimin etiketli payı yoktur (etiket emre bağlıdır); etiket serbest satıra basılır, şartlı teslim
// onun payını tüketmez.
export async function teslimYaz(db: Db, t: TeslimYenisi): Promise<number | null> {
  await konumAcikKilitle(db, t.hedefKonumId);
  const id = await sorgular.teslimAc(db, { ...t, isEmriId: t.isEmriId !== undefined ? t.isEmriId : await teslimAdimi(db, t.uretimEmriId, t.hedefKonumId, t.statuId) });
  if (id === null || t.uretimEmriId === null || t.kaliteDurumu !== 'serbest') return id;
  const anahtar = { konumId: t.kaynakKonumId, malzemeId: t.malzemeId, partiId: t.partiId, statuId: t.statuId, uretimEmriId: t.uretimEmriId };
  await sorgular.uretimEtiketiSatiriniKilitle(db, anahtar);
  const acik = (await satirinAcikEtiketleri(db, anahtar, await emrinBirlesmisKollari(db, t.uretimEmriId))).map((e) => ({ etiketId: e.etiketId, acik: binde(e.acik) }));
  await sorgular.uretimEtiketiTeslimeBagla(db, etiketPayiDagit(binde(t.miktar), acik).baglar.map((b) => ({ etiketId: b.etiketId, teslimId: id, miktar: bindenMetin(b.miktar) })));
  return id;
}
