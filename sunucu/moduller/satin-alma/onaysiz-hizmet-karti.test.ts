import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { MalzemeSecenekleriCevabi, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { logoTaslakKartAra, logoTaslakKartDurumlari } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { ILETILER } from './kurallar.ts';
import { KALITE_KATEGORISI_HERKESE, PLANLAMA_ONAYI_ISTENMEZ } from './test-ortak.ts';

// 4701 a: onaya gönderilmiş yeni hizmet kartı hizmet talebinin kalemine seçilir; talep onayı ve satın alma adımı kart onaylanana kadar
// 409 ile durur (4533 ile aynı kapı). Taslak, reddedilen ve verilen hizmet kartı seçilmez. Kartlar uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('4701: talepte onay bekleyen hizmet kartı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { mudur: '', talep: '' };
  let sayac = 0;
  const no = { aktif: 0, onayda: 0, taslak: 0, red: 0, verilen: 0, yeniden: 0, parca: 0 };

  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez },
    });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  const mesaj = (r: Cevap): string => (JSON.parse(r.body) as { mesaj: string }).mesaj;
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const vt = ortam!.vt;
    const rol = (await vt.tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    await vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
    });
    return giris(kullaniciAdi);
  }
  async function kartAc(ad: string, durum: string, ek: { tur?: string; yon?: string | null; onay?: object } = {}): Promise<number> {
    sayac += 1;
    const kimlik = `sa-onaysiz-hizmet-${sayac}`;
    const { tur = 'hizmet', yon = 'alinan', onay = {} } = ek;
    return (await ortam!.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ($1, $2, 'ORN-OHK-', $3, $4, $5, $6, $6, $7) RETURNING no`,
      [kimlik, tur, sayac, durum, JSON.stringify({ id: kimlik, com: { ad, birim: 'saat' }, onay }), yoneticiId, yon],
    ))!.no;
  }
  const durumYaz = (kart: number, durum: string) => ortam!.sahip.sorgu('UPDATE malzeme_katalog_karti SET onay_durumu = $2 WHERE no = $1', [kart, durum]);
  const kod = async (kart: number): Promise<string> => (await ortam!.sahip.tek<{ kod: string }>('SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE no = $1', [kart]))!.kod;
  const hizli = (malzemeNo: number, tur: string, ek: object = {}) =>
    istek(c.talep, 'POST', '/satin-alma-talepleri/hizli-ac', { kategori: 'Kalite', id: randomUUID(), tur, kalemler: [{ malzemeNo, miktar: '2', ...ek }] });
  const talepOku = async (id: string): Promise<{ durum: string; surum: number }> =>
    (await ortam!.sahip.tek<{ durum: string; surum: number }>('SELECT durum, surum FROM satin_alma_talep WHERE id = $1', [id]))!;
  // Talep onayı ayarı varsayılan açıktır (4542 a): hızlı açılan talep onaya düşer.
  const onaydakiTalep = async (kart: number): Promise<{ id: string; surum: number }> => {
    const { id } = tamam<Talebim>(await hizli(kart, 'hizmet'));
    const { durum, surum } = await talepOku(id);
    assert.equal(durum, 'talep_onayda');
    return { id, surum };
  };
  const onayla = (t: { id: string; surum: number }) => istek(c.mudur, 'POST', `/satin-alma-talepleri/${t.id}/talep-onayi`, { sonuc: 'onay', notlar: '', surum: t.surum });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_onaysiz_hizmet');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(PLANLAMA_ONAYI_ISTENMEZ);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.talep = await rolluKisi('talep', 'kalite');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-OHK-', 0) ON CONFLICT (onek) DO NOTHING");
    no.aktif = await kartAc('ORN Kaplama aktif', 'aktif');
    no.onayda = await kartAc('ORN Kaplama onayda', 'onayda');
    no.taslak = await kartAc('ORN Kaplama taslak', 'taslak');
    no.red = await kartAc('ORN Kaplama red', 'taslak', { onay: { red: { by: 1, byAd: 'ORN Onaylayan', t: '2026-12-01T08:00:00.000Z' } } });
    no.verilen = await kartAc('ORN Kaplama verilen', 'onayda', { yon: 'verilen' });
    no.yeniden = await kartAc('ORN Kaplama yeniden', 'aktif');
    await durumYaz(no.yeniden, 'onayda');
    await kartAc('ORN Kaplama onaydaki parca', 'onayda', { tur: 'sarf', yon: null });
    no.parca = await kartAc('ORN Kaplama parca', 'aktif', { tur: 'sarf', yon: null });
  });
  after(async () => { await ortam?.kaldir(); });

  test('seçenekler: hizmet talebinde aktif kart işaretsiz, onaydaki "onay bekliyor" ile gelir; malzeme ve fason talebinde gelmez', async () => {
    const ara = async (tur: string) => tamam<MalzemeSecenekleriCevabi>(
      await istek(c.talep, 'GET', `/satin-alma-malzeme-secenekleri?ara=${encodeURIComponent('ORN Kaplama')}&tur=${tur}`)).malzemeler.map((x) => [x.no, x.onayBekliyor ?? false]);
    assert.deepEqual(await ara('hizmet'), [[no.aktif, false], [no.onayda, true]]);
    assert.deepEqual(await ara('fason'), [[no.aktif, false]]);
    assert.deepEqual(await ara('malzeme'), [[no.parca, false]]);
    // Metinsiz ilk sayfa yalnız kullanımdaki kartlardır.
    const ilk = tamam<MalzemeSecenekleriCevabi>(await istek(c.talep, 'GET', '/satin-alma-malzeme-secenekleri?ara=&tur=hizmet')).malzemeler;
    assert.deepEqual(ilk.filter((x) => x.no === no.aktif || x.onayBekliyor === true).map((x) => x.no), [no.aktif]);
    // Talep formu yeni kartı kendi koduyla bulur.
    const kendi = tamam<MalzemeSecenekleriCevabi>(await istek(c.talep, 'GET', `/satin-alma-malzeme-secenekleri?ara=${await kod(no.onayda)}&tur=hizmet`)).malzemeler;
    assert.deepEqual(kendi.map((x) => [x.no, x.birim, x.onayBekliyor]), [[no.onayda, 'saat', true]]);
  });

  test('hizmet talebi onaydaki kartla açılır; taslak, reddedilen, verilen hizmet ve malzeme talebi 400', async () => {
    const t = tamam<Talebim>(await hizli(no.onayda, 'hizmet'));
    assert.deepEqual([t.kalemler[0]!.ad, t.kalemler[0]!.birim, t.kalemler[0]!.kartBekliyor], ['ORN Kaplama onayda', 'saat', false]);
    const beklenen: [number, string, string][] = [
      [no.taslak, 'hizmet', ILETILER.kartAktifDegil], [no.yeniden, 'hizmet', ILETILER.kartAktifDegil], [no.verilen, 'hizmet', ILETILER.kartTuruTalepteYok],
      [no.red, 'hizmet', ILETILER.kartReddedildi(await kod(no.red))], [no.onayda, 'malzeme', ILETILER.kartTuruTalepteYok],
    ];
    for (const [kart, tur, ileti] of beklenen) {
      const r = await hizli(kart, tur);
      assert.deepEqual([r.statusCode, mesaj(r)], [400, ileti]);
    }
  });

  test('açılmış talebe düzenlemede onaydaki hizmet eklenir; taslak hizmet 400', async () => {
    // Onaydaki talep düzenlenmez; bu test talebi taslak açtırmak için talep onayını kapatır.
    await ortam!.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    const t = tamam<Talebim>(await hizli(no.aktif, 'hizmet'));
    await ortam!.sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'satin-alma.talep-onayi'");
    const { id, ad, birim } = t.kalemler[0]!;
    const duzenle = (malzemeNo: number) => istek(c.talep, 'POST', `/satin-alma-talepleri/${t.id}/talebimi-duzenle`, {
      ihtiyacTarihi: null, aciklama: '', surum: t.surum,
      kalemler: [{ id, malzemeNo: null, ad, birim, miktar: '2', aciklama: '' }, { id: null, malzemeNo, ad: '', birim: '', miktar: '1', aciklama: '' }],
    });
    const r = await duzenle(no.taslak);
    assert.deepEqual([r.statusCode, mesaj(r)], [400, ILETILER.kartAktifDegil]);
    assert.deepEqual(tamam<Talebim>(await duzenle(no.onayda)).kalemler.map((x) => x.ad), ['ORN Kaplama aktif', 'ORN Kaplama onayda']);
  });

  test('fason talebi onaydaki hizmetle açılmaz (dış işlem emri hemen doğar); onaylı hizmetle açılır', async () => {
    const parti = { uygulananMalzemeNo: no.parca, partiId: 900701, konumId: null };
    const r = await hizli(no.onayda, 'fason', parti);
    assert.deepEqual([r.statusCode, mesaj(r)], [400, ILETILER.kartAktifDegil]);
    tamam<Talebim>(await hizli(no.aktif, 'fason', parti));
  });

  test('talep onayı kartı bekler: onayda, geri çekilmiş ve reddedilmiş kartla 409; onaylanınca geçer', async () => {
    const kart = await kartAc('ORN Temizlik', 'onayda');
    const t = await onaydakiTalep(kart);
    const dur = async (ileti: string) => { const r = await onayla(t); assert.deepEqual([r.statusCode, mesaj(r)], [409, ileti]); };
    await dur(ILETILER.kartOnayBekliyor([await kod(kart)]));
    await durumYaz(kart, 'taslak');
    await dur(ILETILER.kartOnayBekliyor([await kod(kart)]));
    const redYaz = (deger: string) => ortam!.sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{onay}', $2::jsonb) WHERE no = $1`, [kart, deger]);
    await redYaz('{"red": {"by": 1}}');
    await dur(ILETILER.kartReddedildi(await kod(kart)));
    await redYaz('{}');
    await durumYaz(kart, 'aktif');
    tamam(await onayla(t));
    assert.notEqual((await talepOku(t.id)).durum, 'talep_onayda');
    // Bir kez onaylanan kart yeniden onaya düşerse talep durmaz.
    const t2 = await onaydakiTalep(kart);
    await durumYaz(kart, 'onayda');
    tamam(await onayla(t2));
  });

  test('satış kalemine giren Logo taslağı listesi genişlemez', async () => {
    await ortam!.vt.tx(async (db) => {
      assert.equal((await logoTaslakKartDurumlari(db, [no.onayda, no.taslak, no.verilen])).size, 0);
      assert.deepEqual(await logoTaslakKartAra(db, { metin: 'ORN Kaplama', turler: ['hizmet'], sinir: 10 }), []);
    });
  });
});
