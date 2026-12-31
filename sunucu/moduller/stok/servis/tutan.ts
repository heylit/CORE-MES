import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { islemKilidiDene } from '#cekirdek/kilit.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { KARAR_ICIN_ALINDI, KARARINI_BEKLER } from '../red-paylari-kurallar.ts';
import {
  dilimNo, donusumEslestir, type DonusenCikis, type DonusumGirisi, type GeriAlinan, hareketiIsle, type HareketOlayi, type AcilacakSatir, kapanisiIsle, kapanistaAcilacak, yerToplamlari, type Dilim, type DilimYeri, type Hukum, type TutanHareketi, type TutanTuru, type TutmaOlayi,
} from '../tutan-kurallar.ts';
// Bakiye sorguları bu dosyayı çağırmaz; modülün sorgu girişinden alınsaydı döngü olurdu (pay.ts ile aynı neden).
import * as sorgular from '../sorgular/tutan/sorgular.ts';
import type { KapanisEnCok } from '../tutan-gece-kurallar.ts';

// 5563 (gölge): tutulan parçayı hangi kaydın tuttuğu. Hiçbir sonuç ve sınır bu kaydı okumaz. Sıcak yol yalnız olay satırı ekler; dilimler, onları okuyacak
// olan istediğinde hareket defterinden işlenir. Buradaki hiçbir hata stok işlemini düşürmez.
// Kayıt noktası kısıt ve kural hatasını yutar; kilitlenme, süre aşımı ve iptal olduğu gibi çıkar (istek yeniden denenir).
async function golgede(db: Db, is: () => Promise<unknown>): Promise<boolean> {
  const { tamam } = await kayitNoktasi(db, is);
  if (!tamam) yutulan += 1;
  return tamam;
}
// Yutulan yazma hatasının süreç içi sayısı; gece sonucu yazılınca yalnız okunmuş kadarı düşülür, arada artan ertesi geceye kalır.
let yutulan = 0;
export const yutulanHata = (): number => yutulan;
export const yutulaniDus = (n: number): void => { yutulan -= n; };

export type TutanKaydi = { tur: TutanTuru; kayit: string };
export const ilkParcaKaydi = (uretimEmriId: number, isEmriId: number | null): TutanKaydi => ({ tur: 'ilk_parca', kayit: isEmriId === null ? `emir-${String(uretimEmriId)}` : String(isEmriId) });
export const malKabulKaydi = (malKabulSatirId: number): TutanKaydi => ({ tur: 'mal_kabul', kayit: String(malKabulSatirId) });
// Fason dönüşü operasyon başına kontrol edilir; aynı operasyonun iki dönüşü aynı kaydı taşır.
export const fasonDonusuKaydi = (uretimEmriId: number, opNo: number): TutanKaydi => ({ tur: 'sartli_fason', kayit: `${String(uretimEmriId)}/${String(opNo)}` });
export const olcumKaydi = (ayirmaId: number): TutanKaydi => ({ tur: 'olcum', kayit: String(ayirmaId) });
export const lotReddiKaydi = (uretimEmriId: number, lotNo: string): TutanKaydi => ({ tur: 'lot_reddi', kayit: `${String(uretimEmriId)}/${lotNo}` });
export const numuneKaydi = (teslimNo: string): TutanKaydi => ({ tur: 'numune', kayit: teslimNo });
export const hataliKaydi = (hataliKaydiId: number): TutanKaydi => ({ tur: 'hatali', kayit: String(hataliKaydiId) });

// Hareketin hangi kaydı tuttuğunu ya da bıraktığını çağıran söyler. 'kaliteden': kırmızıya giren tutma, çıkan bırakmadır (yalnız uygunsuzluk).
export const tutmaHareketiniYaz = (db: Db, o: { hareketId: number; kisiId: number | null } & (TutanKaydi & { olay: HareketOlayi } | { tur: 'uygunsuzluk'; kayit: string; olay: 'kaliteden' })): Promise<boolean> =>
  golgede(db, () => (o.olay === 'kaliteden' ? sorgular.kalitedenOlayYaz(db, o) : sorgular.hareketOlayiYaz(db, { ...o, olay: o.olay })));
// Sayımda hatalı lotun satırına eklenen parça da o kaydındır.
export const hataliLotaGireniTut = (db: Db, h: { hareketId: number; kisiId: number }): Promise<boolean> => golgede(db, () => sorgular.hataliLotOlayiYaz(db, h));
// Kalkan lot reddi: parçayı işlerin hangi retleri kızartmışsa hepsi bırakır; basliklar verilirse yalnız hareketi onlarla yazılmış retler. Lot sonradan bölünmüş ya da
// parça ürüne geçmiş olabilir: ret başka lotta, başka kartta yazılmıştır.
export const lotRetleriniBirak = (db: Db, o: { hareketId: number; kisiId: number; emirler: readonly number[]; basliklar: readonly string[] | null }): Promise<boolean> =>
  golgede(db, () => sorgular.lotRetleriniBirak(db, o));
// Aynı lot birden çok mal kabul satırıyla gelmişse kontrol lottan adetle bırakır, hangi satırın parçası olduğunu ayırmaz: bırakılan parçayı hiçbir satır tutmaz.
// Fason dönüşünde de öyledir: aynı lotun hangi dönüşünden olduğu ayrılmaz.
export const girisKontrolundenBirak = (db: Db, o: { tur: 'mal_kabul' | 'sartli_fason'; hareketId: number; kisiId: number }): Promise<boolean> => golgede(db, () => sorgular.lotunTutmalariniBirak(db, o));
// İşi kapandığından kararı artık verilemeyen parça serbest bırakılır: hiçbir karar onu bırakmayacağı için o işin ilk parça ve ölçüm kaydı da tutmaz.
// Lottaki başka işin kaydı anılmaz: anılsaydı onun parçası gitmiş sayılır, kalanı kapanmış iş tutardı. ayniIsler: verilenlerden kararı bu işinki olanlar.
export const verilemeyenKararlaBirak = (db: Db, o: { hareketId: number; kisiId: number; ayniIsler: (isler: readonly number[]) => Promise<number[]> }): Promise<boolean> => golgede(db, async () => {
  const isler = await o.ayniIsler(await sorgular.lottaKararBekleyenIsler(db, o.hareketId));
  if (isler.length > 0) await sorgular.islerinKararTutmalariniBirak(db, { hareketId: o.hareketId, kisiId: o.kisiId, isler });
});
// Tutma eski kayıttan yenisine geçer; parça kalitesiyle yerinde kalır.
export const tutmayiDevret = (db: Db, o: { hareketId: number; kisiId: number | null; eski: TutanKaydi; yeni: TutanKaydi }): Promise<boolean> => golgede(db, async () => {
  for (const [olay, k] of [['birak', o.eski], ['tut', o.yeni]] as const) await sorgular.hareketOlayiYaz(db, { ...k, olay, hareketId: o.hareketId, kisiId: o.kisiId });
});
// Hükümle kapanış kaydın bütün parçasını kapatır; yalnız uygunsuzluğun kimliği tek parça grubunundur. Ötekilerde bırakma harekete bağlıdır.
export const tutmaKapanisiniYaz = (db: Db, o: { tur: 'uygunsuzluk'; kayit: string; hukum: Hukum; kisiId: number | null; enCok?: KapanisEnCok | null }): Promise<boolean> =>
  golgede(db, () => sorgular.kapanisOlayiYaz(db, o));
// İlk parça kararı, parça hareketi doğurmasa da kaydı kapatır (parçayı başka kayıt da tutuyordur). Kaydın hiç tutmadığı işe satır yazılmaz.
export const ilkParcaKarariniYaz = (db: Db, o: { kayit: string; karar: 'onay' | 'ret'; kisiId: number | null }): Promise<boolean> =>
  golgede(db, () => sorgular.kararKapanisiYaz(db, { tur: 'ilk_parca', kayit: o.kayit, hukum: o.karar === 'ret' ? 'birakmayan' : 'birakan', kisiId: o.kisiId }));
export const tutmaDonusumunuYaz = (db: Db, d: { cikisHareketId: number; girisHareketId: number; miktar: string; urunMiktari: string }): Promise<boolean> =>
  golgede(db, () => sorgular.donusumYaz(db, d));
// Kısmi azaltmada giriş bütün geri alınır, artanı yeniden yazılır: artan parça hiç çıkmamıştır, tutanıyla kalır.
export const artanGirisiBagla = (db: Db, g: { geriAlmaId: number; artanId: number; miktar: bigint }): Promise<boolean> =>
  tutmaDonusumunuYaz(db, { cikisHareketId: g.geriAlmaId, girisHareketId: g.artanId, miktar: bindenMetin(g.miktar), urunMiktari: bindenMetin(g.miktar) });

// Sayımın tutulan girdileri ürün girişlerine bağlanır. Tek kayıt noktasında yazılır: biri yazılamazsa hiçbiri yazılmaz, sayım sürer.
export const sayimDonusumleriniYaz = (db: Db, cikislar: readonly DonusenCikis[], girisler: readonly DonusumGirisi[]): Promise<boolean> => {
  const satirlar = donusumEslestir(cikislar, girisler);
  if (satirlar.length === 0) return Promise.resolve(true);
  return golgede(db, async () => { for (const d of satirlar) await sorgular.donusumYaz(db, { cikisHareketId: d.cikisHareketId, girisHareketId: d.girisHareketId, miktar: bindenMetin(d.miktar), urunMiktari: bindenMetin(d.urunMiktari) }); });
};

export interface IslemeOzeti { atlandi: boolean; hareket: number; belirsiz: bigint; tutmayaniBirakti: bigint; bilinmeyeniBirakti: bigint; gecKalanTasima: number; bakiyeyiAsan: number; tutanHareket: number; oncedenBilinmeyen: bigint; takaslanan: bigint; dustu?: true }
const BOS: IslemeOzeti = { atlandi: false, hareket: 0, belirsiz: 0n, tutmayaniBirakti: 0n, bilinmeyeniBirakti: 0n, gecKalanTasima: 0, bakiyeyiAsan: 0, tutanHareket: 0, oncedenBilinmeyen: 0n, takaslanan: 0n };

// Malzemenin işlenmemiş hareketlerini ve kapanışlarını dilimlere uygular. Bakiye kilitlemez; aynı malzemeyi başka işlem işliyorsa bu tur atlanır.
// Kapanış, yazıldığı andaki son hareketten sonra işlenir: sonuç, işlemenin ne sıklıkta koştuğuna bağlı kalmaz.
// Hatası çağıranın işini düşürmez: hiçbir şey yazılmamış olur, `dustu` döner.
export async function dilimleriIsle(db: Db, malzemeId: number): Promise<IslemeOzeti> {
  return (await dilimleriAyrintiliIsle(db, malzemeId)).ozet;
}
// malzemeler: bu çağrıda işlenenler; dönüşen malzemenin kaynağı da ondan önce işlenir. Kapanışların payı yalnız o an hesaplanabilir.
export interface IslenenMalzeme { malzemeId: number; ozet: IslemeOzeti; kapanislar: { olayId: number; satirlar: AcilacakSatir[] }[] }
export async function dilimleriAyrintiliIsle(db: Db, malzemeId: number): Promise<{ ozet: IslemeOzeti; malzemeler: IslenenMalzeme[] }> {
  const malzemeler: IslenenMalzeme[] = [];
  const s = await kayitNoktasi(db, () => malzemeyiIsle(db, malzemeId, new Set(), (m) => malzemeler.push(m)));
  return s.tamam ? { ozet: s.deger, malzemeler } : { ozet: { ...BOS, dustu: true }, malzemeler: [] };
}
async function malzemeyiIsle(db: Db, malzemeId: number, yolda: ReadonlySet<number>, islendi: (m: IslenenMalzeme) => void): Promise<IslemeOzeti> {
  if (!(await islemKilidiDene(db, 'stok_tutan', malzemeId))) return { ...BOS, atlandi: true };
  // Tutma, dönüşen malzemeden ürüne taşınır: önce kaynak malzemeler işlenir. Kaynak işlenemediyse bu malzeme de bu tur beklenir; yoksa sonuç
  // hangi malzemenin önce işlendiğine bağlı kalırdı.
  for (const kaynak of await sorgular.islenmemisKaynaklar(db, malzemeId)) {
    if (yolda.has(kaynak)) continue;
    if ((await malzemeyiIsle(db, kaynak, new Set([...yolda, malzemeId]), islendi)).atlandi) return { ...BOS, atlandi: true };
  }
  const yerNo = (y: { konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string }): string => `${String(y.konumId)}/${String(y.partiId)}/${String(y.statuId)}/${y.kaliteDurumu}`;
  const bakiyeOku = async (): Promise<Map<string, bigint>> => new Map((await sorgular.yerBakiyeleri(db, malzemeId)).map((b) => [yerNo(b), binde(b.miktar)]));
  const onceki = await bakiyeOku();
  const ilk = await sorgular.baslangic(db, malzemeId) ?? Number.MAX_SAFE_INTEGER;
  // Kayıt başladıktan sonra öğrenilen daha eski hareket bugünkü dilimlere uygulanmaz: işlenmiş sayılır, o günlerden taşınan tutma "bilinmiyor" açılır.
  const eskiBaslangic = await sorgular.ilkIslenen(db, malzemeId);
  const hepsi = await sorgular.islenmemisHareketler(db, malzemeId, ilk);
  const idler = hepsi.map((h) => h.id);
  const olaylar = await sorgular.hareketOlaylari(db, idler);
  // Olayı olan eski hareket geçmiş değil, geç biten işlemin tutmasıdır: o işlemin olaydan sonraki hareketleriyle birlikte işlenir. Hareketin zamanı işlemin
  // başlangıcıdır, aynı işlemde aynıdır.
  const gecBiten = hepsi.filter((h) => olaylar.some((o) => o.hareketId === h.id));
  const hareketler = hepsi.filter((h) => eskiBaslangic === null || h.id >= eskiBaslangic || gecBiten.some((o) => o.id <= h.id && o.zaman === h.zaman));
  const cikisDonusumleri = await sorgular.donusumler(db, idler);
  const tasinanlariOku = async () => (await sorgular.bekleyenTasinanlar(db, malzemeId)).map((g) => ({ ...g, gec: g.gec || (eskiBaslangic !== null && g.girisHareketId < eskiBaslangic) }));
  let gelenler = await tasinanlariOku();
  const eski = await sorgular.dilimler(db, malzemeId);
  if (ilk === Number.MAX_SAFE_INTEGER && eski.length === 0) return BOS;
  const olusma = new Map(eski.map((d) => [d.yas ?? d.id, d.olusma]));
  let dilimler: Dilim[] = eski.map((d) => ({
    no: d.yas ?? d.id, yer: { malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.statuId, kaliteDurumu: d.kaliteDurumu }, miktar: binde(d.miktar), isEmriId: d.isEmriId, uretimEmriId: d.uretimEmriId,
    bilinmiyor: d.bilinmiyor, tutanlar: d.tutanlar,
  }));
  const ozet = { ...BOS };
  const olayi = (o: (typeof olaylar)[number], aciklama: string | null): TutmaOlayi[] => (o.olay === 'kapanis' ? []
    // Çekmenin ayrı olayı yokken yazılmış satır: hareketin başlığı onu söyler.
    : [{ olay: o.olay === 'birak' && o.tur === 'uygunsuzluk' && aciklama?.startsWith(KARAR_ICIN_ALINDI) === true ? 'cek' : o.olay, tur: o.tur, kayit: o.kayit, ...(aciklama?.endsWith(KARARINI_BEKLER) === true ? { bekler: true as const } : {}) }]);
  const yer = (konumId: number | null, partiId: number | null, statuId: number | null, kalite: string | null): DilimYeri | null =>
    (konumId === null ? null : { malzemeId, konumId, partiId, statuId, kaliteDurumu: kalite ?? 'serbest' });
  const yerleri = (h: sorgular.IslenecekHareket): { kaynak: DilimYeri | null; hedef: DilimYeri | null } =>
    ({ kaynak: yer(h.kaynakKonumId, h.partiId, h.kaynakStatuId, h.kaynakKalite), hedef: yer(h.hedefKonumId, h.hedefPartiId ?? h.partiId, h.hedefStatuId, h.hedefKalite) });
  // Geri alınan hareketin o günkü bilgisi; arada kapanan kayıtlar bu malzemede işlenmiş sayılır.
  const aradaIslenen: number[] = [];
  const geriAlinani = async (h: sorgular.IslenecekHareket): Promise<GeriAlinan | null> => {
    const asil = h.geriAlinanId === null ? null : await sorgular.hareketBul(db, h.geriAlinanId);
    if (asil === null) return null;
    const saklanan = (await sorgular.saklananlar(db, asil.id)).map((s) => ({ no: s.yas, miktar: binde(s.miktar), isEmriId: s.isEmriId, uretimEmriId: s.uretimEmriId, bilinmiyor: s.bilinmiyor, tutanlar: s.tutanlar }));
    const kapanis = saklanan.length === 0 ? [] : await sorgular.aradakiKapanislar(db, saklanan.flatMap((s) => s.tutanlar.map((t) => `${t.tur}/${t.kayit}`)), asil.id, h.id);
    aradaIslenen.push(...kapanis.map((k) => k.id));
    const dogumlar = asil.kaynakKonumId === null ? await sorgular.girisinKokenleri(db, asil.id) : [];
    const acilan = dogumlar.length === 0 ? [] : [...await sorgular.gelmisKayitlar(db, dogumlar), ...(await sorgular.hareketOlaylari(db, dogumlar)).filter((o) => o.olay === 'tut')];
    return {
      ...yerleri(asil), saklanan, kayittanOnce: asil.id < (eskiBaslangic ?? ilk), kapanislar: kapanis, dogumlar, acilan,
      olaylar: (await sorgular.hareketOlaylari(db, [asil.id])).flatMap((o) => olayi(o, asil.aciklama)),
    };
  };
  // Kısmi hatalı parça kararında lot önce bölünür, karar aynı işlemde yeni lota yazılır: hangi parçanın ayrıldığını o kararın kalitesi söyler.
  const kirmiziyaAyriliyor = (h: sorgular.IslenecekHareket): boolean => {
    const yeni = olaylar.filter((o) => o.hareketId === h.id && o.olay === 'tut' && o.tur === 'hatali').map((o) => o.kayit);
    if (yeni.length === 0 || h.hedefPartiId === null || h.kaynakKalite !== h.hedefKalite) return false;
    const karari = hareketler.find((x) => x.id > h.id && x.zaman === h.zaman && x.partiId === h.hedefPartiId && olaylar.some((o) => o.hareketId === x.id && o.olay === 'birak' && o.tur === 'hatali' && yeni.includes(o.kayit)));
    return karari?.hedefKalite === 'red';
  };
  const gelenOzeti = (gelen: typeof gelenler, bilinmiyor: boolean): NonNullable<TutanHareketi['gelen']> => ({
    gruplar: [...new Set(gelen.map((g) => g.kaynakMalzemeId))].map((kaynak) => gelen.filter((g) => g.kaynakMalzemeId === kaynak)
      .map((g) => ({ urun: binde(g.urunMiktari), tutanlar: g.tutanlar, bilinmiyor: bilinmiyor || g.bilinmiyor, ...(g.aynen ? { aynen: true as const } : {}) }))),
  });
  // Kapanışı aranacak kayıtlar: malzemede tutmuş olanlar, dilimlerde duranlar ve dönüşümle gelenler.
  const kayitlar = new Set([...await sorgular.tutmusKayitlar(db, malzemeId), ...[...dilimler.flatMap((d) => d.tutanlar), ...gelenler.flatMap((g) => g.tutanlar)].map((t) => `${t.tur}/${t.kayit}`)]);
  const kapanislar = await sorgular.islenmemisKapanislar(db, malzemeId, [...kayitlar], idler);
  // Kapanışın açacağı miktar ilk bırakmasından hemen önceki dilimlerden okunur; bırakması yoksa kapanışın sırasında.
  const paylar: IslenenMalzeme['kapanislar'] = [], acilacak = (k: (typeof kapanislar)[number]): void => {
    if (k.tur === 'uygunsuzluk' && k.hukum !== 'birakmayan' && k.lotlar !== null) paylar.push({ olayId: k.id, satirlar: kapanistaAcilacak(dilimler, k.kayit, new Set(k.lotlar)) });
  };
  const ilkBirakma = new Map(kapanislar.map((k) => [k.id, hareketler.find((h) => k.hareketler?.includes(h.id) === true)?.id ?? null]));
  // Girişi önceden işlenmiş taşınan da girişinin sırasında işlenir (girişten eski kapanış ona uygulanmaz); parçanın o günden sonraki yeri izlenmediği
  // için dilim girişin yerinde "bilinmiyor" açılır.
  const gecGirisler = [...new Set(gelenler.filter((g) => g.gec).map((g) => g.girisHareketId))];
  const adimlar = [
    ...hareketler.map((h) => ({ sira: [h.id, 0, 0] as const, h, k: null, gec: null })), ...kapanislar.map((k) => ({ sira: [k.capa, 1, k.id] as const, h: null, k, gec: null })),
    ...gecGirisler.map((id) => ({ sira: [id, 0, 0] as const, h: null, k: null, gec: id })),
  ].sort((a, b) => a.sira[0] - b.sira[0] || a.sira[1] - b.sira[1] || a.sira[2] - b.sira[2]);
  for (const adim of adimlar) {
    if (adim.k !== null) {
      if (ilkBirakma.get(adim.k.id) === null) acilacak(adim.k);
      dilimler = kapanisiIsle(dilimler, adim.k, adim.k.hukum);
      continue;
    }
    if (adim.gec !== null) {
      const gec = gelenler.filter((g) => g.gec && g.girisHareketId === adim.gec), giris = await sorgular.hedefYeri(db, adim.gec);
      if (giris !== null) {
        const s = hareketiIsle(dilimler, { kaynak: null, hedef: yer(giris.konumId, giris.partiId, giris.statuId, giris.kaliteDurumu), miktar: binde(giris.miktar), isEmriId: giris.isEmriId, olaylar: [], gelen: gelenOzeti(gec, true) }, dilimNo(adim.gec, 0));
        dilimler = s.dilimler; ozet.gecKalanTasima += gec.length;
      }
      await sorgular.tasinanlariIsaretle(db, gec.map((g) => g.id));
      continue;
    }
    const h = adim.h;
    for (const k of kapanislar) if (ilkBirakma.get(k.id) === h.id) acilacak(k);
    const baglari = cikisDonusumleri.filter((d) => d.cikisHareketId === h.id), donusen = baglari.filter((d) => !d.artan), artan = baglari.find((d) => d.artan);
    const gelen = gelenler.filter((g) => !g.gec && g.girisHareketId === h.id), geriAlinan = await geriAlinani(h);
    const artanYeri = artan === undefined ? null : await sorgular.hareketBul(db, artan.girisHareketId);
    const hareket: TutanHareketi = {
      ...yerleri(h), miktar: binde(h.miktar), isEmriId: h.isEmriId, uretimEmriId: h.uretimEmriId, olaylar: olaylar.filter((o) => o.hareketId === h.id).flatMap((o) => olayi(o, h.aciklama)),
      // Hedefi olan dönüşüm, lotuna kavuşan parçanın ara durağıdır; kısmi geri almanınki değildir. Geri alınıp hemen başka lottan yeniden yazılan çıkışın
      // parçası dönmemiştir, kaydı çıktığı yerdedir.
      ...(donusen.length > 0 && (h.hedefKonumId === null || h.geriAlinanId === null || donusen.every((d) => d.cikisin)) ? { donusuyor: true as const } : {}),
      ...(gelen.length === 0 ? {} : { gelen: gelenOzeti(gelen, false) }),
      ...(geriAlinan === null ? {} : { geriAlinan }),
      ...(kirmiziyaAyriliyor(h) ? { kirmiziyaAyriliyor: true as const } : {}),
      ...(artanYeri === null ? {} : { artan: { miktar: binde(artanYeri.miktar), yer: yerleri(artanYeri).hedef! } }),
    };
    const s = hareketiIsle(dilimler, hareket, dilimNo(h.id, 0));
    dilimler = s.dilimler;
    ozet.hareket += 1; ozet.belirsiz += s.belirsiz; ozet.tutmayaniBirakti += s.tutmayaniBirakti; ozet.bilinmeyeniBirakti += s.bilinmeyeniBirakti; ozet.oncedenBilinmeyen += s.oncedenBilinmeyen; ozet.takaslanan += s.takaslanan;
    if (hareket.olaylar.length > 0) ozet.tutanHareket += 1;
    for (const d of s.saklanan) await sorgular.saklananYaz(db, h.id, { miktar: bindenMetin(d.miktar), bilinmiyor: d.bilinmiyor, tutanlar: d.tutanlar, yas: d.no, isEmriId: d.isEmriId, uretimEmriId: d.uretimEmriId ?? null });
    if (gelen.length > 0) await sorgular.tasinanlariIsaretle(db, gelen.map((g) => g.id));
    // Dönüşen çıkışın götürdüğü, giriş hareketinin malzemesi işlenene dek bekler.
    const toplam = donusen.reduce((t, x) => t + binde(x.miktar), 0n);
    for (const d of donusen) {
      for (const t of s.tasinan) {
        // Tutulan girdinin bu girişteki karşılığı; eksik tutmaktansa fazla tutulur.
        const pay = t.miktar * binde(d.miktar) / (toplam === 0n ? 1n : toplam), urun = toplam === 0n ? 0n : (t.miktar * binde(d.urunMiktari) + toplam - 1n) / toplam;
        if (pay > 0n && urun > 0n) await sorgular.tasinanYaz(db, { cikisHareketId: h.id, girisHareketId: d.girisHareketId, miktar: bindenMetin(pay), urunMiktari: bindenMetin(urun), bilinmiyor: t.bilinmiyor, tutanlar: t.tutanlar });
      }
    }
    // Aynı malzemede dönüşen (statüsüzden statülüye giren) parçanın girişi bu turun ilerisindedir.
    if (donusen.some((d) => d.ayniMalzeme) && s.tasinan.length > 0) gelenler = await tasinanlariOku();
  }
  await sorgular.islendiYaz(db, malzemeId, idler, [...kapanislar.map((k) => k.id), ...aradaIslenen]);
  // Bir yerdeki dilimlerin toplamı o yerin bakiyesini aşamaz; aşıyorsa kayıt deftere uymuyordur (yutulan olay, silinen hareket), o yerin dilimleri
  // "bilinmiyor" olur. Bakiye hareketlerden önce ve sonra okunur: arada değişen yer bu tur sınanmaz, yoksa arada biten işlem sahte fark verirdi.
  const sonraki = await bakiyeOku();
  for (const t of yerToplamlari(dilimler)) {
    const no = yerNo(t.yer), b = sonraki.get(no) ?? 0n;
    if ((onceki.get(no) ?? 0n) !== b || t.miktar <= b) continue;
    dilimler = dilimler.map((d) => (yerNo(d.yer) === no && !d.bilinmiyor ? { ...d, bilinmiyor: true } : d));
    ozet.bakiyeyiAsan += 1;
  }
  // Yaş sırası kimlik sırasıdır: dilimler yaşına göre yazılır, doğuş zamanı korunur.
  await sorgular.dilimleriYaz(db, malzemeId, [...dilimler].sort((a, b) => a.no - b.no).map((d) => ({
    konumId: d.yer.konumId, partiId: d.yer.partiId, statuId: d.yer.statuId, kaliteDurumu: d.yer.kaliteDurumu, miktar: bindenMetin(d.miktar), isEmriId: d.isEmriId, uretimEmriId: d.uretimEmriId ?? null, bilinmiyor: d.bilinmiyor, tutanlar: d.tutanlar,
    olusma: olusma.get(d.no) ?? null, yas: d.no,
  })));
  islendi({ malzemeId, ozet, kapanislar: paylar });
  return ozet;
}
