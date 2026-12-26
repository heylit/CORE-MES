import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { Db } from './cekirdek/db.ts';
import { testVeritabaniKur } from './cekirdek/test-vt.ts';
import type { TestVeritabani } from './cekirdek/test-vt.ts';
import type { Kullanici } from './cekirdek/yetki.ts';
import { kullaniciYukle, yoneticiOlustur } from './moduller/kisiler/disari.ts';
import { artanOnayiIste, isMalzemeleri, isMalzemesiIste } from './moduller/stok/servis.ts';
import { cozumKapsaminda, emirOzeti } from './moduller/stok/servis/adim-okumasi.ts';
import { komuttaIsMalzemeleri } from './moduller/stok/servis/uretim.ts';
import { emirBaslat, emirDilimi, emirIptalEt, emirSayim, uretimEmriAc } from './moduller/uretim-emirleri/disari.ts';
import { hataliKaydet } from './moduller/uretim-emirleri/hatali-parca.ts';

// 5175: terminalin malzeme isteme komutları istasyonda bekleyen iş sayısıyla uzamaz. Veriler uydurmadır.
const OPLAR = [10, 20, 30];
describe('iş malzemesi komutu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let k: Kullanici;
  let [projeId, tipId, sira] = [0, 0, 0];
  const yerler: { istasyon: number; konum: number; makine: number }[] = [];
  const isler: { emir: number; no: number; hammadde: number; adimlar: number[] }[] = [];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    return ekle(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'IMH-', $3, 'aktif', $4, $5, $5) RETURNING no AS id`,
      [`imh-${String(sira)}`, tur, sira, JSON.stringify({ id: `imh-${String(sira)}`, com: { ad: `ORN kart ${String(sira)}`, birim: 'adet' } }), k.id]);
  }
  // OP 10'u ilk istasyonda 8 parçayla sayılmış iş; ikinci istasyonda OP 20'si parça bekler. Başlamamış işin hammaddesi istasyonda yoktur.
  async function isAc(basla = true): Promise<number> {
    const makine = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'ORN tezgah', $2) RETURNING id", [`IMH-A${String(isler.length)}`, yerler[0]!.istasyon]);
    const [no, hammadde] = [await kart('mamul'), await kart('hammadde')];
    const id = await ekle("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [no, k.id]);
    for (const [i, op] of OPLAR.entries()) {
      await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3)', [no, op, id]);
      const adim = await ekle('INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [id, no, op, i + 1, tipId, `Adım ${String(op)}`]);
      if (i === 0) await o().sahip.sorgu('INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar) VALUES ($1, $2, 1)', [adim, hammadde]);
    }
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [id, k.id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [id, k.id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = now() WHERE id = $1", [id, k.id]);
    if (basla) await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, '100', now())", [hammadde, yerler[0]!.konum]);
    const acik = await o().vt.tx((db) => uretimEmriAc(db, k, {
      malzemeNo: no, adet: 12, teslim: null, kaynakRotaRevizyonId: id, projeId, isEmirleri: OPLAR.map((op, i) => ({
        sira: i + 1, opNo: op, ad: `Adım ${String(op)}`, operasyonTipiId: tipId, kaynak: { tur: 'makine' as const, id: i === 0 ? makine : yerler[i]!.makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: i === 0 ? [{ malzemeNo: hammadde, miktar: '1' }] : [],
      })),
    }));
    if (basla) {
      await o().vt.tx((db) => emirBaslat(db, k, acik.uretimEmriId, [makine], undefined, acik.isEmriIdleri[0]!));
      await o().vt.tx((db) => emirSayim(db, k, acik.uretimEmriId, { tur: 'saglam', adet: 8 }, { isEmriId: acik.isEmriIdleri[0]!, ilkParca: 'gerekmez' }));
    }
    isler.push({ emir: acik.uretimEmriId, no, hammadde, adimlar: [...acik.isEmriIdleri] });
    return isler.length - 1;
  }
  function say(db: Db): { n: number } {
    const kayit = { n: 0 };
    const hedef = db as { sorgu: Db['sorgu']; tek: Db['tek'] };
    const [sorgu, tek] = [hedef.sorgu, hedef.tek];
    hedef.sorgu = async (sql, deger) => { kayit.n += 1; return sorgu.call(db, sql, deger) as never; };
    hedef.tek = async (sql, deger) => { kayit.n += 1; return tek.call(db, sql, deger) as never; };
    return kayit;
  }
  type Istek = Parameters<typeof isMalzemesiIste>[2];
  const parcaIstegi = (sira: number, ek: Partial<Istek> = {}): Istek => ({
    istasyonId: yerler[1]!.istasyon, uretimEmriId: isler[sira]!.emir, opNo: 20, malzemeId: isler[sira]!.hammadde, kaynakKonumId: yerler[0]!.konum, kaynakKimligi: randomUUID(), ...ek,
  } as Istek);
  const depoIstegi = (sira: number): Istek => parcaIstegi(sira, { istasyonId: yerler[0]!.istasyon, opNo: 10, kaynakKonumId: null });
  const iste = async (g: Istek): Promise<{ n: number; cevap: Awaited<ReturnType<typeof isMalzemesiIste>> }> => o().vt.tx(async (db) => {
    const l = say(db);
    const cevap = await isMalzemesiIste(db, k, g);
    return { n: l.n, cevap };
  });
  const oku = (istasyon: number) => o().vt.okumaTx((db) => isMalzemeleri(db, k, istasyon));
  const parcasi = (cevap: { isler: Awaited<ReturnType<typeof oku>>['isler'] }, sira: number) =>
    cevap.isler.find((x) => x.uretimEmriId === isler[sira]!.emir && x.opNo === 20)!.malzemeler.find((m) => m.malzemeId === isler[sira]!.hammadde)!;

  before(async () => {
    ortam = await testVeritabaniKur('is_malzemesi_hizi');
    const { sahip, vt } = ortam;
    k = (await vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }))))!;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('IMH-', 0)");
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.IMH', 'ORN proje', $1) RETURNING id", [k.id]);
    tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('IMH', 'ORN tip', 'TAL') RETURNING id");
    await sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-HN', 'ORN neden', 994)");
    const merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('IMHM', 'ORN merkez') RETURNING id");
    for (const n of [1, 2, 3]) {
      const istasyon = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $1, $2, true) RETURNING id', [`IMH${String(n)}`, merkez]);
      await sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [k.id, istasyon]);
      await sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, $2, 'istasyon', $2, $1 FROM stok_depo WHERE kod = 'ANA' ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING`, [istasyon, `IST-IMH${String(n)}`]);
      yerler.push({ istasyon, konum: await ekle('SELECT id FROM stok_konum WHERE istasyon_id = $1', [istasyon]), makine: await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'ORN tezgah', $2) RETURNING id", [`IMH-${String(n)}`, istasyon]) });
    }
  });
  after(async () => { await ortam?.kaldir(); });

  test('B1, B3, B8: üç komutun sorgu sayısı bekleyen işle artmaz; cevaptaki liste okuma ucununkiyle aynıdır', async () => {
    const sayilar: number[][] = [];
    for (const hedef of [4, 8, 16]) {
      while (isler.length < hedef) await isAc(isler.length % 2 === 0);
      const [basli, bassiz] = [hedef - 2, hedef - 1];
      // Statü satırı işin ömründe bir kez açılır; açılışının sorguları ölçüye girmesin.
      for (const y of [0, 1]) await o().vt.tx((db) => isMalzemeleri(db, k, yerler[y]!.istasyon));
      const al = await iste(parcaIstegi(basli));
      assert.deepEqual(al.cevap.isler, (await oku(yerler[1]!.istasyon)).isler);
      const depo = await iste(depoIstegi(bassiz));
      assert.deepEqual(depo.cevap.isler, (await oku(yerler[0]!.istasyon)).isler);
      let artan = 0;
      await assert.rejects(o().vt.tx(async (db) => {
        const l = say(db);
        try {
          await artanOnayiIste(db, k, { istasyonId: yerler[1]!.istasyon, uretimEmriId: isler[bassiz]!.emir, opNo: 20, malzemeId: isler[bassiz]!.hammadde } as Parameters<typeof artanOnayiIste>[2]);
        } finally { artan = l.n; }
      }), /artan parça kalmamış/);
      sayilar.push([al.n, depo.n, artan]);
    }
    // İlk tur ısınmadır: ilk malzeme isteğinden önce belge ve istek kaydı yoktur.
    assert.deepEqual(sayilar[2], sayilar[1]);
  });

  test('B4: parça taşınınca cevaptaki liste yeni sayıyı yazar', async () => {
    const sira = await isAc();
    assert.equal(parcasi(await oku(yerler[1]!.istasyon), sira).istasyonda, '0');
    assert.equal(parcasi((await iste(parcaIstegi(sira))).cevap, sira).istasyonda, '8');
  });

  test('B5: hiç sayılmamış işin statüsü bir kez açılır', async () => {
    const [basli, bassiz] = [await isAc(), await isAc(false)];
    const say20 = async (): Promise<number> => (await o().sahip.tek<{ n: number }>(
      'SELECT count(*)::int AS n FROM recete_rota_statu s JOIN rota_revizyonu r ON r.id = s.rota_revizyonu_id WHERE r.malzeme_id = $1', [isler[bassiz]!.no]))!.n;
    await iste(parcaIstegi(basli));
    const ilk = await say20();
    await iste(depoIstegi(bassiz));
    assert.equal(await say20(), ilk);
    assert.deepEqual((await oku(yerler[1]!.istasyon)).isler.filter((x) => x.uretimEmriId === isler[bassiz]!.emir).length, 1);
  });

  test('B7: hata veren komuttan sonra aynı işlemdeki liste güncel kaydı okur', async () => {
    const sira = await isAc();
    await o().vt.tx(async (db) => {
      await assert.rejects(isMalzemesiIste(db, k, parcaIstegi(sira, { beklenenMiktar: '1' })), /Miktar siz onaylarken değişti/);
      const cevap = await isMalzemesiIste(db, k, parcaIstegi(sira));
      assert.equal(parcasi(cevap, sira).istasyonda, '8');
      assert.equal(parcasi(await isMalzemeleri(db, k, yerler[1]!.istasyon), sira).istasyonda, '8');
    });
  });

  test('açık kapsamın içinden kurulan liste dıştakinin belleğini silmez, bitince bellek kalmaz', async () => {
    const { emir } = isler[await isAc()]!;
    await o().vt.tx(async (db) => {
      await cozumKapsaminda(db, async () => {
        await emirOzeti(db, emir);
        await komuttaIsMalzemeleri(db, k, yerler[1]!.istasyon);
        const l = say(db);
        assert.equal((await emirOzeti(db, emir))?.adet, 12);
        assert.equal(l.n, 0);
      });
      await db.sorgu('UPDATE uretim_emri SET adet = 11 WHERE id = $1', [emir]);
      assert.equal((await emirOzeti(db, emir))?.adet, 11);
      await komuttaIsMalzemeleri(db, k, yerler[1]!.istasyon);
      await db.sorgu('UPDATE uretim_emri SET adet = 12 WHERE id = $1', [emir]);
      assert.equal((await emirOzeti(db, emir))?.adet, 12, 'toplu okunan bellek listeyle biter');
    });
  });

  test('komuttan sonra aynı işlemdeki sayım ve hatalı ayırma, sonraki komutun listesinde görünür', async () => {
    const [sira, oteki] = [await isAc(), await isAc()];
    const { emir, adimlar } = isler[sira]!;
    const cevap = await o().vt.tx(async (db) => {
      await isMalzemesiIste(db, k, parcaIstegi(sira));
      await emirBaslat(db, k, emir, [yerler[1]!.makine], undefined, adimlar[1]!);
      await emirSayim(db, k, emir, { tur: 'saglam', adet: 3 }, { isEmriId: adimlar[1]!, ilkParca: 'gerekmez' });
      await hataliKaydet(db, k.id, emir, { hurdaNedeniKodu: 'ORN-HN', adet: 2, aciklama: null, isEmriId: adimlar[1]! });
      return isMalzemesiIste(db, k, parcaIstegi(oteki));
    });
    assert.equal(parcasi(cevap, sira).istasyonda, '3');
    assert.deepEqual(cevap.isler, (await oku(yerler[1]!.istasyon)).isler);
  });

  test('5176: açık emir dilimi bütün dilimin açık emirleridir', async () => {
    const kapali = isler[await isAc(false)]!.emir;
    await o().vt.tx((db) => emirIptalEt(db, k, kapali));
    await o().vt.okumaTx(async (db) => {
      const [hepsi, acik] = [await emirDilimi(db), await emirDilimi(db, 'acik')];
      assert.ok(hepsi.some((e) => e.id === kapali) && !acik.some((e) => e.id === kapali));
      assert.deepEqual(acik, hepsi.filter((e) => e.durum !== 'bitti' && e.durum !== 'iptal'));
      assert.ok(acik.some((e) => e.isEmirleri.some((i) => i.bilesenler.length === 1)));
    });
  });
});
