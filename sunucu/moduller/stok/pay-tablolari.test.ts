import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { payTemizliginiDurdur } from '#cekirdek/test-pay.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import * as sorgular from './sorgular.ts';
import { payTutarsizliklari } from './sorgular/pay/sorgular.ts';

type Satir = { konumId: number; partiId?: number | null; statuId: number | null; kaliteDurumu: string; uretimEmriId: number | null; miktar: string };

// 5247 T11: dört tablonun yetkisi, açılışın şartları ve tetikler. Veriler uydurmadır.
describe('parçanın sahibi: tablolar ve tetikler (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yonetici = 0, kart = 0, statu = 0, sonraki = 0, konum = 0, ikinci = 0, a = 0, b = 0, sira = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    return ortam;
  };
  const kod = async (is: Promise<unknown>): Promise<string> => {
    try { await is; return 'geçti'; } catch (h) { const x = h as { code?: string; constraint?: string }; return x.code === '42501' ? 'yetki yok' : x.constraint ?? x.code ?? String(h); }
  };
  const uyg = (sql: string, p: readonly unknown[] = []): Promise<unknown[]> => o().vt.tx((db) => db.sorgu(sql, p));
  const ekle = async (sql: string, p: readonly unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const yeniKart = async (): Promise<number> => (await o().sahip.tek<{ no: number }>(
    `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, 'sarf', 'PY-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`py-${String(++sira)}`, sira, JSON.stringify({ id: `py-${String(sira)}`, com: { ad: 'Deneme' } }), yonetici]))!.no;
  const bakiye = async (db: Db, konumId: number, statuId: number, fark: number, partiId: number | null): Promise<void> => {
    const eski = await db.tek<{ id: number; miktar: string }>('SELECT id, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND parti_id IS NOT DISTINCT FROM $4 FOR UPDATE', [kart, konumId, statuId, partiId]);
    if (eski === null) await db.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, miktar, ilk_giris, parti_id) VALUES ($1, $2, $3, $4, now(), $5)', [kart, konumId, statuId, fark, partiId]);
    else if (Number(eski.miktar) + fark === 0) await db.sorgu('DELETE FROM stok_bakiye WHERE id = $1', [eski.id]);
    else await db.sorgu('UPDATE stok_bakiye SET miktar = miktar + $2::numeric WHERE id = $1', [eski.id, fark]);
  };
  type Uc = { konum: number; statu: number };
  const hareketYaz = async (db: Db, emir: number | null, miktar: number, kaynak: Uc | null, hedef: Uc | null, partiId: number | null = null, hedefPartiId: number | null = null): Promise<number> => {
    const id = await sorgular.hareketYaz(db, {
      tur: kaynak === null ? 'giris' : hedef === null ? 'cikis' : 'transfer', malzemeId: kart, partiId, partiSecimi: partiId === null ? null : 'kisi', hedefPartiId, kaynakKonumId: kaynak?.konum ?? null, hedefKonumId: hedef?.konum ?? null,
      miktar: String(miktar), onayliEksi: false, girisKaynagi: kaynak !== null ? null : emir === null ? 'mal_kabul' : 'uretim', cikisNedeni: kaynak !== null && hedef === null ? 'diger' : null, uretimEmriId: emir, geriAlinanId: null,
      kisiId: yonetici, aciklama: null, kaynakStatuId: kaynak?.statu ?? null, hedefStatuId: hedef?.statu ?? null, kaynakKaliteDurumu: kaynak === null ? null : 'serbest',
      hedefKaliteDurumu: hedef === null ? null : 'serbest', isEmriId: null,
    });
    if (kaynak !== null) await bakiye(db, kaynak.konum, kaynak.statu, -miktar, partiId);
    if (hedef !== null) await bakiye(db, hedef.konum, hedef.statu, miktar, hedefPartiId ?? partiId);
    return id;
  };
  const hareket = (emir: number | null, miktar: number, kaynak: Uc | null, hedef: Uc | null): Promise<number> => o().vt.tx((db) => hareketYaz(db, emir, miktar, kaynak, hedef));
  const paylar = async (): Promise<[number, number, number | null, number][]> => (await o().sahip.sorgu<{ k: number; s: number; e: number | null; m: string }>(
    'SELECT konum_id AS k, statu_id AS s, uretim_emri_id AS e, miktar AS m FROM stok_pay WHERE malzeme_id = $1 ORDER BY 1, 2, 3 NULLS FIRST', [kart])).map((x) => [x.k, x.s, x.e, Number(x.m)]);
  const acilis = (): Promise<{ id: number; neden: string | null }[]> => o().sahip.sorgu('SELECT id, kapanis_nedeni AS neden FROM stok_pay_acilis WHERE malzeme_id = $1 ORDER BY id', [kart]);
  const durum = (acik: boolean): Promise<unknown> => uyg('SELECT stok_pay_durum($1)', [acik]);
  const ac = (satirlar: readonly Satir[]): Promise<unknown> => uyg('SELECT stok_pay_ac($1, $2::jsonb)', [kart, JSON.stringify(satirlar)]);
  const kapat = async (neden = 'hata'): Promise<boolean> => ((await uyg('SELECT stok_pay_kapat($1, $2) AS k', [kart, neden]))[0] as { k: boolean }).k;
  const devir = (miktar: number, eski: number | null, yeni: number | null, neden = 'alma'): Promise<unknown> => uyg(
    `INSERT INTO stok_pay_devri (acilis_id, malzeme_id, konum_id, statu_id, kalite_durumu, miktar, eski_emir_id, yeni_emir_id, neden, kisi_id)
     VALUES ((SELECT max(id) FROM stok_pay_acilis WHERE malzeme_id = $1), $1, $2, $3, 'serbest', $4, $5, $6, $7, $8)`, [kart, konum, statu, miktar, eski, yeni, neden, yonetici]);

  before(async () => {
    ortam = await testVeritabaniKur('stok_pay_tablo', { elleStok: true });
    const { sahip, vt } = o();
    await payTemizliginiDurdur(sahip);
    yonetici = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Pay Yazan', kullaniciAdi: 'pay-tablo', parola: 'dogru-parola-1' }));
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('PY-', 0)");
    const depo = await ekle("INSERT INTO stok_depo (kod, ad) VALUES ($1, 'Deneme depo') RETURNING id", ['PY']);
    konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'PY-01', 'depo_zemini', 'Deneme') RETURNING id", [depo]);
    ikinci = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'PY-02', 'kabul', 'Deneme iki') RETURNING id", [depo]);
    const hal = (n: number): Promise<number> => ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('PYD', $1, $2, '#112233', 'YM') RETURNING id", [`OP ${String(n)}`, `pyd-${String(n)}`]);
    [statu, sonraki] = [await hal(10), await hal(20)];
    const urun = await yeniKart();
    const emir = (): Promise<number> => ekle("INSERT INTO uretim_emri (parca_no, parca_ad, malzeme_no, adet, acan_id, durum) VALUES ('PYD', 'Deneme parça', $2, 5, $1, 'planli') RETURNING id", [yonetici, urun]);
    [a, b] = [await emir(), await emir()];
  });
  beforeEach(async () => { kart = await yeniKart(); await durum(true); });
  after(async () => { await ortam?.kaldir(); });

  test('uygulama kullanıcısı yalnız devir ekler; dört tablonun geri kalanına yazamaz', async () => {
    await hareket(a, 5, null, { konum, statu });
    assert.equal(await kod(devir(1, a, b)), 'geçti');
    for (const [t, sutun] of [['stok_pay', 'miktar'], ['stok_pay_devri', 'miktar'], ['stok_pay_acilis', 'kapanis'], ['stok_pay_acilis_satiri', 'miktar']] as const) {
      assert.equal(await kod(uyg(`SELECT count(*) FROM ${t}`)), 'geçti', `${t} okunur`);
      for (const sql of [`DELETE FROM ${t}`, `TRUNCATE ${t}`, `UPDATE ${t} SET ${sutun} = NULL`]) assert.equal(await kod(uyg(sql)), 'yetki yok', sql);
      if (t !== 'stok_pay_devri') assert.equal(await kod(uyg(`INSERT INTO ${t} DEFAULT VALUES`)), 'yetki yok', `${t} ekleme`);
    }
  });
  test('ilk hareket malzemeyi boş açar; pay hareketin işine yazılır, sıfıra inen satır silinir', async () => {
    await hareket(a, 5, null, { konum, statu });
    await hareket(null, 2, null, { konum, statu });
    await hareket(a, 3, { konum, statu }, { konum, statu: sonraki });
    assert.deepEqual(await paylar(), [[konum, statu, null, 2], [konum, statu, a, 2], [konum, sonraki, a, 3]]);
    await hareket(a, 2, { konum, statu }, { konum: ikinci, statu });
    assert.deepEqual(await paylar(), [[konum, statu, null, 2], [konum, sonraki, a, 3], [ikinci, statu, a, 2]]);
    assert.deepEqual((await acilis()).map((x) => x.neden), [null]);
  });
  test('ilk iki hareket aynı anda gelirse tek açık açılış olur', async () => {
    await Promise.all([a, b, a, b].map((e) => hareket(e, 1, null, { konum: e === a ? konum : ikinci, statu })));
    assert.equal((await acilis()).length, 1);
    assert.deepEqual(await paylar(), [[konum, statu, a, 2], [ikinci, statu, b, 2]]);
  });
  test('ilk iki hareketin numarası küçük olanı sonra biterse denetim fark göstermez', async () => {
    const { sahip } = o();
    await sahip.sorgu(`CREATE OR REPLACE FUNCTION deneme_bekle() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$ BEGIN IF NEW.uretim_emri_id = ${String(a)} THEN PERFORM 1 FROM stok_depo WHERE kod = 'PY' FOR UPDATE; END IF; RETURN NEW; END $$`);
    await sahip.sorgu('CREATE TRIGGER deneme_bekle BEFORE INSERT ON stok_hareketi FOR EACH ROW EXECUTE FUNCTION deneme_bekle()');
    try {
      let ilk: Promise<number> | undefined;
      const ikincisi = await sahip.tx(async (db) => {
        const { pid } = (await db.tek<{ pid: number }>("SELECT pg_backend_pid() AS pid FROM (SELECT 1 FROM stok_depo WHERE kod = 'PY' FOR UPDATE) k"))!;
        ilk = hareket(a, 1, null, { konum, statu });
        await kilitteBekleyenler(sahip, pid, 1);
        return hareket(b, 1, null, { konum: ikinci, statu });
      });
      assert.ok((await ilk!) < ikincisi);
    } finally { await sahip.sorgu('DROP TRIGGER deneme_bekle ON stok_hareketi'); }
    assert.deepEqual([await paylar(), await payTutarsizliklari(sahip)], [[[konum, statu, a, 1], [ikinci, statu, b, 1]], []]);
  });
  test('kapanan malzemenin bitmemiş devri varken yeniden açılış beklemeden bırakır; devir bitince doğru açılır', async () => {
    await hareket(a, 5, null, { konum, statu });
    const acSatiri = () => kod(ac([{ konumId: konum, partiId: null, statuId: statu, kaliteDurumu: 'serbest', uretimEmriId: a, miktar: '5' }]));
    await o().vt.tx(async (db) => {
      await db.sorgu(`INSERT INTO stok_pay_devri (acilis_id, malzeme_id, konum_id, statu_id, kalite_durumu, miktar, eski_emir_id, yeni_emir_id, neden, kisi_id)
        VALUES ((SELECT max(id) FROM stok_pay_acilis WHERE malzeme_id = $1), $1, $2, $3, 'serbest', 2, $4, $5, 'kapanis', $6)`, [kart, konum, statu, a, b, yonetici]);
      assert.equal(await kapat('kilit'), true);
      assert.equal(await acSatiri(), '55P03');
    });
    assert.equal(await acSatiri(), 'geçti');
    assert.deepEqual([await paylar(), await payTutarsizliklari(o().sahip)], [[[konum, statu, a, 5]], []]);
  });
  // Açılışa bakış ile geçmişe bakış arasında ilk hareketin işlemi biter: ikinci hareket geçmişi görüp açılışı görmeden çıkmamalıdır.
  test('açılışı yazan ilk hareket, ikincisi geçmişe bakarken biterse ikincinin payı da yazılır', async () => {
    const { sahip } = o();
    let ikincisi: Promise<number> | undefined;
    await sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      await hareketYaz(db, a, 1, null, { konum, statu });
      await db.sorgu('LOCK TABLE stok_rezerve IN ACCESS EXCLUSIVE MODE');
      ikincisi = hareket(b, 1, null, { konum: ikinci, statu });
      await kilitteBekleyenler(sahip, pid, 1);
    });
    await ikincisi!;
    assert.deepEqual([await paylar(), await payTutarsizliklari(sahip)], [[[konum, statu, a, 1], [ikinci, statu, b, 1]], []]);
  });
  test('kayıt kapalıyken pay yazılmaz; geçmişi olan malzeme sonraki harekette boş açılmaz', async () => {
    await durum(false);
    await hareket(a, 5, null, { konum, statu });
    await durum(true);
    await hareket(a, 1, null, { konum, statu });
    assert.deepEqual([await paylar(), await acilis()], [[], []]);
  });
  test('elle ayrılmış ya da kaydı bir kez kapanmış malzeme, geçmiş hareketi olmasa da harekette boş açılmaz', async () => {
    await uyg("INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, statu_id, miktar) VALUES ($1, $2, $3, 1)", [kart, a, statu]);
    await hareket(a, 5, null, { konum, statu });
    assert.deepEqual([await paylar(), await acilis()], [[], []]);
    kart = await yeniKart();
    await ac([]);
    await kapat('kilit');
    await hareket(a, 5, null, { konum, statu });
    assert.deepEqual([await paylar(), (await acilis()).map((x) => x.neden)], [[], ['kilit']]);
  });
  test('işi yazılmayan hareket, lotun işinin payına yazılır', async () => {
    const parti = await ekle("INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, 'PY-L1', $2, $3) RETURNING id", [kart, a, yonetici]);
    await o().vt.tx((db) => hareketYaz(db, a, 5, null, { konum, statu }, parti));
    await o().vt.tx((db) => hareketYaz(db, null, 2, { konum, statu }, { konum: ikinci, statu }, parti));
    assert.deepEqual(await paylar(), [[konum, statu, a, 3], [ikinci, statu, a, 2]]);
  });
  test('başka lota geçen parçanın payı yeni lota yazılır', async () => {
    const lot = (no: string, emir: number | null): Promise<number> => ekle('INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, $2, $3, $4) RETURNING id', [kart, no, emir, yonetici]);
    const [eski, yeni] = [await lot('PY-L2', null), await lot('PY-L3', a)];
    await o().vt.tx((db) => hareketYaz(db, a, 5, null, { konum, statu }, eski));
    await o().vt.tx((db) => hareketYaz(db, a, 2, { konum, statu }, { konum: ikinci, statu }, eski, yeni));
    const satirlar = (tablo: string): Promise<unknown[]> => o().sahip.sorgu(`SELECT konum_id AS konum, parti_id AS parti, miktar::float8 AS miktar FROM ${tablo} WHERE malzeme_id = $1 ORDER BY 1`, [kart]);
    assert.deepEqual(await satirlar('stok_pay'), [{ konum, parti: eski, miktar: 3 }, { konum: ikinci, parti: yeni, miktar: 2 }]);
    assert.deepEqual(await satirlar('stok_pay'), await satirlar('stok_bakiye'));
  });
  test('açılış toplamı bakiyeyi tutmayanı, hâli boş olanı ve ikinci açılışı reddeder; artı ile eksiyi ayrı yazar', async () => {
    await durum(false);
    await hareket(a, 5, null, { konum, statu });
    await durum(true);
    const s = (miktar: number, uretimEmriId: number | null, konumId = konum, statuId: number | null = statu): Satir => ({ konumId, statuId, kaliteDurumu: 'serbest', uretimEmriId, miktar: String(miktar) });
    assert.equal(await kod(ac([s(4, a)])), 'stok_pay_ac_toplam');
    assert.equal(await kod(ac([])), 'stok_pay_ac_toplam', 'eksik satır');
    assert.equal(await kod(ac([s(5, a), s(1, a, konum, null)])), 'stok_pay_ac_bos_alan');
    assert.equal(await kod(ac([s(5, a), s(1, b, ikinci)])), 'stok_pay_ac_toplam', 'bakiyesi olmayan yerde toplam sıfır değil');
    assert.deepEqual(await acilis(), []);
    await ac([s(7, a), s(-2, b), s(3, b, ikinci), s(-3, null, ikinci)]);
    assert.deepEqual(await paylar(), [[konum, statu, a, 7], [konum, statu, b, -2], [ikinci, statu, null, -3], [ikinci, statu, b, 3]]);
    assert.equal(await kod(ac([s(7, a), s(-2, b)])), 'stok_pay_acilis_tek_acik');
    await durum(false);
    assert.equal(await kod(ac([s(5, a)])), 'stok_pay_ac_kapali');
  });
  test('yeniden açılış eski payları siler, açılış satırları durur', async () => {
    await hareket(a, 5, null, { konum, statu });
    assert.equal(await kapat(), true);
    assert.equal(await kapat(), false, 'kapalı malzeme');
    await hareket(b, 2, null, { konum, statu });
    assert.deepEqual(await paylar(), [[konum, statu, a, 5]], 'kapalıyken pay değişmez');
    await ac([{ konumId: konum, statuId: statu, kaliteDurumu: 'serbest', uretimEmriId: b, miktar: '7' }]);
    assert.deepEqual(await paylar(), [[konum, statu, b, 7]]);
    assert.deepEqual((await acilis()).map((x) => x.neden), ['hata', null]);
  });
  test('devir payı işten işe geçirir; kapalı malzemede yazılmaz, başka malzemenin açılışına reddedilir', async () => {
    await hareket(a, 5, null, { konum, statu });
    await devir(2, a, b);
    await devir(3, a, null);
    assert.deepEqual(await paylar(), [[konum, statu, null, 3], [konum, statu, b, 2]]);
    assert.equal(await kod(devir(1, a, a)), 'stok_pay_devri_iki_is');
    assert.equal(await kod(devir(0, a, b)), 'stok_pay_devri_miktar_pozitif');
    assert.equal(await kod(devir(1, a, b, 'uydurma')), 'stok_pay_devri_nedeni');
    const baska = (await acilis())[0]!.id;
    await kapat();
    await devir(1, b, a);
    assert.deepEqual(await paylar(), [[konum, statu, null, 3], [konum, statu, b, 2]]);
    kart = await yeniKart();
    assert.equal(await kod(uyg(`INSERT INTO stok_pay_devri (acilis_id, malzeme_id, konum_id, statu_id, kalite_durumu, miktar, eski_emir_id, yeni_emir_id, neden)
      VALUES ($1, $2, $3, $4, 'serbest', 1, $5, $6, 'alma')`, [baska, kart, konum, statu, a, b])), 'stok_pay_devri_acilisi');
  });
  test('hareket silinince malzemenin kaydı aynı işlemde kapanır', async () => {
    const id = await hareket(a, 5, null, { konum, statu });
    await o().sahip.tx(async (db) => {
      const bagli = ['stok_hareket_fisi_satiri', 'stok_malzeme_fisi_hareketi'];
      for (const t of ['stok_hareketi', ...bagli]) await db.sorgu(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
      await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_pay_silindi');
      for (const t of bagli) await db.sorgu(`DELETE FROM ${t} WHERE hareket_id = $1`, [id]);
      await db.sorgu('DELETE FROM stok_hareketi WHERE id = $1', [id]);
      for (const t of ['stok_hareketi', ...bagli]) await db.sorgu(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
    });
    assert.deepEqual((await acilis()).map((x) => x.neden), ['silme']);
  });
  test('başka sayımın bitmemiş devri varken kayıt yine kapanır; kilitli açılışı kapatma beklemez', async () => {
    await hareket(a, 5, null, { konum, statu });
    const { id } = (await acilis())[0]!;
    let bitir = (): void => undefined;
    const bekle = new Promise<void>((r) => { bitir = r; });
    let yazildi = (): void => undefined;
    const yazilinca = new Promise<void>((r) => { yazildi = r; });
    const suren = o().vt.tx(async (db) => {
      await db.sorgu(`INSERT INTO stok_pay_devri (acilis_id, malzeme_id, konum_id, statu_id, kalite_durumu, miktar, eski_emir_id, yeni_emir_id, neden)
        VALUES ($1, $2, $3, $4, 'serbest', 1, $5, $6, 'alma')`, [id, kart, konum, statu, a, b]);
      yazildi(); await bekle;
    });
    await yazilinca;
    const sonuc = await kapat('kilit');
    bitir(); await suren;
    assert.equal(sonuc, true);
    kart = await yeniKart();
    await hareket(a, 1, null, { konum, statu });
    let ikinciBitir = (): void => undefined;
    const ikinciBekle = new Promise<void>((r) => { ikinciBitir = r; });
    let kilitli = (): void => undefined;
    const kilitlenince = new Promise<void>((r) => { kilitli = r; });
    const tutan = o().sahip.tx(async (db) => { await db.sorgu('SELECT 1 FROM stok_pay_acilis WHERE malzeme_id = $1 FOR UPDATE', [kart]); kilitli(); await ikinciBekle; });
    await kilitlenince;
    const alinamadi = await kapat('kilit');
    ikinciBitir(); await tutan;
    assert.equal(alinamadi, false);
  });
});
