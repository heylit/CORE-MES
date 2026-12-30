import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { testAcilisKontrolModeli, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5628: bölünmüş işte bir parti saymadığı parçayı onayla fasona gönderir; aynı lotsuz satırda duran, öteki partinin saydığı parça yine bulunur
// ve gider. Veriler uydurmadır.
type Adim = readonly [0 | 1 | 2, 'say' | 'git' | 'don', number];
for (const lotlu of [false, true]) describe(`kardeşi saymadan göndermiş partinin gidişi (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, { timeout: 280_000 }, () => {
  const t = fasonOrtami(`stok_kardes_fazlasi_${lotlu ? 'acik' : 'kapali'}`, { lotlu });
  const stok = async (x: FasonIsi): Promise<string[]> => (await t.o().sahip.sorgu<{ s: string }>(
    `SELECT k.tur || ' ' || COALESCE((SELECT split_part(s.kaynak_adim, '-o', 2) FROM recete_rota_statu s WHERE s.id = b.statu_id), 'ham') || ' ' || sum(b.miktar)::float8 AS s
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 GROUP BY k.tur, b.statu_id HAVING sum(b.miktar) <> 0 ORDER BY 1`, [x.k.ham])).map((r) => r.s);
  // Her partinin ilk parçası sayılmıştır. Gidiş taşınamayan adet bırakmaz, dönüş yazılır.
  const kos = async (adimlar: readonly Adim[], elle = '0', adetler: readonly number[] = [5, 4]) => {
    const x = await t.isKur();
    if (elle !== '0') await t.verildi(x.k, elle);
    const emirler = await t.dagit(x.k.id, [...adetler]), isler: FasonIsi[] = [];
    for (const id of emirler) { isler.push({ ...x, k: { ...x.k, id }, isEmriId: await t.adimi(id, 20) }); await t.basla(id); }
    const yap = async ([i, ne, n]: Adim): Promise<void> => {
      if (ne === 'say') await t.sayimYaz(emirler[i]!, n);
      else if (ne === 'git') assert.equal(await t.gidis(isler[i]!, n, { engelOnayi: true }), 0, `${String(i)} partisinin ${String(n)} parçası taşınır`);
      else await t.donusYazildi(isler[i]!, n);
    };
    for (const a of adimlar) await yap(a);
    return { x, yap, isler };
  };
  test('kardeş dördünü saymadan gönderir; sayımı bitmiş partinin beşi de gider, eksi kardeşindir ve sayımıyla kapanır', async () => {
    const g = await kos([[1, 'git', 4], [0, 'say', 4], [0, 'git', 5]]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 -15', 'istasyon ham 15', 'yolda 10 45']);
    for (const a of [[0, 'don', 5], [1, 'say', 3], [1, 'don', 4]] as const) await g.yap(a);
    assert.deepEqual(await stok(g.x), ['kabul 20 45']);
  });
  test('ikisi de eksik sayılmışken kısım kısım gider, sonra sayılır: hiçbir adet taşınamaz kalmaz', async () => {
    const g = await kos([[1, 'git', 3], [1, 'git', 1], [0, 'git', 2], [1, 'say', 1], [0, 'say', 3], [0, 'git', 3], [0, 'don', 5]]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 -15', 'istasyon ham 15', 'kabul 20 25', 'yolda 10 20']);
    for (const a of [[1, 'say', 2], [0, 'say', 1], [1, 'don', 4]] as const) await g.yap(a);
    assert.deepEqual(await stok(g.x), ['kabul 20 45']);
  });
  test('kardeşin fazlası sayımıyla kapandıktan sonra parti yalnız kendi parçasını alır', async () => {
    const g = await kos([[1, 'git', 2], [1, 'say', 3], [0, 'say', 4], [0, 'git', 5]]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 10', 'yolda 10 35']);
    await g.yap([1, 'git', 2]);
    assert.deepEqual(await stok(g.x), ['yolda 10 45']);
  });
  test('elle verilen 45 kg: aynı dizi', async () => {
    const g = await kos([[1, 'git', 4], [0, 'say', 4], [0, 'git', 5], [0, 'don', 5], [1, 'say', 3], [1, 'don', 4]], '45');
    assert.deepEqual([await stok(g.x), await t.elleKalan(g.x)], [['kabul 20 45'], 0]);
  });
  test('üç parti: ikisi saymadan gönderir; birinin sayımı ötekinin eksisini kapatmaz, üçüncü sayılmış parçasını gönderir', async () => {
    const g = await kos([[1, 'git', 3], [2, 'git', 3], [1, 'say', 2], [0, 'say', 2], [0, 'git', 3]], '0', [3, 3, 3]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 -10', 'istasyon ham 10', 'yolda 10 45']);
    for (const a of [[0, 'don', 3], [2, 'say', 2], [2, 'don', 3], [1, 'don', 3]] as const) await g.yap(a);
    assert.deepEqual(await stok(g.x), ['kabul 20 45']);
  });
  test('sayımı bitmiş iki parti aynı anda gönderir: kardeşin eksisi ikisinden de alınmaz, parça iki kez gitmez', async () => {
    const g = await kos([[2, 'git', 3], [0, 'say', 2], [1, 'say', 2]], '0', [3, 3, 3]);
    assert.deepEqual(await Promise.all([t.gidis(g.isler[0]!, 3), t.gidis(g.isler[1]!, 3)]), [0, 0]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 -10', 'istasyon ham 10', 'yolda 10 45']);
  });
  test('eksik sayılmış iki parti onayla gönderir: ikisi de yalnız kendi parçasını alır, üçüncünün sayılmış parçası ona kalır', async () => {
    const g = await kos([[1, 'git', 3], [2, 'say', 2], [0, 'git', 3], [2, 'git', 3]], '0', [3, 3, 3]);
    assert.deepEqual(await stok(g.x), ['istasyon 10 -20', 'istasyon ham 20', 'yolda 10 45']);
    for (const a of [[2, 'don', 3], [0, 'say', 2], [1, 'say', 2], [0, 'don', 3], [1, 'don', 3]] as const) await g.yap(a);
    assert.deepEqual(await stok(g.x), ['kabul 20 45']);
  });
  // Ayrılan kol ile ana iş de kardeş partiler gibidir: açık, parçayı saymadan gönderenindir.
  for (const once of [0, 1] as const) test(`${once === 0 ? 'ana iş' : 'ayrılan kol'} saymadan gönderir, öteki saydığını gönderir`, async () => {
    const x = await t.isKur(), kol = await t.kolAyir(x.k.id, 1, 4), adet = [5, 4] as const, oteki = once === 0 ? 1 : 0;
    const isler: FasonIsi[] = [x, { ...x, k: { ...x.k, id: kol }, isEmriId: await t.adimi(kol, 20) }];
    for (const i of isler) await t.basla(i.k.id);
    assert.equal(await t.gidis(isler[once]!, adet[once], { engelOnayi: true }), 0);
    await t.sayimYaz(isler[oteki]!.k.id, adet[oteki] - 1);
    assert.equal(await t.gidis(isler[oteki]!, adet[oteki], { engelOnayi: true }), 0);
    const acik = (adet[once] - 1) * 5;
    assert.deepEqual(await stok(x), [`istasyon 10 -${String(acik)}`, `istasyon ham ${String(acik)}`, 'yolda 10 45']);
    await t.donusYazildi(isler[oteki]!, adet[oteki]);
    await t.sayimYaz(isler[once]!.k.id, adet[once] - 1);
    await t.donusYazildi(isler[once]!, adet[once]);
    assert.deepEqual(await stok(x), ['kabul 20 45']);
  });
  // Lot akışı kapalıyken aynı kartın başka işi de aynı satırda durur.
  if (!lotlu) test('aynı satırda duran başka işin saydığı parça, partilerin açığına verilmez', async () => {
    const x = await t.isKur({ stok: '90' });
    const oplar = await t.o().sahip.sorgu<{ op: number; m: number | null }>('SELECT op_no AS op, makine_id AS m FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [x.k.id]);
    const kart = (await t.o().sahip.tek<{ urun: number; rev: number; proje: number }>('SELECT malzeme_no AS urun, kaynak_rota_revizyonu_id AS rev, proje_id AS proje FROM uretim_emri WHERE id = $1', [x.k.id]))!;
    testAcilisKontrolModeli('rota');
    const b = (await t.tx((db) => uretimEmriAc(db, t.kim('planlama'), { malzemeNo: kart.urun, adet: 9, teslim: null, kaynakRotaRevizyonId: kart.rev, projeId: kart.proje,
      isEmirleri: oplar.map((o, i) => ({ ...t.adim(i + 1, 0), opNo: o.op, ...(o.m === null ? { kaynak: { tur: 'fason' as const, id: x.firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 } : { kaynak: { tur: 'makine' as const, id: o.m } }) })) })).finally(() => testAcilisKontrolModeli('karantina'))).uretimEmriId;
    await t.o().sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, '5' FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10", [b, x.k.ham]);
    const B: FasonIsi = { ...x, k: { ...x.k, id: b }, isEmriId: await t.adimi(b, 20) };
    await t.basla(b); await t.sayimYaz(b, 5);
    const isler: FasonIsi[] = [];
    for (const id of await t.dagit(x.k.id, [5, 4])) { isler.push({ ...x, k: { ...x.k, id }, isEmriId: await t.adimi(id, 20) }); await t.basla(id); }
    assert.equal(await t.gidis(isler[1]!, 4, { engelOnayi: true }), 0);
    await t.sayimYaz(isler[0]!.k.id, 4);
    assert.equal(await t.gidis(isler[0]!, 5, { engelOnayi: true }), 0);
    assert.equal(await t.gidis(B, 6), 0, 'başka işin parçası yerindedir');
    await t.sayimYaz(isler[1]!.k.id, 3); await t.sayimYaz(b, 3);
    assert.equal(await t.gidis(B, 3), 0);
    await t.donusYazildi(B, 9); await t.donusYazildi(isler[0]!, 5); await t.donusYazildi(isler[1]!, 4);
    assert.deepEqual(await stok(x), ['kabul 20 90']);
  });
});
