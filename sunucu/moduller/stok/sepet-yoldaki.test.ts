// 5244: yoldaki teslime ayrılan mal, arabadan "Taşı" ve "Stoktan düş" ile ikinci kez alınmaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import type { Teslim } from './karar-eksisi-ortak.test.ts';
import { kararEksisiOrtami } from './karar-eksisi-ortak.test.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';

describe('stok: sepetten alınan yoldaki mal (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { yer, alindi, emirAc, gonder, istek, o, op10, yeniFreze } = kararEksisiOrtami('stok_sepet_yoldaki');
  type Cevap = { durum: number; govde: { mesaj?: string; kod?: string; teslim?: Teslim; satirlar?: { id: number; malzemeId: number; miktar: string }[] } };
  const uc = (yol: string, g: object): Promise<Cevap> => istek('yonetici', 'POST', yol, g);
  const tamam = async (c: Promise<Cevap>): Promise<Cevap['govde']> => { const x = await c; assert.equal(x.durum, 200, JSON.stringify(x.govde)); return x.govde; };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  let [goz, goz2, zemin] = [0, 0, 0];
  const gozAc = (): Promise<number> => tek("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-Y' || (SELECT count(*) FROM stok_konum), 'depo_zemini' FROM stok_depo WHERE kod = 'ANA' RETURNING id::int AS id");
  beforeEach(async () => {
    await yeniFreze();
    await o().sahip.sorgu('DELETE FROM stok_sepet_satiri');
    [goz, goz2, zemin] = [await gozAc(), await gozAc(), await gozAc()];
  });
  const gir = async (miktar: string, konum = goz, malzeme = yer.hm): Promise<number> => {
    await tamam(uc('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: malzeme, miktar, konumId: konum }] }));
    return tek('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [malzeme]);
  };
  const ekle = (miktar: string, g: { konum?: number; parti?: number; malzeme?: number } = {}) => tamam(uc('/stok/sepet/satir-ekle', {
    malzemeId: g.malzeme ?? yer.hm, miktar, ...(g.konum === undefined ? {} : { kaynakKonumId: g.konum, partiId: g.parti }) }));
  const yolla = (miktar: string, parti: number, konum = goz): Promise<Cevap> => uc('/stok/teslimler/gonder', {
    malzemeId: yer.hm, miktar, statuId: null, partiId: parti, kaynak: { konumId: konum }, hedef: { istasyonId: yer.freze.id }, not: null, kaynakKimligi: randomUUID() });
  const al = (t: Teslim, miktar: string): Promise<Cevap> => uc(`/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: miktar });
  const kalan = async (konum = goz, malzeme = yer.hm): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [malzeme, konum]))!.m;
  const yollar = {
    'Taşı': (ek: object = {}) => uc('/stok/sepet/teslim-et', { hedefKonumId: zemin, ...ek }),
    'Stoktan düş': (ek: object = {}) => uc('/stok/sepet/stoktan-dus', { cikisNedeni: 'fire', ...ek }),
  };
  const sepette = async (): Promise<number[]> => (await o().sahip.sorgu<{ m: number }>('SELECT miktar::float AS m FROM stok_sepet_satiri ORDER BY id')).map((x) => x.m);
  const ret = (c: Cevap, desen: RegExp): void => { assert.equal(c.durum, 400, JSON.stringify(c.govde)); assert.match(c.govde.mesaj ?? '', desen); };

  for (const [ad, al2] of Object.entries(yollar)) for (const yeri of [true, false]) {
    const kur = async (miktar = '7.5'): Promise<{ parti: number; t: Teslim }> => {
      const parti = await gir('17.5');
      await ekle(miktar, yeri ? { konum: goz, parti } : {});
      return { parti, t: (await tamam(yolla('15', parti))).teslim! };
    };
    const ek = `${ad}, yeri ${yeri ? 'seçili' : 'seçilmemiş'}`;
    test(`${ek}: yoldaki mal alınmaz, eksi onayı da açmaz; satır arabada kalır ve teslim tam alınır`, async () => {
      const { t } = await kur();
      for (const g of [{}, { eksiOnay: true }]) ret(await al2(g), /ORN-Y.*Burada 2\.5(00)? serbest var \(15(\.000)? yolda\); fazlası yoldaki teslime ayrılmış/);
      assert.deepEqual([await kalan(), await sepette()], [17.5, [7.5]]);
      await tamam(al(t, '15'));
      assert.equal(await kalan(), 2.5);
    });
    test(`${ek}: serbest kadarı ve miktarı azaltılan satır geçer`, async () => {
      const { t } = await kur();
      assert.equal((await al2()).durum, 400);
      const satir = (await istek<{ satirlar: { id: number }[] }>('yonetici', 'GET', '/stok/sepet')).govde.satirlar[0]!;
      await tamam(uc(`/stok/sepet/satirlar/${String(satir.id)}/degistir`, { miktar: '2.5' }));
      await tamam(al2());
      assert.equal(await kalan(), 15);
      await tamam(al(t, '15'));
    });
    test(`${ek}: teslim iptal edilince ya da alınınca yoldaki engel kalkar`, async () => {
      const { t } = await kur();
      await tamam(uc(`/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }));
      await tamam(al2());
      assert.equal(await kalan(), 10);
      await o().sahip.sorgu('DELETE FROM stok_sepet_satiri');
      await yeniFreze();
      const ikinci = await kur();
      await tamam(al(ikinci.t, '15'));
      assert.deepEqual([(await al2()).durum, (await al2({ eksiOnay: true })).durum], [409, 200], 'yolda mal yokken yetmeyen satır eksi onayı ister');
      assert.equal(await kalan(), -5);
    });
    test(`${ek}: aynı anda gelen gönderim ile alma aynı malı iki kez almaz`, async () => {
      const parti = await gir('17.5');
      for (const once of ['gonder', 'al'] as const) {
        await o().sahip.sorgu('DELETE FROM stok_sepet_satiri');
        await ekle('7.5', yeri ? { konum: goz, parti } : {});
        // Göz satırı başka işlemde kilitliyken iki komut da sıraya girer.
        const c: Promise<Cevap>[] = [];
        await o().sahip.tx(async (db) => {
          await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 FOR UPDATE', [yer.hm, goz]);
          const pid = (await db.tek<{ p: number }>('SELECT pg_backend_pid() AS p'))!.p;
          const isler = [() => yolla('15', parti), () => al2()];
          if (once === 'al') isler.reverse();
          for (const [i, is] of isler.entries()) { c.push(is()); await kilitteBekleyenler(o().sahip, pid, i + 1); }
        });
        const sonuc = await Promise.all(c);
        assert.deepEqual(sonuc.map((x) => x.durum).sort(), [200, 400], JSON.stringify(sonuc.map((x) => x.govde)));
        const [ilk] = sonuc;
        if (once === 'gonder' && ilk!.durum === 200) await tamam(uc(`/stok/teslimler/${String(ilk!.govde.teslim!.id)}/iptal-et`, { surum: ilk!.govde.teslim!.surum }));
      }
    });
  }

  test('yeri seçilmemiş satır yoldakini atlayıp serbest duran gözden alır', async () => {
    const parti = await gir('17.5');
    await gir('8', goz2);
    await ekle('7.5');
    await tamam(yolla('17.5', parti));
    await tamam(yollar['Taşı']());
    assert.deepEqual([await kalan(), await kalan(goz2), await kalan(zemin)], [17.5, 0.5, 7.5]);
  });
  test('yeri seçili ve seçilmemiş satır aynı serbesti bir kez sayar', async () => {
    const parti = await gir('17.5');
    await ekle('3', { konum: goz, parti });
    await ekle('4');
    await tamam(yolla('12.5', parti));
    ret(await yollar['Taşı']({ eksiOnay: true }), /yoldaki teslime/);
    await o().sahip.sorgu('UPDATE stok_sepet_satiri SET miktar = 2 WHERE miktar = 4');
    await tamam(yollar['Taşı']());
    assert.equal(await kalan(), 12.5);
  });
  test('aynı göz ve lottan iki yeri seçili satır serbesti birlikte aşamaz', async () => {
    const parti = await gir('17.5');
    await ekle('3', { konum: goz, parti });
    // Aynı yerden ikinci satır ancak isteğe bağlıyken ayrı durur; bağsızı ilk satıra eklenir.
    await o().sahip.sorgu("WITH i AS (INSERT INTO stok_malzeme_istegi (no, kaynak_kimligi, malzeme_id, miktar, kisi_id) SELECT 'MI-ORN-5244', 'mi-orn-5244', malzeme_id, 3, kisi_id FROM stok_sepet_satiri RETURNING id) UPDATE stok_sepet_satiri SET istek_id = (SELECT id FROM i)");
    await ekle('3', { konum: goz, parti });
    assert.deepEqual(await sepette(), [3, 3]);
    await tamam(yolla('12.5', parti));
    ret(await yollar['Taşı']({ eksiOnay: true }), /yoldaki teslime/);
    assert.equal(await kalan(), 17.5);
  });
  test('tarihi geçmiş lotun yoldaki teslimi, yeri seçilmemiş satırın eksi onayını kapatmaz', async () => {
    const eski = await gir('10');
    await gir('4');
    await ekle('6');
    await tamam(yolla('5', eski));
    await o().sahip.sorgu("INSERT INTO stok_parti_son_kullanma (parti_id, son_kullanma, kisi_id) SELECT $1, '2000-01-01', min(id) FROM kisi", [eski]);
    const ilk = await yollar['Taşı']();
    assert.equal(ilk.durum, 409, JSON.stringify(ilk.govde));
    assert.match(ilk.govde.mesaj ?? '', /mevcut 4/);
  });
  test('sepette iki malzeme varken ret yoldaki malzemeyi ve gözü yazar; onay istenmez, öteki de taşınmaz', async () => {
    const eskiHm = yer.hm;
    await gir('1');
    await ekle('3');
    await yeniFreze();
    const parti = await gir('17.5');
    await ekle('7.5', { konum: goz, parti });
    await tamam(yolla('15', parti));
    const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [goz]))!.kod;
    for (const g of [{}, { eksiOnay: true }]) ret(await yollar['Taşı'](g), new RegExp(`ORN hammadde \\(${kod}\\)`));
    assert.deepEqual([await kalan(goz, eskiHm), await kalan()], [1, 17.5]);
  });
  test('aynı gözdeki başka lotun yoldaki teslimi engellemez', async () => {
    const parti = await gir('10');
    const oteki = await gir('5');
    await ekle('8', { konum: goz, parti });
    await tamam(yolla('5', oteki));
    await tamam(yollar['Taşı']());
    assert.deepEqual([await kalan(), await kalan(zemin)], [7, 8]);
  });
  test('yalnız istasyondan ya da işlenmiş hâliyle yolda olan mal, yeri seçilmemiş satırın eksi onayını kapatmaz', async () => {
    const e = await emirAc(3);
    await op10(e, 3);
    await alindi(await gonder(e, 3, { hedef: { konumId: goz } }), 3);
    await gonder(e, 3, { kaynak: { konumId: goz } });
    await gir('1');
    await ekle('3');
    const ilk = await yollar['Taşı']();
    assert.equal(ilk.durum, 409, JSON.stringify(ilk.govde));
    await tamam(yollar['Taşı']({ eksiOnay: true }));
    assert.equal(await kalan(zemin), 3);
  });
});
