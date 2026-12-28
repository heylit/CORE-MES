import { randomUUID } from 'node:crypto';
import { kaliteOrtami, type Hata, type HataliLotOrtami, type Kurulum, type Lot } from './hatali-lot-ortak.test.ts';
import { lotaDevret } from './servis/uretim-lotu.ts';

// 5427: hatalı parçası olan yerden stok çıkaran yollar. Ayrı iş başına ayrı dosyada koşar; veriler uydurmadır.
export interface HataliArtan { x: Kurulum; lot: Lot; hLot: Lot; kayit: number; parti: number; hParti: number | null; statu: number | null }
type Cevap = Promise<{ durum: number; govde: Hata & { teslim?: { id: number; surum: number } } }>;
// halsiz: yalnız adımın hâl vermediği parçada işleyen yol. eylem: iletinin "En çok N" fiili.
export interface Yol { ad: string; iste: (k: HataliArtan, miktar: string) => Cevap; halsiz?: true; eylem: string }

export function hataliArtanOrtami(ortam: HataliLotOrtami, onceden?: ReturnType<typeof kaliteOrtami>) {
  const { basla, bitir, ekle, eskiKayitYap, hatali, istek, kisiler, kur, o, say, tasi } = ortam;
  const { kaliteIstasyonu, karantinaAlani } = onceden ?? kaliteOrtami(ortam);
  const partisi = async (lotId: number, malzemeId: number): Promise<number | null> =>
    (await o().vt.tek<{ id: number | null }>('SELECT max(id)::int AS id FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [lotId, malzemeId]))?.id ?? null;
  // İkinci adımın istasyonunda (B) adet parça duruyor, hataliAdet'i hatalı bulundu. eski: payı ayrılmamış kayıt.
  async function artanKur(g: { eski: boolean; statulu?: boolean; adet?: number; hataliAdet?: number; biten?: boolean } = { eski: true }): Promise<HataliArtan> {
    const adet = g.adet ?? 5;
    await kaliteIstasyonu();
    await karantinaAlani(1);
    const x = await kur({ statulu: g.statulu ?? true, adim: 3, adet });
    await basla(x.e, x.lot.id);
    await say(x.e, adet, x.lot.id);
    await bitir(x.e);
    await tasi(x, x.lot, adet, x.ist[0]!, x.ist[1]!, x.statu(10));
    await basla(x.e, x.lot.id);
    const h = await hatali(x.e, g.hataliAdet ?? 2, x.lot);
    if (g.eski) await eskiKayitYap(x, h);
    if (g.biten) await isiBitir(x.e);
    return { x, lot: h.lot, hLot: h.hLot!, kayit: h.kayit, parti: (await partisi(h.lot.id, x.hm))!, hParti: await partisi(h.hLot!.id, x.hm), statu: x.statu(10) };
  }
  // Parça istasyonda dururken bitmiş iş: artan.
  const isiBitir = (e: number): Promise<void> => o().sahip.tx(async (db) => {
    await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await db.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = adet WHERE id = $1", [e]);
    await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  });
  const depo = (): Promise<number> => ekle("SELECT id FROM stok_konum WHERE kod = 'ORN-HZR'");
  let sevkiyatKonumu: number | undefined;
  const sevkiyat = async (): Promise<number> => (sevkiyatKonumu ??= await ekle("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-SVK', 'ORN sevkiyat', 'sevkiyat' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"));
  // Kuraldan önce depoya (ya da başka yere) verilmiş parça.
  const oncedenVer = async (k: Pick<HataliArtan, 'x' | 'parti' | 'statu'>, miktar: string, hedefKonumId: number, konumId = k.x.ist[1]!.konum): Promise<void> => {
    await o().vt.tx((db) => lotaDevret(db, kisiler.get('yonetici')!, {
      malzemeId: k.x.hm, konumId, hedefKonumId, kaynakParti: k.parti, hedefParti: k.parti, miktar, uretimEmriId: k.x.e, aciklama: 'ORN önceden', statuId: k.statu, kalite: 'serbest',
    }));
  };
  const gonder = (kim: string, k: HataliArtan, miktar: string, g: { kaynak?: object; hedef: object; ek?: object; parti?: number | null; kalite?: string }): Cevap => istek(kim, 'POST', '/stok/teslimler/gonder', {
    malzemeId: k.x.hm, miktar, partiId: g.parti ?? k.parti, statuId: k.statu, kaynak: g.kaynak ?? { istasyonId: k.x.ist[1]!.id }, hedef: g.hedef, kaynakKimligi: randomUUID(),
    ...(g.kalite === undefined ? {} : { kaliteDurumu: g.kalite }), ...g.ek,
  });
  const cikis = (neden: string) => (k: HataliArtan, miktar: string): Cevap =>
    istek('yonetici', 'POST', '/stok/cikis', { malzemeId: k.x.hm, konumId: k.x.ist[1]!.konum, partiId: k.parti, miktar, cikisNedeni: neden, aciklama: 'ORN' });
  const YOLLAR: Yol[] = [
    { ad: 'emirsiz geri verme', eylem: 'gönderilir', iste: async (k, m) => gonder('operator', k, m, { hedef: { konumId: await depo() } }) },
    { ad: 'emirli geri verme', eylem: 'gönderilir', iste: async (k, m) => gonder('operator', k, m, { hedef: { konumId: await depo() }, ek: { uretimEmriId: k.x.e } }) },
    { ad: 'sonraki istasyona', eylem: 'gönderilir', iste: async (k, m) => gonder('operator', k, m, { hedef: { istasyonId: k.x.ist[2]!.id }, ek: { uretimEmriId: k.x.e } }) },
    { ad: 'sevkiyat alanına bırakma', eylem: 'gönderilir', iste: async (k, m) => gonder('operator', k, m, { hedef: { konumId: await sevkiyat() }, ek: { uretimEmriId: k.x.e, birak: true } }) },
    { ad: 'depo rafa koysun', eylem: 'gönderilir', iste: async (k, m) => gonder('operator', k, m, { hedef: { konumId: await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'") }, ek: { uretimEmriId: k.x.e, birak: true } }) },
    { ad: 'lot kartıyla sonraki istasyona', eylem: 'gönderilir', iste: async (k, m) => gonder('operator', k, m, { hedef: { istasyonId: k.x.ist[2]!.id }, ek: { partiId: undefined, refakatPartisiId: k.lot.id } }) },
    { ad: 'kartla alma', eylem: 'alınır', iste: (k, m) => istek('operator', 'POST', `/stok/refakat-partileri/${k.lot.id}/serbest-al`, { konumId: k.x.ist[1]!.konum, partiId: k.parti, statuId: k.statu, miktar: m, istasyonId: k.x.ist[2]!.id, kaynakKimligi: randomUUID() }) },
    { ad: 'önceki istasyonun sepetinden çekme', halsiz: true, eylem: 'çekilir', iste: (k, m) => istek('operator', 'POST', '/stok/teslim-kutusu/sepet/cek', { malzemeId: k.x.hm, partiId: k.parti, statuId: k.statu, miktar: m, uretimEmriId: k.x.e, kaynakIstasyonId: k.x.ist[1]!.id, istasyonId: k.x.ist[2]!.id, kaynakKimligi: randomUUID() }) },
    { ad: 'lot bölme', eylem: 'bölünür', iste: (k, m) => istek('depo', 'POST', `/stok/uretim-lotlari/${k.lot.id}/bol`, { miktar: m }) },
    { ad: 'transfer', halsiz: true, eylem: 'taşınır', iste: async (k, m) => istek('yonetici', 'POST', '/stok/tasima', { malzemeId: k.x.hm, kaynakKonumId: k.x.ist[1]!.konum, partiId: k.parti, hedefKonumId: await depo(), miktar: m, aciklama: null }) },
    ...['sevk', 'fire', 'numune', 'diger'].map((n): Yol => ({ ad: `elle çıkış: ${n}`, halsiz: true, eylem: 'çıkarılır', iste: cikis(n) })),
  ];
  return { YOLLAR, artanKur, depo, gonder, isiBitir, oncedenVer, partisi };
}
