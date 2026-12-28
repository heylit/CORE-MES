import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { aileleriKarsilastir } from './gece-karsilastirma.ts';
import { hataliLotOrtami, kaliteOrtami, type Kurulum } from './hatali-lot-ortak.test.ts';
import { KARARLAR, sayimOrtami } from './hatali-lot-sayim-ortak.test.ts';

// 5395: kararı bekleyen parça sayımda yanlış yazıldıysa karar malzemeyi ikinci kez düşmez. Veriler uydurmadır.
describe('5395 kararı bekleyen parçanın sayımı (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const ortam = hataliLotOrtami('stok_hatali_sayim');
  const { defterTutar, eskiKayitYap, hatali, istek, karar, o, say, stok, tamam, tasi } = ortam;
  const kalite = kaliteOrtami(ortam);
  const { al, hataliKur, kaliteye } = kalite;
  const { satirlari, sayVeOnayla, cikar, geriAl, eksiYok, komsuLot, hepsi, beklenen } = sayimOrtami(ortam, kalite);

  for (const k of KARARLAR) {
    for (const [ad, saglam, hataliSayilan] of [['yalnız -H 0', null, '0'], ['yalnız -H 2', null, '2'], ['sağlam 10, -H 0', '10', '0'], ['sağlam 8, -H 2', '8', '2']] as const) {
      test(`A1 A2 A12: ${ad}, onay, sonra ${k}`, async () => {
        const { x, h } = await hataliKur();
        await sayVeOnayla(x, x.ist[0]!.konum, [...(saglam === null ? [] : [[h.lot, saglam] as const]), [h.hLot!, hataliSayilan]]);
        const r = await karar(h.kayit, k);
        assert.equal(await stok(x), await beklenen(k));
        assert.match(r.uyari ?? '', /sayımda 1 adet (eksik|fazla) yazılmıştı; stokta düzeltildi\./);
        await defterTutar(x);
        await eksiYok(x);
      });
    }
    test(`A5: iki kez sayıldı, net fark yok, ${k}`, async () => {
      const { x, h } = await hataliKur({ hataliAdet: 3 });
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.hLot!, '2']]);
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.hLot!, '3']]);
      const r = await karar(h.kayit, k);
      assert.equal(await stok(x), await beklenen(k, { hataliAdet: 3 }));
      assert.doesNotMatch(r.uyari ?? '', /düzeltildi/);
    });
    test(`A13: istasyonda 2 sayıldı, ikisi de kaliteye gitti, ${k}`, async () => {
      const { x, h } = await hataliKur();
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.hLot!, '2']]);
      for (const t of (await kaliteye(h.kayit)).teslimler) await al(t);
      await karar(h.kayit, k);
      const sonuc = await stok(x);
      const c = await hataliKur();
      for (const t of (await kaliteye(c.h.kayit)).teslimler) await al(t);
      await karar(c.h.kayit, k);
      assert.equal(sonuc, await stok(c.x));
      await defterTutar(x);
    });
    test(`A16: aynı lottan iki hatalı, tek sayımda ikisi de sağlamda sayıldı, ikisine de ${k}`, async () => {
      for (const saglam of ['10', '9'] as const) {
        const { x, h } = await hataliKur();
        const h2 = await hatali(x.e, 1, h.lot);
        await sayVeOnayla(x, x.ist[0]!.konum, [[h2.lot, saglam], [h.hLot!, '0'], [h2.hLot!, '0']]);
        await karar(h.kayit, k);
        await karar(h2.kayit, k);
        const c = await hataliKur();
        const c2 = await hatali(c.x.e, 1, c.h.lot);
        await karar(c.h.kayit, k);
        await karar(c2.kayit, k);
        assert.equal(await stok(x), await stok(c.x), `sağlam ${saglam}`);
        await defterTutar(x);
        await eksiYok(x);
      }
    });
    test(`A17: sağlam 10, -H 0 sayıldı, parçaların hepsi ilerledi, sonra ${k}`, async (t) => {
      const { x, h } = await hataliKur();
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '10'], [h.hLot!, '0']]);
      await tasi(x, h.lot, 10, x.ist[0]!, x.ist[1]!, null);
      const once = await stok(x);
      const r = await karar(h.kayit, k);
      t.diagnostic(`${once} -> ${await stok(x)} | ${String(r.uyari)}`);
      await defterTutar(x);
      await eksiYok(x);
    });
  }
  // Sayım 10 yazdığı için adım 10 sağlam kabul etmiştir; oysa parçalardan biri kararı bekleyendir. Ölçü, payı hiç ayrılmamış eski kayıttır: toplam
  // eldeki parçayı gösterir, fazla yazılan sağlam eksi olarak görünür ve kararda söylenir. Aynı istasyondaki başka emrin malzemesi değişmez.
  for (const [k, elde] of [['hurda', 9], ['kabul', 10], ['sartli_kabul', 10], ['rework', 10], ['red', 10]] as const) {
    test(`A17: sağlam 10, -H 0 sayıldı, 10 parça da adımda sağlam yazıldı, sonra ${k}`, async () => {
      const sonuc = [];
      for (const sayimli of [true, false]) {
        const { x, h } = await hataliKur({ statulu: true });
        const komsu = await komsuLot(x);
        if (sayimli) await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '10'], [h.hLot!, '0']]);
        else await eskiKayitYap(x, h);
        await say(x.e, 10, h.lot.id);
        const r = await karar(h.kayit, k);
        if (sayimli) assert.match(r.uyari ?? '', /1 adet kadarı sayımda \S+ lotuna yazılmış ve ilerlemiş/);
        const kararda = await hepsi(x, komsu);
        await say(x.e, -1, h.lot.id);
        assert.equal((await satirlari(x)).reduce((t, s) => t + (s.parti === komsu ? 0 : Number(s.miktar)), 0), elde);
        assert.equal((await satirlari(x)).find((s) => s.parti === komsu)?.miktar, '4.000');
        sonuc.push([kararda, await hepsi(x, komsu)]);
        await defterTutar(x);
      }
      assert.deepEqual(sonuc[0], sonuc[1]);
    });
  }
  // Fişlerin Logo'ya giden toplamı: tür başına, geri almalar düşülerek.
  const fisler = async (x: Kurulum): Promise<{ sayi: number; net: Record<string, number> }> => {
    const l = await o().vt.sorgu<{ tur: string; fis: number; miktar: number }>(
      `SELECT f.tur, f.id::int AS fis, sum(CASE WHEN h.geri_alinan_id IS NULL THEN h.miktar ELSE -h.miktar END)::float8 AS miktar
         FROM stok_malzeme_fisi f JOIN stok_malzeme_fisi_hareketi fh ON fh.fis_id = f.id JOIN stok_hareketi h ON h.id = fh.hareket_id
        WHERE h.malzeme_id = ANY($1::int[]) GROUP BY 1, 2`, [[...x.hmler, x.mm]]);
    const net: Record<string, number> = {};
    for (const r of l) net[r.tur] = (net[r.tur] ?? 0) + r.miktar;
    return { sayi: l.filter((r) => r.tur.startsWith('sayim_')).length, net };
  };
  for (const k of KARARLAR) {
    test(`A20: ${k}: sayım fişleri net sıfır, öteki fişler ve gece karşılaştırması sayımsız işle aynı`, async () => {
      const sade = await hataliKur({ statulu: true });
      await karar(sade.h.kayit, k);
      const olcut = await fisler(sade.x);
      const farklari = async (x: Kurulum) => (await o().vt.okumaTx((db) => aileleriKarsilastir(db, [x.e]))).map((a) => [a.neden, a.farklar.map((f) => [x.hmler.indexOf(f.malzemeId), Number(f.gereken), Number(f.yazilan)])]);
      for (const [saglam, m, yeniFis] of [[null, '0', 1], [null, '2', 1], ['10', '0', 0], ['8', '2', 0]] as const) {
        const { x, h } = await hataliKur({ statulu: true });
        await sayVeOnayla(x, x.ist[0]!.konum, [...(saglam === null ? [] : [[h.lot, saglam] as const]), [h.hLot!, m]]);
        const once = await fisler(x);
        await karar(h.kayit, k);
        const sonra = await fisler(x);
        assert.equal(sonra.sayi - once.sayi, yeniFis, `sağlam ${String(saglam)}, -H ${m}`);
        const { sayim_fazlasi: fazla = 0, sayim_eksigi: eksik = 0, ...oteki } = sonra.net;
        assert.equal(fazla - eksik, 0);
        assert.deepEqual(oteki, olcut.net);
        assert.deepEqual(await farklari(x), await farklari(sade.x));
      }
      const denetim = await tamam(istek<{ farklar: unknown[] }>('yonetici', 'POST', '/stok/defter-farklari/denetle', {}));
      assert.deepEqual(denetim.farklar, []);
    });
  }
  for (const k of KARARLAR) {
    test(`0 sayılan parça sonra kaliteye götürüldü, ${k}`, async () => {
      const sonuc = [];
      for (const sayilan of [null, [null, '0'], ['10', '0']] as const) {
        const { x, h } = await hataliKur({ hataliAdet: 2 });
        if (sayilan !== null) await sayVeOnayla(x, x.ist[0]!.konum, [...(sayilan[0] === null ? [] : [[h.lot, sayilan[0]] as const]), [h.hLot!, sayilan[1]]]);
        for (const t of (await kaliteye(h.kayit)).teslimler) await al(t);
        const kalitede = await stok(x);
        await karar(h.kayit, k);
        sonuc.push([kalitede, await stok(x)]);
        await defterTutar(x);
        await eksiYok(x);
      }
      assert.deepEqual(sonuc.slice(1), [sonuc[0], sonuc[0]]);
    });
  }
  test('stoktan çıkarılmış parça kaliteye gönderilmez: sağlamlardan yeni pay ayrılmaz', async () => {
    const { x, h } = await hataliKur();
    const c = await cikar(x, h.hLot!, '1');
    const once = await stok(x);
    const r = await istek<{ mesaj: string }>('operator', 'POST', `/stok/hatali-parcalar/${h.kayit}/kaliteye-teslim`, {});
    assert.equal(r.durum, 409);
    assert.match(r.govde.mesaj, /stoktan çıkarılmış/);
    assert.equal(await stok(x), once);
    assert.equal((await geriAl(c)).durum, 200);
    assert.equal((await kaliteye(h.kayit)).teslimler.length, 1);
  });
});
