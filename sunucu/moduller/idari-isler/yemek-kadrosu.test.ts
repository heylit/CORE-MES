import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yemekGunu } from './servis.ts';

// IDR-18: yemek kadrosu Vardiya ve İK'nın gerçek kayıtlarından. 2099-10-05 pazartesi, 2099-10-11 pazardır; veriler uydurmadır.
const [PAZARTESI, SALI, CARSAMBA, CUMARTESI, PAZAR] = ['2099-10-05', '2099-10-06', '2099-10-07', '2099-10-10', '2099-10-11'];

describe('idari-isler yemek kadrosu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let sayac = 0;
  let merkez = 0;
  let istasyon = 0;
  let yazan = 0;
  const k = { atanan: 0, yetkin: 0, ofis: 0, ofisMuhasebe: 0, kayitsiz: 0 };
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const kisi = () => tek('INSERT INTO kisi (ad) VALUES ($1) RETURNING id', [`Deneme yemek ${(sayac += 1)}`]);
  const personel = (kisiId: number) => o().sahip.sorgu(
    `INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, is_merkezi_id, olusturan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, 'Ad', 'Deneme', $2, $3, $4, $4)`, [`dnm_ymk_${(sayac += 1)}`, kisiId, merkez, yazan]);
  const devam = (kisiId: number, tarih: string, tur: string) => o().sahip.sorgu(
    `INSERT INTO ik_devam (kimlik, personel_no, tarih, tur, saat, onay, olusturan_kisi_id, guncelleyen_kisi_id)
     SELECT $1, no, $2::date, $3, 7.5, 'Onaylandı', $5, $5 FROM ik_personel WHERE kisi_id = $4`, [`dnm_dvm_${(sayac += 1)}`, tarih, tur, kisiId, yazan]);
  const aksam = async (tarih: string) => (await yemekGunu(o().vt, tarih)).aksamYemegi;
  const mesaiPlani = async (tarih: string, bas: string, bit: string, kisiler: number[]) => {
    const plan = await tek(
      `INSERT INTO vardiya_fazla_mesai (tarih, baslangic, bitis, kapsam, is_merkezi_id, yazan_id)
       VALUES ($1::date, $2, $3, 'is-merkezi', $4, $5) RETURNING id`, [tarih, bas, bit, merkez, yazan]);
    for (const id of kisiler) await o().sahip.sorgu('INSERT INTO vardiya_fazla_mesai_kisi (fazla_mesai_id, kisi_id) VALUES ($1, $2)', [plan, id]);
  };
  const say = async (tarih: string) => {
    const { kadro, izinli, fazlaMesai } = await yemekGunu(o().vt, tarih);
    return { kadro, izinli, fazlaMesai };
  };

  before(async () => {
    ortam = await testVeritabaniKur('idari_isler_yemek_kadrosu');
    yazan = await kisi();
    merkez = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('YMK1', 'Deneme merkez') RETURNING id");
    istasyon = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('YMI1', 'Deneme istasyon', $1) RETURNING id", [merkez]);
    const vardiya = await tek("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('YM gunduz', '08:00', '16:00') RETURNING id");
    // Atölye pazartesi ve cumartesi çalışır: ofisin gününden ayrı düştüğü günler sınanır.
    for (const gun of [1, 6]) await o().sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) VALUES ($1, $2, $3)', [merkez, gun, vardiya]);
    for (const ad of Object.keys(k) as (keyof typeof k)[]) k[ad] = await kisi();
    await o().sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2000-01-01', 100)", [istasyon, k.atanan]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [k.yetkin, istasyon]);
    for (const id of [k.atanan, k.yetkin, k.ofis, k.ofisMuhasebe]) await personel(id);
  });
  after(async () => { await ortam?.kaldir(); });

  test('IDR-18 ofis: iş merkezi olmayan personel kendi iş gününde kadrodadır; İK kaydı olmayan hesap sayılmaz', async () => {
    assert.deepEqual(await say(PAZARTESI), { kadro: 4, izinli: 0, fazlaMesai: 0 }, 'atölye ve ofis birlikte');
    assert.deepEqual(await say(SALI), { kadro: 2, izinli: 0, fazlaMesai: 0 }, 'atölye kapalı, ofis açık');
    assert.deepEqual(await say(CUMARTESI), { kadro: 2, izinli: 0, fazlaMesai: 0 }, 'ofis kapalı, atölye açık');
    assert.deepEqual(await say(PAZAR), { kadro: 0, izinli: 0, fazlaMesai: 0 });
  });

  test('IDR-18 izin: izinli ofis çalışanı kadrodan düşülür', async () => {
    await o().sahip.sorgu(
      `INSERT INTO ik_izin (kimlik, personel_no, tur, baslangic, bitis, gun, durum, olusturan_kisi_id, guncelleyen_kisi_id)
       SELECT 'dnm_ymk_izin', no, 'Yıllık izin', $2::date, $2::date, 1, 'Onaylandı', $3, $3 FROM ik_personel WHERE kisi_id = $1`, [k.ofisMuhasebe, SALI, yazan]);
    assert.deepEqual(await say(SALI), { kadro: 2, izinli: 1, fazlaMesai: 0 });
  });

  test('IDR-18 pazar çalışması hem Vardiya planında hem İK kaydında olan kişi bir kez sayılır; yalnız İK kaydı olan da sayılır', async () => {
    await mesaiPlani(PAZAR, '08:00', '16:00', [k.atanan]);
    await devam(k.atanan, PAZAR, 'Hafta tatili çalışması');
    assert.deepEqual(await say(PAZAR), { kadro: 1, izinli: 0, fazlaMesai: 0 });
    await devam(k.ofis, PAZAR, 'Hafta tatili çalışması');
    assert.deepEqual(await say(PAZAR), { kadro: 1, izinli: 0, fazlaMesai: 1 });
    assert.equal(await aksam(PAZAR), 0, 'yalnız mesai için gelen öğle sayısındadır');
  });

  test('IDR-18 iş gününde fazla mesaiye kalan öğlede bir kez, akşamda ayrıca sayılır; İK kaydı ve Vardiya planı aynı kişiyi iki kez yazmaz', async () => {
    assert.equal(await aksam(PAZARTESI), 0);
    await devam(k.ofis, PAZARTESI, 'Fazla mesai');
    assert.deepEqual(await say(PAZARTESI), { kadro: 4, izinli: 0, fazlaMesai: 0 });
    assert.equal(await aksam(PAZARTESI), 1, 'İK kaydından');
    await mesaiPlani(PAZARTESI, '16:00', '19:00', [k.atanan]);
    assert.deepEqual(await say(PAZARTESI), { kadro: 4, izinli: 0, fazlaMesai: 0 });
    assert.equal(await aksam(PAZARTESI), 2, 'Vardiya planından');
    await devam(k.atanan, PAZARTESI, 'Fazla mesai');
    assert.equal(await aksam(PAZARTESI), 2);
  });

  test('IDR-18 düzeni girilmemiş iş merkezindeki personel ofis gibi sayılır (VR-32); kapalı günde kimse sayılmaz', async () => {
    const bosMerkez = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('YMK2', 'Deneme düzensiz merkez') RETURNING id");
    const bosIstasyon = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('YMI2', 'Deneme düzensiz istasyon', $1) RETURNING id", [bosMerkez]);
    const oncekiCarsamba = (await say(CARSAMBA)).kadro;
    const duzensiz = await kisi();
    await o().sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2000-01-01', 100)", [bosIstasyon, duzensiz]);
    await personel(duzensiz);
    assert.equal((await say(CARSAMBA)).kadro, oncekiCarsamba + 1);
    assert.equal((await say(PAZAR)).kadro, 1, 'pazar iş günü değildir');
    await o().sahip.sorgu("INSERT INTO vardiya_takvim_gunu (tarih, tur, ad) VALUES ($1::date, 'kapali', 'Deneme kapalı')", [CARSAMBA]);
    assert.equal((await say(CARSAMBA)).kadro, 0, 'tesis kapalı');
  });

  test('IDR-18 iş merkezi bütün gün planlı duruştaysa vardiyalı kişi iş gününden sayılmaz, ofis sayılır', async () => {
    await o().sahip.sorgu(
      `INSERT INTO vardiya_planli_durus (baslik, kapsam, is_merkezi_id, baslangic, bitis, yazan_id)
       VALUES ('Deneme duruş', 'is-merkezi', $1, '2099-10-12 00:00+03', '2099-10-13 00:00+03', $2)`, [merkez, yazan]);
    assert.equal((await say('2099-10-12')).kadro, 3, 'iki ofis ve düzensiz merkezdeki kişi');
  });

  describe('4956 hesabı bağlı olmayan personel', () => {
    const hesapsiz = (ad: string, ek: { iseGiris?: string; cikis?: string; departman?: number } = {}) => tek(
      `INSERT INTO ik_personel (kimlik, ad, soyad, is_merkezi_id, ise_giris, cikis_tarihi, departman_no, olusturan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'Hesapsız', $3, $4::date, $5::date, $6, $7, $7) RETURNING no AS id`, [`dnm_ymk_${(sayac += 1)}`, ad, merkez, ek.iseGiris ?? null, ek.cikis ?? null, ek.departman ?? null, yazan]);
    const ark = async (tarih: string, once: { kadro: number; izinli: number; fazlaMesai: number }) => {
      const s = await say(tarih);
      return { kadro: s.kadro - once.kadro, izinli: s.izinli - once.izinli, fazlaMesai: s.fazlaMesai - once.fazlaMesai };
    };
    const [SALI2, CUMARTESI2, PAZAR2] = ['2099-10-20', '2099-10-24', '2099-10-25'];

    test('iş gününde kadroda, izinliyken izinlide, pazar çalışması kaydıyla fazla mesaide sayılır; işe başlamamış ve ayrılmış sayılmaz', async () => {
      const once = { sali: await say(SALI2), cumartesi: await say(CUMARTESI2), pazar: await say(PAZAR2) };
      const no = await hesapsiz('Deneme Bir', { iseGiris: SALI2 });
      await hesapsiz('Deneme Yeni', { iseGiris: '2099-10-21' });
      await hesapsiz('Deneme Ayrılan', { cikis: '2099-10-19' });
      assert.deepEqual(await ark(SALI2, once.sali), { kadro: 1, izinli: 0, fazlaMesai: 0 });
      await o().sahip.sorgu(
        `INSERT INTO ik_devam (kimlik, personel_no, tarih, tur, saat, onay, olusturan_kisi_id, guncelleyen_kisi_id)
         SELECT 'dnm_hsz_' || t, $1, t::date, CASE WHEN t = $2 THEN 'Fazla mesai' ELSE 'Hafta tatili çalışması' END, 2, 'Beklemede', $4, $4 FROM unnest(ARRAY[$2::text, $3::text]) t`, [no, SALI2, PAZAR2, yazan]);
      assert.deepEqual(await ark(SALI2, once.sali), { kadro: 1, izinli: 0, fazlaMesai: 0 }, 'iş günü mesaisi öğleye ikinci yemek yazmaz');
      assert.equal(await aksam(SALI2), 1);
      assert.deepEqual(await ark(PAZAR2, once.pazar), { kadro: 0, izinli: 0, fazlaMesai: 1 });
      await o().sahip.sorgu(
        `INSERT INTO ik_devam (kimlik, personel_no, tarih, tur, saat, onay, olusturan_kisi_id, guncelleyen_kisi_id)
         VALUES ('dnm_hsz_gec', $1, $2::date, 'Geç kalma', 1, 'Onaylandı', $3, $3)`, [no, CUMARTESI2, yazan]);
      assert.deepEqual(await ark(CUMARTESI2, once.cumartesi), { kadro: 0, izinli: 0, fazlaMesai: 0 }, 'çalışma olmayan kayıt yemek yazmaz');
      await o().sahip.sorgu(
        `INSERT INTO ik_izin (kimlik, personel_no, tur, baslangic, bitis, gun, durum, iptal, olusturan_kisi_id, guncelleyen_kisi_id)
         VALUES ('dnm_hsz_bekleyen', $1, 'Yıllık izin', $2::date, $2::date, 1, 'Beklemede', false, $3, $3),
                ('dnm_hsz_iptal', $1, 'Yıllık izin', $2::date, $2::date, 1, 'Onaylandı', true, $3, $3)`, [no, SALI2, yazan]);
      assert.deepEqual(await ark(SALI2, once.sali), { kadro: 1, izinli: 0, fazlaMesai: 0 }, 'bekleyen ve iptal izin yemeği düşürmez');
      await o().sahip.sorgu(
        `INSERT INTO ik_izin (kimlik, personel_no, tur, baslangic, bitis, gun, durum, olusturan_kisi_id, guncelleyen_kisi_id)
         VALUES ('dnm_hsz_izin', $1, 'Yıllık izin', $2::date, $2::date, 1, 'Onaylandı', $3, $3)`, [no, SALI2, yazan]);
      assert.deepEqual(await ark(SALI2, once.sali), { kadro: 1, izinli: 1, fazlaMesai: 0 });
      assert.equal(await aksam(SALI2), 0, 'izinli kişi akşama kalmaz');
    });

    test('İK kartı hesabına bağlanmamış istasyon çalışanı bir kez sayılır, karttaki izni düşülür', async () => {
      const PAZARTESI2 = '2099-10-19';
      const bagsiz = await kisi();
      await o().sahip.sorgu("UPDATE kisi SET ad = 'Deneme Bağsız Hesapsız' WHERE id = $1", [bagsiz]);
      await o().sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2000-01-01', 100)", [istasyon, bagsiz]);
      const once = await say(PAZARTESI2);
      const onceSali = await say(SALI2);
      const no = await hesapsiz('Deneme Bağsız');
      assert.deepEqual(await ark(PAZARTESI2, once), { kadro: 0, izinli: 0, fazlaMesai: 0 });
      assert.deepEqual(await ark(SALI2, onceSali), { kadro: 0, izinli: 0, fazlaMesai: 0 }, 'atölyesi kapalıyken bağlı kişi gibi sayılmaz');
      await o().sahip.sorgu(
        `INSERT INTO ik_izin (kimlik, personel_no, tur, baslangic, bitis, gun, durum, olusturan_kisi_id, guncelleyen_kisi_id)
         VALUES ('dnm_hsz_izin2', $1, 'Yıllık izin', $2::date, $2::date, 1, 'Onaylandı', $3, $3)`, [no, PAZARTESI2, yazan]);
      assert.deepEqual(await ark(PAZARTESI2, once), { kadro: 0, izinli: 1, fazlaMesai: 0 });
    });

    test('departmanının varsayılan vardiyası varsa günü ondan gelir', async () => {
      const once = { sali: await say(SALI2), cumartesi: await say(CUMARTESI2) };
      const departman = await tek("INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('dnm_ymk_dep', 'Deneme departman', $1, $1) RETURNING no AS id", [yazan]);
      const vardiya = await tek("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('YM cumartesi', '09:00', '13:00') RETURNING id");
      await o().sahip.sorgu('INSERT INTO vardiya_gunu (vardiya_id, gun) VALUES ($1, 6)', [vardiya]);
      await o().sahip.sorgu('INSERT INTO vardiya_departman (departman_no, vardiya_id) VALUES ($1, $2)', [departman, vardiya]);
      await hesapsiz('Deneme Depo', { departman });
      assert.deepEqual(await ark(SALI2, once.sali), { kadro: 0, izinli: 0, fazlaMesai: 0 });
      assert.deepEqual(await ark(CUMARTESI2, once.cumartesi), { kadro: 1, izinli: 0, fazlaMesai: 0 });
      const eslenen = await kisi();
      await o().sahip.sorgu("UPDATE kisi SET ad = 'Deneme Ofisçi Hesapsız' WHERE id = $1", [eslenen]);
      await hesapsiz('Deneme Ofisçi', { departman });
      assert.deepEqual(await ark(SALI2, once.sali), { kadro: 0, izinli: 0, fazlaMesai: 0 }, 'adından bulunan kişide de kartın departmanı geçer');
      assert.deepEqual(await ark(CUMARTESI2, once.cumartesi), { kadro: 2, izinli: 0, fazlaMesai: 0 });
    });
  });
});
