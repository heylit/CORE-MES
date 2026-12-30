import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BaskaIsPayi, SepetCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { isinLotuYollari, onayi } from './isin-lotu-yollari-ortak.test.ts';
import { lotuVerileninKalani } from './kurallar.ts';

// 5594 dilim 2b: stoktan ayırma isteğiyle açılmış iş, mal kabulden sonra kendi depodaki lotunun karşılığını ayrılmış gösterir. O ayırma lotun
// kendisidir; lot başka işe verilirken yine sorulur. Veriler uydurmadır.
describe('stok: depodaki lotu kendisine ayrılmış görünen iş (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = hataliElleOrtami('stok_acik_lot_ayrilan', { lotlu: true });
  const { s, depoda, bekleyenIs, bekle, kabul, ayrilan, yanlisAyir, dagit, isinkiler, eksi, goz, partisi, ver } = isinLotuYollari(t);
  const sorulan = (c: Awaited<ReturnType<typeof ver>>): [number, number][] => (c.soru ?? []).map((x) => [x.uretimEmriId, Number(x.miktar)]);
  const sonTeslim = async (is: number) => (await s().tek<{ id: number; surum: number }>('SELECT id::int, surum FROM stok_teslim WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [is]))!;
  // 45'i depoda, mal kabulden sonra tamamı kendisine ayrılmış görünen iş.
  const ayrilmis = async (gelen = '1'): Promise<Dizi> => {
    const a = await depoda('45');
    await bekle(a.id, 1);
    await kabul(a.ham, gelen);
    assert.deepEqual(await ayrilan(a.ham, a.id), [45]);
    return a;
  };
  const kayitlar = (m: number) => s().sorgu<{ is: number; tur: string; m: number; neden: string | null }>(
    "SELECT uretim_emri_id AS is, tur, miktar::float8 AS m, neden FROM stok_rezerve_kaydi WHERE malzeme_id = $1 AND tur = 'kaldir' ORDER BY id", [m]);
  type Yanit = { durum: number; govde: { mesaj?: string; hareketIdler?: number[]; ayrinti?: { baskaIs?: BaskaIsPayi[] } } };
  test('hesap: işin eksileni ve ayrılanından düşecek', () => {
    const h = (g: { lotta?: bigint; gereken?: bigint | null; ayrilan?: bigint; firmada?: bigint; baska?: bigint; giden?: bigint; alan?: [bigint, bigint] }): [number, number] => {
      const k = lotuVerileninKalani({
        lotta: g.lotta ?? 45n, gereken: g.gereken === undefined ? 45n : g.gereken, ayrilan: g.ayrilan ?? 45n, firmada: g.firmada ?? 0n, baskaKarsilik: g.baska ?? 0n, giden: g.giden ?? 45n,
        alan: { gereken: g.alan?.[0] ?? 45n, ayrilan: g.alan?.[1] ?? 0n },
      });
      return [Number(k.eksilen), Number(k.dusecek)];
    };
    assert.deepEqual(h({}), [45, 45], 'ayrılan lotun kendisi');
    assert.deepEqual(h({ giden: 20n }), [20, 20]);
    assert.deepEqual(h({ baska: 1n }), [44, 44], 'lottan başka karşılığı kadar eksilmez');
    assert.deepEqual(h({ baska: 45n }), [0, 0], 'ayrıca ayrılmış malzeme');
    assert.deepEqual(h({ alan: [45n, 45n] }), [0, 0], 'alan işin fazla kalan ayrılanı karşılar');
    assert.deepEqual(h({ alan: [90n, 45n] }), [45, 45], 'alan iş ayrılanını da kullanacaksa karşılamaz');
    assert.deepEqual(h({ alan: [0n, 30n], giden: 20n }), [0, 0]);
    assert.deepEqual(h({ ayrilan: 0n, baska: 45n }), [45, 0], 'ayrılmamış serbest malzeme işin sayılmaz');
    assert.deepEqual(h({ lotta: 60n, giden: 15n }), [0, 0], 'ihtiyaçtan fazlası');
    assert.deepEqual(h({ lotta: 60n, giden: 25n }), [10, 10]);
    assert.deepEqual(h({ gereken: 90n, ayrilan: 90n, baska: 45n }), [45, 45], 'yarısı lotta, yarısı rafta');
    assert.deepEqual(h({ gereken: 0n, ayrilan: 0n }), [0, 0], 'hepsini sayan iş');
    assert.deepEqual(h({ gereken: null, ayrilan: 0n, giden: 15n }), [15, 0], 'muadil');
    assert.deepEqual(h({ lotta: 15n, ayrilan: 30n, firmada: 30n, giden: 15n }), [15, 0], 'firmadaki depodaki lotu karşılamaz');
    assert.deepEqual(h({ baska: -5n }), [45, 45]);
  });
  // Kabulde gelen 1 kg bekleyen C'ye ayrılır; C tamamını lottan alınca o 1 kg boşa çıkar ve A'nın eksiğinden düşer.
  for (const [miktar, kalan, eksilen] of [['45', 0, 44], ['20', 25, 20]] as const) test(`mal kabulden sonra ${miktar} verilirken sorulur, onaylanınca gider`, async () => {
    const a = await depoda('45'), c = await bekleyenIs(a.ham);
    await bekle(a.id, 1);
    await kabul(a.ham, '1');
    assert.deepEqual(await ayrilan(a.ham, a.id), [45]);
    const v = await ver('teslim', a, c, miktar);
    assert.deepEqual([v.durum, sorulan(v)], [409, [[a.id, eksilen]]], v.mesaj);
    const d = await v.onayla(onayi(v));
    assert.equal(d.durum, 200, d.mesaj);
    assert.deepEqual([await isinkiler(a.ham, a.id), await isinkiler(a.ham, c.id)], [[kalan], [Number(miktar)]]);
  });
  test('bir kısmını almış işin depodaki lotu sorulmadan gitmez', async () => {
    const a = await depoda('45'), b = { ...await bekleyenIs(a.ham), ham: a.ham }, c = await bekleyenIs(a.ham);
    for (const [miktar, al] of [['11', true], ['19', false]] as const) {
      const v = await ver('teslim', a, b, miktar);
      assert.equal((await v.onayla(onayi(v))).durum, 200);
      const x = await sonTeslim(b.id);
      const g = al ? await t.istek('operator', 'POST', `/stok/teslimler/${String(x.id)}/teslim-al`, { surum: x.surum, alinan: miktar })
        : await t.istek('yonetici', 'POST', `/stok/teslimler/${String(x.id)}/iptal-et`, { surum: x.surum });
      assert.equal(g.durum, 200);
    }
    await dagit(a.ham);
    // B'nin istasyonda 11'i, depoda 19'u var; 6'sı giderse eksiği 6 artar.
    assert.deepEqual(sorulan(await ver('teslim', b, c, '6')), [[b.id, 6]]);
  });
  test('onaysız işin ayrılanı değişmez; onayla verilen kadar düşer ve kaydı yazılır', async () => {
    const a = await ayrilmis(), b = await bekleyenIs(a.ham);
    const v = await ver('teslim', a, b, '20');
    assert.deepEqual([v.durum, await ayrilan(a.ham, a.id), await kayitlar(a.ham)], [409, [45], []]);
    assert.equal((await v.onayla(onayi(v))).durum, 200);
    const [k, ...oteki] = await kayitlar(a.ham);
    // Kabulde gelen 1 kg ayrılanın karşılığı olarak kalır; iş kabulden sonra açıldı.
    assert.deepEqual([await ayrilan(a.ham, a.id), k?.is, k?.m, oteki, await eksi(a.ham)], [[26], a.id, 19, [], 0]);
    assert.match(k?.neden ?? '', /işine verildi$/u);
  });
  for (const yol of ['istek', 'araba', 'kisi', 'okut'] as const) test(`${yol}: ayrılmış görünen lot sorulur, onayla gider`, async () => {
    const a = await ayrilmis(), b = await bekleyenIs(a.ham);
    const v = await ver(yol, a, b, '20');
    assert.deepEqual([v.durum, v.soru?.map((x) => x.uretimEmriId)], [409, [a.id]], v.mesaj);
    const d = await v.onayla(onayi(v));
    assert.equal(d.durum, 200, d.mesaj);
    assert.deepEqual([await isinkiler(a.ham, a.id), await isinkiler(a.ham, b.id), await t.toplam(a.ham)], [[25], [20], 46]);
  });
  test('"Üretime sarf" malzemeden ve sepetten sorar, onayla düşer; sarf olmayan çıkış ayrılana dokunmaz', async () => {
    for (const sepetten of [false, true]) {
      const a = await ayrilmis(), b = await bekleyenIs(a.ham), konumId = await goz(), partiId = await partisi(a.ham, konumId, a.id);
      if (sepetten) {
        await s().sorgu('DELETE FROM stok_sepet_satiri');
        const c = await t.istek<SepetCevabi>('yonetici', 'POST', '/stok/sepet/satir-ekle', { malzemeId: a.ham, kaynakKonumId: konumId, partiId, miktar: '20' });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      }
      const sarf = (ek: object): Promise<Yanit> => (sepetten
        ? t.istek<Yanit['govde']>('yonetici', 'POST', '/stok/sepet/stoktan-dus', { cikisNedeni: 'uretime_sarf', uretimEmriId: b.id, aciklama: '', ...ek })
        : t.istek<Yanit['govde']>('yonetici', 'POST', '/stok/cikis', { malzemeId: a.ham, konumId, partiId, miktar: '20', cikisNedeni: 'uretime_sarf', uretimEmriId: b.id, ...ek }));
      const fire = await sarf({ cikisNedeni: 'fire' });
      assert.deepEqual([fire.durum === 200, fire.govde.ayrinti?.baskaIs, await ayrilan(a.ham, a.id)], [false, undefined, [45]], fire.govde.mesaj);
      const c = await sarf({}), soru = c.govde.ayrinti?.baskaIs ?? [];
      assert.deepEqual([c.durum, soru.map((x) => x.uretimEmriId), await ayrilan(a.ham, a.id)], [409, [a.id], [45]], c.govde.mesaj);
      const d = await sarf({ baskaIsOnayi: onayi({ soru }) });
      assert.equal(d.durum, 200, d.govde.mesaj);
      assert.deepEqual([await isinkiler(a.ham, a.id), await ayrilan(a.ham, a.id), await eksi(a.ham)], [[25], [26], 0]);
      if (sepetten) continue;
      const g = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${String(d.govde.hareketIdler![0])}/geri-al`, {});
      assert.equal(g.durum, 200, g.govde.mesaj);
      await dagit(a.ham);
      // Dönen 20 A'nın lotundadır: ona korunur; B'ye yalnız kabulde gelen 1 kg ayrılır.
      assert.deepEqual([await isinkiler(a.ham, a.id), await ayrilan(a.ham, a.id, b.id), await eksi(a.ham)], [[45], [45, 1], 0]);
    }
  });
  test('üçüncü işe ayrılmış malzeme onayla da verilmez', async () => {
    const a = await ayrilmis(), b = await bekleyenIs(a.ham), c = await bekleyenIs(a.ham);
    await yanlisAyir(a.ham, c.id, 45);
    const v = await ver('teslim', a, b, '20');
    assert.ok([400, 409].includes(v.durum) && v.soru === null, v.mesaj);
    assert.deepEqual(await ayrilan(a.ham, a.id, c.id), [45, 45]);
  });
  test('ayrılmış görünen lot iki işe, onayla, aynı anda; 10 tur: fazlası verilmez, ayrılan toplamı aşmaz', async () => {
    for (let n = 0; n < 10; n += 1) {
      const a = await ayrilmis(), [b, c] = [await bekleyenIs(a.ham), await bekleyenIs(a.ham)];
      const [p, q] = [await ver('teslim', a, b, '30'), await ver('teslim', a, c, '30')];
      const l = await Promise.all([p.onayla(onayi(p)), q.onayla(onayi(q))]);
      assert.equal(l.filter((x) => x.durum === 200).length, 1, JSON.stringify(l.map((x) => x.mesaj)));
      const toplamAyrilan = (await ayrilan(a.ham, a.id, b.id, c.id)).reduce((x, y) => x + y, 0);
      assert.deepEqual([await isinkiler(a.ham, a.id), await eksi(a.ham), await t.toplam(a.ham), toplamAyrilan <= 46], [[15], 0, 46, true]);
    }
  });
  test('lot iki yerde dururken iki işe aynı anda sarf; 20 tur: ayrılan bir kez düşer, ikisi de geçer', async () => {
    const goz2 = await t.istek<{ konum: { id: number } }>('yonetici', 'POST', '/stok/konumlar', { tur: 'depo_zemini', kod: 'ORN-Z-9', ad: null });
    assert.equal(goz2.durum, 200, JSON.stringify(goz2.govde));
    for (let n = 0; n < 20; n += 1) {
      const a = await ayrilmis('10'), [b, c] = [await bekleyenIs(a.ham), await bekleyenIs(a.ham)];
      const yerler = [await goz(), goz2.govde.konum.id] as const, partiId = await partisi(a.ham, yerler[0], a.id);
      const x = await t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/tasima', { malzemeId: a.ham, kaynakKonumId: yerler[0], partiId, hedefKonumId: yerler[1], miktar: '20', aciklama: null });
      assert.equal(x.durum, 200, x.govde.mesaj);
      const al = (konumId: number, is: number, miktar: string) => t.istek<Yanit['govde']>('yonetici', 'POST', '/stok/cikis',
        { malzemeId: a.ham, konumId, partiId, miktar, cikisNedeni: 'uretime_sarf', uretimEmriId: is, baskaIsOnayi: [{ uretimEmriId: a.id, miktar: '45' }] });
      const l = await Promise.all([al(yerler[0], b.id, '25'), al(yerler[1], c.id, '20')]);
      assert.deepEqual([l.map((y) => y.durum), await ayrilan(a.ham, a.id), (await kayitlar(a.ham)).reduce((y, k) => y + k.m, 0), await eksi(a.ham)], [[200, 200], [10], 35, 0], JSON.stringify(l.map((y) => y.govde.mesaj)));
    }
  });
});
