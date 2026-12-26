import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { birimAyrintisiCevabi, birimlerCevabi, emirOzetiCevabi, markalananMalzemelerCevabi, onizlemeCevabi, seriAsimiAyrintisi, tanimSemasi } from '#paylasilan/sozlesme/markalama.ts';
import type { MarkalaCevabi, SeriSiniri } from '#paylasilan/sozlesme/markalama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirDurdur, emirSayim, hurdaTabaniCozucusuKaydet, sayimLotuCozucusuKaydet, toplamlariYaz, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { sayimLotu } from '../stok/disari.ts';
import { hataliMarkaHurdalari } from './disari.ts';
import { markala as markalaKomutu } from './servis.ts';

const PAROLA = 'dogru-parola-1';
interface Hata { kod?: string; mesaj?: string; ayrinti?: unknown }
interface Cevap<T = unknown> { durum: number; govde: T }
type Marka = Cevap<MarkalaCevabi & Hata>;

// 4959: seri sayısı emrin adedi ve gelen parçayla sınırlıdır; hatalı markalama emrin hurdasına bir kez yazılır.
describe('markalama seri sınırı ve hurdası (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let tipId = 0;
  let projeId = 0;
  let nedenId = 0;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik?: string): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = kimlik ?? randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function gorevli(kullaniciAdi: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'markalama_gorevlisi'");
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonetici.id, id, rol!.id);
      await rolAl(db, yonetici.id, id, yoneticiRolu!.id);
      kisiler.set(kullaniciAdi, id);
    });
    await giris(kullaniciAdi);
  }

  interface Op { isEmriId: number; makineId: number; istasyonId: number; isMerkeziId: number; tanimId: number | null }
  interface Is { emirId: number; malzemeNo: number; op: Map<number, Op> }

  // Rota: verilen op numaraları sırayla; `marka` içindekiler markalama istasyonunda ve tanımlıdır.
  async function isKur(opNolar: readonly number[], marka: readonly number[], adet = 10): Promise<Is> {
    sayac += 1;
    const n = sayac;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('MS-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    const malzemeNo = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'MS-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ms-dnm-${n}`, n, JSON.stringify({ id: `ms-dnm-${n}`, com: { ad: 'Deneme mamul' } }), yonetici.id]))!.no;
    const op = new Map<number, Op>();
    for (const no of opNolar) {
      const im = (await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`MS${n}-${no}`, 'Deneme Merkezi']))!.id;
      const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id',
        [`SI${n}-${no}`, `Deneme İstasyonu ${n}-${no}`, im, marka.includes(no) ? 'markalama' : 'talasli']))!.id;
      const makineId = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SM${n}-${no}`, 'Deneme makine', ist]))!.id;
      op.set(no, { isEmriId: 0, makineId, istasyonId: ist, isMerkeziId: im, tanimId: null });
    }
    const revizyonId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [malzemeNo, yonetici.id]))!.id;
    const e = await o().vt.tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo, adet, teslim: null, kaynakRotaRevizyonId: revizyonId, projeId,
      isEmirleri: opNolar.map((opNo, i) => ({
        sira: i + 1, opNo, ad: `Deneme ${opNo}`, operasyonTipiId: tipId, kaynak: { tur: 'makine' as const, id: op.get(opNo)!.makineId }, ayarSuresiDk: '5',
        birimSureDk: '1', terminGun: null, bagimlilik: i === 0 ? 'bekleyen' as const : 'akisli' as const, devirAdedi: i === 0 ? null : 1, talimatSurumu: null, kontrolListesi: [],
      })),
    }));
    for (const [i, no] of opNolar.entries()) op.get(no)!.isEmriId = e.isEmriIdleri[i]!;
    for (const no of marka) {
      const c = await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', {
        malzemeId: malzemeNo, opNo: no, seriSablonu: `S${no}-{PARCA}-{SEQ:4}`,
        alanlar: [{ ad: 'Seri no', icerik: 'seri', yontem: 'lazer', kodTuru: 'datamatrix', yaziYuksekligiMm: 3 }],
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      op.get(no)!.tanimId = tanimSemasi.parse(c.govde).id;
    }
    return { emirId: e.uretimEmriId, malzemeNo, op };
  }

  const baslat = (x: Is, no: number) => o().vt.tx((db) => emirBaslat(db, yonetici, x.emirId, [x.op.get(no)!.makineId], undefined, x.op.get(no)!.isEmriId));
  const say = (x: Is, no: number, adet: number, tur: 'saglam' | 'hurda' = 'saglam') => o().vt.tx((db) =>
    emirSayim(db, yonetici, x.emirId, tur === 'saglam' ? { tur, adet } : { tur, adet, hurdaNedeniId: nedenId }, { isEmriId: x.op.get(no)!.isEmriId, ilkParca: 'gerekmez' }));
  const markala = (x: Is, no: number, ek: Record<string, unknown> = {}, ad = 'gorevli', kimlik?: string): Promise<Marka> => istek(ad, 'POST', '/markalama/birimler/markala', {
    tanimId: x.op.get(no)!.tanimId, uretimEmriId: x.emirId, istasyonId: x.op.get(no)!.istasyonId, sonuc: 'iyi', ...ek }, kimlik);
  const hatali = (x: Is, no: number, ek: Record<string, unknown> = {}, ad = 'gorevli') => markala(x, no, { sonuc: 'hatali', hurdaNedeniId: nedenId, ...ek }, ad);
  async function iyiler(x: Is, no: number, adet: number): Promise<void> {
    for (let i = 0; i < adet; i += 1) {
      const c = await markala(x, no);
      assert.equal(c.durum, 200, `${i + 1}. numara: ${JSON.stringify(c.govde)}`);
    }
  }
  function sorulur(c: Marka, ileti: RegExp): SeriSiniri {
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', ileti);
    return seriAsimiAyrintisi.parse(c.govde.ayrinti).seriAsimi;
  }
  // Ret hiçbir iz bırakmaz: birim, olay, sayaç ve hurda satırı.
  async function iz(x: Is): Promise<Record<string, number>> {
    return (await o().sahip.tek<Record<string, number>>(
      `SELECT (SELECT count(*)::int FROM markalama_birimi WHERE uretim_emri_id = $1) AS birim,
              (SELECT count(*)::int FROM markalama_birim_olayi o JOIN markalama_birimi b ON b.id = o.birim_id WHERE b.uretim_emri_id = $1) AS olay,
              (SELECT coalesce(sum(son_sira), 0)::int FROM markalama_sayaci WHERE malzeme_id = $2) AS sayac,
              (SELECT count(*)::int FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda') AS "hurdaSatiri",
              (SELECT coalesce(sum(adet), 0)::int FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda') AS hurda`, [x.emirId, x.malzemeNo]))!;
  }
  async function bekleyenVar(): Promise<void> {
    for (let i = 0; i < 100; i += 1) {
      const n = (await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"))!.n;
      if (n > 0) return;
      await new Promise((r) => { setTimeout(r, 50); });
    }
    throw new Error('ikinci istek kilitte beklemedi');
  }
  const ozet = async (x: Is, no: number) => emirOzetiCevabi.parse((await istek('gorevli', 'GET', `/markalama/emirler/${x.emirId}/ozet?tanimId=${x.op.get(no)!.tanimId}`)).govde);
  async function ayar(anahtar: string, deger: string): Promise<void> {
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, to_jsonb($2::text), $3)
      ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger`, [anahtar, deger, yonetici.id]);
  }

  before(async () => {
    ortam = await testVeritabaniKur('markalama_siniri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, id)))!;
    await giris('yonetici');
    await gorevli('gorevli');
    await gorevli('kisitli');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('MS-T', 'Deneme markalama', 'MRK') RETURNING id"))!.id;
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('MRS.1', 'Deneme proje', $1) RETURNING id", [id]))!.id;
    nedenId = (await ortam.vt.tek<{ id: number }>('SELECT id FROM hurda_nedeni WHERE aktif ORDER BY id LIMIT 1'))!.id;
  });
  beforeEach(() => { hurdaTabaniCozucusuKaydet(hataliMarkaHurdalari); });
  after(async () => { hurdaTabaniCozucusuKaydet(null); await ortam?.kaldir(); });

  test('MRK-U19: ilk adımda emrin adedi kadar numara sorusuz; fazlası sorulur ve iz bırakmaz', async () => {
    const x = await isKur([40], [40], 3);
    await iyiler(x, 40, 3);
    const once = await iz(x);
    const s = sorulur(await markala(x, 40), /^Emrin adedi 3, 3 numara verildi\.$/);
    assert.deepEqual([s.emirAdedi, s.giren, s.verilen, s.iyi, s.kalan], [3, 3, 3, 3, 0]);
    assert.deepEqual(await iz(x), once);
  });

  test('MRK-U20: önceki adımın sağlamı kadar numara verilir; sayım artınca sınır açılır, düşünce fazla görünür', async () => {
    const x = await isKur([10, 40], [40]);
    sorulur(await markala(x, 40), /^Önceki adımdan 0 parça geldi, 0 numara verildi\.$/);
    await baslat(x, 10);
    await say(x, 10, 3);
    await iyiler(x, 40, 3);
    sorulur(await markala(x, 40), /^Önceki adımdan 3 parça geldi, 3 numara verildi\.$/);
    await say(x, 10, 2);
    await iyiler(x, 40, 2);
    await say(x, 10, -1);
    const { sinir } = await ozet(x, 40);
    assert.deepEqual([sinir?.giren, sinir?.verilen, sinir?.kalan, sinir?.ilkAdim], [4, 5, -1, false]);
  });

  test('MRK-U21: önceki adım emirden fazla ürettiyse emrin adedi sınırdır', async () => {
    const x = await isKur([10, 40], [40], 2);
    await baslat(x, 10);
    await say(x, 10, 3);
    await iyiler(x, 40, 2);
    sorulur(await markala(x, 40), /^Emrin adedi 2, 2 sağlam numara verildi\.$/);
  });

  test('MRK-U22: önceki adımda ilk parça kararı bekleyen parça gelmiş sayılmaz, iletide söylenir', async () => {
    const x = await isKur([10, 40], [40]);
    await baslat(x, 10);
    await o().vt.tx((db) => emirSayim(db, yonetici, x.emirId, { tur: 'saglam', adet: 1 }, { isEmriId: x.op.get(10)!.isEmriId, kararBekliyor: true }));
    sorulur(await markala(x, 40), /0 parça geldi, 0 numara verildi\. İlk parça onayı bekleyen 1 adet var\.$/);
  });

  test('MRK-U23: iki markalama operasyonunun numaraları ayrı sayılır', async () => {
    const x = await isKur([20, 40], [20, 40], 2);
    await iyiler(x, 20, 2);
    await baslat(x, 20);
    await say(x, 20, 2);
    await iyiler(x, 40, 2);
    sorulur(await markala(x, 40), /Önceki adımdan 2 parça geldi/);
  });

  test('MRK-U24: gerekçeyle geçilir; o anki sayılar ve gerekçe geçmişte okunur, sınır altında not yazılmaz', async () => {
    const x = await isKur([40], [40], 1);
    const ilk = await markala(x, 40, { asimGerekcesi: 'Deneme' });
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.equal((await markala(x, 40, { asimGerekcesi: '  ' })).durum, 400, 'boş gerekçe geçmez');
    const fazla = await markala(x, 40, { asimGerekcesi: 'Fazla üretildi' });
    assert.equal(fazla.durum, 200, JSON.stringify(fazla.govde));
    const aciklama = async (id: number) => birimAyrintisiCevabi.parse((await istek('gorevli', 'GET', `/markalama/birimler/${id}`)).govde).olaylar.map((y) => y.aciklama);
    assert.deepEqual(await aciklama(ilk.govde.id), [null]);
    assert.deepEqual(await aciklama(fazla.govde.id), ['Sınır aşıldı (emir 1, gelen 1, verilen 1): Fazla üretildi']);
  });

  test('MRK-U25: son parçaya aynı anda iki istek: biri numara alır, öteki sorulur; yinelenen istek ikinci numara vermez', async () => {
    const x = await isKur([40], [40], 2);
    const kimlik = randomUUID();
    const a = await markala(x, 40, {}, 'gorevli', kimlik);
    assert.equal((await markala(x, 40, {}, 'gorevli', kimlik)).govde.seriNo, a.govde.seriNo);
    // Son numara verilirken (işlem daha bitmemiş) gelen istek onu bekler ve kaydedilmiş hâli görür.
    let ikinci: Promise<Marka> | undefined;
    await o().vt.tx(async (db) => {
      await markalaKomutu(db, yonetici, {
        tanimId: x.op.get(40)!.tanimId!, uretimEmriId: x.emirId, istasyonId: x.op.get(40)!.istasyonId, sonuc: 'iyi', hurdaNedeniId: null, asimGerekcesi: null, refakatPartisiId: null, yenidenYazim: null,
      });
      ikinci = markala(x, 40);
      await bekleyenVar();
    });
    sorulur(await ikinci!, /^Emrin adedi 2, 2 numara verildi/);
    assert.equal((await iz(x))['birim'], 2);
  });

  test('MRK-U26: hatalı markalama nedensiz verilmez; hurda emrin sayımına tek satır yazılır ve gelen parçayı tüketir', async () => {
    const x = await isKur([10, 40], [40]);
    await baslat(x, 10);
    await say(x, 10, 3);
    await baslat(x, 40);
    assert.equal((await hatali(x, 40, { hurdaNedeniId: null })).durum, 400);
    assert.equal((await markala(x, 40, { hurdaNedeniId: nedenId })).durum, 400, 'sağlam numarada neden verilmez');
    assert.equal((await hatali(x, 40, { hurdaNedeniId: 999999 })).durum, 400);
    assert.deepEqual(await iz(x), { birim: 0, olay: 0, sayac: 0, hurdaSatiri: 0, hurda: 0 });
    const h = await hatali(x, 40);
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.equal(h.govde.durum, 'hurda');
    assert.deepEqual(await iz(x), { birim: 1, olay: 2, sayac: 1, hurdaSatiri: 1, hurda: 1 });
    const satir = await o().sahip.tek<{ isEmriId: number; nedenId: number; kisiId: number }>(
      "SELECT is_emri_id AS \"isEmriId\", hurda_nedeni_id AS \"nedenId\", kisi_id AS \"kisiId\" FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda'", [x.emirId]);
    assert.deepEqual(satir, { isEmriId: x.op.get(40)!.isEmriId, nedenId, kisiId: kisiler.get('gorevli') });
    const olaylar = birimAyrintisiCevabi.parse((await istek('gorevli', 'GET', `/markalama/birimler/${h.govde.id}`)).govde).olaylar;
    assert.deepEqual(olaylar.map((y) => [y.olay, y.hurdaNedeniId]), [['hatali_markalama', null], ['hurda', nedenId]]);
    const telafi = (await istek<{ hurda: number; onerilen: number }>('yonetici', 'GET', `/adimli-emirler/${x.emirId}/telafi`)).govde;
    assert.deepEqual([telafi.hurda, telafi.onerilen], [1, 1], 'telafi önerisi hatalı markalananı bir kez sayar');
    await iyiler(x, 40, 2);
    sorulur(await markala(x, 40), /Önceki adımdan 3 parça geldi, 3 numara verildi/);
    sorulur(await hatali(x, 40), /Önceki adımdan 3 parça geldi, 3 numara verildi/);
    assert.equal((await iz(x))['hurdaSatiri'], 1);
  });

  test('MRK-U27: başlamamış, duran ve bitmiş operasyonda hatalı reddedilir, numara yanmaz; duruşta Uyarır ise yazılır', async () => {
    const x = await isKur([40], [40]);
    const bos = await iz(x);
    assert.equal((await hatali(x, 40)).durum, 409);
    assert.deepEqual(await iz(x), bos);
    assert.equal((await markala(x, 40)).durum, 200, 'sağlam numara operasyonun hâlini aramaz');
    await baslat(x, 40);
    const durus = (await o().vt.tek<{ id: number }>('SELECT id FROM durus_nedeni WHERE aktif ORDER BY id LIMIT 1'))!.id;
    await o().vt.tx((db) => emirDurdur(db, yonetici, x.emirId, durus, undefined, x.op.get(40)!.isEmriId));
    await ayar('uretim-emirleri.terminal-durusta-sayim', 'durdur');
    const once = await iz(x);
    assert.equal((await hatali(x, 40)).durum, 409);
    assert.deepEqual(await iz(x), once);
    await ayar('uretim-emirleri.terminal-durusta-sayim', 'gec');
    const c = await hatali(x, 40);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const y = await isKur([40], [40]);
    await baslat(y, 40);
    await say(y, 40, 10);
    await o().vt.tx((db) => emirBitir(db, yonetici, y.emirId, undefined, undefined, y.op.get(40)!.isEmriId));
    const biten = await iz(y);
    assert.notEqual((await hatali(y, 40)).durum, 200);
    assert.deepEqual(await iz(y), biten);
  });

  test('MRK-U28: iş merkezi izni olmayan görevli hatalı yazamaz ve numara yanmaz; görevli bu yolla başka sayım yazamaz', async () => {
    const x = await isKur([40], [40]);
    const baska = await isKur([40], [40]);
    await baslat(x, 40);
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('kisitli'), baska.op.get(40)!.isMerkeziId]);
    await ayar('uretim-emirleri.terminal-kapsam-disi', 'durdur');
    const once = await iz(x);
    assert.equal((await hatali(x, 40, {}, 'kisitli')).durum, 403);
    assert.deepEqual(await iz(x), once);
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('kisitli'), x.op.get(40)!.isMerkeziId]);
    assert.equal((await hatali(x, 40, {}, 'kisitli')).durum, 200);
    const kisi = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('gorevli')!)))!;
    await assert.rejects(o().vt.tx((db) => emirSayim(db, kisi, x.emirId, { tur: 'hurda', adet: 1, hurdaNedeniId: nedenId }, { isEmriId: x.op.get(40)!.isEmriId })), { kod: 'YETKI_YOK' });
  });

  test('MRK-U29: hatalı markalamanın hurdası eksi sayımla, kayıt düzeltmeyle ve Üretim girişi tablosundan düşürülmez; fazlası düşer', async () => {
    const x = await isKur([40], [40]);
    await baslat(x, 40);
    const h = await hatali(x, 40);
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    const ileti = new RegExp(`OP 40: 1 parça seri numarasıyla hurdada \\(${h.govde.seriNo}\\)`);
    await say(x, 40, 1, 'hurda');
    await say(x, 40, -1, 'hurda');
    await assert.rejects(say(x, 40, -1, 'hurda'), ileti);
    const sayimId = (await o().sahip.tek<{ id: number }>("SELECT id::int AS id FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda' ORDER BY id LIMIT 1", [x.emirId]))!.id;
    const duzelt = await istek<Hata>('yonetici', 'POST', `/adimli-emirler/${x.emirId}/elle-duzeltme`, { sayimId, adet: 0, hurdaNedeniId: null, neden: 'Deneme düzeltme' });
    assert.equal(duzelt.durum, 409, JSON.stringify(duzelt.govde));
    assert.match(duzelt.govde.mesaj ?? '', ileti);
    const bag = { kayitAdi: () => Promise.resolve('Deneme'), telafiYaz: () => Promise.resolve() } as unknown as Parameters<typeof toplamlariYaz>[3];
    const tablo = await o().vt.tx((db) => toplamlariYaz(db, yonetici, {
      operasyonlar: [{ isEmriId: x.op.get(40)!.isEmriId, hurda: { eski: 1, yeni: 0 } }], operatorId: null, tarih: null, neden: 'Deneme düzeltme', hurdaNedeniId: null,
    }, bag)).then(() => null, (e: unknown) => e as Error);
    assert.match(tablo?.message ?? '', ileti);
    assert.equal((await iz(x))['hurda'], 1);
  });

  test('MRK-U31: iş ortasında emre özel tanım açılınca verilen numara sıfırlanmaz', async () => {
    const x = await isKur([40], [40], 3);
    await iyiler(x, 40, 2);
    const c = await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: x.malzemeNo, uretimEmriId: x.emirId, opNo: 40, seriSablonu: 'OZ-{PARCA}-{SEQ:4}', alanlar: [{ ad: 'Seri no', icerik: 'seri', yontem: 'lazer' }],
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    x.op.get(40)!.tanimId = tanimSemasi.parse(c.govde).id;
    assert.equal((await ozet(x, 40)).sinir?.verilen, 2);
    await iyiler(x, 40, 1);
    sorulur(await markala(x, 40), /^Emrin adedi 3, 3 numara verildi\.$/);
  });

  test('MRK-U32: hatalının hurdası okutulan kartın lotuna yazılır; kart yoksa stoğun seçtiği lota ve uyarısıyla', async () => {
    const x = await isKur([40], [40]);
    const lot = async (sira: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4, $5) RETURNING id', [x.emirId, sira, x.malzemeNo, yonetici.id, `ORN-L${String(sira)}`]))!.id;
    const [ilk, ikinci] = [await lot(1), await lot(2)];
    await baslat(x, 40);
    const kartli = await hatali(x, 40, { refakatPartisiId: ikinci });
    assert.equal(kartli.durum, 200, JSON.stringify(kartli.govde));
    // Kartsız sayımda lotu ve uyarıyı stok verir; markalama ikisini de taşır.
    sayimLotuCozucusuKaydet((_db, g) => Promise.resolve(g.refakatPartisiId === null ? { refakatPartisiId: ilk, uyari: 'ORN lot uyarısı' } : { refakatPartisiId: g.refakatPartisiId, uyari: null }));
    const kartsiz = await hatali(x, 40).finally(() => { sayimLotuCozucusuKaydet(sayimLotu); });
    assert.equal(kartsiz.durum, 200, JSON.stringify(kartsiz.govde));
    assert.doesNotMatch(kartli.govde.uyari ?? '', /ORN lot uyarısı/);
    assert.match(kartsiz.govde.uyari ?? '', /^ORN lot uyarısı/);
    const satirlar = await o().sahip.sorgu<{ lot: number | null }>("SELECT refakat_partisi_id AS lot FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda' ORDER BY id", [x.emirId]);
    assert.deepEqual(satirlar.map((s) => s.lot), [ikinci, ilk]);
  });

  test('MRK-U33: nedensiz eski hatalı ve sonradan hurdaya ayrılan birim emrin hurdasını tutmaz', async () => {
    const eski = await isKur([40], [40]);
    await baslat(eski, 40);
    const sonradan = await isKur([40], [40]);
    await baslat(sonradan, 40);
    const birim = await o().sahip.tek<{ id: number }>(
      `INSERT INTO markalama_birimi (seri_no, tanim_id, malzeme_id, uretim_emri_id, sira, durum, kisi_id) VALUES ('ORN-ESKI-1', $1, $2, $3, 900, 'hurda', $4) RETURNING id`,
      [eski.op.get(40)!.tanimId, eski.malzemeNo, eski.emirId, yonetici.id]);
    await o().sahip.sorgu("INSERT INTO markalama_birim_olayi (birim_id, olay, kisi_id) VALUES ($1, 'hatali_markalama', $2)", [birim!.id, yonetici.id]);
    const iyi = await markala(sonradan, 40);
    // İş emri bağı ve yazılmama nedeni tutulmadan önce hurdaya ayrılmış kayıt.
    await o().sahip.sorgu("UPDATE markalama_birimi SET durum = 'hurda' WHERE id = $1", [iyi.govde.id]);
    await o().sahip.sorgu("INSERT INTO markalama_birim_olayi (birim_id, olay, hurda_nedeni_id, kisi_id) VALUES ($1, 'hurda', $2, $3)", [iyi.govde.id, nedenId, yonetici.id]);
    for (const x of [eski, sonradan]) {
      await say(x, 40, 1, 'hurda');
      await say(x, 40, -1, 'hurda');
      assert.equal((await iz(x))['hurda'], 0);
    }
  });

  test('MRK-U35: hatalının hurdası iş emrine bağlıdır; operasyon numarası kaysa da düşürülemez, eski kayıt operasyon kimliğiyle bulunur', async () => {
    const x = await isKur([40], [40]);
    await baslat(x, 40);
    const h = await hatali(x, 40);
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.equal((await o().sahip.tek<{ id: number }>('SELECT hurda_is_emri_id AS id FROM markalama_birimi WHERE id = $1', [h.govde.id]))?.id, x.op.get(40)!.isEmriId);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET op_no = 50 WHERE id = $1', [x.op.get(40)!.isEmriId]);
    await assert.rejects(say(x, 40, -1, 'hurda'), /OP 50: 1 parça seri numarasıyla hurdada/);
    const operasyonId = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) SELECT $1, 40, id FROM rota_revizyonu WHERE malzeme_id = $1 RETURNING id', [x.malzemeNo]))!.id;
    await o().sahip.sorgu('UPDATE markalama_tanimi SET operasyon_id = $2 WHERE id = $1', [x.op.get(40)!.tanimId, operasyonId]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_id = $2 WHERE id = $1', [x.op.get(40)!.isEmriId, operasyonId]);
    await o().sahip.sorgu('UPDATE markalama_birimi SET hurda_is_emri_id = NULL WHERE id = $1', [h.govde.id]);
    await assert.rejects(say(x, 40, -1, 'hurda'), /OP 50: 1 parça seri numarasıyla hurdada/);
  });

  test('MRK-U34: emirde olmayan operasyonda hatalı markalanmaz, numara yanmaz; bağımsız operasyona emrin adedi girer', async () => {
    const x = await isKur([10, 40], [40]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'bagimsiz', devir_adedi = NULL WHERE id = $1", [x.op.get(40)!.isEmriId]);
    const { sinir } = await ozet(x, 40);
    assert.deepEqual([sinir?.giren, sinir?.ilkAdim], [10, true]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET op_no = 45 WHERE id = $1', [x.op.get(40)!.isEmriId]);
    const once = await iz(x);
    const c = await hatali(x, 40);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /Bu emirde bu operasyon yok/);
    assert.deepEqual(await iz(x), once);
  });

  const siradaki = async (x: Is, no: number) => onizlemeCevabi.parse((await istek('gorevli', 'GET', `/markalama/tanimlar/${x.op.get(no)!.tanimId}/onizleme?emirId=${x.emirId}`)).govde).numaralar[0]!;
  const olaylar = async (id: number) => birimAyrintisiCevabi.parse((await istek('gorevli', 'GET', `/markalama/birimler/${id}`)).govde).olaylar.map((y) => [y.olay, y.aciklama]);
  const listeAciklamasi = async (x: Is, id: number) => birimlerCevabi.parse((await istek('gorevli', 'GET', `/markalama/birimler?emirId=${x.emirId}`)).govde).birimler.find((b) => b.id === id)?.aciklama;
  const yenidenYazildi = (id: number, ek: Record<string, unknown>, ad = 'gorevli', kimlik?: string): Promise<Marka> => istek(ad, 'POST', `/markalama/birimler/${id}/yeniden-yazildi`, { neden: 'Kayık', ...ek }, kimlik);

  test('MRK-U36: yeniden yazılan parça numarasını sağlam alır, neden geçmişte durur, hurda yazılmaz; nedensiz ve hurdayla birlikte girilmez', async () => {
    const x = await isKur([40], [40]);
    await baslat(x, 40);
    const seriNo = await siradaki(x, 40);
    const bos = await iz(x);
    for (const ek of [
      { yenidenYazim: { neden: '  ', seriNo } }, { yenidenYazim: { neden: 'a'.repeat(101), seriNo } }, { yenidenYazim: { neden: 'Silik' } },
      { sonuc: 'hatali', hurdaNedeniId: nedenId, yenidenYazim: { neden: 'Silik', seriNo } },
    ]) assert.equal((await markala(x, 40, ek)).durum, 400, JSON.stringify(ek));
    assert.deepEqual(await iz(x), bos);
    const kimlik = randomUUID();
    const c = await markala(x, 40, { yenidenYazim: { neden: 'Silik', seriNo } }, 'gorevli', kimlik);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.seriNo, c.govde.durum, c.govde.verilen], [seriNo, 'saglam', 1]);
    assert.equal((await markala(x, 40, { yenidenYazim: { neden: 'Silik', seriNo } }, 'gorevli', kimlik)).govde.id, c.govde.id);
    assert.deepEqual(await iz(x), { birim: 1, olay: 2, sayac: 1, hurdaSatiri: 0, hurda: 0 });
    assert.deepEqual(await olaylar(c.govde.id), [['markalandi', null], ['yeniden_yazildi', 'Silik']]);
    assert.equal((await markala(x, 40, { yenidenYazim: { neden: 'a'.repeat(100), seriNo: await siradaki(x, 40) } })).durum, 200);
  });

  test('MRK-U37: yeniden yazarken başka istasyon numara aldıysa kayıt reddedilir ve iz kalmaz; yanlış numara aşım sorusundan önce söylenir', async () => {
    const x = await isKur([40], [40], 1);
    const seriNo = await siradaki(x, 40);
    await iyiler(x, 40, 1);
    const once = await iz(x);
    const c = await markala(x, 40, { yenidenYazim: { neden: 'Silik', seriNo } });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', new RegExp(`^Sıradaki numara değişti: parçada ${seriNo}, şimdi S40-.*-0002\\. Numara verilmedi; vazgeçin ve parçayı S40-.*-0002 numarasıyla yeniden yazın\\.$`));
    assert.equal(c.govde.ayrinti ?? null, null);
    assert.deepEqual(await iz(x), once);
  });

  test('MRK-U38: aşımla yeniden yazılan parçada gerekçe, yeniden yazım nedeni ve sonraki red notu listede birlikte okunur', async () => {
    const x = await isKur([40], [40], 1);
    await iyiler(x, 40, 1);
    const yenidenYazim = { neden: 'Silik', seriNo: await siradaki(x, 40) };
    sorulur(await markala(x, 40, { yenidenYazim }), /^Emrin adedi 1, 1 numara verildi\.$/);
    const c = await markala(x, 40, { yenidenYazim, asimGerekcesi: 'Deneme' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await istek('yonetici', 'POST', `/markalama/birimler/${c.govde.id}/durum`, { komut: 'red', aciklama: 'Ölçü dışı', surum: c.govde.surum })).durum, 200);
    const asim = 'Sınır aşıldı (emir 1, gelen 1, verilen 1): Deneme';
    assert.equal(await listeAciklamasi(x, c.govde.id), `${asim} · Yeniden yazıldı: Silik · Ölçü dışı`);
    const emirNo = (await o().vt.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [x.emirId]))!.no;
    const m = markalananMalzemelerCevabi.parse((await istek('yonetici', 'GET', `/markalama/markalanan-malzemeler?metin=${encodeURIComponent(emirNo)}`)).govde);
    assert.deepEqual(m.satirlar.map((y) => y.aciklamalar), [[asim, 'Yeniden yazıldı: Silik', 'Ölçü dışı']]);
  });

  test('MRK-U39: numarası verilmiş parça da yeniden yazılır: numara ve sayım değişmez, eski okutma düşer; yalnız sağlam birimde ve güncel sürümle', async () => {
    const x = await isKur([40], [40]);
    await iyiler(x, 40, 1);
    const ilk = birimlerCevabi.parse((await istek('gorevli', 'GET', `/markalama/birimler?emirId=${x.emirId}`)).govde).birimler[0]!;
    const okut = async () => (await istek<{ surum: number; dogrulamaZamani: string | null }>('gorevli', 'POST', '/markalama/birimler/dogrula', { tanimId: ilk.tanimId, seriNo: ilk.seriNo })).govde;
    const okunan = await okut();
    assert.notEqual(okunan.dogrulamaZamani, null);
    const once = await iz(x);
    assert.equal((await yenidenYazildi(ilk.id, { surum: ilk.surum })).durum, 409, 'eski sürüm');
    assert.equal((await yenidenYazildi(ilk.id, { surum: okunan.surum, neden: ' ' })).durum, 400);
    assert.equal((await yenidenYazildi(999999, { surum: 1 })).durum, 404);
    assert.deepEqual(await iz(x), once);
    const kimlik = randomUUID();
    const c = await yenidenYazildi(ilk.id, { surum: okunan.surum }, 'gorevli', kimlik);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.durum, c.govde.dogrulamaZamani, c.govde.seriNo], ['saglam', null, ilk.seriNo]);
    assert.equal((await yenidenYazildi(ilk.id, { surum: okunan.surum }, 'gorevli', kimlik)).durum, 200);
    assert.deepEqual(await iz(x), { ...once, olay: once['olay']! + 1 });
    assert.deepEqual((await olaylar(ilk.id)).at(-1), ['yeniden_yazildi', 'Kayık']);
    const sonra = await okut();
    assert.notEqual(sonra.dogrulamaZamani, null, 'yeni yazım okutulur');
    const red = await istek<{ surum: number }>('yonetici', 'POST', `/markalama/birimler/${ilk.id}/durum`, { komut: 'red', surum: sonra.surum });
    assert.equal((await yenidenYazildi(ilk.id, { surum: red.govde.surum })).durum, 409, 'red birimde yazılmaz');
  });

  test('MRK-U30: hurda nedenlerini Markalama Görevlisi okur', async () => {
    assert.equal((await istek('gorevli', 'GET', '/hurda-nedenleri?yalnizAktif=true')).durum, 200);
    assert.equal((await istek('gorevli', 'GET', '/durus-nedenleri')).durum, 403);
  });
});
