import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { emirBaslat, emirBitir, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { carpanliHataliOrtami, HURDA, rota, type Karar } from './carpanli-hatali-ortak.test.ts';

// 5192: ayrılıp işe sağlam dönmüş parça (kabul, rework dönüşü, planlı kol) iş partilere dağıtılınca hiçbir partide değildir; ana iş onu kendi
// adımlarında bitirir. Kol sağlam getirmediyse ana iş üst kayıttır. Parça başına 5 kg; ölçü: çıkan mamul, kalan stok ve ayrılan.
describe('5192 işe dönen parça ve partilere dağıtma (gerçek PostgreSQL)', () => {
  const t = carpanliHataliOrtami('stok_kol_parcasi_dagitim');
  const { kanalSec, o, kim, istek, yolla, surum, kur, kolAyir, hatali, karar, kararVer, hataliylaKolsuz, sayimYaz, bitir, say, stok, toplam, denkMi, bitti, hedef } = t;
  // Tabanı yukarı yuvarlama boş adımda -0 verebilir.
  const hedefler = async (id: number, ...oplar: number[]) => (await t.hedefler(id, ...oplar)).map((n) => (n ?? NaN) + 0);
  type Is = Awaited<ReturnType<typeof kur>>;
  const emir = async (id: number) => (await o().sahip.tek<{ adet: number; uk: boolean; durum: string }>('SELECT adet, ust_kayit AS uk, durum FROM uretim_emri WHERE id = $1', [id]))!;
  const ana = async (x: Is) => { const e = await emir(x.id); return [e.adet, e.uk]; };
  const adimlar = (id: number) => o().sahip.sorgu<{ id: number; m: number | null; i: number | null; durum: string }>(
    'SELECT id, makine_id AS m, istasyon_id AS i, durum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id]);
  const urun = async (x: Is) => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(b.miktar), 0)::int AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1', [x.id]))!.m;
  // Partiler makineyi dağıtımdan alır; ortak yardımcı makineyi kendisi verdiği için burada uç doğrudan çağrılır.
  const dagit = async (id: number, adetler: number[]): Promise<number[]> => {
    const c = await istek<{ altEmirIdleri: number[] }>('planlama', 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: await surum(id), partiler: adetler.map((adet) => ({ adet })) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.altEmirIdleri;
  };
  // Hatalı ayırmayla açılmış adımın ilk sağlamı.
  const ilkParca = async (id: number): Promise<void> => { await sayimYaz(id, 1); await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), id, 'onay')); };
  const geriBirlestir = async (hedefId: number, parti: number) =>
    istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${hedefId}/birlestir`, { kaynakEmirId: parti, surum: await surum(hedefId), kaynakSurum: await surum(parti) });
  const bitisiGeriAl = async (id: number, sira: number) => istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${id}/is-emirleri/${(await adimlar(id))[sira]!.id}/bitisi-geri-al`);
  // Ana işin açık adımı makineyi tutar; partiler başka makinede koşar.
  const dagitVeAyir = async (id: number, adetler: number[]): Promise<number[]> => { const p = await dagit(id, adetler); for (const e of p) await t.makineVer(e, true); return p; };
  const sirayla = async (id: number, adet: number, kez: number): Promise<void> => { for (let i = 0; i < kez; i += 1) await say(id, adet); };

  for (const kanal of ['ret', 'terminal'] as const) for (const k of ['kabul', 'sartli_kabul', 'rework'] as const) test(`${kanal}: 4 parçanın 1 tanesi hatalı, ${k}; kalan 2 + 1 dağıtılır, 4 ürün çıkar`, async () => {
    kanalSec(kanal);
    const x = await kur({ adet: 4, stok: '20' });
    const h = await hataliylaKolsuz(x.id, 1);
    await kararVer(h, k, 1);
    const makine = (await adimlar(x.id)).map((a) => [a.m, a.i]);
    const partiler = await dagit(x.id, [2, 1]);
    assert.deepEqual(await ana(x), [1, false]);
    for (const p of partiler) assert.deepEqual((await adimlar(p)).map((a) => [a.m, a.i]), makine, 'parti makineyi ve istasyonu alır');
    for (const p of partiler) await t.makineVer(p, true);
    assert.deepEqual(await hedefler(x.id, 10, 20, 30), [0, 1, 1]);
    assert.deepEqual(await o().sahip.sorgu(
      "SELECT split_part(s.kaynak_adim, '-o', 2) AS op, r.miktar::int AS m FROM stok_rezerve r LEFT JOIN recete_rota_statu s ON s.id = r.statu_id WHERE r.uretim_emri_id = $1", [x.id]), [{ op: '10', m: 5 }], 'dönen parçanın ayrılanı ana iştedir');
    await bitir(x.id);
    await sirayla(x.id, 1, 2);
    await sirayla(partiler[0]!, 2, 3); await sirayla(partiler[1]!, 1, 3);
    assert.deepEqual([(await emir(x.id)).durum, await urun(x)], ['bitti', 4]);
    await denkMi(x);
    kanalSec('ret');
  });

  test('ikinci adımda kabul, ilk adımda 1 hurda: ana işin yazılı adedi 2, yapılacağı 1; beklemeden kapanır', async () => {
    const x = await kur({ adet: 6, stok: '30' });
    await say(x.id, 5, 1);
    await karar(await hataliylaKolsuz(x.id, 1), 'kabul');
    const partiler = await dagitVeAyir(x.id, [2, 2]);
    assert.deepEqual([await ana(x), await hedefler(x.id, 20, 30)], [[2, false], [0, 1]]);
    await bitir(x.id); await say(x.id, 1);
    for (const p of partiler) await sirayla(p, 2, 2);
    assert.deepEqual([(await emir(x.id)).durum, await urun(x)], ['bitti', 5]);
    await denkMi(x);
  });
  test('aynı adımda bir hatalı hurda, bir hatalı kabul: ana iş 1 parçayla sürer', async () => {
    const x = await kur({ adet: 6, stok: '30' });
    const h = await hataliylaKolsuz(x.id, 1);
    await karar(h, 'hurda');
    await karar(await hatali(x.id, 1), 'kabul');
    const partiler = await dagitVeAyir(x.id, [2, 2]);
    assert.deepEqual([await ana(x), await hedefler(x.id, 10, 20)], [[2, false], [0, 1]]);
    await bitir(x.id); await sirayla(x.id, 1, 2);
    for (const p of partiler) await sirayla(p, 2, 3);
    assert.deepEqual([(await emir(x.id)).durum, await urun(x)], ['bitti', 5]);
    await denkMi(x);
  });
  for (const hurda of [1, 2]) test(`2 parçalık hatalı kolun ${String(hurda)} tanesi rework'te hurda: ana iş ${hurda === 1 ? '1 parçayla sürer' : 'üst kayıttır, partilerle kapanır'}`, async () => {
    const x = await kur({ adet: 6, stok: '30' });
    const h = await hataliylaKolsuz(x.id, 2);
    await karar(h, 'rework');
    if (hurda === 1) { await say(h.kol, 1, 1); await say(h.kol, 1); }
    else { await t.makineVer(h.kol); await yolla((db) => emirBaslat(db, kim('operator'), h.kol)); await sayimYaz(h.kol, 2, 'hurda'); await bitir(h.kol); await yolla((db) => emirBaslat(db, kim('operator'), h.kol)); await bitir(h.kol); }
    const partiler = await dagitVeAyir(x.id, [2, 2]);
    assert.deepEqual(await ana(x), [2, hurda === 2]);
    if (hurda === 1) { await bitir(x.id); await sirayla(x.id, 1, 2); }
    for (const p of partiler) await sirayla(p, 2, 3);
    assert.deepEqual([(await emir(x.id)).durum, await urun(x)], ['bitti', 6 - hurda]);
    await denkMi(x);
  });
  test('hatalı hurda: ana iş bugünkü gibi üst kayıttır, partileri bitince kapanır', async () => {
    const x = await kur({ adet: 4, stok: '20' });
    await karar(await hataliylaKolsuz(x.id, 1), 'hurda');
    const partiler = await dagitVeAyir(x.id, [2, 1]);
    assert.deepEqual(await ana(x), [1, true]);
    await sirayla(partiler[0]!, 2, 3); await sirayla(partiler[1]!, 1, 3);
    assert.deepEqual([(await emir(x.id)).durum, await urun(x)], ['bitti', 3]);
    await denkMi(x);
  });

  // Ana işin kendi parçası kalmamış adımı planda 0 parçadır; operatör sayım yazmadan kapatır.
  test('planlı kol dönmüş, ana iş başlamamış: boş adım terminalden sayımsız biter, dönen parça sonraki adımdan ilerler', async () => {
    kanalSec('terminal');
    const x = await kur({ adet: 5, stok: '25' });
    const kol = await kolAyir(x.id, 1, 1, 20);
    await say(kol, 1);
    const makine = (await adimlar(x.id)).map((a) => [a.m, a.i]);
    const partiler = await dagit(x.id, [2, 2]);
    assert.deepEqual([await ana(x), await hedefler(x.id, 10, 20, 30)], [[1, false], [0, 1, 1]]);
    for (const p of partiler) assert.deepEqual((await adimlar(p)).map((a) => [a.m, a.i]), makine);
    const c = await yolla(async (db) => { await emirBaslat(db, kim('operator'), x.id); return emirBitir(db, kim('operator'), x.id); });
    assert.equal(c.uyari, null);
    await sirayla(x.id, 1, 2);
    for (const p of partiler) await sirayla(p, 2, 3);
    assert.deepEqual([(await emir(x.id)).durum, await urun(x)], ['bitti', 5]);
    await denkMi(x);
    kanalSec('ret');
  });
  test('kol dağıtılan adımda katılmışsa parçası partilere dağıtılır; ana iş 0 adetli üst kayıttır', async () => {
    const x = await kur({ adet: 5, stok: '25' });
    await say(await kolAyir(x.id, 1, 1, 20), 1);
    await say(x.id, 4);
    const partiler = await dagitVeAyir(x.id, [3, 2]);
    assert.deepEqual(await ana(x), [0, true]);
    await sirayla(partiler[0]!, 3, 2); await sirayla(partiler[1]!, 2, 2);
    assert.equal(await urun(x), 5);
    await denkMi(x);
  });

  // 9 mamul, mamul başına 3 parça: 3 parça ayrılır, 24 parçadan 8 mamul dağıtılır.
  for (const k of ['kabul', 'rework', 'hurda'] as const satisfies readonly Karar[]) test(`çarpanlı dal, 3 parça ${k}: ${HURDA[k] ? 'ana iş üst kayıttır' : 'ana iş 1 mamulle sürer'}`, async () => {
    const x = await kur({ adimlar: rota(3) });
    await kararVer(await hataliylaKolsuz(x.id, 3), k, 3);
    const partiler = await dagitVeAyir(x.id, [5, 3]);
    assert.deepEqual(await ana(x), [1, HURDA[k]]);
    for (const [e, n] of [[partiler[0]!, 5], [partiler[1]!, 3]] as const) { await say(e, n * 3, 0, 10); await say(e, n * 3, 0, 20); await say(e, n, 0, 40); await say(e, n, 0, 60); }
    if (!HURDA[k]) {
      assert.deepEqual(await hedefler(x.id, 10, 20, 40, 60), [0, 3, 1, 1]);
      await bitir(x.id); await say(x.id, 3, 0, 20); await say(x.id, 1, 0, 40); await say(x.id, 1, 0, 60);
      await bitti(x);
    }
    assert.deepEqual([(await emir(x.id)).durum, await urun(x)], ['bitti', HURDA[k] ? 8 : 9]);
  });
  test('çarpanlı dalda yarım mamul: 4 mamulün 8 parçasından 1 tanesi kabul; 3 mamul dağıtılır, ana iş 1 parça daha işler', async () => {
    const x = await kur({ adet: 4, stok: '20', adimlar: rota(2) });
    await karar(await hataliylaKolsuz(x.id, 1), 'kabul');
    const partiler = await dagitVeAyir(x.id, [2, 1]);
    assert.deepEqual([await ana(x), await hedefler(x.id, 10, 20, 60)], [[1, false], [1, 2, 1]]);
    await ilkParca(x.id); await bitir(x.id); await say(x.id, 2, 0, 20); await say(x.id, 1, 0, 40); await say(x.id, 1, 0, 60);
    for (const [e, n] of [[partiler[0]!, 2], [partiler[1]!, 1]] as const) { await say(e, n * 2, 0, 10); await say(e, n * 2, 0, 20); await say(e, n, 0, 40); await say(e, n, 0, 60); }
    assert.deepEqual([(await emir(x.id)).durum, await urun(x), await toplam(x.ham)], ['bitti', 4, 0], JSON.stringify(await stok(x.ham)));
  });

  test('geri alma: başlamamış parti ana işe döner, boş adım onun adedini ister; dönen parça kaybolmaz', async () => {
    const x = await kur({ adet: 4, stok: '20' });
    await karar(await hataliylaKolsuz(x.id, 1), 'kabul');
    const [a, b] = await dagitVeAyir(x.id, [2, 1]) as [number, number];
    const c = await geriBirlestir(x.id, a);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await ana(x), await hedefler(x.id, 10, 20)], [[3, false], [2, 3]]);
    await ilkParca(x.id);
    await sayimYaz(x.id, 1); await bitir(x.id);
    const gec = await geriBirlestir(x.id, b);
    assert.notEqual(gec.durum, 200, 'adım bitince parti dönemez');
    await sirayla(x.id, 3, 2); await sirayla(b, 1, 3);
    assert.deepEqual([(await emir(x.id)).durum, await urun(x)], ['bitti', 4]);
    await denkMi(x);
  });
  test('geri alma: dağıtımdan sonra kolun bitişi geri alınmaz; ana işin eksik bitişi geri alınıp tamamlanınca adet ve stok aynıdır', async () => {
    const x = await kur({ adet: 6, stok: '30' });
    const kol = await kolAyir(x.id, 1, 2, 20);
    await say(kol, 2);
    const partiler = await dagitVeAyir(x.id, [2, 2]);
    const c = await bitisiGeriAl(kol, 0);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    await yolla(async (db) => { await emirBaslat(db, kim('operator'), x.id); await emirBitir(db, kim('operator'), x.id); });
    await say(x.id, 1);
    assert.equal(await hedef(x.id, 30), 1);
    const g = await bitisiGeriAl(x.id, 1);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await sayimYaz(x.id, 1); await bitir(x.id); await say(x.id, 2);
    for (const p of partiler) await sirayla(p, 2, 3);
    assert.deepEqual([(await emir(x.id)).durum, await urun(x)], ['bitti', 6]);
    t.uyarilar.splice(0);
    await denkMi(x);
  });
  before(() => { kanalSec('ret'); });
});
