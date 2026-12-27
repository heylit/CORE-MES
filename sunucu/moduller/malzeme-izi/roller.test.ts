import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { gidecekCevabi, malzeme360Cevabi } from '#paylasilan/sozlesme/malzeme-izi.ts';
import { ROL_MATRISI, rolunIslemleri } from '../../../araclar/yetki-beklentisi.ts';
import { kablola } from '../../kablolama.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
type Rol = keyof typeof ROL_MATRISI;
// 4927 MZ-1: kullanıcının açtığı beş rol. Matristen okunmaz: matrise yanlışlıkla eklenen altıncı rol burada kırılır.
const ACIK_ROLLER = ['mudur', 'planlama_proje', 'satin_alma', 'kalite', 'depo'] as const satisfies readonly Rol[];
const FIYATSIZ_ROLLER = ACIK_ROLLER.filter((r) => r !== 'mudur');
const KAPALI_ROLLER = (Object.keys(ROL_MATRISI) as Rol[]).filter((r) => !(ACIK_ROLLER as readonly string[]).includes(r));
// Cevapta başka bir sayıyla karışmayan fiyatlar: iki alış, ağırlıklı ortalaması ve kg fiyatı.
const FIYATLAR = { ilk: '4317.2500', son: '4519.7500', ortalama: '4418.5000', kg: '7391.5' };

// Yetki yalnız göçten gelir: bu dosya hiçbir role işlem eklemez.
describe('Malzeme 360 rolleri: sayfa beş role açık, fiyat yalnız finans yetkisine (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0, kartNo = 0, sira = 0;
  const cerezler = new Map<string, string>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function kisi(ad: string, roller: readonly string[]): Promise<void> {
    const kullaniciAdi = ad.replaceAll('_', '-');
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi, parola: PAROLA });
      if (yoneticiId === 0) yoneticiId = yeni;
      const nolar = new Map((await db.sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')).map((r) => [r.kod, r.id]));
      for (const r of roller) await rolAta(db, yoneticiId, yeni, nolar.get(r)!);
      if (roller.length > 0) await rolAl(db, yoneticiId, yeni, nolar.get('yonetici')!);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerezler.set(ad, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  const oku = async (kim: string, yol: string): Promise<{ durum: number; metin: string }> => {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerezler.get(kim)! } });
    return { durum: c.statusCode, metin: c.body };
  };
  async function gonder(yol: string, govde: object): Promise<void> {
    const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: cerezler.get('yonetici')!, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: govde });
    assert.equal(c.statusCode, 200, c.body);
  }
  async function siparis(fiyat: string): Promise<number> {
    sira += 1;
    const [talep, kalem, teklif, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const v = o().sahip;
    await v.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [talep, 96000 + sira, yoneticiId]);
    await v.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, kartNo]);
    await v.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id, miktar, birim) VALUES ($1, $2, 1, 'Deneme kalem', $3, 10, 'kg')", [talep, kalem, katalog]);
    await v.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, tedarikci_adi) VALUES ($1, $2, 'TRY', current_date, 'Deneme Tedarikci')", [talep, teklif]);
    await v.sorgu('INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat) VALUES ($1, $2, $3, $4)', [talep, teklif, kalem, fiyat]);
    await v.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [talep]);
    await v.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id, siparis_tarihi, beklenen_teslim) VALUES ($1, $2, current_date, current_date + 7)', [talep, teklif]);
    return (await v.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'kg') RETURNING id", [talep, teklif, kalem]))!.id;
  }

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('malzeme_izi_roller');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await kisi('yonetici', []);
    for (const rol of Object.keys(ROL_MATRISI)) await kisi(rol, [rol]);
    await kisi('depo-muhasebe', ['depo', 'muhasebe_finans']);
    await malKabulAlaniCiz(ortam.vt);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HM-MZR-', 0) ON CONFLICT (onek) DO NOTHING");
    kartNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, gkk_gerekli)
       VALUES ('mzr-1', 'hammadde', 'HM-MZR-', 1, 'aktif', $1, $2, $2, false) RETURNING no`,
      [JSON.stringify({ id: 'mzr-1', grade: 'DENEME-MZR', form: 'cubuk', com: { ad: 'Deneme çubuk', birim: 'kg' } }), yoneticiId]))!.no;
    const bugun = (await ortam.vt.tek<{ g: string }>('SELECT current_date::text AS g'))!.g;
    await gonder('/satin-alma-kg-fiyatlari/ekle', { satirlar: [{ kaliteKodu: 'DENEME-MZR', form: 'cubuk', kgFiyati: FIYATLAR.kg, paraBirimi: 'TRY', gecerlilik: bugun, aciklama: '' }] });
    for (const fiyat of [FIYATLAR.ilk, FIYATLAR.son]) {
      await gonder('/stok/mal-kabul', { tur: 'satin_alma', irsaliyeNo: `ORN-IRS-${String(sira)}`, satirlar: [{ malzemeId: kartNo, miktar: '10', siparisSatirId: await siparis(fiyat), parti: { tedarikciPartiNo: `ORN-TP-${String(sira)}` } }] });
    }
    // Teslimi beklenen sipariş: "gelecek" satırı fiyatı olan bir siparişten gelir.
    await siparis(FIYATLAR.son);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('MIZ-R1 sayfa tam beş role açıktır; beşi de listeyi ve malzemeyi açar, sayfadaki Stok ve Malzeme kartı bağlantıları da açıktır', async () => {
    const acan = (await o().vt.sorgu<{ kod: string }>("SELECT r.kod FROM rol_islemi i JOIN rol r ON r.id = i.rol_id WHERE i.islem = 'sayfa.malzeme-izi'")).map((r) => r.kod);
    assert.deepEqual(acan.sort(), [...ACIK_ROLLER].sort());
    for (const rol of ACIK_ROLLER) {
      const liste = await oku(rol, '/malzeme-izi/malzemeler?metin=Deneme');
      assert.equal(liste.durum, 200, rol);
      assert.ok(liste.metin.includes('"kod":"HM-MZR-'), rol);
      assert.equal((await oku(rol, `/malzeme-izi/malzemeler/${String(kartNo)}`)).durum, 200, rol);
      for (const sayfa of ['sayfa.stok', 'sayfa.malzemeler'] as const) assert.ok(rolunIslemleri(rol).includes(sayfa), `${rol}: ${sayfa}`);
    }
  });

  test('MIZ-R2 öteki yerleşik rollerin hiçbiri üç ucu açamaz', async () => {
    assert.equal(KAPALI_ROLLER.length, Object.keys(ROL_MATRISI).length - 5);
    for (const rol of KAPALI_ROLLER) {
      assert.equal((await oku(rol, '/malzeme-izi/malzemeler')).durum, 403, rol);
      assert.equal((await oku(rol, `/malzeme-izi/malzemeler/${String(kartNo)}`)).durum, 403, rol);
      assert.equal((await oku(rol, `/malzeme-izi/malzemeler/${String(kartNo)}/gidecek`)).durum, 403, rol);
    }
  });

  test('MIZ-R3 üç fiyatı ve açık siparişi olan malzemede müdür fiyatı görür; öteki dört rolün cevabında fiyat hiç yoktur; tedarikçi adını kalite dışındaki dördü görür', async () => {
    const mudur = await oku('mudur', `/malzeme-izi/malzemeler/${String(kartNo)}`);
    const m = malzeme360Cevabi.parse(JSON.parse(mudur.metin));
    assert.equal(m.paraGorunur, true);
    assert.deepEqual([m.para?.ortalamaAlis?.tryBirimFiyat, m.para?.sonAlis?.birimFiyat, m.para?.kg?.kgFiyati].map(Number), [FIYATLAR.ortalama, FIYATLAR.son, FIYATLAR.kg].map(Number));
    assert.deepEqual([m.tedarikciGorunur, m.gelecek.map((g) => g.tedarikciAdi)], [true, ['Deneme Tedarikci']]);
    for (const rol of FIYATSIZ_ROLLER) {
      const { metin } = await oku(rol, `/malzeme-izi/malzemeler/${String(kartNo)}`);
      const v = JSON.parse(metin) as Record<string, unknown> & { gelecek: object[] };
      assert.deepEqual([v['paraGorunur'], v['para']], [false, null], rol);
      // Kayıt zamanının mikrosaniyesi bir fiyatın rakamlarını taşıyabilir; zamanlar aramadan çıkar.
      const zamansiz = metin.replace(/"\d{4}-\d{2}-\d{2}T[^"]*"/g, '""');
      for (const fiyat of Object.values(FIYATLAR)) assert.equal(zamansiz.includes(fiyat.split('.')[0]!), false, `${rol}: ${fiyat}`);
      assert.doesNotMatch(metin, /fiyat|parabirimi|tutar|"TRY"/i, rol);
      // Fiyat (kalitede tedarikçi de) dışındaki her bölüm müdürünkiyle aynıdır: eksik gösterilen başka bilgi yoktur.
      const adsiz = { tedarikciGorunur: false, gelecek: m.gelecek.map(({ tedarikciAdi: _ad, ...g }) => g) };
      assert.deepEqual({ ...v, paraGorunur: true, para: m.para }, rol === 'kalite' ? { ...m, ...adsiz } : m, rol);
      assert.deepEqual(v.gelecek.map((g) => Object.keys(g).sort()), [['birim', 'miktar', 'siparisNo', 'tarih', ...(rol === 'kalite' ? [] : ['tedarikciAdi'])]], rol);
      assert.equal(/tedarikci"|Deneme Tedarikci/.test(metin), rol !== 'kalite', rol);
      assert.doesNotMatch((await oku(rol, '/malzeme-izi/malzemeler')).metin, /fiyat|parabirimi/i, rol);
    }
  });

  test('MIZ-R5 "Gidecek" beş role de açılır; ihtiyacı yalnız müdür ve planlama okur, ötekilerin cevabında ihtiyaç yoktur', async () => {
    for (const rol of ACIK_ROLLER) {
      const { durum, metin } = await oku(rol, `/malzeme-izi/malzemeler/${String(kartNo)}/gidecek`);
      assert.equal(durum, 200, rol);
      const g = gidecekCevabi.parse(JSON.parse(metin));
      if (rol === 'mudur' || rol === 'planlama_proje') assert.deepEqual([g.ihtiyacDurumu, typeof g.hesapsizIs], ['okundu', 'number'], rol);
      else assert.deepEqual(g, { ihtiyacDurumu: 'yetki-yok', ihtiyac: null, hesapsizIs: null, satirlar: [] }, rol);
    }
  });

  test('MIZ-R4 yetki rollerin birleşimidir: depo ve muhasebe rolü olan kişi sayfayı ve fiyatı görür', async () => {
    const v = malzeme360Cevabi.parse(JSON.parse((await oku('depo-muhasebe', `/malzeme-izi/malzemeler/${String(kartNo)}`)).metin));
    assert.equal(v.paraGorunur, true);
    assert.equal(Number(v.para?.sonAlis?.birimFiyat), Number(FIYATLAR.son));
  });
});
