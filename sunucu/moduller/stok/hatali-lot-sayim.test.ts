import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { aileleriKarsilastir } from './gece-karsilastirma.ts';
import { hataliLotOrtami, kaliteOrtami, type Karar, type Kurulum, type Lot } from './hatali-lot-ortak.test.ts';
import { lotaDevret } from './servis/uretim-lotu.ts';

// 5395: kararı bekleyen parça sayımda yanlış yazıldıysa ya da stoktan çıkarıldıysa karar malzemeyi ikinci kez düşmez. Ölçü, aynı işin sayımsız
// hâlidir. Veriler uydurmadır.
const KARARLAR: readonly Karar[] = ['hurda', 'kabul', 'sartli_kabul', 'rework', 'red'];
interface Fark { id: number; surum: number; konumId: number; partiId: number | null }

describe('5395 kararı bekleyen parçanın sayımı ve çıkışı (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const ortam = hataliLotOrtami('stok_hatali_sayim');
  const { basla, bitir, defterTutar, ekle, eskiKayitYap, gonder, hatali, istek, karar, kayitIptal, kaynakYaz, kur, o, say, stok, tamam, tasi, teslim } = ortam;
  const { al, hataliKur, kaliteye } = kaliteOrtami(ortam);

  interface Satir { konum: number; malzeme: number; parti: number | null; statu: number | null; kalite: string; miktar: string; yolda: string; lot: number | null }
  const satirlari = (x: Kurulum): Promise<Satir[]> => o().vt.sorgu(
    `SELECT b.konum_id AS konum, b.malzeme_id AS malzeme, b.parti_id::int AS parti, b.statu_id::int AS statu, b.kalite_durumu AS kalite, b.miktar::text AS miktar, p.refakat_partisi_id AS lot,
       (SELECT COALESCE(sum(t.miktar), 0) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu)::text AS yolda
       FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = ANY($1::int[]) AND b.miktar <> 0 AND k.kod <> 'KABUL' ORDER BY b.id`, [x.hmler]);
  // Göz tek sayımda sayılır; verilmeyen lot kayıttaki miktarıyla yazılır.
  async function sayGonder(x: Kurulum, konum: number, sayilan: readonly (readonly [Lot, string])[], malzeme = x.hm): Promise<void> {
    const satirlar = (await satirlari(x)).filter((s) => s.konum === konum && s.malzeme === malzeme);
    await tamam(istek('yonetici', 'POST', '/stok/sayim', {
      konumId: konum, satirlar: satirlar.map((s) => ({
        malzemeId: s.malzeme, partiId: s.parti, statuId: s.statu, kaliteDurumu: s.kalite, beklenenMiktar: s.miktar, beklenenYolda: s.yolda, sayilanMiktar: sayilan.find(([l]) => l.id === s.lot)?.[1] ?? String(Number(s.miktar) - Number(s.yolda)),
      })),
    }));
  }
  const bekleyenler = async (konum: number, lot?: Lot): Promise<Fark[]> => {
    const l = (await tamam(istek<{ farklar: (Fark & { durum: string })[] }>('yonetici', 'GET', '/stok/sayim-farklari'))).farklar.filter((f) => f.durum === 'bekliyor' && f.konumId === konum);
    if (lot === undefined) return l;
    const partiler = (await o().vt.sorgu<{ id: number }>('SELECT id::int AS id FROM stok_parti WHERE refakat_partisi_id = $1', [lot.id])).map((p) => p.id);
    return l.filter((f) => f.partiId !== null && partiler.includes(f.partiId));
  };
  const onayla = async (konum: number, lot?: Lot): Promise<{ durum: number; mesaj: string | undefined }[]> => {
    const c = [];
    for (const f of await bekleyenler(konum, lot)) { const r = await istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum }); c.push({ durum: r.durum, mesaj: r.govde.mesaj }); }
    return c;
  };
  const sayVeOnayla = async (x: Kurulum, konum: number, sayilan: readonly (readonly [Lot, string])[]): Promise<void> => {
    await sayGonder(x, konum, sayilan);
    for (const c of await onayla(konum)) assert.equal(c.durum, 200, c.mesaj);
  };
  const cikar = async (x: Kurulum, lot: Lot, miktar: string): Promise<number> => {
    const s = (await satirlari(x)).find((r) => r.lot === lot.id)!;
    const c = await tamam(istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/cikis', { malzemeId: s.malzeme, konumId: s.konum, partiId: s.parti, statuId: s.statu, kaliteDurumu: s.kalite, miktar, cikisNedeni: 'fire' }));
    return c.hareketIdler[0]!;
  };
  const geriAl = (id: number) => istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${id}/geri-al`, {});
  const sonHareket = async (lot: Lot, tur: string): Promise<number> => (await o().vt.tek<{ id: number }>(
    'SELECT max(h.id)::int AS id FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id WHERE p.refakat_partisi_id = $1 AND h.tur = $2', [lot.id, tur]))!.id;
  const eksiYok = async (x: Kurulum): Promise<void> => assert.deepEqual((await satirlari(x)).filter((s) => Number(s.miktar) < 0), [], 'eksi satır yok');
  // Başka emrin aynı istasyonda duran aynı hammaddesi.
  async function komsuLot(x: Kurulum): Promise<number> {
    const y = await kur();
    const kabul = await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
    await teslim('operator', await gonder('depo', { malzemeId: x.hm, miktar: '4', kaynak: { konumId: kabul }, hedef: { istasyonId: x.ist[0]!.id }, uretimEmriId: y.e, kartOnayi: true }), '4');
    return ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1 AND uretim_emri_id = $2', [x.hm, y.e]);
  }
  const hepsi = async (x: Kurulum, komsu: number): Promise<string> => {
    const toplam = new Map<string, number>();
    for (const s of await satirlari(x)) { if (s.parti === komsu) continue; const a = `${s.parti === null ? 'partisiz' : 'lot'}/${x.hmler.indexOf(s.malzeme) + 1}/${s.statu === null ? '-' : 'işlenmiş'}/${s.kalite}`; toplam.set(a, (toplam.get(a) ?? 0) + Number(s.miktar)); }
    return [...toplam].filter(([, m]) => m !== 0).map(([a, m]) => `${a}=${m}`).sort().join(' ');
  };
  // Aynı işin sayımsız hâli.
  const olcu = new Map<string, string>();
  async function beklenen(k: Karar, g: Parameters<typeof hataliKur>[0] = {}): Promise<string> {
    const a = JSON.stringify([k, g]);
    if (!olcu.has(a)) { const { x, h } = await hataliKur(g); await karar(h.kayit, k); olcu.set(a, await stok(x)); }
    return olcu.get(a)!;
  }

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
  for (const k of KARARLAR) {
    test(`yanlış sayım sonradan düzeltildi, sonra ${k}: ilk sayım karşılık sayılmaz; yeniden aynı yanlış yazıldıysa sayılır`, async () => {
      for (const [m, ...saglamlar] of [['0', '10', '9'], ['2', '8', '9'], ['0', '10', '9', '10'], ['2', '8', '9', '8']] as const) for (const kalitede of [false, true]) {
        const [{ x, h }, sade] = [await hataliKur(), await hataliKur()];
        await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, saglamlar[0]], [h.hLot!, m]]);
        for (const s of saglamlar.slice(1)) await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, s]]);
        for (const y of [h, sade.h]) {
          if (kalitede) for (const t of (await kaliteye(y.kayit)).teslimler) await al(t);
          await karar(y.kayit, k);
        }
        assert.equal(await stok(x), await stok(sade.x), `-H ${m}, sağlam ${saglamlar.join(', ')}${kalitede ? ', kaliteye götürüldü' : ''}`);
        await defterTutar(x);
        await eksiYok(x);
      }
    });
  }
  test('iki hatalı da sağlamda sayıldı, sonraki sayım yalnız birini düzeltti: karşılık bir kez kullanılır', async () => {
    const { x, h } = await hataliKur();
    const h2 = await hatali(x.e, 1, h.lot);
    await sayVeOnayla(x, x.ist[0]!.konum, [[h2.lot, '10'], [h.hLot!, '0'], [h2.hLot!, '0']]);
    await sayVeOnayla(x, x.ist[0]!.konum, [[h2.lot, '9']]);
    await karar(h.kayit, 'hurda');
    await karar(h2.kayit, 'hurda');
    const { x: sade, h: s1 } = await hataliKur();
    const s2 = await hatali(sade.e, 1, s1.lot);
    await karar(s1.kayit, 'hurda');
    await karar(s2.kayit, 'hurda');
    assert.equal(await stok(x), await stok(sade));
    await defterTutar(x);
    await eksiYok(x);
  });
  for (const k of KARARLAR) for (const adimda of [false, true]) {
    test(`yanlış sayılan parçalar ilerledi${adimda ? ', adımda sağlam yazıldı' : ''}, yanlış sonraki istasyonda düzeltildi, ${k}`, async () => {
      const [{ x, h }, sade] = [await hataliKur({ statulu: adimda }), await hataliKur({ statulu: adimda })];
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '10'], [h.hLot!, '0']]);
      for (const [y, n] of [[{ x, h }, 10], [sade, 9]] as const) {
        if (adimda) await say(y.x.e, n, y.h.lot.id);
        await tasi(y.x, y.h.lot, n, y.x.ist[0]!, y.x.ist[1]!, (await satirlari(y.x)).find((q) => q.lot === y.h.lot.id && q.konum === y.x.ist[0]!.konum)!.statu);
      }
      await sayVeOnayla(x, x.ist[1]!.konum, [[h.lot, '9']]);
      for (const y of [h, sade.h]) await karar(y.kayit, k);
      assert.equal(await stok(x), await stok(sade.x));
      await defterTutar(x);
      await eksiYok(x);
    });
  }
  test('başka istasyondaki eksik karşılığı geri almış sayılmaz', async () => {
    for (const k of ['hurda', 'kabul'] as const) {
      const kur2 = async () => { const y = await hataliKur(); await tasi(y.x, y.h.lot, 4, y.x.ist[0]!, y.x.ist[1]!, null); return y; };
      const [{ x, h }, sade] = [await kur2(), await kur2()];
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '6'], [h.hLot!, '0']]);
      for (const y of [x, sade.x]) await sayVeOnayla(y, y.ist[1]!.konum, [[{ id: (await satirlari(y)).find((q) => q.konum === y.ist[1]!.konum)!.lot! } as Lot, '3']]);
      await karar(h.kayit, k); await karar(sade.h.kayit, k);
      assert.equal(await stok(x), await stok(sade.x), k);
    }
  });
  test('kardeş hatalının sayımı ötekinin karşılığını geri almış sayılmaz', async () => {
    const kur2 = async () => { const { x, h } = await hataliKur({ hataliAdet: 2 }); return { x, h, h2: await hatali(x.e, 1, h.lot) }; };
    const [a, sade] = [await kur2(), await kur2()];
    // Sağlam 7: ilk hatalının iki parçası sağlamda sayıldı; sonra sağlamdan bir parça ikinci hatalının yanında sayıldı.
    await sayVeOnayla(a.x, a.x.ist[0]!.konum, [[a.h2.lot, '9'], [a.h.hLot!, '0']]);
    await sayVeOnayla(a.x, a.x.ist[0]!.konum, [[a.h2.lot, '8'], [a.h2.hLot!, '2']]);
    for (const y of [a, sade]) { await karar(y.h.kayit, 'hurda'); await karar(y.h2.kayit, 'hurda'); }
    assert.equal(await stok(a.x), await stok(sade.x));
    await defterTutar(a.x);
    await eksiYok(a.x);
  });
  test('bölünen lotun bekleyen farkı sonradan onaylanmaz; düzeltme kısmi kararda ve kaliteye teslimde söylenir', async () => {
    const a = await hataliKur({ hataliAdet: 3 });
    await sayGonder(a.x, a.x.ist[0]!.konum, [[a.h.hLot!, '4']]);
    await karar(a.h.kayit, 'hurda', { adet: 1, beklenenAdet: 3 });
    const once = await stok(a.x);
    const c = await onayla(a.x.ist[0]!.konum);
    assert.deepEqual(c.map((y) => y.durum), [409]);
    assert.equal(await stok(a.x), once);

    const b = await hataliKur({ hataliAdet: 3 });
    await sayVeOnayla(b.x, b.x.ist[0]!.konum, [[b.h.hLot!, '2']]);
    assert.match((await karar(b.h.kayit, 'hurda', { adet: 1, beklenenAdet: 3 })).uyari ?? '', /sayımda 1 adet eksik yazılmıştı; stokta düzeltildi\./);

    const d = await hataliKur();
    await sayVeOnayla(d.x, d.x.ist[0]!.konum, [[d.h.hLot!, '0']]);
    assert.match((await kaliteye(d.h.kayit)).uyari ?? '', /sayımda 1 adet eksik yazılmıştı/);
  });
  test('A3: üç hatalıdan biri eksik sayıldı, 1 hurda ve 2 kabul', async () => {
    const [a, b] = [await hataliKur({ hataliAdet: 3 }), await hataliKur({ hataliAdet: 3 })];
    await sayVeOnayla(a.x, a.x.ist[0]!.konum, [[a.h.hLot!, '2']]);
    for (const { h } of [a, b]) { await karar(h.kayit, 'hurda', { adet: 1, beklenenAdet: 3 }); await karar(h.kayit, 'kabul', { adet: 2, beklenenAdet: 2 }); }
    assert.equal(await stok(a.x), await stok(b.x));
    await defterTutar(a.x);
  });
  test('A6: hatalı kaydı geri alınınca sayımın 0 yazdığı parça sağlam lota döner', async () => {
    for (const [saglam, m] of [[null, '0'], ['10', '0'], [null, '2']] as const) {
      const { x, h } = await hataliKur();
      await sayVeOnayla(x, x.ist[0]!.konum, [...(saglam === null ? [] : [[h.lot, saglam] as const]), [h.hLot!, m]]);
      await tamam(kayitIptal(x.e, h.kayit));
      assert.equal(await stok(x), 'A/hm1/-/serbest=10', `${String(saglam)} ${m}`);
      await defterTutar(x);
    }
  });
  test('A7: çıkış yazılmış parçada hurda bir kez düşer; öteki kararlar, bölme ve kaydın geri alınması durur, çıkış geri alınınca geçer', async () => {
    for (const hataliAdet of [1, 3]) {
      const h1 = await hataliKur({ hataliAdet });
      await cikar(h1.x, h1.h.hLot!, '1');
      const r = await karar(h1.h.kayit, 'hurda');
      assert.equal(await stok(h1.x), await beklenen('hurda', { hataliAdet }));
      assert.match(r.uyari ?? '', /1 adet karardan önce stoktan çıkarılmıştı; hurdayla birleştirildi\./);
      await defterTutar(h1.x);
      for (const k of ['kabul', 'sartli_kabul', 'rework'] as const) {
        const { x, h } = await hataliKur({ hataliAdet });
        const c = await cikar(x, h.hLot!, '1');
        const once = await stok(x);
        assert.match((await ortam.ileti(karar(h.kayit, k))) ?? '', /1 adet \d\d\.\d\d\.\d{4} tarihinde stoktan çıkarılmış\. Stok Merkezi, Hareketler/);
        assert.match((await kayitIptal(x.e, h.kayit)).govde.mesaj, /stoktan çıkarılmış/);
        if (hataliAdet === 3) assert.match((await ortam.ileti(karar(h.kayit, 'hurda', { adet: 1, beklenenAdet: 3 }))) ?? '', /stoktan çıkarılmış/);
        assert.equal(await stok(x), once);
        assert.equal((await geriAl(c)).durum, 200);
        await karar(h.kayit, k);
        assert.equal(await stok(x), await beklenen(k, { hataliAdet }));
      }
    }
    const { x, h } = await hataliKur();
    const c = await cikar(x, h.hLot!, '1');
    assert.equal((await geriAl(c)).durum, 200);
    await tamam(kayitIptal(x.e, h.kayit));
    assert.equal(await stok(x), 'A/hm1/-/serbest=10');
  });
  test('A7: çıkış yazılmış parçaya red: stok değişmez, söylenir', async () => {
    const { x, h } = await hataliKur();
    await cikar(x, h.hLot!, '1');
    const once = await stok(x);
    assert.match((await karar(h.kayit, 'red')).uyari ?? '', /stoktan çıkarılmış; stok değişmedi/);
    assert.equal(await stok(x), once);
  });
  // Rework parçası kolda yeniden hatalı bulundu; katılmış kolda öteki parça bitmiş ve emre dönmüştür.
  for (const katilmis of [false, true]) {
    for (const k of KARARLAR) {
      test(`A8: ${katilmis ? 'katılmış kolun' : 'kolun'} hatalı parçası 0 sayıldı, sonra ${k}`, async () => {
        const sonuc = [];
        for (const sayilan of [[], ['0'], ['0', '1']] as const) {
          const { x, h } = await hataliKur({ hataliAdet: 2 });
          await say(x.e, 8, h.lot.id);
          await bitir(x.e);
          await karar(h.kayit, 'rework');
          const w = (await o().vt.tek<Lot>('SELECT id, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND durum = \'acik\' ORDER BY id DESC LIMIT 1', [h.kol]))!;
          await kaynakYaz(h.kol, x.ist[0]!.makine);
          await basla(h.kol, w.id);
          await bitir(h.kol, 2);
          await basla(h.kol, w.id);
          const h2 = await hatali(h.kol, 1, w);
          if (katilmis) await bitir(h.kol, 1);
          assert.equal((await o().vt.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [h.kol]))!.durum, katilmis ? 'iptal' : 'basladi');
          // Sayılacak sağlam parça yalnız kolun lotundadır; katılan kolda o parça işlenmiştir.
          for (const m of sayilan) await sayVeOnayla(x, x.ist[0]!.konum, [[h2.hLot!, m]]);
          await karar(h2.kayit, k);
          sonuc.push(await stok(x));
          await defterTutar(x);
          await eksiYok(x);
        }
        assert.deepEqual(sonuc, [sonuc[0], sonuc[0], sonuc[0]]);
      });
    }
  }
  for (const k of KARARLAR) {
    test(`A8: iki girdili adımda bir girdi ya da ikisi 0 sayıldı, sonra ${k}`, async () => {
      const girdiler = ['1', '2'];
      const sayimsiz = await beklenen(k, { girdiler });
      for (const eksikler of [[0], [1], [0, 1]]) {
        const { x, h } = await hataliKur({ girdiler });
        for (const n of eksikler) {
          await sayGonder(x, x.ist[0]!.konum, [[h.hLot!, '0']], x.hmler[n]);
          for (const c of await onayla(x.ist[0]!.konum)) assert.equal(c.durum, 200, c.mesaj);
        }
        await karar(h.kayit, k);
        assert.equal(await stok(x), sayimsiz, `eksik sayılan ${eksikler.join()}`);
        await defterTutar(x);
        await eksiYok(x);
      }
    });
  }
  // Karşılık yalnız aynı sayımın ters farkıdır: başka sayımda üst lotta bulunan parça hatalının eksiğini kapatmaz.
  for (const once of [true, false]) {
    test(`sağlamda bulunan fazla ${once ? 'önceki' : 'sonraki'} sayımdadır, -H 0 ayrı sayıldı: karar sağlama dokunmaz`, async () => {
      for (const k of ['hurda', 'kabul'] as const) {
        const { x, h } = await hataliKur();
        const saglam = async () => sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '10']]), eksik = async () => sayVeOnayla(x, x.ist[0]!.konum, [[h.hLot!, '0']]);
        await (once ? saglam() : eksik());
        await (once ? eksik() : saglam());
        await karar(h.kayit, k);
        const c = await hataliKur();
        await sayVeOnayla(c.x, c.x.ist[0]!.konum, [[c.h.lot, '10']]);
        await karar(c.h.kayit, k);
        assert.equal(await stok(x), await stok(c.x), k);
        await defterTutar(x);
      }
    });
  }
  test('A9: payı ayrılmamış eski kayıtta sonuç değişmez', async () => {
    for (const k of ['hurda', 'kabul', 'rework'] as const) {
      const { x, h } = await hataliKur();
      await ortam.eskiKayitYap(x, h);
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '9']]);
      const r = await karar(h.kayit, k);
      assert.doesNotMatch(r.uyari ?? '', /düzeltildi/);
      await defterTutar(x);
    }
  });
  test('A14: kararın kapattığı sayım ve karşılığı Stok Merkezi\'nden geri alınmaz; karardan önce alınır (A25)', async () => {
    for (const k of KARARLAR) {
      const { x, h } = await hataliKur();
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '10'], [h.hLot!, '0']]);
      const [saglam, hataliH] = [await sonHareket(h.lot, 'sayim_fazla'), await sonHareket(h.hLot!, 'sayim_eksik')];
      await karar(h.kayit, k);
      const once = await stok(x);
      for (const id of [saglam, hataliH]) { const c = await geriAl(id); assert.equal(c.durum, 409, k); assert.match(c.govde.mesaj!, /kalite kararıyla düzeltildi/); }
      assert.equal(await stok(x), once);
      const y = await hataliKur();
      await sayVeOnayla(y.x, y.x.ist[0]!.konum, [[y.h.hLot!, '0']]);
      assert.equal((await geriAl(await sonHareket(y.h.hLot!, 'sayim_eksik'))).durum, 200);
      assert.doesNotMatch((await karar(y.h.kayit, k)).uyari ?? '', /düzeltildi/);
      assert.equal(await stok(y.x), await beklenen(k));
    }
  });
  test('A15 A21: bir sayımın iki farkından yalnız biri onaylandı, karar verildi, öteki onaylanmaz', async () => {
    for (const k of KARARLAR) for (const once of ['hatali', 'saglam'] as const) {
      const { x, h } = await hataliKur();
      const konum = x.ist[0]!.konum;
      await sayGonder(x, konum, [[h.lot, '10'], [h.hLot!, '0']]);
      const [ilk, sonra] = once === 'hatali' ? [h.hLot!, h.lot] : [h.lot, h.hLot!];
      const hepsi = await bekleyenler(konum);
      if (hepsi.length < 2) continue;
      assert.deepEqual((await onayla(konum, ilk)).map((c) => c.durum), [200]);
      await karar(h.kayit, k);
      const c = await onayla(konum, sonra);
      assert.deepEqual(c.map((r) => r.durum), [409], `${k} ${once}`);
      assert.match(c[0]!.mesaj!, /gözü yeniden saydırın/);
      if (once === 'hatali') assert.equal(await stok(x), await beklenen(k));
      await defterTutar(x);
    }
  });
  test('A18: üst lotun farkı eşik altında kalıp doğrudan yazılsa da karşılık bulunur', async () => {
    await o().sahip.sorgu('UPDATE stok_depo SET sayim_esik_yuzde = 50');
    try {
      for (const k of KARARLAR) {
        const { x, h } = await hataliKur();
        await sayGonder(x, x.ist[0]!.konum, [[h.lot, '10'], [h.hLot!, '0']]);
        const l = await onayla(x.ist[0]!.konum);
        assert.deepEqual(l.map((c) => c.durum), [200], 'yalnız hatalının farkı onaya gitti');
        await karar(h.kayit, k);
        assert.equal(await stok(x), await beklenen(k));
      }
    } finally { await o().sahip.sorgu('UPDATE stok_depo SET sayim_esik_yuzde = DEFAULT'); }
  });
  test('A19: çıkıştan sonra sayımla geri gelen parça çıkışı kapatır; sayılmayan ayrıca eksiktir', async () => {
    const a = await hataliKur({ hataliAdet: 3 });
    await cikar(a.x, a.h.hLot!, '1');
    await sayVeOnayla(a.x, a.x.ist[0]!.konum, [[a.h.hLot!, '3']]);
    await karar(a.h.kayit, 'kabul');
    assert.equal(await stok(a.x), await beklenen('kabul', { hataliAdet: 3 }));
    const b = await hataliKur({ hataliAdet: 3 });
    await cikar(b.x, b.h.hLot!, '1');
    await sayVeOnayla(b.x, b.x.ist[0]!.konum, [[b.h.hLot!, '1']]);
    assert.match((await ortam.ileti(karar(b.h.kayit, 'kabul'))) ?? '', /1 adet .* stoktan çıkarılmış/);
    await karar(b.h.kayit, 'hurda');
    assert.equal(await stok(b.x), await beklenen('hurda', { hataliAdet: 3 }));
    await defterTutar(b.x);
  });
  test('A22: fazla istasyondaki satırdan düşer, kalitenin elindeki parça kalır', async () => {
    for (const k of ['red', 'kabul', 'hurda'] as const) {
      const { x, h } = await hataliKur();
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.hLot!, '2']]);
      // Kalite, istasyondaki iki parçadan yalnız kararı bekleyeni almıştır.
      const p = (await satirlari(x)).find((r) => r.lot === h.hLot!.id)!;
      const alan = await ortam.ekle("SELECT id FROM stok_konum WHERE tur = 'karantina' AND aktif ORDER BY id DESC LIMIT 1");
      await o().vt.tx((db) => lotaDevret(db, ortam.kisiler.get('yonetici')!, { malzemeId: x.hm, konumId: p.konum, hedefKonumId: alan, kaynakParti: p.parti!, hedefParti: p.parti!, miktar: '1', uretimEmriId: x.e, lotNo: h.hLot!.lotNo, statuId: null, kalite: 'karar_bekliyor' }));
      await karar(h.kayit, k);
      const sonuc = await stok(x);
      const c = await hataliKur();
      for (const y of (await kaliteye(c.h.kayit)).teslimler) await al(y);
      await karar(c.h.kayit, k);
      assert.equal(sonuc, await stok(c.x), k);
      await defterTutar(x);
    }
  });
  test('A23: kiloyla tüketilen girdide fark kiloyla kapanır, ileti adet demez', async () => {
    const g = { girdiler: ['2.5'] };
    for (const k of ['hurda', 'kabul', 'rework'] as const) {
      const { x, h } = await hataliKur(g);
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.hLot!, '2.3']]);
      const r = await karar(h.kayit, k);
      assert.equal(await stok(x), await beklenen(k, g));
      assert.match(r.uyari ?? '', /sayımda 0,2( \S+)? eksik yazılmıştı/);
    }
  });
  test('A24: kısmi karardan sonra kalanı 0 sayıldı, ona da karar; sayım bölmeden önce', async () => {
    const [a, b] = [await hataliKur({ hataliAdet: 3 }), await hataliKur({ hataliAdet: 3 })];
    for (const { h } of [a, b]) await karar(h.kayit, 'kabul', { adet: 1, beklenenAdet: 3 });
    const kalan = (await o().vt.tek<Lot>('SELECT id, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE hatali_kaydi_id = $1', [a.h.kayit]))!;
    await sayVeOnayla(a.x, a.x.ist[0]!.konum, [[kalan, '0']]);
    for (const { h } of [a, b]) await karar(h.kayit, 'hurda', { adet: 2, beklenenAdet: 2 });
    assert.equal(await stok(a.x), await stok(b.x));
    await defterTutar(a.x);
  });
  test('A10: iki hatalının kararı ve sayımın onayı aynı anda: karşılık bir kez kullanılır, eksi yok', async () => {
    const { x, h } = await hataliKur();
    const h2 = await hatali(x.e, 1, h.lot);
    await sayVeOnayla(x, x.ist[0]!.konum, [[h2.lot, '9'], [h.hLot!, '0'], [h2.hLot!, '0']]);
    const s = await Promise.allSettled([karar(h.kayit, 'hurda'), karar(h2.kayit, 'hurda')]);
    for (const [i, r] of s.entries()) if (r.status === 'rejected') await karar([h, h2][i]!.kayit, 'hurda');
    assert.equal(await stok(x), 'A/hm1/-/serbest=8');
    await defterTutar(x);
    const y = await hataliKur();
    await sayGonder(y.x, y.x.ist[0]!.konum, [[y.h.hLot!, '0']]);
    const [c] = await Promise.all([onayla(y.x.ist[0]!.konum), karar(y.h.kayit, 'hurda')]);
    assert.ok([200, 409].includes(c[0]!.durum));
    assert.equal(await stok(y.x), await beklenen('hurda'));
    await defterTutar(y.x);
  });
});
