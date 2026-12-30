import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { SiparisAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { AdimliEmirAyrintisi, IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { HaftalikRaporCevabi } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { emirPlanBitisleri } from './disari.ts';
import { plandanCikarOrtami } from './plandan-cikar-canli-ortak.test.ts';

// 5657 dilim 2: emrin planlanan bitişi her ekranda Kokpit'in sayısıdır. Uçlar gerçek kablolamayla çalışır. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): emrin planlanan bitişi tek hesaptır (5657)', () => {
  const { c, vt, s, tamam, yeniAdim, isEmirleriAc, planla, yayinla, ist, fasoncu, temizle, gun, makine } = plandanCikarOrtami();
  const SAAT = 3_600_000;
  // saat-serbest: ortak kurulum saati testin başladığı anda durdurur
  const an = (saat: number) => new Date(Math.floor(Date.now() / 60_000) * 60_000 + saat * SAAT);
  const fason = (terminGun = 2) => yeniAdim({ ad: 'ORN Kaplama', kaynak: { tur: 'fason', id: fasoncu['Kaplama']! }, ayarSuresiDk: null, birimSureDk: null, terminGun, bilesenler: [] });
  const ic = (birimSureDk = 6, bilesen = true) => yeniAdim({ kaynak: ist(bilesen ? 'C' : 'E'), ayarSuresiDk: 0, birimSureDk, ...(bilesen ? {} : { ad: 'ORN ikinci', bilesenler: [] }) });
  const emri = async (is: number) => (await s().tek<{ e: number }>('SELECT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE id = $1', [is]))!.e;
  const yerYaz = (is: number, bas: Date, bit: Date) => s().sorgu('UPDATE plan_yerlesimi SET baslangic = $2, bitis = $3 WHERE is_emri_id = $1', [is, bas, bit]);
  const yeri = async (is: number) => (await s().tek<{ bitis: Date }>('SELECT bitis FROM plan_yerlesimi WHERE is_emri_id = $1', [is]))!.bitis;
  const plandanAl = (is: number) => s().sorgu('DELETE FROM plan_yerlesimi WHERE is_emri_id = $1', [is]);
  const bitir = (is: number) => s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '9 days', bitis = now() - interval '8 days', saglam_adet = 10 WHERE id = $1", [is]);
  const baslat = (is: number, saatOnce: number) => s().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2 WHERE id = $1", [is, an(-saatOnce)]);
  const haftalik = (hafta: string) => tamam<HaftalikRaporCevabi>(c.yonetici, 'GET', `/uretim-emirleri/haftalik-rapor${hafta}`);
  // Rapor haftasız istenince geçen haftanındır; ondan sonraki bu haftadır, bu haftanın raporu gelecek hafta termini olanları yazar.
  const buHafta = async () => haftalik(`?hafta=${(await haftalik('')).sonraki!}`);
  const gelecekHafta = async () => new Date(Date.parse(`${(await buHafta()).bitis}T00:00:00Z`) + 7 * 24 * SAAT).toISOString().slice(0, 10);

  const liste = async () => new Map((await tamam<{ emirler: IzlemeEmri[] }>(c.planlama, 'GET', '/uretim-emirleri?istasyonsuz=1&kapsam=hepsi')).emirler.map((e) => [e.id, e]));
  const sayfa = async (id: number) => (await tamam<{ emir: IzlemeEmri }>(c.planlama, 'GET', `/uretim-emirleri/${String(id)}`)).emir;
  const rapor = async () => new Map((await buHafta()).gelecek.map((e) => [e.emirId, e]));
  const kokpit = async () => new Map((await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).emirler.map((e) => [e.uretimEmriId, e]));
  const akis = (id: number) => tamam<SiparisAkisiCevabi>(c.yonetici, 'GET', `/akis/siparisler/${String(id)}`);
  const alanlar = (e: { planBitis?: string | null | undefined; planEksikAdim?: number | undefined; planDonusuBilinmiyor?: boolean | undefined }) => [e.planBitis ?? null, e.planEksikAdim, e.planDonusuBilinmiyor];
  let sayac = 0;
  // Tek kalemli onaylı sipariş; verilen emirler kaleme bağlanır.
  const siparis = async (emirler: readonly number[], termin: string) => {
    sayac += 1;
    const { malzeme } = (await s().tek<{ malzeme: number }>('SELECT malzeme_no AS malzeme FROM uretim_emri WHERE id = $1', [emirler[0]!]))!;
    const { id } = (await s().tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       SELECT $1, 'onayli', $2, current_date, $3::date, 20, k.id, k.id, now() FROM kisi k ORDER BY k.id LIMIT 1 RETURNING id`, [`ORN-PB-${String(sayac)}`, fasoncu['Kaplama'], termin]))!;
    const satir = (await s().tek<{ id: number }>("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, 10, 1, 'uret') RETURNING id", [id, malzeme]))!;
    await s().sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = ANY($1::int[])', [[...emirler], satir.id]);
    return id;
  };

  test('T11: otuz emirde liste, emir sayfası, haftalık rapor, sipariş akışı ve Kokpit aynı bitişi yazar ya da hepsi boştur', async () => {
    await temizle();
    const teslim = await gelecekHafta();
    // Adımlar ve canlıya alındıktan sonra emrin başına gelen.
    const cesitler: [string, () => ReturnType<typeof ic>[], (is: number[]) => Promise<unknown>][] = [
      ['yalnız iç', () => [ic(), ic(9, false)], async () => undefined],
      ['ortada fason', () => [ic(), fason(), ic(5, false)], async () => undefined],
      ['sonda fason', () => [ic(), fason(3)], async () => undefined],
      ['plansız adım', () => [ic(), ic(4, false)], ([, b]) => plandanAl(b!)],
      ['sonda fason, öncülü plansız', () => [ic(), fason()], ([a]) => plandanAl(a!)],
      ['biten adımın yeri en geç', () => [ic(), ic(7, false)], async ([a]) => { await yerYaz(a!, an(900), an(990)); await bitir(a!); }],
      ['süren iş', () => [ic(30), ic(3, false)], ([a]) => baslat(a!, 1)],
      ['geç kalmış süren son iş', () => [ic(40)], async ([a]) => { await yerYaz(a!, an(-60), an(-40)); await baslat(a!, 2); }],
      ['bölünmüş iş', () => [ic(12)], async ([a]) => {
        await yerYaz(a!, an(30), an(80));
        for (const [no, kod, bas, bit] of [[1, 'ES-C1', 30, 80], [2, 'ES-C2', 31, 50]] as const) {
          await s().sorgu('INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, 5, $3, $4, $5)', [a, no, makine(kod).id, an(bas), an(bit)]);
        }
      }],
      ['yalnız dışarıdaki son fason', () => [ic(), fason(4)], async ([a, b]) => { await bitir(a!); await baslat(b!, 24); }],
    ];
    const emirler: { ad: string; is: number[]; id: number; siparis: number }[] = [];
    for (let i = 0; i < 30; i += 1) {
      const [ad, adimlar] = cesitler[i % cesitler.length]!;
      const is = await isEmirleriAc(adimlar(), 5 + ((i * 7) % 11), teslim);
      const id = await emri(is[0]!);
      emirler.push({ ad, is, id, siparis: await siparis([id], teslim) });
    }
    await yayinla({ calismaSurumu: await planla() });
    for (const [i, e] of emirler.entries()) await cesitler[i % cesitler.length]![2](e.is);

    const [k, l, r] = [await kokpit(), await liste(), await rapor()];
    let dolu = 0;
    for (const e of emirler) {
      const satir = l.get(e.id)!, kok = k.get(e.id), hafta = r.get(e.id)!, a = await akis(e.siparis);
      if (kok !== undefined) assert.equal(satir.planBitis, kok.bitis, `${e.ad}: liste ile Kokpit`);
      assert.deepEqual(alanlar(await sayfa(e.id)), alanlar(satir), `${e.ad}: emir sayfası`);
      assert.deepEqual(alanlar(a.kalemler[0]!.emirler[0]!), alanlar(satir), `${e.ad}: akışta emir`);
      assert.deepEqual(alanlar(a.kalemler[0]!), alanlar(satir), `${e.ad}: akışta kalem`);
      assert.deepEqual(alanlar(hafta), [satir.planBitis === null ? null : tesisGunu(Date.parse(satir.planBitis!)), satir.planEksikAdim, satir.planDonusuBilinmiyor], `${e.ad}: haftalık rapor`);
      const beklenenBos = { 'plansız adım': [null, 1, false], 'sonda fason, öncülü plansız': [null, 1, true] }[e.ad];
      if (beklenenBos !== undefined) assert.deepEqual(alanlar(satir), beklenenBos, e.ad); else { assert.notEqual(satir.planBitis, null, e.ad); dolu += 1; }
      if (e.ad === 'yalnız dışarıdaki son fason') { assert.equal(kok, undefined, 'Kokpit iç işi olmayan emri satır yazmaz'); assert.equal(Date.parse(satir.planBitis!), an(72).getTime(), 'gidişinden dört gün sonra döner'); }
      if (e.ad === 'biten adımın yeri en geç') assert.equal(satir.planBitis, (await yeri(e.is[1]!)).toISOString());
      if (e.ad === 'geç kalmış süren son iş') assert.ok(Date.parse(satir.planBitis!) > (await yeri(e.is[0]!)).getTime(), 'süren işin bitişi kalanından; plan satırı geçmişte kaldı');
    }
    assert.equal(dolu, 24);
  });

  test('T12 (E12): işi bitince emrin bitişi planın en geç bitişine döner; planda satırı yoksa boştur', async () => {
    await temizle();
    const [a, b] = await isEmirleriAc([ic(), ic(6, false)], 10, gun(20)) as [number, number];
    const id = await emri(a);
    await yayinla({ calismaSurumu: await planla() });
    await yerYaz(b, an(-30), an(-20));
    await bitir(a); await baslat(b, 1);
    assert.ok(Date.parse((await sayfa(id)).planBitis!) > an(-20).getTime());
    await bitir(b);
    assert.equal((await sayfa(id)).planBitis, (await s().tek<{ b: Date }>('SELECT max(bitis) AS b FROM plan_yerlesimi WHERE is_emri_id = ANY($1::int[])', [[a, b]]))!.b.toISOString());
    await plandanAl(a); await plandanAl(b);
    assert.deepEqual(alanlar(await sayfa(id)), [null, 0, false]);
  });

  test('E6, E7: iptal emirde planlanan yazılmaz; taslak emirde boştur; planlı işi hiç yerleşmemiş emir eksik sayısını yazar', async () => {
    await temizle();
    const [a, b] = await isEmirleriAc([ic(), ic(6, false)], 10, gun(20)) as [number, number];
    const id = await emri(a);
    assert.deepEqual(alanlar(await sayfa(id)), [null, 2, false]);
    await yayinla({ calismaSurumu: await planla() });
    assert.equal((await sayfa(id)).planBitis, (await yeri(b)).toISOString());
    await s().sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [id]);
    assert.deepEqual((await vt().tx((db) => emirPlanBitisleri(db, [id]))).get(id), { bitis: null, enAz: null, eksikAdim: 0, donusBilinmiyor: false });
    await s().sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [id]);
    const x = await sayfa(id);
    assert.deepEqual([x.planBaslangic, ...alanlar(x)], [null, null, 0, false]);
  });

  test('siparişte: açık emrin biri plansızsa kalemin bitişi boş, yerleşenin termin aşımı durur; biten emir sayılmaz', async () => {
    await temizle();
    const [a] = await isEmirleriAc([ic()], 10, gun(20)) as [number], [b] = await isEmirleriAc([ic(8)], 10, gun(20)) as [number];
    const [A, B] = [await emri(a), await emri(b)];
    const sip = await siparis([A, B], gun(2));
    await yayinla({ calismaSurumu: await planla() });
    await yerYaz(a, an(5 * 24), an(6 * 24)); await yerYaz(b, an(8 * 24), an(9 * 24));
    const kalem = async () => (await akis(sip)).kalemler[0]!;
    assert.deepEqual([(await kalem()).planBitis, (await kalem()).terminRiski], [an(9 * 24).toISOString(), 7]);
    await plandanAl(b);
    const x = await kalem();
    assert.deepEqual([alanlar(x), x.terminRiski], [[null, 1, false], 4], 'tarih yazılmaz, yerleşen emrin gecikmesi kalır');
    await bitir(b);
    await s().sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [B]);
    assert.deepEqual(alanlar(await kalem()), [an(6 * 24).toISOString(), 0, false], 'biten emrin plansızlığı bitişi gizlemez');
  });

  test('dağıtılmış ana emir partilerinin en geç bitişini yazar; biri plansızsa boştur, biten parti sayılmaz', async () => {
    await temizle();
    const [u] = await isEmirleriAc([ic()], 10, gun(20)) as [number], [p] = await isEmirleriAc([ic()], 5, gun(20)) as [number], [q] = await isEmirleriAc([ic()], 5, gun(20)) as [number];
    const [U, P, Q] = [await emri(u), await emri(p), await emri(q)];
    await yayinla({ calismaSurumu: await planla() });
    await s().sorgu('UPDATE uretim_emri SET ust_kayit = true, adet = 0 WHERE id = $1', [U]);
    await s().sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = CASE id WHEN $3 THEN 1 ELSE 2 END WHERE id = ANY($1::int[])', [[P, Q], U, P]);
    await yerYaz(p, an(10), an(40)); await yerYaz(q, an(10), an(90));
    assert.deepEqual(alanlar(await sayfa(U)), [an(90).toISOString(), 0, false]);
    await plandanAl(q);
    assert.deepEqual(alanlar(await sayfa(U)), [null, 1, false]);
    await bitir(q);
    await s().sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 5 WHERE id = $1", [Q]);
    assert.deepEqual(alanlar(await sayfa(U)), [an(40).toISOString(), 0, false]);
  });

  test('partisi de dağıtılmış ana emir en alttaki partinin bitişini yazar; iptal edilen plansız parti bitişi gizlemez', async () => {
    await temizle();
    const isler: number[] = [];
    for (let i = 0; i < 4; i += 1) isler.push((await isEmirleriAc([ic()], 5, gun(20)))[0]!);
    const [u, orta, alt, iptal] = isler as [number, number, number, number];
    const [U, O, A, I] = [await emri(u), await emri(orta), await emri(alt), await emri(iptal)];
    await yayinla({ calismaSurumu: await planla() });
    await s().sorgu('UPDATE uretim_emri SET ust_kayit = true, adet = 0 WHERE id = ANY($1::int[])', [[U, O]]);
    await s().sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = CASE id WHEN $3 THEN 1 ELSE 2 END WHERE id = ANY($1::int[])', [[O, I], U, O]);
    await s().sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [A, O]);
    await yerYaz(alt, an(10), an(70)); await plandanAl(iptal);
    assert.deepEqual(alanlar(await sayfa(U)), [null, 1, false]);
    await s().sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [I]);
    assert.deepEqual(alanlar(await sayfa(U)), [an(70).toISOString(), 0, false]);
  });

  test('rotasında girdisi eksik emir canlıda yer tutuyorsa termin aşımı kaybolmaz', async () => {
    await temizle();
    const [a, b] = await isEmirleriAc([ic(), ic(4, false)], 10, gun(2)) as [number, number];
    const id = await emri(a), sip = await siparis([id], gun(2));
    await yayinla({ calismaSurumu: await planla() });
    await yerYaz(a, an(5 * 24), an(6 * 24)); await yerYaz(b, an(8 * 24), an(9 * 24));
    const risk = async () => (await akis(sip)).kalemler[0]!.terminRiski;
    assert.equal(await risk(), 7);
    // Girdi kuralından önce onaylanmış revizyon (1372): onaylı rotanın satırı silinemez, eski hâl elle kurulur.
    await s().sorgu('ALTER TABLE rota_bileseni DISABLE TRIGGER USER');
    try { await s().sorgu('DELETE FROM rota_bileseni WHERE adim_id IN (SELECT id FROM rota_adimi WHERE revizyon_id = (SELECT kaynak_rota_revizyonu_id FROM uretim_emri WHERE id = $1))', [id]); }
    finally { await s().sorgu('ALTER TABLE rota_bileseni ENABLE TRIGGER USER'); }
    assert.equal(await risk(), 7);
    // Adımlar planda durur: tarih bilinmez ama "planda değil" sayılmaz.
    assert.deepEqual(alanlar(await sayfa(id)), [null, 0, false]);
  });

  test('haftalık rapor: bitişi bilinmeyen emirde yerleşmiş adım termini geçiyorsa uyarı kalır', async () => {
    await temizle();
    const teslim = await gelecekHafta(), [a, b] = await isEmirleriAc([ic(), ic(6, false)], 10, teslim) as [number, number];
    const id = await emri(a);
    await yayinla({ calismaSurumu: await planla() });
    await plandanAl(b);
    const satiri = async () => { const x = (await rapor()).get(id)!; return [x.planBitis, x.planEksikAdim, x.risk]; };
    assert.deepEqual(await satiri(), [null, 1, false]);
    await yerYaz(a, an(20 * 24), an(21 * 24));
    assert.deepEqual(await satiri(), [null, 1, true]);
  });

  test('P6 (E14): dış işin planlanan gidişi öncülünün plandaki bitişi, sondakinin dönüşü emrin bitişidir; bilinmeyen boştur', async () => {
    await temizle();
    const orta = await isEmirleriAc([ic(), fason(), ic(5, false)], 10, gun(20)), son = await isEmirleriAc([ic(), fason(3)], 10, gun(20)), ikili = await isEmirleriAc([ic(), fason(1), fason(2)], 10, gun(20));
    await yayinla({ calismaSurumu: await planla() });
    const adimlar = async (is: number[]) => (await tamam<{ emir: AdimliEmirAyrintisi }>(c.planlama, 'GET', `/adimli-emirler/${String(await emri(is[0]!))}`)).emir.isEmirleri.map((i) => [i.planBaslangic, i.planBitis]);
    const bitisi = async (is: number[]) => (await sayfa(await emri(is[0]!))).planBitis;
    assert.deepEqual((await adimlar(orta))[1], [(await yeri(orta[0]!)).toISOString(), null], 'aradaki dış işin dönüşü yazılmaz');
    const beklenen = await bitisi(son);
    assert.notEqual(beklenen, null);
    assert.deepEqual((await adimlar(son))[1], [(await yeri(son[0]!)).toISOString(), beklenen]);
    assert.deepEqual((await adimlar(ikili)).slice(1), [[(await yeri(ikili[0]!)).toISOString(), null], [null, await bitisi(ikili)]], 'art arda dış işte ikincinin gidişi bilinmez');
    await plandanAl(son[0]!);
    assert.deepEqual((await adimlar(son))[1], [null, null]);
  });

  test('okuma sayısı emir sayısıyla artmaz (süren iş ve sonda fason varken)', async () => {
    await temizle();
    const say = async () => {
      const idler = (await s().sorgu<{ id: number }>("SELECT id FROM uretim_emri WHERE durum IN ('planli', 'basladi')")).map((x) => x.id);
      return vt().tx(async (db) => {
        let n = 0;
        const sayan = new Proxy(db, { get: (h, ad) => { const v = Reflect.get(h, ad) as unknown; return typeof v === 'function' ? (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (v as (...y: unknown[]) => unknown).apply(h, x); } : v; } }) as Db;
        const m = await emirPlanBitisleri(sayan, idler);
        assert.equal(m.size, idler.length);
        return n;
      });
    };
    const [a] = await isEmirleriAc([ic(20), fason()], 10, gun(20)) as [number];
    await isEmirleriAc([ic(), fason()], 10, gun(20));
    await yayinla({ calismaSurumu: await planla() });
    await baslat(a, 1);
    const az = await say();
    for (let i = 0; i < 10; i += 1) await isEmirleriAc([ic(), fason()], 10, gun(20));
    assert.equal(await say(), az);
  });
});
