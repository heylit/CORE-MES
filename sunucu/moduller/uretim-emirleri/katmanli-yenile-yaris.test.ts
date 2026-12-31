import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testAcilisKontrolModeli } from './is-emri-servis.ts';
import { katmanliYenileOrtami } from './katmanli-yenile-ortak.test.ts';

// 5693 kabul 6 ve E16: gerçek iki bağlantı. Önce kilidi alan kazanır; öteki ya yeni hâli görür ya da nedeniyle reddedilir.
describe('çok katmanlı emre rota uygulanırken eşzamanlı işlemler (gerçek PostgreSQL)', () => {
  const o = katmanliYenileOrtami('katmanli_yenile_yaris');
  const { ucKat, ac, pencere, adimlar, emri, degistir, sureEkle, icerik, yeniAdim } = o;
  async function hazir() {
    const u = await ucKat(), e = await ac(u.m);
    await degistir(u.b, sureEkle(1));
    return { ...u, e, l: await adimlar(e) };
  }
  // İlk işlem yazıp bekler; uygulamanın onu beklediği görülünce (varsa beklerken denetimi koşar ve) ilk işlem biter. Aynı kümede koşan öteki
  // testlerin kilitleri sayılmasın diye yalnız ilk işlemin beklettiği oturuma bakılır.
  async function ikinci<T>(ilk: (db: Db) => Promise<unknown>, sonra: () => Promise<T>, beklerken?: () => Promise<void>): Promise<T> {
    let ilkPid = 0;
    let bitir = (): void => undefined, basladi = (): void => undefined;
    const bekle = new Promise<void>((r) => { bitir = r; }), hazirMi = new Promise<void>((r) => { basladi = r; });
    const birinci = o.o().vt.tx(async (db) => { ilkPid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid; await ilk(db); basladi(); await bekle; });
    await hazirMi;
    try {
      const is = sonra();
      let bekliyor = false;
      for (let i = 0; i < 200 && !bekliyor; i += 1) {
        await new Promise((r) => setTimeout(r, 25));
        bekliyor = (await o.sahip().tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND $1 = ANY(pg_blocking_pids(pid))', [ilkPid]))!.n > 0;
      }
      if (bekliyor) await beklerken?.();
      bitir();
      await birinci;
      const sonuc = await is;
      assert.ok(bekliyor, 'uygulama kilitte beklemedi');
      return sonuc;
    } finally { bitir(); }
  }

  test('başlatma önce: uygulama bekler ve başladığı için reddedilir', async () => {
    const { e, l } = await hazir(), once = await emri(e);
    const r = await ikinci(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [e]);
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [l[0]!.id]);
    }, () => o.uygulaYanit(e));
    assert.deepEqual([r.statusCode, r.body.includes(`OP ${String(l[0]!.op)} başladığı için rota uygulanmaz.`), (await emri(e)).patlatma], [409, true, once.patlatma]);
  });
  test('iki kişi aynı anda uygular: biri yazar, öteki reddedilir', async () => {
    const { m, e } = await hazir(), p = await pencere(e);
    const l = await Promise.all([1, 2].map(() => o.uygulaYanit(e, { surum: p.surum, ozet: p.ozet })));
    assert.deepEqual(l.map((x) => x.statusCode).sort(), [200, 409], l.map((x) => x.body).join());
    assert.deepEqual(await icerik(e), await icerik(await ac(m)));
  });
  test('uygulama sırasında yeni rota yürürlüğe girer: emir bir revizyonda bütündür, kalan fark pencerede görünür', async () => {
    const { m, b, e } = await hazir();
    const [, r] = await Promise.all([degistir(b, sureEkle(1)), o.uygulaYanit(e)]);
    assert.equal(r.statusCode, 200, r.body);
    if ((await pencere(e)).hal === 'uygulanabilir') await o.uygula(e);
    assert.deepEqual(await icerik(e), await icerik(await ac(m)));
  });
  test('verilmekte olan fason siparişi beklenir: talep kilidi emirden önce alınır, kilitlenme olmaz', async () => {
    const { e, l } = await hazir(), talep = crypto.randomUUID();
    await o.sahip().sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2026, 702, 'ORN', $2, $2, 'onayda')", [talep, o.yoneticiId()]);
    await o.sahip().sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, is_emri_id) VALUES ($1, gen_random_uuid(), 1, 'ORN', 10, $2)", [talep, l[0]!.id]);
    // Sipariş yolu: talebi kilitler, sonra emri okur ve kilitler. Uygulama emri önce alsaydı burada karşılıklı beklenirdi.
    const r = await ikinci((db) => db.sorgu('SELECT id FROM satin_alma_talep WHERE id = $1 FOR UPDATE', [talep]), () => o.uygulaYanit(e), async () => {
      const bos = await o.o().vt.tx((db) => db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE NOWAIT', [e]));
      assert.equal(bos.length, 1, 'talep beklenirken emir kilitli değildir');
    });
    assert.equal(r.statusCode, 200, r.body);
  });
  test('E14: eski kontrol modelli emirde alt parçanın otomatik giriş kontrolü tek ve kendi parçasında kalır', async () => {
    const u = await ucKat();
    const firma = await o.tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [o.yoneticiId()]);
    await degistir(u.b, (x) => [x[0]!, { ...x[1]!, kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 }, x[2]!]);
    testAcilisKontrolModeli('eski');
    try {
      const e = await ac(u.m), kontrol = () => o.sahip().sorgu<{ m: number; op: number }>("SELECT dugum_malzeme_id AS m, kaynak_op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur = 'ek'", [e]);
      const once = await kontrol();
      assert.deepEqual(once, [{ m: u.b, op: 20 }]);
      await degistir(u.b, (x) => [x[0]!, yeniAdim(), x[1]!, x[2]!]);
      await o.uygula(e);
      const sonra = await kontrol(), fason = (await adimlar(e)).filter((x) => x.malzeme === u.b)[2]!;
      assert.deepEqual(sonra, [{ m: u.b, op: fason.kaynakOp }]);
      assert.deepEqual(await icerik(e), await icerik(await ac(u.m)));
    } finally { testAcilisKontrolModeli('karantina'); }
  });
  test('E16: son adımda çıkan hata hepsini geri alır', async () => {
    const { b, e } = await hazir();
    const tur = await o.tek("SELECT min(id) AS id FROM olcu_aleti_turu");
    await degistir(b, (x) => x.map((a) => ({ ...a, ekipman: [{ tur: 'olcu_aleti', aletTuruId: tur, aciklama: null }] })));
    const once = [await icerik(e), await emri(e)];
    await o.sahip().sorgu("CREATE FUNCTION deneme_dur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deneme'; END $$");
    await o.sahip().sorgu('CREATE TRIGGER deneme_dur BEFORE INSERT ON rota_is_emri_ekipmani FOR EACH ROW EXECUTE FUNCTION deneme_dur()');
    try { assert.equal((await o.uygulaYanit(e)).statusCode, 500); } finally { await o.sahip().sorgu('DROP FUNCTION deneme_dur() CASCADE'); }
    assert.deepEqual([await icerik(e), await emri(e)], once);
    await o.uygula(e);
  });
});
