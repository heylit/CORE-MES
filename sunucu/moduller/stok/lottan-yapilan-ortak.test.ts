// 5838: lota uygunsuzluk açılınca ileti, o lottan yapılmış ürünü işi, adedi ve lotuyla söyler; stokta duruyor görünen ama üründe olan parçayı ayrılmış saymaz.
// Dizinin yazımı alt-parca-karari-ortak'tadır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { lottanYapilanlar, partiKaliteDurumuYap } from './disari.ts';
import type { Cift } from './alt-parca-ortak.test.ts';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';

const DIZILER: readonly (readonly [string, string, string, string])[] = [
  ['K1 taşınmış, hepsi ürün', 'G u10+6 u20+6 u30+6', 'parça kalmamış', '6 ürün'],
  ['K2 taşınmamış, hepsi ürün', 'u10+6 u20+6 u30+6', 'parça kalmamış', '6 ürün'],
  ['D1 taşınmamış, 4 ürün, 2 işlenmemiş', 'u10+4 u20+4 u30+4', 'lotundan 2 adet.', '4 ürün'],
  ['K3 3 ürün, 3 ara operasyonda', 'G u10+6 u20+6 u30+3', 'lotundan 3 adet (OP 20 bitmiş).', '3 ürün'],
  ['K4 3 ürün, 3 işlenmemiş', 'G u10+3 u20+3 u30+3', 'lotundan 3 adet.', '3 ürün'],
  ['K5 hiç kullanılmamış', '', 'lotundan 6 adet.', ''],
  ['K11 sayım geri alınmış', 'G u10+6 u20+6 u30+6 u30-6 u20-6 u10-6', 'lotundan 6 adet.', ''],
  ['K11 sayımın 2\'si geri alınmış', 'G u10+6 u20+6 u30+6 u30-2 u20-2 u10-2', 'lotundan 2 adet.', '4 ürün'],
  ['K18 1 hurda', 'G u10+6 u20+6 h30+1 u30+5', 'parça kalmamış', '5 ürün'],
  ['K20 üst iş başka lottan 4 parça daha almış', 'G s+4 u10+10 u20+10 u30+10', 'parça kalmamış', 'en çok 6 ürün'],
];

export const lottanYapilanDenemeleri = (lotlu: boolean): void => { describe(`reddedilen lottan yapılmış ürün, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = kararliAltParcaOrtami(`lottan_yapilan_${lotlu ? 'l' : 'k'}`);
  let no = 0;
  before(() => t.yeniFreze());
  const adimlar = async (c: Cift, dizi: string): Promise<void> => { for (const o of dizi.split(' ').filter((x) => x !== '')) await t.adim(c, o); };
  const urunu = (c: Cift): Promise<object[]> => t.sql('SELECT parti_id, kalite_durumu, miktar::float AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY 1, 2', [c.ust.mamul]);
  const lotNo = async (partiId: number): Promise<string> => (await t.sql<{ no: string }>('SELECT lot_no AS no FROM stok_parti WHERE id = $1', [partiId]))[0]!.no;
  const urunLotu = async (malzemeId: number): Promise<{ parti: number; konum: number; no: string }> => (await t.sql<{ parti: number; konum: number; no: string }>(
    'SELECT p.id::int AS parti, b.konum_id::int AS konum, p.lot_no AS no FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.miktar > 0 AND b.statu_id IS NULL ORDER BY b.id LIMIT 1', [malzemeId]))[0]!;
  const kimlik = (): string => `ORN-LY-${lotlu ? 'L' : 'K'}${String(++no)}`;
  const reddet = async (lot: string, ek: object = {}): Promise<string> => { const r = await t.kaydet(kimlik(), { lot, miktar: '', ...ek }); assert.equal(r.durum, 200, r.metin); return r.metin; };
  const kur = async (dizi: string, g: Parameters<typeof t.kur>[2] = {}): Promise<Cift> => { const c = await t.kur(lotlu, 0, g); await adimlar(c, `Aonay ${dizi}`); return c; };
  const urunuCikar = async (c: Cift, miktar: number): Promise<void> => {
    const u = await urunLotu(c.ust.mamul);
    await t.o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [c.ust.mamul]);
    await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: c.ust.mamul, konumId: u.konum, partiId: u.parti, miktar: String(miktar), cikisNedeni: 'diger', aciklama: 'ORN çıkış', kaliteDurumu: 'serbest' }));
  };
  const cumlesi = async (c: Cift, urun: string, ek = ''): Promise<string> => `Bu lottan yapılmış ürün var: ${await t.emirNo(c.ust.is.id)} işinde ${urun} (${(await urunLotu(c.ust.mamul)).no}${ek}). Uygunsuzluğu ürünün lotuna da açın.`;

  for (const [ad, dizi, ayrilan, urun] of DIZILER) test(ad, async () => {
    const c = await kur(dizi), once = await urunu(c), metin = await reddet(await lotNo(c.alt.parti));
    assert.ok(metin.includes(ayrilan), metin);
    if (urun === '') assert.doesNotMatch(metin, /yapılmış ürün var/);
    else assert.ok(metin.endsWith(await cumlesi(c, urun)), metin);
    // Yalnız söylenir: ürünün kalitesi değişmez.
    assert.deepEqual(await urunu(c), once);
    await t.defter();
  });
  // Taşınmadan sayılıp ara operasyonda duran parça kırmızıya alınmaz; iletide işiyle ve adediyle geçer, ayrılmış ya da bitmiş görünmez.
  for (const [dizi, ayrilan, arada, urun] of [['u10+6', 'Stoktan hiçbir parça ayrılmadı.', 6, ''], ['u10+4', 'lotundan 2 adet. Miktar boş, lotta duranın hepsi ayrıldı.', 4, ''], ['u10+6 u20+5 u30+3', 'Stoktan hiçbir parça ayrılmadı.', 3, '3 ürün']] as const)
    test(`K23 taşınmamış, ara operasyonda: ${dizi}`, async () => {
      const c = await kur(dizi), alt = await lotNo(c.alt.parti);
      const bekle = async (metin: string): Promise<void> => {
        assert.ok(metin.includes(`${await t.emirNo(c.ust.is.id)} işinde ara operasyonda duran ${String(arada)} adet ayrılmadı;`), metin);
        assert.doesNotMatch(metin, /kalmamış|lotun hepsi/);
        if (urun === '') assert.doesNotMatch(metin, /yapılmış ürün var/); else assert.ok(metin.endsWith(await cumlesi(c, urun)), metin);
      };
      const ilk = await reddet(alt);
      assert.ok(ilk.includes(ayrilan), ilk);
      await bekle(ilk);
      // İkinci uygunsuzluk: üst işte olan parça "zaten kırmızıydı" sayılmaz.
      const ikinci = await reddet(alt);
      await bekle(ikinci);
      if (dizi === 'u10+4') assert.match(ikinci, /2 adet zaten kırmızıydı/); else assert.doesNotMatch(ikinci, /zaten kırmızıydı/);
    });
  test('K23 miktar yazılıysa gerçekten duran parça ayrılmış sayılır', async () => {
    const c = await kur('u10+4'), metin = await reddet(await lotNo(c.alt.parti), { miktar: '2' });
    assert.ok(metin.includes('lotundan 2 adet.') && metin.includes('ara operasyonda duran 4 adet ayrılmadı'), metin);
  });
  test('K25 OP 20\'de giren ikinci alt parça: bitmeyen işteki en çok kaydıyla söylenir', async () => {
    const c = await t.kur(lotlu, 0), b = await t.altAc(12), bUrun = (await t.sql<{ m: number }>('SELECT malzeme_no::int AS m FROM uretim_emri WHERE id = $1', [b.id]))[0]!.m;
    await t.o().sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.2' WHERE id = $1", [b.id, c.ust.is.id]);
    await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [c.ust.is.id, bUrun]);
    await t.altSay(b, 6);
    await adimlar(c, 'Aonay G u10+6 u20+6 u30+2');
    const metin = await reddet(await lotNo((await t.altPartisi(b)).parti));
    assert.ok(metin.includes(`${await t.emirNo(c.ust.is.id)} işinde ara operasyonda duran en çok 4 adet ayrılmadı;`) && metin.endsWith(await cumlesi(c, '2 ürün')), metin);
  });
  test('K24 alt iş partilere dağıtılmış: lotu parti yapsa da üst işteki söylenir, iki lottan birden düşülmez', async () => {
    const c = await kur('u10+4 u20+4 u30+1', { partiler: [6, 6] }), partiler = c.partileri!.map((p) => p.parti);
    const okunan = await t.tx((db) => lottanYapilanlar(db, partiler));
    assert.equal([...okunan.yerindeOlmayan.values()].reduce((n, x) => n + x, 0n), 4000n);
    assert.deepEqual(okunan.aradakiler.map((a) => [a.miktar, a.enCok]), [[3000n, false]]);
    const metin = await reddet(await lotNo(partiler[1]!));
    assert.ok(metin.includes(`${await t.emirNo(c.ust.is.id)} işinde ara operasyonda duran 3 adet ayrılmadı;`) && metin.endsWith(await cumlesi(c, '1 ürün')), metin);
  });
  test('K8, K16 ürünün bir bölümü, sonra hepsi çıkmış', async () => {
    const c = await kur('G u10+6 u20+6 u30+6'), alt = await lotNo(c.alt.parti);
    await urunuCikar(c, 2);
    const k = kimlik(), ilk = await t.kaydet(k, { lot: alt, miktar: '' });
    assert.ok(ilk.metin.endsWith(await cumlesi(c, '6 ürün', '; stokta 4, çıkmış 2')), ilk.metin);
    const { no: urun } = await urunLotu(c.ust.mamul);
    await urunuCikar(c, 4);
    const son = await reddet(alt);
    assert.ok(son.includes(`6 ürün (${urun}; hepsi stoktan çıkmış)`), son);
  });
  test('K9 ürünün lotuna uygunsuzluk açılmışsa söylenmez', async () => {
    const c = await kur('G u10+6 u20+6 u30+6');
    await reddet((await urunLotu(c.ust.mamul)).no, { miktar: '1' });
    assert.doesNotMatch(await reddet(await lotNo(c.alt.parti)), /yapılmış ürün var/);
  });
  test('K10 miktar yazılı ve hepsi stokta bulunmuşken de söylenir', async () => {
    const c = await kur('G u10+3 u20+3 u30+3'), metin = await reddet(await lotNo(c.alt.parti), { miktar: '2' });
    assert.ok(metin.includes('lotundan 2 adet.') && metin.endsWith(await cumlesi(c, '3 ürün')), metin);
  });
  for (const g of ['G ', '']) test(`K13 bölünmüş üst iş tek iş gibi söylenir (${g === '' ? 'taşınmamış' : 'taşınmış'})`, async () => {
    const c = await t.temelKur(lotlu, g === '' ? {} : { ayniYer: true }), ust = c.ust.is;
    await t.adimaBasla(ust, 10);
    await adimlar(c, 'u10+6');
    await t.bitir(ust.id, await t.isEmriNo(ust.id, 10));
    const kol = { ...ust, id: await t.kolAyir(ust.id, 2, 30, 2, ust.ist) };
    for (const [e, adet] of [[kol, 2], [ust, 4]] as const) {
      await t.kolMakinesi(e.id, 20, ust.ist);
      await t.adimaBasla(e, 20);
      await t.adimaSay(e, 20, adet);
      await t.bitir(e.id, await t.isEmriNo(e.id, 20));
    }
    await t.adimaBasla(ust, 30);
    await adimlar(c, 'u30+6');
    const metin = await reddet(await lotNo(c.alt.parti));
    assert.match(metin, new RegExp(`yapılmış ürün var: ${await t.emirNo(ust.id)} işinde 6 ürün \\(`));
  });
  test('K13 kol OP 10\'u taşımadan kendisi sayar: onun aldığı da üründedir', async () => {
    const c = await t.temelKur(lotlu), ust = c.ust.is, kol = { ...ust, id: await t.kolAyir(ust.id, 2, 30, 1, ust.ist) };
    for (const [e, adet] of [[kol, 2], [ust, 4]] as const) for (const op of [10, 20]) {
      await t.kolMakinesi(e.id, op, ust.ist);
      await t.adimaBasla(e, op);
      await t.adimaSay(e, op, adet);
      await t.bitir(e.id, await t.isEmriNo(e.id, op));
    }
    await t.adimaBasla(ust, 30);
    await adimlar(c, 'u30+6');
    const metin = await reddet(await lotNo(c.alt.parti));
    assert.match(metin, new RegExp(`${await t.emirNo(ust.id)} işinde 6 ürün \\(`));
    assert.match(metin, /parça kalmamış/);
  });
  test('K17 ürünün 4\'ü zaten kırmızıysa kalan 2 söylenir, hepsi kırmızıysa söylenmez', async () => {
    const c = await kur('G u10+6 u20+6 u30+6'), alt = await lotNo(c.alt.parti), u = await urunLotu(c.ust.mamul), kisi = (await t.kisi('yonetici')).id;
    const kirmizi = (miktar: string): Promise<unknown> => t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: u.parti, hedef: 'red', aciklama: 'ORN elle', satirlar: [{ konumId: u.konum, statuId: null, kaliteDurumu: 'serbest', miktar }] }));
    await kirmizi('4');
    const metin = await reddet(alt);
    assert.match(metin, /işinde 2 ürün/);
    await kirmizi('2');
    assert.doesNotMatch(await reddet(alt), /yapılmış ürün var/);
  });
  test('K17 ürün kararını beklerken ya da reddedilmişken söylenmez', async () => {
    for (const karar of ['', 'Aret ']) {
      const c = await t.kur(lotlu, 0);
      await adimlar(c, `${karar}G u10+6 u20+6 u30+6`);
      assert.doesNotMatch(await reddet(await lotNo(c.alt.parti)), /yapılmış ürün var/);
    }
  });
  test('K19 üründe iki parça', async () => {
    const c = await kur('G u10+3 u20+3 u30+3', { birim: '2' }), metin = await reddet(await lotNo(c.alt.parti));
    assert.ok(metin.endsWith(await cumlesi(c, '3 ürün')), metin);
  });
  test('K6, K7, K14 ham madde lotu: her iş kendi adediyle, ara ürünün kullanıldığı da', async () => {
    const c = await kur('G u10+6 u20+6 u30+6'), [ham] = await t.sql<{ m: number; parti: number }>(
      "SELECT h.malzeme_id::int AS m, h.parti_id::int AS parti FROM stok_hareketi h WHERE h.uretim_emri_id = $1 AND h.cikis_nedeni = 'uretime_sarf' AND h.malzeme_id <> $2 AND h.parti_id IS NOT NULL ORDER BY h.id LIMIT 1", [c.alt.is.id, c.alt.urun]);
    const lot = await lotNo(ham!.parti), oteki = await t.ustAc(ham!.m, 4, { yer: c.alt.is.ist });
    await t.basla(oteki);
    for (const op of [10, 20, 30]) await t.adimaSay(oteki.is, op, 4);
    const metin = await reddet(lot);
    assert.match(metin, new RegExp(`${await t.emirNo(c.alt.is.id)} işinde 6 ürün \\([^)]*bu ürün de başka işte kullanılmış\\)`));
    assert.match(metin, new RegExp(`${await t.emirNo(oteki.is.id)} işinde 4 ürün \\(`));
  });
  if (lotlu) test('K12 üretim lotuna açılan uygunsuzluk da ürünü söyler', async () => {
    for (const ne of ['alt', 'ust'] as const) for (const n of [6, 3]) {
      const c = await t.temelKur(true);
      await t.ver(c);
      await t.basla(c.ust);
      for (const op of [10, 20, 30]) await t.say(c.ust, n, op);
      const [ul] = await t.ustLotlari(c), [l] = await t.sql<{ no: string }>('SELECT lot_no AS no FROM stok_refakat_partisi WHERE id = $1', [ul!.kart]);
      const metin = await reddet(ne === 'alt' ? await lotNo(c.alt.parti) : l!.no);
      assert.ok(metin.endsWith(await cumlesi(c, `${String(n)} ürün`)), metin);
      if (n === 3) assert.match(metin, new RegExp(`${l!.no} lotundan 3 adet\\.`));
    }
  });
  test('K21 kapanış iletisinde ürün söylenmez', async () => {
    const c = await kur('G u10+3 u20+3 u30+3'), k = kimlik(), alan = { lot: await lotNo(c.alt.parti), miktar: '' }, r = await t.ac(k, alan);
    assert.match(r.metin, /yapılmış ürün var/);
    assert.doesNotMatch((await t.kapandi(k, alan, r.surum, 'Olduğu gibi kullan')).metin, /yapılmış ürün var/);
  });
}); };
