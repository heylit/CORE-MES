// 5280: alınmadan sayıldığı için sayıldığı yere dönen parça, teslimin gittiği yerde hiç durmaz. Teslim ve onu kapatan hareketler geri alınmaz;
// yazı düşecek sayım aramaz, kalanın yeni teslimle gideceğini söyler. Rota: OP 10 torna, OP 20 ve OP 30 freze.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';
import type { Emir, Teslim } from './karar-eksisi-ortak.test.ts';

describe('stok: sayıldığı yere dönen parçanın teslimi (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { istasyon, yer, alindi, basla, denge, emirAc, gonder, istek, o, op10, say, yeniFreze } = ayrilanParcaOrtami('stok_donen_teslim');
  beforeEach(yeniFreze);

  type Ret = { mesaj?: string };
  type Yer = Awaited<ReturnType<typeof istasyon>>;
  const geri = (id: number) => istek<Ret>('yonetici', 'POST', `/stok/hareketler/${String(id)}/geri-al`, { neden: 'ORN', eksiOnay: true });
  const akistan = (id: number, g: object) => istek<Ret>('yonetici', 'POST', `/stok/hareketler/${String(id)}/akis-duzelt`, { neden: 'ORN düzeltme', eksiOnay: true, ...g });
  const tasimasi = async (t: Teslim) => (await o().vt.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_teslim WHERE id = $1', [t.id]))!.id;
  const numarasi = async (t: Teslim) => (await o().vt.tek<{ no: string }>('SELECT no FROM stok_teslim WHERE id = $1', [t.id]))!.no;
  const kodu = async (konum: number) => (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [konum]))!.kod;
  const kapananlar = async (t: Teslim) => (await o().vt.sorgu<{ id: number }>(
    "SELECT id::int AS id FROM stok_hareketi WHERE starts_with(aciklama, $1) ORDER BY id", [`Teslim ${await numarasi(t)} eksiyi kapattı`])).map((x) => x.id);
  // Yerde duran parça, hâl gözetmeden: [lotlu, lotsuz].
  const duran = async (malzeme: number, konum: number): Promise<[number, number]> => {
    const r = (await o().vt.tek<{ l: number; s: number }>(`SELECT COALESCE(sum(miktar) FILTER (WHERE parti_id IS NOT NULL), 0)::float AS l, COALESCE(sum(miktar) FILTER (WHERE parti_id IS NULL), 0)::float AS s
      FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2`, [malzeme, konum]))!;
    return [r.l, r.s];
  };
  const sayi = async () => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [yer.hm]))!.n;
  const redde = async (c: () => Promise<{ durum: number; govde: Ret }>): Promise<string> => {
    const once = [await denge(), await sayi()];
    const r = await c();
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.deepEqual([await denge(), await sayi()], once);
    return r.govde.mesaj ?? '';
  };
  const olur = async (c: Promise<{ durum: number; govde: Ret }>): Promise<void> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); };
  // Frezede duran parça.
  const frezede = async (adet: number): Promise<Emir> => {
    const e = await emirAc(adet);
    await op10(e, adet);
    await alindi(await gonder(e, adet), adet);
    return e;
  };
  const yolla = (e: Emir, m: number, hedef: Yer, kaynak: Yer = yer.freze) => gonder(e, m, { partiId: e.parti, kaynak: { konumId: kaynak.konum }, hedef: { konumId: hedef.konum } });
  // Frezeden hedefe 10 parça yola çıkar, yoldayken frezede sayılan sayılır, sonra alınır.
  const kur = async (g: { sayilan?: number; alinan?: number } = {}) => {
    const hedef = await istasyon('talasli');
    const e = await frezede(10);
    const t = await yolla(e, 10, hedef);
    await basla(e.id);
    await say(e.id, g.sayilan ?? 1);
    await alindi(t, g.alinan ?? 10);
    return { e, t, hedef, h: await tasimasi(t), freze: await kodu(yer.freze.konum) };
  };
  const YENI = (n: number, freze: string) => `Bu teslimin ${String(n)} parçası (${freze}) alınmadan sayıldığı için sayıldığı yere döndü. Teslim geri alınmaz; kalanı yeni teslimle gönderin.`;

  test('teslim de kapanışın her hareketi de aynı yolu söyler; sayım düşse de değişmez; yazının dediği yapılınca parça frezede sayılır', async () => {
    const { e, t, hedef, h, freze } = await kur();
    const kapanis = `Bu hareketi eksi kapatma yazdı, geri alınmaz ve düzeltilmez. Teslim ${await numarasi(t)}: 1 parçası (${freze}) alınmadan sayıldığı için sayıldığı yere döndü. Sayım yanlışsa sayımı düzeltin; teslim yanlışsa kalanı yeni teslimle gönderin.`;
    const kapananlari = await kapananlar(t);
    assert.equal(kapananlari.length, 3);
    for (const dusuk of [false, true]) {
      if (dusuk) await say(e.id, -1);
      assert.equal(await redde(() => geri(h)), YENI(1, freze));
      for (const id of kapananlari) assert.equal(await redde(() => geri(id)), kapanis);
      for (const g of [{ eylem: 'miktar', miktar: '2' }, { eylem: 'nereye', konumId: yer.depo.konum }]) await redde(() => akistan(h, g));
    }
    await alindi(await yolla(e, 9, yer.freze, hedef), 9);
    assert.deepEqual([await duran(yer.hm, yer.freze.konum), await duran(yer.hm, hedef.konum)], [[10, 0], [0, 0]]);
    assert.match(await redde(() => geri(h)), /döndü\. Geri alınacak bir şey kalmadı\.$/u);
    await say(e.id, 10);
    assert.deepEqual(await duran(yer.hm, yer.freze.konum), [10, 0]);
    await denge();
  });
  test('eksik alınan teslimde ve hepsi sayılmışken', async () => {
    const az = await kur({ alinan: 8 });
    assert.equal(await redde(() => geri(az.h)), YENI(1, az.freze));
    await yeniFreze();
    const hepsi = await kur({ sayilan: 10 });
    assert.equal(await redde(() => geri(hepsi.h)), `Bu teslimin 10 parçası (${hepsi.freze}) alınmadan sayıldığı için sayıldığı yere döndü. Geri alınacak bir şey kalmadı.`);
  });
  test('kalanın bir kısmı başka yere gitmişse önce o hareket; geri alınınca yeni teslim', async () => {
    const { e, hedef, h, freze } = await kur();
    const ileri = await yolla(e, 4, await istasyon('talasli'), hedef);
    await alindi(ileri, 4);
    assert.equal(await redde(() => geri(h)), 'Bu teslimin 4 parçası bu yerde aynı lotla durmuyor; önce sonraki hareketi geri alın.');
    await olur(geri(await tasimasi(ileri)));
    assert.equal(await redde(() => geri(h)), YENI(1, freze));
  });
  test('hammaddede birimiyle yazar; elle çıkış varsa önce o, geri alınınca yeni teslim', async () => {
    const e = await emirAc(10, { hamYeri: yer.depo });
    const hedef = await istasyon('talasli');
    await alindi(await gonder(e, 10, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id } }), 10);
    const t = await gonder(e, 10, { statuId: null, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: hedef.id } });
    await basla(e.id);
    await say(e.id, 1);
    await alindi(t, 10);
    const h = await tasimasi(t);
    const yeni = `Bu teslimden 1 adet (${await kodu(e.ist.konum)}) alınmadan sayıldığı için sayıldığı yere döndü. Teslim geri alınmaz; kalanı yeni teslimle gönderin.`;
    assert.equal(await redde(() => geri(h)), yeni);
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: hedef.konum, partiId: e.parti, miktar: '3', cikisNedeni: 'fire', uretimEmriId: e.id, aciklama: 'ORN elle' }));
    assert.equal(await redde(() => geri(h)), 'Bu teslimden 3 adet bu yerde aynı lotla durmuyor; önce sonraki hareketi geri alın.');
    await olur(geri((await o().vt.tek<{ id: number }>("SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'cikis'", [yer.hm]))!.id));
    assert.equal(await redde(() => geri(h)), yeni);
  });
  for (const once of ['ilk', 'ikinci'] as const) {
    test(`aynı yere iki teslim, birinin parçası sayılmış; ${once} teslim önce geri alınırsa öteki yeni teslim der`, async () => {
      const hedef = await istasyon('talasli');
      const e = await frezede(10);
      const [t1, t2] = [await yolla(e, 5, hedef), await yolla(e, 5, hedef)];
      await basla(e.id);
      await say(e.id, 1);
      await alindi(t1, 5);
      await alindi(t2, 5);
      const sira = [await tasimasi(t1), await tasimasi(t2)];
      if (once === 'ikinci') sira.reverse();
      await olur(geri(sira[0]!));
      assert.equal(await redde(() => geri(sira[1]!)), YENI(1, await kodu(yer.freze.konum)));
    });
  }
});
