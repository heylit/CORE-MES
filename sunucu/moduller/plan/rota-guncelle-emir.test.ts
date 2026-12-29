import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import type { AdimGirdisi } from '#paylasilan/sozlesme/rota.ts';
import { isEmirleriDegistiDinle, ustDonusCozuculeriKaydet } from '../uretim-emirleri/disari.ts';
import { eskiRotaAraci } from './eski-rota-ortak.test.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

const YETKI = "INSERT INTO rol_islemi (rol_id, islem) SELECT r.id, i FROM rol r, unnest(ARRAY['uretim-emirleri.duzenle','uretim-emirleri.adim-yaz']) i WHERE r.kod = 'planlama_proje' ON CONFLICT DO NOTHING";

// 5541: "Rotayı güncelle" emirde yapılmış değişikliği ezmez. Rota ve emir gerçek uçlarla değişir; birleştirme kuralının kendisi
// uretim-emirleri/adim-birlestir-kurallar.test.ts'tedir.
describe('plan (gerçek PostgreSQL): rota güncellenince emirdeki değişiklik kalır (5541)', () => {
  const o = planTestOrtami(), r = eskiRotaAraci(o);
  let firma = 0;
  before(async () => {
    await r.sahip().sorgu(YETKI);
    firma = (await r.sahip().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason 5541', 'tedarikci', $1, true) RETURNING id", [o.durum().yoneticiId]))!.id;
  });
  afterEach(() => r.kapat());
  // Emrin adımları: "op yer süre [adaylar]".
  const adimlar = async (emir: number): Promise<string[]> => (await r.sahip().sorgu<{ m: string }>(
    `SELECT i.op_no || ' ' || CASE WHEN i.fason_firma_id IS NOT NULL THEN 'fason' WHEN i.makine_id = $2 THEN 'A' WHEN i.makine_id = $3 THEN 'B' ELSE 'boş' END || ' ' || coalesce(trim_scale(i.birim_sure_dk)::text, '-')
            || coalesce((SELECT ' [' || string_agg(CASE a.makine_id WHEN $2 THEN 'A' ELSE 'B' END || ' ' || trim_scale(a.birim_sure_dk), ',') || ']' FROM uretim_emirleri_is_emri_adayi a WHERE a.is_emri_id = i.id), '') AS m
       FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 ORDER BY i.sira`, [emir, o.durum().makineA, o.durum().makineB])).map((x) => x.m);
  const yururlukteki = async (urun: number) => (await r.sahip().tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'yururlukte'", [urun]))!.id;
  const rotaDegis = async (urun: number, kur: (e: AdimGirdisi[]) => AdimGirdisi[]) => r.revizyonAc(urun, await yururlukteki(urun), kur);
  const ikinci = (ek: Partial<AdimGirdisi>) => (e: AdimGirdisi[]) => e.map((x, n) => (n === 1 ? { ...x, ...ek } : x));
  const aday = (birimSureDk: number) => ({ kaynak: { tur: 'makine' as const, id: o.durum().makineB }, ayarSuresiDk: 0, birimSureDk }) as unknown as AdimGirdisi['adaylar'][number];
  const makineyeAl = (emir: number, makine: number) => r.emreYaz(emir, 'adim-kaynagi', { opNo: 20, kaynak: { tur: 'makine', id: makine } });
  const ac = async (adaylar: AdimGirdisi['adaylar'] = []) => {
    const { urun, rev } = await r.urunAc([r.adim('A', 6), r.adim('A', 12, { bilesenler: [], adaylar }), r.adim('A', 18, { bilesenler: [] })]);
    return { urun, ...(await r.emirAc(rev)) };
  };

  test('K1, K2, K15, K26: emirde değişen süre kalır, rotada değişen süre gelir; yalnız "korundu" ise iş emri değişmiş sayılmaz', async () => {
    const { urun, emir } = await ac();
    await r.emreYaz(emir, 'is-emri-duzenle', { opNo: 20, birimSureDk: '21' });
    await rotaDegis(urun, (e) => e.map((x, n) => (n === 2 ? { ...x, birimSureDk: 19 } : x)));
    assert.deepEqual((await r.guncelle(emir)).filter((x) => x.includes('korundu')), ['OP 20: emirdeki süre korundu (rotada 12 dk)']);
    assert.deepEqual(await adimlar(emir), ['10 A 6', '20 A 21', '30 A 19']);
    // Yalnız malzemenin miktarı değişen revizyon: "korundu" yazar, iş emri değişti bildirimi gitmez.
    await rotaDegis(urun, (e) => e.map((x) => ({ ...x, bilesenler: x.bilesenler.map((b) => ({ ...b, miktar: 2 })) })));
    let olay = 0;
    const birak = isEmirleriDegistiDinle(async () => { olay += 1; });
    const satirlar = await r.guncelle(emir).finally(birak);
    assert.deepEqual([satirlar.includes('OP 20: emirdeki süre korundu (rotada 12 dk)'), olay], [true, 0], satirlar.join(' | '));
    await rotaDegis(urun, ikinci({ birimSureDk: 13 }));
    assert.deepEqual((await r.guncelle(emir)).filter((x) => x.includes('korundu')), []);
    assert.deepEqual(await adimlar(emir), ['10 A 6', '20 A 13', '30 A 19']);
  });

  test('K10, K27: adım başka sırada ve başka numarayla da emirdeki makinesini ve süresini taşır', async () => {
    const { urun, emir } = await ac([aday(15)]);
    await makineyeAl(emir, o.durum().makineB);
    await r.emreYaz(emir, 'is-emri-duzenle', { opNo: 20, birimSureDk: '21' });
    await rotaDegis(urun, ([a, b, s]) => [a!, { ...r.adim('A', 30, { bilesenler: [] }), opNo: null } as AdimGirdisi, b!, s!]);
    const satirlar = await r.guncelle(emir);
    const l = await adimlar(emir);
    assert.deepEqual([l.length, l.filter((x) => x.includes(' B 21 [A 12]')).length], [4, 1], l.join(' | '));
    assert.ok(satirlar.includes('1 adımda emirdeki makine ya da kişi korundu'), satirlar.join(' | '));
  });

  test('K17: adaya geçirilmiş adımda rotanın yeni süreleri doğru makineye yazılır; adaylıktan çıkarılan makineden rotadakine dönülür', async () => {
    const { urun, emir } = await ac([aday(18)]);
    await makineyeAl(emir, o.durum().makineB);
    assert.equal((await adimlar(emir))[1], '20 B 18 [A 12]');
    for (const [ek, beklenen] of [[{ birimSureDk: 13 }, '20 B 18 [A 13]'], [{ adaylar: [aday(20)] }, '20 B 20 [A 13]'], [{ adaylar: [] }, '20 A 13']] as const) {
      await rotaDegis(urun, ikinci(ek as Partial<AdimGirdisi>));
      await r.guncelle(emir);
      assert.equal((await adimlar(emir))[1], beklenen);
    }
  });

  test('K5, K18: fasona alınmış adım rotada süre değişince de firmada kalır', async () => {
    const { urun, emir } = await ac();
    await r.emreYaz(emir, 'uretim-yeri', { opNo: 20, yer: 'fason', firmaId: firma, terminGun: 5 });
    await rotaDegis(urun, ikinci({ birimSureDk: 13 }));
    const satirlar = await r.guncelle(emir);
    assert.deepEqual(await adimlar(emir), ['10 A 6', '20 fason -', '30 A 18']);
    assert.ok(satirlar.includes('OP 20 firmada; yeni süre (13 dk) içeri alınırsa elle yazılır'), satirlar.join(' | '));
  });

  test('K24: fasonu içeri alınmış adımın ardına dış kontrol gelirse adım fasona döner, kontrol adımı eklenir; dış kontrol yoksa içeride kalır', async () => {
    const fason = () => r.adim('A', 12, { bilesenler: [], kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 });
    const { urun, rev } = await r.urunAc([r.adim('A', 6), fason(), r.adim('A', 18, { bilesenler: [] })]);
    const { emir } = await r.emirAc(rev);
    await r.emreYaz(emir, 'uretim-yeri', { opNo: 20, yer: 'ic', firmaId: null, terminGun: null });
    await makineyeAl(emir, o.durum().makineB);
    await r.emreYaz(emir, 'is-emri-duzenle', { opNo: 20, ayarSuresiDk: '0', birimSureDk: '14' });
    await rotaDegis(urun, ikinci({ terminGun: 7 }));
    await r.guncelle(emir);
    assert.deepEqual(await adimlar(emir), ['10 A 6', '20 B 14', '30 A 18']);
    const gkk = (await r.sahip().tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK'"))!.id;
    await rotaDegis(urun, ([a, b, s]) => [a!, { ...b!, terminGun: 7 }, { ...r.adim('A', 1, { bilesenler: [] }), opNo: null, operasyonTipiId: gkk, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 2, kontrolDisi: true } as AdimGirdisi, s!]);
    const satirlar = await r.guncelle(emir);
    assert.deepEqual((await adimlar(emir)).map((x) => x.split(' ')[1]), ['A', 'fason', 'boş', 'A']);
    assert.ok(satirlar.includes('OP 20: emirdeki yer yeni rotaya uymuyor, rotadaki yer yazıldı'), satirlar.join(' | '));
  });

  test('K20: korunacak makine pasif ya da firma artık fason değilse güncelleme geçer, rotadaki yer yazılır', async () => {
    const a = await ac(), b = await ac();
    await makineyeAl(a.emir, o.durum().makineB);
    await r.emreYaz(b.emir, 'uretim-yeri', { opNo: 20, yer: 'fason', firmaId: firma, terminGun: 5 });
    for (const x of [a, b]) await rotaDegis(x.urun, (e) => e.map((y, n) => (n === 2 ? { ...y, birimSureDk: 19 } : y)));
    await r.sahip().sorgu('UPDATE makine SET aktif = false WHERE id = $1', [o.durum().makineB]);
    await r.sahip().sorgu('UPDATE musteri_tedarikci_firma SET fason = false WHERE id = $1', [firma]);
    try {
      for (const x of [a, b]) {
        assert.ok((await r.guncelle(x.emir)).includes('OP 20: emirdeki kaynak artık kullanılamıyor, rotadaki yer yazıldı'));
        assert.deepEqual(await adimlar(x.emir), ['10 A 6', '20 A 12', '30 A 19']);
      }
    } finally {
      await r.sahip().sorgu('UPDATE makine SET aktif = true WHERE id = $1', [o.durum().makineB]);
      await r.sahip().sorgu('UPDATE musteri_tedarikci_firma SET fason = true WHERE id = $1', [firma]);
    }
  });

  test('K29: gidişi yazılmış fason adımın firması, rota yeri de değiştirse kalır', async () => {
    const { urun, emir, isler } = await ac();
    await r.emreYaz(emir, 'uretim-yeri', { opNo: 20, yer: 'fason', firmaId: firma, terminGun: 5 });
    await r.sahip().sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id) VALUES ($1, 'gidis', 4, $2)", [isler[1], o.durum().yoneticiId]);
    await rotaDegis(urun, ikinci({ kaynak: { tur: 'makine', id: o.durum().makineB } }));
    // Firma kartı sonradan değişse de iş firmadadır.
    await r.sahip().sorgu('UPDATE musteri_tedarikci_firma SET fason = false WHERE id = $1', [firma]);
    const satirlar = await r.guncelle(emir).finally(() => r.sahip().sorgu('UPDATE musteri_tedarikci_firma SET fason = true WHERE id = $1', [firma]));
    assert.equal((await adimlar(emir))[1], '20 fason -');
    assert.ok(satirlar.includes('OP 20: siparişi açık, yeri değişmedi; siparişi kontrol edin.'), satirlar.join(' | '));
  });

  test('K20: emirde elle eklenmiş aday sonradan pasif olduysa listeden çıkar, güncelleme geçer', async () => {
    const { urun, emir } = await ac();
    await r.emreYaz(emir, 'adim-adaylari', { opNo: 20, adaylar: [{ tur: 'makine', id: o.durum().makineB }] });
    assert.equal((await adimlar(emir))[1], '20 A 12 [B 12]');
    await rotaDegis(urun, (e) => e.map((x, n) => (n === 2 ? { ...x, birimSureDk: 19 } : x)));
    await r.sahip().sorgu('UPDATE makine SET aktif = false WHERE id = $1', [o.durum().makineB]);
    const satirlar = await r.guncelle(emir).finally(() => r.sahip().sorgu('UPDATE makine SET aktif = true WHERE id = $1', [o.durum().makineB]));
    assert.deepEqual(await adimlar(emir), ['10 A 6', '20 A 12', '30 A 19']);
    assert.ok(satirlar.includes('OP 20: artık kullanılamayan aday çıkarıldı'), satirlar.join(' | '));
  });

  test('K21: satın alma siparişi açık fason adım, rota yeri değiştirse de firmasında kalır; yalnız talebi olan adım rotaya geçer', async () => {
    for (const [asama, beklenen] of [['siparis', '20 fason -'], ['talep', '20 B 12']] as const) {
      const { urun, emir } = await ac();
      await r.emreYaz(emir, 'uretim-yeri', { opNo: 20, yer: 'fason', firmaId: firma, terminGun: 5 });
      await rotaDegis(urun, ikinci({ kaynak: { tur: 'makine', id: o.durum().makineB } }));
      const bag = ustDonusCozuculeriKaydet({
        tedarikler: (_db, isler) => Promise.resolve(isler.map((isEmriId) => ({ isEmriId, asama, talepNo: 'ORN-T1', siparisNo: asama === 'siparis' ? 'ORN-S1' : null }))),
        acikGidisVar: () => Promise.resolve(false), uretimLotuVar: () => Promise.resolve(false),
      });
      const satirlar = await r.guncelle(emir).finally(() => { ustDonusCozuculeriKaydet(bag); });
      assert.equal((await adimlar(emir))[1], beklenen);
      assert.equal(satirlar.includes('OP 20: siparişi açık, yeri değişmedi; siparişi kontrol edin.'), asama === 'siparis', satirlar.join(' | '));
    }
  });

  test('K19: başlamışken atlanan adım beklemeye dönünce sonraki güncellemede rotanın süresini alır, "korundu" yazmaz', async () => {
    const { urun, emir } = await ac();
    await r.baslat(emir, 10);
    await rotaDegis(urun, (e) => e.map((x, n) => (n === 0 ? { ...x, birimSureDk: 7 } : x)));
    await r.guncelle(emir);
    assert.equal((await adimlar(emir))[0], '10 A 6');
    await r.sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL WHERE uretim_emri_id = $1 AND op_no = 10", [emir]);
    await rotaDegis(urun, (e) => e.map((x, n) => (n === 2 ? { ...x, birimSureDk: 19 } : x)));
    assert.deepEqual((await r.guncelle(emir)).filter((x) => x.includes('korundu')), []);
    assert.deepEqual(await adimlar(emir), ['10 A 7', '20 A 12', '30 A 19']);
    assert.equal((await r.sahip().tek<{ n: number }>('SELECT count(deger_revizyonu_id)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [emir]))!.n, 0);
  });

  test('K19: art arda iki güncellemede atlanan adım ilk geldiği revizyonu taşır; beklemeye dönünce rotanın süresini alır', async () => {
    const { urun, emir } = await ac();
    await r.baslat(emir, 10);
    const sonAdim = (birimSureDk: number) => (e: AdimGirdisi[]) => e.map((x, n) => (n === 2 ? { ...x, birimSureDk } : x));
    await rotaDegis(urun, (e) => e.map((x, n) => (n === 0 ? { ...x, birimSureDk: 7 } : x)));
    await r.guncelle(emir);
    await rotaDegis(urun, sonAdim(19));
    await r.guncelle(emir);
    await r.sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL WHERE uretim_emri_id = $1 AND op_no = 10", [emir]);
    await rotaDegis(urun, sonAdim(20));
    assert.deepEqual((await r.guncelle(emir)).filter((x) => x.includes('korundu')), []);
    assert.deepEqual(await adimlar(emir), ['10 A 7', '20 A 12', '30 A 20']);
  });
});
