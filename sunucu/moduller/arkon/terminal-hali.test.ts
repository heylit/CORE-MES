import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { adimDurumuCevabi, adimMatrisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { isTakibiCevabi } from '#paylasilan/sozlesme/is-takibi.ts';
import { uretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { kablola } from '../../kablolama.ts';
import { uygulamaSecenekleri } from '../../uygulama-secenekleri.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { emirBaslat, emirBitir, emirSayim, gelenParcaAdimlari, hataliKarariVer, testAcilisKontrolModeli, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { isEmriTerminalHalleri, isEmriYayinDurumlari } from './disari.ts';
import * as sorgular from './sorgular.ts';
import { hicGonderilmeyenler } from './terminal-hali.ts';

// 5363: "Terminale gönderildi" maddesi şablonda kapalıyken de işin terminaldeki yeri bilinir. Üretim tablosu, Hazırlık listesi ve terminalin
// başlatma kapısı aynı şeyi söyler. Veri uydurmadır.
describe('işin terminaldeki yeri (5363, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let kisi: Kullanici;
  let cerez = '';
  let [projeId, tipId, gkkTipi, kymTipi, urunNo, rev, firma, istasyonId, makineId, neden] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);
  async function istek(yontem: 'GET' | 'POST' | 'PUT', yol: string, govde?: object) {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: cerez, 'istek-kimligi': randomUUID() }, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, metin: c.body, govde: () => c.json<unknown>() };
  }
  async function oku(yol: string): Promise<unknown> {
    const c = await istek('GET', yol);
    assert.equal(c.durum, 200, c.metin);
    return c.govde();
  }
  const adim = (opNo: number, ek: Partial<IsEmriGirdisi> = {}): IsEmriGirdisi => ({
    sira: opNo / 10, opNo, ad: `Adım ${String(opNo)}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId }, ayarSuresiDk: '10', birimSureDk: '1',
    terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], ...ek,
  });
  const kaynaksiz = { ayarSuresiDk: null, birimSureDk: null, terminGun: 2 } as const;
  async function emirAc(adimlar: IsEmriGirdisi[] = [adim(10)]): Promise<{ id: number; isler: number[] }> {
    const c = await tx((db) => uretimEmriAc(db, kisi, { malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, projeId, isEmirleri: adimlar }));
    return { id: c.uretimEmriId, isler: c.isEmriIdleri };
  }
  const kimlik = (is: number, pay?: number) => `tmi-ie-${String(is)}${pay === undefined ? '' : `-p${String(pay)}`}`;
  // Gönderilmiş, taslak (hiç gönderilmemiş) ya da geri çekilmiş paket.
  const PAKET = { g: { status: 'published', version: 1, publishedAt: 1764500000000 }, t: { status: 'draft', version: 0 }, c: { status: 'draft', version: 1, publishedAt: 1764500000000 } } as const;
  const paketYaz = (is: number, hal: keyof typeof PAKET, pay?: number) => tx(async (db) => {
    const surum = (await sorgular.belge(db, 'pkgs', kimlik(is, pay)))?.surum ?? 0;
    await sorgular.belgeYaz(db, 'pkgs', kimlik(is, pay), { id: kimlik(is, pay), ...PAKET[hal] }, surum + 1, kisi.id);
  });
  async function bol(is: number, pay: number): Promise<void> {
    await o().sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now(), now() + interval '1 hour', $3)`, [is, makineId, kisi.id]);
    await o().sahip.sorgu(`INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis)
      SELECT $1, n, 5, $2, now(), now() + interval '1 hour' FROM generate_series(1, $3::int) n`, [is, makineId, pay]);
  }
  const elle = (is: number, olay: 'onay' | 'eksik') => o().sahip.sorgu(
    "INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, kisi_id, gerekce) VALUES ($1, 'yayin', $2, 'eksik', $3, 'ORN gerekçe')", [is, olay, kisi.id]);
  // Şablonun bütün maddeleri kapalı ya da açık; türü şablonsuz her adım varsayılana bakar.
  let sablonAcik: boolean | 'yalniz-yayin' | null = null;
  async function sablon(gerekli: boolean | 'yalniz-yayin'): Promise<void> {
    if (sablonAcik === gerekli) return;
    sablonAcik = gerekli;
    const { maddeler } = await oku('/hazirlik-maddeleri') as { maddeler: { kod: string; acik: boolean; durduran: boolean }[] };
    const { turler } = await oku('/hazirlik-sablonu') as { turler: { operasyonTipiId: number | null; surum: number | null }[] };
    const c = await istek('PUT', '/hazirlik-sablonu/varsayilan', {
      satirlar: maddeler.filter((m) => m.acik || m.durduran).map((m) => ({ madde: m.kod, gerekli: gerekli === 'yalniz-yayin' ? m.kod === 'yayin' : gerekli, rolId: null, gun: 0 })), beklenenSurum: turler.find((t) => t.operasyonTipiId === null)!.surum, gerekce: 'ORN gerekçe',
    });
    assert.equal(c.durum, 200, c.metin);
  }
  async function matris(id: number) {
    const m = adimMatrisiCevabi.parse(await oku('/adimli-emirler/adim-matrisi')).emirler.find((e) => e.emirId === id)!.adimlar;
    const d = adimDurumuCevabi.parse(await oku(`/adimli-emirler/${String(id)}/adim-durumu`)).adimlar;
    assert.deepEqual(d.map((a) => a.terminal), m.map((a) => a.terminal), 'Adım Durumu matrisle aynı alanı verir');
    return m;
  }
  const terminali = async (e: { id: number }) => (await matris(e.id)).map((a) => a.terminal);
  const panodaki = async () => new Map(uretimPanosuCevabi.parse(await oku('/arkon/uretim-panosu')).hazirlik!.isler.map((i) => [i.isEmriId, i]));
  const baslat = (is: number, pay?: number) => istek('POST', '/arkon/kayitlar/events/ekle', { satirlar: [{ cid: randomUUID(), at: Date.now(), pkgId: kimlik(is, pay), state: 'running', machine: 'THLI' }], kaynak: 'thl' });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('arkon_terminal_hali');
    const { vt, ayar, sahip } = ortam;
    kisi = (await vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }))))!;
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.THL', 'ORN proje', $1) RETURNING id", [kisi.id]);
    tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('THL', 'ORN tip', 'TAL') RETURNING id");
    [gkkTipi, kymTipi] = [await ekle("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK' AND grup = 'KAL'"), await ekle("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KYM' AND grup = 'KAL'")];
    firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN fasoncu', 'tedarikci', $1, true) RETURNING id", [kisi.id]);
    neden = await ekle("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('THL-H', 'ORN ölçü dışı', 971) RETURNING id");
    const merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('THLM', 'ORN merkez') RETURNING id");
    istasyonId = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('THLI', 'ORN istasyon', $1, 'talasli') RETURNING id", [merkez]);
    await sahip.sorgu("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('THLK', 'ORN kalite', $1, 'kalite')", [merkez]);
    makineId = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('THLMK', 'ORN tezgah', $1) RETURNING id", [istasyonId]);
    await sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [kisi.id, istasyonId]);
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('THL-', 0)");
    urunNo = await ekle(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
      VALUES ('thl-1', 'mamul', 'THL-', 1, 'aktif', $1, $2, $2) RETURNING no AS id`, [JSON.stringify({ id: 'thl-1', com: { ad: 'ORN mamul', birim: 'adet' } }), kisi.id]);
    rev = await ekle(`INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
      VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [urunNo, kisi.id]);
    app = await uygulamaKur(uygulamaSecenekleri(vt, ayar));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' } });
    cerez = String(g.headers['set-cookie']).split(';')[0]!;
    await sablon(false);
  });
  after(async () => { testAcilisKontrolModeli('rota'); await app?.close(); await ortam?.kaldir(); });

  test('bölünmüş iş: paylar gönderilince iki ekran da terminalde der, biri geri çekilince ikisi de gönderilmedi; adet kilidinin okuması değişmez', async () => {
    const e = await emirAc();
    const is = e.isler[0]!;
    await bol(is, 2);
    const goster = async () => ({ liste: (await terminali(e))[0], tablo: (await panodaki()).get(is)!.paket, kilit: (await tx((db) => isEmriYayinDurumlari(db, [is]))).get(is)!.durum });
    await paketYaz(is, 't');
    assert.deepEqual(await goster(), { liste: 'gonderilmedi', tablo: 'draft', kilit: 'yok' });
    await paketYaz(is, 'g', 1);
    assert.deepEqual(await goster(), { liste: 'gonderilmedi', tablo: 'draft', kilit: 'yok' });
    await paketYaz(is, 'g', 2);
    assert.deepEqual(await goster(), { liste: 'gonderildi', tablo: 'published', kilit: 'yok' });
    await paketYaz(is, 'c', 1);
    assert.deepEqual(await goster(), { liste: 'gonderilmedi', tablo: 'draft', kilit: 'yok' });
    // Bütün gönderilmişken payın geri çekilmesi: liste ve tablo payı, kilit bugünkü gibi bütünü okur.
    await paketYaz(is, 'g');
    assert.deepEqual(await goster(), { liste: 'gonderilmedi', tablo: 'draft', kilit: 'tamam' });
  });

  test('bölme üç paydan ikiye inince eski payın taslağı işi gönderilmemiş göstermez; bütünle açılan pay gönderilmiştir', async () => {
    const [azalan, butunden] = [await emirAc(), await emirAc()];
    const [a, b] = [azalan.isler[0]!, butunden.isler[0]!];
    await bol(a, 2);
    await paketYaz(a, 'g', 1);
    await paketYaz(a, 'g', 2);
    await paketYaz(a, 't', 3);
    await bol(b, 2);
    await paketYaz(b, 'g');
    await paketYaz(b, 'g', 1);
    const p = await panodaki();
    assert.deepEqual([(await terminali(azalan))[0], p.get(a)!.paket, (await terminali(butunden))[0], p.get(b)!.paket], ['gonderildi', 'published', 'gonderildi', 'published']);
    assert.deepEqual([...await tx((db) => isEmriYayinDurumlari(db, [a, b]))].map(([, d]) => d.durum), ['yok', 'tamam']);
  });

  test('listenin dediği terminalin başlatma kararıdır: elle onaylı, geri çekilmiş, gönderilmiş ve gönderilmemiş iş; şablon açık ve kapalı', { timeout: 60_000 }, async () => {
    for (const acik of [true, false]) {
      const kur = async (paket: 'g' | 't' | 'c' | null, onay: 'onay' | 'eksik' | null) => {
        const e = await emirAc();
        if (paket !== null) await paketYaz(e.isler[0]!, paket);
        if (onay !== null) await elle(e.isler[0]!, onay);
        return e;
      };
      const haller = [
        ['kaydı yok', await kur(null, null), 'gonderilmedi'], ['taslak', await kur('t', null), 'gonderilmedi'], ['gönderilmiş', await kur('g', null), 'gonderildi'],
        ['taslak, elle onaylı', await kur('t', 'onay'), 'gonderildi'], ['kaydı yok, elle onaylı', await kur(null, 'onay'), 'gonderildi'], ['geri çekilmiş, elle onaylı', await kur('c', 'onay'), 'gonderilmedi'],
      ] as const;
      const eksikli = await kur('g', 'eksik');
      // Eksik madde başlatmayı kendi kuralıyla durdurur; burada yalnız gönderim ölçülür, madde listesi okuma için açılıp kapanır.
      await sablon(acik);
      assert.equal((await terminali(eksikli))[0], 'gonderildi', 'elle "hazır değil" paketin yerini değiştirmez');
      const okunan = [];
      for (const [, e] of haller) okunan.push((await terminali(e))[0]);
      assert.deepEqual(okunan, haller.map((h) => h[2]), `şablon ${acik ? 'açık' : 'kapalı'}`);
      await sablon(false);
      for (const [ad, e, beklenen] of haller) {
        const c = await baslat(e.isler[0]!);
        assert.equal(c.durum, beklenen === 'gonderildi' ? 200 : 400, `${ad}: ${c.metin}`);
        if (beklenen === 'gonderilmedi') assert.match(c.metin, /Terminale gönderilmedi/, ad);
      }
    }
  });

  test('terminale gitmeyen adım şablondan değil kendisinden bilinir: fason, firması beklenen fason, dış kontrol, otomatik kontrol, kalite kararı', { timeout: 60_000 }, async () => {
    testAcilisKontrolModeli('rota');
    const rotali = await emirAc([
      adim(10), adim(20, { kaynak: { tur: 'fason', id: firma }, ...kaynaksiz, kontrolTuru: 'kontrolsuz' }), adim(30, { kaynak: null, operasyonTipiId: gkkTipi, kontrolDisi: true, ...kaynaksiz }),
      adim(40, { kaynak: null, fasonFirmasiz: true, ...kaynaksiz, kontrolTuru: 'kontrolsuz' }), adim(50, { kaynak: null, operasyonTipiId: kymTipi, kontrolDisi: true, ...kaynaksiz }), adim(60),
    ]);
    testAcilisKontrolModeli('eski');
    const otomatik = await emirAc([adim(10), adim(20, { kaynak: { tur: 'fason', id: firma }, ...kaynaksiz, kontrolTuru: 'gkk' }), adim(30)]);
    testAcilisKontrolModeli('rota');
    // Kararı bekleyen hatalı kaydının kalite adımı ile rework adımı; sahiplik kayıttan okunur.
    const hatali = await emirAc([adim(10), adim(20), adim(30)]);
    const kalite = hatali.isler[1]!;
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id)
      VALUES ($1, $2, $1, $3, $4, $5, 1, $6)`, [hatali.id, hatali.isler[0], kalite, hatali.isler[2], neden, kisi.id]);
    for (const acik of [true, false]) {
      await sablon(acik);
      assert.deepEqual(await terminali(rotali), ['gonderilmedi', null, null, null, null, 'gonderilmedi'], 'rotalı');
      const o1 = await matris(otomatik.id);
      assert.equal(o1.length, 4, 'fasonun ardına otomatik kontrol adımı girer');
      assert.deepEqual(o1.map((a) => a.terminal), ['gonderilmedi', null, null, 'gonderilmedi'], 'otomatik kontrol');
      assert.deepEqual(await terminali(hatali), ['gonderilmedi', null], 'kalite kararı görünür, karar beklerken rework adımı listede yoktur');
      const p = await panodaki();
      const tabloda = (e: { isler: number[] }) => e.isler.map((i) => p.has(i));
      assert.deepEqual(tabloda(rotali), [true, false, false, false, false, true]);
      assert.deepEqual(o1.map((a) => p.has(a.isEmriId)), [true, false, false, true]);
      assert.deepEqual(hatali.isler.map((i) => p.get(i)?.terminaleGitmez === true), [false, true, false]);
    }
  });

  const durumu = async (e: { id: number }) => adimDurumuCevabi.parse(await oku(`/adimli-emirler/${String(e.id)}/adim-durumu`)).adimlar;
  test('5374: maddesi kapalı, gönderilmemiş iş "Başlayabilir" demez; yalnız başlayabilecek adım değişir, gönderilince eski hâline döner', async () => {
    await sablon(false);
    const e = await emirAc([adim(10), adim(20)]);
    const statu = async () => (await durumu(e)).map((a) => a.sistemStatusu);
    assert.deepEqual(await statu(), ['yayin', 'onceki']);
    assert.deepEqual((await durumu(e))[0]!.nedenler, ['Terminale gönderilmedi']);
    assert.deepEqual((await matris(e.id)).map((a) => a.sistemStatusu), ['yayin', 'onceki'], 'matris aynı hesabı okur');
    await paketYaz(e.isler[0]!, 'g');
    assert.deepEqual(await statu(), ['baslayabilir', 'onceki']);
    await paketYaz(e.isler[0]!, 'c');
    assert.deepEqual(await statu(), ['yayin', 'onceki']);
  });

  test('5374: elle yazılan statü gönderme ve geri çekmeyle düşmez; tek adımda ve toplu yazımda aynı', async () => {
    await sablon(false);
    const [tek, toplu] = [await emirAc(), await emirAc()];
    const yol = `/adimli-emirler/${String(tek.id)}/is-emirleri/${String(tek.isler[0])}/statu-yaz`;
    const c1 = await istek('POST', yol, { statu: 'firma', not: 'ORN not', sistemStatusu: 'yayin' });
    assert.equal(c1.durum, 200, c1.metin);
    const c2 = await istek('POST', '/adimli-emirler/statu-toplu', { kalemler: [{ emirId: toplu.id, isEmriId: toplu.isler[0], statu: 'firma', not: 'ORN not', sistemStatusu: 'yayin' }] });
    assert.equal(c2.durum, 200, c2.metin);
    const elleler = async () => [(await durumu(tek))[0]!.elle?.statu, (await matris(toplu.id))[0]!.elle?.statu];
    assert.deepEqual(await elleler(), ['firma', 'firma']);
    for (const hal of ['g', 'c', 'g'] as const) {
      for (const e of [tek, toplu]) await paketYaz(e.isler[0]!, hal);
      assert.deepEqual(await elleler(), ['firma', 'firma'], hal);
    }
  });

  test('5374: iş panosu gönderilmemiş işi ayrı gösterir, açtırmaz; bir payı gönderilen bölünmüş iş açılır', async () => {
    const [gitmeyen, giden, bolunen] = [await emirAc(), await emirAc(), await emirAc()];
    await paketYaz(giden.isler[0]!, 'g');
    await bol(bolunen.isler[0]!, 2);
    await paketYaz(bolunen.isler[0]!, 'g', 1);
    const isler = isTakibiCevabi.parse(await oku('/arkon/is-takibi')).isler;
    assert.deepEqual([gitmeyen, giden, bolunen].map((e) => isler.find((i) => i.isEmriId === e.isler[0])!.sutun), ['gonderilmedi', 'baslayabilir', 'baslayabilir']);
    assert.equal(isler.some((i) => i.sutun === 'gonderilmedi' && i.eylemler.includes('ac')), false);
  });

  test('5374: terminale gitmeyen adım iş panosunda da "Terminale gönderilmedi" değildir; rotasız iş terminale gider, gönderilince açılır', async () => {
    await sablon(false);
    testAcilisKontrolModeli('rota');
    const kontrollu = await emirAc([adim(10), adim(20, { kaynak: { tur: 'fason', id: firma }, ...kaynaksiz, kontrolTuru: 'kontrolsuz' }), adim(30, { kaynak: null, operasyonTipiId: gkkTipi, kontrolDisi: true, ...kaynaksiz })]);
    const [hatali, rotasiz] = [await emirAc([adim(10), adim(20)]), await emirAc()];
    const kalite = hatali.isler[0]!;
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id)
      VALUES ($1, $2, $1, $3, $2, $4, 1, $5)`, [hatali.id, hatali.isler[1], kalite, neden, kisi.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = NULL WHERE id = $1', [rotasiz.id]);
    const sutunlar = async () => { const l = isTakibiCevabi.parse(await oku('/arkon/is-takibi')).isler; return (is: number) => l.find((i) => i.isEmriId === is)?.sutun ?? null; };
    const s1 = await sutunlar();
    assert.deepEqual(kontrollu.isler.map(s1), ['gonderilmedi', null, null], 'fason ve dış kontrol panoda yok');
    assert.deepEqual([s1(kalite), (await matris(hatali.id))[0]!.terminal], ['baslayabilir', null], 'kalite kararı bekleyen adım bugünkü yerinde');
    assert.deepEqual([s1(rotasiz.isler[0]!), (await matris(rotasiz.id))[0]!.terminal], ['gonderilmedi', 'gonderilmedi']);
    await paketYaz(rotasiz.isler[0]!, 'g');
    assert.equal((await sutunlar())(rotasiz.isler[0]!), 'baslayabilir');
  });

  test('5374: bölünmüş işte biten pay gönderilmiş sayılır, kalkan ve başka tezgâha giden pay yanlış söyletmez', async () => {
    await sablon(false);
    const e = await emirAc();
    const is = e.isler[0]!;
    await bol(is, 2);
    const hali = async () => [(await durumu(e))[0]!.sistemStatusu, (await panodaki()).get(is)!.paket];
    await tx((db) => sorgular.belgeYaz(db, 'pkgs', kimlik(is, 1), { id: kimlik(is, 1), status: 'done', version: 1, publishedAt: 1764500000000 }, 1, kisi.id));
    assert.deepEqual(await hali(), ['yayin', 'draft'], 'öteki pay gönderilmedi');
    await paketYaz(is, 'g', 2);
    assert.equal((await hali())[0], 'baslayabilir');
    const oteki = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('THLM2', 'ORN tezgah 2', $1) RETURNING id", [istasyonId]);
    await o().sahip.sorgu('UPDATE plan_yerlesim_parcasi SET makine_id = $2 WHERE is_emri_id = $1 AND parca_no = 2', [is, oteki]);
    assert.equal((await hali())[0], 'baslayabilir', 'taşınan pay gönderilmiş kalır');
    await paketYaz(is, 'c', 2);
    assert.equal((await hali())[0], 'yayin');
    await o().sahip.sorgu('DELETE FROM plan_yerlesim_parcasi WHERE is_emri_id = $1 AND parca_no = 2', [is]);
    assert.equal((await hali())[0], 'baslayabilir', 'plandan kalkan pay sayılmaz');
  });

  test('5374: fasona çevrilen işte elle "hazır değil" kaldırılabilir; içeri dönünce madde yeniden aranır', async () => {
    await sablon('yalniz-yayin');
    const e = await emirAc();
    const is = e.isler[0]!;
    await elle(is, 'eksik');
    const madde = async () => (await durumu(e))[0]!.maddeler.find((m) => m.madde === 'yayin')!.ham;
    assert.equal(await madde(), 'eksik');
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 2, fason_firma_id = $2 WHERE id = $1', [is, firma]);
    assert.equal(await madde(), 'gerekmez');
    const c = await istek('POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(is)}/hazirlik-onay-kaldir`, { madde: 'yayin' });
    assert.equal(c.durum, 200, c.metin);
    const [a] = await durumu(e);
    assert.deepEqual([a!.elleEksikler, a!.terminal, a!.sistemStatusu], [[], null, 'baslayabilir']);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3, ayar_suresi_dk = 10, birim_sure_dk = 1, termin_gun = NULL, fason_firma_id = NULL WHERE id = $1', [is, makineId, istasyonId]);
    assert.equal(await madde(), 'eksik');
    assert.equal((await durumu(e))[0]!.sistemStatusu, 'yayin');
    await sablon(false);
  });

  test('5374: maddesi açık ve elle onaylı iş, kaydı gönderilmemiş olsa da "Başlayabilir"', async () => {
    await sablon('yalniz-yayin');
    const e = await emirAc();
    await elle(e.isler[0]!, 'onay');
    assert.equal((await durumu(e))[0]!.sistemStatusu, 'baslayabilir');
    assert.equal(isTakibiCevabi.parse(await oku('/arkon/is-takibi')).isler.find((i) => i.isEmriId === e.isler[0])!.sutun, 'baslayabilir', 'iş panosu da aynı');
    await sablon(false);
  });

  test('5375: bölünmüş işte madde, tablo ve terminal aynı payları okur; statü de aynı', { timeout: 60_000 }, async () => {
    await sablon('yalniz-yayin');
    const kur = async (butun: 'g' | 't' | null, p1: 'g' | 't' | 'c' | null, p2: 'g' | 't' | 'c' | null) => {
      const e = await emirAc();
      const is = e.isler[0]!;
      await bol(is, 2);
      if (butun !== null) await paketYaz(is, butun);
      if (p1 !== null) await paketYaz(is, p1, 1);
      if (p2 !== null) await paketYaz(is, p2, 2);
      return e;
    };
    for (const [ad, e, acik] of [
      ['bütün taslak, paylar gönderilmiş', await kur('t', 'g', 'g'), true], ['bütün gönderilmiş, pay geri çekilmiş', await kur('g', 'c', 'g'), false],
      ['yalnız ilk pay gönderilmiş', await kur(null, 'g', null), false], ['bütünden açılan paylar', await kur('g', null, null), true],
    ] as const) {
      const [a] = await durumu(e);
      const madde = a!.maddeler.find((m) => m.madde === 'yayin')!.hal;
      assert.deepEqual([madde, a!.terminal, a!.sistemStatusu], acik ? ['tamam', 'gonderildi', 'baslayabilir'] : ['eksik', 'gonderilmedi', 'yayin'], ad);
      const p = (await panodaki()).get(e.isler[0]!)!;
      assert.equal(p.paket, acik ? 'published' : 'draft', ad);
      if (acik) { const c = await baslat(e.isler[0]!, 1); assert.equal(c.durum, 200, `${ad}: ${c.metin}`); }
    }
    await sablon(false);
  });

  test('5374: terminale gitmeyen adımda madde şablonda açık olsa da aranmaz; statü "Terminale gönderilmedi" demez', async () => {
    await sablon('yalniz-yayin');
    const e = await emirAc([adim(10), adim(20, { kaynak: { tur: 'fason', id: firma }, ...kaynaksiz, kontrolTuru: 'kontrolsuz' }), adim(30)]);
    const d = await durumu(e);
    assert.deepEqual(d.map((a) => a.maddeler.find((m) => m.madde === 'yayin')!.hal), ['eksik', 'gerekmez', 'eksik']);
    assert.deepEqual(d.map((a) => a.sistemStatusu), ['yayin', 'onceki', 'yayin']);
    await sablon(false);
  });

  // 5439: biten operasyona sonradan gelen parça. Hatalı kaydı ürünün ucundan açılır, karar ürünün komutuyla verilir.
  let bosMakine = 0;
  const makineliEmir = async () => {
    bosMakine = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('THLG' || (SELECT count(*) FROM makine), 'ORN tezgah', $1) RETURNING id", [istasyonId]);
    const kaynak = { kaynak: { tur: 'makine', id: bosMakine } } as const;
    return emirAc([adim(10, kaynak), adim(20, kaynak), adim(30, kaynak)]);
  };
  const yap = async (emirId: number, isEmriId: number, adet: number): Promise<void> => {
    await tx((db) => emirBaslat(db, kisi, emirId, [bosMakine], undefined, isEmriId));
    if (adet > 0) await tx((db) => emirSayim(db, kisi, emirId, { tur: 'saglam', adet }, { isEmriId, ilkParca: 'gerekmez' }));
    await tx((db) => emirBitir(db, kisi, emirId, undefined, undefined, isEmriId));
  };
  const ayir = async (emirId: number, isEmriId: number, adet: number): Promise<{ kayitId: number; kol: number }> => {
    const c = await istek('POST', `/uretim-emirleri/${String(emirId)}/hatali`, { isEmriId, hurdaNedeniKodu: 'THL-H', adet, aciklama: null });
    assert.equal(c.durum, 200, c.metin);
    const g = c.govde() as { kayitId: number; hedefEmir: { id: number } };
    return { kayitId: g.kayitId, kol: g.hedefEmir.id };
  };
  const kabul = (kayitId: number) => tx((db) => hataliKarariVer(db, kisi, kayitId, { karar: 'kabul', not: null, ncrKimlik: null }));
  const adimiOl = async (emirId: number, opNo: number): Promise<number> =>
    (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2 AND tur = 'rota'", [emirId, opNo]))!.id;
  const terminaldeki = async (is: number): Promise<Record<string, unknown> | undefined> =>
    ((await oku('/arkon/belgeler/pkgs')) as { belgeler: { kimlik: string; govde: Record<string, unknown> }[] }).belgeler.find((b) => b.kimlik === kimlik(is))?.govde;

  test('5439: biten operasyona gelen parça yeniden gönderilmeden terminaldedir; kararı beklerken yoktur, ana emri ve önceki sayımı taşır', { timeout: 60_000 }, async () => {
    const e = await makineliEmir();
    for (const is of e.isler) await paketYaz(is, 'g');
    await tx((db) => emirBaslat(db, kisi, e.id, [bosMakine], undefined, e.isler[0]));
    const { kayitId, kol } = await ayir(e.id, e.isler[0]!, 3);
    await tx((db) => emirSayim(db, kisi, e.id, { tur: 'saglam', adet: 7 }, { isEmriId: e.isler[0], ilkParca: 'gerekmez' }));
    await tx((db) => emirBitir(db, kisi, e.id, undefined, undefined, e.isler[0]));
    // Karar beklerken sonraki adımlar da biter: kol kalanlarını kendi yapacaktır.
    await yap(e.id, e.isler[1]!, 7);
    await yap(e.id, e.isler[2]!, 7);
    const [k20, k30] = [await adimiOl(kol, 20), await adimiOl(kol, 30)];
    const gelen = () => tx((db) => gelenParcaAdimlari(db, [k20, k30, ...e.isler]));
    assert.deepEqual([await gelen(), (await baslat(k20)).durum], [[], 400], 'karar bekleyen parça listede değildir');

    await kabul(kayitId);
    const anaNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e.id]))!.no;
    assert.deepEqual(await gelen(), [{ isEmriId: k20, anaEmirNo: anaNo, baslamislar: [e.isler[1]], oncekiler: [e.isler[1]] }], 'yalnız sırası gelen adım');
    assert.deepEqual([...await tx((db) => isEmriTerminalHalleri(db, [k20, k30]))], [[k20, true], [k30, false]]);
    assert.deepEqual((await matris(kol)).filter((a) => a.isEmriId === k20 || a.isEmriId === k30).map((a) => a.terminal), ['gonderildi', 'gonderilmedi']);
    const paket = (await terminaldeki(k20))!;
    assert.deepEqual([paket['target'], (paket['tmi'] as Record<string, unknown>)['devam']], [3, { anaEmirNo: anaNo, onceki: 7 }]);
    // Yalnız plandaki iş başlatılırken de başlar: operasyon plana göre başlamıştı, gelen parçanın ayrı yerleşimi yoktur.
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('arkon.yalniz-canli-plan', 'true', $1)", [kisi.id]);
    const c = await baslat(k20).finally(() => o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'arkon.yalniz-canli-plan'"));
    assert.equal(c.durum, 200, c.metin);
  });

  test('5439: parçalar ayrı zamanlarda gelir: her biri kendi adediyle terminale düşer, önceki sayım daha önce gelenleri de içerir', { timeout: 60_000 }, async () => {
    const e = await makineliEmir();
    for (const is of e.isler) await paketYaz(is, 'g');
    await tx((db) => emirBaslat(db, kisi, e.id, [bosMakine], undefined, e.isler[0]));
    const [a, b] = [await ayir(e.id, e.isler[0]!, 1), await ayir(e.id, e.isler[0]!, 3)];
    await tx((db) => emirSayim(db, kisi, e.id, { tur: 'saglam', adet: 6 }, { isEmriId: e.isler[0], ilkParca: 'gerekmez' }));
    await tx((db) => emirBitir(db, kisi, e.id, undefined, undefined, e.isler[0]));
    await yap(e.id, e.isler[1]!, 6);
    await yap(e.id, e.isler[2]!, 6);
    const kart = async (is: number): Promise<unknown[] | undefined> => {
      const p = await terminaldeki(is);
      return p === undefined ? undefined : [p['target'], ((p['tmi'] as Record<string, unknown>)['devam'] as { onceki: number } | undefined)?.onceki];
    };
    await kabul(a.kayitId);
    const [a20, a30] = [await adimiOl(a.kol, 20), await adimiOl(a.kol, 30)];
    assert.deepEqual(await kart(a20), [1, 6]);
    await yap(a.kol, a20, 1);
    assert.deepEqual([await kart(a30), [...await tx((db) => isEmriTerminalHalleri(db, [a30]))]], [[1, 6], [[a30, true]]], 'son adım da aynı kuralla gelir');
    await kabul(b.kayitId);
    const b20 = await adimiOl(b.kol, 20);
    assert.deepEqual(await kart(b20), [3, 7]);
    await yap(a.kol, a30, 1);
    await yap(b.kol, b20, 3);
    assert.deepEqual(await kart(await adimiOl(b.kol, 30)), [3, 7]);
  });

  test('5439: terminalden biten son adım, parça beklerken cümleyi emriyle döner (bitiş özetinde durur); bekleyen yoksa ve ara adımda dönmez', { timeout: 60_000 }, async () => {
    const e = await makineliEmir();
    for (const is of e.isler) await paketYaz(is, 'g');
    const terminaldenBitir = async (is: number): Promise<{ ileti: string; bitenEmirId?: number }[]> => {
      const c = await istek('POST', '/arkon/kayitlar/events/ekle', { satirlar: [{ cid: randomUUID(), at: Date.now(), pkgId: kimlik(is), state: 'done', machine: 'THLI' }], kaynak: 'thl' });
      assert.equal(c.durum, 200, c.metin);
      const g = c.govde() as { reddedilen: unknown[]; uyarilar: { ileti: string; bitenEmirId?: number }[] };
      assert.deepEqual(g.reddedilen, []);
      return g.uyarilar;
    };
    const say = async (is: number): Promise<void> => {
      await tx((db) => emirBaslat(db, kisi, e.id, [bosMakine], undefined, is));
      await tx((db) => emirSayim(db, kisi, e.id, { tur: 'saglam', adet: 6 }, { isEmriId: is, ilkParca: 'gerekmez' }));
    };
    await tx((db) => emirBaslat(db, kisi, e.id, [bosMakine], undefined, e.isler[0]));
    await ayir(e.id, e.isler[0]!, 4);
    await tx((db) => emirSayim(db, kisi, e.id, { tur: 'saglam', adet: 6 }, { isEmriId: e.isler[0], ilkParca: 'gerekmez' }));
    assert.equal((await terminaldenBitir(e.isler[0]!)).some((u) => u.bitenEmirId !== undefined), false);
    await say(e.isler[1]!);
    assert.equal((await terminaldenBitir(e.isler[1]!)).some((u) => u.bitenEmirId !== undefined), false);
    await say(e.isler[2]!);
    const son = (await terminaldenBitir(e.isler[2]!)).filter((u) => u.bitenEmirId !== undefined);
    assert.equal(son.length, 1);
    assert.equal(son[0]!.bitenEmirId, e.id);
    assert.ok(son[0]!.ileti.startsWith('6 parça bitti. 4 parça kalite kararı bekliyor; gelirse bu adım devam eder.'), son[0]!.ileti);

    const t = await makineliEmir();
    await yap(t.id, t.isler[0]!, 10);
    await yap(t.id, t.isler[1]!, 10);
    await paketYaz(t.isler[2]!, 'g');
    await tx((db) => emirBaslat(db, kisi, t.id, [bosMakine], undefined, t.isler[2]));
    await tx((db) => emirSayim(db, kisi, t.id, { tur: 'saglam', adet: 10 }, { isEmriId: t.isler[2], ilkParca: 'gerekmez' }));
    assert.equal((await terminaldenBitir(t.isler[2]!)).some((u) => u.bitenEmirId !== undefined), false);
  });

  test('5439: terminale hiç gönderilmeden bitmiş operasyona gelen parça da gönderilmemiştir, başlatılamaz', { timeout: 60_000 }, async () => {
    const e = await makineliEmir();
    await tx((db) => emirBaslat(db, kisi, e.id, [bosMakine], undefined, e.isler[0]));
    const { kayitId, kol } = await ayir(e.id, e.isler[0]!, 2);
    await tx((db) => emirSayim(db, kisi, e.id, { tur: 'saglam', adet: 8 }, { isEmriId: e.isler[0], ilkParca: 'gerekmez' }));
    await tx((db) => emirBitir(db, kisi, e.id, undefined, undefined, e.isler[0]));
    await yap(e.id, e.isler[1]!, 8);
    await kabul(kayitId);
    const k20 = await adimiOl(kol, 20);
    assert.equal((await tx((db) => gelenParcaAdimlari(db, [k20]))).length, 1);
    assert.deepEqual([await tx((db) => isEmriTerminalHalleri(db, [k20])), (await baslat(k20)).durum], [new Map([[k20, false]]), 400]);
  });

  test('okuma sayısı iş sayısıyla artmaz; boş istekte sorgu yok; istenen her iş haritada', async () => {
    const say = async (idler: readonly number[], okuma: (db: Db, idler: readonly number[]) => Promise<{ size: number }> = isEmriTerminalHalleri) => {
      let n = 0;
      const harita = await tx((db) => okuma(new Proxy(db, {
        get: (h, ad, al) => {
          const d = Reflect.get(h, ad, al) as unknown;
          if (typeof d !== 'function') return d;
          return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        },
      }), idler));
      return { n, boy: harita.size };
    };
    const idler = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri ORDER BY id LIMIT 20')).map((x) => x.id);
    const [tek, cok] = [await say(idler.slice(0, 1)), await say([...idler, idler[0]!])];
    assert.equal(idler.length, 20);
    assert.deepEqual([cok.n, tek.boy, cok.boy], [tek.n, 1, 20]);
    assert.deepEqual(await say([]), { n: 0, boy: 0 });
    assert.equal((await say(idler, hicGonderilmeyenler)).n, (await say(idler.slice(0, 1), hicGonderilmeyenler)).n);
    assert.deepEqual(await say([], hicGonderilmeyenler), { n: 0, boy: 0 });
  });
});
