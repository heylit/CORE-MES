import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { MotorYerlesimiCevabi, PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// Elle eklenen iş rotada yoktur; motor onu ve arkasındaki beklemeyi yalnız sunucunun gönderdiği bağlardan bilir.
describe('plan (gerçek PostgreSQL): elle eklenen işin önü ve arkası (5789, 5792, 5797, 5798, 5807, 5810)', () => {
  const o = planTestOrtami();
  const { c, tamam, durum } = o;
  const GUN = 86_400_000;
  // Makinenin kuyruğu önceki denemenin işini de taşır; her deneme boş makineyle başlar.
  afterEach(() => o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '9 days', bitis = now() - interval '9 days', saglam_adet = 5 WHERE durum <> 'tamam'")));
  const oku = (emir: number) => o.vt().tx((db) => db.sorgu<{ id: number; n: number; tip: number }>(
    'SELECT id, op_no AS n, operasyon_tipi_id AS tip FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [emir]));
  const adim = (makine: number, x = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 10, birimSureDk: 1, ...x });
  const ac = async (rota: ReturnType<typeof adim>[], cokKatmanli = false) => {
    const rev = await o.yururlugeAlinmisRota(await o.mamulAc(), rota);
    const k = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 5, teslim: null, cokKatmanli });
    return (await o.vt().tx((db) => db.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [k.isEmriIdleri[0]])))!.u;
  };
  const ekle = async (emir: number, oncekiOpNo: number | null, opNo: number, x: object = { kaynak: { tur: 'makine', id: durum().makineB }, ayarSuresiDk: '30', birimSureDk: '1' }) => {
    const { emir: e } = await tamam<{ emir: { surum: number } }>(c.planlama, 'GET', `/adimli-emirler/${String(emir)}`);
    await tamam(c.planlama, 'POST', `/adimli-emirler/${String(emir)}/ek-adim`, { surum: e.surum, oncekiOpNo, opNo, ad: 'Ek iş', operasyonTipiId: (await oku(emir))[0]!.tip, tur: 'ek', aciklama: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null, ...x });
    return (await oku(emir)).find((y) => y.n === opNo)!.id;
  };
  const fason = async () => {
    const firma = (await o.vt().tx((db) => db.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason ' || (SELECT count(*) FROM musteri_tedarikci_firma), 'tedarikci', $1, true) RETURNING id", [durum().yoneticiId])))!.id;
    return { kaynak: { tur: 'fason', id: firma }, terminGun: 5 };
  };
  const yerleri = async () => [(await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi')).yerlesimler, (await o.taslaktaOner() as PlanCevabi).yerlesimler]
    .map((l) => (id: number) => { const y = l.find((x) => x.isEmriId === id); assert.ok(y, `iş ${String(id)} yerleşmedi`); return { bas: Date.parse(y.baslangic), bit: Date.parse(y.bitis) }; });

  for (const [ad, isli, fasonlu] of [['iş', true, false], ['iş ve ardına fason', true, true], ['yalnız fason', false, true]] as const) {
    test(`emrin en başına eklenen ${ad}: bütün alt parçaların ilk işi bekler (5789)`, async () => {
      const { makineA, makineB } = durum();
      const altlar = [await o.kartAc('yarimamul'), await o.kartAc('yarimamul'), await o.kartAc('yarimamul')];
      for (const [i, x] of altlar.entries()) await o.yururlugeAlinmisRota(x, [adim(i === 0 ? makineA : makineB)]);
      const emir = await ac([adim(makineA, { bilesenler: altlar.map((malzemeId) => ({ malzemeId, miktar: 1, fireYuzde: 0 })) })], true);
      const [a1, a2, a3, kok] = await oku(emir);
      const ek = isli ? await ekle(emir, null, a1!.n - 5, { kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: '90', birimSureDk: '1' }) : null;
      const once = Date.now();
      if (fasonlu) await ekle(emir, isli ? a1!.n - 5 : null, a1!.n - 3, await fason());
      for (const yer of await yerleri()) {
        const taban = (ek === null ? once - 60_000 : yer(ek).bit) + (fasonlu ? 5 * GUN : 0);
        for (const x of [a1!, a2!, a3!]) assert.ok(yer(x.id).bas >= taban && yer(x.id).bas < taban + 2 * GUN, `${String(x.n)}: ${new Date(yer(x.id).bas).toISOString()}`);
        assert.ok(yer(kok!.id).bas >= Math.max(yer(a1!.id).bit, yer(a2!.id).bit, yer(a3!.id).bit));
      }
    });
  }

  for (const [ad, isli, bitmis] of [['iş ve ardına fason', true, false], ['yalnız fason', false, false], ['fason, önündeki iş bitmişken', false, true]] as const) {
    test(`dallı rotanın ortak işinden sonra ${ad}: iki dal da bekler, birleşen iş ikinci kez beklemez (5797)`, async () => {
      const { makineA, makineB } = durum();
      const emir = await ac([adim(makineA), adim(makineA, { dal: 'A', bilesenler: [] }), adim(makineB, { dal: 'B', bilesenler: [] }), adim(makineB, { birlesen: ['A', 'B'], bilesenler: [] })]);
      const [ortak, d1, d2, birlesen] = await oku(emir);
      const ek = isli ? await ekle(emir, ortak!.n, ortak!.n + 2, { kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: '600', birimSureDk: '1' }) : ortak!.id;
      await ekle(emir, ortak!.n + (isli ? 2 : 0), ortak!.n + 4, await fason());
      const once = Date.now() - 60_000;
      if (bitmis) await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 5 WHERE id = $1", [ek]));
      for (const yer of await yerleri()) {
        const taban = (bitmis ? once : yer(ek).bit) + 5 * GUN;
        for (const x of [d1!, d2!]) assert.ok(yer(x.id).bas >= taban && yer(x.id).bas < taban + GUN, `${String(x.n)}: ${new Date(yer(x.id).bas).toISOString()}`);
        const son = Math.max(yer(d1!.id).bit, yer(d2!.id).bit);
        assert.ok(yer(birlesen!.id).bas >= son && yer(birlesen!.id).bas < son + GUN, new Date(yer(birlesen!.id).bas).toISOString());
      }
    });
  }

  // Bekleme 2 gün, 1 saat önce bitti; fason 5 gün. Üst iş kalanın, fason varsa onun da ardında başlar.
  for (const [ad, katmanli, fasonlu] of [['alt parçanın', true, false], ['fasonu olan alt parçanın', true, true], ['düz rotanın', false, false], ['fasonu olan düz rotanın', false, true]] as const) {
    test(`${ad} bitmiş işinin süren beklemesini sıradaki rota işi bir kez bekler (5798)`, async () => {
      const { makineA, makineB } = durum(), bekleyen = { beklemeDk: 2 * 24 * 60 };
      const altlar = [await o.kartAc('yarimamul'), await o.kartAc('yarimamul')];
      if (katmanli) for (const x of altlar) await o.yururlugeAlinmisRota(x, [adim(makineA, bekleyen)]);
      const emir = await ac(katmanli ? [adim(makineB, { bilesenler: altlar.map((malzemeId) => ({ malzemeId, miktar: 1, fireYuzde: 0 })) })]
        : [adim(makineA, bekleyen), adim(makineB, { bilesenler: [] })], katmanli);
      const l = await oku(emir), ust = l.at(-1)!;
      if (fasonlu) await ekle(emir, l[0]!.n, l[0]!.n + 3, await fason());
      await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '1 hour', bitis = now() - interval '1 hour', saglam_adet = 5 WHERE id = ANY($1::int[])", [l.slice(0, -1).map((x) => x.id)]));
      const taban = Date.now() + 47 * 3_600_000 - 60_000 + (fasonlu ? 5 * GUN : 0);
      for (const yer of await yerleri()) assert.ok(yer(ust.id).bas >= taban && yer(ust.id).bas < taban + GUN, new Date(yer(ust.id).bas).toISOString());
    });
  }

  for (const [ad, sayi] of [['ikinci işi de bitmişse', 2], ['üçüncü işi açıksa', 3]] as const) {
    test(`alt parçanın ilk işinin beklemesi, ${ad} montajı bekletmez (5798)`, async () => {
      const { makineA, makineB } = durum(), alt = await o.kartAc('yarimamul');
      await o.yururlugeAlinmisRota(alt, Array.from({ length: sayi }, (_, i) => adim(makineA, i === 0 ? { beklemeDk: 10 * 24 * 60 } : { bilesenler: [] })));
      const l = await oku(await ac([adim(makineB, { bilesenler: [{ malzemeId: alt, miktar: 1, fireYuzde: 0 }] })], true));
      await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 5 WHERE id = ANY($1::int[])", [l.slice(0, 2).map((x) => x.id)]));
      for (const yer of await yerleri()) assert.ok(yer(l.at(-1)!.id).bas < Date.now() + 2 * GUN, new Date(yer(l.at(-1)!.id).bas).toISOString()); // saat-serbest: üst sınır, yalnız 10 günlük beklemenin sayılmadığını ayırır
    });
  }

  // Fason 4 gün, bugün gitti; önündeki işin 2 günlük beklemesi 1 saat önce başladı.
  for (const [ad, katmanli, ekli] of [['montaj', true, false], ['rotanın sonraki işi', false, false], ['fasonun ardına eklenen iş', false, true]] as const) {
    test(`yoldaki fason önündeki bitmiş işin beklemesini yeniden saymaz: ${ad} fason dönünce başlar (5792, 5798)`, async () => {
      const { makineA, makineB } = durum(), bekleyen = adim(makineA, { beklemeDk: 2 * 24 * 60 }), altlar = [await o.kartAc('yarimamul'), await o.kartAc('yarimamul')];
      if (katmanli) for (const [i, x] of altlar.entries()) await o.yururlugeAlinmisRota(x, [i === 0 ? bekleyen : adim(makineA)]);
      const emir = await ac(katmanli ? [adim(makineB, { bilesenler: altlar.map((malzemeId) => ({ malzemeId, miktar: 1, fireYuzde: 0 })) })] : ekli ? [bekleyen] : [bekleyen, adim(makineB, { bilesenler: [] })], katmanli);
      const l = await oku(emir), [ilk] = l, giden = await ekle(emir, ilk!.n, ilk!.n + 3, { ...await fason(), terminGun: 4 });
      const hedef = ekli ? await ekle(emir, ilk!.n + 3, ilk!.n + 6) : l.at(-1)!.id;
      await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '1 hour', bitis = now() - interval '1 hour', saglam_adet = 5 WHERE id = ANY($1::int[])", [l.slice(0, katmanli ? 2 : 1).map((x) => x.id)]));
      await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [giden]));
      const taban = Date.now() - 60_000 + 4 * GUN;
      for (const yer of await yerleri()) assert.ok(yer(hedef).bas >= taban && yer(hedef).bas < taban + GUN, new Date(yer(hedef).bas).toISOString());
    });
  }

  test('fason bekleme süresi dolmadan döndüyse sonraki iş kalan beklemeyi beklemez (5798)', async () => {
    const { makineA, makineB } = durum(), emir = await ac([adim(makineA, { beklemeDk: 10 * 24 * 60 }), adim(makineB, { bilesenler: [] })]);
    const [ilk, son] = await oku(emir), donen = await ekle(emir, ilk!.n, ilk!.n + 3, await fason());
    await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 5 WHERE id = ANY($1::int[])", [[ilk!.id, donen]]));
    for (const yer of await yerleri()) assert.ok(yer(son!.id).bas < Date.now() + 2 * GUN, new Date(yer(son!.id).bas).toISOString()); // saat-serbest: üst sınır, yalnız 10 günlük beklemenin sayılmadığını ayırır
  });

  test('ortak işin beklemesi sürerken bir dalın rota fasonu yoldaysa birleşen iş fason dönünce başlar, öteki dal bekler (5800)', async () => {
    const { makineA, makineB } = durum();
    const emir = await ac([adim(makineA, { beklemeDk: 2 * 24 * 60 }), adim(0, { dal: 'A', ...await fason(), terminGun: 4, ayarSuresiDk: null, birimSureDk: null, bilesenler: [] }), adim(makineB, { dal: 'B', bilesenler: [] }), adim(makineB, { birlesen: ['A', 'B'], bilesenler: [] })]);
    const [ortak, giden, b, birlesen] = await oku(emir);
    await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '1 hour', bitis = now() - interval '1 hour', saglam_adet = 5 WHERE id = $1", [ortak!.id]));
    await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [giden!.id]));
    const simdi = Date.now() - 60_000;
    for (const yer of await yerleri()) for (const [id, taban] of [[b!.id, simdi + 47 * 3_600_000], [birlesen!.id, simdi + 4 * GUN]] as const) assert.ok(yer(id).bas >= taban && yer(id).bas < taban + GUN, new Date(yer(id).bas).toISOString());
  });

  // Rota fasonu 3 gün, elle eklenen 5 gün; sonraki iş ikisinin ardında başlar.
  for (const [ad, once, katmanli, hal] of [
    ['önüne', true, false, 'acik'], ['arkasına', false, false, 'acik'], ['arkasına, alt parçanın sonunda', false, true, 'acik'],
    ['arkasına, rota fasonu yoldayken', false, false, 'yolda'], ['arkasına, rota fasonu bekleme dolmadan dönmüşken', false, false, 'dondu'],
  ] as const) {
    test(`rota fasonunun ${ad} elle eklenen fasonun günleri de sayılır (5807)`, async () => {
      const { makineA, makineB } = durum(), f = await fason(), altlar = [await o.kartAc('yarimamul'), await o.kartAc('yarimamul')];
      const parca = [adim(makineA, hal === 'dondu' ? { beklemeDk: 2 * 24 * 60 } : {}), adim(0, { ...f, terminGun: 3, ayarSuresiDk: null, birimSureDk: null, bilesenler: [] })];
      if (katmanli) for (const [i, x] of altlar.entries()) await o.yururlugeAlinmisRota(x, i === 0 ? parca : [adim(makineA)]);
      const emir = await ac(katmanli ? [adim(makineB, { bilesenler: altlar.map((malzemeId) => ({ malzemeId, miktar: 1, fireYuzde: 0 })) })] : [...parca, adim(makineB, { bilesenler: [] })], katmanli);
      const l = await oku(emir), [ilk, rotaFasonu] = l, bosluk = async () => { const m = (await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi')).yerlesimler.find((x) => x.isEmriId === l.at(-1)!.id)!; return Date.parse(m.baslangic); };
      const bitir = (idler: number[]) => o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 5 WHERE id = ANY($1::int[])", [idler]));
      if (hal !== 'acik') await bitir([ilk!.id]);
      if (hal === 'yolda') await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [rotaFasonu!.id]));
      if (hal === 'dondu') await bitir([rotaFasonu!.id]);
      const elleOnce = await bosluk(), onceki = once ? ilk! : rotaFasonu!;
      await ekle(emir, onceki.n, onceki.n + 3, await fason());
      for (const yer of await yerleri()) { const fark = (yer(l.at(-1)!.id).bas - elleOnce) / GUN; assert.ok(fark > 4.9 && fark < 5.5, `elle fason ${fark.toFixed(2)} gün sayıldı`); if (hal === 'dondu') assert.ok(yer(l.at(-1)!.id).bas < Date.now() + 6.5 * GUN, 'dönmüş fasonun önündeki bekleme sayılmaz'); } // saat-serbest: üst sınır, yalnız 2 günlük beklemenin sayılmadığını ayırır
    });
  }

  // Rotadaki ardıl fasonun firmaya çıkış gününü de bekler; araya elle iş girince o iş rotadaki ardılın yerinde başlar.
  for (const [ad, dalli, hal, ekler, gun] of [
    ['iş', false, 'acik', 'i', 0], ['fason ve iş', false, 'acik', 'fi', 5], ['iş ve fason', false, 'acik', 'if', 0], ['iki iş', false, 'acik', 'ii', 0],
    ['iş, önündeki iş bitmişken', false, 'bitti', 'i', 0], ['fason ve iş, önündeki iş bitmişken', false, 'bitti', 'fi', 5],
    ['fason ve iş, fason yoldayken', false, 'yolda', 'fi', 5],
    ['iş, dallı rotada', true, 'acik', 'i', 0], ['fason ve iş, dallı rotada', true, 'acik', 'fi', 5], ['fason ve iş, dallı rotada önündeki iş bitmişken', true, 'bitti', 'fi', 5],
  ] as const) {
    test(`rota fasonunun arkasına elle eklenen ${ad}: çıkış günü de sayılır (5810)`, async () => {
      const { makineA } = durum(), rf = { ...await fason(), terminGun: 3, ayarSuresiDk: null, birimSureDk: null, bilesenler: [] };
      const emir = await ac(dalli ? [adim(makineA), adim(0, { dal: 'A', ...rf }), adim(makineA, { dal: 'B', bilesenler: [] }), adim(makineA, { birlesen: ['A', 'B'], bilesenler: [] })] : [adim(makineA), adim(0, rf), adim(makineA, { bilesenler: [] })]);
      const l = await oku(emir), [ilk, giden] = l, son = l.at(-1)!.id;
      if (hal !== 'acik') await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 5 WHERE id = $1", [ilk!.id]));
      if (hal === 'yolda') await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [giden!.id]));
      const once = (await yerleri()).map((yer) => yer(son).bas);
      let op = giden!.n, elle = 0;
      for (const e of ekler) { const id = e === 'f' ? await ekle(emir, op, op + 2, await fason()) : await ekle(emir, op, op + 2); if (e === 'i' && elle === 0) elle = id; op += 2; }
      for (const [i, yer] of (await yerleri()).entries()) {
        const fark = (yer(elle).bas - once[i]!) / GUN;
        assert.ok(fark > gun - 0.1 && fark < gun + 0.5, `elle iş rotadaki ardıldan ${fark.toFixed(2)} gün sonra; beklenen ${String(gun)}`);
        const taban = yer(elle).bit + (ekler === 'if' ? 5 * GUN : 0);
        assert.ok(yer(son).bas >= taban && yer(son).bas < taban + 1.1 * GUN, `sonraki iş ${new Date(yer(son).bas).toISOString()}`);
      }
    });
  }

  // Önüne eklenen işi rota fasonu bekler; eklenen iş uzun olduğundan fason yalnız rotadaki önceki işi beklerse sonraki iş erken başlar.
  for (const [ad, dalli, ekler] of [['iş', false, 'i'], ['fason ve iş', false, 'fi'], ['iş, dallı rotada', true, 'i'], ['fason ve iş, dallı rotada', true, 'fi'], ['iş, bir iş de arkasında', false, 'i+'], ['iş, elle fason da arkasında', false, 'if+']] as const) {
    test(`rota fasonunun önüne elle eklenen ${ad}: fason onun ardından başlar (5810)`, async () => {
      const { makineA, makineB } = durum(), rf = { ...await fason(), terminGun: 3, ayarSuresiDk: null, birimSureDk: null, bilesenler: [] };
      const emir = await ac(dalli ? [adim(makineA), adim(0, { dal: 'A', ...rf }), adim(makineA, { dal: 'B', bilesenler: [] }), adim(makineB, { birlesen: ['A', 'B'], bilesenler: [] })] : [adim(makineA), adim(0, rf), adim(makineB, { bilesenler: [] })]);
      const l = await oku(emir), [ilk, giden] = l;
      if (ekler.startsWith('f')) await ekle(emir, ilk!.n, ilk!.n + 2, await fason());
      const onceki = ekler.startsWith('f') ? ilk!.n + 2 : ilk!.n;
      const ek = await ekle(emir, onceki, onceki + 2, { kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: '3000', birimSureDk: '1' });
      const arka = ekler === 'if+' ? await ekle(emir, giden!.n, giden!.n + 2, await fason()) : ekler === 'i+' ? await ekle(emir, giden!.n, giden!.n + 2) : null;
      const hedef = ekler === 'i+' ? arka! : l.at(-1)!.id, gun = ekler === 'if+' ? 8 : 3;
      for (const yer of await yerleri()) {
        if (ekler.startsWith('f')) assert.ok(yer(ek).bas >= yer(ilk!.id).bit + 5 * GUN, `elle iş ${new Date(yer(ek).bas).toISOString()}`);
        const fark = (yer(hedef).bas - yer(ek).bit) / GUN;
        assert.ok(fark >= gun && fark < gun + 1.5, `sonraki iş elle işten ${fark.toFixed(2)} gün sonra; beklenen ${String(gun)}`);
      }
    });
  }

  test('bir dalı bitmiş, ardında elle 5 gün fason; öteki dalın 1 günlük rota fasonu onun yerine sayılmaz (5797)', async () => {
    const { makineA, makineB } = durum(), f = await fason();
    const emir = await ac([adim(makineA), adim(makineA, { dal: 'A', bilesenler: [] }), adim(makineB, { dal: 'B', bilesenler: [] }), adim(0, { dal: 'B', ...f, terminGun: 1, ayarSuresiDk: null, birimSureDk: null, bilesenler: [] }), adim(makineB, { birlesen: ['A', 'B'], bilesenler: [] })]);
    const [ortak, a, , , birlesen] = await oku(emir);
    await o.vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 5 WHERE id = ANY($1::int[])", [[ortak!.id, a!.id]]));
    const taban = Date.now() - 60_000 + 5 * GUN;
    await ekle(emir, a!.n, a!.n + 3, await fason());
    for (const yer of await yerleri()) assert.ok(yer(birlesen!.id).bas >= taban && yer(birlesen!.id).bas < taban + GUN, new Date(yer(birlesen!.id).bas).toISOString());
  });

  for (const [ad, sayi] of [['rotada iş kalmışsa', 2], ['rotası bitmişse', 1]] as const) {
    test(`bitmiş işin süren beklemesini arkasına eklenen iş de bekler; ${ad} (5792)`, async () => {
      const { makineA } = durum();
      const emir = await ac([adim(makineA, { beklemeDk: 3000 }), ...(sayi === 2 ? [adim(makineA, { bilesenler: [] })] : [])]);
      const ilk = (await oku(emir))[0]!;
      const bitir = (once: string) => o.vt().tx((db) => db.sorgu(`UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '${once}', bitis = now() - interval '${once}', saglam_adet = 5 WHERE id = $1`, [ilk.id]));
      const ek = await ekle(emir, ilk.n, ilk.n + 5);
      await bitir('1 hour');
      const kalan = Date.now() + 49 * 3_600_000 - 60_000;
      for (const yer of await yerleri()) {
        assert.ok(yer(ek).bas >= kalan && yer(ek).bas < kalan + GUN, new Date(yer(ek).bas).toISOString());
        if (sayi === 2) { const son = (await oku(emir)).at(-1)!.id; assert.ok(yer(son).bas >= yer(ek).bit && yer(son).bas < yer(ek).bit + GUN, 'bekleme iki kez sayılmaz'); }
      }
      await bitir('51 hours');
      const [motor] = await yerleri();
      assert.ok(motor!(ek).bas < Date.now() + GUN, 'süresi geçen bekleme sayılmaz');
    });
  }
});
