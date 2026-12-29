import assert from 'node:assert/strict';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5480 dosyalarının ortağı: hiçbir operasyonunda malzeme yazılı olmayan, 9 adetlik iş. describe içinde bir kez çağrılır.
export const UC_OP = [{ op: 10 }, { op: 20 }, { op: 30 }];
export function malzemesizOrtami(ad: string) {
  const t = fasonOrtami(ad);
  const { o, istek } = t;
  const siparisler = new Map<number, number>();
  const siparisi = async (x: FasonIsi): Promise<number> => {
    const no = siparisler.get(x.isEmriId) ?? await t.hizmetSiparisi(x.firma);
    siparisler.set(x.isEmriId, no);
    return no;
  };
  const kur = (g: Parameters<typeof t.isKur>[0] = {}): Promise<FasonIsi> => t.isKur({ fasonOp: 20, stok: '0', adimlar: UC_OP, ...g });
  const urunNo = async (x: FasonIsi): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [x.k.id]))!.m;
  const donusDene = async (x: FasonIsi, adet: number, ek: { hasarAdet?: number; tasinmamisOnayi?: number } = {}) => await t.donus(x, adet, {
    siparisSatirId: await siparisi(x), malzemeId: await urunNo(x), fasonIsi: { isEmriId: x.isEmriId, ...ek },
  }) as { durum: number; govde: { mesaj?: string; belge?: { id: number } } };
  const don = async (x: FasonIsi, adet: number, ek: { hasarAdet?: number; tasinmamisOnayi?: number } = {}): Promise<number> => {
    const c = await donusDene(x, adet, ek);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.belge!.id;
  };
  // OP 20 ve OP 30 arka arkaya fason; aynı firmada ya da iki ayrı firmada.
  const ikiFason = async (ayniFirma: boolean): Promise<FasonIsi & { sonFirma: number }> => {
    const sonFirma = await t.fasonFirmasi();
    const x = await kur({ sonFason: sonFirma });
    if (ayniFirma) await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2 WHERE id = $1', [x.isEmriId, sonFirma]);
    return { ...x, firma: ayniFirma ? sonFirma : x.firma, sonFirma };
  };
  // Aynı işin başka fason operasyonu.
  const adimda = async (x: FasonIsi, opNo: number, firma = x.firma): Promise<FasonIsi> => ({ ...x, firma, isEmriId: await t.adimi(x.k.id, opNo) });
  const urunler = async (x: FasonIsi): Promise<[string, string, number][]> => (await o().sahip.sorgu<{ k: string; q: string; m: number }>(
    'SELECT k.kod AS k, b.kalite_durumu AS q, b.miktar::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 ORDER BY 1, 2', [await urunNo(x)])).map((r) => [r.k, r.q, r.m]);
  const urunAdedi = async (x: FasonIsi): Promise<number> => (await urunler(x)).reduce((n, r) => n + r[2], 0);
  const konumNo = async (kod: string): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE kod = $1', [kod]))!.id;
  const girisDene = async (x: FasonIsi, konumId: number, adet: number) => await istek('yonetici', 'POST', '/stok/uretim-girisi', { uretimEmriId: x.k.id, malzemeId: await urunNo(x), miktar: String(adet), konumId }) as { durum: number; govde: { mesaj?: string } };
  const gir = async (x: FasonIsi, konumId: number, adet: number): Promise<void> => {
    const c = await girisDene(x, konumId, adet);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [id]))!.s;
  const durumu = async (x: FasonIsi): Promise<string> => (await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [x.k.id]))!.d;
  const say = (x: FasonIsi, op: number, adet = 9, hurda = 0): Promise<unknown> => t.say(x.k.id, adet, hurda, op);
  return { ...t, kur, urunNo, donusDene, don, siparisi, ikiFason, adimda, urunler, urunAdedi, konumNo, girisDene, gir, surum, durumu, sayOp: say };
}
