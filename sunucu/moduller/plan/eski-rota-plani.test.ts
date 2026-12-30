import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { AdimGirdisi } from '#paylasilan/sozlesme/rota.ts';
import { DEGISIMLER, eskiRotaAraci } from './eski-rota-ortak.test.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

const YETKI = "INSERT INTO rol_islemi (rol_id, islem) SELECT r.id, i FROM rol r, unnest(ARRAY['uretim-emirleri.bol-birlestir','uretim-emirleri.duzenle','uretim-emirleri.adim-yaz']) i WHERE r.kod = 'planlama_proje' ON CONFLICT DO NOTHING";

// 5528 (kullanıcı 29.12 "a) Açıldığı rotayla"; 1609 a): ürünün rotası değişse de açık emir açıldığı revizyonun adımlarıyla ve süreleriyle
// planlanır; yeni rotaya "Rotayı güncelle" ile geçer.
describe('plan (gerçek PostgreSQL): eski rotalı emrin planı (5528)', () => {
  const o = planTestOrtami(), r = eskiRotaAraci(o);
  const { c, tamam } = o;
  before(() => r.sahip().sorgu(YETKI));
  afterEach(() => r.kapat());

  for (const d of DEGISIMLER) test(`rota değişince plan aynı kalır: ${d}`, async () => {
    const { urun, rev } = await r.urunAc();
    const { emir, isler } = await r.emirAc(rev);
    const once = await r.oku([emir]);
    assert.deepEqual(r.kisa(once.yerler), ['0.10 A 0+60', '0.20 A 60+120', '0.30 A 180+180']);
    await r.degistir(urun, rev, d);
    assert.deepEqual(await r.oku([emir]), once);
    // Eski rota planın uyarısı değildir.
    const p = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
    assert.deepEqual(p.uyarilar.filter((u) => u.includes('rota revizyonu')), []);
    assert.equal(p.yerlesmemis.filter((x) => isler.includes(x.isEmriId)).some((x) => x.neden === 'Adım emrin rotasında yok.'), false);
  });

  for (const [d, guncelle] of [['ilk-cikti', false], ['ilk-cikti', true], ['sira', true]] as const) {
    test(`ilk adımı bitmiş emir, ${d}${guncelle ? ', rota güncellendi' : ''}: kalan iki adım kendi süresiyle yerinde`, async () => {
      const { urun, rev } = await r.urunAc();
      const { emir } = await r.emirAc(rev);
      await r.bitir(emir, 10);
      await r.degistir(urun, rev, d);
      if (guncelle) await r.guncelle(emir);
      const { yerler, yersiz } = await r.oku([emir]);
      const dk = guncelle ? [130, 190] : [120, 180];
      assert.deepEqual([r.kisa(yerler), yersiz], [[`0.20 A 0+${String(dk[0])}`, `0.30 A ${String(dk[0])}+${String(dk[1])}`], []]);
    });
  }
});

describe('plan (gerçek PostgreSQL): eski rotalı emrin öteki hâlleri (5528)', () => {
  const o = planTestOrtami(), r = eskiRotaAraci(o);
  const { c, tamam } = o;
  before(() => r.sahip().sorgu(YETKI));
  afterEach(() => r.kapat());

  test('eski ve yeni rotalı iki emir: her biri kendi adımlarıyla, tezgâhta çakışmadan', async () => {
    const { urun, rev } = await r.urunAc();
    const eski = (await r.emirAc(rev)).emir;
    const yeni = (await r.emirAc(await r.degistir(urun, rev, 'ortaya'))).emir;
    const { yerler, yersiz } = await r.oku([eski, yeni]);
    assert.deepEqual(yersiz, []);
    const dk = (e: string) => yerler.filter((y) => y.is.startsWith(e)).map((y) => y.dk).sort((x, y) => x - y);
    assert.deepEqual([dk('0.'), dk('1.')], [[60, 120, 180], [70, 130, 190, 310]]);
    const a = yerler.filter((y) => y.makine === 'A');
    a.slice(1).forEach((y, i) => { assert.ok(y.bas >= a[i]!.bas + a[i]!.dk, r.kisa(a).join(' ')); });
  });

  test('eski rotalı emirden ayrılan kol: yeri ana emrin rotasındandır; bölünmüş emir güncellenmez', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await r.emreYaz(emir, 'bol', { adimSira: 2, adet: 4, birlesmeOpNo: 30 });
    const kol = (await r.sahip().tek<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1', [emir]))!.id;
    const once = await r.oku([emir, kol]);
    assert.equal(once.yerler.length, 4);
    await r.degistir(urun, rev, 'ilk-cikti');
    assert.deepEqual(await r.oku([emir, kol]), once);
    assert.deepEqual(await r.guncelle(emir), ['Bölünmüş parti değiştirilmedi']);
    assert.deepEqual(await r.oku([emir, kol]), once);
  });

  test('çok katmanlı emir: yarı mamulün rotası değişse de montaj onun son adımını bekler', async () => {
    for (const d of ['ortaya', 'ilk-cikti', 'sira'] as const) {
      const alt = await r.urunAc(r.ucAdim(), 'yarimamul');
      const ana = await r.urunAc([r.adim('B', 3, { bilesenler: [{ malzemeId: alt.urun, miktar: 1, fireYuzde: 0 }] })]);
      const { emir } = await r.emirAc(ana.rev, { cokKatmanli: true });
      const once = await r.oku([emir]);
      assert.deepEqual(once.yerler.map((y) => [y.makine, y.bas, y.dk]), [['A', 0, 60], ['A', 60, 120], ['A', 180, 180], ['B', 360, 30]]);
      await r.degistir(alt.urun, alt.rev, d);
      assert.deepEqual(await r.oku([emir]), once, d);
      // Kök ile düğüm birlikte eski.
      await r.revizyonAc(ana.urun, ana.rev, (e) => [...e, { ...r.adim('A', 7, { bilesenler: [] }), opNo: null } as AdimGirdisi]);
      assert.deepEqual(await r.oku([emir]), once, `${d}, kök de`);
      await r.kapat();
    }
  });

  test('emrin açıldığı revizyon okunamazsa plan durmaz ve bunu uyarır', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await r.degistir(urun, rev, 'ortaya');
    const uyarilar = async () => (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).uyarilar.filter((u) => u.includes('revizyonu okunamadı'));
    assert.deepEqual(await uyarilar(), []);
    // Adımı olmayan taslak, okunamayan revizyon yerine geçer.
    const bos = (await o.taslakAc(urun, { tur: 'bos' })).json<{ id: number }>().id;
    await r.sahip().sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = $2 WHERE id = $1', [emir, bos]);
    assert.equal((await uyarilar()).length, 1);
    assert.ok((await r.oku([emir])).yerler.length > 0);
  });

  test('standart olmayan rotadan açılan emir o rotanın adımlarıyla planlanır', async () => {
    const { urun, rev } = await r.urunAc();
    const { rotalar } = await tamam<{ rotalar: { id: number; standart: boolean }[] }>(c.planlama, 'POST', `/rota/urunler/${String(urun)}/rotalar`, { emirTuru: 'fai' });
    const t = (await o.istek(c.planlama, 'POST', `/rota/urunler/${String(urun)}/taslak-ac`, { kaynak: { tur: 'bos' }, rotaId: rotalar.find((x) => !x.standart)!.id })).json<{ id: number }>();
    const k = (await o.kaydet(t.id, 1, [r.adim('B', 30), r.adim('A', 9, { bilesenler: [] })])).json<{ surum: number }>();
    const g = (await o.komut(t.id, 'onaya-gonder', { surum: k.surum }, c.planlama)).json<{ surum: number }>();
    assert.equal((await o.komut(t.id, 'onayla', { surum: g.surum, yururlugeAl: true }, c.mudur)).statusCode, 200);
    const fai = (await r.emirAc(t.id, { emirTuru: 'fai' })).emir, standart = (await r.emirAc(rev)).emir;
    const { yerler } = await r.oku([fai, standart]);
    assert.deepEqual(yerler.filter((y) => y.is.startsWith('0.')).map((y) => [y.is, y.makine, y.dk]), [['0.10', 'B', 300], ['0.20', 'A', 90]]);
    assert.deepEqual(yerler.filter((y) => y.is.startsWith('1.')).map((y) => y.dk), [60, 120, 180]);
  });

  test('emirde fasona alınan ve süresi değişen adım, rota değişince de aynı adımdadır (988 a)', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    const firma = (await r.sahip().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason 5528', 'tedarikci', $1, true) RETURNING id", [o.durum().yoneticiId]))!.id;
    await r.emreYaz(emir, 'uretim-yeri', { opNo: 20, yer: 'fason', firmaId: firma, terminGun: 5 });
    await r.sahip().sorgu('UPDATE uretim_emirleri_is_emri SET birim_sure_dk = 21 WHERE uretim_emri_id = $1 AND op_no = 30', [emir]);
    const once = await r.oku([emir]);
    assert.deepEqual(once.yerler.map((y) => [y.is, y.dk]), [['0.10', 60], ['0.30', 210]]);
    assert.ok(once.yerler[1]!.bas > 4 * 1440, 'fason dönüşü beklenir');
    for (const d of ['basa', 'ilk-cikti'] as const) {
      const guncel = (await r.sahip().tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'yururlukte'", [urun]))!.id;
      await r.revizyonAc(urun, guncel, (e) => (d === 'basa' ? [{ ...r.adim('B', 30), opNo: null }, ...e.map((x) => ({ ...x, bilesenler: [] }))] : e.slice(1).map((x, n) => (n === 0 ? { ...x, bilesenler: r.adim('A', 6).bilesenler } : x))));
      // Fason dönüşü takvim günüdür, ilk iş ise "şimdi" başlar: iki okuma arasında geçen dakika kadar aradaki uzaklık kısalır.
      const sonra = await r.oku([emir]);
      const kisalan = once.yerler[1]!.bas - (sonra.yerler[1]?.bas ?? 0);
      assert.ok(kisalan >= 0 && kisalan <= 2, `${d}: ${r.kisa(sonra.yerler).join(' ')}`);
      assert.deepEqual({ ...sonra, yerler: sonra.yerler.map((y, i) => (i === 1 ? { ...y, bas: y.bas + kisalan } : y)) }, once, d);
    }
  });

  test('güncellenmiş emirde yeni rotada olmayan süren adım: tezgâhta kalanı kadar yer tutar, sonraki onu bekler', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await r.baslat(emir, 10);
    await r.degistir(urun, rev, 'ilk-cikti');
    await r.guncelle(emir);
    const { yerler, yersiz } = await r.oku([emir]);
    assert.deepEqual(yersiz, []);
    assert.deepEqual(yerler.map((y) => [y.is, y.dk]), [['0.10', 60], ['0.20', 130], ['0.30', 190]]);
    assert.ok(yerler[1]!.bas >= 60 && yerler[1]!.bas <= 62, r.kisa(yerler).join(' '));
  });
});
