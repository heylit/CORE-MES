import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { isEmriTalimatMedyasiCevabi } from '#paylasilan/sozlesme/rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';

// 4633: operatör talimat maddesinin resim ve videosunu yalnız işinin sabitlenen talimat sürümünden okur. Eşleme madde kimliğiyle
// (aynı sıra ve başlık; sıra kaymışsa tek başlık); dosya yalnız bu listedeki özetle açılır. İş görünmüyorsa 404. Veri uydurmadır (ORN-).
describe('arkon terminal talimat medyası (4633, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let revId = 0;
  let makineId = 0;
  const PAROLA = 'dogru-parola-1';
  const kisiler = new Map<string, Kullanici>();
  const cerezler = new Map<string, string>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): Kullanici => {
    const k = kisiler.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kisiler.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }
  const istek = async (ad: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown) => {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, ...(govde === undefined ? {} : { payload: govde as object }),
      headers: { cookie: ad === null ? '' : (cerezler.get(ad) ?? ''), [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
    });
    return { durum: c.statusCode, ham: c.rawPayload, govde: c.headers['content-type']?.toString().includes('json') ? (c.json() as unknown) : null };
  };
  const tamam = async <T>(yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> => {
    const c = await istek('yonetici', yontem, yol, govde);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde as T;
  };
  let dosyaSayaci = 0;
  async function resimYukle(): Promise<string> {
    dosyaSayaci += 1;
    const icerik = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`ORN-${String(dosyaSayaci)}-${randomUUID()}`)]);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await tamam('POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    return ozet;
  }
  const talimatAdimi = (baslik: string, medya: { ozet: string; ad: string }[]) =>
    ({ baslik, metin: null, kontrol: { tur: 'yok' }, zorunlu: false, medya, asama: 'uretim' });
  // Talimat rota'nın kendi ucuyla yazılır (yeni sürüm); dönen sürüm emre sabitlenir.
  async function talimatYaz(adimlar: ReturnType<typeof talimatAdimi>[]): Promise<number> {
    const l = await tamam<{ surumler: { surum: number }[] }>('GET', `/rota/urunler/${String(urunNo)}/talimatlar/10`);
    const okunan = l.surumler[0]?.surum ?? null;
    const y = await tamam<{ surumler: { surum: number }[] }>('POST', `/rota/urunler/${String(urunNo)}/talimat-adimli-yaz`, { opNo: 10, okunanSurum: okunan, adimlar });
    return y.surumler[0]!.surum;
  }
  const madde = (ad: string) => ({ ad, aciklama: null, asama: 'uretim' as const, kontrol: null, zorunlu: false });
  const adim = (talimatSurumu: number | null, maddeler: string[]): IsEmriGirdisi => ({
    sira: 1, opNo: 10, ad: 'Montaj', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu, kontrolListesi: maddeler.map(madde),
  });
  const emirAc = async (talimatSurumu: number | null, maddeler: string[]) => o().vt.tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
    malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revId, projeId, isEmirleri: [adim(talimatSurumu, maddeler)],
  }));
  const isEmriOf = async (uretimEmriId: number) =>
    (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [uretimEmriId]))!.id;
  const maddeler = async (ie: number) => (await o().sahip.sorgu<{ id: number; ad: string }>('SELECT id, ad FROM emir_adimi WHERE is_emri_id = $1 ORDER BY sira', [ie]));
  const url = (ie: number) => `/arkon/is-emirleri/${String(ie)}/talimat-medyasi`;
  const liste = async (ad: string, ie: number) => {
    const c = await istek(ad, 'GET', url(ie));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return isEmriTalimatMedyasiCevabi.parse(c.govde).adimlar;
  };

  before(async () => {
    ortam = await testVeritabaniKur('arkon_talimat_medyasi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(giris.headers['set-cookie']).split(';')[0] ?? '');
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('AR.TMD', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await kisiEkle('planlama_proje', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TMD-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('tmd-dnm-1', 'mamul', 'TMD-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'tmd-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    revId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    await ortam.sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, 10, $2)', [urunNo, revId]);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('TMD-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    // Talimat yazımı OP'nin bir revizyonda olmasını ister: adım taslak revizyona yazılır (emir iptal revizyondan açılır, sahne testindeki gibi).
    const taslakRev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id) VALUES ($1, 'mamul', 'YY', 'taslak', $2) RETURNING id", [urunNo, yoneticiId]))!.id;
    await ortam.sahip.sorgu("INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, 10, 1, $3, 'Montaj')", [taslakRev, urunNo, tipId]);
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('TMDM', 'Deneme Merkezi') RETURNING id");
    const istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('TMDI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    makineId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('TMD1', 'Tezgah', $1) RETURNING id", [istasyonId]))!.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('operatör işinin sabitlenen sürümündeki madde medyasını okur ve dosyayı açar; sonraki sürümün medyası bu işe gelmez', async () => {
    const r1 = await resimYukle();
    const r2 = await resimYukle();
    const surum = await talimatYaz([talimatAdimi('ORN bağla', [{ ozet: r1, ad: 'bagla.png' }]), talimatAdimi('ORN ölç', [])]);
    const e = await emirAc(surum, ['ORN bağla', 'ORN ölç']);
    const ie = await isEmriOf(e.uretimEmriId);
    await talimatYaz([talimatAdimi('ORN bağla', [{ ozet: r2, ad: 'yeni.png' }]), talimatAdimi('ORN ölç', [])]);
    const m = await maddeler(ie);
    const l = await liste('operator', ie);
    assert.deepEqual(l.map((x) => [x.adimId, x.medya.map((y) => [y.ozet, y.ad, y.tur])]), [[m[0]!.id, [[r1, 'bagla.png', 'resim']]]]);
    const d = await istek('operator', 'GET', `${url(ie)}/${r1}`);
    assert.equal(d.durum, 200);
    assert.ok(d.ham.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])));
    assert.equal((await istek('operator', 'GET', `${url(ie)}/${r2}`)).durum, 404, 'sonraki sürümün dosyası bu işten açılmaz');
  });

  test('sıra kaymışsa tek başlık eşleşir; aynı başlık iki adımda ve sıra tutmuyorsa madde medyasızdır', async () => {
    const r1 = await resimYukle();
    const r2 = await resimYukle();
    const surum = await talimatYaz([talimatAdimi('ORN tak', [{ ozet: r1, ad: 'tak.png' }]), talimatAdimi('ORN sık', [{ ozet: r2, ad: 'sik.png' }]), talimatAdimi('ORN sık', [])]);
    const e = await emirAc(surum, ['ORN ek madde', 'ORN tak', 'ORN sık']);
    const ie = await isEmriOf(e.uretimEmriId);
    const m = await maddeler(ie);
    const l = await liste('operator', ie);
    assert.deepEqual(l.map((x) => [x.adimId, x.medya.map((y) => y.ad)]), [[m[1]!.id, ['tak.png']]], 'ORN sık belirsiz: medya yok');
  });

  test('talimatsız iş boş liste; görünmeyen iş 404; oturumsuz 401; uydurma özet 404', async () => {
    const e = await emirAc(null, ['ORN madde']);
    const ie = await isEmriOf(e.uretimEmriId);
    assert.deepEqual(await liste('operator', ie), []);
    assert.equal((await istek('operator', 'GET', url(999999))).durum, 404);
    assert.equal((await istek(null, 'GET', url(999999))).durum, 401);
    assert.equal((await istek('operator', 'GET', `${url(ie)}/${'a'.repeat(64)}`)).durum, 404);
    assert.equal((await istek('operator', 'GET', `${url(ie)}/kotu`)).durum, 400);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [e.uretimEmriId]);
    assert.equal((await istek('operator', 'GET', url(ie))).durum, 404);
  });
});
