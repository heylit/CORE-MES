import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { IKINCI_MENULER, SAYFALAR, kokIslemleri, maddeGorunurMu, sayfaGorunurMu } from '#paylasilan/sayfalar.ts';
import type { ImzaRevizyonlariCevabi, ImzaYetkileriCevabi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
const KISIT = '23514';
const TEKIL = '23505';

// 4674 D1: tablolar, yayımlanan revizyonun değişmezliği ve kimin neyi gördüğü. Veriler uydurmadır (ORN-).
describe('imza yetkileri (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = { id: 0, cerez: '' };
  let kalite = { id: 0, cerez: '' };
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const sayi = async (sql: string, degerler: unknown[] = []): Promise<number> => Number((await vt().tek<{ n: string }>(sql, degerler))?.n);

  async function kisiAc(kullaniciAdi: string, rolKodu: string): Promise<{ id: number; cerez: string }> {
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== 'yonetici') {
        const rol = async (kod: string): Promise<number> => (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
        await rolAta(db, yonetici.id, yeni, await rol(rolKodu));
        await rolAl(db, yonetici.id, yeni, await rol('yonetici'));
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' };
  }
  const oku = async <T>(cerez: string, yol: string): Promise<T> => {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  };

  const taslakAc = async (no: number): Promise<number> => (await vt().tek<{ id: number }>(
    `INSERT INTO imza_yetkisi_revizyonu (no, belge_no, kurallar, olusturan_kisi_id) VALUES ($1, 'ORN-BLG-1', ARRAY['ORN kural'], $2) RETURNING id`,
    [no, yonetici.id],
  ))!.id;
  const isEkle = async (revizyon: number, ad: string, ek: { bolum?: string; olcu?: string; esik?: string | null; tur?: string } = {}): Promise<number> => (await vt().tek<{ id: number }>(
    `INSERT INTO imza_yetkisi_isi (revizyon_id, sira, bolum, ad, olcu, tur, cift_imza_esigi) VALUES ($1, 1, $2, $3, $4, $5, $6) RETURNING id`,
    [revizyon, ek.bolum ?? 'ORN bölüm', ad, ek.olcu ?? 'tl', ek.tur ?? 'standart', ek.esik ?? null],
  ))!.id;
  const hucreEkle = (isId: number, rol: string, eylem: string, ek: { sinir?: string; vekil?: string; vekilSiniri?: string; metin?: string; birlikte?: boolean } = {}) => vt().sorgu(
    `INSERT INTO imza_yetkisi_hucresi (is_id, rol, eylem, ust_sinir, vekil, vekil_siniri, metin, birlikte) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [isId, rol, eylem, ek.sinir ?? null, ek.vekil ?? null, ek.vekilSiniri ?? null, ek.metin ?? null, ek.birlikte ?? false],
  );
  const yayimla = (revizyon: number, karar: string | null, yururluk: string | null) => vt().sorgu(
    `UPDATE imza_yetkisi_revizyonu SET durum = 'yayinda', kurul_karar_no = $2, yururluk = $3, yayimlayan_kisi_id = $4, yayim_zamani = now() WHERE id = $1`,
    [revizyon, karar, yururluk, yonetici.id],
  );
  const red = (is: Promise<unknown>, kod: string, kisit?: string) => assert.rejects(is, (h: { code?: string; constraint?: string }) => {
    assert.equal(h.code, kod);
    if (kisit !== undefined) assert.equal(h.constraint, kisit);
    return true;
  });

  before(async () => {
    ortam = await testVeritabaniKur('imzayetkileri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yonetici = await kisiAc('imza-yonetici', 'yonetici');
    kalite = await kisiAc('imza-kalite', 'kalite');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('T7: oturumsuz 401, sayfa işlemi olmayan 403; işlemi olan her iki okuma ucunu geçer. T5: revizyon yokken yürürlükteki null', async () => {
    for (const yol of ['/imza-yetkileri', '/imza-yetkileri/revizyonlar']) {
      assert.equal((await app.inject({ method: 'GET', url: `/api${yol}` })).statusCode, 401);
      await vt().sorgu(`INSERT INTO kisi_islem_kisiti (kisi_id, islem, alan_id) VALUES ($1, 'sayfa.imza-yetkileri', $2)`, [kalite.id, yonetici.id]);
      const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: kalite.cerez } });
      assert.equal(c.statusCode, 403, c.body);
      await vt().sorgu('DELETE FROM kisi_islem_kisiti WHERE kisi_id = $1', [kalite.id]);
    }
    assert.deepEqual(await oku(kalite.cerez, '/imza-yetkileri'), { yururlukte: null });
    assert.deepEqual(await oku(kalite.cerez, '/imza-yetkileri/revizyonlar'), { revizyonlar: [] });
    assert.deepEqual(await oku(yonetici.cerez, '/imza-yetkileri'), { yururlukte: null, duzenleme: { taslak: null, bekleyen: null } });
  });

  test('T7: her rol Onaylar ve Vekaletler\'i görür; onay sayfası olmayan dokuz rolde yalnız "İmza yetkileri" maddesi vardır, on dört rolün maddeleri azalmaz', async () => {
    const roller = await vt().sorgu<{ kod: string; islemler: string[] }>(
      'SELECT r.kod, array_agg(ri.islem) AS islemler FROM rol r JOIN rol_islemi ri ON ri.rol_id = r.id WHERE NOT r.yonetici GROUP BY r.id ORDER BY r.kod',
    );
    const sayfa = SAYFALAR.find((s) => s.yol === '/onaylar')!;
    const maddeler = IKINCI_MENULER.find((m) => m.kok === '/onaylar')!.gruplar.flatMap((g) => g.maddeler);
    const gorunen = (islemler: string[]) => maddeler.filter((m) => maddeGorunurMu(m, kokIslemleri(sayfa, islemler))).map((m) => m.anahtar).join(' ');
    assert.deepEqual(roller.filter((r) => !sayfaGorunurMu(sayfa, r.islemler)), []);
    const onaysiz = roller.filter((r) => !r.islemler.includes('sayfa.onaylar'));
    assert.deepEqual([onaysiz.length, roller.length], [9, 23]);
    for (const r of roller) assert.equal(gorunen(r.islemler), onaysiz.includes(r) ? 'imza-yetkileri' : 'bekleyen gecmis vekaletler imza-yetkileri', r.kod);
  });

  test('T2: kısıtlar. Karar no yürürlük ister, tek taslak olur, sınır ve vekil yalnız onaylayanda, rol ve iş adı tekil', async () => {
    const t = await taslakAc(0);
    try {
      await red(vt().sorgu(`UPDATE imza_yetkisi_revizyonu SET kurul_karar_no = 'ORN-KRR-0' WHERE id = $1`, [t]), KISIT, 'imza_yetkisi_revizyonu_karar_yururluk');
      await red(vt().sorgu(`UPDATE imza_yetkisi_revizyonu SET durum = 'yayinda' WHERE id = $1`, [t]), KISIT, 'imza_yetkisi_revizyonu_yayim_butun');
      await red(taslakAc(1), TEKIL, 'imza_yetkisi_revizyonu_tek_taslak');
      const i = await isEkle(t, 'ORN Iş İzni', { esik: '100.00' });
      for (const ayni of [' orn ıŞ izni ', 'ORN İŞ İZNİ']) await red(isEkle(t, ayni), TEKIL, 'imza_yetkisi_isi_ad_tekil');
      await isEkle(t, 'ORN Iş İzni', { bolum: 'ORN başka bölüm' });
      await red(isEkle(t, 'ORN tutarsız', { olcu: 'yok', esik: '10' }), KISIT, 'imza_yetkisi_isi_esik');
      await red(isEkle(t, 'ORN sıfır eşik', { esik: '0' }), KISIT, 'imza_yetkisi_isi_esik');

      await hucreEkle(i, 'birim-muduru', 'onaylar', { sinir: '50.01', vekil: 'birim-sefi', vekilSiniri: '10' });
      await red(hucreEkle(i, 'birim-muduru', 'gorus'), TEKIL, 'imza_yetkisi_hucresi_rol_tekil');
      for (const sinir of ['0', '-1']) await red(hucreEkle(i, 'genel-mudur', 'onaylar', { sinir }), KISIT, 'imza_yetkisi_hucresi_sinir');
      for (const eylem of ['hazirlar', 'gorus', 'birinci-imza']) await red(hucreEkle(i, 'genel-mudur', eylem, { sinir: '5' }), KISIT, 'imza_yetkisi_hucresi_sinir');
      for (const eylem of ['hazirlar', 'gorus']) await red(hucreEkle(i, 'genel-mudur', eylem, { vekil: 'yok' }), KISIT, 'imza_yetkisi_hucresi_vekil');
      await red(hucreEkle(i, 'genel-mudur', 'onaylar', { vekilSiniri: '5' }), KISIT, 'imza_yetkisi_hucresi_vekil_siniri');
      await red(hucreEkle(i, 'genel-mudur', 'onaylar', { vekil: 'yok', vekilSiniri: '5' }), KISIT, 'imza_yetkisi_hucresi_vekil_siniri');
      await red(hucreEkle(i, 'genel-mudur', 'metin'), KISIT, 'imza_yetkisi_hucresi_metin');
      await red(hucreEkle(i, 'genel-mudur', 'onaylar', { birlikte: true }), KISIT, 'imza_yetkisi_hucresi_birlikte');
      await red(hucreEkle(i, 'ORN-rol', 'onaylar'), KISIT);
      // Birinci imza vekil taşır, sınır taşımaz.
      await hucreEkle(i, 'finans-muduru', 'birinci-imza', { vekil: 'muhasebe-muduru' });
      await hucreEkle(i, 'genel-mudur', 'metin', { metin: 'ORN metin', birlikte: true });
    } finally {
      await vt().sorgu('DELETE FROM imza_yetkisi_revizyonu WHERE id = $1', [t]);
    }
  });

  test('T3 ve T4: yayımlanan revizyonun kendisi, işi ve hücresi değişmez, silinmez, boşaltılmaz; taslak silinince satırları gider, yayındaki kalır', async () => {
    const y = await taslakAc(0);
    const isY = await isEkle(y, 'ORN yayındaki iş');
    await hucreEkle(isY, 'genel-mudur', 'onaylar');
    await yayimla(y, 'ORN-KRR-0', '2020-01-01');
    const t = await taslakAc(1);
    const isT = await isEkle(t, 'ORN taslak işi');
    await hucreEkle(isT, 'genel-mudur', 'onaylar');

    await red(isEkle(y, 'ORN sonradan'), KISIT);
    await red(vt().sorgu(`UPDATE imza_yetkisi_isi SET ad = 'ORN başka' WHERE id = $1`, [isY]), KISIT);
    await red(vt().sorgu('DELETE FROM imza_yetkisi_isi WHERE id = $1', [isY]), KISIT);
    await red(hucreEkle(isY, 'birim-sefi', 'hazirlar'), KISIT);
    await red(vt().sorgu(`UPDATE imza_yetkisi_hucresi SET ust_sinir = 5 WHERE is_id = $1`, [isY]), KISIT);
    await red(vt().sorgu('DELETE FROM imza_yetkisi_hucresi WHERE is_id = $1', [isY]), KISIT);
    // Satır taşıyarak da girilmez, çıkılmaz.
    await red(vt().sorgu('UPDATE imza_yetkisi_isi SET revizyon_id = $2 WHERE id = $1', [isT, y]), KISIT);
    await red(vt().sorgu('UPDATE imza_yetkisi_isi SET revizyon_id = $2 WHERE id = $1', [isY, t]), KISIT);
    await red(vt().sorgu(`UPDATE imza_yetkisi_hucresi SET is_id = $2, rol = 'birim-sefi' WHERE is_id = $1`, [isT, isY]), KISIT);
    await red(vt().sorgu(`UPDATE imza_yetkisi_revizyonu SET durum = 'taslak', yayimlayan_kisi_id = NULL, yayim_zamani = NULL WHERE id = $1`, [y]), KISIT);
    await red(vt().sorgu(`UPDATE imza_yetkisi_revizyonu SET kurul_karar_no = 'ORN-KRR-9' WHERE id = $1`, [y]), KISIT);
    await red(vt().sorgu('DELETE FROM imza_yetkisi_revizyonu WHERE id = $1', [y]), KISIT);
    for (const tablo of ['revizyonu', 'isi', 'hucresi']) await assert.rejects(ortam!.sahip.sorgu(`TRUNCATE imza_yetkisi_${tablo} CASCADE`), /yalnız ekleme/, tablo);

    await vt().sorgu('DELETE FROM imza_yetkisi_revizyonu WHERE id = $1', [t]);
    assert.equal(await sayi('SELECT count(*) AS n FROM imza_yetkisi_isi WHERE id = $1', [isT]), 0);
    assert.equal(await sayi('SELECT count(*) AS n FROM imza_yetkisi_hucresi WHERE is_id = $1', [isT]), 0);
    assert.equal(await sayi('SELECT count(*) AS n FROM imza_yetkisi_hucresi WHERE is_id = $1', [isY]), 1);
  });

  // Yukarıdaki test 0 no'lu, karar no'lu ve günü geçmiş revizyonu yayında bıraktı; yayındaki silinemez.
  test('T5 ve T6: düzenlemeyen yalnız karar no\'lu ve günü gelmiş en yeni revizyonu görür, taslağın izi yok; düzenleyen bekleyeni ve taslağı da görür', async () => {
    const bir = await taslakAc(1);
    const is = await isEkle(bir, 'ORN sınırlı iş', { esik: '100' });
    await hucreEkle(is, 'genel-mudur', 'onaylar');
    await hucreEkle(is, 'birim-sefi', 'onaylar', { sinir: '1500.5', vekil: 'diger-sef' });
    await yayimla(bir, 'ORN-KRR-1', '2020-02-01');
    await yayimla(await taslakAc(2), 'ORN-KRR-2', '2999-01-01');
    await yayimla(await taslakAc(3), null, null);
    await taslakAc(4);

    const c = await oku<ImzaYetkileriCevabi>(kalite.cerez, '/imza-yetkileri');
    assert.deepEqual(Object.keys(c), ['yururlukte']);
    assert.equal(c.yururlukte?.no, 1);
    assert.deepEqual(c.yururlukte?.kurallar, ['ORN kural']);
    // Tutarlar metin ve iki basamaklı; hücreler kademe sırasında; boş sınır null.
    assert.equal(c.yururlukte?.isler[0]?.ciftImzaEsigi, '100.00');
    assert.deepEqual(c.yururlukte?.isler[0]?.hucreler.map((h) => [h.rol, h.ustSinir, h.vekil]), [['birim-sefi', '1500.50', 'diger-sef'], ['genel-mudur', null, null]]);

    const d = await oku<ImzaYetkileriCevabi>(yonetici.cerez, '/imza-yetkileri');
    assert.deepEqual([d.yururlukte?.no, d.duzenleme?.bekleyen?.no, d.duzenleme?.taslak?.no], [1, 3, 4]);

    const nolar = async (cerez: string) => (await oku<ImzaRevizyonlariCevabi>(cerez, '/imza-yetkileri/revizyonlar')).revizyonlar.map((r) => r.no);
    assert.deepEqual(await nolar(kalite.cerez), [2, 1, 0]);
    assert.deepEqual(await nolar(yonetici.cerez), [4, 3, 2, 1, 0]);
  });

  test('K1: sayfayı yalnız imza yetkileriyle gören rolde onay uçları bugünkü gibidir: kendi görevleri boş gelir, vekaletler 403', async () => {
    const depo = await kisiAc('imza-depo', 'depo');
    assert.equal((await app.inject({ method: 'GET', url: '/api/imza-yetkileri', headers: { cookie: depo.cerez } })).statusCode, 200);
    const onaylar = await oku<{ kayitlar: unknown[] }>(depo.cerez, '/bildirimler/onaylar?durum=bekleyen');
    assert.deepEqual(onaylar.kayitlar, []);
    await oku(depo.cerez, '/bildirimler/onaylar/sayac');
    assert.equal((await app.inject({ method: 'GET', url: '/api/kisiler/vekaletler', headers: { cookie: depo.cerez } })).statusCode, 403);
  });
});
