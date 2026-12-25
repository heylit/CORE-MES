import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { BedelAyari, MotorUyarilariCevabi, MotorYerlesimiCevabi, PlanCevabi, SenaryolarCevabi, SiparisCarpaniCevabi } from '#paylasilan/sozlesme/plan.ts';
import { isEmriTahminiMaliyetleri, uretimEmriMalzemeMaliyetleri } from '../proje-maliyet/disari.ts';
import { karRiskiOraniGun, malzemeMaliyetiCozucusu, tahminiMaliyetCozucusu } from './disari.ts';
import { PERSONEL_TANIMSIZ } from './kurallar.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { anSabit, gunduzde } from './plan-saat.test.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';

describe('plan (gerçek PostgreSQL): öncelik, bedel ve maliyet', () => {
  const { c, girisCerezi, kisiEkle, istek, tamam, motorAyariYaz, yeniAdim, isEmirleriAc, planOku, yer, taslaktaOner, durum } = planTestOrtami();
  // 148 a: bedel ayarı taslağa yazılır; yazan taslağı onaya gönderir, müdür canlıya alır.
  const canliyaGecir = async (yazan: string, p: PlanCevabi) => {
    const s = (await tamam<SenaryolarCevabi>(yazan, 'POST', `/plan/senaryolar/${p.taslak!.id}/onaya-gonder`, { surum: p.taslak!.surum }))
      .senaryolar.find((x) => x.id === p.taslak!.id)!;
    return tamam<SenaryolarCevabi>(c.mudur, 'POST', `/plan/senaryolar/${s.id}/canliya-al`, { surum: s.surum, cakismalariKabul: true });
  };
  const bedelYaz = async (govde: Partial<BedelAyari>) => canliyaGecir(c.mudur, await tamam<PlanCevabi>(c.mudur, 'POST', '/plan/bedel-ayari', { ...govde, taslak: null }));
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  before(() => { ({ ortam, yoneticiId } = durum()); });

  // 815 (699/3 a): plan sırasına yalnız üretim emrinin önceliği girer; sipariş bedeli, müşteri sınıfı ve elle çarpan girmez.
  // 1408: sıranın kuralı motor ayarındandır; öncelik kuralında önce öncelik sınıfı, sonra teslim (776 b). Varsayılan ATCS'de teslimi uzak
  // emirler arasında öncelik farkı sırayı değiştirmeyebilir.
  test('815: öncelik kuralında motor aynı makinede, aynı teslimde emrin önceliğine göre sıralar; öncelik değişince sıra değişir', async () => {
    await motorAyariYaz(c.planlama, { kural: 'oncelik' });
    try { await gunduzde(async () => {
      const [a] = await isEmirleriAc([yeniAdim()], 10, '2030-01-10');
      const [b] = await isEmirleriAc([yeniAdim()], 10, '2030-01-10');
      const oncelikVer = (id: number, oncelik: number) => ortam!.sahip.tx((db) => db.sorgu(
        'UPDATE uretim_emri SET oncelik = $2 WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1)', [id, oncelik]));
      const once = async (ilk: number, sonra: number) => {
        const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
        const y = (id: number) => m.yerlesimler.find((x) => x.isEmriId === id)!;
        assert.ok(Date.parse(y(ilk).bitis) <= Date.parse(y(sonra).baslangic), JSON.stringify([y(ilk), y(sonra)]));
      };
      await oncelikVer(a!, 4); await oncelikVer(b!, 1);
      await once(b!, a!);
      await oncelikVer(a!, 1); await oncelikVer(b!, 4);
      await once(a!, b!);
    }); } finally { await motorAyariYaz(c.planlama, { kural: 'atcs' }); }
  });

  test('815: çarpan yazma ve bant uçları yok; çarpan geçmişi okunur, tabloya yazılmaz', async () => {
    const [b] = await isEmirleriAc([yeniAdim()], 10, '2030-02-10');
    const sp = await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 815', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-815', 'onayli', $1, current_date, current_date + 30, 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      const malzeme = (await db.tek<{ malzeme_no: number }>('SELECT e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [b!]))!.malzeme_no;
      const satir = (await db.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 10, 1) RETURNING id', [id, malzeme]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $2)', [satir, b]);
      return id;
    });
    const yol = `/plan/siparisler/${sp}/carpan`;
    const sayi = async () => Number((await ortam!.sahip.tek<{ n: string }>('SELECT (SELECT count(*) FROM plan_siparis_carpani) + (SELECT count(*) FROM plan_senaryo_siparis_carpani) AS n'))!.n);
    const once = await sayi();
    assert.equal((await istek(c.mudur, 'POST', yol, { carpan: 2, gerekce: 'Deneme', taslak: null })).statusCode, 404, 'çarpan yazılmaz');
    assert.equal((await istek(c.planlama, 'GET', `/plan/siparisler/${sp}/bant`)).statusCode, 404, 'bant ucu yok');
    const p = await taslaktaOner();
    await canliyaGecir(c.planlama, p);
    assert.equal(await sayi(), once, 'öner ve canlıya alma çarpan tablolarına yazmaz');
    const okunan = await tamam<SiparisCarpaniCevabi>(c.mudur, 'GET', yol);
    assert.deepEqual([okunan.gecerli, okunan.gecmis], [null, []]);
    assert.equal((await istek(c.planlama, 'GET', yol)).statusCode, 403, '3401-1 a: çarpan gerekçesi planlamaya açık değil');
    for (const kim of [c.kalite, c.operator]) assert.equal((await istek(kim, 'GET', yol)).statusCode, 403, '237 a: gerekçe ticari bilgi');
  });

  test('6b: bedel ayarı plan ayarında; varsayılanlar kodun değerleri; 3401-1 a: yalnız planı yazan, ayarı yapan ya da maliyet gören okur', async () => {
    for (const kim of [c.kalite, c.operator]) assert.equal((await istek(kim, 'GET', '/plan/bedel-ayari')).statusCode, 403);
    assert.deepEqual(await tamam(c.mudur, 'GET', '/plan/bedel-ayari'),
      { tabanBedelSaat: 150, finansmanOraniGun: null, karRiskiOraniGun: 0.3, yuksekEsigi: 1.5, dusukEsigi: 0.6, yuksekCarpani: 2, normalCarpani: 1, dusukCarpani: 0.5 });
  });

  // 3401-1 a: öncelik ayarının para alanları (taban bedel, finansman ve kâr riski oranları) ve sipariş çarpanı gerekçesi finans.maliyet-oku ya da
  // plan.bedel-ayari ister; eşikler ve çarpanlar öncelik sınıfının kuralıdır, planı yazan da okur. Yazma yalnız plan.bedel-ayari'dadır.
  describe('3401-1 a: bedel ayarı ve çarpan okuması maliyet yetkisine bağlı', () => {
    const rolId = async (kod: string) => (await ortam!.sahip.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const kisi = async (kullaniciAdi: string, rol: string) => { await kisiEkle(kullaniciAdi, await rolId(rol)); return girisCerezi(kullaniciAdi); };
    const cerez: Record<'planlamaMuduru' | 'satis' | 'muhasebe', string> = { planlamaMuduru: '', satis: '', muhasebe: '' };
    const KURAL = ['yuksekEsigi', 'dusukEsigi', 'yuksekCarpani', 'normalCarpani', 'dusukCarpani'] as const;
    const PARA = ['tabanBedelSaat', 'finansmanOraniGun', 'karRiskiOraniGun'] as const;
    before(async () => {
      cerez.planlamaMuduru = await kisi('bedel3401pm', 'planlama_muduru');
      cerez.satis = await kisi('bedel3401satis', 'satis');
      cerez.muhasebe = await kisi('bedel3401muh', 'muhasebe_finans');
    });

    test('okuma: planlama eşik ve çarpanı görür, TL alanları null; satış 403; müdür ve muhasebe dolu görür', async () => {
      const dolu = await tamam<BedelAyari>(c.mudur, 'GET', '/plan/bedel-ayari');
      assert.deepEqual(PARA.map((a) => typeof dolu[a]), ['number', 'object', 'number'], 'finansman oranı finans oranı girilmedikçe null olabilir');
      for (const kim of [c.planlama, cerez.planlamaMuduru]) {
        const g = await tamam<Record<string, unknown>>(kim, 'GET', '/plan/bedel-ayari');
        for (const a of PARA) assert.equal(g[a], null, `planlama ${a} görmez`);
        for (const a of KURAL) assert.equal(g[a], dolu[a], `planlama ${a} görür`);
      }
      assert.equal((await istek(cerez.satis, 'GET', '/plan/bedel-ayari')).statusCode, 403, 'satış fiyatı görür ama öncelik ayarına erişmez');
      assert.deepEqual(await tamam(cerez.muhasebe, 'GET', '/plan/bedel-ayari'), dolu);
      assert.deepEqual(await tamam(c.yonetici, 'GET', '/plan/bedel-ayari'), dolu);
    });

    test('yazma: yalnız plan.bedel-ayari; planlama müdürü, planlama ve satış 403, muhasebe 403, müdür kabul', async () => {
      const dolu = await tamam<BedelAyari>(c.mudur, 'GET', '/plan/bedel-ayari');
      const govde = { ...dolu, taslak: null };
      for (const kim of [cerez.planlamaMuduru, c.planlama, cerez.satis, cerez.muhasebe]) assert.equal((await istek(kim, 'POST', '/plan/bedel-ayari', govde)).statusCode, 403);
      assert.equal((await istek(c.mudur, 'POST', '/plan/bedel-ayari', govde)).statusCode, 200);
    });

    test('çarpan geçmişi: yalnız finans.maliyet-oku ya da plan.bedel-ayari; planlama ve satış 403, müdür ve muhasebe 200; yazma ucu yok', async () => {
      const yol = '/plan/siparisler/1/carpan';
      for (const kim of [c.planlama, cerez.planlamaMuduru, cerez.satis]) assert.equal((await istek(kim, 'GET', yol)).statusCode, 403);
      for (const kim of [c.mudur, cerez.muhasebe, c.yonetici]) assert.equal((await istek(kim, 'GET', yol)).statusCode, 200);
      for (const kim of [c.mudur, c.planlama, cerez.satis]) assert.equal((await istek(kim, 'POST', yol, { carpan: 2, gerekce: 'Deneme', taslak: null })).statusCode, 404);
    });

    // Risk K3: motor bedeli sunucuda okur; planlamacı TL'yi görmese de planı çalıştırıp kaydeder.
    test('K3: planlamacı TL görmezken planı çalıştırır ve kaydeder; motor müdürün yazdığı bedeli kullanır', async () => {
      await gunduzde(async () => {
        const [a] = await isEmirleriAc([yeniAdim()], 10, '2030-03-10');
        const once = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
        assert.ok(once.yerlesimler.some((x) => x.isEmriId === a), 'motor yerleşimi planlamacıya döner');
        const eski = await tamam<BedelAyari>(c.mudur, 'GET', '/plan/bedel-ayari');
        await bedelYaz({ ...eski, tabanBedelSaat: 777 });
        try {
          assert.equal((await tamam<BedelAyari>(c.mudur, 'GET', '/plan/bedel-ayari')).tabanBedelSaat, 777);
          assert.equal((await tamam<Record<string, unknown>>(c.planlama, 'GET', '/plan/bedel-ayari'))['tabanBedelSaat'], null);
          const p = await taslaktaOner();
          assert.ok(p.taslak !== null && p.yerlesimler.some((x) => x.isEmriId === a), 'planlamacının önerdiği plan taslağa yazıldı');
          const kayitli = await planOku(p.taslak.id);
          assert.ok(kayitli.yerlesimler.some((x) => x.isEmriId === a), 'kayıt okununca yerleşim durur');
        } finally { await bedelYaz({ ...eski }); }
      });
    });
  });

  test('220 a: motor yerleşimi yazmadan döner; plan ekranını açan okur, açamayan okuyamaz (232 a); Planı kur aynı yerleri yazar', async () => {
    // Önceki testlerin canlı planı makine A'da durur. Başlangıcı geçmiş ama başlamamış iş motorda plana göre süren sayılıp yerinde kalır,
    // Planı kur ise kuyruğu şimdiden dizer: aradan dakika dönerse A'daki her iş bir dakika kayar. Karşılaştırılan işler boş makinededir.
    const { makineB } = durum();
    await gunduzde(async () => {
      const [a1, a2] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: makineB } }), yeniAdim({ kaynak: { tur: 'makine', id: makineB } })], 10, '2030-05-10');
      const surum = (await istek(c.kalite, 'GET', '/plan/surum')).json<{ planSurumu: number }>().planSurumu;
      const m = await tamam<MotorYerlesimiCevabi>(c.kalite, 'GET', '/plan/motor-yerlesimi');
      assert.equal((await istek(c.kalite, 'GET', '/plan/surum')).json<{ planSurumu: number }>().planSurumu, surum, 'okumak canlıyı değiştirmez');
      const satir = (id: number | undefined) => m.yerlesimler.find((y) => y.isEmriId === id)!;
      assert.equal(satir(a1).sabit, false);
      assert.ok(Date.parse(satir(a1).bitis) <= Date.parse(satir(a2).baslangic), 'rota sırası');
      assert.equal(typeof satir(a1).emirNo, 'string');
      assert.deepEqual(m.ekranYerlesimi[`${satir(a1).emirNo}|${String(satir(a1).opNo)}`], [{ makineId: satir(a1).kaynak.id, baslangic: satir(a1).baslangic }], 'ekran anahtarı canlı kuyruktaki gibi');
      // 1408: sayfa motor yerleşimini çizer ve "Planı kur"da onun sırasını gönderir; sunucu motoru aynı yerleri yazar.
      const p = await taslaktaOner(c.planlama, undefined, m);
      try {
        // Motor "şimdi"den sayar: iki çağrı arasındaki saniyeler dışında aynı yer ve kaynak.
        assert.deepEqual(m.yerlesimler.filter((y) => y.kaynak.tur === 'makine' && y.kaynak.id === makineB).map((y) => y.isEmriId).sort((x, y) => x - y), [a1!, a2!].sort((x, y) => x - y), 'karşılaştırılan işler boş makinede');
        for (const id of [a1, a2]) {
          assert.deepEqual(yer(p, id!).kaynak, satir(id).kaynak);
          assert.ok(Math.abs(Date.parse(yer(p, id!).baslangic) - Date.parse(satir(id).baslangic)) < 60_000, 'Planı kur motorun yerini yazar');
        }
      } finally {
        await tamam(c.planlama, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: p.taslak!.surum });
      }
      assert.deepEqual(m.uyarilar, [], 'kısıt kapalıyken uyarı yok');
      assert.deepEqual((await tamam<MotorUyarilariCevabi>(c.kalite, 'GET', '/plan/motor-uyarilari')).uyarilar, [], 'motorsuz okuma da aynı');
      // 307 a: kısıt açıkken personel verisi olan iş merkezi yoksa motor sınırlamaz; ekran bunu uyarıdan bilir.
      const q = await tamam<PlanCevabi>(c.planlama, 'POST', '/plan/ayar', { taslak: null, ayar: { ...p.ayar, personelKisiti: true } });
      try {
        const mk = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', `/plan/motor-yerlesimi?taslak=${String(q.taslak!.id)}`);
        assert.deepEqual(mk.uyarilar, q.personelYuku.length === 0 ? [PERSONEL_TANIMSIZ] : []);
        const mu = await tamam<MotorUyarilariCevabi>(c.planlama, 'GET', `/plan/motor-uyarilari?taslak=${String(q.taslak!.id)}`);
        assert.deepEqual(mu.uyarilar, mk.uyarilar, 'motorsuz okuma motorun uyarısını verir');
      } finally {
        await tamam(c.planlama, 'POST', `/plan/senaryolar/${q.taslak!.id}/vazgec`, { surum: q.taslak!.surum });
      }
      assert.equal((await istek(c.kalite, 'GET', '/plan/motor-yerlesimi?taslak=999999')).statusCode, 404);
      assert.equal((await istek(c.operator, 'GET', '/plan/motor-yerlesimi')).statusCode, 403, 'plan ekranını açamayan okuyamaz');
      assert.equal((await istek(c.kalite, 'GET', '/plan/motor-uyarilari?taslak=999999')).statusCode, 404);
      assert.equal((await istek(c.operator, 'GET', '/plan/motor-uyarilari')).statusCode, 403, 'plan ekranını açamayan uyarıyı da okuyamaz');
    });
  });

  test('6c: planın TL toplamını yalnız fiyatı gören görür (180); finansman oranı toplamı artırır; karşılaştırma her kuralın toplamını verir', async () => anSabit(async () => {
    const [b] = await isEmirleriAc([yeniAdim()], 10, '2030-04-10');
    await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 6c', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-603', 'onayli', $1, current_date, current_date + 30, 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      const malzeme = (await db.tek<{ malzeme_no: number }>('SELECT e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [b!]))!.malzeme_no;
      const satir = (await db.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 10, 240000) RETURNING id', [id, malzeme]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $2)', [satir, b]);
    });
    // Yönetici bütün işlemleri alır (fiyat-oku dahil); planlama fiyatı görmez.
    const p = await taslaktaOner(c.yonetici);
    const q = await taslaktaOner();
    try {
      assert.equal(q.gostergeler.maliyetTl, null, 'planlama fiyatı görmez');
      const once = p.gostergeler.maliyetTl;
      assert.equal(typeof once, 'number');
      assert.equal(p.gostergeler.bedeliBilinmeyenEmir, 0, 'TL satırın bedeli bilinir');
      assert.equal(q.gostergeler.bedeliBilinmeyenEmir, undefined, 'fiyatı görmeyene bilinmeyen sayısı da gitmez');
      // 1448 a: ayar satırındaki elle oran okunmaz; finansta TRY faizi yokken finansman bedele girmez (finanslı hâli plan-finansman testinde).
      await ortam!.sahip.tx((db) => db.sorgu('UPDATE plan_ayari SET finansman_orani_gun = 0.12'));
      assert.equal((await planOku(p.taslak!.id, c.yonetici)).gostergeler.maliyetTl, once, 'elle finansman oranı plana girmez');
    } finally {
      await tamam(c.yonetici, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: (await planOku(p.taslak!.id, c.yonetici)).taslak!.surum });
      await tamam(c.planlama, 'POST', `/plan/senaryolar/${q.taslak!.id}/vazgec`, { surum: q.taslak!.surum });
      await ortam!.sahip.tx((db) => db.sorgu('UPDATE plan_ayari SET finansman_orani_gun = NULL'));
    }
  }));

  test('284 a: gecikme cezası sipariş satırının termininden işler, emrin tesliminden değil', async () => {
    const gun = (fark: number) => tesisGunu(ileriAn(fark, 12));
    // Emrin teslimi ileride, satırın termini iki gün önce geçti: günlük %1 cezalı 2.400.000 TL'lik satır saatte 1.000 TL öder.
    const [b] = await isEmirleriAc([yeniAdim()], 10, gun(30));
    await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 284', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani, gecikme_ceza_orani)
        VALUES ('SS-2030-284', 'onayli', $1, current_date - 10, current_date + 30, 20, $2, $2, now(), 1) RETURNING id`, [firma, yoneticiId]))!.id;
      const malzeme = (await db.tek<{ malzeme_no: number }>('SELECT e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [b!]))!.malzeme_no;
      const satir = (await db.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, termin) VALUES ($1, 1, $2, 10, 240000, current_date - 2) RETURNING id', [id, malzeme]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $2)', [satir, b]);
    });
    const p = await taslaktaOner(c.yonetici);
    try {
      const cezali = p.gostergeler.maliyetTl!;
      assert.ok(cezali > 24_000, `geçen termin cezalı: ${String(cezali)}`);
      // 5146: rework emri siparişten ayrıca gelir almaz, cezası da işlemez; geciktiği saatin taban bedeli kendi adediyle sürer.
      await ortam!.sahip.tx((db) => db.sorgu("UPDATE uretim_emri SET emir_turu = 'rework' WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1)", [b]));
      const rework = (await planOku(p.taslak!.id, c.yonetici)).gostergeler.maliyetTl!;
      assert.ok(rework > 0 && rework < cezali - 24_000, `rework: ${String(rework)}, asıl: ${String(cezali)}`);
    } finally {
      await tamam(c.yonetici, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: p.taslak!.surum });
      // Geciken cezalı satır sonraki testlerin TL toplamına girmesin.
      await ortam!.sahip.tx((db) => db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = NULL WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1)', [b]));
    }
  });

  test('6c, 227 a: kâr riski Proje maliyet çözücülerinin katkı payıyla işler; malzeme katkıdan düşülür; çözücü kayıtsızken işlemez', async () => anSabit(async () => {
    // Termini geçmiş (284 a: ceza satırın termininden), cezasız 2.400.000 TL satır: gecikme saatinde taban 150 TL, katkı payı 2.400.000 − 400.000 ile kâr riski saatte 250 TL.
    const [g] = await isEmirleriAc([yeniAdim()], 10, '2020-01-10');
    await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 6c-k', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-604', 'onayli', $1, '2020-01-01', current_date + 30, 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      const malzeme = (await db.tek<{ malzeme_no: number }>('SELECT e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [g!]))!.malzeme_no;
      const satir = (await db.tek<{ id: number }>("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, termin) VALUES ($1, 1, $2, 10, 240000, '2020-01-10') RETURNING id", [id, malzeme]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $2)', [satir, g]);
    });
    malzemeMaliyetiCozucusu(null);
    const p = await taslaktaOner(c.yonetici);
    try {
      const once = p.gostergeler.maliyetTl!;
      const toplam = async () => (await planOku(p.taslak!.id, c.yonetici)).gostergeler.maliyetTl;
      tahminiMaliyetCozucusu(async (_db, idler) => new Map(idler.map((id) => [id, id === g ? 400000 : null])));
      assert.equal(await toplam(), once, 'malzeme çözücüsü kayıtsızken katkı bilinmez');
      malzemeMaliyetiCozucusu(async (_db, idler) => new Map(idler.map((id) => [id, 0])));
      const sonra = (await toplam())!;
      assert.ok(sonra > once, 'katkı payı bilinen geciken satırda kâr riski tabanı aşar');
      malzemeMaliyetiCozucusu(async (_db, idler) => new Map(idler.map((id) => [id, 2_000_000])));
      assert.equal(await toplam(), once, 'malzeme katkıdan düşülür: katkı sıfırsa kâr riski tabanı aşmaz');
      malzemeMaliyetiCozucusu(async (_db, idler) => new Map(idler.map((id) => [id, 0])));
      tahminiMaliyetCozucusu(async (_db, idler) => new Map(idler.map((id) => [id, null])));
      assert.equal(await toplam(), once, 'maliyeti bilinmeyen satırda kâr riski yok');
      assert.equal(await ortam!.sahip.tx((db) => karRiskiOraniGun(db)), 0.3, 'kâr riski oranı plan bedel ayarından');
    } finally {
      tahminiMaliyetCozucusu(isEmriTahminiMaliyetleri);
      malzemeMaliyetiCozucusu(uretimEmriMalzemeMaliyetleri);
      await tamam(c.yonetici, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: (await planOku(p.taslak!.id, c.yonetici)).taslak!.surum });
    }
  }));

  test('1379 a: katkı payı emrin bütün iş emrinin maliyetiyle; bitmiş adımın maliyeti de düşülür, yarı bitmiş emir kârlı görünmez', async () => anSabit(async () => {
    // Termini geçmiş, cezasız 2.400.000 TL satır; iki adımlı emrin ilk adımı bitmiş. Bitmiş adım 2.000.000, kalan 400.000 TL.
    // Eski hesap yalnız kalanı düşerdi: katkı 2.000.000, kâr riski tabanı aşar. Yeni hesapta katkı 0: yalnız taban işler.
    const [bitmis, kalan] = await isEmirleriAc([yeniAdim(), yeniAdim()], 10, '2020-01-10');
    await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 1379', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-1379', 'onayli', $1, '2020-01-01', current_date + 30, 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      const malzeme = (await db.tek<{ malzeme_no: number }>('SELECT e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [kalan!]))!.malzeme_no;
      const satir = (await db.tek<{ id: number }>("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, termin) VALUES ($1, 1, $2, 10, 240000, '2020-01-10') RETURNING id", [id, malzeme]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $2)', [satir, kalan]);
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '2 hours', bitis = now() - interval '1 hour', saglam_adet = 10 WHERE id = $1", [bitmis]);
    });
    const sorulan = new Set<number>();
    const maliyetler = (bitmisMaliyeti: number) => tahminiMaliyetCozucusu(async (_db, idler) => {
      for (const id of idler) sorulan.add(id);
      return new Map(idler.map((id) => [id, id === bitmis ? bitmisMaliyeti : id === kalan ? 400_000 : null]));
    });
    malzemeMaliyetiCozucusu(null);
    const p = await taslaktaOner(c.yonetici);
    try {
      const once = p.gostergeler.maliyetTl!;
      const toplam = async () => (await planOku(p.taslak!.id, c.yonetici)).gostergeler.maliyetTl;
      malzemeMaliyetiCozucusu(async (_db, idler) => new Map(idler.map((id) => [id, 0])));
      maliyetler(0);
      assert.ok((await toplam())! > once, 'bitmiş adımın maliyeti sıfırken katkı 2.000.000: kâr riski tabanı aşar (eski sayı)');
      assert.ok(sorulan.has(bitmis!) && sorulan.has(kalan!), 'bitmiş adımın maliyeti de sorulur');
      maliyetler(2_000_000);
      assert.equal(await toplam(), once, 'bitmiş adım düşülünce katkı 0: kâr riski tabanı aşmaz (yeni sayı)');
      tahminiMaliyetCozucusu(async (_db, idler) => new Map(idler.map((id) => [id, id === kalan ? 400_000 : null])));
      assert.equal(await toplam(), once, 'bitmiş adımın maliyeti bilinmezse katkı bilinmez: kâr riski yok');
    } finally {
      tahminiMaliyetCozucusu(isEmriTahminiMaliyetleri);
      malzemeMaliyetiCozucusu(uretimEmriMalzemeMaliyetleri);
      await tamam(c.yonetici, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: (await planOku(p.taslak!.id, c.yonetici)).taslak!.surum });
      await ortam!.sahip.tx((db) => db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = NULL WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1)', [kalan]));
    }
  }));

  test('225: aynı satıra bağlı emir satırın birim fiyatıyla kendi adedi kadar tutar taşır; satırın tamamı her emre yazılmaz', async () => anSabit(async () => {
    // Termini geçmiş (284 a), günde %1 cezalı satır; emir 10 adet. Satır 10 adetse emir tutarın tamamını, 20 adetse yarısını taşır.
    const [g] = await isEmirleriAc([yeniAdim()], 10, '2020-01-10');
    const satirId = await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 225', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani, gecikme_ceza_orani)
        VALUES ('SS-2030-605', 'onayli', $1, '2020-01-01', current_date + 30, 20, $2, $2, now(), 1) RETURNING id`, [firma, yoneticiId]))!.id;
      const malzeme = (await db.tek<{ malzeme_no: number }>('SELECT e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [g!]))!.malzeme_no;
      const satir = (await db.tek<{ id: number }>("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, termin) VALUES ($1, 1, $2, 10, 240000, '2020-01-10') RETURNING id", [id, malzeme]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $2)', [satir, g]);
      return satir;
    });
    const p = await taslaktaOner(c.yonetici);
    try {
      const tam = p.gostergeler.maliyetTl!;
      await ortam!.sahip.tx((db) => db.sorgu('UPDATE siparisler_siparis_satiri SET miktar = 20, birim_fiyat = 120000 WHERE id = $1', [satirId]));
      const yarim = (await planOku(p.taslak!.id, c.yonetici)).gostergeler.maliyetTl!;
      assert.ok(yarim < tam, 'aynı satır tutarında emrin payı yarıya iner, ceza da iner');
    } finally {
      await tamam(c.yonetici, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: (await planOku(p.taslak!.id, c.yonetici)).taslak!.surum });
    }
  }));

  test('4370 D2 (PM-36a, kart a 11.12): kalemi daha ileri emir doldurursa planlı emrin tutarı ve cezası düşer (gelir payı proje maliyetiyle aynı)', async () => anSabit(async () => {
    // Termini geçmiş, günde %1 cezalı satır 10 adet; planlı emir 10. Aynı satıra bitmiş emir 10 bağlanınca kalem ona gider, planlı emir fazladır.
    const [g] = await isEmirleriAc([yeniAdim()], 10, '2020-01-10');
    const [h] = await isEmirleriAc([yeniAdim()], 10, '2020-01-10');
    const [satirId, bitmis] = await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 4370D2', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani, gecikme_ceza_orani)
        VALUES ('SS-2030-4370', 'onayli', $1, '2020-01-01', current_date + 30, 20, $2, $2, now(), 1) RETURNING id`, [firma, yoneticiId]))!.id;
      const emir = async (isEmriId: number) => (await db.tek<{ id: number; malzeme_no: number }>('SELECT e.id, e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [isEmriId]))!;
      const [x, y] = [await emir(g!), await emir(h!)];
      const satir = (await db.tek<{ id: number }>("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, termin) VALUES ($1, 1, $2, 10, 240000, '2020-01-10') RETURNING id", [id, x.malzeme_no]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = $2', [satir, x.id]);
      // İkinci emir plan kurulmadan biter (plandan çıkar); satıra sonra bağlanır.
      await db.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now() - interval '2 hours', bitis = now() - interval '1 hour', saglam_adet = 10 WHERE id = $1", [y.id]);
      return [satir, y.id];
    });
    const p = await taslaktaOner(c.yonetici);
    try {
      const tam = p.gostergeler.maliyetTl!;
      await ortam!.sahip.tx(async (db) => {
        await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = $2', [satirId, bitmis]);
      });
      const dusuk = (await planOku(p.taslak!.id, c.yonetici)).gostergeler.maliyetTl!;
      assert.ok(dusuk < tam, `kalem bitmiş emre gidince planlı emrin cezası düşer: ${String(tam)} -> ${String(dusuk)}`);
    } finally {
      await tamam(c.yonetici, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: (await planOku(p.taslak!.id, c.yonetici)).taslak!.surum });
    }
  }));

  test('4370 D2 (Test bakışı): fiyatsız satırda kalemi bitmiş emir doldurunca planlı emrin gecikme tabanı ve öncelik ağırlıklı gecikmesi düşer (pay 0)', async () => anSabit(async () => {
    // Fiyatsız satır: tutar yok, bedel yalnız tabandır (35 b); taban ve ağırlıklı gecikme emrin gelir payıyla çarpılır.
    const [g] = await isEmirleriAc([yeniAdim()], 10, '2020-01-10');
    const [h] = await isEmirleriAc([yeniAdim()], 10, '2020-01-10');
    const [satirId, bitmis] = await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 4370D2b', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-4371', 'onayli', $1, '2020-01-01', current_date + 30, 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      const emir = async (isEmriId: number) => (await db.tek<{ id: number; malzeme_no: number }>('SELECT e.id, e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [isEmriId]))!;
      const [x, y] = [await emir(g!), await emir(h!)];
      const satir = (await db.tek<{ id: number }>("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, termin) VALUES ($1, 1, $2, 10, '2020-01-10') RETURNING id", [id, x.malzeme_no]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = $2', [satir, x.id]);
      await db.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now() - interval '2 hours', bitis = now() - interval '1 hour', saglam_adet = 10 WHERE id = $1", [y.id]);
      return [satir, y.id];
    });
    const p = await taslaktaOner(c.yonetici);
    try {
      const once = p.gostergeler;
      await ortam!.sahip.tx((db) => db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = $2', [satirId, bitmis]));
      const sonra = (await planOku(p.taslak!.id, c.yonetici)).gostergeler;
      assert.ok(sonra.maliyetTl! < once.maliyetTl!, `taban payla düşer: ${String(once.maliyetTl)} -> ${String(sonra.maliyetTl)}`);
      assert.ok(sonra.agirlikliGecikmeSaat! < once.agirlikliGecikmeSaat!, `ağırlıklı gecikme payla düşer: ${String(once.agirlikliGecikmeSaat)} -> ${String(sonra.agirlikliGecikmeSaat)}`);
    } finally {
      await tamam(c.yonetici, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: (await planOku(p.taslak!.id, c.yonetici)).taslak!.surum });
    }
  }));

  test('35 b: fiyatsız satırda geciken emrin tabanı satır adedindeki payıyla sayılır; emrin payı yarıya inince tabanı da yarıya iner', async () => anSabit(async () => {
    const [g] = await isEmirleriAc([yeniAdim()], 10, '2020-01-10');
    const satirId = await ortam!.sahip.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 35', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
      const id = (await db.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
        VALUES ('SS-2030-635', 'onayli', $1, '2020-01-01', current_date + 30, 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]))!.id;
      const malzeme = (await db.tek<{ malzeme_no: number }>('SELECT e.malzeme_no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [g!]))!.malzeme_no;
      const satir = (await db.tek<{ id: number }>("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, termin) VALUES ($1, 1, $2, 10, '2020-01-10') RETURNING id", [id, malzeme]))!.id;
      await db.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $2)', [satir, g]);
      return satir;
    });
    const p = await taslaktaOner(c.yonetici);
    try {
      // Planda önceki testlerin emirleri de var: bu emrin payı farkla ölçülür. Satır 10, 20, 40 adetken emrin payı 1, 1/2, 1/4.
      const oku = async (miktar: number) => {
        await ortam!.sahip.tx((db) => db.sorgu('UPDATE siparisler_siparis_satiri SET miktar = $2 WHERE id = $1', [satirId, miktar]));
        return (await planOku(p.taslak!.id, c.yonetici)).gostergeler.maliyetTl!;
      };
      const [tam, yarim, ceyrek] = [await oku(10), await oku(20), await oku(40)];
      assert.ok(tam - yarim > 0, `geciken emrin tabanı payla iner: ${String(tam)} -> ${String(yarim)}`);
      assert.ok(Math.abs((tam - yarim) - 2 * (yarim - ceyrek)) <= 2, `taban paya oranlı: ${String(tam)}, ${String(yarim)}, ${String(ceyrek)}`);
    } finally {
      await tamam(c.yonetici, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: (await planOku(p.taslak!.id, c.yonetici)).taslak!.surum });
    }
  }));

  test('210 a, denetim #21: bedel ayarını yalnız plan.bedel-ayari değiştirir (müdür); planlama değiştiremez; değerler sınırlıdır; çarpansız gövde çarpanları korur', async () => {
    const varsayilan = { tabanBedelSaat: 150, finansmanOraniGun: null, karRiskiOraniGun: 0.3, yuksekEsigi: 1.5, dusukEsigi: 0.6, yuksekCarpani: 2, normalCarpani: 1, dusukCarpani: 0.5 };
    const yeni = { tabanBedelSaat: 200, finansmanOraniGun: 0.14, karRiskiOraniGun: 0.25, yuksekEsigi: 1.8, dusukEsigi: 0.5 };
    // 1448 a: finansman oranı salt okunurdur: gövdede gelse de yazılmaz, okuma finansın oranını (bu şemada yok: null) verir.
    const okunan = { ...yeni, finansmanOraniGun: null };
    const carpanlar = { yuksekCarpani: 3, normalCarpani: 1.2, dusukCarpani: 0.4 };
    const taslak = null;
    assert.equal((await istek(c.planlama, 'POST', '/plan/bedel-ayari', { ...yeni, taslak })).statusCode, 403);
    assert.equal((await istek(c.mudur, 'POST', '/plan/bedel-ayari', { ...yeni, dusukEsigi: 1.2, taslak })).statusCode, 400);
    assert.equal((await istek(c.mudur, 'POST', '/plan/bedel-ayari', { ...yeni, tabanBedelSaat: 0, taslak })).statusCode, 400);
    assert.equal((await istek(c.mudur, 'POST', '/plan/bedel-ayari', { ...yeni, dusukCarpani: 0, taslak })).statusCode, 400);
    assert.equal((await istek(c.mudur, 'POST', '/plan/bedel-ayari', { ...yeni, yuksekCarpani: 6, taslak })).statusCode, 400);
    try {
      // 148 a: yazma taslağa gider; canlı onaya kadar değişmez, taslağın okuması yeni değeri verir. 955 b: sınıf çarpanı artık alan değildir.
      const t = await tamam<PlanCevabi>(c.mudur, 'POST', '/plan/bedel-ayari', { ...yeni, ...carpanlar, sinifACarpani: 2, taslak });
      assert.deepEqual(await tamam(c.mudur, 'GET', '/plan/bedel-ayari'), varsayilan, 'canlı onaya kadar değişmez');
      assert.deepEqual(await tamam(c.mudur, 'GET', `/plan/bedel-ayari?taslak=${t.taslak!.id}`), { ...okunan, ...carpanlar });
      await canliyaGecir(c.mudur, t);
      assert.deepEqual(await tamam(c.mudur, 'GET', '/plan/bedel-ayari'), { ...okunan, ...carpanlar });
      assert.equal((await ortam!.sahip.tek<{ f: string | null }>('SELECT finansman_orani_gun AS f FROM plan_ayari'))!.f, null, 'elle oran yazılmadı');
      await bedelYaz({ ...yeni, tabanBedelSaat: 250 });
      assert.deepEqual(await tamam(c.mudur, 'GET', '/plan/bedel-ayari'), { ...okunan, ...carpanlar, tabanBedelSaat: 250 },
        'çarpanları göstermeyen ekranın gövdesi çarpanları değiştirmez');
    } finally {
      await bedelYaz(varsayilan);
    }
    assert.deepEqual(await tamam(c.mudur, 'GET', '/plan/bedel-ayari'), varsayilan);
  });
});
