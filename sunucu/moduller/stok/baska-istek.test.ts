import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import type { IsMalzemeleriCevabi, UretimHazirligiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kararEksisiOrtami, type Emir, type Teslim } from './karar-eksisi-ortak.test.ts';

// 5250: işin adımı için kim istemiş olursa olsun gelecek malzeme düşülür; terminal aynı malzemeyi ikinci kez istemez. Veriler uydurmadır.
describe('stok: aynı işe ikinci malzeme isteği açılmaz (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, basla, ekle, emirAc, gonder, istek, o, olur, yeniFreze } = kararEksisiOrtami('stok_baska_istek');
  beforeEach(yeniFreze);
  type Is = Emir;
  const kur = (adet = 4, g = {}): Promise<Is> => emirAc(adet, { hamYeri: yer.depo, ...g });
  const hazirla = (e: Is) => istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/uretim-emirleri/${String(e.id)}/malzeme-hazirla`, { kaynakKimligi: randomUUID() });
  const terminal = (e: Is) => istek<UretimHazirligiCevabi & { mesaj?: string }>('yonetici', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e.id, istasyonId: e.ist.id });
  const isinMalzemesi = (e: Is) => istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste', { istasyonId: e.ist.id, uretimEmriId: e.id, opNo: 10, malzemeId: yer.hm, kaynakKonumId: null, buEmrin: null, kaynakKimligi: randomUUID() });
  const elle = (e: Is, miktar: string, istasyonId: number | null = e.ist.id, kaynakIstasyonId: number | null = null) => istek('yonetici', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: yer.hm, miktar, istasyonId, kaynakIstasyonId, uretimEmriId: e.id, not: null, kaynakKimligi: randomUUID() });
  const istekler = async (id: number) => o().sahip.sorgu<{ id: number; no: string; miktar: number; durum: string; surum: number }>(
    'SELECT id, no, miktar::float8 AS miktar, durum, surum FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 ORDER BY id', [id]);
  const acik = async (id: number): Promise<number[]> => (await istekler(id)).filter((x) => x.durum !== 'iptal' && x.durum !== 'teslim').map((x) => x.miktar);
  const satiri = async (e: Is) => (await olur(istek<IsMalzemeleriCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(e.ist.id)}`))).isler.find((x) => x.uretimEmriId === e.id)!.malzemeler.find((x) => x.malzemeId === yer.hm)!;

  test('depo hazırlarken operatör başlatır: tek istek, var olan gösterilir', async () => {
    const e = await kur();
    assert.equal((await hazirla(e)).durum, 200);
    const t = await olur(terminal(e));
    const [ilk] = await istekler(e.id);
    assert.deepEqual([await acik(e.id), t.eksikler.map((x) => x.istek?.no)], [[4], [ilk!.no]]);
    const ikinci = await isinMalzemesi(e);
    await basla(e.id);
    assert.deepEqual([ikinci.durum, await acik(e.id)], [409, [4]]);
    assert.equal((await satiri(e)).istek?.no, ilk!.no);
  });
  test('ters sıra: terminal isteği varken depo hazırlamaz', async () => {
    const e = await kur();
    await olur(terminal(e));
    assert.deepEqual([(await hazirla(e)).durum, await acik(e.id)], [409, [4]]);
  });
  test('elle istenen 1 düşülür, kalan 3 istenir', async () => {
    const e = await kur();
    assert.equal((await elle(e, '1')).durum, 200);
    assert.deepEqual([(await satiri(e)).istenen, (await satiri(e)).istek], ['1', null]);
    assert.equal((await isinMalzemesi(e)).durum, 200);
    assert.deepEqual(await acik(e.id), [1, 3]);
    await olur(terminal(e));
    assert.deepEqual([await acik(e.id), (await satiri(e)).istek?.no], [[1, 3], (await istekler(e.id))[1]!.no], 'terminalin kendi isteği gösterilir');
  });
  for (const yol of ['iptal-et', 'reddet'] as const) test(`${yol === 'reddet' ? 'reddedilen' : 'iptal edilen'} istek düşülmez`, async () => {
    const e = await kur();
    await olur(yol === 'reddet' ? elle(e, '4', e.ist.id, yer.freze.id) : hazirla(e));
    const [i] = await istekler(e.id);
    await olur(istek('alan', 'POST', `/stok/malzeme-istekleri/${String(i!.id)}/${yol}`, { surum: i!.surum, ...(yol === 'reddet' ? { neden: 'ORN red' } : {}) }));
    await olur(terminal(e));
    assert.deepEqual([(await istekler(e.id)).length, await acik(e.id)], [2, [4]]);
  });
  test('başka işin isteği düşülmez', async () => {
    const a = await kur(); const b = await kur();
    await hazirla(a);
    await olur(terminal(b));
    assert.deepEqual([await acik(a.id), await acik(b.id)], [[4], [4]]);
  });
  test('başka istasyona istenen düşülmez, istasyonsuz istenen düşülür; gereğinden çok istenince yenisi açılmaz', async () => {
    const [a, b, c] = [await kur(10), await kur(10), await kur(10)];
    await olur(elle(a, '4', yer.freze.id)); await olur(terminal(a));
    await olur(elle(b, '4', null)); await olur(terminal(b));
    await olur(elle(c, '25')); await olur(terminal(c));
    assert.deepEqual([await acik(a.id), await acik(b.id), await acik(c.id)], [[4, 10], [4, 6], [25]]);
    assert.equal((await isinMalzemesi(c)).durum, 409);
  });
  test('başka adıma istenen düşülmez: aynı malzemeyi iki adım isterken istek birinindir', async () => {
    const e = await kur(4, { op20Ham: true });
    await olur(elle(e, '4', yer.freze.id));
    await olur(terminal(e));
    assert.deepEqual(await acik(e.id), [4, 4]);
    const f = await kur(4, { op20Ham: true });
    await olur(elle(f, '4', null));
    const op20 = (await olur(istek<IsMalzemeleriCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(yer.freze.id)}`))).isler.find((x) => x.uretimEmriId === f.id && x.opNo === 20)?.malzemeler.find((x) => x.malzemeId === yer.hm);
    assert.deepEqual([(await satiri(f)).istek?.no, op20?.istek, op20?.istenen], [(await istekler(f.id))[0]!.no, null, undefined]);
  });
  // Depodan istasyona hammadde yola çıkar.
  const gonderilir = async (e: Is, miktar: number, istekId?: number): Promise<Teslim> => gonder(e, miktar, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id }, ...(istekId === undefined ? {} : { istekId }) });
  test('isteksiz yola çıkan 4 düşülür: başlatınca da "malzeme iste" de 6 ister', async () => {
    for (const yol of [terminal, isinMalzemesi, (e: Is) => basla(e.id)]) {
      const e = await kur(10);
      const t = await gonderilir(e, 4);
      await yol(e);
      assert.deepEqual(await acik(e.id), [6]);
      await alindi(t, 4);
      await olur(terminal(e));
      assert.deepEqual(await acik(e.id), [6]);
    }
  });
  test('elle 4 istenip 2 si yoldayken 6 istenir; 2 si alınınca toplam yine 10', async () => {
    const e = await kur(10);
    await olur(elle(e, '4'));
    const t = await gonderilir(e, 2, (await istekler(e.id))[0]!.id);
    await olur(terminal(e));
    assert.deepEqual(await acik(e.id), [4, 6]);
    await alindi(t, 2);
    await olur(terminal(e));
    assert.deepEqual([...await acik(e.id)].sort((x, y) => x - y), [2, 6]);
  });
  test('hazırlanan 10 un 7 si alınınca yalnız 3 lük kalan durur; istekten çok gönderilen de düşer', async () => {
    const e = await kur(10);
    await olur(hazirla(e));
    await alindi(await gonderilir(e, 10, (await istekler(e.id))[0]!.id), 7);
    await olur(terminal(e));
    assert.deepEqual(await acik(e.id), [3]);
    const b = await kur(10);
    await olur(elle(b, '4'));
    await gonderilir(b, 6, (await istekler(b.id))[0]!.id);
    await olur(terminal(b));
    assert.deepEqual(await acik(b.id), [4, 4]);
  });
  test('istasyondaki 2 ve elle istenen 3 düşülür: "malzeme iste" 5 ister', async () => {
    const e = await kur(10);
    await alindi(await gonderilir(e, 2), 2);
    await olur(elle(e, '3'));
    await olur(isinMalzemesi(e));
    assert.deepEqual(await acik(e.id), [3, 5]);
  });
  test('otomatik istek kapalıyken istek açılmaz, başkasının isteği gösterilir', async () => {
    const [a, b] = [await kur(), await kur()];
    await olur(hazirla(a));
    await ekle("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-otomatik-malzeme-istegi', 'false', min(id) FROM kisi RETURNING 1 AS id");
    try {
      const [ta, tb] = [await olur(terminal(a)), await olur(terminal(b))];
      assert.deepEqual([ta.eksikler.map((x) => x.istek?.no), await acik(a.id), tb.eksikler.map((x) => x.istek), await acik(b.id)], [[(await istekler(a.id))[0]!.no], [4], [null], []]);
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.terminal-otomatik-malzeme-istegi'"); }
  });
  test('kesirli birimle tek istek', async () => {
    const e = await kur(4, { birim: '1.6666' });
    await hazirla(e); await olur(terminal(e));
    assert.deepEqual(await acik(e.id), [6.667]);
  });
});
