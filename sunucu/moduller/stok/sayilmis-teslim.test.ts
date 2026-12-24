// 5007: sayılmış parçanın teslimi ve eksiyi kapatan hareket, sayım düşmeden geri alınmaz ve düzeltilmez. Rota: OP 10 torna, OP 20 ve OP 30 freze.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';
import type { Emir, Teslim } from './karar-eksisi-ortak.test.ts';

describe('stok: sayılmış parçanın teslimi geri alınmaz (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { yer, alindi, ayir, basla, bitir, denge, dus, emirAc, gonder, istek, karar, kolAyir, o, ofis, op10, say, statu, yeniFreze } = ayrilanParcaOrtami('stok_sayilmis_teslim');
  beforeEach(yeniFreze);

  type Ret = { mesaj?: string };
  const geri = (id: number, g: object = {}, kim = 'yonetici') => istek<Ret>(kim, 'POST', `/stok/hareketler/${String(id)}/geri-al`, { eksiOnay: true, ...g });
  const topluca = (idler: number[]) => istek<Ret>('yonetici', 'POST', '/stok/hareketler/geri-al', { hareketIdler: idler, eksiOnay: true });
  const akistan = (id: number, g: object) => istek<Ret>('yonetici', 'POST', `/stok/hareketler/${String(id)}/akis-duzelt`, { neden: 'ORN düzeltme', eksiOnay: true, ...g });
  const tasimasi = async (t: Teslim) => (await o().vt.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_teslim WHERE id = $1', [t.id]))!.id;
  const kapananlar = async (tur = "('transfer', 'cikis')") => (await o().vt.sorgu<{ id: number }>(
    `SELECT id::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND tur IN ${tur} AND aciklama LIKE '%eksiyi kapattı%' ORDER BY id`, [yer.hm])).map((x) => x.id);
  const satirlar = () => o().vt.sorgu<{ konum: number; op: number | null; lot: boolean; m: number }>(
    `SELECT konum_id AS konum, statu_id AS op, parti_id IS NOT NULL AS lot, miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 AND statu_id IS NOT NULL ORDER BY 1, 2, 3`, [yer.hm]);
  const sayi = async () => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [yer.hm]))!.n;
  // Ret bütündür: hareket, bakiye ve ayrılan aynı kalır.
  const redde = async (c: () => Promise<{ durum: number; govde: Ret }>, ...iletiler: RegExp[]): Promise<string> => {
    const once = [await satirlar(), await denge(), await sayi()];
    const r = await c();
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    for (const i of iletiler) assert.match(r.govde.mesaj ?? '', i);
    assert.deepEqual([await satirlar(), await denge(), await sayi()], once);
    return r.govde.mesaj ?? '';
  };
  const olur = async (c: Promise<{ durum: number; govde: Ret }>): Promise<void> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); };
  // once: parça alınmadan sayılır, teslim eksiyi kapatır. sonra: önce alınır, sonra sayılır.
  const sayilan = async (ne: 'once' | 'sonra', g: { gelen?: number; sayi?: number } = {}): Promise<{ e: Emir; t: Teslim; h: number; no: string }> => {
    const gelen = g.gelen ?? 3;
    const e = await emirAc(gelen);
    await op10(e, gelen);
    const t = await gonder(e, gelen);
    if (ne === 'sonra') await alindi(t, gelen);
    await basla(e.id);
    await say(e.id, g.sayi ?? gelen);
    if (ne === 'once') await alindi(t, gelen);
    return { e, t, h: await tasimasi(t), no: (await o().vt.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [e.id]))!.n };
  };
  const onceki = (e: Emir, m: number) => ({ konum: e.ist.konum, op: statu.get(10)!, lot: true, m });

  test('K1, K2, K5, K6: eksiyi kapatan iki hareketten hiçbiri tek tek, topluca ya da akıştan geri alınmaz ve düzeltilmez', async () => {
    const { h } = await sayilan('once');
    const iki = await kapananlar();
    assert.equal(iki.length, 2);
    for (const id of iki) {
      await redde(() => geri(id), /eksi kapatma yazdı, geri alınmaz ve düzeltilmez/, /OP 20 sayımı yanlışsa: Önce sayımı düşürün/, /sonra teslimi geri alın\.$/);
      await redde(() => geri(id, { eksiOnay: false }), /eksi kapatma yazdı/);
      for (const g of [{ eylem: 'geri_al' }, { eylem: 'miktar', miktar: '2' }, { eylem: 'nereye', konumId: yer.depo.konum }]) await redde(() => akistan(id, g));
    }
    await redde(() => topluca(iki), /eksi kapatma yazdı/);
    await redde(() => topluca([h, iki[0]!]), /eksi kapatma yazdı/);
  });

  test('K3: sonraki operasyonda kullanılmış parçanın lotuna kavuşan dört hareketi de geri alınmaz', async () => {
    const e = await emirAc(3);
    await op10(e, 3);
    const t = await gonder(e, 3);
    await basla(e.id);
    await say(e.id, 3);
    await bitir(e.id);
    await basla(e.id);
    await say(e.id, 3);
    await alindi(t, 3);
    const hepsi = await kapananlar("('transfer', 'cikis', 'geri_alma')");
    assert.ok(hepsi.length >= 4, String(hepsi.length));
    for (const id of hepsi) await redde(() => geri(id), /geri alınmaz/);
    // K22: yazı önce OP 30'u söyler; sırayla yapılınca teslim geri alınır.
    const h = await tasimasi(t);
    await redde(() => geri(h), /Üretim akışında "Düzelt" ile önce OP 30, sonra OP 20 sayımını düşürün/);
    await olur(ofis(e.id, 30, 3));
    await redde(() => geri(h), /Üretim akışında "Düzelt" ile OP 20 sayımını düşürün/);
    await olur(ofis(e.id, 20, 3));
    await olur(geri(h));
    assert.deepEqual(await satirlar(), [onceki(e, 3)]);
  });

  test('K4: eksi hurdanın kapanışı ve kapanmayan kalanı geri alınmaz', async () => {
    const e = await emirAc(3);
    await op10(e, 3);
    const t = await gonder(e, 2);
    await basla(e.id);
    await say(e.id, 3, 'hurda');
    await alindi(t, 2);
    const cikislar = await kapananlar("('cikis')");
    assert.equal(cikislar.length, 2, 'lotla yazılan ve lotsuz kalan');
    for (const id of cikislar) await redde(() => geri(id), /eksi kapatma yazdı/);
  });

  for (const ne of ['once', 'sonra'] as const) {
    test(`K7, K8, K19: ${ne === 'once' ? 'sayıldıktan sonra' : 'sayılmadan önce'} alınan teslim sayım düşmeden geri alınmaz; düşünce parça önceki istasyondadır`, async () => {
      const { e, h, no } = await sayilan(ne);
      await redde(() => geri(h), new RegExp(`^Bu teslimin 3 parçası ${no} OP 20 sayımında\\. Önce sayımı düşürün: terminalden ya da Üretim akışında "Düzelt" ile \\(yapabilenler: .+\\), sonra teslimi geri alın\\.$`));
      await redde(() => akistan(h, { eylem: 'geri_al' }), /3 parçası/);
      await redde(() => akistan(h, { eylem: 'miktar', miktar: '2' }), /3 parçası/);
      await redde(() => akistan(h, { eylem: 'nereye', konumId: yer.depo.konum }), /3 parçası/);
      await dus(e.id, 3);
      await olur(geri(h, { eksiOnay: false }));
      assert.deepEqual(await satirlar(), [onceki(e, 3)]);
    });

    test(`K9, K20: ${ne === 'once' ? 'sayıldıktan sonra' : 'sayılmadan önce'} alınan 3 parçanın 2'si sayılmışsa yazı 2 parça der`, async () => {
      const { e, h } = await sayilan(ne, { sayi: 2 });
      await redde(() => geri(h), /^Bu teslimin 2 parçası /);
      await dus(e.id, 2);
      await olur(geri(h));
      assert.deepEqual(await satirlar(), [onceki(e, 3)]);
    });
  }

  test('K10, K27: parçası yerinde duran teslim, işsiz teslim ve sıradan taşıma bugünkü gibi geri alınır', async () => {
    const e = await emirAc(4);
    await op10(e, 4);
    const t = await gonder(e, 2);
    await alindi(t, 2);
    await olur(geri(await tasimasi(t), { eksiOnay: false }));
    const issiz = await gonder(e, 1, { uretimEmriId: null });
    await alindi(issiz, 1);
    await olur(geri(await tasimasi(issiz), { eksiOnay: false }));
    const depoya = await gonder(e, 1, { hedef: { istasyonId: yer.depo.id } });
    await alindi(depoya, 1);
    await olur(geri(await tasimasi(depoya), { eksiOnay: false }));
    assert.deepEqual(await satirlar(), [onceki(e, 4)]);
    // İşin ayrılanı eksik: parça yerindeyse geri alınır.
    const eksik = await gonder(e, 2);
    await alindi(eksik, 2);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [yer.hm]);
    await olur(geri(await tasimasi(eksik), { eksiOnay: false }));
  });

  test('K27: aynı lottan iki teslimin 3 parçası sayılmışsa ilk geri alma olur, ikincisi reddedilir', async () => {
    const e = await emirAc(6);
    await op10(e, 6);
    const [a, b] = [await gonder(e, 3), await gonder(e, 3)];
    await alindi(a, 3);
    await alindi(b, 3);
    await basla(e.id);
    await say(e.id, 3);
    await redde(async () => topluca([await tasimasi(a), await tasimasi(b)]), /3 parçası/);
    await olur(geri(await tasimasi(a)));
    await redde(async () => geri(await tasimasi(b)), /3 parçası/);
  });

  test('K27: işin saydığı parça işe bağlı olmayan duran parçadansa, sonra alınan kendi teslimi geri alınır; öteki geri alınmaz', async () => {
    const e = await emirAc(6);
    await op10(e, 6);
    const issiz = await gonder(e, 3, { uretimEmriId: null });
    await alindi(issiz, 3);
    await basla(e.id);
    await say(e.id, 3);
    const t = await gonder(e, 3);
    await alindi(t, 3);
    await olur(geri(await tasimasi(t), { eksiOnay: false }));
    await redde(async () => geri(await tasimasi(issiz)), /3 parçası/);
  });

  test('K27: başka yere gönderilmek üzere ayrılmış işsiz parça eksiği örtmez', async () => {
    const e = await emirAc(6);
    await op10(e, 6);
    const t = await gonder(e, 3);
    await alindi(t, 3);
    await basla(e.id);
    await say(e.id, 3);
    const issiz = await gonder(e, 3, { uretimEmriId: null });
    await alindi(issiz, 3);
    await gonder({ ...e, ist: yer.freze }, 3, { uretimEmriId: null, hedef: { istasyonId: yer.depo.id } });
    await redde(async () => geri(await tasimasi(t)), /^Bu teslimin 3 parçası .+ OP 20 sayımında/);
  });

  test('K20: kalan parça başka yere gitmişse yazı yalnız sayılan adedi söyler', async () => {
    const e = await emirAc(3);
    await op10(e, 3);
    const t = await gonder(e, 3);
    await alindi(t, 3);
    await alindi(await gonder({ ...e, ist: yer.freze }, 2, { hedef: { istasyonId: yer.depo.id } }), 2);
    await basla(e.id);
    await say(e.id, 1);
    await redde(async () => geri(await tasimasi(t)), /^Bu teslimin 1 parçası .+ OP 20 sayımında/);
  });

  test('K24: aynı lotta duran başka işin parçası eksiği örtmez', async () => {
    const e = await emirAc(3);
    await op10(e, 3);
    const b = await emirAc(3, { ist: e.ist, parti: e.parti });
    await op10(b, 3);
    const [ta, tb] = [await gonder(e, 3), await gonder(b, 3)];
    await alindi(ta, 3);
    await alindi(tb, 3);
    await basla(e.id);
    await say(e.id, 3);
    await redde(async () => geri(await tasimasi(ta)), /3 parçası/);
    await olur(geri(await tasimasi(tb)));
  });

  test('başka yere gitmiş parçanın teslimi: yazı sonraki hareketi söyler, sayım demez', async () => {
    const e = await emirAc(3);
    await op10(e, 3);
    const t = await gonder(e, 3);
    await alindi(t, 3);
    const ileri = await gonder({ ...e, ist: yer.freze }, 2, { hedef: { istasyonId: yer.depo.id } });
    await alindi(ileri, 2);
    await redde(async () => geri(await tasimasi(t)), /^Bu teslimin 2 parçası bu yerde aynı lotla durmuyor; önce sonraki hareketi geri alın\.$/);
    await olur(geri(await tasimasi(ileri)));
    await olur(geri(await tasimasi(t)));
  });

  test('K17, K18, K21: operasyon ya da iş bitmişse yazı terminale yollamaz; Düzelt sırayla yapılınca teslim geri alınır', async () => {
    const { e, h } = await sayilan('sonra');
    await bitir(e.id);
    const yazi = await redde(() => geri(h), /Üretim akışında "Düzelt" ile OP 20 sayımını düşürün/);
    assert.doesNotMatch(yazi, /terminal|yer sayımı/i);
    await basla(e.id);
    await say(e.id, 3);
    await bitir(e.id);
    assert.doesNotMatch(await redde(() => geri(h), /önce OP 30, sonra OP 20 sayımını düşürün/), /terminal/i);
    await olur(ofis(e.id, 30, 3));
    await olur(ofis(e.id, 20, 3));
    await olur(geri(h));
    assert.deepEqual((await satirlar()).filter((x) => x.m < 0), []);
    assert.deepEqual((await satirlar()).filter((x) => x.konum === e.ist.konum), [onceki(e, 3)]);
  });

  test('K23: yazı sayımı düşürebilen rolleri yetki matrisinden okur', async () => {
    const { h } = await sayilan('sonra');
    const roller = async () => (await o().vt.sorgu<{ ad: string }>("SELECT r.ad FROM rol r JOIN rol_islemi i ON i.rol_id = r.id WHERE i.islem = 'uretim-emirleri.sayim-duzelt' AND NOT r.yonetici ORDER BY r.ad, r.id")).map((x) => x.ad);
    const once = await roller();
    assert.ok(once.length > 0);
    const yazi = await redde(() => geri(h));
    assert.ok(yazi.includes(`(yapabilenler: ${once.join(', ')})`), yazi);
    await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'uretim-emirleri.sayim-duzelt' AND rol_id = (SELECT id FROM rol WHERE ad = $1)", [once[0]]);
    const sonra = await roller();
    assert.ok(!sonra.includes(once[0]!));
    assert.doesNotMatch(await redde(() => geri(h)), new RegExp(once[0]!));
  });

  test('K26: kapanışı tamamlanmış işte yazı önce kapanışın açılmasını söyler', async () => {
    const { e, h } = await sayilan('sonra');
    await bitir(e.id);
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emirleri_kapanis DISABLE TRIGGER USER');
      await db.sorgu("INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now()) ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()", [e.id]);
      await db.sorgu('ALTER TABLE uretim_emirleri_kapanis ENABLE TRIGGER USER');
    });
    await redde(() => geri(h), /Önce işin kapanışı açılmalı\. Üretim akışında "Düzelt" ile OP 20/);
  });

  test('K11: ayrılan işin sayımı: yazı kolun iş numarasını söyler', async () => {
    const e = await emirAc(4);
    await op10(e, 4);
    const t = await gonder(e, 4);
    const kol = await kolAyir(e.id, 2);
    await basla(kol);
    await say(kol, 2);
    await alindi(t, 4);
    const no = (await o().vt.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [kol]))!.n;
    for (const id of await kapananlar()) await redde(() => geri(id), /eksi kapatma yazdı/);
    await redde(async () => geri(await tasimasi(t)), new RegExp(`^Bu teslimin 2 parçası ${no} OP 20 sayımında`));
  });

  test('K28: hatalı parça kararıyla işlenmiş parçada yazı Kalite Merkezi der', async () => {
    const e = await emirAc(3);
    await op10(e, 3);
    const t = await gonder(e, 3);
    await alindi(t, 3);
    await basla(e.id);
    await karar(await ayir(e.id, 1), 'hurda');
    await redde(async () => geri(await tasimasi(t)), /1 parçası .* Sayım hatalı parça kararıyla yazıldı; önce Kalite Merkezi'nde düzeltilir, sonra teslimi geri alın/);
  });

  test("K12, K13, K15: eski kapanış kaydı tanınır; uzun açıklama işareti kesmez; kişinin kendi sözü sayılmaz; listede yalnız kapanış satırı 'otomatik'", async () => {
    const { e } = await sayilan('once');
    const iki = await kapananlar();
    const liste = async () => (await istek<{ satirlar?: { id: number; otomatik?: boolean }[]; hareketler?: { id: number; otomatik?: boolean }[] }>('yonetici', 'GET', `/stok/hareketler?malzemeId=${String(yer.hm)}`)).govde;
    const satirlari = async () => { const l = await liste(); return l.satirlar ?? l.hareketler ?? []; };
    for (const id of iki) assert.equal((await satirlari()).find((x) => x.id === id)?.otomatik, true);
    const elle = await istek<{ hareketIdler: number[] } & Ret>('yonetici', 'POST', '/stok/tasima', {
      malzemeId: yer.hm, miktar: '1', kaynakKonumId: e.ist.konum, hedefKonumId: yer.depo.konum, partiId: e.parti, aciklama: 'sayan kişi eksiyi kapattı dedi' });
    assert.equal(elle.durum, 200, JSON.stringify(elle.govde));
    const id = elle.govde.hareketIdler[0]!;
    assert.equal((await satirlari()).find((x) => x.id === id)?.otomatik, false);
    await olur(geri(id));
  });

  test('K25: biri sayımı düşürürken öteki teslimi geri alır: ya ret ya doğru stok, eksi kalmaz', async () => {
    for (let i = 0; i < 4; i += 1) {
      await yeniFreze();
      const { e, h } = await sayilan(i % 2 === 0 ? 'once' : 'sonra');
      const [, g] = await Promise.all([dus(e.id, 3), geri(h)]);
      assert.ok(g.durum === 200 || g.durum === 409, JSON.stringify(g.govde));
      if (g.durum === 409) await olur(geri(h));
      assert.deepEqual(await satirlar(), [onceki(e, 3)]);
      await denge();
    }
  });

  test('sayımın bir kısmı düşünce yazı kalan adedi söyler', async () => {
    const { e, h } = await sayilan('sonra');
    await dus(e.id, 1);
    await redde(() => geri(h), /^Bu teslimin 2 parçası/);
  });
});
