import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { kmHataliBekleyenCevabi, kmKararOzetleriCevabi, kmHataliIncelemeCevabi, kmHataliKararCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { hataliCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { reworkuOnayla } from '../../test-ortak.ts';
import { emirBaslat, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { kapanisNcrDurumu } from './disari.ts';
import { kararOzetleri } from './karar-ozetleri/servis.ts';
import { HATALI_NCR_KAYNAGI, HAZIR_OLCU_SINIRI, hazirOlculer, KAYNAK_EMIR_ALANI } from './kurallar.ts';
import { hataliIncele, hataliKarari } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { izleriDenetle } from './izler/iz-tam-ortak.test.ts';

const PAROLA = 'dogru-parola-1';

// 1034, 1038 a: terminalde ayrılan hatalı parçanın kararı Kalite Merkezi'nde verilir ve aynı işlemde NCR kaydı açar.
describe('Kalite Merkezi hatalı parça kararı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let operator: Kullanici;
  let planlama: Kullanici;
  let tipId = 0;
  let urunNo = 0;
  let revizyonId = 0;
  let projeId = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function kisi(kullaniciAdi: string, rolKodu: string): Promise<Kullanici> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol!.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu!.id);
      return kullaniciYukle(db, yeni);
    });
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200, giris.body);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
    return k!;
  }

  const istek = (ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik = randomUUID()) => app.inject({
    method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik },
    ...(govde === undefined ? {} : { payload: govde as object }),
  });

  // Tek adımlı ve iki adımlı emir; ilk adım çalışır.
  async function calisanEmir(adet: number): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KMH${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`KMHI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id],
    );
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist?.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KMHM${sayac}`, 'Tezgah', ist?.id]);
    const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, planlama, {
      projeId, malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: revizyonId,
      isEmirleri: [1, 2].map((sira) => ({
        sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine' as const, id: m!.id }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      })),
    }));
    await o().vt.tx((db) => emirBaslat(db, operator, uretimEmriId));
    return uretimEmriId;
  }

  async function hatali(emirId: number, adet: number): Promise<number> {
    const r = await istek('operator', 'POST', `/uretim-emirleri/${emirId}/hatali`, { hurdaNedeniKodu: 'KMH-TK', adet, aciklama: 'uç kırıldı' });
    assert.equal(r.statusCode, 200, r.body);
    return hataliCevabi.parse(r.json()).kayitId;
  }

  before(async () => {
    ortam = await testVeritabaniKur('km_hatali_karar');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('KALITE.HP', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    operator = await kisi('operator', 'operator');
    planlama = await kisi('planlama', 'planlama_proje');
    await kisi('kaliteci', 'kalite');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KMH-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('KMH-TK', 'Deneme takım kırılması', 900)");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KMH-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('kmh-dnm-1', 'mamul', 'KMH-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'kmh-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
    revizyonId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId],
    ))!.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('bekleyenler ve karar: kalite rework der, NCR yeniden işle kararıyla açık yazılır; hurda NCR\'yi kapatır; kayıt listeden düşer', async () => {
    const kayitId = await hatali(await calisanEmir(10), 2);
    const liste = await istek('kaliteci', 'GET', '/kalite-merkezi/hatali/bekleyenler');
    assert.equal(liste.statusCode, 200, liste.body);
    assert.ok(kmHataliBekleyenCevabi.parse(liste.json()).kayitlar.some((k) => k.id === kayitId));

    const r = await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, {
      karar: 'rework', ncrKimlik: 'ncr-hp-1', ncrNo: 'NCR-2026-901', ciddiyet: 'Minör', not: 'sökülüp yeniden işlenir',
    });
    assert.equal(r.statusCode, 200, r.body);
    const c = kmHataliKararCevabi.parse(r.json());
    assert.deepEqual([c.kayit.karar, c.oneri?.not, c.ncrNo], [null, 'sökülüp yeniden işlenir', null]);
    const onay = await reworkuOnayla(o().vt, kayitId, (yol, govde) => istek('planlama', 'POST', yol, govde));
    assert.equal(onay.statusCode, 200, onay.body);
    const { kayit } = kmHataliIncelemeCevabi.parse((await istek('kaliteci', 'GET', `/kalite-merkezi/hatali/${kayitId}`)).json());
    assert.deepEqual([kayit.karar, kayit.ncrKimlik, kayit.kararNotu], ['rework', 'ncr-hp-1', 'sökülüp yeniden işlenir']);
    const ncr = await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', 'ncr-hp-1'));
    assert.deepEqual(
      [ncr?.no, ncr?.kaynak, ncr?.durum, ncr?.mrb, ncr?.miktar, ncr?.emir, ncr?.lot],
      ['NCR-2026-901', HATALI_NCR_KAYNAGI, 'Açık', 'Yeniden işle', 2, '', ''],
    );
    assert.match(String(ncr?.tanim), /OP 10 Adım 1, 2 adet, neden KMH-TK/);
    const sonra = kmHataliBekleyenCevabi.parse((await istek('kaliteci', 'GET', '/kalite-merkezi/hatali/bekleyenler')).json());
    assert.ok(!sonra.kayitlar.some((k) => k.id === kayitId), 'kararlı kayıt bekleyenlerde yok');

    const hurdaId = await hatali(await calisanEmir(10), 1);
    const h = await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${hurdaId}/karar`, { karar: 'hurda', ncrKimlik: 'ncr-hp-2', ncrNo: 'NCR-2026-902', ciddiyet: 'Minör' });
    assert.equal(h.statusCode, 200, h.body);
    const ncr2 = await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', 'ncr-hp-2'));
    assert.deepEqual([ncr2?.durum, ncr2?.mrb], ['Kapalı', 'Hurda']);
  });

  test('5365 karar özetleri: karar verilmiş hatalı parça son karar üstte gelir; bekleyen ve iptal edilen gelmez; sınırdan fazlası kesilir', async () => {
    const e = await calisanEmir(10);
    const [ilk, ikinci, bekleyen] = [await hatali(e, 1), await hatali(e, 2), await hatali(e, 1)];
    for (const [id, karar] of [[ikinci, 'hurda'], [ilk, 'kabul']] as const) {
      assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${id}/karar`, { karar, ncrKimlik: `ncr-ozet-${String(id)}`, ciddiyet: 'Minör' })).statusCode, 200);
    }
    const oku = async () => kmKararOzetleriCevabi.parse((await istek('kaliteci', 'GET', '/kalite-merkezi/karar-ozetleri')).json());
    const c = await oku();
    assert.deepEqual(c.hatalilar.slice(0, 2).map((k) => [k.id, k.karar, k.adet, k.opNo, k.neden, k.kararKisiAd, k.ncrKimlik]), [
      [ilk, 'kabul', 1, 10, 'Deneme takım kırılması', 'Deneme kaliteci', `ncr-ozet-${String(ilk)}`], [ikinci, 'hurda', 2, 10, 'Deneme takım kırılması', 'Deneme kaliteci', `ncr-ozet-${String(ikinci)}`],
    ]);
    const ayrintili = kmHataliBekleyenCevabi.parse((await istek('kaliteci', 'GET', '/kalite-merkezi/hatali/kararlilar')).json()).kayitlar;
    assert.deepEqual(c.hatalilar.map((k) => [k.id, k.uretimEmriId, k.emirNo, k.parcaNo, k.parcaAd, k.kararZamani, k.lotNo]).sort(), ayrintili.map((k) => [k.id, k.uretimEmri.id, k.uretimEmri.emirNo, k.uretimEmri.parcaNo, k.uretimEmri.parcaAd, k.kararZamani, k.lot?.karantina ?? null]).sort());
    assert.deepEqual([c.kesilen, c.hatalilar.some((k) => k.id === bekleyen)], [[], false]);
    const kesik = await o().vt.tx((db) => kararOzetleri(db, 1));
    assert.deepEqual([kesik.kesilen, kesik.hatalilar.map((k) => k.id)], [['hatali'], [ilk]]);
  });

  test('5364: iz yazılamazsa hatalı parçanın kararı bütünüyle geri döner; karar da uygunsuzluk da stok hareketi de yazılmaz', async () => {
    const kayitId = await hatali(await calisanEmir(10), 1), karar = { karar: 'hurda', ncrKimlik: 'ncr-izsiz-1', ciddiyet: 'Minör' };
    const hareket = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi'))!.n;
    const once = await hareket();
    await o().sahip.sorgu("ALTER TABLE kalite_merkezi_belge ADD CONSTRAINT orn_iz_yok CHECK (koleksiyon <> 'iz') NOT VALID");
    try {
      const r = await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, karar);
      assert.equal(r.statusCode, 422, r.body);
      assert.ok((r.json() as { mesaj?: string }).mesaj);
    } finally {
      await o().sahip.sorgu('ALTER TABLE kalite_merkezi_belge DROP CONSTRAINT orn_iz_yok');
    }
    const { kayit } = kmHataliIncelemeCevabi.parse((await istek('kaliteci', 'GET', `/kalite-merkezi/hatali/${kayitId}`)).json());
    assert.deepEqual([kayit.karar, await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', 'ncr-izsiz-1')), await hareket()], [null, null, once]);
    assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, karar)).statusCode, 200);
  });

  // 4733: numarayı ekran eski listeden hesaplayınca arka arkaya ikinci karar "Bu numarayla başka bir kayıt var" ile reddediliyordu.
  test('4733: numara verilmeyen karar sıradaki numarayı sunucudan alır; aynı anda verilen kararlar ayrı numara alır, elle yazılmış numara atlanır', async () => {
    const e = await calisanEmir(10);
    const idler = [await hatali(e, 1), await hatali(e, 1), await hatali(e, 1), await hatali(e, 1)];
    const ver = async (n: number) => {
      const r = await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${idler[n]!}/karar`, { karar: 'kabul', ncrKimlik: `ncr-sira-${n}`, ciddiyet: 'Minör' });
      assert.equal(r.statusCode, 200, r.body);
      const ncrNo = kmHataliKararCevabi.parse(r.json()).ncrNo ?? '';
      assert.equal((await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', `ncr-sira-${n}`)))?.no, ncrNo, 'cevap kayda yazılan numaradır');
      return ncrNo;
    };
    const sayi = (no: string) => Number(/^NCR-\d{4}-(\d{4})$/.exec(no)?.[1]);
    const ilk = await ver(0);
    const elle = ilk.replace(/\d{4}$/, String(sayi(ilk) + 1).padStart(4, '0'));
    const yeniId = await hatali(await calisanEmir(10), 1);
    assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${yeniId}/karar`, { karar: 'kabul', ncrKimlik: 'ncr-sira-elle', ncrNo: elle, ciddiyet: 'Minör' })).statusCode, 200);
    const [iki, uc] = await Promise.all([ver(1), ver(2)]);
    assert.deepEqual([iki, uc].map(sayi).sort((x, y) => x - y), [sayi(ilk) + 2, sayi(ilk) + 3]);
    // NCR formundan elle yazılan kayıt sürerken verilen karar onu bekler ve numarasını atlar; beklemeseydi karar reddedilirdi.
    let karar: Promise<string> | undefined;
    await o().vt.tx(async (db) => {
      await sorgular.yazmaKilidi(db);
      await db.sorgu(`UPDATE kalite_merkezi_belge SET govde = govde || jsonb_build_object('no', $1::text) WHERE koleksiyon = 'ncr' AND kimlik = 'ncr-sira-elle'`,
        [elle.replace(/\d{4}$/, String(sayi(ilk) + 4).padStart(4, '0'))]);
      karar = ver(3);
      await new Promise((r) => setTimeout(r, 300));
    });
    assert.equal(sayi(await karar!), sayi(ilk) + 5);
  });

  test('4733: elle yazılan numara doluysa karar 400 ile reddedilir; karar ve NCR yazılmaz', async () => {
    const [ilk, ikinci] = [await hatali(await calisanEmir(10), 1), await hatali(await calisanEmir(10), 1)];
    const ver = (id: number, ncrKimlik: string) =>
      istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${id}/karar`, { karar: 'kabul', ncrKimlik, ncrNo: 'NCR-2026-907', ciddiyet: 'Minör' });
    assert.equal((await ver(ilk, 'ncr-dolu-1')).statusCode, 200);
    const ret = await ver(ikinci, 'ncr-dolu-2');
    assert.deepEqual([ret.statusCode, ret.json<{ mesaj: string }>().mesaj], [400, 'Bu numarayla başka bir kayıt var.']);
    assert.equal((await o().vt.tek<{ karar: string | null }>('SELECT karar FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [ikinci]))?.karar, null);
    assert.equal(await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', 'ncr-dolu-2')), null);
  });

  test('reddedilen: operatör 403; geçersiz karar ve kimlik 400; ikinci karar 409 ve NCR yazılmaz; var olan NCR kimliği kararı geri alır', async () => {
    const kayitId = await hatali(await calisanEmir(10), 1);
    const govde = { karar: 'red', ncrKimlik: 'ncr-hp-3', ncrNo: 'NCR-2026-903', ciddiyet: 'Minör' };
    assert.equal((await istek('operator', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, govde)).statusCode, 403);
    assert.equal((await istek('operator', 'GET', '/kalite-merkezi/hatali/bekleyenler')).statusCode, 403);
    assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, { ...govde, karar: 'belki' })).statusCode, 400);
    assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, { ...govde, ncrKimlik: 'boş luk' })).statusCode, 400);

    const ikinciId = await hatali(await calisanEmir(10), 1);
    const cakisan = await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${ikinciId}/karar`, { ...govde, ncrKimlik: 'ncr-hp-1' });
    assert.equal(cakisan.statusCode, 409, cakisan.body);
    const geri = await o().vt.tek<{ karar: string | null }>('SELECT karar FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [ikinciId]);
    assert.equal(geri?.karar, null, 'NCR yazılamayınca karar da geri alınır');

    const ilk = await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, govde);
    assert.equal(ilk.statusCode, 200, ilk.body);
    const ncr = await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', 'ncr-hp-3'));
    assert.deepEqual([ncr?.durum, ncr?.mrb], ['Açık', 'Karar bekliyor'], 'red: MRB sonra verilir');
    const ikinci = await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, { ...govde, ncrKimlik: 'ncr-hp-4' });
    assert.equal(ikinci.statusCode, 409, ikinci.body);
    assert.equal(await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', 'ncr-hp-4')), null);
    assert.equal((await istek('kaliteci', 'POST', '/kalite-merkezi/hatali/2147483647/karar', { ...govde, ncrKimlik: 'ncr-hp-5' })).statusCode, 404);
  });

  // 4694: karardan önce inceleme (kök neden, bulgu, ölçüm). Kaydediş yalnız yeni satır yazar; karar yolu ve stok değişmez.
  const BOS = { kokNeden: null, bulgu: null, olcumler: [] };
  const OLCUM = { ad: 'Dış çap', istenen: '20 h7', alt: '19,979', ust: '20', olculen: '19,95', sonuc: 'uygun_degil' };
  const incele = (kayitId: number, govde: unknown, ad = 'kaliteci') => istek(ad, 'POST', `/kalite-merkezi/hatali/${kayitId}/inceleme`, govde);
  const formu = async (kayitId: number) => {
    const r = await istek('kaliteci', 'GET', `/kalite-merkezi/hatali/${kayitId}`);
    assert.equal(r.statusCode, 200, r.body);
    return kmHataliIncelemeCevabi.parse(r.json());
  };
  const satirSayisi = async (kayitId: number) =>
    (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_hatali_inceleme WHERE hatali_kaydi_id = $1', [kayitId]))!.n;

  test('4694 inceleme: her kaydediş sıraya eklenir, eskisi okunur kalır; bekleyenler işaretlenir; karar verilince ikinci listeye geçer', async () => {
    const kayitId = await hatali(await calisanEmir(10), 2);
    const bos = await formu(kayitId);
    assert.deepEqual([bos.incelemeler, bos.ncrNo, bos.saglam, bos.kayit.adet, bos.kayit.aciklama], [[], null, null, 2, 'uç kırıldı']);
    const isaret = async (yol: string) => kmHataliBekleyenCevabi.parse((await istek('kaliteci', 'GET', `/kalite-merkezi/hatali/${yol}`)).json()).kayitlar.find((k) => k.id === kayitId)?.inceleniyor;
    assert.equal(await isaret('bekleyenler'), false);

    const ilk = await incele(kayitId, { beklenenSira: 0, kokNeden: 'takim', bulgu: ' uç aşınmış ', olcumler: [OLCUM] });
    assert.equal(ilk.statusCode, 200, ilk.body);
    const iki = await incele(kayitId, { ...BOS, beklenenSira: 1, bulgu: 'takım ömrü aşılmış' });
    assert.equal(iki.statusCode, 200, iki.body);
    const f = kmHataliIncelemeCevabi.parse(iki.json());
    assert.deepEqual(f.incelemeler.map((x) => [x.sira, x.kokNeden, x.bulgu, x.olcumler, x.kisiAd]),
      [[1, 'takim', 'uç aşınmış', [OLCUM], 'Deneme kaliteci'], [2, null, 'takım ömrü aşılmış', [], 'Deneme kaliteci']]);
    assert.deepEqual([f.kayit.karar, await isaret('bekleyenler'), await isaret('kararlilar')], [null, true, undefined]);
    const bosaltan = await incele(kayitId, { ...BOS, beklenenSira: 2 });
    assert.equal(bosaltan.statusCode, 200, 'sonraki kaydediş alanı boşaltabilir');
    assert.deepEqual(kmHataliIncelemeCevabi.parse(bosaltan.json()).incelemeler.at(-1)?.bulgu, null);
    assert.equal(await satirSayisi(kayitId), 3);

    const r = await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, {
      karar: 'rework', ncrKimlik: 'ncr-hi-1', ncrNo: 'NCR-2026-931', ciddiyet: 'Minör', inceleme: { ...BOS, beklenenSira: 3, kokNeden: 'tezgah' },
    });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(await isaret('bekleyenler'), true, 'öneri planlama onayına kadar bekleyenlerde kalır');
    await reworkuOnayla(o().vt, kayitId, (yol, govde) => istek('planlama', 'POST', yol, govde));
    const son = await formu(kayitId);
    assert.deepEqual([son.kayit.karar, son.ncrNo, son.incelemeler.at(-1)?.sira, son.incelemeler.at(-1)?.kokNeden], ['rework', 'NCR-2026-931', 4, 'tezgah']);
    assert.deepEqual([await isaret('bekleyenler'), await isaret('kararlilar')], [undefined, true]);
  });

  test('4694 inceleme reddi: eski sıra, boş ilk kayıt, çok uzun ölçüm, listede olmayan kök neden, kararlı ve iptal kayıt, yetkisiz kişi; satır yazılmaz', async () => {
    const kayitId = await hatali(await calisanEmir(10), 1);
    assert.equal((await incele(kayitId, { ...BOS, beklenenSira: 0 })).statusCode, 400, 'boş');
    assert.equal((await incele(kayitId, { ...BOS, beklenenSira: 0, kokNeden: 'hava' })).statusCode, 400);
    const uzun = { ad: 'ş'.repeat(40), istenen: 'ş'.repeat(40), olculen: 'ş'.repeat(40), alt: 'ş'.repeat(20), ust: 'ş'.repeat(20), sonuc: 'uygun' };
    assert.equal((await incele(kayitId, { ...BOS, beklenenSira: 0, olcumler: Array(40).fill(uzun) })).statusCode, 400, 'boyut');
    assert.equal((await incele(kayitId, { ...BOS, beklenenSira: 1, bulgu: 'x' })).statusCode, 409, 'ileri sıra');
    assert.equal((await incele(kayitId, { ...BOS, beklenenSira: 0, bulgu: 'x' }, 'operator')).statusCode, 403);
    assert.equal((await istek('operator', 'GET', `/kalite-merkezi/hatali/${kayitId}`)).statusCode, 403);
    assert.equal((await istek('operator', 'GET', '/kalite-merkezi/hatali/kararlilar')).statusCode, 403);
    assert.equal((await incele(2147483647, { ...BOS, beklenenSira: 0, bulgu: 'x' })).statusCode, 404);
    assert.equal(await satirSayisi(kayitId), 0);

    assert.equal((await incele(kayitId, { ...BOS, beklenenSira: 0, bulgu: 'ilk' })).statusCode, 200);
    assert.equal((await incele(kayitId, { ...BOS, beklenenSira: 0, bulgu: 'görmeden' })).statusCode, 409, 'eski sıra');
    const karar = { karar: 'hurda', ncrKimlik: 'ncr-hi-2', ncrNo: 'NCR-2026-932', ciddiyet: 'Minör' };
    const eski = await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, { ...karar, inceleme: { ...BOS, beklenenSira: 0, bulgu: 'görmeden' } });
    assert.equal(eski.statusCode, 409, eski.body);
    assert.equal((await formu(kayitId)).kayit.karar, null, 'inceleme sırası tutmayınca karar geri alınır');
    assert.equal(await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', 'ncr-hi-2')), null, 'NCR da yok');

    assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, karar)).statusCode, 200);
    const sonra = await incele(kayitId, { ...BOS, beklenenSira: 1, bulgu: 'geç' });
    assert.equal(sonra.statusCode, 409, sonra.body);
    assert.match(sonra.body, /kararı verilmiş/);

    const emirId = await calisanEmir(10);
    const iptalId = await hatali(emirId, 1);
    const iptal = await istek('operator', 'POST', `/uretim-emirleri/${emirId}/hatali-kayitlari/${iptalId}/iptal`, {});
    assert.equal(iptal.statusCode, 200, iptal.body);
    assert.equal((await incele(iptalId, { ...BOS, beklenenSira: 0, bulgu: 'x' })).statusCode, 404);
    assert.equal((await istek('kaliteci', 'GET', `/kalite-merkezi/hatali/${iptalId}`)).statusCode, 404);
  });

  test('4694 PDF bandı kendi beş ayarını taşır, GKK formununkini taşımaz', async () => {
    const kayitId = await hatali(await calisanEmir(10), 1);
    const alanlar = ['dok-no', 'rev-no', 'rev-tarihi', 'gizlilik', 'uyari'];
    await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id)
         SELECT 'kalite-merkezi.' || f || '-' || a, to_jsonb((CASE f WHEN 'gkk-formu' THEN 'GKK-' ELSE 'HTL-' END) || a), $2 FROM unnest(ARRAY['gkk-formu', 'hatali-formu']) f, unnest($1::text[]) a`, [alanlar, yoneticiId]);
    const yukleme = getDocument({ data: new Uint8Array((await istek('kaliteci', 'GET', `/kalite-merkezi/hatali/${kayitId}/pdf`)).rawPayload), verbosity: VerbosityLevel.ERRORS });
    const { items } = await (await (await yukleme.promise).getPage(1)).getTextContent();
    await yukleme.destroy();
    const yazi = items.map((x) => ('str' in x ? x.str : '')).join(' ');
    for (const a of alanlar) assert.ok(yazi.includes(`HTL-${a}`), `${a}: ${yazi}`);
    assert.ok(!yazi.includes('GKK-'), yazi);
  });

  test('4694 PDF: kararlı ve kararsız kayıt basılır, dosya adı lot ya da emir no; bağlı kanıtın adı okunur; iptal ve olmayan kayıt 404, yetkisiz 403', async () => {
    const emirId = await calisanEmir(10);
    const kayitId = await hatali(emirId, 1);
    const emirNo = (await formu(kayitId)).kayit.uretimEmri.emirNo;
    const pdf = (id: number, ad = 'kaliteci') => istek(ad, 'GET', `/kalite-merkezi/hatali/${id}/pdf`);
    const r = await pdf(kayitId);
    assert.equal(r.statusCode, 200, r.body.slice(0, 200));
    assert.equal(r.headers['content-type'], 'application/pdf');
    assert.equal(r.rawPayload.subarray(0, 5).toString(), '%PDF-');
    assert.ok(String(r.headers['content-disposition']).includes(`Hatali-${emirNo}-${kayitId}.pdf`), String(r.headers['content-disposition']));
    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, degistiren_id, govde) SELECT 'belge', 'pdf-' || x.k, $2::int, jsonb_build_object('ad', x.ad, 'tarih', '2026-01-01', 'bagli', jsonb_build_object('col', x.col, 'id', x.id))
         FROM (VALUES ('1', 'yuzey.jpg', 'hatali', $1::text), ('2', 'baska.jpg', 'hatali', '0'), ('3', 'ncr.jpg', 'ncr', $1::text)) AS x(k, ad, col, id)`, [String(kayitId), yoneticiId]);
    assert.deepEqual(await o().vt.tx((db) => sorgular.bagliBelgeAdlari(db, 'hatali', String(kayitId))), ['yuzey.jpg']);
    assert.equal((await pdf(kayitId, 'operator')).statusCode, 403);
    assert.equal((await pdf(2_000_000_000)).statusCode, 404);
    const iptalId = await hatali(emirId, 1);
    assert.equal((await istek('operator', 'POST', `/uretim-emirleri/${emirId}/hatali-kayitlari/${iptalId}/iptal`, {})).statusCode, 200);
    assert.equal((await pdf(iptalId)).statusCode, 404);
  });

  test('4694 hazır ölçüler: parçanın etkin teknik resmindeki balonlar, kritik önce; kaldırılan balon ve eski resim gelmez; resimsiz parçada boş', async () => {
    const kayitId = await hatali(await calisanEmir(10), 1);
    assert.deepEqual((await formu(kayitId)).hazirOlculer, []);
    const belgeNo = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('Deneme resim', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
    const resim = async (aktif: boolean) => {
      const ozet = randomUUID().replaceAll('-', '').repeat(2);
      await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", [ozet, yoneticiId]);
      return (await o().sahip.tek<{ id: number }>(
        `INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, aktif, ekleyen_id, guncelleyen_id)
         VALUES ($1, 'resim', $2, $3, 'Deneme resim', $4, $5, $5) RETURNING id`, [urunNo, belgeNo, ozet, aktif, yoneticiId]))!.id;
    };
    const balon = (resimId: number, no: number, x: { nominal: string; tolerans?: string; alt?: string; ust?: string; tanim?: string; kritik?: boolean; aktif?: boolean }) => o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, tolerans, alt, ust, tanim, kritik, aktif, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [resimId, no, x.nominal, x.tolerans ?? null, x.alt ?? null, x.ust ?? null, x.tanim ?? null, x.kritik ?? false, x.aktif ?? true, yoneticiId]);
    const guncel = await resim(true);
    await balon(guncel, 1, { nominal: '62', tolerans: '±0,1', alt: '61.9', ust: '62.1' });
    await balon(guncel, 2, { nominal: 'Ø40 h9', alt: '39.938', ust: '40', tanim: 'Dış çap', kritik: true });
    await balon(guncel, 3, { nominal: '5', aktif: false });
    await balon(await resim(false), 1, { nominal: '99' });
    assert.deepEqual((await formu(kayitId)).hazirOlculer, [
      { ad: 'Balon 2 Dış çap', deger: 'Ø40 h9', alt: '39.938', ust: '40' }, { ad: 'Balon 1', deger: '62 ±0,1', alt: '61.9', ust: '62.1' },
    ]);
  });

  test('4694 hazır ölçü satırları: aynı ad sayıyla ayrılır, metin kaydın sınırında kalır, kart ölçüsü önce gelir, en çok 30 satır', () => {
    const b = (no: number, ek: object = {}) => ({ no, nominal: '10', tolerans: null, alt: null, ust: null, tanim: null, ...ek });
    const l = hazirOlculer([{ ad: 'Çap', deger: '40 mm' }], [b(1), b(1, { alt: '9.9' }), b(2, { tanim: 'x'.repeat(120), nominal: 'y'.repeat(80) })]);
    assert.deepEqual(l.slice(0, 3), [
      { ad: 'Çap', deger: '40 mm', alt: null, ust: null }, { ad: 'Balon 1', deger: '10', alt: null, ust: null }, { ad: 'Balon 1 (2)', deger: '10', alt: '9.9', ust: null },
    ]);
    assert.ok(l[3]!.ad.length <= 40 && l[3]!.deger.length === 40);
    assert.equal(hazirOlculer([], Array.from({ length: 50 }, (_, i) => b(i + 1))).length, HAZIR_OLCU_SINIRI);
  });

  test('4694 inceleme satırı değiştirilmez ve silinmez; yinelenen istek ikinci satır yazmaz', async () => {
    const kayitId = await hatali(await calisanEmir(10), 1);
    const kimlik = randomUUID();
    const govde = { ...BOS, beklenenSira: 0, bulgu: 'bir kez' };
    for (let i = 0; i < 2; i += 1) assert.equal((await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/inceleme`, govde, kimlik)).statusCode, 200);
    assert.equal(await satirSayisi(kayitId), 1);
    await assert.rejects(o().sahip.sorgu("UPDATE kalite_merkezi_hatali_inceleme SET bulgu = 'x' WHERE hatali_kaydi_id = $1", [kayitId]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM kalite_merkezi_hatali_inceleme WHERE hatali_kaydi_id = $1', [kayitId]));
  });

  // Risk D5 (a): inceleme kaydı paylaşımlı kilitler; karar onu bekler, önce biten kararı inceleme görür.
  test('4694 aynı anda: süren incelemeyi karar bekler ve sonra yazılır; süren karardan sonra inceleme 409; iki incelemeden biri 409', async () => {
    const bekle = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
    const kayitId = await hatali(await calisanEmir(10), 1);
    let kararBitti = false;
    let karar: ReturnType<typeof istek> | undefined;
    await o().vt.tx(async (db) => {
      await hataliIncele(db, yoneticiId, kayitId, { ...BOS, beklenenSira: 0, bulgu: 'önce' });
      karar = istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, { karar: 'red', ncrKimlik: 'ncr-hi-3', ncrNo: 'NCR-2026-933', ciddiyet: 'Minör' });
      void karar.then(() => { kararBitti = true; });
      await bekle(600);
      assert.equal(kararBitti, false, 'karar incelemeyi bekler');
    });
    assert.equal((await karar!).statusCode, 200);
    const f = await formu(kayitId);
    assert.deepEqual([f.kayit.karar, f.incelemeler.length], ['red', 1]);

    const ikinciId = await hatali(await calisanEmir(10), 1);
    const kaliteci = await o().vt.tx(async (db) => kullaniciYukle(db, (await db.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme kaliteci'"))!.id));
    let inceleme: ReturnType<typeof istek> | undefined;
    await o().vt.tx(async (db) => {
      await hataliKarari(db, kaliteci!, ikinciId, { karar: 'red', ncrKimlik: 'ncr-hi-4', ncrNo: 'NCR-2026-934', ciddiyet: 'Majör', not: null });
      inceleme = incele(ikinciId, { ...BOS, beklenenSira: 0, bulgu: 'geç' });
      void inceleme.then(() => undefined);
      await bekle(600);
    });
    assert.equal((await inceleme!).statusCode, 409);
    assert.equal(await satirSayisi(ikinciId), 0);

    const ucuncuId = await hatali(await calisanEmir(10), 1);
    const ikisi = await Promise.all([1, 2].map((n) => incele(ucuncuId, { ...BOS, beklenenSira: 0, bulgu: `ekran ${n}` })));
    assert.deepEqual(ikisi.map((x) => x.statusCode).sort(), [200, 409]);
    assert.equal(await satirSayisi(ucuncuId), 1);
  });

  test('4694 benzer hatalar: önceki 90 gün; aynı parçanın aynı operasyonu ile aynı makine ve neden ayrı sayılır; kendisi, iptal ve sonraki kayıt sayılmaz', async () => {
    const ilkEmir = await calisanEmir(10);
    const ilk = await hatali(ilkEmir, 2);
    const once = (await formu(ilk)).benzer;
    const ikinci = await hatali(ilkEmir, 1);
    const ucuncu = await hatali(await calisanEmir(10), 3);
    const [b, c] = [(await formu(ikinci)).benzer, (await formu(ucuncu)).benzer];
    assert.deepEqual([b.parcaOperasyon.kayit - once.parcaOperasyon.kayit, b.parcaOperasyon.adet - once.parcaOperasyon.adet], [1, 2]);
    assert.deepEqual([b.makineNeden?.kayit, b.makineNeden?.adet], [1, 2], 'yalnız bu makinenin ilk kaydı');
    assert.equal(b.makineNeden?.sonZaman, (await formu(ilk)).kayit.zaman);
    assert.deepEqual([c.makineNeden?.kayit, c.makineNeden?.sonZaman], [0, null], 'başka makine');
    assert.equal(c.parcaOperasyon.kayit - once.parcaOperasyon.kayit, 2);
    const iptal = await istek('operator', 'POST', `/uretim-emirleri/${ilkEmir}/hatali-kayitlari/${ikinci}/iptal`, {});
    assert.equal(iptal.statusCode, 200, iptal.body);
    assert.equal((await formu(ucuncu)).benzer.parcaOperasyon.kayit - once.parcaOperasyon.kayit, 1, 'iptal sayılmaz');
  });

  // 1074 a-netleştirme: NCR emre kaynak bağıyla bağlanır; emir ve lot alanı boş kalır, karantina istenmez (1043 a). Bağı yalnız sunucu yazar.
  test('1074: hatalı parça NCR\'si emre karantinasız bağlanır, kapanışın NCR maddesi onu okur; genel yazma bağı değiştiremez ve düşüremez', async () => {
    const emirId = await calisanEmir(10);
    const kayitId = await hatali(emirId, 1);
    const r = await istek('kaliteci', 'POST', `/kalite-merkezi/hatali/${kayitId}/karar`, { karar: 'red', ncrKimlik: 'ncr-hp-10', ncrNo: 'NCR-2026-910', ciddiyet: 'Minör' });
    assert.equal(r.statusCode, 200, r.body);
    const ncr = await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', 'ncr-hp-10'));
    assert.deepEqual([ncr?.[KAYNAK_EMIR_ALANI], ncr?.emir, ncr?.lot, ncr?.durum], [emirId, '', '', 'Açık']);
    const karantina = await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM kalite_merkezi_karantina WHERE ncr_kimlik = 'ncr-hp-10'");
    assert.equal(karantina?.n, 0, 'karantina istenmez');
    assert.deepEqual(await o().vt.tx((db) => kapanisNcrDurumu(db, emirId)), { durum: 'eksik', ayrinti: '1 açık NCR: NCR-2026-910' });

    const surum = async () => (await o().vt.tek<{ surum: number }>("SELECT surum::int AS surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = 'ncr-hp-10'"))!.surum;
    const { [KAYNAK_EMIR_ALANI]: _bag, ...bagsiz } = ncr!;
    for (const govde of [bagsiz, { ...bagsiz, [KAYNAK_EMIR_ALANI]: emirId + 1000 }, { ...bagsiz, [KAYNAK_EMIR_ALANI]: 'x' }]) {
      const y = await istek('kaliteci', 'POST', '/kalite-merkezi/kayitlar/ncr/ncr-hp-10/yaz', { govde: { ...govde, tanim: 'düzeltildi' }, surum: await surum() });
      assert.equal(y.statusCode, 200, y.body);
      assert.equal((await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', 'ncr-hp-10')))?.[KAYNAK_EMIR_ALANI], emirId, JSON.stringify(govde[KAYNAK_EMIR_ALANI]));
    }
    const yeni = await istek('kaliteci', 'POST', '/kalite-merkezi/kayitlar/ncr/ncr-hp-11/yaz', {
      govde: { no: 'NCR-2026-911', durum: 'Açık', [KAYNAK_EMIR_ALANI]: emirId }, surum: null,
    });
    assert.equal(yeni.statusCode, 200, yeni.body);
    assert.equal(Object.hasOwn((await o().vt.tx((db) => sorgular.kayitGovdesi(db, 'ncr', 'ncr-hp-11'))) ?? {}, KAYNAK_EMIR_ALANI), false, 'elle açılan NCR bağ yazamaz');

    const kapat = await istek('kaliteci', 'POST', '/kalite-merkezi/kayitlar/ncr/ncr-hp-10/onayla', {
      govde: { ...bagsiz, durum: 'Kapalı', mrb: 'Hurda' }, surum: await surum(),
    });
    assert.equal(kapat.statusCode, 200, kapat.body);
    assert.deepEqual(await o().vt.tx((db) => kapanisNcrDurumu(db, emirId)), { durum: 'tamam', ayrinti: '1 NCR kapandı' });
    assert.equal(await o().vt.tx((db) => kapanisNcrDurumu(db, 2147483647)), null, 'tanınmayan emir');
  });

  test('5364: bu dosyadaki her kayıt yazmasının izi vardır, izi yazan kaydı yazandır', async () => {
    assert.ok(await izleriDenetle(ortam!, ['belge/pdf-1', 'belge/pdf-2', 'belge/pdf-3', 'ncr/ncr-sira-elle']) > 0);
  });
});
