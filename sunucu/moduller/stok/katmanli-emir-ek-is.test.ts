import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { AdimMatrisiCevabi, AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { isEmriDugumleri, testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
import { katmanliOrtam, type K } from './katmanli-emir-ortak.test.ts';

// 5773: çok katmanlı emre elle eklenen iş önündeki işin parçasındadır; alt parça ancak son işi bitince montaja hazırdır. 9 ürün: 9 ALT1, 18 ALT2.
for (const lotlu of [true, false]) describe(`çok katmanlı emre eklenen iş, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = katmanliOrtam(`stok_katman_e_${lotlu ? 'a' : 'k'}`, lotlu);
  const sh = () => t.o().sahip;
  const kur = async (): Promise<K> => {
    const k = await t.katmanKur();
    if (lotlu) await t.ver(k, k.id, 9); else { await t.koy(k, k.id, k.ham[0], 9); await t.koy(k, k.id, k.ham[1], 18); }
    return k;
  };
  const ekle = async (k: K, oncekiOpNo: number | null, opNo: number): Promise<void> => {
    const tip = (await sh().tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/ek-adim`, {
      surum: await t.surum(k.id), oncekiOpNo, opNo, ad: 'Ek iş', operasyonTipiId: tip, kaynak: null, tur: 'ek', aciklama: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null }));
    await t.makineVer(k.id, true);
  };
  const dugumu = async (k: K, op: number): Promise<string | null> =>
    (await sh().tek<{ d: string | null }>('SELECT dugum AS d FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [k.id, op]))!.d;
  const say = async (k: K, ...adimlar: [number, number][]): Promise<void> => { for (const [op, n] of adimlar) await t.say(k.id, n, 0, op); };
  const alt2 = [[2010, 18], [2020, 18]] as [number, number][];
  // Kalite durumu başına toplam; statü ve lot sahibi kipe göre değişir.
  const topla = (l: string[]): Record<string, number> => {
    const r: Record<string, number> = {};
    for (const x of l) { const [, q, m] = /\/(\w+):(.+)$/.exec(x)!; r[q!] = (r[q!] ?? 0) + Number(m); }
    return r;
  };
  const bitti = async (k: K, urun: number): Promise<void> => {
    const h = await t.hal(k);
    assert.deepEqual([topla(h.urun), topla(h.alt1), await t.eksi(k), t.uyarilar.splice(0)], [{ serbest: urun }, {}, 0, []]);
  };

  test('araya eklenen iş: parça son işine kadar bitmiş sayılmaz, montaj onsuz sayılamaz', async () => {
    const k = await kur();
    await say(k, ...alt2);
    await ekle(k, 1010, 1015);
    assert.equal(await dugumu(k, 1015), '0.1');
    for (const op of [1010, 1015]) { await say(k, [op, 9]); assert.deepEqual((await t.hal(k)).alt1, [], `OP ${String(op)}`); }
    await say(k, [1020, 9]);
    assert.deepEqual(topla((await t.hal(k)).alt1), { serbest: 9 });
    await say(k, [10, 9], [20, 9]);
    await bitti(k, 9);
  });

  test('eklenen işin parçası yazılır, rota numarası yazılmaz: sayfada, ilerlemede ve adım matrisinde', async () => {
    const k = await kur();
    await ekle(k, 1010, 1015);
    const a = await t.olur(t.istek<AdimliEmirCevabi>('yonetici', 'GET', `/adimli-emirler/${String(k.id)}`));
    const m = await t.olur(t.istek<AdimMatrisiCevabi>('yonetici', 'GET', '/adimli-emirler/adim-matrisi'));
    const dallar = (l: readonly { opNo: number; dal?: { ad: string; kaynakOpNo: number | null } | null | undefined }[]) => l.filter((x) => x.opNo > 1000 && x.opNo < 2000).map((x) => [x.opNo, x.dal?.ad, x.dal?.kaynakOpNo]);
    const beklenen = [[1010, 'K1', 10], [1015, 'K1', null], [1020, 'K1', 20]];
    assert.deepEqual(dallar(a.emir.isEmirleri), beklenen);
    assert.deepEqual(dallar(m.emirler.find((e) => e.emirId === k.id)!.adimlar), beklenen);
    const ozet = await t.olur(t.istek<{ ilerleme: { adimlar: { opNo: number; dal: string | null; rotaOpNo?: number }[] } }>('yonetici', 'GET', `/uretim-emirleri/${String(k.id)}`));
    assert.deepEqual(ozet.ilerleme.adimlar.filter((x) => x.dal === 'K1').map((x) => [x.opNo, x.rotaOpNo]), [[1010, 10], [1015, undefined], [1020, 20]]);
    const idler = a.emir.isEmirleri.filter((x) => x.opNo > 1000 && x.opNo < 2000).map((x) => x.id), dugumler = await t.tx((db) => isEmriDugumleri(db, idler));
    assert.deepEqual(idler.map((id) => dugumler.get(id)?.kaynakOpNo), [10, null, 20]);
  });

  test('montaj, eklenen işten sonraki iş sayılmadan sayılamaz', async () => {
    const k = await kur();
    await say(k, ...alt2);
    await ekle(k, 1010, 1015);
    await say(k, [1010, 9]);
    await assert.rejects(t.say(k.id, 9, 0, 10), /yetmiyor/);
    assert.deepEqual((await t.hal(k)).urun, []);
  });

  test('önceki iş sayıldıktan sonra araya eklenen iş sonraki sayımı durdurmaz; ardına ikinci ek iş de girer', async () => {
    const k = await kur();
    await say(k, [1010, 9]);
    await ekle(k, 1010, 1015);
    await ekle(k, 1015, 1017);
    assert.equal(await dugumu(k, 1017), '0.1');
    await say(k, [1015, 9], [1017, 9], [1020, 9], ...alt2, [10, 9], [20, 9]);
    await bitti(k, 9);
  });

  for (const [ad, op] of [['ek işte', 1015], ['ek işten sonraki işte', 1020]] as const) test(`${ad} reddedilen 2 parça bitmiş alt parça olmaz`, async () => {
    const k = await kur();
    await ekle(k, 1010, 1015);
    await say(k, [1010, 9]);
    if (op === 1020) await say(k, [1015, 9]);
    await t.basla(k.id, op); await t.sayimYaz(k.id, 6);
    const h = await t.hatali(k.id, 2);
    await t.bitir(k.id); await t.karar(h, 'red');
    if (op === 1015) await say(k, [1020, 7]);
    const s = await t.hal(k);
    assert.deepEqual([topla(s.alt1), topla(s.ham1)], [{ serbest: 7 }, { red: 2 }]);
    await say(k, ...alt2, [10, 7], [20, 7]);
    await bitti(k, 7);
  });

  test('son işin arkasına, iş başlamadan eklenen: parça ek iş bitince hazır olur', async () => {
    const k = await kur();
    await ekle(k, 1020, 1025);
    assert.equal(await dugumu(k, 1025), '0.1');
    await say(k, [1010, 9], [1020, 9]);
    assert.deepEqual((await t.hal(k)).alt1, []);
    await say(k, [1025, 9]);
    assert.deepEqual(topla((await t.hal(k)).alt1), { serbest: 9 });
    await say(k, ...alt2, [10, 9], [20, 9]);
    await bitti(k, 9);
  });

  test('montajdan önceki son alt parçanın arkasına eklenen iş onundur; montaj onsuz sayılamaz, çıkarılınca sıra eski hâline döner (5781)', async () => {
    const k = await kur();
    const sira = async () => (await sh().sorgu<{ n: number }>('SELECT op_no AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [k.id])).map((x) => x.n);
    const once = await sira();
    await ekle(k, 2020, 2030);
    assert.deepEqual(await sira(), [...once.slice(0, 4), 2030, ...once.slice(4)]);
    assert.equal(await dugumu(k, 2030), await dugumu(k, 2020));
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/ek-adim-kaldir`, { surum: await t.surum(k.id), opNo: 2030 }));
    assert.deepEqual(await sira(), once);
    await ekle(k, 2020, 2030);
    await say(k, [1010, 9], [1020, 9], ...alt2, [2030, 18], [10, 9], [20, 9]);
    await bitti(k, 9);
    const k2 = await kur();
    await ekle(k2, 2020, 2030);
    await say(k2, [1010, 9], [1020, 9], ...alt2);
    await assert.rejects(t.say(k2.id, 9, 0, 10), /yetmiyor/);
  });

  test('son işin arkasına, iş sayıldıktan sonra eklenen: hazır parça hazır kalır, sayım durmaz', async () => {
    const k = await kur();
    await say(k, [1010, 9], [1020, 9]);
    await ekle(k, 1020, 1025);
    assert.equal(await dugumu(k, 1025), null);
    await say(k, [1025, 9], ...alt2, [10, 9], [20, 9]);
    await bitti(k, 9);
  });

  const kaldir = async (k: K, opNo: number): Promise<{ durum: number; mesaj?: string }> => {
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/ek-adim-kaldir`, { surum: await t.surum(k.id), opNo });
    return { durum: c.durum, ...(c.durum === 200 ? {} : { mesaj: c.govde.mesaj ?? '' }) };
  };
  for (const [ad, ekler, once, sonra] of [
    ['önündeki iş bitmişken', [1025], [[1020, 9]], [[1025, 9]]],
    ['önündeki ek iş bitmişken', [1025, 1027], [[1020, 9], [1025, 9]], [[1027, 9]]],
  ] as [string, number[], [number, number][], [number, number][]][]) test(`alt parçanın son işi olan ek iş ${ad} çıkarılmaz; sayılınca montaj yürür`, async () => {
    const k = await kur();
    for (const [i, op] of ekler.entries()) await ekle(k, i === 0 ? 1020 : ekler[i - 1]!, op);
    await say(k, [1010, 9], ...once);
    const h = await t.hal(k), c = await kaldir(k, ekler.at(-1)!);
    assert.equal(c.durum, 409); assert.match(c.mesaj!, /alt parçanın son işi/);
    assert.deepEqual(await t.hal(k), h);
    await say(k, ...sonra, ...alt2, [10, 9], [20, 9]);
    await bitti(k, 9);
  });

  test('önündeki iş kısmen sayılmışken de çıkarılmaz; başlamamışsa ya da araya eklenmişse çıkarılır ve emir yürür', async () => {
    const k = await kur();
    await ekle(k, 1020, 1025); await ekle(k, 1010, 1015);
    assert.equal((await kaldir(k, 1025)).durum, 200);
    await ekle(k, 1020, 1025);
    await say(k, [1010, 9]);
    assert.equal((await kaldir(k, 1015)).durum, 200);
    await t.basla(k.id, 1020); await t.sayimYaz(k.id, 3);
    assert.equal((await kaldir(k, 1025)).durum, 409);
    await t.sayimYaz(k.id, 5); await t.bitir(k.id);
    await say(k, [1025, 9], ...alt2, [10, 9], [20, 9]);
    await bitti(k, 9);
  });

  test('en başa eklenen iş hiçbir parçanın değildir; montaja eklenen montajındır', async () => {
    const k = await kur();
    await ekle(k, null, 1005);
    await ekle(k, 10, 15);
    assert.deepEqual([await dugumu(k, 1005), await dugumu(k, 15)], [null, '0']);
    await say(k, [1005, 9], [1010, 9], [1020, 9], [2010, 18]);
    const h = await t.hal(k);
    assert.deepEqual([topla(h.alt1), h.alt2], [{ serbest: 9 }, []]);
    await say(k, [2020, 18], [10, 9], [15, 9], [20, 9]);
    await bitti(k, 9);
  });

  test('son iş fasondayken arkasına eklenen iş: dönen parça hazırdır, sayım durmaz', async () => {
    const firma = (await sh().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason', 'tedarikci', $1, true) RETURNING id", [t.yonetici()]))!.id;
    await sh().sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Nokta', 'fason', 40.1, 29.1, $1)", [firma]);
    testAcilisKontrolModeli('rota');
    const k = await kur().finally(() => testAcilisKontrolModeli('karantina'));
    await sh().sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE uretim_emri_id = $1 AND op_no = 1020', [k.id, firma]);
    await say(k, [1010, 9]);
    const fason = (await sh().tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 1020', [k.id]))!.id;
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/is-emirleri/${String(fason)}/fason-gidis`, { adet: 9 }));
    await ekle(k, 1020, 1025);
    assert.equal(await dugumu(k, 1025), null);
    const siparisSatirId = await t.hizmetSiparisi(firma);
    await sh().sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 9 WHERE id = $1', [siparisSatirId]);
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: k.alt[0], miktar: '9', fasonIsi: { isEmriId: fason }, siparisSatirId }] }));
    await sh().sorgu(`UPDATE stok_bakiye b SET konum_id = (SELECT id FROM stok_konum WHERE istasyon_id = $2) FROM stok_konum k
      WHERE k.id = b.konum_id AND k.kod LIKE '%KABUL' AND b.malzeme_id = $1 AND b.miktar <> 0`, [k.alt[0], k.ist]);
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/is-emirleri/${String(fason)}/fason-tamamla`));
    await say(k, [1025, 9], ...alt2, [10, 9], [20, 9]);
    await bitti(k, 9);
  });
});
