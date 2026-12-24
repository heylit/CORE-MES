import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { takimOnerileriCevabi, type TakimOnerileriCevabi } from '#paylasilan/sozlesme/proses-takim-onerisi.ts';
import { kablola } from '../../kablolama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { cncKimligiBagla } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { onerilecekTakimlar } from '../takimhane/disari.ts';
import { takimOkuyucusuKaydet } from './disari.ts';

const PAROLA = 'dogru-parola-1';

// 4409 (CAPP K5): takım önerisi ucu. Şekil, takım kartı ve raf bakiyesi sahiplerinin yazacağı biçimde doğrudan konur; kesme değeri ucuyla yazılır.
describe('proses: takım önerisi ucu (4409; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sayac = 0;
  let rafKonumu = 0;
  const cerez: Record<string, string> = {};
  const kart: Record<string, number> = {};

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: unknown }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez[kim] ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  async function tamam<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek(kim, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yontem} ${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde as T;
  }
  const oner = async (malzemeNo: number, grup?: string, kim = 'proses'): Promise<TakimOnerileriCevabi> =>
    takimOnerileriCevabi.strict().parse(await tamam(kim, 'GET', `/proses/takim-onerileri?malzemeNo=${String(malzemeNo)}${grup === undefined ? '' : `&malzemeGrubu=${grup}`}`));
  async function giris(ad: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez[ad] = String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function kisi(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol!.id);
      for (const r of k.roller) if (r.id !== rol!.id) await rolAl(db, yoneticiId, id, r.id);
    });
    await giris(ad);
  }
  async function kartAc(ad: string): Promise<number> {
    sayac += 1;
    const no = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORN-OK-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ok-${String(sayac)}`, sayac, JSON.stringify({ id: `ok-${String(sayac)}`, com: { ad } }), yoneticiId]))!.no;
    kart[ad] = no;
    return no;
  }
  // Takım kartı, özelliği ve raftaki bakiyesi; ölçüsüz kartta özellik satırı yoktur.
  async function takim(ozellik: { sinif: string; cap: number | null; kesici?: number; gruplar?: string[]; bilenir?: boolean } | null, raf: Record<string, number> = {}, durum = 'aktif'): Promise<string> {
    sayac += 1;
    const r = (await o().sahip.tek<{ no: number; kod: string }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'TKM-', $2, $3, $4, $5, $5) RETURNING no, stok_kodu AS kod`,
      [`tkm-${String(sayac)}`, sayac, durum, JSON.stringify({ id: `tkm-${String(sayac)}`, com: { ad: `ORN takım ${String(sayac)}`, birim: 'adet' } }), yoneticiId]))!;
    if (ozellik !== null) {
      await o().sahip.sorgu(
        `INSERT INTO takimhane_ozellik (kart_no, sinif, cap_mm, kesici_sayisi, malzeme_gruplari, yeniden_bilenir, izleme) VALUES ($1, $2, $3, $4, $5::text[], $6, 'adet')`,
        [r.no, ozellik.sinif, ozellik.cap, ozellik.kesici ?? null, ozellik.gruplar ?? [], ozellik.bilenir ?? false]);
    }
    for (const [kalite, miktar] of Object.entries(raf)) {
      await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris, kalite_durumu) VALUES ($1, $2, $3, now(), $4)', [r.no, rafKonumu, miktar, kalite]);
    }
    return r.kod;
  }
  type Belge = { id: number; ad: string; surum: number; revizyonlar: { id: number }[] };
  interface Ozellik { tur: string; cap?: number | null; derinlik?: number | null; gecis?: boolean | null; yaricap?: number; ic?: boolean; ust?: number }
  // analiz: 'yok' yalnız yayınlı model; 'hata' analiz işi hatalı; 'yuzsuz' analiz var, yüz özeti yok (tanıma yapılmadı); dizi: tanınan özellikler.
  // eskiOzet: analiz satırı başka içeriğe ait (model dosyası değişti, eski analiz duruyor).
  async function model(malzemeNo: number, analiz: 'yok' | 'hata' | 'yuzsuz' | Ozellik[], eskiOzet = false): Promise<void> {
    const icerik = Buffer.from(`ISO-10303-21;\n/* ORN ${String(malzemeNo)} */\nEND-ISO-10303-21;\n`);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await tamam('yonetici', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const ad = `ORN model ${String(malzemeNo)}`;
    const c = await tamam<{ belgeler: Belge[] }>('yonetici', 'POST', `/cizimler/malzemeler/${String(malzemeNo)}/belge-ekle`, { ad, tur: '3b-model', ozet, dosyaAdi: 'orn.step' });
    const b = c.belgeler.find((x) => x.ad === ad)!;
    const rev = b.revizyonlar[0]!.id;
    await tamam('yonetici', 'POST', `/cizimler/${String(b.id)}/revizyonlar/${String(rev)}/yayinla`, { surum: b.surum });
    if (analiz === 'yok') return;
    if (analiz === 'hata') {
      await o().sahip.sorgu(
        `INSERT INTO geometri_is (revizyon_id, belge_id, ozet, dosya_turu, durum, hata_metni) VALUES ($1, $2, $3, 'step', 'hata', 'ORN okunamadı')`, [rev, b.id, ozet]);
      return;
    }
    await o().sahip.sorgu(
      `INSERT INTO geometri_analiz (revizyon_id, belge_id, ozet, motor, kutu_x_mm, kutu_y_mm, kutu_z_mm, obb_a_mm, obb_b_mm, obb_c_mm, cap_mm, obb_yon,
         hacim_mm3, alan_mm2, govde_sayisi, kapali, ucgen_sayisi, hesap_suresi_ms)
       VALUES ($1, $2, $3, 'deneme', 120, 80, 60, 120, 80, 60, 140, '{1,0,0,0,1,0,0,0,1}', 576000, 38400, 1, true, 12, 1)`, [rev, b.id, eskiOzet ? 'e'.repeat(64) : ozet]);
    if (analiz === 'yuzsuz') return;
    await o().sahip.sorgu(
      `INSERT INTO geometri_yuz (revizyon_id, sira, tur, ters, alan_mm2, motor) SELECT $1, g, 'duzlem', false, 100, 'deneme' FROM generate_series(1, 6) g`, [rev]);
    for (const [i, x] of analiz.entries()) {
      await o().sahip.sorgu(
        `INSERT INTO geometri_ozellik (revizyon_id, sira, tur, ust_sira, cap_mm, yaricap_mm, derinlik_mm, gecis, ic, eksen, konum, yuzler, motor)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, '{1}', 'deneme')`,
        [rev, i + 1, x.tur, x.ust ?? null, x.cap ?? null, x.yaricap ?? null, x.derinlik ?? null, x.gecis ?? null, x.ic ?? null,
          x.tur === 'delik' ? '{0,0,-1}' : null, x.tur === 'delik' ? `{${String(10 * i)},0,60}` : null]);
    }
  }
  const kesme = (ek: Record<string, unknown> = {}) => tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/kesme-degerleri/ekle', {
    malzemeGrubu: 'P', takimSinifi: 'matkap', capAlt: 5, capUst: 10, takimMalzemesi: 'karbur', isleme: 'ayrimsiz', vc: 100, ilerleme: 0.2, kaynak: 'ORN atölye denemesi', ...ek,
  });
  const temizle = async (): Promise<void> => {
    await o().sahip.sorgu('DELETE FROM stok_bakiye');
    await o().sahip.sorgu('DELETE FROM takimhane_ozellik');
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'iptal' WHERE onek = 'TKM-'");
    await o().sahip.sorgu('DELETE FROM proses_kesme_degeri');
  };

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('proses_takim_onerisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('operator', 'operator');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-OK-', 0), ('TKM-', 0) ON CONFLICT (onek) DO NOTHING");
    rafKonumu = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad, bolme_no, kat_no) SELECT id, 'ORN-R1', 'raf_gozu', 'ORN-R1', 1, 1 FROM stok_depo WHERE kod = 'ANA' RETURNING id"))!.id;
    for (const ad of ['delikli', 'yuzsuz', 'analizsiz', 'hatali', 'modelsiz', 'duz']) await kartAc(ad);
    await model(kart.delikli!, [
      { tur: 'delik', cap: 8, derinlik: 20, gecis: false }, { tur: 'delik', cap: 8, derinlik: 20, gecis: false }, { tur: 'radyus', yaricap: 5, ic: true }, { tur: 'radyus', yaricap: 9, ic: true },
    ]);
    await model(kart.yuzsuz!, 'yuzsuz');
    await model(kart.analizsiz!, 'yok');
    await model(kart.hatali!, 'hata');
    await model(kart.duz!, [{ tur: 'pah' }]);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki: proses.oku yok 403, oturumsuz 401; olmayan kart 404; tanınmayan malzeme grubu 400', async () => {
    const yol = `/proses/takim-onerileri?malzemeNo=${String(kart.delikli)}`;
    assert.equal((await istek('operator', 'GET', yol)).durum, 403);
    assert.equal((await istek('yok', 'GET', yol)).durum, 401);
    assert.equal((await istek('proses', 'GET', '/proses/takim-onerileri?malzemeNo=2147483000')).durum, 404);
    assert.equal((await istek('proses', 'GET', `${yol}&malzemeGrubu=X`)).durum, 400);
  });

  test('T27 cevap takımın yalnız kod, ad, çap, raf adedi ve iki uyarısını taşır; proses mühendisi Takımhane uçlarına giremez', async () => {
    await temizle();
    const kod = await takim({ sinif: 'matkap', cap: 8, gruplar: ['P'], bilenir: true }, { serbest: 3 });
    await kesme();
    const ham = await tamam<{ gereksinimler: { takimlar: Record<string, unknown>[] }[] }>('proses', 'GET', `/proses/takim-onerileri?malzemeNo=${String(kart.delikli)}&malzemeGrubu=P`);
    const t = ham.gereksinimler[0]!.takimlar[0]!;
    assert.deepEqual(Object.keys(t).sort(), ['ad', 'bilenmisOlabilir', 'capMm', 'farkMm', 'grupYazili', 'kesme', 'kod', 'raf']);
    assert.deepEqual([t.kod, t.capMm, t.raf, t.grupYazili, t.bilenmisOlabilir], [kod, 8, 3, true, true]);
    assert.deepEqual(t.kesme, [{ takimMalzemesi: 'karbur', isleme: 'ayrimsiz', vc: 100, ilerleme: 0.2, kaynak: 'ORN atölye denemesi', devir: 3979, ilerlemeHizi: 796 }]);
    assert.equal((await istek('proses', 'GET', '/takimhane/takimlar')).durum, 403);
  });

  test('delik grubu ve en küçük iç köşe tek gereksinim; pasif kart, başka sınıf gelmez; ölçüsü yazılmamış kart sayılır', async () => {
    await temizle();
    const m = await takim({ sinif: 'matkap', cap: 8 });
    const f = await takim({ sinif: 'freze', cap: 10, kesici: 4 }, { serbest: 1 });
    await takim({ sinif: 'freze', cap: 12, kesici: 4 }, { serbest: 1 });
    const pasif = await takim({ sinif: 'matkap', cap: 8 }, {}, 'pasif');
    // Kütüphaneye bağlı kart Takımhane listesinde pasifken de durur (3762); öneriye girmez.
    const { no } = (await o().sahip.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE stok_kodu = $1', [pasif]))!;
    await o().vt.tx((db) => cncKimligiBagla(db, no, 'ORN-KTP-1'));
    await takim({ sinif: 'rayba', cap: 8 }, { serbest: 1 });
    await takim({ sinif: 'tutucu', cap: null });
    await takim({ sinif: 'matkap', cap: null });
    await takim(null);
    const c = await oner(kart.delikli!);
    assert.deepEqual(c.gereksinimler.map((g) => [g.tur, g.tur === 'matkap' ? g.adet : g.radyusMm, g.takimlar.map((t) => t.kod)]), [['matkap', 2, [m]], ['freze', 5, [f]]]);
    assert.equal(c.olcusuzKart, 2);
  });

  test('Z4, T28 raftaki adet: serbest ve şartlı sayılır, red ve karar bekleyen sayılmaz; yalnız serbest stokta Takımhane sayfasıyla aynı', async () => {
    await temizle();
    const karisik = await takim({ sinif: 'matkap', cap: 8 }, { serbest: 2, sartli: 1, red: 4, karar_bekliyor: 5 });
    const temiz = await takim({ sinif: 'matkap', cap: 8 }, { serbest: 6 });
    const raf = new Map((await oner(kart.delikli!)).gereksinimler[0]!.takimlar.map((t) => [t.kod, t.raf]));
    assert.deepEqual([raf.get(karisik), raf.get(temiz)], [3, 6]);
    const l = await tamam<{ takimlar: { kod: string; konumlar: { raf: number | null } }[] }>('yonetici', 'GET', '/takimhane/takimlar');
    assert.equal(l.takimlar.find((t) => t.kod === temiz)!.konumlar.raf, 6);
  });

  test('pasif kesme değeri önerilmez; malzeme grubu seçilmeden değer dönmez', async () => {
    await temizle();
    await takim({ sinif: 'matkap', cap: 8 });
    const k = await kesme();
    assert.equal((await oner(kart.delikli!)).gereksinimler[0]!.takimlar[0]!.kesme.length, 0);
    assert.equal((await oner(kart.delikli!, 'P')).gereksinimler[0]!.takimlar[0]!.kesme.length, 1);
    await o().sahip.sorgu('UPDATE proses_kesme_degeri SET aktif = false WHERE id = $1', [k.id]);
    assert.equal((await oner(kart.delikli!, 'P')).gereksinimler[0]!.takimlar[0]!.kesme.length, 0);
  });

  test('T29 şekil durumları ayrı; tanınan delik ve iç köşe yoksa gereksinim boş', async () => {
    const durum = async (ad: string) => { const c = await oner(kart[ad]!); return [c.sekil, c.gereksinimler.length]; };
    assert.deepEqual(await durum('modelsiz'), ['model-yok', 0]);
    assert.deepEqual(await durum('analizsiz'), ['analiz-bekliyor', 0]);
    assert.deepEqual(await durum('hatali'), ['analiz-hatali', 0]);
    assert.deepEqual(await durum('yuzsuz'), ['ozellik-yok', 0]);
    assert.deepEqual(await durum('duz'), ['tamam', 0]);
  });

  test('takımhane bağı kurulmamışsa hata döner, "takım yok" gibi boş liste değil', async () => {
    takimOkuyucusuKaydet(null);
    try {
      assert.equal((await istek('proses', 'GET', `/proses/takim-onerileri?malzemeNo=${String(kart.delikli!)}`)).durum, 500);
    } finally {
      takimOkuyucusuKaydet(onerilecekTakimlar);
    }
  });

  test('yalnız okur: öneri stok hareketi, teslim ve ön rota yazmaz', async () => {
    const say = async () => (await o().sahip.tek<{ n: string }>(
      'SELECT concat_ws(\',\', (SELECT count(*) FROM stok_hareketi), (SELECT count(*) FROM stok_teslim), (SELECT count(*) FROM proses_on_rota)) AS n'))!.n;
    const once = await say();
    await oner(kart.delikli!, 'P');
    assert.equal(await say(), once);
  });
});
