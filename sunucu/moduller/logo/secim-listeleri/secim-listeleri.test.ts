import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoSecimListeleriCevabi } from '#paylasilan/sozlesme/logo-ek.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { sahteSozlukKur } from '../sahte-sozluk.ts';
import type { SahteSozluk } from '../sahte-sozluk.ts';
import { yeniSurecBellegi } from '../servis.ts';
import type { TurOrtami } from '../servis.ts';
import {
  dovizleriAyikla, KUR_TAZELEME_MS, kurlariAyikla, kurMetni, masrafMerkezleriniAyikla, odemePlanlariniAyikla, projeleriAyikla, tarihMetni,
} from './kurallar.ts';
import { PROJE_SAYFA_SINIRI, secimListesiTuru } from './servis.ts';

// 4172-2: Logo seçim listeleri ve kurlar. Veri uydurmadır (ORN-); saat sabittir.
const PAROLA = 'dogru-parola-1';

describe('4172-2 seçim listesi ayıklama (saf)', () => {
  test('LOGO-SL2: ACTIVE 0 kullanımda; başka değer ya da eksik alan kullanım dışı', () => {
    const l = masrafMerkezleriniAyikla([{ ref: 1, code: 'A', active: 0 }, { ref: 2, code: 'B', active: 1 }, { ref: 3, code: 'C' }]);
    assert.deepEqual(l?.map((x) => [x.kod, x.aktif]), [['A', true], ['B', false], ['C', false]]);
  });
  test('kodu ya da kaydı olmayan satır atlanır; aynı kayıt bir kez; dizi değilse null', () => {
    assert.deepEqual(masrafMerkezleriniAyikla([{ ref: 0, code: 'A' }, { ref: 4, code: ' ' }, { ref: 5, code: 'X', active: 0 }, { ref: 5, code: 'Y', active: 0 }])?.map((x) => x.kod), ['Y']);
    assert.equal(masrafMerkezleriniAyikla({ hata: 1 }), null);
    assert.equal(odemePlanlariniAyikla('x'), null);
  });
  test('ödeme planı satırları sırayla; geçersiz tarih null', () => {
    const p = odemePlanlariniAyikla([{ ref: 5, code: 'ORN-30G', active: 0, workDays: 1, lines: [{ lineNo: 2, afterDays: 60, absDate: '2026-02-30' }, { lineNo: 1, afterDays: 30 }, { afterDays: 9 }] }]);
    assert.deepEqual(p?.[0]?.satirlar.map((s) => [s.sira, s.gunSonra, s.kesinTarih]), [[2, 60, null], [1, 30, null]]);
    assert.equal(tarihMetni('2026-12-31T00:00:00'), '2026-12-31');
  });
  test('LOGO-SL3: döviz yalnız CURINUSE 1 iken kullanımda', () => {
    assert.deepEqual(dovizleriAyikla([{ type: 1, code: 'USD', inUse: 1 }, { type: 20, code: 'EUR', inUse: 0 }, { type: -1, code: 'X', inUse: 1 }])?.map((d) => [d.kod, d.kullanimda]), [['USD', true], ['EUR', false]]);
  });
  test('LOGO-SL4: kur dört değer olduğu gibi metin; sıfır ve bozuk değer null; hepsi boşsa satır yok', () => {
    assert.deepEqual(kurlariAyikla([{ type: 1, date: '2026-12-02', rates: ['34.3', 34.4, 0, 'x'] }, { type: 2, date: '2026-12-02', rates: [0, null] }]),
      [{ dovizTuru: 1, tarih: '2026-12-02', kurlar: ['34.3', '34.4', null, null] }]);
    assert.equal(kurMetni(1e-7), null);
  });
  test('proje sayfası: sonraki imleç ve değişme zamanı', () => {
    const p = projeleriAyikla({ projects: [{ ref: 10, code: 'ORN-P1', active: 0, modified: '2026-12-01T08:00:00Z' }], next: '10' });
    assert.deepEqual([p?.kayitlar[0]?.logoDegisme, p?.sonraki], ['2026-12-01T08:00:00.000Z', '10']);
  });
});

describe('4172-2 seçim listesi okuması (gerçek PostgreSQL, sahte köprü)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let kopru: SahteKopru;
  let z: SahteSozluk;
  let simdi = Date.parse('2026-12-03T09:00:00Z');

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const ayar = async (anahtar: string, deger: boolean) => {
    const c = await app.inject({ method: 'POST', url: `/api/ayarlar/${anahtar}/degistir`, headers: { cookie: cerez }, payload: { deger } });
    assert.equal(c.statusCode, 200, c.body);
  };
  const ortami = (bellek = yeniSurecBellegi(), zorlaAni: Date | null = null): TurOrtami => ({
    kopru: kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000, yardimciSurumDurumu: () => 'ayni' }),
    bellek, saat: () => new Date(simdi), zorlaAni,
  });
  const say = async (tablo: string) => Number((await o().vt.tek<{ n: string }>(`SELECT count(*) AS n FROM ${tablo}`))?.n);
  // Bütün listeler sırayla okunana kadar tur koşar (her tur tek liste).
  const hepsiniOku = async (or: TurOrtami) => { for (let i = 0; i < 6; i++) await secimListesiTuru(o().vt, or); };

  before(async () => {
    ortam = await testVeritabaniKur('logosozluk');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Logo sözlük', kullaniciAdi: 'ls-yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'ls-yonetici', parola: PAROLA } });
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    kopru = await sahteKopruAc();
  });
  beforeEach(async () => {
    kopru.ekUclar = [];
    z = sahteSozlukKur(kopru);
    simdi = Date.parse('2026-12-03T09:00:00Z');
    for (const t of ['logo_odeme_plani', 'logo_masraf_merkezi', 'logo_doviz', 'logo_kur', 'logo_proje', 'logo_secim_listesi_okuma']) await o().sahip.sorgu(`DELETE FROM ${t}`);
    await ayar('logo.baglanti', true);
    await ayar('logo.sozluk-okumasi', true);
  });
  after(async () => { await app?.close(); await kopru?.kapat(); await ortam?.kaldir(); });

  test('anahtar kapalıyken köprüye istek gitmez, hiçbir şey yazılmaz', async () => {
    await ayar('logo.sozluk-okumasi', false);
    assert.deepEqual(await secimListesiTuru(o().vt, ortami()), { tur: 'bos' });
    await ayar('logo.sozluk-okumasi', true);
    await ayar('logo.baglanti', false);
    assert.deepEqual(await secimListesiTuru(o().vt, ortami()), { tur: 'kapali' });
    assert.deepEqual([z.istenenler, await say('logo_secim_listesi_okuma')], [[], 0]);
    await ayar('logo.baglanti', true);
    assert.deepEqual(await secimListesiTuru(o().vt, { ...ortami(), kopru: null }), { tur: 'ortam-degiskeni-yok' });
  });

  test('her tur tek liste okur; beş liste aynalanır, kur günü tesis günüdür', async () => {
    const or = ortami();
    const ilk = await secimListesiTuru(o().vt, or);
    assert.deepEqual(ilk, { tur: 'okuma', akis: 'sozluk', sonuc: 'okundu', sayi: 1 });
    assert.equal(z.istenenler.length, 1, 'turda tek istek');
    await hepsiniOku(or);
    assert.deepEqual(z.istenenler, ['/api/Lookup/payplans', '/api/Lookup/costcenters', '/api/Lookup/currencies', '/api/Lookup/exchangeRates?date=2026-12-03', '/api/Project/list?since=0']);
    assert.deepEqual([await say('logo_odeme_plani'), await say('logo_odeme_plani_satiri'), await say('logo_masraf_merkezi'), await say('logo_doviz'), await say('logo_kur'), await say('logo_proje')], [1, 1, 1, 2, 1, 1]);
    const c = await app.inject({ method: 'GET', url: '/api/logo/secim-listeleri?tarih=2026-12-03', headers: { cookie: cerez } });
    assert.equal(c.statusCode, 200, c.body);
    const v = c.json() as LogoSecimListeleriCevabi;
    assert.deepEqual(v.odemePlanlari, [{ kod: 'ORN-30G', ad: 'ORN 30 gün' }]);
    assert.deepEqual(v.kurlar, [{ dovizTuru: 1, kod: 'USD', tarih: '2026-12-03', kurlar: ['34.3', '34.4', null, '34.35'] }]);
    assert.equal(v.okumalar.length, 5);
  });

  test('tazeleme: liste saatte bir, kur günde bir; "Şimdi oku" ikisini de beklemez', async () => {
    const or = ortami();
    await hepsiniOku(or);
    z.istenenler.length = 0;
    simdi += 61 * 60_000;
    await hepsiniOku(or);
    assert.equal(z.istenenler.some((y) => y.startsWith('/api/Lookup/exchangeRates')), false, 'kur bir saatte yeniden okunmaz');
    assert.equal(z.istenenler.length, 4);
    z.istenenler.length = 0;
    simdi += KUR_TAZELEME_MS;
    await hepsiniOku(or);
    assert.equal(z.istenenler.filter((y) => y.startsWith('/api/Lookup/exchangeRates')).length, 1, 'kur günde bir');
    z.istenenler.length = 0;
    simdi += 60_000;
    await hepsiniOku(ortami(or.bellek, new Date(simdi)));
    assert.equal(z.istenenler.length, 5, 'şimdi oku hepsini okur');
  });

  test('ayna listenin kendisidir: Logo\'dan kalkan kayıt silinir; boş cevap aynayı boşaltmaz; kur geçmişi kalır', async () => {
    const or = ortami();
    await hepsiniOku(or);
    z.masrafMerkezleri = [{ ref: 4, code: 'ORN-MM2', active: 0 }];
    z.dovizler = [];
    z.kurlar = () => [{ type: 1, date: '2026-12-04', rates: ['35', null, null, null] }];
    simdi += KUR_TAZELEME_MS + 60_000;
    await hepsiniOku(or);
    const mm = await o().vt.sorgu<{ kod: string }>('SELECT kod FROM logo_masraf_merkezi');
    assert.deepEqual(mm.map((x) => x.kod), ['ORN-MM2']);
    assert.equal(await say('logo_doviz'), 2, 'boş döviz cevabı aynayı boşaltmaz');
    assert.equal(await say('logo_kur'), 2, 'kur geçmişi silinmez');
    const v = (await app.inject({ method: 'GET', url: '/api/logo/secim-listeleri?tarih=2026-12-03', headers: { cookie: cerez } })).json() as LogoSecimListeleriCevabi;
    assert.equal(v.kurlar[0]?.tarih, '2026-12-03', 'istenen güne kadarki son kur');
  });

  test('kullanım dışı kayıt formdaki listeye girmez', async () => {
    z.odemePlanlari = [{ ref: 5, code: 'ORN-A', active: 0 }, { ref: 6, code: 'ORN-B', active: 1 }];
    await hepsiniOku(ortami());
    const v = (await app.inject({ method: 'GET', url: '/api/logo/secim-listeleri', headers: { cookie: cerez } })).json() as LogoSecimListeleriCevabi;
    assert.deepEqual(v.odemePlanlari.map((x) => x.kod), ['ORN-A']);
  });

  test('proje listesi sayfa sayfa; sınırda okuma yarıda bırakılır, ayna değişmez', async () => {
    z.projeSayfasi = 1;
    z.projeler = [1, 2, 3].map((r) => ({ ref: r, code: `ORN-P${r}`, name: 'ORN', active: 0, modified: null }));
    await hepsiniOku(ortami());
    assert.deepEqual(z.istenenler.filter((y) => y.startsWith('/api/Project')), ['/api/Project/list?since=0', '/api/Project/list?since=1', '/api/Project/list?since=2', '/api/Project/list?since=3']);
    assert.equal(await say('logo_proje'), 3);
    assert.ok(PROJE_SAYFA_SINIRI >= 10);
  });

  test('köprü hatası günlüğe okuma hatası olarak döner; ayna değişmez, hemen yinelenmez', async () => {
    z.durum = 500;
    const or = ortami();
    const r = await secimListesiTuru(o().vt, or);
    assert.equal(r.tur, 'okuma');
    assert.equal('sonuc' in r && r.sonuc, 'okuma-hatasi');
    assert.equal(await say('logo_secim_listesi_okuma'), 0);
    const once = z.istenenler.length;
    await secimListesiTuru(o().vt, or);
    assert.equal(z.istenenler.length - once, 1, 'öteki liste denenir, hatalı olan beklemede');
  });

  test('yetki: sipariş ya da satın alma görmeyen seçim listelerini okuyamaz', async () => {
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme salt', kullaniciAdi: 'ls-salt', parola: PAROLA }));
    await o().vt.sorgu("INSERT INTO rol (kod, ad) VALUES ('lssalt', 'Salt') ON CONFLICT DO NOTHING");
    await o().vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.malzemeler' FROM rol WHERE kod = 'lssalt' ON CONFLICT DO NOTHING");
    await o().vt.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'lssalt') WHERE kisi_id = $1", [id]);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'ls-salt', parola: PAROLA } });
    const c = String(g.headers['set-cookie']).split(';')[0] ?? '';
    assert.equal((await app.inject({ method: 'GET', url: '/api/logo/secim-listeleri', headers: { cookie: c } })).statusCode, 403);
    await o().vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'siparisler.oku' FROM rol WHERE kod = 'lssalt'");
    assert.equal((await app.inject({ method: 'GET', url: '/api/logo/secim-listeleri', headers: { cookie: c } })).statusCode, 200);
  });
});
