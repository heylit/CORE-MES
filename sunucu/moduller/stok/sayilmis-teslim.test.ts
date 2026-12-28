// 5007: sayılmış parçanın teslimi ve eksiyi kapatan hareket, sayım düşmeden geri alınmaz ve düzeltilmez. Rota: OP 10 torna, OP 20 ve OP 30 freze.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { cikisGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';
import type { Emir, Teslim } from './karar-eksisi-ortak.test.ts';
import { cikisYap } from './servis/hareket.ts';
import { akisAyarla } from './sorgular.ts';

describe('stok: sayılmış parçanın teslimi geri alınmaz (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { istasyon, yer, alindi, ayir, basla, bitir, denge, dus, emirAc, gonder, istek, karar, kolAyir, o, ofis, op10, say, statu, yeniFreze } = ayrilanParcaOrtami('stok_sayilmis_teslim');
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
    await redde(() => geri(h), /Kayıtlar sayfasında "Düzelt" ile önce OP 30, sonra OP 20 sayımını düşürün/);
    await olur(ofis(e.id, 30, 3));
    await redde(() => geri(h), /Kayıtlar sayfasında "Düzelt" ile OP 20 sayımını düşürün/);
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
      await redde(() => geri(h), new RegExp(`^Bu teslimin 3 parçası ${no} OP 20 sayımında\\. Önce sayımı düşürün: terminalden ya da Kayıtlar sayfasında "Düzelt" ile \\(yapabilenler: .+\\), sonra teslimi geri alın\\.$`));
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
    const yazi = await redde(() => geri(h), /Kayıtlar sayfasında "Düzelt" ile OP 20 sayımını düşürün/);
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
    await redde(() => geri(h), /Önce işin kapanışı açılmalı\. Kayıtlar sayfasında "Düzelt" ile OP 20/);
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

  // Kişinin Stok Merkezi'nde eksi onayıyla elle yazdığı çıkış: hammadde lotuyla sonradan gelir, kapanış çıkışı lotla yeniden yazar.
  const elleCikis = async (e: Emir, miktar: number, cikisNedeni: 'uretime_sarf' | 'fire') => {
    const r = await istek<Ret>('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: e.ist.konum, partiId: null, miktar: String(miktar), cikisNedeni, uretimEmriId: e.id, eksiOnay: true, aciklama: 'ORN elle' });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
  };
  const hamGonder = (e: Emir, miktar: number) => gonder(e, miktar, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id } });
  const hamlar = () => o().vt.sorgu<{ konum: number; lot: boolean; m: number }>(
    'SELECT konum_id AS konum, parti_id IS NOT NULL AS lot, miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 AND statu_id IS NULL ORDER BY 1, 2', [yer.hm]);
  const listede = async (id: number) => (await istek<{ satirlar: { id: number; otomatik: boolean }[] }>('yonetici', 'GET', `/stok/hareketler?malzemeId=${String(yer.hm)}`)).govde.satirlar.find((x) => x.id === id)?.otomatik;

  for (const neden of ['uretime_sarf', 'fire'] as const) {
    test(`elle yazılan çıkış (${neden}): eksisi kapandıktan sonra lotuyla geri alınır, sonra teslim de; yazı işin ilgisiz sayımına yollamaz`, async () => {
      const e = await emirAc(10, { hamYeri: yer.depo });
      await alindi(await hamGonder(e, 2), 2);
      await basla(e.id);
      await say(e.id, 2);
      await elleCikis(e, 3, neden);
      const t = await hamGonder(e, 3);
      await alindi(t, 3);
      const [cikis] = await kapananlar("('cikis')");
      assert.equal(await listede(cikis!), false, 'Geri al düğmesi açık');
      const h = await tasimasi(t);
      await redde(() => geri(h), /^Bu teslimden 3 .*önce sonraki hareketi geri alın\.$/);
      if (neden === 'uretime_sarf') await olur(akistan(cikis!, { eylem: 'geri_al' })); else await olur(geri(cikis!, { eksiOnay: false }));
      assert.deepEqual((await hamlar()).filter((x) => x.konum === e.ist.konum), [{ konum: e.ist.konum, lot: true, m: 3 }]);
      await olur(geri(h, { eksiOnay: false }));
      assert.deepEqual(await hamlar(), [{ konum: yer.depo.konum, lot: true, m: 38 }]);
      await denge();
    });
  }

  test('elle yazılan çıkışın bir kısmı kapanınca lotlu ve lotsuz yarısı da geri alınır, kalanı sonraki teslimle kapanınca da', async () => {
    for (const kalaniDa of [false, true]) {
      await yeniFreze();
      const e = await emirAc(10, { hamYeri: yer.depo });
      await elleCikis(e, 3, 'fire');
      await alindi(await hamGonder(e, 2), 2);
      if (kalaniDa) await alindi(await hamGonder(e, 1), 1);
      const cikislar = (await o().vt.sorgu<{ id: number }>(`SELECT h.id::int AS id FROM stok_hareketi h WHERE h.malzeme_id = $1 AND h.tur = 'cikis'
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) ORDER BY h.id`, [yer.hm])).map((x) => x.id);
      assert.equal(cikislar.length, 2);
      for (const c of cikislar) { assert.equal(await listede(c), false); await olur(geri(c)); }
      assert.deepEqual((await hamlar()).filter((x) => x.konum === e.ist.konum), [{ konum: e.ist.konum, lot: true, m: kalaniDa ? 3 : 2 }]);
      await denge();
    }
  });

  test('aynı teslim hem elle yazılan hem sayımın yazdığı çıkışı kapatır: yalnız elle yazılan geri alınır, teslimin yazısı sayımı söyler', async () => {
    const e = await emirAc(10, { hamYeri: yer.depo });
    await elleCikis(e, 3, 'fire');
    await basla(e.id);
    await say(e.id, 2, 'hurda');
    const t = await hamGonder(e, 5);
    await alindi(t, 5);
    const cikislar = await o().vt.sorgu<{ id: number; elle: boolean }>(
      "SELECT id::int AS id, is_emri_id IS NULL AS elle FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'cikis' AND aciklama LIKE '%eksiyi kapattı%' ORDER BY id", [yer.hm]);
    assert.deepEqual(cikislar.map((x) => x.elle).sort(), [false, true]);
    const [elle, sayimin] = [cikislar.find((x) => x.elle)!.id, cikislar.find((x) => !x.elle)!.id];
    assert.equal(await listede(sayimin), true);
    await redde(() => geri(sayimin), /eksi kapatma yazdı/);
    await olur(geri(elle));
    await redde(async () => geri(await tasimasi(t)), /^Bu teslimin 2 parçası|^Bu teslimden 2 /);
  });

  test('elle yazılan çıkış geri alındıysa eksiği sayım açıklar', async () => {
    const e = await emirAc(10, { hamYeri: yer.depo });
    const t = await hamGonder(e, 3);
    await alindi(t, 3);
    const c = await istek<{ hareketIdler: number[] } & Ret>('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: e.ist.konum, partiId: e.parti, miktar: '3', cikisNedeni: 'fire', uretimEmriId: e.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await olur(geri(c.govde.hareketIdler[0]!));
    await basla(e.id);
    await say(e.id, 2);
    await redde(async () => geri(await tasimasi(t)), /^Bu teslimden 2 .*OP 10 sayımında/);
  });

  test('elle yazılan çıkıştan önce sayımın eksisi için getirilen lotun taşıması geri alınmaz', async () => {
    const e = await emirAc(10, { hamYeri: yer.depo });
    await alindi(await gonder(e, 5, { statuId: null, kaynak: { istasyonId: yer.depo.id } }), 5);
    await basla(e.id);
    await say(e.id, 2);
    await elleCikis(e, 2, 'fire');
    await alindi(await gonder(e, 4, { statuId: null, kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: e.ist.id } }), 1);
    const tasimalar = await kapananlar("('transfer')");
    for (const h of tasimalar.slice(0, -1)) await redde(() => geri(h), /eksi kapatma yazdı/);
    await redde(() => geri(tasimalar.at(-1)!), /önce o çıkışı geri alın/);
  });

  test('elle yazılan sayılmaz: bir akışın yazdığı adımsız çıkışın kapanışı geri alınmaz', async () => {
    const e = await emirAc(10, { hamYeri: yer.depo });
    const kisiId = (await o().vt.tek<{ id: number }>('SELECT id FROM kisi ORDER BY id LIMIT 1'))!.id;
    await o().vt.tx(async (db) => {
      await akisAyarla(db, 'fason');
      await cikisYap(db, kisiId, cikisGovdesi.parse({ malzemeId: yer.hm, konumId: e.ist.konum, partiId: null, miktar: '3', cikisNedeni: 'fire', uretimEmriId: e.id, eksiOnay: true }));
    });
    await alindi(await hamGonder(e, 2), 2);
    await alindi(await hamGonder(e, 1), 1);
    for (const c of await kapananlar("('cikis')")) if ((await listede(c)) !== undefined) await redde(() => geri(c), /eksi kapatma yazdı|zaten geri alındı/);
    assert.equal(await listede((await kapananlar("('cikis')")).at(-1)!), true);
  });

  test('elle yazılan sayılmaz: sayımın sarfı Üretim akışından düzeltilmişse de kapanışı geri alınmaz', async () => {
    const e = await emirAc(3);
    await op10(e, 3);
    const t = await gonder(e, 3);
    await basla(e.id);
    await say(e.id, 3);
    await bitir(e.id);
    await basla(e.id);
    await say(e.id, 3);
    const sarf = (await o().vt.tek<{ id: number }>("SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'cikis'", [yer.hm]))!.id;
    await olur(akistan(sarf, { eylem: 'miktar', miktar: '2' }));
    await alindi(t, 3);
    const kapanan = await kapananlar("('cikis')");
    assert.ok(kapanan.length > 0);
    for (const c of kapanan) await redde(() => geri(c), /eksi kapatma yazdı/);
  });

  test('elle yazılan çıkış eksiğin yalnız bir kısmıysa yazı kalan kısım için sayımı söyler', async () => {
    const e = await emirAc(10, { hamYeri: yer.depo });
    await alindi(await hamGonder(e, 2), 2);
    await basla(e.id);
    await say(e.id, 2);
    await elleCikis(e, 2, 'fire');
    await say(e.id, 1);
    const t = await hamGonder(e, 3);
    await alindi(t, 3);
    await redde(async () => geri(await tasimasi(t)), /^Bu teslimden 1 .*OP 10 sayımında/);
  });

  test('elle yazılan çıkışın lotu kaynaktan getirilmişse taşıma çıkıştan önce geri alınmaz, sonra alınır', async () => {
    const e = await emirAc(10, { hamYeri: yer.depo });
    await alindi(await gonder(e, 5, { statuId: null, kaynak: { istasyonId: yer.depo.id } }), 5);
    await elleCikis(e, 3, 'fire');
    await alindi(await gonder(e, 3, { statuId: null, kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: e.ist.id } }), 1);
    const [tasima] = await kapananlar("('transfer')");
    const [cikis] = await kapananlar("('cikis')");
    assert.equal(await listede(tasima!), true);
    await redde(() => geri(tasima!), /elle yazılan çıkışın lotunu yerine getirdi; önce o çıkışı geri alın/);
    await olur(geri(cikis!));
    assert.equal(await listede(tasima!), false);
    await olur(geri(tasima!, { eksiOnay: false }));
    await denge();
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

  test('sayımda harcanan hammaddenin teslimi de reddedilir; düşünce olur', async () => {
    const ist = await istasyon('talasli');
    const ham = await istasyon('talasli');
    const e = await emirAc(3, { ist, hamYeri: ham });
    const t = await gonder({ ...e, ist: ham }, 3, { statuId: null, hedef: { istasyonId: ist.id } });
    await alindi(t, 3);
    await basla(e.id);
    await say(e.id, 2);
    const h = await tasimasi(t);
    await redde(() => geri(h), /^Bu teslimden 2 adet .+ OP 10 sayımında\. Önce sayımı düşürün: terminalden/);
    await dus(e.id, 2);
    await olur(geri(h, { eksiOnay: false }));
  });

  test('sonraki hareket ile teslim birlikte seçilirse ikisi de geri alınır', async () => {
    const e = await emirAc(3);
    await op10(e, 3);
    const t = await gonder(e, 3);
    await alindi(t, 3);
    const ileri = await gonder({ ...e, ist: yer.freze }, 2, { hedef: { istasyonId: yer.depo.id } });
    await alindi(ileri, 2);
    await olur(topluca([await tasimasi(t), await tasimasi(ileri)]));
    assert.deepEqual(await satirlar(), [onceki(e, 3)]);
  });

  test('sayılan hurdanın teslimi de reddedilir; kısmen düşünce yazı kalanı söyler, hepsi düşünce olur', async () => {
    const e = await emirAc(3);
    await op10(e, 3);
    const t = await gonder(e, 3);
    await alindi(t, 3);
    await basla(e.id);
    await say(e.id, 2, 'hurda');
    const h = await tasimasi(t);
    await redde(() => geri(h), /^Bu teslimin 2 parçası .+ OP 20 sayımında/);
    await olur(ofis(e.id, 20, 1));
    await redde(() => geri(h), /^Bu teslimin 1 parçası .+ OP 20 sayımında/);
    await olur(ofis(e.id, 20, 2));
    await olur(geri(h, { eksiOnay: false }));
    assert.deepEqual(await satirlar(), [onceki(e, 3)]);
  });

  test('operasyon bitince yazı yalnız Üretim akışını kullanabilen rolleri sayar', async () => {
    const { e, h } = await sayilan('sonra');
    const roller = (yazi: string) => /yapabilenler: ([^)]+)\)/.exec(yazi)?.[1]?.split(', ') ?? [];
    const terminal = roller(await redde(() => geri(h)));
    const rol = terminal[0]!;
    await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'uretim-emirleri.uretim-ekle' AND rol_id = (SELECT id FROM rol WHERE ad = $1)", [rol]);
    assert.ok(roller(await redde(() => geri(h))).includes(rol), 'terminalden düşürebilen rol kalır');
    await bitir(e.id);
    assert.ok(!roller(await redde(() => geri(h))).includes(rol), 'akışta üretim ekleyemeyen rol sayılmaz');
  });

  test('aynı istasyon iki operasyonda çalışıyorsa yazı teslimden sonra sayılanı söyler', async () => {
    const ist = await istasyon('talasli');
    const e = await emirAc(3, { ist, op30: ist });
    await op10(e, 3);
    await alindi(await gonder(e, 3), 3);
    await basla(e.id);
    await say(e.id, 3);
    await bitir(e.id);
    const t = await gonder({ ...e, ist: yer.freze }, 3, { statuId: statu.get(20)!, hedef: { istasyonId: ist.id } });
    await alindi(t, 3);
    await basla(e.id);
    await say(e.id, 3);
    await redde(async () => geri(await tasimasi(t)), /^Bu teslimin 3 parçası .+ OP 30 sayımında/);
  });

  test("SmartES'in ve geçmiş girişin yazdığı sayımda yazı Düzelt'e yollamaz; terminal sayımı da varsa yollar", async () => {
    const { e, h } = await sayilan('sonra', { sayi: 1 });
    const kaynak = (k: string) => o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_sayimi DISABLE TRIGGER USER');
      await db.sorgu("UPDATE uretim_sayimi SET kaynak = $2::text, kaynak_kimligi = CASE WHEN $2::text = 'smartes' THEN 990000 + id END WHERE emir_id = $1 AND is_emri_id = (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20)", [e.id, k]);
      await db.sorgu('ALTER TABLE uretim_sayimi ENABLE TRIGGER USER');
    });
    await kaynak('gecmis');
    assert.doesNotMatch(await redde(() => geri(h), /önce o giriş geri alınır/), /Düzelt/);
    await kaynak('smartes');
    assert.doesNotMatch(await redde(() => geri(h), /OP 20 sayımı SmartES'te düşürülür/), /Düzelt/);
    await say(e.id, 1);
    await redde(() => geri(h), /^Bu teslimin 2 parçası .+ Önce sayımı düşürün: terminalden/);
  });

  test('başka işin lotsuz eksisi, yerinde duran lotsuz teslimi sayılmış göstermez', async () => {
    const op30 = await istasyon('talasli');
    const lotsuz = async () => {
      const e = await emirAc(3, { op30 });
      await op10(e, 3);
      await basla(e.id);
      await say(e.id, 3);
      await bitir(e.id);
      return e;
    };
    const [a, b] = [await lotsuz(), await lotsuz()];
    const t = await gonder({ ...a, ist: yer.freze }, 3, { statuId: statu.get(20)!, partiId: null, hedef: { istasyonId: op30.id } });
    await alindi(t, 3);
    await basla(b.id);
    await say(b.id, 3);
    assert.deepEqual((await satirlar()).filter((x) => x.konum === op30.konum && x.op === statu.get(20)), [], '3 parça ile 3 eksi aynı satırda');
    await olur(geri(await tasimasi(t)));
  });

  test('Üretim akışı eksi kapatma satırında düzeltme eylemi sunmaz, nedenini söyler', async () => {
    await sayilan('once');
    const r = await istek<{ satirlar: { id: string; stokDuzelt: { eylemler: string[]; engel: string | null } | null }[] }>('yonetici', 'GET', '/akis/uretim-akisi?aralik=tumu&sayfaBoyu=200');
    for (const id of await kapananlar()) {
      const s = r.govde.satirlar.find((x) => x.id === `sh${String(id)}`)?.stokDuzelt;
      assert.deepEqual(s?.eylemler, []);
      assert.match(s?.engel ?? '', /eksi kapatma yazdı/);
    }
  });
});
