import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { adimliEmirGorunumu, emirBaslat, emirBitir, emirSayim } from '../uretim-emirleri/disari.ts';
import { plandanCikarOrtami } from './plandan-cikar-canli-ortak.test.ts';

// 5657: üretim emrinin adımı canlı plandaki başlangıcı, bitişi, makinesi ve kişisiyle okunur; seçilen makine ondan ayrıdır. Plan ve üretim
// emri uçları gerçek kablolamayla birlikte çalışır. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): üretim emri okuması canlı planı yazar (5657)', () => {
  const { c, vt, s, tamam, yeniAdim, isEmirleriAc, girdiyiIstasyonaKoy, planla, yayinla, cikar, canliyaAl, ucEmir, satir, makine, ist, gun, temizle, baslat } = plandanCikarOrtami();
  type IsEmri = AdimliEmirAyrintisi['isEmirleri'][number];
  const emirKimligi = async (is: number) => (await s().tek<{ e: number }>('SELECT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE id = $1', [is]))!.e;
  const emirOku = async (id: number) => (await tamam<{ emir: AdimliEmirAyrintisi }>(c.planlama, 'GET', `/adimli-emirler/${String(id)}`)).emir;
  const adim = async (is: number): Promise<IsEmri> => (await emirOku(await emirKimligi(is))).isEmirleri.find((x) => x.id === is)!;
  const plani = (i: IsEmri) => [i.planlanan?.tur ?? null, i.planlanan?.id ?? null, i.planBaslangic, i.planBitis];
  const satirdan = async (is: number) => { const y = (await satir(is))!; return ['makine', y.m, y.bas.toISOString(), y.bit.toISOString()]; };
  const PLANSIZ = [null, null, null, null];
  const secileniYaz = async (is: number, kod: string) => {
    const e = await emirOku(await emirKimligi(is));
    await tamam(c.planlama, 'POST', `/adimli-emirler/${String(e.id)}/adim-kaynagi`, { opNo: e.isEmirleri.find((x) => x.id === is)!.opNo, kaynak: makine(kod), surum: e.surum });
  };
  const operatorId = async () => (await s().tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme operator'"))!.id;
  const baskaTezgah = (id: number) => ['ES-C1', 'ES-C2', 'ES-C3'].find((k) => makine(k).id !== id)!;

  // Terminaldeki başlatma: iş, plandakinden başka da olabilen fiilî tezgâhında başlar. `birak` tezgâhı sonraki teste boşaltır.
  const terminaldeBaslat = async (is: number, tezgah: number) => {
    const op = (await vt().tx(async (db) => kullaniciYukle(db, await operatorId())))!;
    await s().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT $1, id FROM istasyon ON CONFLICT DO NOTHING', [op.id]);
    await girdiyiIstasyonaKoy(is, '10');
    const emir = await emirKimligi(is);
    await vt().tx((db) => emirBaslat(db, op, emir, [tezgah]));
    const birak = () => tamam(c.yonetici, 'POST', `/adimli-emirler/${String(emir)}/is-emirleri/${String(is)}/duraklat`);
    return { op, emir, birak };
  };

  test('T1, T2: canlıya alınan her adım yerini ve saatini yazar; seçilen değişince planlanan kalır', async () => {
    const [a, b] = await ucEmir();
    for (const is of [...a.is, ...b.is]) assert.deepEqual(plani(await adim(is)), await satirdan(is));
    const once = await adim(a.is[0]!), yeni = baskaTezgah(once.planlanan!.id);
    await secileniYaz(a.is[0]!, yeni);
    const sonra = await adim(a.is[0]!);
    assert.deepEqual([sonra.kaynak?.id, plani(sonra)], [makine(yeni).id, plani(once)]);
  });

  // Bekleyen işte canlıya alma planın kaynağını seçilene yeniden yazar; başlamış işin seçilenine dokunmaz.
  test('T2: plan yeniden canlıya alınınca bekleyen işin seçileni plana döner, çalışanınki kalır', async () => {
    const [a, b] = await ucEmir();
    const [bekleyen, calisan] = [a.is[0]!, b.is[0]!];
    const secilen = new Map<number, number>();
    for (const is of [bekleyen, calisan]) { const k = baskaTezgah((await adim(is)).planlanan!.id); await secileniYaz(is, k); secilen.set(is, makine(k).id); }
    const { birak } = await terminaldeBaslat(calisan, secilen.get(calisan)!);
    await yayinla({ calismaSurumu: await planla() });
    const [x, y] = [await adim(bekleyen), await adim(calisan)];
    assert.equal(x.kaynak?.id, x.planlanan?.id);
    assert.equal(y.kaynak?.id, secilen.get(calisan));
    assert.deepEqual([plani(x), plani(y)], [await satirdan(bekleyen), await satirdan(calisan)]);
    await birak();
  });

  test('T5 (E1): seçileni değişmiş, başka tezgâhta çalışan adımda planlanan plandaki tezgâhtır', async () => {
    const [a] = await ucEmir();
    const is = a.is[0]!, once = await adim(is), yeni = baskaTezgah(once.planlanan!.id);
    await secileniYaz(is, yeni);
    const { birak } = await terminaldeBaslat(is, makine(yeni).id);
    const x = await adim(is);
    assert.deepEqual([x.durum, x.kaynak?.id, plani(x)], ['calisiyor', makine(yeni).id, plani(once)]);
    await birak();
  });

  // Planlanan, son canlıya alınan plandır, ilk plan değil: planlanandan önce başlayan işin satırını canlıya alma gerçek başlamasına çeker (5468).
  test('T5 (E2): çalışan adım varken plan yeniden canlıya alınınca planlanan yeni satırdır; erken başlayanın başlangıcı başlama anıdır', async () => {
    const [a] = await ucEmir();
    const is = a.is[0]!, once = await adim(is);
    await baslat(is, '3 days');
    assert.deepEqual(plani(await adim(is)), plani(once), 'yalnız başlamak planlananı oynatmaz');
    await yayinla({ calismaSurumu: await planla() });
    const x = await adim(is);
    assert.deepEqual(plani(x), await satirdan(is));
    assert.ok(Math.abs(Date.parse(x.planBaslangic!) - Date.parse(x.baslama!)) <= 60_000, `${String(x.planBaslangic)} / ${String(x.baslama)}`);
  });

  test('T7 (E7, E10): hiç alınmayan, yalnız taslakta olan ve plandan çıkarılan iş plansızdır; taslaktaki değişiklik yazılmaz', async () => {
    const [a, b] = await ucEmir();
    const [yeni] = await isEmirleriAc([yeniAdim({ kaynak: ist('C') })], 5, gun(20));
    assert.deepEqual(plani(await adim(yeni!)), PLANSIZ);
    // Açık taslakta yeni iş yerleşir, kuyruğun başına geçer ve b'yi arkasına iter; canlıya alınmadan üretim emri canlıdakini yazar.
    const once = await adim(b.is[0]!);
    const is10 = async (is: number) => ({ emirNo: (await emirOku(await emirKimligi(is))).emirNo, opNo: 10, dondurulmus: false, elle: true });
    const { taslak } = await tamam<{ taslak: number }>(c.planlama, 'POST', '/plan/kuyruklari-yaz', {
      kuyruklar: [{ kaynak: { tur: 'makine', id: once.planlanan!.id }, baslangic: once.planBaslangic!, isler: [await is10(yeni!), await is10(b.is[0]!)] }],
    });
    const { yerlesimler } = await tamam<PlanCevabi>(c.planlama, 'GET', `/plan?taslak=${String(taslak)}`);
    assert.ok(yerlesimler.some((x) => x.isEmriId === yeni), 'yeni iş taslakta yerleşti');
    assert.ok(Date.parse(yerlesimler.find((x) => x.isEmriId === b.is[0])!.baslangic) >= Date.parse(yerlesimler.find((x) => x.isEmriId === yeni)!.bitis), 'taslakta yeri değişti');
    assert.deepEqual([plani(await adim(b.is[0]!)), plani(await adim(yeni!))], [plani(once), PLANSIZ]);
    await cikar([a.k]);
    await canliyaAl();
    for (const is of a.is) assert.deepEqual(plani(await adim(is)), PLANSIZ);
    assert.notEqual((await adim(b.is[0]!)).planBaslangic, null);
  });

  for (const tur of ['makine', 'kisi'] as const) test(`T4 (E8): bekliyor, çalışıyor, bitti ve bitişi geri alındı: ${tur} planı dört hâlde aynı`, async () => {
    const [a] = await ucEmir();
    const is = a.is[0]!, kisi = await operatorId(), tezgah = (await satir(is))!.m;
    if (tur === 'kisi') await s().sorgu('UPDATE plan_yerlesimi SET makine_id = NULL, kisi_id = $2 WHERE is_emri_id = $1', [is, kisi]);
    const ilk = await adim(is);
    assert.deepEqual([ilk.planlanan?.tur, ilk.planlanan?.id], [tur, tur === 'kisi' ? kisi : tezgah]);
    const halde = async (beklenen: string) => { const x = await adim(is); assert.deepEqual([x.durum, plani(x)], [beklenen, plani(ilk)]); };
    await halde('bekliyor');
    const { op, emir } = await terminaldeBaslat(is, tezgah);
    await halde('calisiyor');
    await vt().tx((db) => emirSayim(db, op, emir, { tur: 'saglam', adet: 6 }, { ilkParca: 'gerekmez' }));
    await vt().tx((db) => emirBitir(db, op, emir));
    await halde('tamam');
    await tamam(c.yonetici, 'POST', `/adimli-emirler/${String(emir)}/is-emirleri/${String(is)}/bitisi-geri-al`);
    await halde('calisiyor');
  });

  test('E6, E9: kullanımdan kalkan makinenin adı yazar; iptal edilen adımda ve emirde planlanan yazılmaz', async () => {
    const [a, b, d] = await ucEmir();
    const x = await adim(d.is[0]!), ad = x.planlanan!.ad;
    await s().sorgu('UPDATE makine SET aktif = false WHERE id = $1', [x.planlanan!.id]);
    try { assert.equal((await adim(d.is[0]!)).planlanan?.ad, ad); } finally { await s().sorgu('UPDATE makine SET aktif = true WHERE id = $1', [x.planlanan!.id]); }
    await s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [a.is[0]!]);
    assert.deepEqual([plani(await adim(a.is[0]!)), plani(await adim(a.is[1]!))], [PLANSIZ, await satirdan(a.is[1]!)]);
    await s().sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [await emirKimligi(b.is[0]!)]);
    assert.ok(await satir(b.is[0]!), 'plan satırı durur');
    assert.deepEqual(plani(await adim(b.is[0]!)), PLANSIZ);
  });

  test('T6 (E3, E4): üç paylı iş her payı yazar; saat en erken başlangıç ve en geç bitiştir, bir payı biten işte de', async () => {
    const [a] = await ucEmir();
    const is = a.is[0]!, kisi = await operatorId(), t0 = Math.ceil(Date.now() / 60_000) * 60_000;
    // İlk pay en geç, ikinci pay en erken başlar: sıra saat sırası değildir.
    const paylar = [[1, 5, makine('ES-C1').id, null, 4, 9], [2, 3, null, kisi, 1, 2], [3, 2, makine('ES-C3').id, null, 2, 6]] as const;
    const an = (saat: number) => new Date(t0 + saat * 3_600_000);
    await s().sorgu('UPDATE plan_yerlesimi SET makine_id = $2, kisi_id = NULL, baslangic = $3, bitis = $4 WHERE is_emri_id = $1', [is, makine('ES-C1').id, an(1), an(9)]);
    for (const [no, adet, m, k, b, z] of paylar) await s().sorgu('INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, kisi_id, baslangic, bitis) VALUES ($1, $2, $3, $4, $5, $6, $7)', [is, no, adet, m, k, an(b), an(z)]);
    const beklenen = [paylar.map(([, adet, m, k, b, z]) => [m === null ? 'kisi' : 'makine', m ?? k, adet, an(b).toISOString(), an(z).toISOString()]), an(1).toISOString(), an(9).toISOString()];
    const oku = async () => { const x = await adim(is); return [x.planPaylari!.map((p) => [p.kaynak.tur, p.kaynak.id, p.adet, p.baslangic, p.bitis]), x.planBaslangic, x.planBitis]; };
    assert.deepEqual(await oku(), beklenen);
    await baslat(is);
    assert.deepEqual(await oku(), beklenen);
  });

  test('E5: partilere bölünen emirde her parti kendi adımının planını yazar', async () => {
    await temizle();
    const [is] = await isEmirleriAc([yeniAdim({ kaynak: ist('C') })], 10, gun(20));
    const ana = await emirOku(await emirKimligi(is!));
    const { altEmirIdleri } = await tamam<{ altEmirIdleri: number[] }>(c.yonetici, 'POST', `/adimli-emirler/${String(ana.id)}/partilere-dagit`, { partiler: [{ adet: 6 }, { adet: 4 }], surum: ana.surum });
    await yayinla({ calismaSurumu: await planla() });
    for (const e of altEmirIdleri) {
      const [x] = (await emirOku(e)).isEmirleri;
      assert.deepEqual(plani(x!), await satirdan(x!.id));
    }
    const [anaAdim] = (await emirOku(ana.id)).isEmirleri;
    assert.deepEqual(anaAdim === undefined ? PLANSIZ : plani(anaAdim), PLANSIZ, 'dağıtılmış ana emirde plan yoktur');
  });

  test('T10: sorgu sayısı adım sayısıyla artmaz', async () => {
    const say = async (n: number) => {
      const isler = await isEmirleriAc(Array.from({ length: n }, () => yeniAdim({ kaynak: ist('C') })), 2);
      const id = await emirKimligi(isler[0]!);
      return vt().okumaTx(async (db) => {
        let q = 0;
        const sayan: Db = { sorgu: (x, p) => { q += 1; return db.sorgu(x, p); }, tek: (x, p) => { q += 1; return db.tek(x, p); } };
        assert.equal((await adimliEmirGorunumu(sayan, id)).isEmirleri.length, n);
        return q;
      });
    };
    assert.equal(await say(50), await say(2));
  });
  test('N3: biten adımın planlananı, plan yeniden canlıya alınınca da durur', async () => {
    const [a, b] = await ucEmir();
    const is = a.is[0]!, once = await adim(is), { op, emir } = await terminaldeBaslat(is, once.planlanan!.id);
    await vt().tx((db) => emirSayim(db, op, emir, { tur: 'saglam', adet: 10 }, { ilkParca: 'gerekmez' }));
    await vt().tx((db) => emirBitir(db, op, emir));
    await yayinla({ calismaSurumu: await planla() });
    const x = await adim(is);
    assert.deepEqual([x.durum, plani(x)], ['tamam', plani(once)]);
    for (const y of [a.is[1]!, ...b.is]) assert.deepEqual(plani(await adim(y)), await satirdan(y));
  });
});
