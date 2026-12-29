import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, emirBitir, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5161: işin bir parçası rework'te ya da kararı beklerken kalan parçaların hepsi sonraki adımda hatalı çıkar; iş ilk parçayı bekler, kaybetmez.
// 5164, 5168: dallı işte hatalı kayıt adımları girip çıkınca kolun bölündüğü yer adımıyla kalır; kol kilitlenmez, haksız eksi uyarısı çıkmaz.
type Karar = 'kabul' | 'sartli_kabul' | 'rework' | 'hurda' | 'red';
const DALLI: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [10, 30] }];
const DERIN: DalAdimi[] = [{ op: 100, dal: 'A', oncul: [], ham: '5' }, { op: 200, dal: 'A', oncul: [100] }, { op: 300, dal: 'B', oncul: [], ikinci: '2' }, { op: 500, oncul: [200, 300] }, { op: 600, oncul: [500] }];

describe('5161, 5164 işin bekleyen kolu (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_bekleyen_kol');
  const sorgu = <T>(sql: string, p: unknown[]): Promise<T[]> => t.o().sahip.sorgu(sql, p) as Promise<T[]>;
  const emir = async (id: number) => (await sorgu<{ durum: string; birlesme: number | null; sira: number | null }>('SELECT durum, birlesme_op_no AS birlesme, bolunme_sira AS sira FROM uretim_emri WHERE id = $1', [id]))[0]!;
  const oplar = async (id: number): Promise<number[]> => (await sorgu<{ op: number }>('SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id])).map((x) => x.op);
  // Kolun bölündüğü adım, op numarasıyla.
  const bolunduguOp = async (kol: number): Promise<number | undefined> => (await sorgu<{ op: number }>(
    'SELECT i.op_no AS op FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.ust_emir_id AND i.sira = e.bolunme_sira WHERE e.id = $1', [kol]))[0]?.op;
  const urun = async (id: number): Promise<number> => (await sorgu<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1', [id]))[0]!.m;
  const karar = (h: Ayrilan, k: Karar) => t.karar(h, k as 'hurda');
  const kolBitir = (h: Ayrilan): Promise<void> => t.kalaniSay(h.kol, 1);
  // OP 10'dan ilk hatalı, kalan parçanın hepsi OP 10'da ve OP 20'de hatalı.
  const yolda = async (g: { op20?: Karar; adimlar?: DalAdimi[]; elle?: string } = {}): Promise<{ x: Dizi; ilk: Ayrilan; iki: Ayrilan }> => {
    const x = await t.kur({ adet: 2, stok: '10', ...(g.adimlar === undefined ? {} : { adimlar: g.adimlar }) });
    if (g.elle !== undefined) await t.verildi(x, g.elle);
    const ilk = await t.hataliylaKolsuz(x.id, 1);
    assert.equal(ilk.kolAcildi, true);
    await t.karar(await t.hatali(x.id, 1), 'kabul');
    return { x, ilk, iki: await t.hataliylaKolsuz(x.id, 1) };
  };
  // İşin son adımı ilk parçayı beklemez: parça o adımı da kendi kolunda yapar (5439).
  const sonAdimiBitir = async (x: Dizi, ilk: Ayrilan): Promise<void> => {
    await t.basla(x.id);
    const { uyari } = await t.yolla((db) => emirBitir(db, t.kim('operator'), x.id));
    assert.match(uyari ?? '', /1 parça bitti\. 1 parça kalite kararı bekliyor; gelirse bu adım devam eder\.$/);
    assert.deepEqual([(await emir(ilk.kol)).birlesme, (await oplar(ilk.kol)).at(-1)], [null, 30]);
  };
  const son = async (x: Dizi, urunler: number): Promise<void> => { assert.equal(await urun(x.id), urunler); await t.denkMi(x); };

  for (const kanal of ['ret', 'terminal'] as const) for (const [k, urunler] of [['rework', 2], ['kabul', 2], ['sartli_kabul', 2], ['hurda', 1], ['red', 1]] as const) for (const once of [true, false])
    test(`${kanal}: ilk parça ${k}, ${once ? 'ikincinin kararından önce' : 'son adım sayılmışken'}: ${String(urunler)} ürün`, async () => {
      t.kanalSec(kanal);
      try {
        const { x, ilk, iki } = await yolda();
        assert.equal((await emir(ilk.kol)).birlesme, 30, 'birleşme kalite adımına değil rota adımına kayar');
        if (once) { await karar(ilk, k); await kolBitir(ilk); }
        await t.karar(iki, 'kabul');
        if (!once) {
          await sonAdimiBitir(x, ilk);
          await karar(ilk, k); await kolBitir(ilk);
          assert.equal((await emir(ilk.kol)).durum, 'bitti');
        } else await t.say(x.id, urunler);
        assert.equal((await emir(x.id)).durum, 'bitti');
        assert.equal(await urun(x.id), urunler);
        // Reddedilen parça stokta kalite kaydıyla durur.
        if (k !== 'red') await t.denkMi(x);
      } finally { t.kanalSec('ret'); }
    });

  for (const op20 of ['hurda', 'red', 'rework'] as const) test(`OP 20'deki parça ${op20}: iş ilk parçayla sürer`, async () => {
    const { x, ilk, iki } = await yolda();
    await karar(iki, op20);
    if (op20 === 'rework') { await t.say(x.id, 1); await t.say(x.id, 1); }
    await karar(ilk, 'rework'); await kolBitir(ilk);
    const n = op20 === 'rework' ? 2 : 1;
    await t.say(x.id, n);
    assert.deepEqual([(await emir(x.id)).durum, await urun(x.id)], ['bitti', n]);
    if (op20 !== 'red') await t.denkMi(x);
  });

  test('malzemenin tamamı elle verilmiş', async () => {
    const { x, ilk, iki } = await yolda({ elle: '10' });
    await t.karar(iki, 'kabul');
    await karar(ilk, 'rework'); await kolBitir(ilk);
    await t.say(x.id, 2);
    await son(x, 2);
  });

  test('dört adımlı rota: birleşme her adımda ileri kayar, kol her adımı bir kez yapar', async () => {
    const { x, ilk, iki } = await yolda({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }] });
    await t.karar(iki, 'kabul');
    await t.karar(await t.hataliylaKolsuz(x.id, 1), 'kabul');
    assert.equal((await emir(ilk.kol)).birlesme, 40);
    await karar(ilk, 'rework');
    assert.deepEqual((await oplar(ilk.kol)).filter((op) => op % 10 === 0), [10, 20, 30]);
    await kolBitir(ilk);
    await t.say(x.id, 2);
    await son(x, 2);
  });

  test('arkada rota adımı kalmadıysa kol rotayı kendisi bitirir; iki işten iki ürün çıkar', async () => {
    const { x, ilk, iki } = await yolda({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }] });
    await t.karar(iki, 'kabul');
    await karar(ilk, 'rework'); await kolBitir(ilk);
    assert.deepEqual([(await emir(x.id)).durum, (await emir(ilk.kol)).durum], ['bitti', 'bitti']);
    await son(x, 2);
  });

  // Eski sürümün bıraktığı veri: kolun birleşme yeri işin kalite adımındadır.
  for (const sonra of ['iş', 'kol'] as const) test(`birleşmesi kalite adımında kalmış açık kol: önce ${sonra} ilerler`, async () => {
    const { x, ilk, iki } = await yolda();
    const [kalite] = await sorgu<{ op: number }>("SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur = 'ek' ORDER BY sira DESC LIMIT 1", [x.id]);
    await sorgu('UPDATE uretim_emri SET birlesme_op_no = $2 WHERE id = $1', [ilk.kol, kalite!.op]);
    await t.karar(iki, 'kabul');
    if (sonra === 'iş') await sonAdimiBitir(x, ilk);
    await karar(ilk, 'rework');
    assert.equal((await emir(ilk.kol)).birlesme, sonra === 'iş' ? null : 30, 'karar verilince rota adımına alınır; son adım bittiyse kendisi yapar');
    await kolBitir(ilk);
    if (sonra === 'kol') await t.say(x.id, 2);
    await son(x, 2);
  });

  const adimBasla = async (e: number, op: number): Promise<void> => {
    await t.makineVer(e);
    const [a] = await sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), e, undefined, undefined, a!.id));
  };
  // A'nın hepsi hatalı, B'de biri hatalı; A kabul edilince A'nın üç ek adımı kalkar.
  for (const [ad, eski, elle] of [['', false, undefined], ['malzemesi elle verilmiş, ', false, '10'], ['bölünme sırası kaymış veride, ', true, undefined]] as const)
    test(`dallı iş, ${ad}A'nın hepsi kabul edilir: B'nin kolu başlar, iş biter`, async () => {
      const x = await t.kur({ adet: 2, stok: '10', adimlar: DALLI });
      if (elle !== undefined) await t.verildi(x, elle);
      const a = await t.hataliylaKolsuz(x.id, 2);
      await adimBasla(x.id, 30);
      const b = await t.hatali(x.id, 1);
      assert.equal(await bolunduguOp(b.kol), 30);
      const once = (await emir(b.kol)).sira;
      await karar(a, 'kabul');
      assert.equal(await bolunduguOp(b.kol), 30, 'ek adımlar kalkınca bölünme yeri adımıyla kalır');
      assert.notEqual((await emir(b.kol)).sira, once);
      if (eski) await sorgu('UPDATE uretim_emri SET bolunme_sira = $2 WHERE id = $1', [b.kol, once]);
      await karar(b, 'rework');
      await kolBitir(b);
      await t.sayimYaz(x.id, 1);
      await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.id, 'onay'));
      await t.bitir(x.id);
      await t.say(x.id, 2);
      await son(x, 2);
      assert.equal(await t.toplam(x.ikinci), 18 - 4);
    });

  test('dallı iş, birleşmeden sonra adım var: işin sonunda haksız eksi bakiye uyarısı çıkmaz', async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: DERIN });
    const a = await t.hataliylaKolsuz(x.id, 4);
    await adimBasla(x.id, 300);
    const b = await t.hatali(x.id, 2);
    await karar(a, 'kabul');
    await karar(b, 'kabul');
    await t.sayimYaz(x.id, 1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.id, 'onay'));
    await t.sayimYaz(x.id, 1);
    await t.bitir(x.id);
    await t.say(x.id, 4, 0, 200);
    await t.say(x.id, 4);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 3);
    assert.equal((await t.yolla((db) => emirBitir(db, t.kim('operator'), x.id))).uyari, null);
    await son(x, 4);
  });

  test('dallı işte dal başından ayrılan kol öteki dalı beklemez; aynı daldaki öncülünü bekler', async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: DERIN });
    const b = await t.kolAyir(x.id, 3, 2, 500), a = await t.kolAyir(x.id, 2, 1, 500);
    await adimBasla(b, 300);
    await assert.rejects(adimBasla(a, 200), /bölündüğü adımdan önceki adım bitmeden/);
    await t.say(x.id, 4, 0, 100);
    await adimBasla(a, 200);
    assert.deepEqual(t.uyarilar, []);
  });

  test('önceki adımın kalitesi açıkken iş bölünmez; rework\'ü açıkken kol başlamaz, tekrarı bitince başlar', async () => {
    const x = await t.kur({ adet: 3, stok: '15' });
    const kok = await t.hataliylaKolsuz(x.id, 3);
    assert.equal(kok.kolAcildi, false);
    const ayir = async () => t.kolAyir(x.id, (await oplar(x.id)).indexOf(20) + 1, 1);
    await assert.rejects(ayir, /3 parça kalite kararı bekliyor; iş karardan önce bölünmez/);
    await karar(kok, 'rework');
    const kol = await ayir();
    await assert.rejects(t.basla(kol), /bölündüğü adımdan önceki adım bitmeden/);
    await t.say(x.id, 3); await t.say(x.id, 3);
    await t.say(kol, 1); await t.say(x.id, 2);
    await t.say(x.id, 3);
    await son(x, 3);
  });

  test('ek adım konunca ve çıkarılınca bütün kolların bölünme yeri kendi adımında kalır', async () => {
    const x = await t.kur({ adet: 9, adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }] });
    const acik = await t.kolAyir(x.id, 2, 2), iptal = await t.kolAyir(x.id, 3, 1, 40);
    await sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [iptal]);
    await t.say(x.id, 8);
    const a = await t.hataliylaKolsuz(x.id, 1);
    const kok = await t.hatali(x.id, 5);
    assert.deepEqual([a.kolAcildi, kok.kolAcildi], [true, false]);
    assert.deepEqual([await bolunduguOp(a.kol), await bolunduguOp(acik), await bolunduguOp(iptal)], [20, 20, 30]);
    await karar(kok, 'hurda');
    assert.deepEqual([await bolunduguOp(a.kol), await bolunduguOp(acik), await bolunduguOp(iptal)], [20, 20, 30]);
  });

  test('iş sonraki adıma geçtiyse ilk hatalı kayıt iptal edilemez; iş yine iki ürünle biter', async () => {
    const { x, ilk, iki } = await yolda();
    const c = await t.istek<{ mesaj?: string }>('operator', 'POST', `/uretim-emirleri/${x.id}/hatali-kayitlari/${ilk.kayit}/iptal`, {});
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    await t.karar(iki, 'kabul');
    await karar(ilk, 'rework'); await kolBitir(ilk);
    await t.say(x.id, 2);
    await son(x, 2);
  });

  test('işe adım girip çıkınca katılmış kol, açık kol ve koldan ayrılan hatalı parça bölündüğü adımda kalır', async () => {
    const x = await t.kur({ adet: 12, stok: '60' });
    const katilan = await t.kolAyir(x.id, 1, 1, 20), kol = await t.kolAyir(x.id, 1, 4);
    await t.say(katilan, 1);
    const kardes = await t.hataliylaKolsuz(kol, 1);
    await t.say(x.id, 7);
    const kollar = [katilan, kol, kardes.kol];
    const once = await Promise.all(kollar.map(bolunduguOp));
    const kok = await t.hataliylaKolsuz(x.id, 8);
    assert.equal(kok.kolAcildi, false);
    assert.deepEqual(await Promise.all(kollar.map(bolunduguOp)), once);
    await karar(kok, 'kabul');
    assert.deepEqual(await Promise.all(kollar.map(bolunduguOp)), once);
    await karar(kardes, 'rework'); await t.kalaniSay(kardes.kol, 1);
    await t.sayimYaz(kol, 1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), kol, 'onay'));
    await t.sayimYaz(kol, 2);
    await t.bitir(kol);
    await t.say(kol, 4);
    await t.say(x.id, 12);
    await son(x, 12);
  });

  test('işe adım girerken kolda sayım: ikisi de yazılır, kolun sürümü artmaz', async () => {
    const x = await t.kur({ adet: 6, stok: '30' });
    const ilk = await t.hataliylaKolsuz(x.id, 2);
    await karar(ilk, 'rework');
    await t.makineVer(ilk.kol);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), ilk.kol));
    const surum = async (): Promise<number> => (await sorgu<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [ilk.kol]))[0]!.surum;
    const once = await surum();
    const [kok] = await Promise.all([t.hatali(x.id, 4), t.sayimYaz(ilk.kol, 1)]);
    assert.equal(kok.kolAcildi, false);
    await Promise.all([karar(kok, 'kabul'), t.sayimYaz(ilk.kol, 1)]);
    // Kolun kendi birleşmesi bir kez kaydı; sıra taşıması sürümü artırmaz.
    assert.equal(await surum() - once <= 1, true);
    await t.bitir(ilk.kol); await kolBitir(ilk);
  });
});
