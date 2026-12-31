import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { AltParcaEkleCevabi, AltParcaEkleDurumu, AltParcaEkleDurumuCevabi } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import { ADIMIN_KAYITLARI } from './alt-parca-ekle.ts';
import { siparisAltParcaOrtami, T } from './siparis-alt-parca-ortak.test.ts';

// 5666 dilim 3: alt parçasız açılmış taslak emre alt parça ekleme. Eski emir, alt parçaları "stoktan" seçilerek açılan emirle aynıdır. Veriler uydurmadır.
describe('5666 Alt parçaları ekle (gerçek PostgreSQL)', () => {
  const t = siparisAltParcaOrtami('siparis_alt_parca_e');
  const { o, c, tek, istek, tamam, siparisOnayla, emirler, montaj, stokGir, sayilar, tekEmir, surum } = t;
  const durum = async (id: number): Promise<AltParcaEkleDurumu | null> => (await tamam<AltParcaEkleDurumuCevabi>(c.yazan, 'GET', `/rota/emirler/${String(id)}/alt-parcalar`)).durum;
  const ekle = (id: number, s: number, secimler: { malzemeNo: number; secim: 'uret' | 'stok' }[] = [], cerez = c.yazan) => istek(cerez, 'POST', `/rota/emirler/${String(id)}/alt-parcalari-ekle`, { surum: s, secimler });
  type Kart = Awaited<ReturnType<typeof montaj>>;
  async function eski(k: Kart, ek: Partial<Parameters<typeof siparisOnayla>[0][number]> = {}) {
    const s = await siparisOnayla([{ malzemeNo: k.m, miktar: '7', termin: T, ...ek }], [k.a1, k.a2].map((malzemeNo) => ({ kalem: 0, malzemeNo, secim: 'stok' as const })));
    return { s, e: await tekEmir(s) };
  }
  const satirlar = (tablo: string, id: number) => o().sahip.sorgu<Record<string, unknown>>(`SELECT * FROM ${tablo} WHERE id = $1`, [id]);

  test('emir aynı kalır, adımları ilk günden alt parçalı açılmış emirle aynı olur', async () => {
    const k = await montaj();
    const { s, e } = await eski(k);
    assert.deepEqual(await sayilar(e.id), { '-': 2 });
    const d = (await durum(e.id))!;
    assert.deepEqual([d.eksik, d.engel, d.satir.adet, d.satir.altParcalar?.dugumler.length, d.altParcaStogu.map((x) => x.serbest)], [2, null, 7, 2, [0, 0]]);
    const once = (await satirlar('uretim_emri', e.id))[0]!;
    const r = await ekle(e.id, d.surum);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json<AltParcaEkleCevabi>().uyarilar, []);
    assert.deepEqual(await sayilar(e.id), { '0.1': 2, '0.2': 3, 0: 2 });
    const sonra = (await satirlar('uretim_emri', e.id))[0]!;
    for (const a of ['emir_no', 'siparis_satiri_id', 'proje_id', 'oncelik', 'teslim', 'teslim_bagli', 'adet', 'durum', 'acilis_kaynagi']) assert.deepEqual(sonra[a], once[a], a);
    assert.deepEqual((await emirler(s.satirlar[0]!)).map((x) => x.id), [e.id]);
    // Aynı ürünün yeni siparişi alt parçalarıyla açılır; iki emir satır satır aynıdır.
    const yeni = await tekEmir(await siparisOnayla([{ malzemeNo: k.m, miktar: '7', termin: T }]));
    assert.deepEqual(await t.tumEmir(e.id), await t.tumEmir(yeni.id));
    assert.deepEqual(await t.ihtiyac(e.id), await t.ihtiyac(yeni.id));
    assert.equal(await durum(e.id), null);
    assert.equal((await ekle(e.id, Number(sonra['surum']))).statusCode, 409);
  });

  test('seçilen parça stoktan kalır, eksiği uyarıdır; hepsi stoktan ise eklenmez', async () => {
    const k = await montaj();
    const { e } = await eski(k);
    const { surum: sr } = (await durum(e.id))!;
    const hic = await ekle(e.id, sr, [k.a1, k.a2].map((malzemeNo) => ({ malzemeNo, secim: 'stok' as const })));
    assert.deepEqual([hic.statusCode >= 400, await sayilar(e.id)], [true, { '-': 2 }], hic.body);
    const r = await ekle(e.id, sr, [{ malzemeNo: k.a1, secim: 'stok' }]);
    assert.equal(r.statusCode, 200, r.body);
    assert.match(r.json<AltParcaEkleCevabi>().uyarilar.join('|'), /^Kalem 1: .* stoktan karşılanacak, 7 adet eksik\.$/);
    assert.deepEqual(await sayilar(e.id), { '0.2': 3, 0: 2 });
  });

  test('stok yetiyorsa, emir elle açıldıysa, planlıysa ya da zaten alt parçalıysa uyarı yoktur', async () => {
    const k = await montaj();
    const { s, e } = await eski(k);
    assert.equal((await durum(e.id))?.eksik, 2);
    await stokGir(k.a1, '7');
    assert.equal((await durum(e.id))?.eksik, 1);
    await stokGir(k.a2, '14');
    assert.equal(await durum(e.id), null);
    assert.equal(await durum((await tekEmir(await siparisOnayla([{ malzemeNo: k.m, miktar: '3', termin: T }]))).id), null);
    const y = await eski(await montaj());
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [y.e.id]);
    assert.equal(await durum(y.e.id), null);
    assert.equal((await ekle(y.e.id, await surum('uretim_emri', y.e.id))).statusCode, 409);
    const proje = Number((await satirlar('uretim_emri', e.id))[0]!['proje_id']);
    const rev = await tek("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'yururlukte'", [(await montaj()).m]);
    const elle = await tamam<{ uretimEmriId: number }>(c.yazan, 'POST', `/rota/revizyonlar/${String(rev)}/emre-kopyala`, { projeId: proje, adet: 2, teslim: null, taslak: true });
    assert.equal(await durum(elle.uretimEmriId), null);
    assert.ok(s.id > 0);
  });

  test('emirde kayıt varsa neden yazılır, sunucu da reddeder ve hiçbir kayıt silinmez', async () => {
    const ilk = (id: number) => tek('SELECT min(id) AS id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [id]);
    const sor = (sql: string, p: unknown[]) => o().sahip.sorgu(sql, p);
    const kisi = t.yoneticiId();
    const durumlar: [ad: string, kur: (emir: number, isEmri: number) => Promise<unknown>, neden: RegExp][] = [
      ['başlamış', (_, i) => sor("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [i]), /başlamış/],
['elle statü', (_, i) => sor("INSERT INTO uretim_emirleri_adim_statusu (is_emri_id, olay, statu, sistem_statusu, kisi_id) VALUES ($1, 'yaz', 'x', 'y', $2)", [i, kisi]), /kayıt var/],
      ['kontrol lotları', (_, i) => sor('INSERT INTO uretim_emirleri_kontrol_lotu (is_emri_id, lot_no, adet, acan_id) VALUES ($1, 1001, 3, $2), ($1, 1002, 4, $2)', [i, kisi]), /^Kalite operasyonu kontrol lotlarına bölünmüş: OP \d+\. Önce emrin kalite sayfasından tek lot yapın\.$/],
      ['hazırlık onayı', (_, i) => sor("INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, kisi_id) VALUES ($1, 'malzeme', 'onay', 'eksik', $2)", [i, kisi]), /kayıt var/],
      ['plan', (_, i) => sor('INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now(), now() + interval \'1 hour\', $3)', [i, t.makine(), kisi]), /kayıt var/],
      ['talep', (e) => sor("INSERT INTO satin_alma_talep (id, no, baslik, talep_eden_kisi_id, acan_kisi_id, uretim_emri_id) VALUES (gen_random_uuid(), 'ORN-T-1', 'Deneme', $2, $2, $1)", [e, kisi]), /kayıt var/],
      ['ayrılmış malzeme', (e) => sor('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 1)', [t.hammadde(), e]), /kayıt var/],
      ['adım notu', (e) => sor("INSERT INTO emir_adim_notu (emir_id, malzeme_no, op_no, adim_sira, kisi_id, metin) SELECT id, malzeme_no, 10, 1, $2, 'Deneme not' FROM uretim_emri WHERE id = $1", [e, kisi]), /kayıt var/],
      ['işaretli kontrol', async (e, i) => {
        await sor("INSERT INTO emir_adimi (emir_id, is_emri_id, sira, ad, asama) VALUES ($1, $2, 91, 'Deneme kontrol', 'uretim')", [e, i]);
        await sor("INSERT INTO emir_adimi_olayi (adim_id, kisi_id, olay) SELECT max(id), $1, 'tamamla' FROM emir_adimi", [kisi]);
      }, /işaretlenmiş kontrol/],
      ['süre değişmiş', (_, i) => sor('UPDATE uretim_emirleri_is_emri SET birim_sure_dk = birim_sure_dk + 1 WHERE id = $1', [i]), /elle değiştirilmiş/],
      ['ek adım', (_, i) => sor("UPDATE uretim_emirleri_is_emri SET tur = 'ek', ek_aciklama = 'x' WHERE id = $1", [i]), /elle adım/],
      ['elle madde', (e, i) => sor("INSERT INTO emir_adimi (emir_id, is_emri_id, sira, ad, asama, ekleyen_id, eklenme) VALUES ($1, $2, 90, 'Deneme madde', 'hazirlik', $3, now())", [e, i, kisi]), /elle madde/],
    ];
    for (const [ad, kur, neden] of durumlar) {
      const { e } = await eski(await montaj());
      const sr = (await durum(e.id))!.surum;
      await kur(e.id, await ilk(e.id));
      assert.match((await durum(e.id))?.engel ?? 'engel yok', neden, ad);
      const once = await t.tumEmir(e.id);
      const r = await ekle(e.id, sr);
      assert.equal(r.statusCode, 409, `${ad}: ${r.body}`);
      assert.deepEqual(await t.tumEmir(e.id), once, ad);
    }
    const bolunen = await eski(await montaj(), { takvim: [['3', '2027-01-10'], ['4', T]] });
    const b = await durum(bolunen.e.id);
    assert.deepEqual([b?.satir.adet, b?.eksik], [7, 2]);
    assert.match(b?.engel ?? 'engel yok', /alt partisi/);
    assert.equal((await ekle(bolunen.e.id, await surum('uretim_emri', bolunen.e.id))).statusCode, 409);
  });

  test('adımla birlikte silinen her tablo ya engeldir ya da rotadan yeniden yazılır', async () => {
    const rotadan = ['uretim_emirleri_is_emri_adayi', 'uretim_emirleri_is_emri_bileseni', 'uretim_emirleri_is_emri_dali', 'uretim_emirleri_is_emri_onculu', 'rota_is_emri_sartnamesi', 'rota_is_emri_ekipmani', 'rota_is_emri_yeri',
      // Tek seferlik göçün izi, yeni emirde yazılmaz.
      'uretim_emirleri_kontrol_dugumu_izi',
      // Adımla silinmez, emirde kalır ve yeniden kurulan aynı operasyona geçer (5682; aşağıdaki test).
      'kalite_merkezi_emir_plani',
      // Yalnız açık lot engeldir (5682): yukarıdaki ve aşağıdaki test.
      'uretim_emirleri_kontrol_lotu'];
    const l = await o().sahip.sorgu<{ ad: string }>("SELECT DISTINCT conrelid::regclass::text AS ad FROM pg_constraint WHERE contype = 'f' AND confrelid = 'uretim_emirleri_is_emri'::regclass AND confdeltype IN ('c', 'n')");
    assert.deepEqual(l.map((x) => x.ad).filter((x) => !rotadan.includes(x) && !ADIMIN_KAYITLARI.includes(x)), []);
  });

  test('sürüm değiştiyse ve yetki yoksa reddedilir; aynı anda iki istekten biri yazar', async () => {
    const { e } = await eski(await montaj());
    const sr = (await durum(e.id))!.surum;
    assert.equal((await ekle(e.id, sr - 1)).statusCode, 409);
    const op = await t.kisi('operator');
    assert.equal((await ekle(e.id, sr, [], op)).statusCode, 403);
    assert.equal((await istek(op, 'GET', `/rota/emirler/${String(e.id)}/alt-parcalar`)).statusCode, 403);
    const l = await Promise.all([ekle(e.id, sr), ekle(e.id, sr)]);
    assert.deepEqual(l.map((x) => x.statusCode).sort(), [200, 409]);
    assert.deepEqual(await sayilar(e.id), { '0.1': 2, '0.2': 3, 0: 2 });
  });

  test('rota değiştiyse emir yürürlükteki revizyonla kurulur; takvimli kalem partilere dağılır', async () => {
    const k = await montaj();
    const { s, e } = await eski(k, { miktar: '9' });
    const eskiRev = Number((await satirlar('uretim_emri', e.id))[0]!['kaynak_rota_revizyonu_id']);
    const { id } = await tamam<{ id: number }>(c.yazan, 'POST', `/rota/urunler/${String(k.m)}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: eskiRev } });
    await t.yururlugeAl(id, await surum('rota_revizyonu', id));
    const d = (await durum(e.id))!;
    assert.deepEqual([d.revizyon.id, d.engel], [id, null]);
    for (const [i, [adet, termin]] of ([['4', '2027-01-10'], ['5', T]] as const).entries()) await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4) RETURNING id', [s.satirlar[0], i + 1, adet, termin]);
    const r = await ekle(e.id, d.surum);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json<AltParcaEkleCevabi>().uyarilar, []);
    assert.equal((await satirlar('uretim_emri', e.id))[0]!['kaynak_rota_revizyonu_id'], id);
    const partiler = (await emirler(s.satirlar[0]!)).filter((x) => x.ust === e.id);
    assert.deepEqual(partiler.map((x) => x.adet), [4, 5]);
    for (const p of partiler) assert.deepEqual(await sayilar(p.id), { '0.1': 2, '0.2': 3, 0: 2 });
  });

  test('birleştirilmiş kontrol lotları eklemeyi durdurmaz', async () => {
    const { e } = await eski(await montaj());
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_kontrol_lotu (is_emri_id, lot_no, adet, acan_id, kapandi) SELECT min(id), 1001, 7, $2::int, now() FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [e.id, t.yoneticiId()]);
    const d = (await durum(e.id))!;
    assert.equal(d.engel, null);
    assert.equal((await ekle(e.id, d.surum)).statusCode, 200);
    assert.deepEqual(await sayilar(e.id), { '0.1': 2, '0.2': 3, 0: 2 });
  });

  test('emre yazılmış numune planı eklemeyi durdurmaz: emrin aynı operasyonunda kalır, alt parçanın operasyonuna geçmez, partilere de gider', async () => {
    const adimlari = async (id: number) => o().sahip.sorgu<{ id: number; dugum: string | null; op: number }>('SELECT id, dugum, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id]);
    const planYolu = (emir: number, adim: number) => `/kalite-merkezi/uretim-emirleri/${String(emir)}/adimlar/${String(adim)}/numune-plani`;
    const ozel = async (emir: number, adim: number) => (await tamam<{ emir: { kurallar: { ne: string }[] } | null }>(c.yazan, 'GET', planYolu(emir, adim))).emir?.kurallar.map((x) => x.ne) ?? null;
    const planli = async (ek: Parameters<typeof eski>[1] = {}) => {
      const x = await eski(await montaj(), ek);
      const [ilk] = await adimlari(x.e.id);
      await tamam(c.yazan, 'POST', planYolu(x.e.id, ilk!.id), { hedef: 'emir', kurallar: [{ kimlik: 'i', ne: 'ilk', kapi: true, kim: ['kalite'], balonlar: 'hepsi' }], emirSurumu: null, parcaSurumu: null });
      return x;
    };
    const planlari = async (id: number) => Promise.all((await adimlari(id)).map(async (a) => [a.dugum, await ozel(id, a.id)] as const));
    const beklenen = [['0.1', null], ['0.1', null], ['0', ['ilk']], ['0.2', null], ['0.2', null], ['0.2', null], ['0', null]];
    const sirala = (l: readonly (readonly [string | null, string[] | null])[]) => l.map((x) => JSON.stringify(x)).sort();
    const { e } = await planli();
    const d = (await durum(e.id))!;
    assert.equal(d.engel, null);
    assert.equal((await ekle(e.id, d.surum)).statusCode, 200);
    assert.deepEqual(sirala(await planlari(e.id)), sirala(beklenen as [string, string[] | null][]));

    const k = await planli({ miktar: '9' });
    for (const [i, [adet, termin]] of ([['4', '2027-01-10'], ['5', T]] as const).entries()) await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4) RETURNING id', [k.s.satirlar[0], i + 1, adet, termin]);
    assert.equal((await ekle(k.e.id, (await durum(k.e.id))!.surum)).statusCode, 200);
    const partiler = (await emirler(k.s.satirlar[0]!)).filter((x) => x.ust === k.e.id);
    assert.equal(partiler.length, 2);
    for (const x of partiler) assert.deepEqual(sirala(await planlari(x.id)), sirala(beklenen as [string, string[] | null][]));
  });
});
