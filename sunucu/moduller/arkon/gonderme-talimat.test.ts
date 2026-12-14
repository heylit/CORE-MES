import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { hazirlikMaddeleriCevabi } from '#paylasilan/sozlesme/arkon.ts';
import { gondermeAyari } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';

// 4472: CORE iş emri paketinde "Operasyon adımı" emrin talimat maddesiyle (emir adımı) de karşılanır. Sayıyı sunucu yazar (tmi.talimat);
// istemcinin yazdığı değer atılır, kaldırılan madde sayılmaz. Kişi, parça ve emir verisi uydurmadır.
describe('arkon gönderme: operasyon adımı emrin talimatından (4472, gerçek PostgreSQL)', () => {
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
    return { durum: c.statusCode, govde: c.json() as unknown };
  };
  const adim = (sira: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const emirAc = async (maddeler: string[] = []) => o().vt.tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
    malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revId, projeId,
    isEmirleri: [{ ...adim(1), kontrolListesi: maddeler.map((ad) => ({ ad, aciklama: null })) }],
  }));

  before(async () => {
    ortam = await testVeritabaniKur('arkon_gonderme_talimat');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(giris.headers['set-cookie']).split(';')[0] ?? '');
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('AR.GTM', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await kisiEkle('planlama_proje', 'planlama_proje');
    await kisiEkle('cam', 'cam');
    await kisiEkle('operator', 'operator');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('GTM-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('GTM-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('gtm-dnm-1', 'mamul', 'GTM-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'gtm-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    revId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('GTMM', 'Deneme Merkezi') RETURNING id");
    const istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('GTMI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    makineId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('GTM1', 'Tezgah', $1) RETURNING id", [istasyonId]))!.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });


  type Paket = Record<string, unknown> & { tmi?: Record<string, unknown> };
  const taslak = async (isEmriId: number): Promise<Paket> => {
    const l = (await istek('yonetici', 'GET', '/arkon/belgeler/pkgs')).govde as { belgeler: { kimlik: string; govde: Paket }[] };
    const b = l.belgeler.find((x) => x.kimlik === `tmi-ie-${String(isEmriId)}`);
    assert.ok(b, `iş emri paketi yok: ${String(isEmriId)}`);
    return b.govde;
  };
  // Taslak paket kaydedilir, sonra adımsız (steps boş) gönderilir; sonuç durum kodu ve kayıtlı ileti.
  const adimsizGonder = async (isEmriId: number, ek: Partial<Paket> = {}) => {
    const p = await taslak(isEmriId);
    const kimlik = String(p['id']);
    const yaz = (taban: number, govde: Paket) => istek('yonetici', 'POST', `/arkon/belgeler/pkgs/${kimlik}/yaz`, { taban, govde, kaynak: 'gt1' });
    const ilk = await yaz(0, { ...p, ...ek, steps: [], status: 'draft' });
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    const surum = (ilk.govde as { surum: number }).surum;
    return yaz(surum, { ...p, ...ek, steps: [], status: 'published', version: 1 });
  };

  test('talimatlı iş emri adımsız gider; talimatsız, istemcinin sayı yazdığı ve maddesi kaldırılmış iş emri durur', async () => {
    await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, to_jsonb('durdur'::text), $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [gondermeAyari('gonderme-adim'), yoneticiId]);
    const [talimatli] = (await emirAc(['ORN aynayı temizle', 'ORN ölçüyü al'])).isEmriIdleri;
    const [talimatsiz] = (await emirAc()).isEmriIdleri;
    const [kaldirilmis] = (await emirAc()).isEmriIdleri;
    assert.ok(talimatli !== undefined && talimatsiz !== undefined && kaldirilmis !== undefined);

    assert.equal((await taslak(talimatli)).tmi?.['talimat'], 2, 'sayıyı sunucu yazar');
    assert.equal('talimat' in ((await taslak(talimatsiz)).tmi ?? {}), false, 'talimatsız pakette alan yok');
    const tamam = await adimsizGonder(talimatli);
    assert.equal(tamam.durum, 200, JSON.stringify(tamam.govde));

    const sahte = await adimsizGonder(talimatsiz, { tmi: { ...(await taslak(talimatsiz)).tmi, talimat: 5 } });
    assert.equal(sahte.durum, 400, 'istemcinin yazdığı talimat sayısı atılır');
    assert.match(JSON.stringify(sahte.govde), /eksik: Operasyon adımı/);

    const ek = await istek('yonetici', 'POST', '/arkon/hazirlik-maddeleri', { isEmriId: kaldirilmis, ad: 'ORN geçici madde' });
    const madde = hazirlikMaddeleriCevabi.parse(ek.govde).maddeler[0];
    assert.equal((await taslak(kaldirilmis)).tmi?.['talimat'], 1);
    assert.equal((await istek('yonetici', 'POST', `/arkon/hazirlik-maddeleri/${String(madde?.id)}/isaretle`, { olay: 'kaldir' })).durum, 200);
    assert.equal('talimat' in ((await taslak(kaldirilmis)).tmi ?? {}), false, 'kaldırılan madde sayılmaz');
    assert.equal((await adimsizGonder(kaldirilmis)).durum, 400);
  });
});
