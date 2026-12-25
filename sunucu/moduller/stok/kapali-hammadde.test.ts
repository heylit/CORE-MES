import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import type { Emir, Teslim, Yer } from './karar-eksisi-ortak.test.ts';
import { teslimAl, teslimGonder } from './servis/uretim.ts';

// 5060: hammaddesi istasyona alınmadan sayılıp biten (iptal edilen) işin eksisini depo o iş adına göndererek kapatır; en çok eksisi kadar.
// Veriler uydurmadır (ORN-).
describe('stok: kapanmış işin hammadde eksisi (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, ayir, bakiye, basla, bitir, denge, durumYaz, emirAc, istasyon, istek, karar, kisi, makineEkle, o, olur, say, tx, yeniFreze } = kapaliEmirOrtami('stokkapaliham');
  type Hedef = { emir: number | null; hedef: Yer; parti?: number | null };

  const isAc = async (adet: number, ist: Yer, parti?: number): Promise<Emir> => {
    const e = await emirAc(adet, { ist, hamYeri: yer.depo, ...(parti === undefined ? {} : { parti }) });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [e.id, await makineEkle(ist.id)]);
    return e;
  };
  // Hammaddesi gelmeden `adet` sayılıp kapanan iş; hammadde (40) depodadır.
  const kapanan = async (adet = 3, durum: 'bitti' | 'iptal' = 'bitti', g: { ist?: Yer; parti?: number; hurda?: true } = {}): Promise<Emir> => {
    const e = await isAc(adet, g.ist ?? await istasyon('talasli'), g.parti);
    await basla(e.id);
    await say(e.id, adet, g.hurda ? 'hurda' : 'saglam');
    await durumYaz(e.id, durum);
    return e;
  };
  const govde = (e: Emir, miktar: number | string, g: Partial<Hedef> = {}) => ({
    malzemeId: yer.hm, miktar: String(miktar), statuId: null, partiId: g.parti === undefined ? e.parti : g.parti, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: (g.hedef ?? e.ist).id },
    uretimEmriId: g.emir === undefined ? e.id : g.emir, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
  const yolla = (...g: Parameters<typeof govde>) => istek<{ teslim: Teslim; mesaj?: string }>('yonetici', 'POST', '/stok/teslimler/gonder', govde(...g));
  const gecti = async (c: ReturnType<typeof yolla>): Promise<Teslim> => (await olur(c)).teslim;
  const ret = async (c: ReturnType<typeof yolla>, ileti: RegExp): Promise<void> => {
    const r = await c;
    assert.equal(r.durum, 400, JSON.stringify(r.govde));
    assert.match(r.govde.mesaj ?? '', ileti);
  };
  // İstasyondaki hammadde: [lotlu, lotsuz].
  const ham = async (ist: Yer): Promise<[number, number]> => {
    const r = await o().vt.tek<{ l: number; s: number }>(`SELECT COALESCE(sum(miktar) FILTER (WHERE parti_id IS NOT NULL), 0)::float AS l, COALESCE(sum(miktar) FILTER (WHERE parti_id IS NULL), 0)::float AS s
      FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL`, [yer.hm, ist.konum]);
    return [r!.l, r!.s];
  };
  const kartlar = async (id: number): Promise<string[]> => (await o().vt.sorgu<{ d: string }>('SELECT durum AS d FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id', [id])).map((x) => x.d);
  const emirHali = (id: number) => o().vt.tek('SELECT durum, saglam_adet, bitis, iptal FROM uretim_emri WHERE id = $1', [id]);
  const EN_COK = (n: number): RegExp => new RegExp(`seçilen istasyona en çok ${String(n)} gönderilir`);

  for (const durum of ['bitti', 'iptal'] as const) test(`K1: ${durum} işin eksisi kadar hammadde gönderilir, alınınca eksi kapanır, harcama lotuna kavuşur`, async () => {
    const e = await kapanan(3, durum);
    const once = await emirHali(e.id);
    assert.deepEqual(await ham(e.ist), [0, -3]);
    await alindi(await gecti(yolla(e, 3)), 3);
    assert.deepEqual([await ham(e.ist), await emirHali(e.id)], [[0, 0], once]);
    assert.deepEqual([await bakiye(e.ist.konum, e.parti), await bakiye(e.ist.konum, null)], [3, 0], 'sayılmış parça lotuna kavuşur');
    await ret(yolla(e, 1), /emir kapalı/);
    await denge();
  });
  test('K2, K3: parça parça gönderilir; yoldaki düşülür, fazlası gitmez', async () => {
    const e = await kapanan(3);
    await ret(yolla(e, 4), EN_COK(3));
    const t = await gecti(yolla(e, 2));
    await ret(yolla(e, 2), EN_COK(1));
    await alindi(t, 2);
    assert.deepEqual(await ham(e.ist), [0, -1]);
    await alindi(await gecti(yolla(e, 1)), 1);
    assert.deepEqual(await ham(e.ist), [0, 0]);
    await denge();
  });
  test('K4, K11: eksisi olmayan kapanmış işe ve lotsuz hammaddeye bugünkü ret; iş yazılmadan gönderim serbest', async () => {
    const e = await isAc(3, await istasyon('talasli'));
    await alindi(await gecti(yolla(e, 3)), 3);
    await basla(e.id);
    await say(e.id, 3);
    await bitir(e.id);
    await durumYaz(e.id, 'bitti');
    await ret(yolla(e, 1), /emir kapalı/);
    await gecti(yolla(e, 1, { emir: null }));
  });
  test('K5, K6, K20: ret, iptal ve az alım; eksi durur, yeniden gönderilir; açılan kart boşta kalmaz', async () => {
    const e = await kapanan(3);
    for (const [kim, yol, govde] of [['alan', 'reddet', { neden: 'ORN neden' }], ['yonetici', 'iptal-et', {}]] as const) {
      const t = await gecti(yolla(e, 3));
      await olur(istek(kim, 'POST', `/stok/teslimler/${String(t.id)}/${yol}`, { surum: t.surum, ...govde }));
      assert.deepEqual([await ham(e.ist), (await kartlar(e.id)).filter((d) => d === 'acik')], [[0, -3], []]);
    }
    await alindi(await gecti(yolla(e, 3)), 2);
    assert.deepEqual(await ham(e.ist), [0, -1]);
    await alindi(await gecti(yolla(e, 1)), 1);
    assert.deepEqual([await ham(e.ist), (await kartlar(e.id)).filter((d) => d === 'acik').length], [[0, 0], 1], 'malzemesi verilmiş kart, iş biterken de açık kalır');
    await denge();
  });
  test('Risk K16: alırken onaylanan fazla da eksiyi aşmaz', async () => {
    const e = await kapanan(3);
    const al = (t: Teslim, alinan: number) => istek<{ mesaj?: string }>('alan', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: String(alinan), fazlaOnayi: true });
    const t = await gecti(yolla(e, 2));
    const r = await al(t, 4);
    assert.deepEqual([r.durum, /eksiğinden fazlası alınmaz, en çok 3 alınabilir/.test(r.govde.mesaj ?? '')], [400, true], JSON.stringify(r.govde));
    await olur(al(t, 3));
    assert.deepEqual(await ham(e.ist), [0, 0]);
  });
  test('Risk K5: işin eskiden açık kartı, teslim iptal edilince kapanmaz', async () => {
    const e = await isAc(4, await istasyon('talasli'));
    await alindi(await gecti(yolla(e, 1)), 1);
    await basla(e.id);
    await say(e.id, 4);
    await durumYaz(e.id, 'bitti');
    assert.deepEqual([await ham(e.ist), await kartlar(e.id)], [[0, -3], ['acik']]);
    const t = await gecti(yolla(e, 3));
    await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }));
    assert.deepEqual(await kartlar(e.id), ['acik']);
  });
  test('Test 1: açık işe giden hammadde reddedilir ya da iptal edilirse işin kartı açık kalır, yeniden gönderim aynı kartla olur', async () => {
    const e = await isAc(3, await istasyon('talasli'));
    for (const [kim, yol, govdesi] of [['alan', 'reddet', { neden: 'ORN neden' }], ['yonetici', 'iptal-et', {}]] as const) {
      const t = await gecti(yolla(e, 3));
      await olur(istek(kim, 'POST', `/stok/teslimler/${String(t.id)}/${yol}`, { surum: t.surum, ...govdesi }));
      assert.deepEqual(await kartlar(e.id), ['acik']);
    }
    await alindi(await gecti(yolla(e, 3)), 3);
    assert.deepEqual(await kartlar(e.id), ['acik']);
  });
  test('K21: kesirli eksik son grama kadar gönderilir, binde biri fazlası gitmez', async () => {
    const e = await kapanan(3);
    await alindi(await gecti(yolla(e, '1.667')), '1.667');
    await ret(yolla(e, '1.334'), /en çok 1\.333 gönderilir/);
    await alindi(await gecti(yolla(e, '1.333')), '1.333');
    assert.deepEqual(await ham(e.ist), [0, 0]);
    await denge();
  });
  test('K7: başka işe ayrılmış hammadde gönderilmez', async () => {
    const e = await kapanan(3);
    const b = await isAc(38, e.ist, e.parti);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 38)', [yer.hm, b.id]);
    await ret(yolla(e, 3), /rezerveli/);
  });
  test('K8: aynı anda gönderen iki kişiden biri geçer', async () => {
    const e = await kapanan(3);
    const r = await Promise.all([yolla(e, 3), yolla(e, 3)]);
    assert.deepEqual(r.map((x) => x.durum).sort(), [200, 400], JSON.stringify(r.map((x) => x.govde)));
  });
  test('Risk B2: kilidi beklerken eksi başka teslimle tamamen kapandıysa hammadde gönderilmez', async () => {
    const e = await kapanan(3);
    const yonetici = await kisi('yonetici');
    let bekleyen: ReturnType<typeof yolla> | undefined;
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]);
      bekleyen = yolla(e, 3);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      const { teslim } = await teslimGonder(db, yonetici, govde(e, 3) as never);
      await teslimAl(db, yonetici, teslim.id, { surum: teslim.surum, alinan: '3' } as never);
    });
    await ret(bekleyen!, /emir kapalı/);
    assert.deepEqual(await ham(e.ist), [0, 0]);
    await denge();
  });
  for (const acik of [true, false]) test(`Risk B1: ${acik ? 'açık' : 'bitmiş'} iş başka istasyonda eksideyken hammaddesini kartıyla depoya iade eder`, async () => {
    const e = await isAc(8, await istasyon('talasli'));
    const onceki = await ham(yer.freze);
    await alindi(await gecti(yolla(e, 5, { hedef: yer.freze })), 5);
    await basla(e.id);
    await say(e.id, 3);
    if (!acik) await durumYaz(e.id, 'bitti');
    assert.deepEqual([await ham(yer.freze), await ham(e.ist)], [[onceki[0] + 5, onceki[1]], [0, -3]]);
    const [depoda] = await ham(yer.depo);
    const kart = await o().vt.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1', [e.id]);
    const { partiId: _p, uretimEmriId: _e, ...g } = govde(e, 5);
    const { teslim } = await olur(istek<{ teslim: Teslim }>('yonetici', 'POST', '/stok/teslimler/gonder', { ...g, refakatPartisiId: kart!.id, kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: yer.depo.id } }));
    await alindi(teslim, 5);
    const [depoda2] = await ham(yer.depo);
    assert.deepEqual([await ham(yer.freze), await ham(e.ist), depoda2 - depoda], [onceki, [0, 0], 2], 'depo malı alınca işin eksisi de aynı lottan kapanır');
    await denge();
  });
  test('K9: mal yoldayken yeniden açılan işin eksisi alımla kapanır; açık iş eksisinden çoğunu da alır', async () => {
    const e = await kapanan(3);
    const t = await gecti(yolla(e, 3));
    await durumYaz(e.id, 'basladi');
    await alindi(t, 3);
    assert.deepEqual(await ham(e.ist), [0, 0]);
    await alindi(await gecti(yolla(e, 5)), 5);
    assert.deepEqual(await ham(e.ist), [5, 0]);
  });
  test('K12: hurda sayımından doğan eksi aynı yolla kapanır', async () => {
    const e = await kapanan(2, 'bitti', { hurda: true });
    assert.deepEqual(await ham(e.ist), [0, -2]);
    await alindi(await gecti(yolla(e, 2)), 2);
    assert.deepEqual(await ham(e.ist), [0, 0]);
    await denge();
  });
  test('K16: mal yoldayken eksi başka yolla kapanırsa alınan hammadde istasyonda lotlu durur, eksi oluşmaz', async () => {
    const e = await kapanan(3);
    const [t1, t2] = [await gecti(yolla(e, 2)), await gecti(yolla(e, 1))];
    await durumYaz(e.id, 'basladi');
    await say(e.id, -2);
    await durumYaz(e.id, 'bitti');
    assert.deepEqual(await ham(e.ist), [0, -1]);
    await alindi(t1, 2);
    await alindi(t2, 1);
    assert.deepEqual(await ham(e.ist), [2, 0]);
    await denge();
  });
  test('K17: eksisi başka istasyondaysa buraya gönderilmez', async () => {
    const e = await kapanan(3);
    await ret(yolla(e, 1, { hedef: yer.freze }), /seçilen istasyonda bu hammaddeden eksiği yok/);
  });
  test('K18: aynı istasyonda iki kapanmış iş; her biri yalnız kendi eksisini kapatır', async () => {
    const a = await kapanan(3);
    const b = await kapanan(2, 'iptal', { ist: a.ist, parti: a.parti });
    assert.deepEqual(await ham(a.ist), [0, -5]);
    const t = await gecti(yolla(a, 3));
    await ret(yolla(b, 3), EN_COK(2));
    const u = await gecti(yolla(b, 2));
    await alindi(u, 2);
    assert.deepEqual(await ham(a.ist), [0, -3]);
    await alindi(t, 3);
    assert.deepEqual(await ham(a.ist), [0, 0]);
    await denge();
  });
  test('K10, K22: üstüne katılmış kolun hurdasından doğan eksi üst işin adıyla görünür ve kapanır; kolun adıyla gönderilmez', async () => {
    const e = await isAc(3, await istasyon('talasli'));
    await basla(e.id);
    const k = await ayir(e.id, 1);
    await karar(k, 'hurda');
    assert.deepEqual(await ham(e.ist), [0, -1]);
    for (const id of [e.id, k.kol]) await durumYaz(id, 'iptal');
    await ret(yolla({ ...e, id: k.kol }, 1), /emir kapalı/);
    await alindi(await gecti(yolla(e, 1)), 1);
    assert.deepEqual(await ham(e.ist), [0, 0]);
    await denge();
  });
  test('K13: depo satırında kapanmış iş yalnız eksisi varken, eksisi kadar görünür', async () => {
    await yeniFreze();
    const e = await kapanan(3);
    const satirlar = async () => (await olur(istek<{ satirlar: { malzemeId: number; uretimEmriId: number | null; miktar: string; kapaliIs?: string }[] }>('yonetici', 'GET', `/stok/teslim-kutusu/yerdeki-stok?konumId=${String(yer.depo.konum)}`)))
      .satirlar.filter((x) => x.malzemeId === yer.hm).map((x) => [x.uretimEmriId, Number(x.miktar), x.kapaliIs]);
    assert.deepEqual(await satirlar(), [[null, 40, undefined], [e.id, 3, 'bitti']]);
    const t = await gecti(yolla(e, 2));
    assert.deepEqual(await satirlar(), [[null, 38, undefined], [e.id, 1, 'bitti']]);
    await alindi(t, 2);
    await alindi(await gecti(yolla(e, 1)), 1);
    assert.deepEqual(await satirlar(), [[null, 37, undefined]]);
  });
});
