import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// 5386: iş ile kolu aynı adımları yan yana sayar; stokta parçaları aynı satırdadır, biri ötekinin parçasını kullanabilir. Hesap kolu ayrıldığı andan
// başlayarak içine alır. Adetler [serbest, bekleyen, kırmızı]; serbest, teslim alınmadan sayılanın eksisiyle netleşmiştir.
describe('5386 yan yana sayan iş ve kolunun kararı (gerçek PostgreSQL)', () => {
  const { adimaSay, denge, katil, kolu, kararVer, o, op10Bitmis, sayimi, urunu, yanYana, yer, yerdeki, yurut } = kolKarariOrtami('stok_gecen_kol_yan');
  const adimlari = (...opler: number[]): Promise<number[][]> => Promise.all(opler.map((op) => yerdeki([yer.freze.konum], op)));
  // Teslim alınmadan sayılmış, karşılığı gelmemiş parça.
  const acikEksi = async (): Promise<number> => (await o().vt.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [yer.hm]))!.m;
  // 20 parçanın 8'i kolda; OP 20 ve 30 yan yana sayılır, kol OP 40'ta katılır.
  const yanYanaKur = async (): Promise<{ e: Emir; k: Emir }> => {
    const e = await op10Bitmis({ adimlar: 4 }), k = await kolu(e, 8, 40);
    await yanYana(e, 20, 30);
    await yanYana(k, 20, 30);
    return { e, k };
  };
  const katilip40Say = async (kim: { e: Emir; k: Emir }, adet: number): Promise<void> => {
    await katil(kim.k, 20, 30);
    await yurut(kim, `e20bit e30bit e40bas e40+${String(adet)}`);
  };

  test("K11a: kolun OP 20 reddi, iş OP 30'u kendinden önce ya da sonra saysa da kolun 3 parçasını kırmızı yapar", async () => {
    for (const [sira, op20, op30, urun] of [
      ['k20+5 k20?+3 k30+8 k20ret e20+12 e30+12', [0, 0, 0], [17, 0, 3], [17, 0, 3]],
      ['e20+12 e30+12 k20+5 k20?+3 k30+8 k20ret', [0, 0, 0], [17, 0, 3], [17, 0, 3]],
      ['k20+5 k20?+3 k20ret k30+5 e20+12 e30+12', [0, 0, 3], [17, 0, 0], [17, 0, 0]],
    ] as const) {
      const kim = await yanYanaKur();
      await yurut(kim, sira);
      assert.deepEqual(await adimlari(20, 30), [op20, op30], sira);
      await katilip40Say(kim, urun[0] + urun[2]);
      assert.deepEqual(await urunu(kim.e), urun, sira);
      await denge();
    }
  });
  test('K11b: kol katılıp son adım sayıldıktan sonra gelen ret 3 ürünü kırmızı yapar', async () => {
    const kim = await yanYanaKur();
    await yurut(kim, 'k20+5 k20?+3 k30+8 e20+12 e30+12');
    await katilip40Say(kim, 20);
    assert.deepEqual(await urunu(kim.e), [17, 3, 0]);
    assert.equal(await kararVer(kim.k, 20, 'ret'), '3 adet sonraki adıma geçmişti; orada kırmızıya alındı.');
    assert.deepEqual(await urunu(kim.e), [17, 0, 3]);
    await denge();
  });
  test("K11c: ilk parçayı OP 30 isterse kolun OP 30 kararı işin sağlamına dokunmaz", async () => {
    const kim = await yanYanaKur();
    await yurut(kim, 'k20+8 k30+6 k30?+2 e20+12 e30+12 k30ret');
    assert.deepEqual([await adimlari(20, 30), await sayimi(kim.e, 30), await sayimi(kim.k, 30)], [[[0, 0, 0], [18, 0, 2]], [12, 0, 0], [6, 0, 2]]);
    await denge();
  });
  test("K11d: iş OP 30'da kolun 2 parçasını da saydı: kolun reddi 3 parçayı bulur, yerinde görünen 2 bekleyen serbest olur ve eksiyi aynı kararda kapatır", async () => {
    const kim = await yanYanaKur();
    await yurut(kim, 'e20+12 k20+5 k20?+3 e30+14 k30+6');
    assert.deepEqual(await adimlari(20, 30), [[-2, 2, 0], [19, 1, 0]]);
    await katilip40Say(kim, 20);
    assert.deepEqual([await adimlari(20, 30), await urunu(kim.e)], [[[-2, 2, 0], [0, 0, 0]], [19, 1, 0]]);
    const once = await acikEksi();
    await yurut(kim, 'k20ret');
    assert.equal(await acikEksi() - once, 2);
    assert.deepEqual([await adimlari(20, 30), await urunu(kim.e)], [[[0, 0, 0], [0, 0, 0]], [17, 0, 3]]);
    await denge();
  });
  test('K11e: aynı sırada ret kol katılmadan verilirse 3 parça OP 30 da kırmızı olur, üründe kırmızı kalır; eksi en geç katılınca kapanır', async () => {
    const kim = await yanYanaKur();
    await yurut(kim, 'e20+12 k20+5 k20?+3 e30+14 k30+6 k20ret');
    assert.deepEqual(await adimlari(20, 30), [[0, 0, 0], [17, 0, 3]]);
    await katilip40Say(kim, 20);
    assert.deepEqual([await adimlari(20, 30), await urunu(kim.e)], [[[0, 0, 0], [0, 0, 0]], [17, 0, 3]]);
    await denge();
  });
  // OP 10'da 14 sağlam, 6 bekleyen; OP 20 20'sini saydı. 16'sı OP 30'da kola ayrılır: önce sağlam verilir, 2'si bekler. Kol OP 40'ta katılır.
  const altisiBekler = async (son: number): Promise<{ e: Emir; k: Emir }> => {
    const e = await op10Bitmis({ adimlar: 4, bekleyen: 6 });
    await yurut({ e }, 'e20bas e20+20 e20bit');
    const k = await kolu(e, 16, 40, 30), kim = { e, k };
    await yurut(kim, 'k30bas k30+16');
    assert.deepEqual(await adimlari(20, 30), [[0, 4, 0], [14, 2, 0]]);
    await katil(k, 30);
    await yurut(kim, `e30bas e30+4 e30bit e40bas e40+${String(son)}`);
    return kim;
  };
  test("K12a: ayrılmadan önceki adımın kararı, koldan geçip ürüne giren parçayı da bulur", async () => {
    for (const [karar, sonuc] of [['ret', [14, 0, 6]], ['onay', [20, 0, 0]]] as const) {
      const kim = await altisiBekler(20);
      assert.deepEqual(await urunu(kim.e), [14, 6, 0]);
      await yurut(kim, `e10${karar}`);
      assert.deepEqual(await urunu(kim.e), sonuc, karar);
      await denge();
    }
  });
  test("K12b: son adım 15'ini saydıysa aynı ret, OP 30'da duran 5 ile üründeki 1 bekleyeni kırmızı yapar", async () => {
    const kim = await altisiBekler(15);
    assert.deepEqual([await adimlari(30), await urunu(kim.e)], [[[0, 5, 0]], [14, 1, 0]]);
    await yurut(kim, 'e10ret');
    assert.deepEqual([await adimlari(30), await urunu(kim.e)], [[[0, 0, 5]], [14, 0, 1]]);
    await denge();
  });
  test("K15c: iş kendi sağlamını azaltınca kolun bekleyeni yerinde kalır; kolun kullandığı sağlam kadarı, kol katılmış olsa da azaltılamaz", async () => {
    for (const katilir of [false, true]) {
      const kim = await yanYanaKur(), { e, k } = kim;
      await yurut(kim, 'e20+12 k20+5 k20?+3 e20-2');
      assert.deepEqual(await adimlari(20), [[15, 3, 0]]);
      await yurut(kim, 'e20+2 e30+12 k30+5');
      if (katilir) await katil(k, 20, 30);
      await assert.rejects(adimaSay(e, 20, -1), /OP 20/);
      assert.deepEqual([await adimlari(20, 30), await sayimi(e, 20)], [[[0, 3, 0], [17, 0, 0]], [12, 0, 0]]);
      await denge();
    }
  });
});
