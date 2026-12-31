import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { UretimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { BIRLESME, takilanOrtami, YERLER } from './takilan-malzeme-ortak.test.ts';
import type { Is } from './malzemesiz-ilk-adim-ortak.test.ts';

interface Teslim { id: number; surum: number; miktar: string }
describe('stok: takılan malzeme parçayla birlikte gider (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = takilanOrtami('stok_takilan_yol');
  const { kur, o, sayilan } = t;
  const tamam = async <T>(c: Promise<{ durum: number; govde: T }>): Promise<T> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  const al = (l: Teslim): Promise<unknown> => tamam(t.istek('yonetici', 'POST', `/stok/teslimler/${l.id}/teslim-al`, { surum: l.surum, alinan: l.miktar }));
  const kaliteKur = async (): Promise<void> => {
    await o().sahip.sorgu("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) SELECT 'EPI-KLT', 'Deneme kalite', min(id), 'kalite' FROM is_merkezi HAVING NOT EXISTS (SELECT 1 FROM istasyon WHERE kod = 'EPI-KLT')");
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), 'EP-KRN', 'karantina' FROM stok_depo HAVING NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = 'EP-KRN')");
  };
  for (const y of YERLER) for (const yer of ['yolda', 'karantinada'] as const) for (const k of ['kabul', 'sartli_kabul', 'red', 'hurda'] as const) test(`${y.rota.ad} iş, kaliteye ${yer}: ${k}`, async () => {
    const x = await kur(y);
    await kaliteKur();
    const h = await t.ayir(x);
    const { teslimler } = await tamam(t.istek<{ teslimler: Teslim[] }>('operator', 'POST', `/stok/hatali-parcalar/${h.kayit}/kaliteye-teslim`, {}));
    assert.equal(teslimler.length, 2, 'parça ve takılan birlikte gider');
    await t.bitir(x.id);
    if (yer === 'karantinada') await al(teslimler[0]!);
    const { uyari } = await t.kararVer(h, k) as { uyari?: string | null };
    assert.doesNotMatch(uyari ?? '', /ayırt edilemedi/);
    const yolda = await o().sahip.sorgu<Teslim>("SELECT id::int AS id, surum, miktar::float8::text AS miktar FROM stok_teslim WHERE durum = 'yolda' AND kaynak_kimligi LIKE 'karar:' || $1::int || ':%'", [h.kayit]);
    // Son operasyonda sonraki istasyon yoktur.
    assert.equal(yolda.length, yer === 'karantinada' && y.rota !== BIRLESME && (k === 'kabul' || k === 'sartli_kabul') ? 1 : 0, uyari ?? '');
    for (const l of yolda) await al(l);
    const saglam = k === 'red' || k === 'hurda' ? 7 : 9;
    await t.kalaniSay(x.id, saglam);
    await t.halMi(x, k === 'sartli_kabul' ? { 'ürün serbest': 7, 'ürün sartli': 2 } : { 'ürün serbest': saglam, ...(k === 'red' ? { 'A red': 2, 'B red': 2 } : {}) });
  });
  for (const y of YERLER) for (const k of ['red', 'kabul', 'rework', 'hurda'] as const) test(`${y.rota.ad} iş, bölünmüş işin partisinde: ${k}`, async () => {
    const x = await t.isAc(y.rota, 'ret');
    const [parti, oteki] = (await t.dagit(x.id, [5, 4])) as [number, number];
    for (const op of y.once) await t.say(parti, op, 5);
    await t.basla(parti);
    await t.sayimYaz(parti, 2);
    const h = await t.ayir(x, 2, parti);
    const ara = await t.hal(x);
    assert.deepEqual([ara['A karar_bekliyor'], ara['B karar_bekliyor']], [2, 2], JSON.stringify(ara));
    await t.bitir(parti);
    await t.kararVer(h, k);
    if (k === 'rework') await t.kalaniSay(h.kol, 2);
    const saglam = k === 'hurda' || k === 'red' ? 3 : 5;
    await t.kalaniSay(parti, saglam);
    await t.kalaniSay(oteki, 4);
    assert.deepEqual(await t.hal(x), { 'ürün serbest': saglam + 4, ...(k === 'red' ? { 'A red': 2, 'B red': 2 } : {}) });
  });
  // Karar beklerken istasyon sayılır; hatalı lotundaki B yanlış yazılır.
  const sayB = async (x: Is, hatali: number, kendi: number): Promise<void> => {
    const satirlar = await o().sahip.sorgu<{ malzemeId: number; konum: number; partiId: number; statuId: number | null; kaliteDurumu: string; m: number }>(
      'SELECT malzeme_id AS "malzemeId", konum_id AS konum, parti_id::int AS "partiId", statu_id AS "statuId", kalite_durumu AS "kaliteDurumu", miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [x.ikinci]);
    await tamam(t.istek('yonetici', 'POST', '/stok/sayim', { konumId: satirlar[0]!.konum, satirlar: satirlar.map(({ konum: _k, m, ...s }) => ({ ...s, beklenenMiktar: String(m), beklenenYolda: '0', sayilanMiktar: String(s.kaliteDurumu === 'karar_bekliyor' ? hatali : kendi) })) }));
    const { farklar } = await tamam(t.istek<{ farklar: { id: number; surum: number; durum: string; konumId: number }[] }>('yonetici', 'GET', '/stok/sayim-farklari'));
    for (const f of farklar.filter((r) => r.durum === 'bekliyor' && r.konumId === satirlar[0]!.konum)) await tamam(t.istek('yonetici', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum }));
  };
  for (const y of YERLER) for (const [ad, hatali, kendi] of [['eksik, karşılığı kendi lotunda', 2, 8], ['fazla, karşılığı kendi lotunda', 6, 4], ['eksik', 2, 6], ['fazla', 6, 6]] as const) test(`${y.rota.ad} iş, karar beklerken B ${ad} sayıldı: kabul`, async () => {
    const x = await kur(y, 4), h = await t.ayir(x);
    await sayB(x, hatali, kendi);
    const { uyari } = await t.kararVer(h, 'kabul') as { uyari?: string | null };
    await t.sayimYaz(x.id, 3);
    await t.bitir(x.id);
    assert.match(uyari ?? '', /sayımda .* (eksik|fazla) yazılmıştı; stokta düzeltildi\./);
    await t.kalaniSay(x.id, 9);
    await t.halMi(x, { 'ürün serbest': 9 });
  });
  for (const y of YERLER) test(`${y.rota.ad} iş, reddedilen parçadan sökülen B serbest bırakılır: A kırmızı kalır, kaydın reddi bozulmaz`, async () => {
    const x = await kur(y), h = await t.ayir(x);
    await t.bitir(x.id);
    await t.kararVer(h, 'red');
    const s = (await o().sahip.tek<{ konum: number; parti: number; statu: number | null }>("SELECT konum_id AS konum, parti_id::int AS parti, statu_id AS statu FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [x.ikinci]))!;
    await t.tx((db) => kaliteDegistir(db, t.yonetici(), { malzemeId: x.ikinci, konumId: s.konum, partiId: s.parti, statuId: s.statu, kaynak: 'red', hedef: 'serbest', miktar: 4000n, uretimEmriId: x.id, aciklama: 'ORN söküldü' }));
    await t.halMi(x, { ...sayilan(y, 7), 'A red': 2, 'B serbest': 2 });
    const liste = await tamam(t.istek<{ kayitlar: { id: number; adet: number; sonrakiYer?: { durum: string; reddiBozuldu?: boolean } | null }[] }>('yonetici', 'GET', '/hatali-parcalar'));
    const kayit = liste.kayitlar.find((r) => r.id === h.kayit)!;
    assert.equal(kayit.adet, 2);
    assert.doesNotMatch(JSON.stringify(kayit), /reddiBozuldu":true/);
  });
  for (const y of YERLER) test(`${y.rota.ad} iş, SmartES'ten ayırma terminalle aynı; lot listesinde adet parçanındır`, async () => {
    const x = await kur(y);
    await t.ayir(x, 2);
    const el = await t.hal(x), z = await kur(y);
    const h = await t.ayirSmartes(z, 2);
    await t.halMi(z, el);
    const { lotlar } = await tamam(t.istek<UretimLotlariCevabi>('yonetici', 'GET', '/stok/uretim-lotlari'));
    const no = (await o().sahip.tek<{ no: string }>('SELECT lot_no AS no FROM stok_refakat_partisi WHERE hatali_kaydi_id = $1', [h.kayit]))!.no;
    const l = lotlar.find((r) => r.lotNo === no)!;
    assert.deepEqual([l.adet, l.malzemeId, l.stok.map((r) => [r.malzemeId, Number(r.miktar)])], [2, z.ham, [[z.ham, 10], [z.ikinci, 4]]]);
  });
  test('iki iş aynı lotsuz malzemeyi aynı anda ayırır ve sayar: kilitlenme ve eksi yok', async () => {
    for (let i = 0; i < 6; i += 1) {
      const x = await t.lotsuzKur([28]), z = await kur(YERLER[1], 0);
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE malzeme_no = $1', [z.ikinci, x.ikinci]);
      await o().sahip.sorgu("UPDATE makine SET istasyon_id = (SELECT istasyon_id FROM stok_konum WHERE id = $2) WHERE id IN (SELECT makine_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no >= 200)", [z.id, x.konum]);
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = (SELECT istasyon_id FROM stok_konum WHERE id = $2) WHERE uretim_emri_id = $1 AND op_no >= 200', [z.id, x.konum]);
      await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = (SELECT istasyon_id FROM stok_konum WHERE id = $2) WHERE id = $1', [z.id, x.konum]);
      for (const e of [x.id, z.id]) await t.basla(e);
      const [a, b] = await Promise.all([t.istekle(x.id, 2), t.istekle(z.id, 2), t.sayimYaz(x.id, 3), t.sayimYaz(z.id, 3)]);
      assert.deepEqual([a.durum, b.durum], [200, 200], JSON.stringify([a.govde, b.govde]));
      assert.deepEqual((await t.satirlar(x.ikinci)).filter((r) => r.kalite === 'karar_bekliyor').map((r) => r.m), [4, 4]);
      assert.equal((await t.satirlar(x.ikinci)).find((r) => r.kalite === 'serbest')?.m, 4, '28 - 8 sayılan (16) - 4 ayrılan (8)');
      await t.defterTutar(x);
    }
  });
  test('düz iş, B alternatifiyle değişmiş, istasyonda ikisi de var: yenisi tutulur, iptalde ona döner', async () => {
    const yeni = (await t.miktarlaAc(YERLER[1].rota, '0')).ikinci, x = await kur(YERLER[1], 0);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_bilesen_ikamesi (uretim_emri_id, ana_malzeme_no, alternatif_malzeme_no, kaynak, kisi_id) SELECT $1, $2, $3, 'ORN', min(id) FROM kisi", [x.id, x.ikinci, yeni]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE malzeme_no = $1', [x.ikinci, yeni]);
    await t.lotluVer(x.id, yeni, '18');
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    const eski = await t.satirlar(x.ikinci), once = await t.satirlar(yeni), h = await t.ayir(x);
    assert.deepEqual(await t.satirlar(x.ikinci), eski);
    assert.equal((await t.satirlar(yeni)).find((r) => r.kalite === 'karar_bekliyor')?.m, 4);
    await tamam(t.istek('operator', 'POST', `/uretim-emirleri/${x.id}/hatali-kayitlari/${h.kayit}/iptal`));
    assert.deepEqual(await t.satirlar(yeni), once);
  });
});
