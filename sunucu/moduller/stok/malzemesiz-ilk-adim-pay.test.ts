import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { malzemesizIlkAdimOrtami, ONCULLU, ROTALAR, type Is } from './malzemesiz-ilk-adim-ortak.test.ts';
import { elleVerilenleriOku } from './servis/uretim-hazirligi.ts';

// Elle verilen malzemenin payı: önünde malzemesiz operasyon olan iş, eşiyle aynı payları geçirir ve aynı miktarı geri verdirir.
describe('stok: önünde malzemesiz operasyon olan işte elle verilenin payı (gerçek PostgreSQL)', { timeout: 400_000 }, () => {
  const t = malzemesizIlkAdimOrtami('stok_malzemesiz_ilk_adim_pay');
  const { sayAdim, oplar } = t;
  const emirIslemi = async (id: number, uc: string): Promise<void> => {
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(id)}/${uc}`, { surum: await t.surum(id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const okunan = (x: Is): Promise<unknown> => t.o().vt.okumaTx(async (db) => {
    const l = await elleVerilenleriOku(db, [x.id]);
    return JSON.stringify([l.girdi(x.id, x.ham), l.tasinan(x.id, x.ham, null)], (_ad, v: unknown) => (typeof v === 'bigint' ? Number(v) : v));
  });
  const bekleyen = async (id: number): Promise<number> =>
    (await t.o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [id]))!.n;

  for (const rota of [...ROTALAR, ONCULLU]) {
    const giren = rota.adimlar.find((a) => a.ham !== undefined)!.op, ilk = oplar(rota)[0]!, sonda = giren === 30;
    const ac = async (es: boolean, elle: string | undefined, stok = '45'): Promise<{ x: Is; h: number | null }> => {
      const x = await t.isAc(rota, stok, es);
      return { x, h: elle === undefined ? null : await t.verildi(x, elle) };
    };
    const onundekiler = async (x: Is, hurdaOp?: number): Promise<void> => {
      for (const p of oplar(rota).filter((q) => q < giren)) await sayAdim(x, p, [hurdaOp !== undefined && p >= hurdaOp ? 7 : 9], p === hurdaOp ? 2 : 0);
    };
    const esit = async (f: (es: boolean) => Promise<unknown>): Promise<void> => { const beklenen = await f(true); assert.deepEqual(await f(false), beklenen); };

    test(`${rota.ad}: öndeki operasyonda hurda, hemen partilere dağıtılır; partiler yalnız kendi ihtiyacını alır`, async () => {
      const { x } = await ac(false, '45');
      await sayAdim(x, ilk, [7], 2);
      const paylar: number[] = [];
      for (const e of [x.id, ...await t.dagit(x.id, [4, 3])]) paylar.push(await t.pay(e, x.ham));
      assert.deepEqual(paylar, [-35, 20, 15]);
    });
    test(`${rota.ad}: malzeme operasyonunda hurda, sonra hatalı ayrılır; 30 kg elle`, () => esit(async (es) => {
      const { x } = await ac(es, '30');
      await onundekiler(x);
      await t.basla(x.id);
      await t.sayimYaz(x.id, 2);
      await t.sayimYaz(x.id, 2, 'hurda');
      const h = await t.hatali(x.id, 4);
      await t.bitir(x.id);
      const ayrilinca = [await t.pay(h.kol, x.ham), await t.durum(x)];
      await t.karar(h, 'kabul');
      if (h.kolAcildi) await t.kalaniSay(h.kol, 4);
      await t.kalaniSay(x.id, 7);
      return [ayrilinca, await t.pay(h.kol, x.ham), await t.durum(x)];
    }));
    if (sonda) continue;
    test(`${rota.ad}: malzemenin girdiği operasyondan ayrılan kol önce stoktakini alır`, () => esit(async (es) => {
      const { x } = await ac(es, '10');
      await onundekiler(x);
      const sira = (await t.o().sahip.sorgu<{ op: number }>('SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [x.id])).findIndex((a) => a.op === giren) + 1;
      return t.pay(await t.kolAyir(x.id, sira, 5), x.ham);
    }));
    // İşin kalanı ilerleyince malzemenin operasyonu kola sonradan gelir; payı bölmede geçmiştir, fazlası ana işte kalır.
    test(`${rota.ad}: iki ayrı hatalı, ihtiyaçtan 15 kg fazla elle verilmiş`, () => esit(async (es) => {
      const { x } = await ac(es, '60', '60');
      const a = await t.hataliylaKolsuz(x.id, 2), b = await t.hatali(x.id, 1), c = await t.hatali(x.id, 6);
      await t.karar(b, 'hurda');
      await t.karar(c, 'kabul');
      await t.kalaniSay(x.id, 6);
      return [await t.pay(a.kol, x.ham), await t.pay(c.kol, x.ham)];
    }));
    test(`${rota.ad}: hepsi hatalı, tekrar sayıldıktan sonra partilere dağıtılır`, () => esit(async (es) => {
      const { x } = await ac(es, '45');
      await onundekiler(x);
      await t.karar(await t.hataliylaKolsuz(x.id), 'rework');
      while (await bekleyen(x.id) > oplar(rota).filter((q) => q > giren).length) await t.say(x.id, 9);
      for (const [i, p] of (await t.dagit(x.id, [5, 4])).entries()) await t.kalaniSay(p, i === 0 ? 5 : 4);
      return t.durum(x);
    }));
    for (const elle of ['45', '30']) for (const [yer, op] of [['öndeki operasyonda', ilk], ['malzeme operasyonunda', giren]] as const) {
      test(`${rota.ad}: ${yer} hurda, ${elle} kg elle; sayılan aynı okunur, dağıtılıp partisi iptal olunca aynı miktar geri alınır`, () => esit(async (es) => {
        const { x, h } = await ac(es, elle), hurdaOp = es ? giren : op;
        await onundekiler(x, hurdaOp);
        await sayAdim(x, giren, [7], hurdaOp === giren ? 2 : 0);
        const geriAl = async (): Promise<unknown> => { const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {}); return [c.durum, c.govde.mesaj]; };
        const sonuc = [await okunan(x), await geriAl()];
        const [parti] = await t.dagit(x.id, [4, 3]);
        sonuc.push(await okunan(x));
        await emirIslemi(parti!, 'iptal');
        return [...sonuc, await geriAl()];
      }));
    }
  }
});
