import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import { kopmalariOku } from '../../../ekran-testleri/benzetim/denetci/lot-kopmalari.ts';
import { URUN_GIRISI } from '../../../ekran-testleri/benzetim/denetci/kurallar/k24-urun-girisi.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { lotSayaclariniHesapla, type LotSayaciSonucu } from './lot-sayaclari.ts';

// 5522 sayaçlarının (lot-sayaclari*.test.ts) ortak kurulumu: üretim lotu akışı açıktır, hammadde depodan lotuyla verilir. Veriler uydurmadır.
export const DUZ: DalAdimi[] = [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }];
const ONCULLU: DalAdimi[] = [{ op: 10, ham: '5', oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }];
// Sıfır olmayan sayılar; iş ve hareket numaraları dışarıda.
export const ozet = (s: LotSayaciSonucu): Record<string, unknown> => {
  const { bakilan: _b, gun: _g, biten: _t, ...sayaclar } = s;
  return Object.fromEntries(Object.entries(sayaclar).flatMap(([ad, x]) => {
    if (x === null || x.sayi === 0) return [];
    const { isler: _i, ...ek } = x;
    return [[ad, Object.fromEntries(Object.entries(ek).filter(([, v]) => v !== 0 && v !== false && v !== null && !(Array.isArray(v) && v.length === 0)))]];
  }));
};
export function lotSayaciOrtami(ad: string) {
  const t = hataliElleOrtami(ad), { o, istek } = t;
  let depo = 0;
  before(async () => {
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO NOTHING`);
    depo = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'LS-DEPO', 'Deneme depo', 'depo_zemini' FROM stok_depo RETURNING id"))!.id;
  });
  const tamam = async <T>(...g: Parameters<typeof istek>): Promise<T> => { const c = await istek<T>(...g); assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  // Depodan işe verilir, operatör alır; parti verilirse üretim lotu verişte doğar.
  const ver = async (x: Dizi, partiId: number | null, miktar = '45'): Promise<void> => {
    const { teslim } = await tamam<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.ham, miktar, statuId: null, partiId, kaynak: { konumId: depo }, hedef: { istasyonId: t.istasyon() }, uretimEmriId: x.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    await tamam('operator', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: miktar });
  };
  const lotluIs = async (adimlar = DUZ): Promise<Dizi> => {
    const x = await t.kur({ adimlar, stok: '0' });
    await tamam('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: x.ham, miktar: '45', konumId: depo }] });
    await ver(x, (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [x.ham]))!.id);
    return x;
  };
  const lotsuzIs = async (): Promise<Dizi> => {
    const x = await t.kur({ adimlar: DUZ, stok: '0' });
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 45, now())", [x.ham, depo]);
    await ver(x, null);
    return x;
  };
  // Deneme turlarının denetçisi aynı kaydı kendi sorgusuyla sayar; ikisi her durumda aynı sayıyı verir.
  const hesapla = async (...idler: number[]): Promise<LotSayaciSonucu> => {
    const s = await o().vt.okumaTx((db) => lotSayaclariniHesapla(db, idler));
    const { is, sayilar } = await o().vt.okumaTx((db) => kopmalariOku(db, { yalniz: idler }));
    // Canlı hesap izin son 30 gününe bakar, denetçi hepsine.
    const eskiIz = (await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM denetim_kaydi WHERE yol = '/stok/uretim-lotlari/sayim-lotu' AND zaman < now() - interval '30 days' AND (govde->>'uretimEmriId')::int = ANY($1::int[])", [idler]))!.n;
    assert.deepEqual({ is, ...sayilar, lotSecilen: sayilar.lotSecilen - eskiIz }, {
      is: s.bakilan, lotsuz: s.lotsuz.sayi, eksi: s.eksi.sayi, yanYana: s.yanYana.sayi, ustLot: s.ustLot.sayi, lotSecilen: s.lotSecilen.sayi, lotsuzKarar: s.lotsuzKarar.sayi, tutansiz: s.tutansiz.sayi,
    });
    if (s.biten > 0 && s.hesaplanamayan.sayi === 0) {
      const nolar = new Set((await o().sahip.sorgu<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = ANY($1::int[])', [idler])).map((e) => e.no));
      const l = (await o().vt.okumaTx((db) => db.sorgu<{ emir: string; saglam: number; giren: string; disarida: boolean }>(URUN_GIRISI))).filter((x) => nolar.has(x.emir) && !x.disarida);
      const say = (uyar: (fark: number) => boolean): number => l.filter((x) => uyar(Number(x.giren) - x.saglam)).length;
      assert.deepEqual([say((f) => f < 0), say((f) => f > 0)], [s.tutmayan.eksik, s.tutmayan.fazla]);
    }
    return s;
  };
  return { ...t, lotluIs, lotsuzIs, hesapla, sayaclar: async (...idler: number[]) => ozet(await hesapla(...idler)) };
}

// Hesabın bağımsız sağlaması: ailenin lotsuz hareketi, ürün kartındaki stok ve son operasyonun sayımı doğrudan tablodan.
const SAGLAMA = `WITH RECURSIVE a AS (SELECT $1::int AS id UNION SELECT e.id FROM uretim_emri e JOIN a ON e.ust_emir_id = a.id)
  SELECT (SELECT count(*) FROM stok_hareketi h JOIN a ON a.id = h.uretim_emri_id WHERE h.parti_id IS NULL AND h.tur <> 'geri_alma' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id))::int AS lotsuz,
         (SELECT COALESCE(sum(b.miktar), 0) FROM stok_bakiye b WHERE b.malzeme_id = u.malzeme_no)::int AS urun,
         (SELECT COALESCE(sum(b.miktar), 0) FROM stok_bakiye b WHERE b.malzeme_id = u.malzeme_no AND b.kalite_durumu = 'sartli')::int AS sartli,
         (SELECT COALESCE(sum(s.adet), 0) FROM uretim_sayimi s JOIN uretim_emirleri_is_emri i ON i.id = s.is_emri_id JOIN a ON a.id = i.uretim_emri_id WHERE i.op_no = 30 AND s.tur <> 'hurda')::int AS son,
         (SELECT bool_and(e.durum IN ('bitti', 'iptal')) FROM a JOIN uretim_emri e ON e.id = a.id) AS bitti
    FROM uretim_emri u WHERE u.id = $1`;
// 5473'ün on bir durumu: iki kanalda (ret: yetmeyen parça sayımı durdurur; terminal: eksiye yazılır). Lotun kaybolduğu dizilerde sayılar sağlamayla karşılaştırılır:
// o hatalar düzeldikçe dizi temizlenir, deneme değişmez.
export function durumDenemeleri(ad: string, vt: string, oncullu: boolean): void {
  describe(ad, () => {
    const t = lotSayaciOrtami(vt);
    type Dene = (g: () => Promise<unknown>) => Promise<void>;
    const dene = (is: string, kanal: 'ret' | 'terminal', temiz: boolean, f: (x: Dizi, y: Dene) => Promise<void>): void => {
      test(`${is}, ${kanal}`, async () => {
        const x = await t.lotluIs(oncullu ? ONCULLU : DUZ);
        t.kanalSec(kanal);
        try { await f(x, async (g) => { try { await g(); } catch (h) { if (temiz) throw h; } }); } finally { t.kanalSec('ret'); t.uyarilar.splice(0); }
        const s = await t.hesapla(x.id), b = (await t.o().sahip.tek<{ lotsuz: number; urun: number; sartli: number; son: number; bitti: boolean }>(SAGLAMA, [x.id]))!;
        assert.equal(s.bakilan, 1);
        if (temiz) { assert.deepEqual(ozet(s), {}); assert.deepEqual([b.bitti, b.urun], [true, 9]); return; }
        assert.deepEqual([s.lotsuz.sayi, s.lotsuz.is], [b.lotsuz, b.lotsuz > 0 ? 1 : 0]);
        assert.deepEqual([s.biten, s.tutmayan.fazla, s.tutmayan.eksik], b.bitti ? [1, b.urun > b.son ? 1 : 0, b.urun < b.son ? 1 : 0] : [0, 0, 0]);
        assert.deepEqual([s.hesaplanamayan.sayi, s.kalan.sayi, s.lotsuzKarar.sayi], [0, 0, 0]);
        const sartli = is.includes('şartlı') && b.bitti;
        assert.deepEqual([s.tutmayan.sartliEksik, s.belirsiz.sartliFazla], sartli ? [b.sartli < 2 ? 1 : 0, b.sartli > 2 ? 1 : 0] : [0, 0]);
      });
    };
    for (const kanal of ['ret', 'terminal'] as const) {
      dene('temiz iş', kanal, true, async (x, y) => { await y(() => t.kalaniSay(x.id, 9)); });
      dene('bölünen iş', kanal, false, async (x, y) => { let k = 0; await y(async () => { k = await t.kolAyir(x.id, 1, 4); }); await y(() => t.kalaniSay(k, 4)); for (const [op, n] of [[10, 5], [20, 5], [30, 9]] as const) await y(() => t.say(x.id, n, 0, op)); });
      dene('ilk operasyondan önce dağıtılan iş', kanal, false, async (x, y) => { const l = await t.dagit(x.id, [5, 4]); await y(() => t.kalaniSay(l[0]!, 5)); await y(() => t.kalaniSay(l[1]!, 4)); });
      dene('ilk operasyondan sonra dağıtılan iş', kanal, false, async (x, y) => { await t.say(x.id, 9, 0, 10); const l = await t.dagit(x.id, [5, 4]); await y(() => t.kalaniSay(l[0]!, 5)); await y(() => t.kalaniSay(l[1]!, 4)); });
      for (const [k, adi] of [['kabul', 'kabul'], ['sartli_kabul', 'şartlı kabul']] as const) {
        dene(`geç ${adi}`, kanal, false, async (x, y) => { const [a] = await t.hataliylaBitir(x.id, 7, 2); await y(() => t.kalaniSay(x.id, 7)); await y(() => t.karar(a!, k)); await y(() => t.kalaniSay(a!.kol, 2)); });
        dene(`zamanında ${adi}`, kanal, k === 'kabul', async (x, y) => { const [a] = await t.hataliylaBitir(x.id, 7, 2); await y(() => t.karar(a!, k)); await y(() => t.kalaniSay(a!.kol, 2)); await y(() => t.kalaniSay(x.id, 9)); });
      }
      dene('iç içe geç kabul', kanal, false, async (x, y) => {
        const [a] = await t.hataliylaBitir(x.id, 7, 2);
        await t.say(x.id, 7, 0, 20);
        await y(() => t.karar(a!, 'kabul'));
        await y(async () => { await t.basla(a!.kol, 20); const b = await t.hatali(a!.kol, 1); await t.bitir(a!.kol); await y(() => t.kalaniSay(x.id, 8)); await t.karar(b, 'kabul'); await t.kalaniSay(b.kol, 1); });
      });
      dene('dağıtılmış işte karar', kanal, false, async (x, y) => { await t.say(x.id, 9, 0, 10); const l = await t.dagit(x.id, [5, 4]); await y(async () => { const [h] = await t.hataliylaBitir(l[0]!, 4, 1); await t.karar(h!, 'kabul'); }); });
      dene('sonraki operasyon önce sayılan iş', kanal, false, async (x, y) => { for (const op of [20, 10, 30]) await y(() => t.say(x.id, 9, 0, op)); });
    }
  });
}
