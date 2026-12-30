import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KmIlkParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adimKararSayaclari, adimliEmirAyrintisi, emirBaslat, emirBitir, emirIptalEt, emirNolari, emirSayim, kararSayaclari, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { adimIlkParcaKararlari, ilkParcaKarari, ilkParcaKararlari } from './disari.ts';
import { emrinSonOlcumu } from './ilk-parca-olcusu/sorgular.ts';
import { cevapBekleyenler, olcumuCevapla } from './olcum-cevabi/servis.ts';
import { olcumIsleri } from './olcum-isleri/servis.ts';
import { numuneOlcumleri as ppapNumuneOlcumleri } from './ppap/sorgular.ts';
import { ilkParcaBekleyenListesi } from './servis.ts';
import { emirOlcumleri, emirOlcumSayaclari } from './sorgular.ts';
import { numuneIste, numuneKarari, olcumYaz } from './studyo.ts';
import { resimOlcumleri } from './yeterlilik/sorgular.ts';

// Bu dosyadaki emirlerin kontrol planı yoktur; ölçüsüz onay ve her ret gerekçe ister (4901).
const GEREKCE = 'Deneme gerekçesi';
const SESSIZ = { uyar: () => undefined, bilgi: () => undefined, hata: () => undefined };

// 229 a: ilk parça kararı Kalite Merkezi'nden çıkar; emrin karar bekleyen sayımı onayda sağlama, retde redde geçer.
describe('Kalite Merkezi ilk parça kararı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let operator: Kullanici;
  let planlama: Kullanici;
  let tipId = 0;
  let urunNo = 0;
  let urunSirasi = 0;
  let sayac = 0;
  let revizyonId = 0;
  let denemeProjeId = 0;
  let app: FastifyInstance;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function kisi(kullaniciAdi: string, rolKodu: string): Promise<Kullanici> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: 'dogru-parola-1' });
      await rolAta(db, yoneticiId, yeni, rol!.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu!.id);
      return kullaniciYukle(db, yeni);
    });
    return k!;
  }

  async function baslamisEmir(ikinciAdim = false, urun = { no: urunNo, revizyonId }, basla = true): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KMF${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`KMFI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id],
    );
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist?.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KMFM${sayac}`, 'Tezgah', ist?.id]);
    const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, planlama, {
      projeId: denemeProjeId, malzemeNo: urun.no, adet: 10, teslim: null, kaynakRotaRevizyonId: urun.revizyonId,
      isEmirleri: [1, ...(ikinciAdim ? [2] : [])].map((sira) => ({
        sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine' as const, id: m!.id }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      })),
    }));
    if (basla) await o().vt.tx((db) => emirBaslat(db, operator, uretimEmriId));
    return uretimEmriId;
  }

  async function urunKur(): Promise<{ no: number; revizyonId: number }> {
    const sira = (urunSirasi += 1);
    const { no } = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($3, 'mamul', 'KMF-DNM-', $4, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: `kmf-dnm-${sira}`, com: { ad: 'Deneme mamul' } }), yoneticiId, `kmf-dnm-${sira}`, sira],
    ))!;
    // Emrin kaynak revizyonu gerçek bir rota revizyonu olmalıdır; iptal durumu açık revizyonun tekil dizinine çakışmaz.
    const revizyon = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [no, yoneticiId],
    ))!.id;
    return { no, revizyonId: revizyon };
  }

  // 4901: üç balonlu (ikisi sınırlı, biri nitel) resim ve Op 10 ile Op 20'de kapılı ilk parça planı; değerler uydurmadır.
  async function planliUrun(): Promise<{ no: number; revizyonId: number; balonlar: [number, number, number] }> {
    const urun = await urunKur();
    const ozet = createHash('sha256').update(`km-ilk-${urun.no}`).digest('hex');
    await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, yoneticiId]);
    const belge = (await o().sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('Deneme resmi', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
    const resim = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'Deneme resmi', $4, $4) RETURNING id",
      [urun.no, belge, ozet, yoneticiId]))!.id;
    const balon = async (sira: number, alt: string | null, ust: string | null) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, 'Ø10', $3, $4, $5) RETURNING id", [resim, sira, alt, ust, yoneticiId]))!.id;
    for (const op of [10, 20]) {
      await o().sahip.sorgu(
        `INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id)
         VALUES ($1, $2, '[{"kimlik":"i","ne":"ilk","kapi":true,"kim":["kalite"],"balonlar":"hepsi"}]'::jsonb, $3)`, [urun.no, op, yoneticiId]);
    }
    return { ...urun, balonlar: [await balon(1, '9.95', '10.05'), await balon(2, '4.9', '5.1'), await balon(3, null, null)] };
  }
  // Ölçüm, terminalin ve Kalite Merkezi'nin yazdığı uçla: opun numunesine girilir.
  async function olc(emir: number, opNo: number, degerler: readonly { balonId: number; deger?: string; nitel?: 'gecer' | 'gecmez' }[]): Promise<void> {
    await o().vt.tx(async (db) => {
      const { id } = await numuneIste(db, yoneticiId, { uretimEmriId: emir, opNo, balonlar: degerler.map((d) => d.balonId), neden: 'İlk parça' });
      await olcumYaz(db, yoneticiId, 'kalite', { uretimEmriId: emir, numuneId: id, olcumler: [...degerler] });
    });
  }
  const sonKarar = (emir: number) => o().vt.tek<{ karar: string; adet: number; gerekce: string | null; durum: string | null; eksik: number | null; sinirDisi: number | null }>(
    `SELECT karar, adet, gerekce, olcu_durumu AS durum, eksik_olcu AS eksik, sinir_disi_olcu AS "sinirDisi"
       FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1`, [emir]);
  const listedekiOlcu = async (emir: number) => (await o().vt.tx((db) => ilkParcaBekleyenListesi(db))).emirler.find((e) => e.uretimEmriId === emir)?.olcu;

  const kararBekleyen = (id: number, adet: number) =>
    o().vt.tx((db) => emirSayim(db, operator, id, { tur: 'saglam', adet }, { kararBekliyor: true }));
  const sayaclar = (id: number) => o().vt.tx(async (db) => (await kararSayaclari(db, [id])).get(id));

  before(async () => {
    ortam = await testVeritabaniKur('km_ilk_parca');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('KALITE.IPK', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    operator = await kisi('operator', 'operator');
    planlama = await kisi('planlama', 'planlama_proje');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KMF-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KMF-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const urun = await urunKur();
    urunNo = urun.no;
    revizyonId = urun.revizyonId;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('KM-K229 onay karar bekleyeni sağlama, ret redde geçirir; bekleyen yoksa adet sıfırdır', async () => {
    const onaylanan = await baslamisEmir();
    await kararBekleyen(onaylanan, 4);
    assert.deepEqual(await sayaclar(onaylanan), { kararBekliyor: 4, red: 0 });
    assert.deepEqual(await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, onaylanan, 'onay', null, GEREKCE)), { adet: 4 });
    assert.deepEqual(await sayaclar(onaylanan), { kararBekliyor: 0, red: 0 });
    assert.deepEqual(await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, onaylanan, 'onay', null, GEREKCE)), { adet: 0 }, 'bekleyen kalmadı');

    const reddedilen = await baslamisEmir();
    await kararBekleyen(reddedilen, 3);
    assert.deepEqual(await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, reddedilen, 'ret', null, GEREKCE)), { adet: 3 });
    assert.deepEqual(await sayaclar(reddedilen), { kararBekliyor: 0, red: 3 });
  });

  // Karar ucu (denetim #12): ilk parça kararını Kalite Merkezi'nde onay yetkisi olan verir; operatörün kendi sayımı karar değildir.
  test('KM-K229 karar ucu: onay yetkisi olan kararı verir, yetkisiz 403; geçersiz karar 400', async () => {
    const cerez = async (kullaniciAdi: string): Promise<string> => {
      const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: 'dogru-parola-1' } });
      assert.equal(r.statusCode, 200, r.body);
      return String(r.headers['set-cookie']).split(';')[0] ?? '';
    };
    await kisi('kaliteci', 'kalite');
    const kalite = await cerez('kaliteci');
    const opr = await cerez('operator');
    const emir = await baslamisEmir();
    await kararBekleyen(emir, 2);
    const karar = (c: string, govde: unknown, kimlik = randomUUID()) => app.inject({
      method: 'POST', url: `/api/kalite-merkezi/ilk-parca/${emir}/karar`, headers: { cookie: c, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: govde as object,
    });

    assert.equal((await karar(opr, { karar: 'onay' })).statusCode, 403);
    assert.equal((await karar(kalite, { karar: 'belki' })).statusCode, 400);
    assert.deepEqual(await sayaclar(emir), { kararBekliyor: 2, red: 0 }, 'reddedilen istek sayımı değiştirmez');
    const r = await karar(kalite, { karar: 'ret', gerekce: GEREKCE });
    assert.equal(r.statusCode, 200, r.body);
    // 5678: kararla durumu değişen stok satırının etiketi cevapla gelir, ekran onu basar.
    const { adet, uyari, etiketler } = r.json() as KmIlkParcaCevabi;
    assert.deepEqual([adet, uyari, etiketler?.map((e) => e.tur)], [2, undefined, ['kalite-durum']]);
    assert.deepEqual(await sayaclar(emir), { kararBekliyor: 0, red: 2 });
  });

  // 551 a: cevabı kaybolan kararın yinelemesi deftere ikinci karar yazmaz, ilk cevabı alır; kimliksiz karar reddedilir.
  test('KM-K229 karar ucu tekrar korumalı: aynı istek kimliğiyle yinelenen karar tek satır yazar; kimliksiz istek 400', async () => {
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'kaliteci', parola: 'dogru-parola-1' } });
    assert.equal(giris.statusCode, 200, giris.body);
    const kalite = String(giris.headers['set-cookie']).split(';')[0] ?? '';
    const emir = await baslamisEmir();
    await kararBekleyen(emir, 3);
    const gonder = (kimlik?: string) => app.inject({
      method: 'POST', url: `/api/kalite-merkezi/ilk-parca/${emir}/karar`, payload: { karar: 'onay', gerekce: GEREKCE },
      headers: { cookie: kalite, ...(kimlik === undefined ? {} : { [ISTEK_KIMLIGI_BASLIGI]: kimlik }) },
    });
    assert.equal((await gonder()).statusCode, 400);
    const kimlik = randomUUID();
    const ilk = await gonder(kimlik);
    const yineleme = await gonder(kimlik);
    assert.equal(ilk.statusCode, 200, ilk.body);
    assert.equal((yineleme.json() as KmIlkParcaCevabi).adet, 3);
    assert.deepEqual([yineleme.statusCode, yineleme.json()], [200, ilk.json()]);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = $1', [emir]))!.n, 1);
  });

  // Arkon'un kapısı KM'nin kararını okur (denetim #12): emir başına son karar; kararsız emir haritada yoktur.
  test('KM-K229 karar defteri: her karar yazılır, okuyucu emir başına son kararı verir; bekleyen olmasa da karar tutulur', async () => {
    const emir = await baslamisEmir();
    const kararsiz = await baslamisEmir();
    assert.deepEqual(await o().vt.tx((db) => ilkParcaKararlari(db, [])), new Map());
    await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, emir, 'ret', null, GEREKCE));
    await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, emir, 'onay', null, GEREKCE));
    const kararlar = await o().vt.tx((db) => ilkParcaKararlari(db, [emir, kararsiz]));
    assert.deepEqual([...kararlar.keys()], [emir]);
    const son = kararlar.get(emir)!;
    assert.deepEqual({ karar: son.karar, kisiId: son.kisiId }, { karar: 'onay', kisiId: yoneticiId });
    assert.ok(!Number.isNaN(Date.parse(son.zaman)), son.zaman);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = $1', [emir]))!.n, 2);
  });

  // 325 a: Kalite Merkezi ekranı karar bekleyen emirleri bu uçtan listeler; karar verilince emir listeden düşer.
  test('KM-K325 bekleyenler: karar bekleyen sayımı olan açık emirler adetle gelir, karar verilince düşer; yetkisiz 403', async () => {
    const cerez = async (kullaniciAdi: string): Promise<string> => {
      const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: 'dogru-parola-1' } });
      assert.equal(r.statusCode, 200, r.body);
      return String(r.headers['set-cookie']).split(';')[0] ?? '';
    };
    await kisi('kaliteci325', 'kalite');
    const kalite = await cerez('kaliteci325');
    const opr = await cerez('operator');
    const bekleyenler = async (c: string) => app.inject({ method: 'GET', url: '/api/kalite-merkezi/ilk-parca/bekleyenler', headers: { cookie: c } });
    const bos = await bekleyenler(kalite);
    assert.equal(bos.statusCode, 200, bos.body);
    const onceki = (bos.json() as { emirler: { uretimEmriId: number }[] }).emirler.length;

    const bekleyen = await baslamisEmir();
    const sayimsiz = await baslamisEmir();
    await kararBekleyen(bekleyen, 4);
    const no = (await o().vt.tx((db) => emirNolari(db, [bekleyen]))).get(bekleyen)!;
    const r = await bekleyenler(kalite);
    assert.equal(r.statusCode, 200, r.body);
    const liste = (r.json() as { emirler: { uretimEmriId: number; emirNo: string; adet: number; kararBekleyenAdet: number }[] }).emirler;
    assert.equal(liste.length, onceki + 1, 'yalnız karar bekleyen emir eklenir');
    assert.ok(!liste.some((e) => e.uretimEmriId === sayimsiz), 'sayımı olmayan emir listede yok');
    const satir = liste.find((e) => e.uretimEmriId === bekleyen);
    assert.deepEqual(satir && { emirNo: satir.emirNo, adet: satir.adet, kararBekleyenAdet: satir.kararBekleyenAdet }, { emirNo: no, adet: 10, kararBekleyenAdet: 4 });

    assert.equal((await bekleyenler(opr)).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: '/api/kalite-merkezi/ilk-parca/bekleyenler' })).statusCode, 401);
    const karar = await app.inject({
      method: 'POST', url: `/api/kalite-merkezi/ilk-parca/${bekleyen}/karar`, headers: { cookie: kalite, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: { karar: 'onay', gerekce: GEREKCE },
    });
    assert.equal(karar.statusCode, 200, karar.body);
    const sonra = (await bekleyenler(kalite)).json() as { emirler: { uretimEmriId: number }[] };
    assert.ok(!sonra.emirler.some((e) => e.uretimEmriId === bekleyen), 'karar verilen emir listeden düştü');
    assert.equal(sonra.emirler.length, onceki);
  });

  // 4471 D3 (Risk U1, Test T32/T40): "İlk parça kararı beklerken bitirme" Uyarır iken son adım biter, emir biter; bekleyen Kalite Merkezi
  // listesinde kalır ve bitmiş emirde karar verilir. Durdurur'da bugünkü ret; bekleyeni olmayan bitmiş emir listeye girmez.
  test('4471 D3 Uyarır: bekleyenle biten emir bekleyenler listesinde kalır, kararla düşer (ret redde); Durdurur reddeder', async () => {
    const AYAR = 'uretim-emirleri.terminal-ilk-parca-bitirme';
    const ayar = (deger: string) => o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`,
      [AYAR, deger, yoneticiId]);
    const listede = async (id: number) =>
      (await o().vt.tx((db) => ilkParcaBekleyenListesi(db))).emirler.filter((e) => e.uretimEmriId === id).map((e) => e.kararBekleyenAdet);
    try {
      await ayar('durdur');
      const durdurulan = await baslamisEmir();
      await kararBekleyen(durdurulan, 2);
      await assert.rejects(o().vt.tx((db) => emirBitir(db, operator, durdurulan)), /ilk parça kararı bekliyor/);

      await ayar('gec');
      const emir = await baslamisEmir();
      await kararBekleyen(emir, 2);
      const r = await o().vt.tx((db) => emirBitir(db, operator, emir));
      assert.equal(r.emir.durum, 'bitti');
      assert.match(r.uyari ?? '', /^Adım bitti; 2 parça Kalite Merkezi kararını bekliyor/);
      assert.deepEqual(await listede(emir), [2], 'bitmiş emrin bekleyeni listede');
      const bitmisBekleyensiz = await baslamisEmir();
      await o().vt.tx((db) => emirBitir(db, operator, bitmisBekleyensiz));
      assert.deepEqual(await listede(bitmisBekleyensiz), [], 'bekleyeni olmayan bitmiş emir listede yok');
      assert.deepEqual(await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, emir, 'ret', null, GEREKCE)), { adet: 2 });
      assert.deepEqual(await sayaclar(emir), { kararBekliyor: 0, red: 2 });
      assert.deepEqual(await listede(emir), [], 'karar verilince düşer');
    } finally { await ayar('durdur'); }
  });

  // 744 a, 756 a: karar adımındır. Op10'un kararı Op20'nin bekleyenini kapatmaz ve Op20'ye sayılmaz; başka emrin adımı reddedilir.
  test('KM-K744 adım başına karar: karar yalnız kendi adımının bekleyenini kapatır, adıma yazılır; bekleyenler OP ile gelir; başka emrin adımı 400', async () => {
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'kaliteci', parola: 'dogru-parola-1' } });
    assert.equal(giris.statusCode, 200, giris.body);
    const kalite = String(giris.headers['set-cookie']).split(';')[0] ?? '';
    const emir = await baslamisEmir(true);
    const baska = await baslamisEmir();
    const adimlar = async (id: number) => (await o().vt.tx((db) => adimliEmirAyrintisi(db, id)))!.isEmirleri.map((i) => i.id);
    const [op10, op20] = await adimlar(emir) as [number, number];
    const [baskaOp10] = await adimlar(baska) as [number];
    const say = (adet: number) => o().vt.tx((db) => emirSayim(db, operator, emir, { tur: 'saglam', adet }, { ilkParca: 'gerekli' }));
    const karar = (govde: unknown) => app.inject({
      method: 'POST', url: `/api/kalite-merkezi/ilk-parca/${emir}/karar`, headers: { cookie: kalite, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: govde as object,
    });
    const bekleyen = async () => (await o().vt.tx((db) => adimKararSayaclari(db, [emir]))).get(emir)?.map((x) => [x.opNo, x.kararBekliyor]);

    await say(2);
    const r10 = await karar({ karar: 'onay', isEmriId: op10, gerekce: GEREKCE });
    assert.deepEqual([r10.statusCode, r10.json()], [200, { adet: 2 }]);
    await o().vt.tx((db) => emirBitir(db, operator, emir, undefined, undefined, op10));
    await o().vt.tx((db) => emirBaslat(db, operator, emir, undefined, undefined, op20));
    await say(3);
    assert.deepEqual(await bekleyen(), [[10, 0], [20, 3]], 'Op20 kendi kararını bekler');
    const liste = (await app.inject({ method: 'GET', url: '/api/kalite-merkezi/ilk-parca/bekleyenler', headers: { cookie: kalite } })).json() as {
      emirler: { uretimEmriId: number; isEmriId: number | null; opNo: number | null; kararBekleyenAdet: number }[];
    };
    assert.deepEqual(liste.emirler.filter((e) => e.uretimEmriId === emir).map((e) => [e.isEmriId, e.opNo, e.kararBekleyenAdet]), [[op20, 20, 3]]);
    assert.deepEqual((await o().vt.tx((db) => adimIlkParcaKararlari(db, [op10, op20]))).get(op20), undefined, 'Op10 onayı Op20 kararı değildir');
    assert.equal((await karar({ karar: 'onay', isEmriId: baskaOp10, gerekce: GEREKCE })).statusCode, 400, 'başka emrin adımı');
    assert.equal((await karar({ karar: 'onay', isEmriId: 0, gerekce: GEREKCE })).statusCode, 400);
    assert.deepEqual(await bekleyen(), [[10, 0], [20, 3]], 'reddedilen karar sayımı değiştirmez');
    const r20 = await karar({ karar: 'ret', isEmriId: op20, gerekce: GEREKCE });
    const c20 = r20.json() as KmIlkParcaCevabi;
    assert.deepEqual([r20.statusCode, c20.adet, c20.uyari], [200, 3, undefined]);
    const kararlar = await o().vt.tx((db) => adimIlkParcaKararlari(db, [op10, op20, op10]));
    assert.deepEqual([...kararlar].map(([id, k]) => [id, k.karar, k.kisiId !== null]).sort(), [[op10, 'onay', true], [op20, 'ret', true]].sort());
    assert.equal((await o().vt.tx((db) => adimIlkParcaKararlari(db, []))).size, 0);
    // 756 a: iş emirsiz (eski) karar hiçbir adıma sayılmaz.
    await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, baska, 'onay', null, GEREKCE));
    assert.equal((await o().vt.tx((db) => adimIlkParcaKararlari(db, [baskaOp10]))).size, 0);
    assert.deepEqual(await o().vt.sorgu<{ isEmriId: number | null; karar: string }>(
      'SELECT is_emri_id AS "isEmriId", karar FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = $1 ORDER BY id', [emir]),
    [{ isEmriId: op10, karar: 'onay' }, { isEmriId: op20, karar: 'ret' }]);
  });

  // 4901: kapılı ilk parça ölçüleri tam ve uygunsa onay tek dokunuştur; değilse gerekçe ister ve gerekçe kayıtta kalır.
  test('4901 ölçü durumu: eksik ve sınır dışı onay gerekçesiz 400 ve hiçbir şey yazmaz; tam olunca gerekçesiz geçer; liste durumu ve ölçeni gösterir', async () => {
    const urun = await planliUrun();
    const [cap, boy, dis] = urun.balonlar;
    const emir = await baslamisEmir(false, urun);
    await kararBekleyen(emir, 4);
    const onayla = (gerekce: string | null = null) => o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, emir, 'onay', null, gerekce));
    assert.deepEqual(await listedekiOlcu(emir), { durum: 'eksik', beklenen: 3, girilen: 0, sinirDisi: 0, gerekceGerekli: true, olcen: null, sonOlcumId: null });
    await assert.rejects(onayla(), /0\/3 ölçü girildi: onay için gerekçe yazın/);
    await olc(emir, 10, [{ balonId: cap, deger: '10.30' }, { balonId: boy, deger: '5.0' }]);
    await assert.rejects(onayla(), /2\/3 ölçü girildi, 1 ölçü sınır dışı/);
    assert.deepEqual(await sayaclar(emir), { kararBekliyor: 4, red: 0 }, 'reddedilen onay sayımı değiştirmez');
    assert.equal(await sonKarar(emir), null, 'reddedilen onay deftere yazılmaz');
    await olc(emir, 10, [{ balonId: cap, deger: '10.01' }, { balonId: dis, nitel: 'gecer' }]);
    const { sonOlcumId, ...tamOlcu } = (await listedekiOlcu(emir))!;
    assert.ok(sonOlcumId! > 0);
    assert.deepEqual(tamOlcu, { durum: 'tam', beklenen: 3, girilen: 3, sinirDisi: 0, gerekceGerekli: false, olcen: 'Deneme Yönetici' });
    assert.deepEqual(await onayla(), { adet: 4 });
    assert.deepEqual(await sonKarar(emir), { karar: 'onay', adet: 4, gerekce: null, durum: 'tam', eksik: 0, sinirDisi: 0 });

    const gerekceli = await baslamisEmir(false, urun);
    await kararBekleyen(gerekceli, 2);
    await olc(gerekceli, 10, [{ balonId: cap, deger: '10.30' }]);
    assert.deepEqual(await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, gerekceli, 'onay', null, 'Müşteri kabul etti')), { adet: 2 });
    assert.deepEqual(await sonKarar(gerekceli), { karar: 'onay', adet: 2, gerekce: 'Müşteri kabul etti', durum: 'sinirDisi', eksik: 2, sinirDisi: 1 });
  });

  test('4901 dönem: karardan önceki ölçü yeni ilk parçaya sayılmaz; bekleyeni olmayan karar dönem başlatmaz; göçten önceki kararda sınır zamandır', async () => {
    const urun = await planliUrun();
    const tam = urun.balonlar.map((balonId, i) => (i === 2 ? { balonId, nitel: 'gecer' as const } : { balonId, deger: i === 0 ? '10' : '5' }));
    const emir = await baslamisEmir(false, urun);
    await olc(emir, 10, tam);
    assert.deepEqual(await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, emir, 'ret', null, GEREKCE)), { adet: 0 });
    await kararBekleyen(emir, 1);
    assert.equal((await listedekiOlcu(emir))?.durum, 'tam', 'adedi 0 olan karar ölçüyü eskitmez');
    await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, emir, 'ret', null, GEREKCE));
    await kararBekleyen(emir, 1);
    assert.deepEqual([(await listedekiOlcu(emir))?.durum, (await listedekiOlcu(emir))?.girilen], ['eksik', 0], 'reddedilen parçanın ölçüsü yeni parçanın değildir');
    await olc(emir, 10, tam);
    assert.equal((await listedekiOlcu(emir))?.durum, 'tam');

    const eski = await baslamisEmir(false, urun);
    await olc(eski, 10, tam);
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_ilk_parca_karari (uretim_emri_id, karar, adet, kisi_id) VALUES ($1, 'ret', 3, $2)", [eski, yoneticiId]);
    await kararBekleyen(eski, 1);
    assert.equal((await listedekiOlcu(eski))?.girilen, 0);
    await olc(eski, 10, tam);
    assert.equal((await listedekiOlcu(eski))?.durum, 'tam');
  });

  test('4901 adım: Op 10 numunesindeki ölçü Op 20 onayına yetmez', async () => {
    const urun = await planliUrun();
    const emir = await baslamisEmir(true, urun);
    const [op10, op20] = (await o().vt.tx((db) => adimliEmirAyrintisi(db, emir)))!.isEmirleri.map((i) => i.id) as [number, number];
    const say = (adet: number) => o().vt.tx((db) => emirSayim(db, operator, emir, { tur: 'saglam', adet }, { ilkParca: 'gerekli' }));
    await olc(emir, 10, [{ balonId: urun.balonlar[0], deger: '10' }, { balonId: urun.balonlar[1], deger: '5' }, { balonId: urun.balonlar[2], nitel: 'gecer' }]);
    await say(2);
    assert.deepEqual(await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, emir, 'onay', op10)), { adet: 2 });
    await o().vt.tx((db) => emirBitir(db, operator, emir, undefined, undefined, op10));
    await o().vt.tx((db) => emirBaslat(db, operator, emir, undefined, undefined, op20));
    await say(1);
    await assert.rejects(o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, emir, 'onay', op20)), /0\/3 ölçü girildi/);
  });

  test('4901 ayar: Durdurur ölçüsüz onayı gerekçeyle de reddeder, planı olmayan işi gerekçeyle geçirir; Sormadan geçer gerekçe istemez; ret her değerde gerekçe ister', async () => {
    const ayar = (deger: string | null) => (deger === null ? o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'kalite-merkezi.ilk-parca-olcusuz'") : o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('kalite-merkezi.ilk-parca-olcusuz', to_jsonb($1::text), $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [deger, yoneticiId]));
    const urun = await planliUrun();
    const planli = await baslamisEmir(false, urun), plansiz = await baslamisEmir();
    await kararBekleyen(planli, 1);
    await kararBekleyen(plansiz, 1);
    const karar = (emir: number, k: 'onay' | 'ret', gerekce: string | null) => o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, emir, k, null, gerekce));
    try {
      await ayar('durdur');
      await assert.rejects(karar(planli, 'onay', GEREKCE), (e: { durum?: number; message: string }) => /ilk parça onaylanamaz.*ilk parça numunesine girin/.test(e.message));
      await assert.rejects(karar(plansiz, 'onay', null), /Kontrol planında ilk parça ölçüsü yok: onay için gerekçe yazın/);
      assert.deepEqual(await karar(plansiz, 'onay', GEREKCE), { adet: 1 });
      await ayar('gec');
      await assert.rejects(karar(planli, 'ret', null), /reddi için gerekçe/);
      assert.deepEqual(await karar(planli, 'onay', null), { adet: 1 });
      assert.equal((await sonKarar(planli))?.durum, 'eksik', 'sorulmayan onayda da durum kayda geçer');
    } finally { await ayar(null); }
  });

  // İki gerçek bağlantı: ölçü durumu emir kilidinden sonra okunur.
  test('4901 eşzamanlı: ikinci onay ölçü sorulmadan adet 0 döner; yazılmakta olan sınır dışı ölçüyü beklemeden onay verilmez', async () => {
    const urun = await planliUrun();
    const tam = [{ balonId: urun.balonlar[0], deger: '10' }, { balonId: urun.balonlar[1], deger: '5' }, { balonId: urun.balonlar[2], nitel: 'gecer' as const }];
    const emir = await baslamisEmir(false, urun);
    await kararBekleyen(emir, 3);
    await olc(emir, 10, tam);
    const onayla = (id: number) => o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, id, 'onay'));
    const ikisi = await Promise.all([onayla(emir), onayla(emir)]);
    assert.deepEqual(ikisi.map((x) => x.adet).sort(), [0, 3]);

    const yarisan = await baslamisEmir(false, urun);
    await kararBekleyen(yarisan, 2);
    await olc(yarisan, 10, tam);
    let birak = (): void => undefined, yazildi = (): void => undefined;
    const kapi = new Promise<void>((r) => { birak = r; }), yazdi = new Promise<void>((r) => { yazildi = r; });
    const olcen = o().vt.tx(async (db) => {
      await olcumYaz(db, yoneticiId, 'operator', { uretimEmriId: yarisan, olcumler: [{ balonId: urun.balonlar[0], deger: '10.4' }] });
      yazildi();
      await kapi;
    });
    await yazdi;
    const karar = onayla(yarisan).then(() => null, (e: Error) => e.message);
    await new Promise((r) => { setTimeout(r, 300); });
    birak();
    await olcen;
    assert.match(String(await karar), /1 ölçü sınır dışı/, 'karar, ölçümü yazan işlemi bekleyip sonucunu görür');
    assert.deepEqual(await sayaclar(yarisan), { kararBekliyor: 2, red: 0 });
  });

  // 4877: bekleyen ölçüm Kalite işleri listesindedir; karar ekranda görülen ölçüye verilir.
  const isEmri = async (emir: number, opNo: number): Promise<number> => (await o().vt.tx((db) => adimliEmirAyrintisi(db, emir)))!.isEmirleri.find((i) => i.opNo === opNo)!.id;
  const girisYap = async (kullaniciAdi: string): Promise<string> => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: 'dogru-parola-1' } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istekler = (cerez: string) => ({
    oku: (url: string) => app.inject({ method: 'GET', url: `/api/kalite-merkezi${url}`, headers: { cookie: cerez } }),
    yaz: (url: string, govde: object) => app.inject({ method: 'POST', url: `/api/kalite-merkezi${url}`, payload: govde, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } }),
  });

  test('KM-OI1 ölçüm isteği anında listede; iptal ve kapanmış numune düşer; ayrıntı ölçü ve ölçeni verir', async () => {
    await kisi('kaliteci4877', 'kalite');
    const { oku, yaz } = istekler(await girisYap('kaliteci4877'));
    const urun = await planliUrun();
    const emir = await baslamisEmir(false, urun);
    const [b1, b2, b3] = urun.balonlar;
    const iste = await yaz('/studyo/numuneler/iste', { uretimEmriId: emir, opNo: 10, balonlar: [b1, b2, b3], neden: 'Her 20 parça', parcaSayisi: 40 });
    assert.equal(iste.statusCode, 200, iste.body);
    const numuneId = iste.json().numune.id as number;
    const satir = async () => (await oku('/olcum-isleri')).json().isler.find((i: { numuneId: number }) => i.numuneId === numuneId);
    const ilk = await satir();
    assert.deepEqual([ilk.uretimEmriId, ilk.opNo, ilk.neden, ilk.parcaSayisi, ilk.ilkParca, ilk.beklenen, ilk.girilen, ilk.emirBitti], [emir, 10, 'Her 20 parça', 40, false, 3, 0, false]);

    const olcum = await yaz('/studyo/olcumler/yaz', { uretimEmriId: emir, numuneId, olcumler: [{ balonId: b1, deger: '10.01' }, { balonId: b2, deger: '5.2' }] });
    assert.equal(olcum.statusCode, 200, olcum.body);
    const ayrinti = (await oku(`/olcum-isleri/${String(numuneId)}`)).json();
    assert.deepEqual([ayrinti.is.girilen, ayrinti.is.sinirDisi], [2, 1]);
    assert.deepEqual(ayrinti.olculer.map((x: { no: number; alt: string | null; son: { deger: string; uygun: boolean; kisi: string; kaynak: string } | null }) => [x.no, x.son && Number(x.son.deger), x.son?.uygun ?? null, x.son?.kisi ?? null]),
      [[1, 10.01, true, 'Deneme kaliteci4877'], [2, 5.2, false, 'Deneme kaliteci4877'], [3, null, null, null]]);

    const eskiGoruntu = ayrinti.sonOlcumId as number;
    await yaz('/studyo/olcumler/yaz', { uretimEmriId: emir, numuneId, olcumler: [{ balonId: b2, deger: '5.05' }, { balonId: b3, nitel: 'gecer' }] });
    const eski = await yaz(`/studyo/numuneler/${String(numuneId)}/karar`, { karar: 'ret', not: GEREKCE, sonOlcumId: eskiGoruntu });
    assert.equal(eski.statusCode, 409, eski.body);
    assert.match(eski.json().mesaj, /Ölçüler siz açtıktan sonra değişti/);
    const guncel = (await oku(`/olcum-isleri/${String(numuneId)}`)).json().sonOlcumId as number;
    assert.equal((await yaz(`/studyo/numuneler/${String(numuneId)}/karar`, { karar: 'onay', sonOlcumId: guncel })).statusCode, 200);
    assert.equal(await satir(), undefined);
    const biten = await oku(`/olcum-isleri/${String(numuneId)}`);
    assert.deepEqual([biten.statusCode, biten.json().mesaj], [404, 'Bu iş bitti: kararı verilmiş ya da emri kapanmış.']);
  });

  test('KM-OI2 ilk parça: eski görüntüyle onay ve ret 409; karar numuneyi kapatır; ikinci kişi "Bu iş bitti" görür ve ikinci karar yazılmaz', async () => {
    const { oku, yaz } = istekler(await girisYap('kaliteci4877'));
    const urun = await planliUrun();
    const emir = await baslamisEmir(true, urun);
    await kararBekleyen(emir, 3);
    const [b1, b2, b3] = urun.balonlar;
    await olc(emir, 10, [{ balonId: b1, deger: '10' }, { balonId: b2, deger: '5' }, { balonId: b3, nitel: 'gecer' }]);
    const op20 = (await yaz('/studyo/numuneler/iste', { uretimEmriId: emir, opNo: 20, balonlar: [b1], neden: 'İlk parça' })).json().numune.id as number;
    const isEmriId = await isEmri(emir, 10);
    const yol = `/ilk-parca/${String(emir)}/olculer?isEmriId=${String(isEmriId)}`;
    const acilan = (await oku(yol)).json();
    assert.equal(acilan.opNo, 10);
    assert.ok(acilan.numuneId > 0);
    assert.deepEqual(acilan.olculer.map((x: { no: number; son: { uygun: boolean } | null }) => [x.no, x.son?.uygun]), [[1, true], [2, true], [3, true]]);
    const numuneler = async () => (await oku('/olcum-isleri')).json().isler.filter((i: { uretimEmriId: number }) => i.uretimEmriId === emir).map((i: { numuneId: number }) => i.numuneId);
    assert.deepEqual(await numuneler(), [acilan.numuneId, op20]);

    await yaz('/studyo/olcumler/yaz', { uretimEmriId: emir, numuneId: acilan.numuneId, olcumler: [{ balonId: b1, deger: '11' }] });
    const eskiRet = await yaz(`/ilk-parca/${String(emir)}/karar`, { karar: 'ret', isEmriId, gerekce: GEREKCE, sonOlcumId: acilan.sonOlcumId });
    assert.equal(eskiRet.statusCode, 409, eskiRet.body);
    assert.deepEqual(await sayaclar(emir), { kararBekliyor: 3, red: 0 }, 'reddedilen ret sayımı değiştirmez');
    const eski = await yaz(`/ilk-parca/${String(emir)}/karar`, { karar: 'onay', isEmriId, gerekce: GEREKCE, sonOlcumId: acilan.sonOlcumId });
    assert.equal(eski.statusCode, 409, eski.body);
    assert.equal((await sayaclar(emir))?.kararBekliyor, 3, 'eski görüntüyle parça serbest kalmaz');

    const guncel = (await oku(yol)).json().sonOlcumId as number;
    const govde = { karar: 'onay', isEmriId, gerekce: GEREKCE, sonOlcumId: guncel };
    const onay = await yaz(`/ilk-parca/${String(emir)}/karar`, govde);
    assert.deepEqual([onay.statusCode, onay.json()], [200, { adet: 3 }]);
    assert.deepEqual(await numuneler(), [op20], 'karar yalnız kendi adımının numunesini kapatır');
    const ikinci = await yaz(`/ilk-parca/${String(emir)}/karar`, govde);
    assert.equal(ikinci.statusCode, 409, ikinci.body);
    assert.match(ikinci.json().mesaj, /Bu iş bitti/);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = $1', [emir]))!.n, 1);
  });

  test('KM-OI3 ölçüler ve kararlar onay yetkisi ister; iptal emrin ölçümü listeden düşer; başka emrin adımı 404', async () => {
    const operatorun = istekler(await girisYap('operator'));
    const { oku, yaz } = istekler(await girisYap('kaliteci4877'));
    const urun = await planliUrun();
    const emir = await baslamisEmir(false, urun, false);
    const baska = await baslamisEmir(false, urun);
    const isEmriId = await isEmri(emir, 10);
    const numuneId = (await yaz('/studyo/numuneler/iste', { uretimEmriId: emir, opNo: 10, balonlar: [urun.balonlar[0]], neden: 'Vardiya başı' })).json().numune.id as number;
    assert.equal((await operatorun.oku(`/ilk-parca/${String(emir)}/olculer?isEmriId=${String(isEmriId)}`)).statusCode, 403);
    assert.equal((await operatorun.yaz(`/studyo/numuneler/${String(numuneId)}/karar`, { karar: 'onay' })).statusCode, 403);
    assert.equal((await oku(`/ilk-parca/${String(baska)}/olculer?isEmriId=${String(isEmriId)}`)).statusCode, 404);
    const var_ = async () => (await oku('/olcum-isleri')).json().isler.some((i: { numuneId: number }) => i.numuneId === numuneId);
    assert.equal(await var_(), true);
    const yon = (await o().vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    await o().vt.tx((db) => emirIptalEt(db, yon, emir));
    assert.equal(await var_(), false);
    assert.equal((await oku(`/olcum-isleri/${String(numuneId)}`)).statusCode, 404);
  });

  test('KM-OI4 karar aynı adımın periyodik numunesini kapatmaz; ret ilk parça numunesini gerekçesiyle kapatır; sınır dışı ölçüyle gerekçeli onayda numune sapmadır', async () => {
    const { oku, yaz } = istekler(await girisYap('kaliteci4877'));
    const kararlari = (emir: number) => o().vt.sorgu<{ neden: string; karar: string | null; not: string | null }>(
      `SELECT n.neden, k.karar, k."not" FROM kalite_merkezi_numune n LEFT JOIN kalite_merkezi_numune_karari k ON k.numune_id = n.id WHERE n.uretim_emri_id = $1 ORDER BY n.id`, [emir]);
    for (const [karar, deger, beklenen] of [['ret', '10', 'ret'], ['onay', '10', 'onay'], ['onay', '11', 'sapma']] as const) {
      const urun = await planliUrun();
      const emir = await baslamisEmir(false, urun);
      await kararBekleyen(emir, 2);
      const [b1, b2, b3] = urun.balonlar;
      await olc(emir, 10, [{ balonId: b1, deger }, { balonId: b2, deger: '5' }, { balonId: b3, nitel: 'gecer' }]);
      const periyodik = (await yaz('/studyo/numuneler/iste', { uretimEmriId: emir, opNo: 10, balonlar: [b1], neden: 'Her 20 parça' })).json().numune.id as number;
      const isEmriId = await isEmri(emir, 10);
      const sonOlcumId = (await oku(`/ilk-parca/${String(emir)}/olculer?isEmriId=${String(isEmriId)}`)).json().sonOlcumId as number;
      const r = await yaz(`/ilk-parca/${String(emir)}/karar`, { karar, isEmriId, gerekce: GEREKCE, sonOlcumId });
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual((await kararlari(emir)).map((x) => [x.neden, x.karar]), [['İlk parça', beklenen], ['Her 20 parça', null]]);
      assert.ok((await oku('/olcum-isleri')).json().isler.some((x: { numuneId: number }) => x.numuneId === periyodik));
    }
  });

  test('KM-OI5 aynı anda iki onay: biri yazılır, öteki 409; aynı anda girilen ölçü ya karardan önce sayılır ya da numunesi kapandığı için yazılmaz', async () => {
    const { oku, yaz } = istekler(await girisYap('kaliteci4877'));
    for (let i = 0; i < 4; i += 1) {
      const urun = await planliUrun();
      const emir = await baslamisEmir(false, urun);
      await kararBekleyen(emir, 2);
      const [b1, b2, b3] = urun.balonlar;
      await olc(emir, 10, [{ balonId: b1, deger: '10' }, { balonId: b2, deger: '5' }, { balonId: b3, nitel: 'gecer' }]);
      const isEmriId = await isEmri(emir, 10);
      const a = (await oku(`/ilk-parca/${String(emir)}/olculer?isEmriId=${String(isEmriId)}`)).json();
      const onayla = () => yaz(`/ilk-parca/${String(emir)}/karar`, { karar: 'onay', isEmriId, sonOlcumId: a.sonOlcumId });
      if (i < 2) {
        const l = await Promise.all([onayla(), onayla()]);
        assert.deepEqual(l.map((x) => x.statusCode).sort(), [200, 409], l.map((x) => x.body).join());
      } else {
        const olcu = () => yaz('/studyo/olcumler/yaz', { uretimEmriId: emir, numuneId: a.numuneId, olcumler: [{ balonId: b1, deger: '11' }] });
        const l = i === 2 ? await Promise.all([olcu(), onayla()]) : (await Promise.all([onayla(), olcu()])).reverse();
        assert.equal(l.filter((x) => x.statusCode === 200).length, 1, l.map((x) => x.body).join());
      }
    }
  });

  test('KM-OI6 listenin sorgu sayısı numune sayısıyla artmaz; yalnız okuyan listeyi görür, ilk parça ölçülerini ve kararı alamaz', async () => {
    const say = async (): Promise<[number, number]> => {
      let n = 0;
      const sayan = new Proxy(o().vt as Db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      const { isler } = await olcumIsleri(sayan);
      return [n, isler.length];
    };
    const urun = await planliUrun();
    const ilk = await baslamisEmir(false, urun);
    await o().vt.tx((db) => numuneIste(db, yoneticiId, { uretimEmriId: ilk, opNo: 10, balonlar: [urun.balonlar[0]], neden: 'İlk parça' }));
    const once = await say();
    for (let i = 0; i < 6; i += 1) {
      const u = await planliUrun();
      const emir = await baslamisEmir(false, u);
      for (let j = 0; j < 8; j += 1) await o().vt.tx((db) => numuneIste(db, yoneticiId, { uretimEmriId: emir, opNo: 10, balonlar: [u.balonlar[0]], neden: j === 0 ? 'İlk parça' : 'Her 20 parça' }));
    }
    const sonra = await say();
    assert.deepEqual([sonra[0], sonra[1]], [once[0], once[1] + 48]);

    const rol = (await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('km_yalniz_okur', 'ORN okur') RETURNING id"))!.id;
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'kalite-merkezi.oku')", [rol]);
    await kisi('okur4877', 'km_yalniz_okur');
    const okur = istekler(await girisYap('okur4877'));
    assert.equal((await okur.oku('/olcum-isleri')).statusCode, 200);
    assert.equal((await okur.oku(`/ilk-parca/${String(ilk)}/olculer?isEmriId=${String(await isEmri(ilk, 10))}`)).statusCode, 403);
    assert.equal((await okur.yaz(`/ilk-parca/${String(ilk)}/karar`, { karar: 'onay' })).statusCode, 403);
  });

  test('KM-OI7 aynı istek kimliğiyle yinelenen karar tek kayıttır; bekleyeni olmayan karar da numuneyi kapatır; bitmiş emrin işi "emir bitti" der', async () => {
    const cerez = await girisYap('kaliteci4877');
    const { oku, yaz } = istekler(cerez);
    const urun = await planliUrun();
    const emir = await baslamisEmir(false, urun);
    await kararBekleyen(emir, 2);
    const [b1, b2, b3] = urun.balonlar;
    await olc(emir, 10, [{ balonId: b1, deger: '10' }, { balonId: b2, deger: '5' }, { balonId: b3, nitel: 'gecer' }]);
    const isEmriId = await isEmri(emir, 10);
    const { sonOlcumId, numuneId } = (await oku(`/ilk-parca/${String(emir)}/olculer?isEmriId=${String(isEmriId)}`)).json();
    const kimlik = randomUUID();
    const karar = () => app.inject({ method: 'POST', url: `/api/kalite-merkezi/ilk-parca/${String(emir)}/karar`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: { karar: 'onay', isEmriId, sonOlcumId } });
    const [ilk, yineleme] = [await karar(), await karar()];
    assert.deepEqual([ilk.statusCode, yineleme.statusCode, yineleme.json()], [200, 200, ilk.json()]);
    assert.equal((await o().vt.sorgu('SELECT 1 FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = $1', [emir])).length, 1);
    assert.equal((await o().vt.sorgu('SELECT 1 FROM kalite_merkezi_numune_karari WHERE numune_id = $1', [numuneId])).length, 1);

    // Eski ekranın kararı: bekleyen parça kalmamış olsa da numune açık kalıp emrin kapanışını tutmaz.
    const { id } = await o().vt.tx((db) => numuneIste(db, yoneticiId, { uretimEmriId: emir, opNo: 10, balonlar: [b1], neden: 'İlk parça' }));
    assert.equal((await yaz(`/ilk-parca/${String(emir)}/karar`, { karar: 'onay', isEmriId, gerekce: GEREKCE })).statusCode, 200);
    assert.equal((await oku(`/olcum-isleri/${String(id)}`)).statusCode, 404);

    const biten = await o().vt.tx((db) => numuneIste(db, yoneticiId, { uretimEmriId: emir, opNo: 10, balonlar: [b1], neden: 'Her 20 parça' }));
    await o().vt.tx((db) => emirBitir(db, operator, emir));
    assert.equal((await oku(`/olcum-isleri/${String(biten.id)}`)).json().is.emirBitti, true);
  });

  test('KM-OI8 ilk parça numunesini terminalin açık isteği belirler, neden yazısı değil; kapanmış istek sayılmaz', async () => {
    const { oku } = istekler(await girisYap('kaliteci4877'));
    const urun = await planliUrun();
    const emir = await baslamisEmir(false, urun);
    const bekle = [];
    for (const [neden, ilkParca, status, beklenen] of [['Vardiya başı', true, 'waiting', true], ['İlk parça', false, 'measuring', false], ['Her 20 parça', true, 'done', false]] as const) {
      const { id } = await o().vt.tx((db) => numuneIste(db, yoneticiId, { uretimEmriId: emir, opNo: 10, balonlar: [urun.balonlar[0]], neden }));
      await o().sahip.sorgu("INSERT INTO arkon_belge (depo, kimlik, govde, surum, degistiren_id) VALUES ('requests', $1, $2, 1, $3)", [`orn-istek-${String(id)}`, JSON.stringify({ kmNumune: id, ilkParca, status }), yoneticiId]);
      bekle.push([id, beklenen]);
    }
    const { isler } = (await oku('/olcum-isleri')).json() as { isler: { numuneId: number; uretimEmriId: number; ilkParca: boolean }[] };
    assert.deepEqual(isler.filter((i) => i.uretimEmriId === emir).map((i) => [i.numuneId, i.ilkParca]).sort(), bekle.sort());
  });

  /* ---------------- 4877 D3b: sınır dışı ölçüye cevap ---------------- */

  type Bekleyen = { olcumId: number; uretimEmriId: number; balonNo: number; yanlisSayisi: number; emirKapandi: boolean; cevaplayabilir: boolean };
  const bekleyenleri = async (k: ReturnType<typeof istekler>, emir: number): Promise<Bekleyen[]> =>
    ((await k.oku('/olcum-cevaplari')).json() as { olcumler: Bekleyen[] }).olcumler.filter((x) => x.uretimEmriId === emir);
  const cevapla = (k: ReturnType<typeof istekler>, olcumId: number, cevap: 'yanlis-yazim' | 'dogru') => k.yaz(`/olcum-cevaplari/${String(olcumId)}`, { cevap });
  async function olcenKisi(ad: string): Promise<ReturnType<typeof istekler>> {
    const rol = (await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id", [`km_${ad}`, `ORN ${ad}`]))!.id;
    for (const islem of ['kalite-merkezi.oku', 'kalite-merkezi.yaz']) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, islem]);
    await kisi(ad, `km_${ad}`);
    return istekler(await girisYap(ad));
  }

  test('KM-OC1 sınır dışı ölçü cevap bekler; ölçen kendi ölçüsünü düşürür, başkası 403; düşen değer yeniden ölçülecek olur ve kararı veren görür; ikinci cevap 409', async () => {
    const [olcen, baskasi, kalite, opr] = [await olcenKisi('olcen1'), await olcenKisi('olcen2'), istekler(await girisYap('kaliteci4877')), istekler(await girisYap('operator'))];
    const urun = await planliUrun();
    const emir = await baslamisEmir(false, urun);
    const [b1, b2] = urun.balonlar;
    const numuneId = (await kalite.yaz('/studyo/numuneler/iste', { uretimEmriId: emir, opNo: 10, balonlar: [b1, b2], neden: 'Her 20 parça' })).json().numune.id as number;
    const olcum = async (balonId: number, deger: string) => {
      const r = await olcen.yaz('/studyo/olcumler/yaz', { uretimEmriId: emir, numuneId, olcumler: [{ balonId, deger }] });
      assert.equal(r.statusCode, 200, r.body);
      return r.json().olcumler[0].id as number;
    };
    const olculer = async (k = kalite) => (await k.oku(`/olcum-isleri/${String(numuneId)}`)).json() as {
      is: { girilen: number; sinirDisi: number }; olculer: { no: number; son: { olcumId: number; cevap: string | null; cevaplayabilir: boolean } | null; yanlislar: { deger: string; kisi: string }[] }[];
    };
    await olcum(b1, '10');
    assert.deepEqual(await bekleyenleri(olcen, emir), [], 'uygun ölçü cevap beklemez');
    const ilk = await olcum(b2, '52');
    assert.deepEqual((await bekleyenleri(olcen, emir)).map((x) => [x.olcumId, x.balonNo, x.yanlisSayisi, x.emirKapandi, x.cevaplayabilir]), [[ilk, 2, 0, false, true]]);
    assert.deepEqual([(await bekleyenleri(baskasi, emir))[0]?.cevaplayabilir, (await bekleyenleri(kalite, emir))[0]?.cevaplayabilir], [false, true]);
    assert.deepEqual([(await olculer(olcen)).olculer[1]?.son, (await olculer(baskasi)).olculer[1]?.son?.cevaplayabilir].map((x) => (typeof x === 'object' ? [x?.olcumId, x?.cevap, x?.cevaplayabilir] : x)), [[ilk, 'bekliyor', true], false]);
    assert.deepEqual([(await cevapla(baskasi, ilk, 'yanlis-yazim')).statusCode, (await cevapla(opr, ilk, 'yanlis-yazim')).statusCode], [403, 403]);
    assert.equal((await cevapla(olcen, 999999999, 'dogru')).statusCode, 404);

    assert.equal((await cevapla(olcen, ilk, 'yanlis-yazim')).statusCode, 200);
    const ikinci = await cevapla(kalite, ilk, 'dogru');
    assert.deepEqual([ikinci.statusCode, ikinci.json().mesaj], [409, 'Bu ölçüm cevap beklemiyor: cevabı ya da kararı verilmiş.']);
    const dusen = await olculer();
    assert.deepEqual([dusen.is.girilen, dusen.is.sinirDisi, dusen.olculer[1]?.son], [1, 0, null]);
    assert.deepEqual(dusen.olculer[1]?.yanlislar.map((y) => [Number(y.deger), y.kisi]), [[52, 'Deneme olcen1']]);
    assert.deepEqual(await bekleyenleri(kalite, emir), []);
    await assert.rejects(o().sahip.sorgu("UPDATE kalite_merkezi_olcum_cevabi SET cevap = 'dogru' WHERE olcum_id = $1", [ilk]));

    // Cevaptan sonraki sınır dışı ölçü yeni iştir; aynı kişinin önceki yanlışı sayılır. "Doğru" denen ölçü sınır dışı kalır.
    const yeni = await olcum(b2, '5.2');
    assert.deepEqual((await bekleyenleri(kalite, emir)).map((x) => [x.olcumId, x.yanlisSayisi]), [[yeni, 1]]);
    assert.equal((await cevapla(olcen, yeni, 'dogru')).statusCode, 200);
    const kalan = await olculer();
    assert.deepEqual([kalan.is.girilen, kalan.is.sinirDisi, kalan.olculer[1]?.son?.cevap, kalan.olculer[1]?.son?.cevaplayabilir], [2, 1, 'dogru', false]);
    assert.equal((await kalite.yaz(`/studyo/numuneler/${String(numuneId)}/karar`, { karar: 'onay' })).statusCode, 400, 'sınır dışı ölçüyle onay kapalıdır');
  });

  test('KM-OC2 ilk parçanın tek sınır dışı ölçüsü düşünce onay eksik ölçüyle istenir; karar ile cevap aynı anda gelirse biri kaybeder', async () => {
    const kalite = istekler(await girisYap('kaliteci4877'));
    for (let i = 0; i < 5; i += 1) {
      const urun = await planliUrun();
      const emir = await baslamisEmir(false, urun);
      await kararBekleyen(emir, 2);
      const [b1, b2, b3] = urun.balonlar;
      await olc(emir, 10, [{ balonId: b2, deger: '5' }, { balonId: b3, nitel: 'gecer' }, { balonId: b1, deger: '11' }]);
      const isEmriId = await isEmri(emir, 10);
      const yol = `/ilk-parca/${String(emir)}/olculer?isEmriId=${String(isEmriId)}`;
      const { sonOlcumId } = (await kalite.oku(yol)).json() as { sonOlcumId: number };
      const onayla = (ek: object) => kalite.yaz(`/ilk-parca/${String(emir)}/karar`, { karar: 'onay', isEmriId, ...ek });
      if (i === 0) {
        assert.equal((await cevapla(kalite, sonOlcumId, 'yanlis-yazim')).statusCode, 200);
        const olculer = (await kalite.oku(yol)).json() as { sonOlcumId: number; olculer: { no: number; son: object | null; yanlislar: { deger: string }[] }[] };
        assert.deepEqual([olculer.olculer[0]?.son, olculer.olculer[0]?.yanlislar.map((y) => Number(y.deger))], [null, [11]]);
        const red = await onayla({ sonOlcumId: olculer.sonOlcumId });
        assert.equal(red.statusCode, 400, red.body);
        assert.match(red.json().mesaj, /2\/3 ölçü girildi/);
        continue;
      }
      const istek = [() => onayla({ sonOlcumId, gerekce: GEREKCE }), () => cevapla(kalite, sonOlcumId, 'yanlis-yazim')];
      const l = await Promise.all((i % 2 === 0 ? istek : [...istek].reverse()).map((f) => f()));
      assert.deepEqual(l.map((x) => x.statusCode).sort(), [200, 409], l.map((x) => x.body).join());
    }
  });

  test('KM-OC2b yazılmakta olan karar bitmeden cevap yazılmaz: numune kararı numuneyi, ilk parça kararı emri kilitler; karar yazılınca cevap 409', async () => {
    const kalite = istekler(await girisYap('kaliteci4877'));
    const urun = await planliUrun();
    const [b1] = urun.balonlar;
    for (const numuneli of [true, false]) {
      const emir = await baslamisEmir(false, urun);
      if (!numuneli) await kararBekleyen(emir, 1);
      const numuneId = numuneli ? (await o().vt.tx((db) => numuneIste(db, yoneticiId, { uretimEmriId: emir, opNo: 10, balonlar: [b1], neden: 'Her 20 parça' }))).id : undefined;
      const [olcum] = await o().vt.tx((db) => olcumYaz(db, yoneticiId, 'kalite', { uretimEmriId: emir, ...(numuneId === undefined ? {} : { numuneId }), olcumler: [{ balonId: b1, deger: '11' }] }));
      let bitti = false;
      const { cevap } = await o().vt.tx(async (db) => {
        if (numuneId === undefined) await ilkParcaKarari(db, yoneticiId, emir, 'ret', null, GEREKCE);
        else await numuneKarari(db, yoneticiId, numuneId, 'ret', GEREKCE);
        const istek = cevapla(kalite, olcum!.id, 'yanlis-yazim').then((r) => { bitti = true; return r; });
        await new Promise((r) => { setTimeout(r, 400); });
        assert.equal(bitti, false, 'cevap kararı bekler');
        return { cevap: istek };
      });
      assert.equal((await cevap).statusCode, 409, (await cevap).body);
    }
  });

  test('KM-OC3 kararı verilmiş ölçü cevap beklemez; CMM ölçüsünü yalnız kalite cevaplar; kapanmış emirde yalnız "doğru" yazılır; alet izinden önceki ölçü sorulmaz', async () => {
    const [olcen, kalite] = [await olcenKisi('olcen3'), istekler(await girisYap('kaliteci4877'))];
    const olcenId = (await o().vt.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'olcen3'"))!.id;
    const urun = await planliUrun();
    const [b1, b2, b3] = urun.balonlar;
    const emir = await baslamisEmir(false, urun);
    const cmm = await o().vt.tx((db) => olcumYaz(db, olcenId, 'cmm', { uretimEmriId: emir, olcumler: [{ balonId: b1, deger: '11' }, { balonId: b2, deger: '6' }, { balonId: b3, nitel: 'gecmez' }] }));
    assert.deepEqual((await bekleyenleri(olcen, emir)).map((x) => x.cevaplayabilir), [false, false, false]);
    const [ilk, ikinci, ucuncu] = cmm.map((x) => x.id).sort((x, y) => x - y) as [number, number, number];
    assert.equal((await cevapla(olcen, ilk, 'yanlis-yazim')).statusCode, 403);
    assert.equal((await cevapla(kalite, ilk, 'yanlis-yazim')).statusCode, 200);

    // Emrin ilk parçası karara bağlanınca kalanı cevap beklemez.
    await kararBekleyen(emir, 1);
    await o().vt.tx((db) => ilkParcaKarari(db, yoneticiId, emir, 'ret', null, GEREKCE));
    assert.deepEqual(await bekleyenleri(kalite, emir), []);
    assert.equal((await cevapla(kalite, ikinci, 'yanlis-yazim')).statusCode, 409);
    assert.equal((await cevapla(kalite, ucuncu, 'dogru')).statusCode, 409);

    const kapanan = await baslamisEmir(false, urun);
    const [kapaliOlcum] = await o().vt.tx((db) => olcumYaz(db, olcenId, 'operator', { uretimEmriId: kapanan, olcumler: [{ balonId: b1, deger: '11' }] }));
    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, iz_tutuldu) VALUES ($1, $2, 12, false, 'operator', $3, NULL)`, [b1, kapanan, olcenId]);
    assert.equal((await bekleyenleri(kalite, kapanan)).length, 1, 'alet izinden önceki ölçü sorulmaz');
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1)', [kapanan]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_kapanis SET durum = 'tamam', eski = true, tamamlanma = now() WHERE uretim_emri_id = $1", [kapanan]);
    assert.deepEqual([(await bekleyenleri(olcen, kapanan))[0], (await bekleyenleri(kalite, kapanan))[0]].map((x) => [x?.emirKapandi, x?.cevaplayabilir]), [[true, false], [true, true]]);
    for (const [k, cevap] of [[olcen, 'dogru'], [kalite, 'yanlis-yazim']] as const) {
      const r = await cevapla(k, kapaliOlcum!.id, cevap);
      assert.deepEqual([r.statusCode, /Emir kapandı/.test(r.json().mesaj)], [409, true]);
    }
    const ikisi = await Promise.all([1, 2, 3].map(() => cevapla(kalite, kapaliOlcum!.id, 'dogru')));
    assert.deepEqual(ikisi.map((x) => x.statusCode).sort(), [200, 409, 409], 'kilitsiz yolda da tek cevap yazılır');
    assert.deepEqual(await bekleyenleri(kalite, kapanan), []);
  });

  test('KM-OC4 düşürülen ölçü yeterlilikte, PPAP numunesinde, emrin ölçümlerinde ve kapanış sayacında yoktur; kararın gördüğü son kimlik değişmez; listenin sorgu sayısı artmaz', async () => {
    const urun = await planliUrun();
    const emir = await baslamisEmir(false, urun);
    const [b1] = urun.balonlar;
    const { id: numuneId } = await o().vt.tx((db) => numuneIste(db, yoneticiId, { uretimEmriId: emir, opNo: 10, balonlar: [b1], neden: 'Her 20 parça' }));
    const yaz = (deger: string) => o().vt.tx((db) => olcumYaz(db, yoneticiId, 'kalite', { uretimEmriId: emir, numuneId, olcumler: [{ balonId: b1, deger }] }));
    await yaz('10');
    const [yanlis] = await yaz('100');
    const resim = (await o().vt.tek<{ id: number }>('SELECT resim_id AS id FROM kalite_merkezi_balon WHERE id = $1', [b1]))!.id;
    const oku = () => o().vt.tx(async (db) => {
      const [y] = await resimOlcumleri(db, resim, 50);
      const [s] = await emirOlcumSayaclari(db, [emir]);
      return {
        yeterlilik: [y?.degerler, y?.toplam], ppap: (await ppapNumuneOlcumleri(db, resim, [numuneId])).map((x) => Number(x.deger)),
        emir: (await emirOlcumleri(db, emir, 50)).map((x) => Number(x.deger)), sayac: [s?.olcum, s?.uygunsuzOlcum], son: await emrinSonOlcumu(db, emir),
      };
    });
    assert.deepEqual(await oku(), { yeterlilik: [[10, 100], 2], ppap: [100], emir: [100, 10], sayac: [2, 1], son: yanlis!.id });
    const yon = (await o().vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    await o().vt.tx((db) => olcumuCevapla(db, yon, yanlis!.id, { cevap: 'yanlis-yazim' }, SESSIZ));
    assert.deepEqual(await oku(), { yeterlilik: [[10], 1], ppap: [10], emir: [10], sayac: [1, 0], son: yanlis!.id });

    const say = async (): Promise<[number, number]> => {
      let n = 0;
      const sayan = new Proxy(o().vt as Db, { get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      } });
      const { olcumler } = await cevapBekleyenler(sayan, yon);
      return [n, olcumler.length];
    };
    await yaz('100');
    const once = await say();
    for (let i = 0; i < 10; i += 1) await yaz('100');
    assert.deepEqual(await say(), [once[0], once[1] + 10]);
  });

  test('KM-OC5 ilk parça kararı yalnız kendi opunun ölçüsünü kapatır: op başlamadan numuneye girilen ölçü de kapanır, öteki opunki beklemeyi sürdürür', async () => {
    const kalite = istekler(await girisYap('kaliteci4877'));
    const urun = await planliUrun();
    const [b1] = urun.balonlar;
    const olc1 = (emir: number, opNo: number) => o().vt.tx(async (db) => {
      const { id: numuneId } = await numuneIste(db, yoneticiId, { uretimEmriId: emir, opNo, balonlar: [b1], neden: 'Her 20 parça' });
      return (await olcumYaz(db, yoneticiId, 'kalite', { uretimEmriId: emir, numuneId, olcumler: [{ balonId: b1, deger: '11' }] }))[0]!.id;
    });
    const emir = await baslamisEmir(true, urun, false);
    const [on, yirmi] = [await olc1(emir, 10), await olc1(emir, 20)];
    await o().vt.tx((db) => emirBaslat(db, operator, emir));
    await kararBekleyen(emir, 2);
    assert.deepEqual((await bekleyenleri(kalite, emir)).map((x) => x.olcumId), [on, yirmi]);
    await o().vt.tx(async (db) => ilkParcaKarari(db, yoneticiId, emir, 'onay', await isEmri(emir, 10), GEREKCE));
    assert.deepEqual((await bekleyenleri(kalite, emir)).map((x) => x.olcumId), [yirmi]);
    assert.deepEqual([(await cevapla(kalite, on, 'yanlis-yazim')).statusCode, (await cevapla(kalite, yirmi, 'yanlis-yazim')).statusCode], [409, 200]);

    // Adımı yazılı ölçüm: başka adımın kararı kapatmaz.
    const adimli = await baslamisEmir(true, urun);
    const olcum = await olc1(adimli, 10);
    await o().sahip.sorgu(
      "INSERT INTO kalite_merkezi_ilk_parca_karari (uretim_emri_id, karar, adet, kisi_id, is_emri_id, gerekce, olcu_durumu, eksik_olcu, sinir_disi_olcu, son_olcum_id) VALUES ($1, 'onay', 1, $2, $3, $4, 'tam', 0, 0, $5)",
      [adimli, yoneticiId, await isEmri(adimli, 20), GEREKCE, olcum]);
    assert.deepEqual((await bekleyenleri(kalite, adimli)).map((x) => x.olcumId), [olcum]);
    assert.equal((await cevapla(kalite, olcum, 'yanlis-yazim')).statusCode, 200);
  });

  test('KM-OC6 son ölçüsü düşürülen balon yeniden ölçülür: eski uygun değer ne ilk parça ne numune onayını açar; yanlışlar yalnız kendi opunda ve kararına kadar görünür', async () => {
    const [kalite, olcen] = [istekler(await girisYap('kaliteci4877')), await olcenKisi('olcen6')];
    const urun = await planliUrun();
    const [b1, b2, b3] = urun.balonlar;
    const emir = await baslamisEmir(true, urun);
    await kararBekleyen(emir, 2);
    const isEmriId = await isEmri(emir, 10);
    const panel = async () => (await kalite.oku(`/ilk-parca/${String(emir)}/olculer?isEmriId=${String(isEmriId)}`)).json() as {
      sonOlcumId: number; olculer: { son: { deger: string } | null; yanlislar: { deger: string }[] }[];
    };
    const onayla = async () => kalite.yaz(`/ilk-parca/${String(emir)}/karar`, { karar: 'onay', isEmriId, sonOlcumId: (await panel()).sonOlcumId });
    const dusur = async () => { for (const x of await bekleyenleri(kalite, emir)) assert.equal((await cevapla(kalite, x.olcumId, 'yanlis-yazim')).statusCode, 200); };
    await olc(emir, 10, [{ balonId: b1, deger: '10' }, { balonId: b2, deger: '5' }, { balonId: b3, nitel: 'gecer' }]);
    await olc(emir, 10, [{ balonId: b1, deger: '11' }]);
    await olc(emir, 20, [{ balonId: b1, deger: '12' }]);
    await dusur();
    assert.deepEqual((await panel()).olculer.map((x) => [x.son === null, x.yanlislar.map((y) => Number(y.deger))]), [[true, [11]], [false, []], [false, []]]);
    const red = await onayla();
    assert.deepEqual([red.statusCode, /2\/3 ölçü girildi/.test(red.json().mesaj)], [400, true], red.body);
    await olc(emir, 10, [{ balonId: b1, deger: '10.01' }]);
    const onay = await onayla();
    assert.equal(onay.statusCode, 200, onay.body);
    await kararBekleyen(emir, 1);
    assert.deepEqual((await panel()).olculer.map((x) => x.yanlislar), [[], [], []], 'karara bağlanan turun yanlışı sonraki turda görünmez');

    const numuneId = (await kalite.yaz('/studyo/numuneler/iste', { uretimEmriId: emir, opNo: 10, balonlar: [b1], neden: 'Her 20 parça' })).json().numune.id as number;
    const yaz = async (deger: string) => assert.equal((await olcen.yaz('/studyo/olcumler/yaz', { uretimEmriId: emir, numuneId, olcumler: [{ balonId: b1, deger }] })).statusCode, 200);
    const karar = () => kalite.yaz(`/studyo/numuneler/${String(numuneId)}/karar`, { karar: 'onay' });
    const girilen = async () => ((await kalite.oku(`/olcum-isleri/${String(numuneId)}`)).json() as { is: { girilen: number } }).is.girilen;
    await yaz('10');
    await yaz('11');
    assert.deepEqual((await bekleyenleri(kalite, emir)).map((x) => x.yanlisSayisi), [0], 'başkasının yanlışı sayılmaz');
    await dusur();
    assert.equal(await girilen(), 0);
    assert.equal((await karar()).statusCode, 400);
    await yaz('10');
    assert.equal(await girilen(), 1);
    assert.equal((await karar()).statusCode, 200);
  });
});
