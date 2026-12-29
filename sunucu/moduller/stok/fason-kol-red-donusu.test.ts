import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sartliFasonOrtami, type Emir } from './sartli-fason-ortak.test.ts';

// 5389 K10: fasona katılacak parça beklenirken red girdi ve uygunsuzluk. Hesabı değiştiren işlem yazılır, yalnız operasyon açık kalır. Kol, başka
// bir emrin bu emre alt parti yapılmasıyla kurulur.
describe('5389 katılacak parça beklenirken red dönüş ve uygunsuzluk (gerçek PostgreSQL)', () => {
  const { o, istek, uretilen, cevir, firma, firmaKonumu, gonder, donus, yerde, denge } = sartliFasonOrtami('stok_fason_kol_red');
  const x = (n: number): number => n * 2.5;
  let sira = 0;
  const adim = async (e: Emir): Promise<[boolean, number | null]> => {
    const a = (await o().vt.tek<{ d: string; k: number | null }>('SELECT durum AS d, gkk_kabul_adet AS k FROM uretim_emirleri_is_emri WHERE id = $1', [e.op20]))!;
    return [a.d === 'tamam', a.k];
  };
  const karantinada = (e: Emir) => yerde(e, { tur: 'karantina' }, e.parti);
  const giden = async (red: number): Promise<Emir> => {
    const f = await firma();
    const e = await uretilen({ rota: 'girdili', firma: f, lotAdedi: 5, model: 'karantina' }, 5, 0);
    await gonder(e, 5);
    if (red > 0) await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'red', red);
    const kol = await uretilen({ rota: 'girdili', firma: f, lotAdedi: 1, model: 'karantina' }, 1, 0);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = 1, birlesme_op_no = 20 WHERE id = $2', [e.id, kol.id]);
    return e;
  };
  const donusYaz = async (e: Emir, adet: number): Promise<string[]> => {
    const c = await donus(e, adet);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (c.govde as { uyarilar?: string[] }).uyarilar ?? [];
  };
  const karar = (e: Emir, g: object) => istek<{ bekleyenAdet: number; adimKapandi: boolean; acikKaldi: string | null }>('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, g);
  const ncr = async (e: Emir, adet: number) => {
    const kimlik = `orn-5389-${String(sira += 1)}`;
    const lot = (await o().vt.tek<{ no: string }>('SELECT lot_no AS no FROM stok_parti WHERE id = $1', [e.parti]))!.no;
    const govde = { no: kimlik, durum: 'Açık', emir: '', lot, miktar: String(x(adet)) };
    const c = await istek<{ surum: number }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return () => istek<{ uyari?: string | null }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, {
      govde: { ...govde, durum: 'Kapalı', mrb: 'Olduğu gibi kullan' }, surum: c.govde.surum, serbestMiktarlar: [{ partiId: e.parti, miktar: String(x(adet)) }],
    });
  };

  test('K10a: dönenin hepsi red girer; mal kabul yazılır ve operasyonun açık kaldığını söyler', async () => {
    const e = await giden(5);
    const uyarilar = await donusYaz(e, 5);
    assert.ok(uyarilar.some((u) => u.startsWith('Fason adımı açık kaldı: katılacak parça bekleniyor')), JSON.stringify(uyarilar));
    assert.deepEqual([await adim(e), await karantinada(e)], [[false, 0], { red: x(5) }]);
    await denge();
  });
  test('K10b: karar bekleyenin hepsine uygunsuzluk açılır; kayıt yazılır, görev kapanır, operasyon açık kalır', async () => {
    const e = await giden(0);
    await donusYaz(e, 5);
    await ncr(e, 5);
    assert.deepEqual([await adim(e), await karantinada(e)], [[false, 0], { red: x(5) }]);
    const gorev = await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'stok.fason-gkk-bekliyor' AND yapildi IS NULL AND strpos(baslik, (SELECT emir_no FROM uretim_emri WHERE id = $1) || ' · OP') > 0", [e.id]);
    assert.equal(gorev!.n, 0);
    await denge();
  });
  test('K10c: red dönenin uygunsuzluğu "kullan" diye kapanır; serbest kalan kabule eklenir, operasyon açık kalır ve nedeni yazar', async () => {
    const e = await giden(0);
    const kapat = await ncr(e, 2);
    await donusYaz(e, 5);
    const k = await karar(e, { serbest: 3 });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.deepEqual([k.govde.bekleyenAdet, k.govde.adimKapandi, await adim(e)], [0, false, [false, 3]]);
    const c = await kapat();
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.match(c.govde.uyari ?? '', /açık kaldı: katılacak parça bekleniyor/);
    assert.deepEqual([await adim(e), await yerde(e, { tur: 'kabul' }, e.parti)], [[false, 5], { serbest: x(5) }]);
    await denge();
  });
});
