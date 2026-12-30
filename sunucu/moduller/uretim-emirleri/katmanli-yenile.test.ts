import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isEmirleriDegistiDinle } from './disari.ts';
import { katmanliYenileOrtami, type Adim } from './katmanli-yenile-ortak.test.ts';

// 5693: hiç başlamamış çok katmanlı emre yürürlükteki rotalar uygulanır (gerçek PostgreSQL, gerçek uçlar).
describe('çok katmanlı emre yürürlükteki rota (gerçek PostgreSQL)', () => {
  const o = katmanliYenileOrtami('katmanli_yenile');
  const { ucKat, ac, uygula, pencere, adimlar, emri, degistir, sureEkle, icerik, yeniAdim, komut, urunAc, parca } = o;
  const oz = (l: Adim[]) => l.map((x) => [x.id, x.op, x.dugum, x.operasyon, x.oncul]);
  const kod = async (no: number) => (await o.sahip().tek<{ k: string }>('SELECT stok_kodu AS k FROM malzeme_katalog_karti WHERE no = $1', [no]))!.k;

  test('kabul 1: yalnız süreler değişince kimlik, OP no ve öncüller aynı kalır; süreler yeni, emir yeni patlatmaya bağlanır, eskisi durur', async () => {
    const { m, a, b, k } = await ucKat();
    const e = await ac(m);
    const [once, emir] = [await adimlar(e), await emri(e)];
    for (const [i, u] of [m, a, b, k].entries()) await degistir(u, sureEkle(i + 1));
    const p = await pencere(e);
    assert.deepEqual(p.parcalar.map((x) => [x.malzemeId, x.degisim]).sort(), [[m, 'degisti'], [a, 'degisti'], [b, 'degisti'], [k, 'degisti']].sort());
    assert.ok(p.parcalar.every((x) => x.eskiHarf !== null && x.yeniHarf !== null && x.eskiHarf !== x.yeniHarf));
    await uygula(e);
    const sonra = await adimlar(e), ek = new Map([[m, 1], [a, 2], [b, 3], [k, 4]]);
    assert.deepEqual(oz(sonra), oz(once));
    assert.deepEqual(sonra.map((x) => x.sure), once.map((x) => x.sure + ek.get(x.malzeme)!));
    const son = await emri(e);
    assert.notEqual(son.patlatma, emir.patlatma);
    assert.equal(son.rev, await o.yururlukteki(m));
    assert.equal((await o.sahip().tek<{ n: number }>('SELECT count(*)::int AS n FROM rota_patlamis_rota WHERE patlatma_id = $1', [emir.patlatma]))!.n > 0, true, 'eski patlatma durur');
    assert.deepEqual(await icerik(e), await icerik(await ac(m)), 'güncellenen emir, şimdi açılan emirle aynıdır');
  });

  test('kabul 2: yalnız alt parça değişince uygulanır, kökün revizyonu aynı kalır; hiçbiri değişmediyse "zaten" der', async () => {
    const { m, k } = await ucKat();
    const e = await ac(m), emir = await emri(e);
    assert.equal((await pencere(e)).hal, 'guncel');
    const r = await o.uygulaYanit(e);
    assert.deepEqual([r.statusCode, r.body.includes('Emir zaten yürürlükteki rotayla açılmış.')], [409, true]);
    await degistir(k, sureEkle(5));
    const degisen = await uygula(e);
    assert.equal((await emri(e)).rev, emir.rev);
    assert.ok(degisen.length === 2 && degisen.every((x) => x.startsWith(`${'ORN-'}`) && x.includes('birim süre')), degisen.join(' | '));
    assert.ok(degisen[0]!.startsWith(`${await kod(k)} OP `));
  });

  for (const [ad, kur] of Object.entries({
    ortaya: (l) => [l[0]!, yeniAdim(), l[1]!, l[2]!], basa: (l) => [{ ...yeniAdim(), bilesenler: l[0]!.bilesenler }, { ...l[0]!, bilesenler: [] }, l[1]!, l[2]!], sona: (l) => [...l, yeniAdim()],
    'bas cikar': (l) => [{ ...l[1]!, bilesenler: l[0]!.bilesenler }, l[2]!], 'orta cikar': (l) => [l[0]!, l[2]!], 'son cikar': (l) => [l[0]!, l[1]!], sira: (l) => [{ ...l[1]!, bilesenler: l[0]!.bilesenler }, { ...l[0]!, bilesenler: [] }, l[2]!],
  } satisfies Record<string, Parameters<typeof degistir>[1]>)) test(`kabul 3 (${ad}): alt parçanın adımı değişince emir şimdi açılanla aynıdır, kalan adım kimliğini ve OP numarasını korur`, async () => {
    const { m, b } = await ucKat();
    const e = await ac(m), once = await adimlar(e);
    await degistir(b, kur);
    await uygula(e);
    const sonra = await adimlar(e), eski = new Map(once.map((x) => [x.id, x]));
    for (const x of sonra) { const y = eski.get(x.id); if (y !== undefined) assert.deepEqual([x.op, x.operasyon, x.malzeme], [y.op, y.operasyon, y.malzeme]); }
    assert.equal(sonra.filter((x) => eski.has(x.id)).length, ad.includes('cikar') ? once.length - 1 : once.length);
    assert.deepEqual(await icerik(e), await icerik(await ac(m)));
  });

  test('E9: rotada numaralar yeniden dizilince iş emri kendi operasyonunda kalır', async () => {
    const { m, b } = await ucKat();
    const e = await ac(m), once = await adimlar(e);
    await degistir(b, (l) => [l[0]!, { ...yeniAdim(), opNo: null }, l[1]!, l[2]!].map((x) => ({ ...x, opNo: x.opNo === 10 ? 10 : x.opNo === null ? null : x.opNo })));
    await uygula(e);
    const sonra = await adimlar(e);
    for (const x of once) assert.equal(sonra.find((y) => y.id === x.id)?.operasyon, x.operasyon);
    assert.equal(new Set(sonra.map((x) => x.operasyon)).size, sonra.length);
  });

  test('E10: bileşen sırası değişip düğüm yolları yer değiştirince elle ayar, çarpan ve öncül parçayla gider', async () => {
    const [x, y] = [await parca(2, 'yarimamul'), await parca(2, 'yarimamul')];
    const m = await urunAc([[[x, 1]], [[y, 3]]]);
    const e = await ac(m), once = await adimlar(e);
    const elle = once.find((i) => i.malzeme === y)!;
    await komut(e, 'is-emri-duzenle', { opNo: elle.op, birimSureDk: '9' });
    await degistir(m, (l) => [{ ...l[0]!, bilesenler: l[1]!.bilesenler }, { ...l[1]!, bilesenler: l[0]!.bilesenler }]);
    await uygula(e);
    const sonra = await adimlar(e), son = sonra.find((i) => i.id === elle.id)!;
    assert.notEqual(son.dugum, elle.dugum, 'düğüm yolu gerçekten değişti');
    assert.deepEqual([son.malzeme, son.sure, son.carpan, son.op], [y, 9, 3, elle.op]);
    assert.deepEqual(once.map((i) => [i.id, i.malzeme]).sort(), sonra.map((i) => [i.id, i.malzeme]).sort());
    const yeni = await icerik(await ac(m)), bu = await icerik(e);
    delete (yeni.is_emri as Record<string, unknown>)[`${son.dugum}|${String(son.kaynakOp)}|rota`];
    delete (bu.is_emri as Record<string, unknown>)[`${son.dugum}|${String(son.kaynakOp)}|rota`];
    assert.deepEqual(bu, yeni);
  });

  test('kabul 4: stoktan karşılanan parça emre girmez; revizyonu ve bileşen sırası değişse de', async () => {
    const [x, y] = [await parca(2, 'yarimamul'), await parca(2, 'yarimamul')];
    const m = await urunAc([[[x, 1], [y, 1]], []]);
    await o.stokGir(x, '10');
    const s = await o.siparisOnayla([{ malzemeNo: m, miktar: '10', termin: '2027-01-20' }], [{ kalem: 0, malzemeNo: x, secim: 'stok' }, { kalem: 0, malzemeNo: y, secim: 'uret' }]);
    const e = (await o.tekEmir(s)).id, parcalari = async () => [...new Set((await adimlar(e)).map((i) => i.malzeme))].sort((p, q) => p - q);
    assert.deepEqual(await parcalari(), [y, m]);
    await degistir(x, sureEkle(3));
    assert.equal((await pencere(e)).hal, 'guncel', 'emirde olmayan parçanın revizyonu');
    await degistir(m, (l) => [{ ...l[0]!, bilesenler: [...l[0]!.bilesenler].reverse(), birimSureDk: 7 }, l[1]!]);
    await uygula(e);
    assert.deepEqual([await parcalari(), (await o.ihtiyac(e)).get(x)], [[y, m], 10]);
  });

  test('kabul 13: açılışta rotası olmayan malzeme sonradan rota kazansa da emre girmez; emirdeki parçanın rotası kalkarsa neden adını söyler', async () => {
    const [y, alinan] = [await parca(2, 'yarimamul'), await parca(1, 'yarimamul')];
    const m = await urunAc([[[y, 1]], [[alinan, 1]]]);
    await o.rotaKalksin(alinan);
    const e = await ac(m);
    await o.sahip().sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte' WHERE malzeme_id = $1 AND durum = 'onayli'", [alinan]);
    assert.equal((await pencere(e)).hal, 'guncel');
    await degistir(m, sureEkle(1));
    await uygula(e);
    assert.deepEqual([(await adimlar(e)).some((x) => x.malzeme === alinan), (await o.ihtiyac(e)).get(alinan)], [false, 10]);
    await degistir(m, sureEkle(1));
    await o.rotaKalksin(y);
    await o.reddedilir(e, new RegExp(`^${await kod(y)} .* parçasının yürürlükte rotası yok; rota uygulanmaz\\.$`));
  });

  test('kabul 7: elle verilen tezgâh ve süre korunur; elle dokunulmayan alan yeni rotadan gelir', async () => {
    const { m, k } = await ucKat();
    const e = await ac(m), hedef = (await adimlar(e)).filter((x) => x.malzeme === k);
    const im = (await o.sahip().tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [o.makine()]))!.id;
    const baska = (await o.tamam<{ id: number }>(o.c.yazan, 'POST', '/makineler', { kod: 'ORN-M2', ad: 'Deneme makine 2', istasyonId: im })).id;
    await komut(e, 'adim-kaynagi', { opNo: hedef[0]!.op, kaynak: { tur: 'makine', id: baska } });
    await komut(e, 'is-emri-duzenle', { opNo: hedef[1]!.op, birimSureDk: '9' });
    await degistir(k, (l) => l.map((x) => ({ ...x, ayarSuresiDk: 45 })));
    await uygula(e);
    const s = await o.sahip().sorgu<{ m: number; b: number; a: number }>('SELECT makine_id AS m, birim_sure_dk::float8 AS b, ayar_suresi_dk::float8 AS a FROM uretim_emirleri_is_emri WHERE id = ANY($1::int[]) ORDER BY sira', [hedef.map((x) => x.id)]);
    assert.deepEqual(s, [{ m: baska, b: 2, a: 45 }, { m: o.makine(), b: 9, a: 45 }]);
    // E13: elle süre bir sonraki güncellemede de durur.
    await degistir(k, (l) => l.map((x) => ({ ...x, ayarSuresiDk: 50 })));
    await uygula(e);
    assert.deepEqual((await adimlar(e)).filter((x) => x.malzeme === k).map((x) => x.sure), [2, 9]);
  });

  test('kabul 12: iki kat alttaki parçanın adedi değişince çarpan ve malzeme ihtiyacı yeni rotadandır, sonuç ihtiyacı söyler', async () => {
    const { m, a, k } = await ucKat();
    const e = await ac(m), once = (await o.ihtiyac(e)).get(o.hammadde())!;
    await degistir(a, (l) => l.map((x) => ({ ...x, bilesenler: x.bilesenler.map((b) => ({ ...b, miktar: 3 })) })));
    const degisen = await uygula(e);
    assert.deepEqual((await adimlar(e)).filter((x) => x.malzeme === k).map((x) => x.carpan), [3, 3]);
    assert.equal((await o.ihtiyac(e)).get(o.hammadde()), once + 10);
    assert.ok(degisen.includes(`${await kod(o.hammadde())} ihtiyacı ${String(once)} → ${String(once + 10)}`), degisen.join(' | '));
    assert.equal(degisen.at(-1), 'Malzeme ihtiyacı değişti; ayrılan, istenen ve teslim edilen malzemeyi kontrol edin.');
    assert.deepEqual(await icerik(e), await icerik(await ac(m)));
  });

  test('kabul 14, E11, E12: parça girer, çıkar, başka üst parçaya geçer; bütün alt parçalar çıkıp geri gelir', async () => {
    const { m, a, b, k } = await ucKat();
    const yeni = await parca(2, 'yarimamul');
    await o.stokGir(yeni, '4');
    const e = await ac(m);
    await degistir(m, (l) => [{ ...l[0]!, bilesenler: [...l[0]!.bilesenler, { malzemeId: yeni, miktar: 1, fireYuzde: 0 }] }, { ...l[1]!, bilesenler: [] }]);
    const p = await pencere(e);
    assert.deepEqual(p.parcalar.map((x) => [x.malzemeId, x.degisim, x.serbestStok]).sort(), [[m, 'degisti', null], [yeni, 'yeni', 4], [b, 'cikacak', null]].sort());
    await uygula(e);
    assert.deepEqual(await icerik(e), await icerik(await ac(m)));
    // B, A'nın altına geçer: kökten çıkmıştı, artık A'nın girdisi olarak yenidir.
    await degistir(a, (l) => [l[0]!, { ...l[1]!, bilesenler: [{ malzemeId: b, miktar: 1, fireYuzde: 0 }] }]);
    assert.deepEqual((await pencere(e)).parcalar.map((x) => [x.malzemeId, x.degisim, x.yer]).sort(), [[a, 'degisti', null], [b, 'yeni', null]].sort());
    await uygula(e);
    assert.deepEqual(await icerik(e), await icerik(await ac(m)));
    await degistir(m, (l) => l.map((x, i) => ({ ...x, bilesenler: i === 0 ? [{ malzemeId: o.hammadde(), miktar: 1, fireYuzde: 0 }] : [] })));
    await uygula(e);
    assert.deepEqual([...new Set((await adimlar(e)).map((x) => x.malzeme))], [m]);
    await degistir(m, (l) => [{ ...l[0]!, bilesenler: [{ malzemeId: a, miktar: 1, fireYuzde: 0 }] }, l[1]!]);
    await uygula(e);
    assert.deepEqual(new Set((await adimlar(e)).map((x) => x.malzeme)), new Set([m, a, b, k]));
    assert.deepEqual(await icerik(e), await icerik(await ac(m)));
  });

  test('kabul 7, kabul 14: başka üst parçanın altına geçen parçanın iş emirleri ve elle ayarı onunla gider; pencere yerinin değiştiğini söyler', async () => {
    const { m, a, b, k } = await ucKat();
    const e = await ac(m), once = (await adimlar(e)).filter((x) => x.malzeme === b);
    await komut(e, 'is-emri-duzenle', { opNo: once[1]!.op, birimSureDk: '9' });
    await degistir(m, (l) => [l[0]!, { ...l[1]!, bilesenler: [] }]);
    await degistir(a, (l) => [l[0]!, { ...l[1]!, bilesenler: [{ malzemeId: b, miktar: 3, fireYuzde: 0 }] }]);
    const p = await pencere(e);
    assert.deepEqual(p.parcalar.map((x) => [x.malzemeId, x.degisim, x.yer, x.serbestStok]).sort(), [[m, 'degisti', null, null], [a, 'degisti', null, null], [b, 'yeri', 'tasinir', null]].sort());
    await uygula(e);
    const son = (await adimlar(e)).filter((x) => x.malzeme === b);
    assert.deepEqual(son.map((x) => [x.id, x.op, x.sure, x.carpan]), once.map((x, i) => [x.id, x.op, i === 1 ? 9 : x.sure, 3]));
    await komut(e, 'is-emri-duzenle', { opNo: son[1]!.op, birimSureDk: String(son[0]!.sure) });
    assert.deepEqual(await icerik(e), await icerik(await ac(m)));
    // K iki yerde kullanılırken birinden çıkar: pencere bunu da söyler, kalan yerin ayarı durur.
    const kalan = (await adimlar(e)).find((x) => x.malzeme === k)!;
    await degistir(m, (l) => [l[0]!, { ...l[1]!, bilesenler: [{ malzemeId: k, miktar: 1, fireYuzde: 0 }] }]);
    assert.deepEqual((await pencere(e)).parcalar.map((x) => [x.malzemeId, x.degisim, x.yer]).sort(), [[m, 'degisti', null], [k, 'yeri', 'girer']].sort());
    await uygula(e);
    await komut(e, 'is-emri-duzenle', { opNo: kalan.op, birimSureDk: '9' });
    await degistir(m, (l) => [l[0]!, { ...l[1]!, bilesenler: [] }]);
    assert.deepEqual((await pencere(e)).parcalar.map((x) => [x.malzemeId, x.degisim, x.yer]).sort(), [[m, 'degisti', null], [k, 'yeri', 'cikar']].sort());
    await uygula(e);
    assert.equal((await adimlar(e)).find((x) => x.id === kalan.id)?.sure, 9);
  });

  test('değer hem elle hem rotada değiştiyse rotadaki yazılır (tek katmanlı emirdeki gibi); pencere onaydan önce, sonuç sonra söyler', async () => {
    const { m, b, k } = await ucKat(), e = await ac(m), once = await adimlar(e), x = once.find((i) => i.malzeme === k)!, y = once.find((i) => i.malzeme === b)!;
    const im = (await o.sahip().tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [o.makine()]))!.id;
    const makine = async (kod: string) => (await o.tamam<{ id: number }>(o.c.yazan, 'POST', '/makineler', { kod, ad: 'Deneme makine', istasyonId: im })).id;
    const [elle, yeni] = [await makine('ORN-M8'), await makine('ORN-M9')];
    await komut(e, 'is-emri-duzenle', { opNo: x.op, birimSureDk: '9' });
    await komut(e, 'adim-kaynagi', { opNo: y.op, kaynak: { tur: 'makine', id: elle } });
    await degistir(m, sureEkle(1));
    assert.deepEqual((await pencere(e)).ezilen, [], 'yalnız emirde değişen değer kalır, söylenecek bir şey yok');
    await degistir(k, sureEkle(3));
    await degistir(b, (l) => [{ ...l[0]!, kaynak: { tur: 'makine', id: yeni } }, ...l.slice(1)]);
    const satirlar = [`${await kod(k)} OP ${String(x.op)}: süre 9 dk → 5 dk`, `${await kod(b)} OP ${String(y.op)}: yer ORN-M8 → ORN-M9`];
    assert.deepEqual((await pencere(e)).ezilen.sort(), satirlar.sort());
    assert.ok((await uygula(e)).some((s) => s.includes(`OP ${String(x.op)} güncellendi`) && s.includes('birim süre 9 dk → 5 dk')));
    assert.equal((await adimlar(e)).find((i) => i.id === x.id)?.sure, 5);
  });

  test('kabul 11: aynı parça iki üst parçadaysa her düğüm kendi adedini ve elle ayarını tutar', async () => {
    const k = await parca(2, 'yarimamul');
    const [x, y] = [await urunAc([[[k, 2]]], 'yarimamul'), await urunAc([[[k, 5]]], 'yarimamul')];
    const m = await urunAc([[[x, 1], [y, 1]]]);
    const e = await ac(m), l = (await adimlar(e)).filter((i) => i.malzeme === k);
    assert.deepEqual([...new Set(l.map((i) => i.carpan))].sort(), [2, 5]);
    const elle = l.find((i) => i.carpan === 5)!;
    await komut(e, 'is-emri-duzenle', { opNo: elle.op, birimSureDk: '9' });
    await degistir(k, (a) => [a[0]!, yeniAdim(), a[1]!]);
    await degistir(m, (a) => a.map((q) => ({ ...q, bilesenler: [...q.bilesenler].reverse() })));
    await uygula(e);
    const son = (await adimlar(e)).filter((i) => i.malzeme === k);
    assert.deepEqual([son.length, son.find((i) => i.id === elle.id)?.sure, son.find((i) => i.id === elle.id)?.carpan, son.filter((i) => i.sure === 9).length], [6, 9, 5, 1]);
  });

  test('kabul 11: aynı parça aynı üst parçanın iki adımındaysa adım ayırır; ayıramıyorsa hiçbir şey yazılmaz, neden parçayı söyler', async () => {
    const k = await parca(2, 'yarimamul');
    const m = await urunAc([[[k, 2]], [[k, 3]]]);
    const e = await ac(m), elle = (await adimlar(e)).find((i) => i.malzeme === k && i.carpan === 3)!;
    await komut(e, 'is-emri-duzenle', { opNo: elle.op, birimSureDk: '9' });
    await degistir(m, (l) => [l[1]!, l[0]!]);
    await uygula(e);
    assert.deepEqual((await adimlar(e)).filter((i) => i.sure === 9).map((i) => [i.id, i.carpan]), [[elle.id, 3]]);
    const once = (l: Parameters<Parameters<typeof degistir>[1]>[0]) => l.map((x) => ({ ...x, opNo: null, bilesenler: x.bilesenler }));
    await degistir(m, once);
    await o.reddedilir(e, new RegExp(`^${await kod(k)} Deneme malzeme parçasının yeni rotada emirdeki hangi parçaya karşılık geldiği belirsiz; rota uygulanmaz\\.$`));
  });

  test('E8, E14: ekipman, adım yeri, fason ve otomatik giriş kontrolü alt parçanın yeni revizyonundan gelir', async () => {
    const { m, b } = await ucKat();
    const alet = await o.tek("INSERT INTO olcu_aleti_turu (ad) VALUES ('ORN Kumpas') RETURNING id").catch(() => o.tek('SELECT min(id) AS id FROM olcu_aleti_turu'));
    const yer = await o.tek("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), 'ORN-ARA', 'ara_alan' FROM stok_depo RETURNING id");
    const fason = { kaynak: { tur: 'fason' as const, id: null }, ayarSuresiDk: null, birimSureDk: null };
    await degistir(b, (l) => [{ ...l[0]!, ekipman: [{ tur: 'olcu_aleti', aletTuruId: alet, aciklama: 'A' }], cikisKonumId: yer }, { ...l[1]!, ...fason }, l[2]!]);
    const e = await ac(m), ek = async () => (await o.sahip().tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur = 'ek'", [e]))!.n;
    const oncekiEk = await ek();
    await degistir(b, (l) => [{ ...l[0]!, ekipman: [], cikisKonumId: null }, l[1]!, { ...l[2]!, ekipman: [{ tur: 'olcu_aleti', aletTuruId: alet, aciklama: 'B' }], girisKonumId: yer }]);
    await uygula(e);
    assert.equal(await ek(), oncekiEk);
    assert.deepEqual(await icerik(e), await icerik(await ac(m)));
    // Fason adım makineye döner: otomatik giriş kontrolü de kalkar.
    await degistir(b, (l) => [l[0]!, { ...l[1]!, ...yeniAdim(), opNo: l[1]!.opNo }, l[2]!]);
    await uygula(e);
    assert.deepEqual(await icerik(e), await icerik(await ac(m)));
  });

  test('kabul 8, D10, E15: bekletilen emrin adedi, teslimi, projesi, önceliği, beklemesi ve ayrılan malzemesi değişmez', async () => {
    const { m, a } = await ucKat();
    const e = await ac(m);
    await komut(e, 'plana-al', {});
    await o.tamam(o.c.yazan, 'POST', `/uretim-emirleri/${String(e)}/beklet`, { neden: 'malzeme' });
    await o.sahip().sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 3)', [o.hammadde(), e]);
    const baslik = async () => [await o.sahip().sorgu("SELECT to_jsonb(e) - 'patlatma_id' - 'kaynak_rota_revizyonu_id' - 'surum' - 'guncelleme' AS s FROM uretim_emri e WHERE id = $1", [e]), await o.sahip().sorgu('SELECT to_jsonb(r) AS s FROM stok_rezerve r WHERE uretim_emri_id = $1', [e])];
    const once = await baslik();
    await degistir(a, sureEkle(1));
    await uygula(e);
    assert.deepEqual(await baslik(), once);
  });

  test('hız: pencerenin sorgu sayısı adım sayısıyla artmaz', async () => {
    const say = async (adim: number): Promise<number> => {
      const p = await parca(adim, 'yarimamul'), e = await ac(await urunAc([[[p, 1]]]));
      await degistir(p, sureEkle(1));
      const vt = o.o().vt, asil = vt.okumaTx;
      let n = 0;
      vt.okumaTx = (is) => asil.call(vt, (db) => is(new Proxy(db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } }))) as never;
      try { assert.equal((await pencere(e)).hal, 'uygulanabilir'); } finally { vt.okumaTx = asil; }
      assert.ok(n > 0);
      return n;
    };
    const [az, cok] = [await say(3), await say(30)];
    assert.ok(cok <= az, `3 adımda ${String(az)}, 30 adımda ${String(cok)} sorgu`);
  });

  test('yalnız adet değişse de değişiklik olayı gider', async () => {
    const { m, b } = await ucKat(), e = await ac(m);
    await degistir(m, (l) => [l[0]!, { ...l[1]!, bilesenler: [{ malzemeId: b, miktar: 3, fireYuzde: 0 }] }]);
    const olaylar: number[] = [];
    const birak = isEmirleriDegistiDinle(async (_db, x) => { olaylar.push(x.uretimEmriId); });
    try { await uygula(e); } finally { birak(); }
    assert.ok(olaylar.includes(e));
  });

  test('E2: emrin türü sonradan değişse de parça açıldığı rotada kalır; o türün ayrı rotası olsa da "zaten" der', async () => {
    const { m, b } = await ucKat(), e = await ac(m);
    const rotalar = await o.tamam<{ rotalar: { id: number; standart: boolean }[] }>(o.c.yazan, 'POST', `/rota/urunler/${String(b)}/rotalar`, { emirTuru: 'fai' });
    const taslak = await o.tamam<{ id: number }>(o.c.yazan, 'POST', `/rota/urunler/${String(b)}/taslak-ac`, { kaynak: { tur: 'bos' }, rotaId: rotalar.rotalar.find((x) => !x.standart)!.id });
    const k = await o.tamam<{ surum: number }>(o.c.yazan, 'POST', `/rota/revizyonlar/${String(taslak.id)}/kaydet`, { surum: 1, aciklama: null, adimlar: [o.adim()] });
    await o.yururlugeAl(taslak.id, k.surum);
    await o.sahip().sorgu("UPDATE uretim_emri SET emir_turu = 'fai' WHERE id = $1", [e]);
    assert.equal((await pencere(e)).hal, 'guncel');
    // Emre yeni giren parça ise emrin türüne düşen rotayı alır: B, FAI emrinde tek adımlı FAI rotasıyla girer.
    const ust = await parca(2, 'yarimamul'), n = await urunAc([[[ust, 1]], []]), e2 = await ac(n);
    await o.sahip().sorgu("UPDATE uretim_emri SET emir_turu = 'fai' WHERE id = $1", [e2]);
    await degistir(n, (l) => [l[0]!, { ...l[1]!, bilesenler: [{ malzemeId: b, miktar: 1, fireYuzde: 0 }] }]);
    await uygula(e2);
    assert.equal((await adimlar(e2)).filter((x) => x.malzeme === b).length, 1);
  });
});
