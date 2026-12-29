import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { islemKilidiDene } from '#cekirdek/kilit.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { donusumEslestir, type DonusenCikis, type DonusumGirisi, hareketiIsle, kapanisiIsle, yerToplamlari, type Dilim, type DilimYeri, type Hukum, type TutanHareketi, type TutanTuru } from '../tutan-kurallar.ts';
// Bakiye sorguları bu dosyayı çağırmaz; modülün sorgu girişinden alınsaydı döngü olurdu (pay.ts ile aynı neden).
import * as sorgular from '../sorgular/tutan/sorgular.ts';

// 5563 (gölge): tutulan parçayı hangi kaydın tuttuğu. Hiçbir sonuç ve sınır bu kaydı okumaz. Sıcak yol yalnız olay satırı ekler; dilimler, onları okuyacak
// olan istediğinde hareket defterinden işlenir. Buradaki hiçbir hata stok işlemini düşürmez.
const TUTULAN_KALITELER: Record<TutanTuru, readonly string[]> = {
  hatali: ['red', 'karar_bekliyor'], ilk_parca: ['karar_bekliyor'], uygunsuzluk: ['red'], mal_kabul: ['red', 'karar_bekliyor'], sartli_fason: ['sartli'], muhendislik: ['red', 'karar_bekliyor'],
};
// Kayıt noktası kısıt ve kural hatasını yutar; kilitlenme, süre aşımı ve iptal olduğu gibi çıkar (istek yeniden denenir).
async function golgede(db: Db, is: () => Promise<unknown>): Promise<boolean> {
  return (await kayitNoktasi(db, is)).tamam;
}

export const tutmaHareketiniYaz = (db: Db, o: { tur: TutanTuru; kayit: string; hareketId: number; kisiId: number | null }): Promise<boolean> =>
  golgede(db, () => sorgular.hareketOlayiYaz(db, { ...o, tutulan: TUTULAN_KALITELER[o.tur] }));
export const tutmaKapanisiniYaz = (db: Db, o: { tur: TutanTuru; kayit: string; hukum: Hukum; kisiId: number | null }): Promise<boolean> =>
  golgede(db, () => sorgular.kapanisOlayiYaz(db, o));
export const tutmaDonusumunuYaz = (db: Db, d: { cikisHareketId: number; girisHareketId: number; miktar: string; urunMiktari: string }): Promise<boolean> =>
  golgede(db, () => sorgular.donusumYaz(db, d));

// Sayımın tutulan girdileri ürün girişlerine bağlanır. Tek kayıt noktasında yazılır: biri yazılamazsa hiçbiri yazılmaz, sayım sürer.
export const sayimDonusumleriniYaz = (db: Db, cikislar: readonly DonusenCikis[], girisler: readonly DonusumGirisi[]): Promise<boolean> => {
  const satirlar = donusumEslestir(cikislar, girisler);
  if (satirlar.length === 0) return Promise.resolve(true);
  return golgede(db, async () => { for (const d of satirlar) await sorgular.donusumYaz(db, { cikisHareketId: d.cikisHareketId, girisHareketId: d.girisHareketId, miktar: bindenMetin(d.miktar), urunMiktari: bindenMetin(d.urunMiktari) }); });
};

export interface IslemeOzeti { atlandi: boolean; hareket: number; belirsiz: bigint; tutmayaniBirakti: bigint; gecKalanTasima: number; bakiyeyiAsan: number }
const BOS: IslemeOzeti = { atlandi: false, hareket: 0, belirsiz: 0n, tutmayaniBirakti: 0n, gecKalanTasima: 0, bakiyeyiAsan: 0 };

// Malzemenin işlenmemiş hareketlerini ve kapanışlarını dilimlere uygular. Bakiye kilitlemez; aynı malzemeyi başka işlem işliyorsa bu tur atlanır.
// Kapanış, yazıldığı andaki son hareketten sonra işlenir: sonuç, işlemenin ne sıklıkta koştuğuna bağlı kalmaz.
export async function dilimleriIsle(db: Db, malzemeId: number, yolda: ReadonlySet<number> = new Set()): Promise<IslemeOzeti> {
  if (!(await islemKilidiDene(db, 'stok_tutan', malzemeId))) return { ...BOS, atlandi: true };
  // Tutma, dönüşen malzemeden ürüne taşınır: önce kaynak malzemeler işlenir. Kaynak işlenemediyse bu malzeme de bu tur beklenir; yoksa sonuç
  // hangi malzemenin önce işlendiğine bağlı kalırdı.
  for (const kaynak of await sorgular.islenmemisKaynaklar(db, malzemeId)) {
    if (yolda.has(kaynak)) continue;
    if ((await dilimleriIsle(db, kaynak, new Set([...yolda, malzemeId]))).atlandi) return { ...BOS, atlandi: true };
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
  // Olayı olan eski hareket geçmiş değil, geç biten işlemin tutmasıdır: işlenir.
  const hareketler = hepsi.filter((h) => eskiBaslangic === null || h.id >= eskiBaslangic || olaylar.some((o) => o.hareketId === h.id));
  const cikisDonusumleri = await sorgular.donusumler(db, idler);
  const gelenler = (await sorgular.bekleyenTasinanlar(db, malzemeId)).map((g) => ({ ...g, gec: g.gec || (eskiBaslangic !== null && g.girisHareketId < eskiBaslangic) }));
  const eski = await sorgular.dilimler(db, malzemeId);
  if (ilk === Number.MAX_SAFE_INTEGER && eski.length === 0) return BOS;
  const olusma = new Map(eski.map((d) => [d.id, d.olusma]));
  let dilimler: Dilim[] = eski.map((d) => ({
    no: d.id, yer: { malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.statuId, kaliteDurumu: d.kaliteDurumu }, miktar: binde(d.miktar), isEmriId: d.isEmriId,
    bilinmiyor: d.bilinmiyor, tutanlar: d.tutanlar,
  }));
  let sira = dilimler.reduce((m, d) => Math.max(m, d.no), 0) + 1;
  const ozet = { ...BOS };
  const yer = (konumId: number | null, partiId: number | null, statuId: number | null, kalite: string | null): DilimYeri | null =>
    (konumId === null ? null : { malzemeId, konumId, partiId, statuId, kaliteDurumu: kalite ?? 'serbest' });
  const gelenOzeti = (gelen: typeof gelenler, bilinmiyor: boolean): NonNullable<TutanHareketi['gelen']> => ({
    gruplar: [...new Set(gelen.map((g) => g.kaynakMalzemeId))].map((kaynak) => gelen.filter((g) => g.kaynakMalzemeId === kaynak)
      .map((g) => ({ urun: binde(g.urunMiktari), tutanlar: g.tutanlar, bilinmiyor: bilinmiyor || g.bilinmiyor }))),
  });
  // Kapanışı aranacak kayıtlar: malzemede tutmuş olanlar, dilimlerde duranlar ve dönüşümle gelenler.
  const kayitlar = new Set([...await sorgular.tutmusKayitlar(db, malzemeId), ...[...dilimler.flatMap((d) => d.tutanlar), ...gelenler.flatMap((g) => g.tutanlar)].map((t) => `${t.tur}/${t.kayit}`)]);
  const kapanislar = await sorgular.islenmemisKapanislar(db, malzemeId, [...kayitlar]);
  // Girişi önceden işlenmiş taşınan da girişinin sırasında işlenir (girişten eski kapanış ona uygulanmaz); parçanın o günden sonraki yeri izlenmediği
  // için dilim girişin yerinde "bilinmiyor" açılır.
  const gecGirisler = [...new Set(gelenler.filter((g) => g.gec).map((g) => g.girisHareketId))];
  const adimlar = [
    ...hareketler.map((h) => ({ sira: [h.id, 0, 0] as const, h, k: null, gec: null })), ...kapanislar.map((k) => ({ sira: [k.capa, 1, k.id] as const, h: null, k, gec: null })),
    ...gecGirisler.map((id) => ({ sira: [id, 0, 0] as const, h: null, k: null, gec: id })),
  ].sort((a, b) => a.sira[0] - b.sira[0] || a.sira[1] - b.sira[1] || a.sira[2] - b.sira[2]);
  for (const adim of adimlar) {
    if (adim.k !== null) { dilimler = kapanisiIsle(dilimler, adim.k, adim.k.hukum); continue; }
    if (adim.gec !== null) {
      const gec = gelenler.filter((g) => g.gec && g.girisHareketId === adim.gec), giris = await sorgular.hedefYeri(db, adim.gec);
      if (giris !== null) {
        const s = hareketiIsle(dilimler, { kaynak: null, hedef: yer(giris.konumId, giris.partiId, giris.statuId, giris.kaliteDurumu), miktar: binde(giris.miktar), isEmriId: giris.isEmriId, olaylar: [], gelen: gelenOzeti(gec, true) }, sira);
        sira += 1 + 2 * gec.length; dilimler = s.dilimler; ozet.gecKalanTasima += gec.length;
      }
      await sorgular.tasinanlariIsaretle(db, gec.map((g) => g.id));
      continue;
    }
    const h = adim.h;
    const donusen = cikisDonusumleri.filter((d) => d.cikisHareketId === h.id);
    const gelen = gelenler.filter((g) => !g.gec && g.girisHareketId === h.id);
    const hareket: TutanHareketi = {
      kaynak: yer(h.kaynakKonumId, h.partiId, h.kaynakStatuId, h.kaynakKalite), hedef: yer(h.hedefKonumId, h.hedefPartiId ?? h.partiId, h.hedefStatuId, h.hedefKalite),
      miktar: binde(h.miktar), isEmriId: h.isEmriId,
      olaylar: olaylar.filter((o) => o.hareketId === h.id && o.olay !== 'kapanis').map((o) => ({ olay: o.olay as 'tut' | 'birak', tur: o.tur, kayit: o.kayit })),
      ...(donusen.length > 0 && h.hedefKonumId === null ? { donusuyor: true as const } : {}),
      ...(gelen.length === 0 ? {} : { gelen: gelenOzeti(gelen, false) }),
    };
    const s = hareketiIsle(dilimler, hareket, sira);
    sira += 1 + 2 * gelen.length;
    dilimler = s.dilimler;
    ozet.hareket += 1; ozet.belirsiz += s.belirsiz; ozet.tutmayaniBirakti += s.tutmayaniBirakti;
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
  }
  await sorgular.islendiYaz(db, malzemeId, idler, kapanislar.map((k) => k.id));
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
    konumId: d.yer.konumId, partiId: d.yer.partiId, statuId: d.yer.statuId, kaliteDurumu: d.yer.kaliteDurumu, miktar: bindenMetin(d.miktar), isEmriId: d.isEmriId, bilinmiyor: d.bilinmiyor, tutanlar: d.tutanlar,
    olusma: olusma.get(d.no) ?? null,
  })));
  return ozet;
}
