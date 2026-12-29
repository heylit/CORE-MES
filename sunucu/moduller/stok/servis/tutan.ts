import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { islemKilidiDene } from '#cekirdek/kilit.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { hareketiIsle, kapanisiIsle, type Dilim, type DilimYeri, type Hukum, type TutanHareketi, type TutanTuru } from '../tutan-kurallar.ts';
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
export const tutmaDonusumunuYaz = (db: Db, d: { cikisHareketId: number; girisHareketId: number; miktar: string }): Promise<boolean> =>
  golgede(db, () => sorgular.donusumYaz(db, d));

export interface IslemeOzeti { atlandi: boolean; hareket: number; belirsiz: bigint; tutmayaniBirakti: bigint; gecKalanTasima: number }
const BOS: IslemeOzeti = { atlandi: false, hareket: 0, belirsiz: 0n, tutmayaniBirakti: 0n, gecKalanTasima: 0 };

// Malzemenin işlenmemiş hareketlerini dilimlere uygular. Bakiye kilitlemez; aynı malzemeyi başka işlem işliyorsa bu tur atlanır.
export async function dilimleriIsle(db: Db, malzemeId: number): Promise<IslemeOzeti> {
  if (!(await islemKilidiDene(db, 'stok_tutan', malzemeId))) return { ...BOS, atlandi: true };
  const ilk = await sorgular.baslangic(db, malzemeId);
  if (ilk === null) return BOS;
  const hareketler = await sorgular.islenmemisHareketler(db, malzemeId, ilk);
  const idler = hareketler.map((h) => h.id);
  const olaylar = await sorgular.hareketOlaylari(db, idler);
  const cikisDonusumleri = await sorgular.donusumler(db, idler);
  const gelenler = await sorgular.bekleyenTasinanlar(db, idler);
  let dilimler: Dilim[] = (await sorgular.dilimler(db, malzemeId)).map((d) => ({
    no: d.id, yer: { malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.statuId, kaliteDurumu: d.kaliteDurumu }, miktar: binde(d.miktar), isEmriId: d.isEmriId,
    bilinmiyor: d.bilinmiyor, tutanlar: d.tutanlar,
  }));
  let sira = dilimler.reduce((m, d) => Math.max(m, d.no), 0) + 1;
  const ozet = { ...BOS };
  const yer = (konumId: number | null, partiId: number | null, statuId: number | null, kalite: string | null): DilimYeri | null =>
    (konumId === null ? null : { malzemeId, konumId, partiId, statuId, kaliteDurumu: kalite ?? 'serbest' });
  for (const h of hareketler) {
    const donusen = cikisDonusumleri.filter((d) => d.cikisHareketId === h.id);
    const gelen = gelenler.filter((g) => g.girisHareketId === h.id);
    const hareket: TutanHareketi = {
      kaynak: yer(h.kaynakKonumId, h.partiId, h.kaynakStatuId, h.kaynakKalite), hedef: yer(h.hedefKonumId, h.hedefPartiId ?? h.partiId, h.hedefStatuId, h.hedefKalite),
      miktar: binde(h.miktar), isEmriId: h.isEmriId,
      olaylar: olaylar.filter((o) => o.hareketId === h.id && o.olay !== 'kapanis').map((o) => ({ olay: o.olay as 'tut' | 'birak', tur: o.tur, kayit: o.kayit })),
      ...(donusen.length > 0 && h.hedefKonumId === null ? { donusuyor: true as const } : {}),
      ...(gelen.length === 0 ? {} : { gelen: { cikisMiktari: [...new Map(gelen.map((g) => [g.cikisHareketId, binde(g.cikisMiktari)])).values()].reduce((t, m) => t + m, 0n), tasinan: gelen.map((g) => ({ miktar: binde(g.miktar), tutanlar: g.tutanlar, bilinmiyor: g.bilinmiyor })) } }),
    };
    const s = hareketiIsle(dilimler, hareket, sira);
    sira += 1 + gelen.length;
    dilimler = s.dilimler;
    ozet.hareket += 1; ozet.belirsiz += s.belirsiz; ozet.tutmayaniBirakti += s.tutmayaniBirakti;
    if (gelen.length > 0) await sorgular.tasinanlariIsaretle(db, gelen.map((g) => g.id));
    // Dönüşen çıkışın götürdüğü, giriş hareketinin malzemesi işlenene dek bekler. Giriş daha önce işlendiyse parçanın sonraki yeri bilinmez:
    // dilim girişin yerinde "bilinmiyor" olarak açılır.
    for (const d of donusen) {
      const toplam = donusen.reduce((t, x) => t + binde(x.miktar), 0n);
      for (const t of s.tasinan) {
        const pay = t.miktar * binde(d.miktar) / (toplam === 0n ? 1n : toplam);
        if (pay <= 0n) continue;
        const giris = await sorgular.hareketIslendiMi(db, d.girisHareketId);
        if (giris === null) continue;
        await sorgular.tasinanYaz(db, { cikisHareketId: h.id, girisHareketId: d.girisHareketId, miktar: bindenMetin(pay), cikisMiktari: d.miktar, bilinmiyor: t.bilinmiyor || giris.islendi, tutanlar: t.tutanlar });
        await sorgular.baslangicYaz(db, giris.malzemeId, d.girisHareketId);
        if (giris.islendi) ozet.gecKalanTasima += 1;
      }
    }
  }
  if (idler.length > 0) await sorgular.islendiYaz(db, malzemeId, idler);
  const yaz = async (): Promise<void> => sorgular.dilimleriYaz(db, malzemeId, dilimler.map((d) => ({
    konumId: d.yer.konumId, partiId: d.yer.partiId, statuId: d.yer.statuId, kaliteDurumu: d.yer.kaliteDurumu, miktar: bindenMetin(d.miktar), isEmriId: d.isEmriId, bilinmiyor: d.bilinmiyor, tutanlar: d.tutanlar,
  })));
  await yaz();
  // Hareketsiz kapanışlar (hurda kararı: parça yerinde kalır) dilimler güncellendikten sonra uygulanır.
  const kapanislar = await sorgular.sonKapanislar(db, malzemeId);
  if (kapanislar.length > 0) {
    for (const k of kapanislar) dilimler = kapanisiIsle(dilimler, k, k.hukum);
    await yaz();
  }
  return ozet;
}
