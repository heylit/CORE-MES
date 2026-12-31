import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { KmKaliteBilgisiCevabi, KmKaliteBilgisiGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-td-kalite-bilgisi.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { onayliListe } from '../kategori-onayi/servis.ts';
import { eskiKayittanKaliteBilgisi, tasinanAlanlarDegisiyor } from '../kurallar.ts';
import { eskiKaydiBagla } from './servis.ts';

const PAROLA = 'dogru-parola-1';

describe('Kalite bilgisi kuralları (4524 D3)', () => {
  test('taşınan alan yalnız gövdede varsa ve değiştiyse; boş, boş dizi ve eksik aynı', () => {
    assert.deepEqual(tasinanAlanlarDegisiyor({ kritik: 'Kritik', serts: ['A'] }, { kritik: 'Kritik', serts: ['A'], ad: 'yeni' }), []);
    assert.deepEqual(tasinanAlanlarDegisiyor({ kritik: 'Kritik' }, { ad: 'yeni' }), []);
    assert.deepEqual(tasinanAlanlarDegisiyor({ serts: [] }, { serts: null, not: '' }), []);
    assert.deepEqual(tasinanAlanlarDegisiyor({ kritik: 'Kritik', serts: ['A'] }, { kritik: 'Standart', serts: ['A', 'B'] }), ['kritik', 'serts']);
  });
  test('eski kayıttan okuma: geçersiz seçenek ve tarih null, sertifikalar tekil ve sıralı', () => {
    assert.deepEqual(eskiKayittanKaliteBilgisi({ kritik: 'Orta', yetkili: 'Evet', serts: ['ISO 9001', 'AS9100', 'AS9100', 3], sertBitis: '01.02.2027', sonDenetim: '2026-01-02', iletisim: ' ', not: ' ORN ' }), {
      kritiklik: null, yetkiliDistributor: 'Evet', sertifikalar: ['AS9100', 'ISO 9001'], sertifikaBitisi: null, sonDenetim: '2026-01-02', kaliteIrtibati: null, flowDownNotu: 'ORN',
    });
  });
});

describe('Kalite bilgisi uçları ve eski kayıt kilidi (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  let kalite = '';
  let okuyan = '';
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const istek = (cerez: string, url: string, govde?: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: govde === undefined ? 'GET' : 'POST', url: `/api${url}`, headers: { cookie: cerez }, ...(govde === undefined ? {} : { payload: govde as object }) });
  const sup = (kimlik: string, govde: Record<string, unknown>, surum: number | null = null) =>
    istek(kalite, `/kalite-merkezi/kayitlar/sup/${kimlik}/yaz`, { govde, surum });
  const surumu = (r: LightMyRequestResponse): number => (r.json() as { surum: number }).surum;
  async function girisYap(kullaniciAdi: string, rolKodu: string | null): Promise<{ id: number; cerez: string }> {
    const rol = async (kod: string) => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null) await rolAta(db, yonId, yeni, await rol(rolKodu));
      await rolAl(db, yonId, yeni, await rol('yonetici'));
      return yeni;
    });
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return { id, cerez: String(r.headers['set-cookie']).split(';')[0] ?? '' };
  }
  const firma = async (ad: string, tur: string): Promise<number> =>
    (await vt().tek<{ id: number }>('INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, $2, $3) RETURNING id', [ad, tur, yonId]))!.id;
  const BOS: Omit<KmKaliteBilgisiGovdesi, 'surum'> = {
    kritiklik: null, yetkiliDistributor: null, sertifikalar: [], sertifikaBitisi: null, sonDenetim: null, kaliteIrtibati: null, flowDownNotu: null,
  };

  before(async () => {
    ortam = await testVeritabaniKur('km_td_kalite_bilgisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'kmk-yon', parola: PAROLA }));
    kalite = (await girisYap('kmk-kalite', 'kalite')).cerez;
    const o = await girisYap('kmk-okuyan', 'operator');
    await vt().sorgu("INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, 'kalite-merkezi.oku', $2)", [o.id, yonId]);
    okuyan = o.cerez;
  });
  after(async () => {
    await app?.close();
    await ortam?.kaldir();
  });

  test('satırı olmayan firma: bilgi null; ilk kayıt, sürümlü güncelleme, eski sürüm 409; sertifikalar tekil', async () => {
    const f = await firma('Deneme Kalite Firma', 'tedarikci');
    const bos = await istek(kalite, `/kalite-merkezi/firmalar/${f}/kalite-bilgisi`);
    assert.equal(bos.statusCode, 200, bos.body);
    assert.deepEqual(bos.json(), { bilgi: null, eskiKayitlar: [], yazabilir: true });
    const ilk = await istek(kalite, `/kalite-merkezi/firmalar/${f}/kalite-bilgisi/kaydet`, { ...BOS, kritiklik: 'Kritik', sertifikalar: ['ISO 9001', 'AS9100', 'ISO 9001'], surum: null });
    assert.equal(ilk.statusCode, 200, ilk.body);
    const b = (ilk.json() as KmKaliteBilgisiCevabi).bilgi!;
    assert.deepEqual([b.kritiklik, b.sertifikalar, b.kaynak, b.surum], ['Kritik', ['AS9100', 'ISO 9001'], 'elle', 1]);
    assert.equal((await istek(kalite, `/kalite-merkezi/firmalar/${f}/kalite-bilgisi/kaydet`, { ...BOS, surum: null })).statusCode, 409, 'satır varken ilk kayıt');
    const ikinci = await istek(kalite, `/kalite-merkezi/firmalar/${f}/kalite-bilgisi/kaydet`, { ...BOS, sonDenetim: '2026-12-01', surum: 1 });
    assert.equal(ikinci.statusCode, 200, ikinci.body);
    assert.equal((ikinci.json() as KmKaliteBilgisiCevabi).bilgi!.surum, 2);
    assert.equal((await istek(kalite, `/kalite-merkezi/firmalar/${f}/kalite-bilgisi/kaydet`, { ...BOS, surum: 1 })).statusCode, 409);
  });

  test('müşteri firmaya yazılmaz (400); yalnız okuyan okur, yazamaz (403); okuyan yazabilir=false görür', async () => {
    const m = await firma('Deneme Müşteri', 'musteri');
    assert.equal((await istek(kalite, `/kalite-merkezi/firmalar/${m}/kalite-bilgisi/kaydet`, { ...BOS, surum: null })).statusCode, 400);
    const t = await firma('Deneme Okunan', 'ikisi');
    const r = await istek(okuyan, `/kalite-merkezi/firmalar/${t}/kalite-bilgisi`);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((r.json() as KmKaliteBilgisiCevabi).yazabilir, false);
    assert.equal((await istek(okuyan, `/kalite-merkezi/firmalar/${t}/kalite-bilgisi/kaydet`, { ...BOS, surum: null })).statusCode, 403);
  });

  test('kopyalanan eski kayıt: taşınan alanı değişirse 409, öteki alanı yazılır; bağlanan kayıt kalite bilgisini firmaya taşır', async () => {
    const f = await firma('Deneme Bağlanan', 'tedarikci');
    // Göçten önce açılmış, firmaya bağsız kayıt.
    const yeni = await sup('sup_k1', { ad: 'Deneme Eski', kod: 'ORN-E1', kritik: 'Önemli', serts: ['ISO 9001'], iletisim: 'ORN irtibat' });
    assert.equal(yeni.statusCode, 200, yeni.body);
    // Firmaya bağlanınca kalite bilgisi firmaya geçer, kayıt kaynağa yazılır.
    const bag = await sup('sup_k1', { ad: 'Deneme Eski', kod: 'ORN-E1', kritik: 'Önemli', serts: ['ISO 9001'], iletisim: 'ORN irtibat', firmaId: f }, surumu(yeni));
    assert.equal(bag.statusCode, 200, bag.body);
    const okunan = (await istek(kalite, `/kalite-merkezi/firmalar/${f}/kalite-bilgisi`)).json() as KmKaliteBilgisiCevabi;
    assert.deepEqual([okunan.bilgi?.kritiklik, okunan.bilgi?.sertifikalar, okunan.bilgi?.kaliteIrtibati, okunan.bilgi?.kaynak], ['Önemli', ['ISO 9001'], 'ORN irtibat', 'gecis']);
    assert.deepEqual(okunan.eskiKayitlar, [{ kimlik: 'sup_k1', ad: 'ORN-E1' }]);
    const red = await sup('sup_k1', { ad: 'Deneme Eski', kod: 'ORN-E1', kritik: 'Kritik', firmaId: f }, surumu(bag));
    assert.equal(red.statusCode, 409, red.body);
    assert.match(red.body, /artık Müşteriler ve Tedarikçiler/);
    const izin = await sup('sup_k1', { ad: 'Deneme Eski Yeni Ad', kod: 'ORN-E1', kritik: 'Önemli', serts: ['ISO 9001'], iletisim: 'ORN irtibat', firmaId: f }, surumu(bag));
    assert.equal(izin.statusCode, 200, izin.body);
    // Onaylı liste firma geneli alanları firma kartından okur: kartta değişen kritiklik listede görünür, eski kayıttaki değil.
    await istek(kalite, `/kalite-merkezi/firmalar/${f}/kalite-bilgisi/kaydet`, { ...BOS, kritiklik: 'Standart', surum: okunan.bilgi!.surum });
    const liste = await vt().tx((db) => onayliListe(db));
    assert.equal(liste.get(f)?.kritiklik, 'Standart');
    assert.deepEqual(liste.get(f)?.sertifikalar, []);
  });
  test('yalnız müşteri olan firmaya bağlanan eski kayıt kopyalanmaz, kaynağa yazılmaz', async () => {
    // Genel yazma müşteri firmaId'sini zaten 400 ile reddeder; bağlama da kendi başına yalnız tedarikçi firmaya kopyalar.
    const m = await firma('Deneme Bağlanan Müşteri', 'musteri');
    const red = await sup('sup_m1', { ad: 'Deneme Müşteri Eski', kod: 'ORN-M1', kritik: 'Kritik', firmaId: m });
    assert.equal(red.statusCode, 400, red.body);
    await vt().tx((db) => eskiKaydiBagla(db, 'sup_m1', { ad: 'Deneme Müşteri Eski', kritik: 'Kritik', serts: ['AS9100'], firmaId: m }, yonId));
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_td_kalite_bilgisi WHERE firma_id = $1', [m]))!.n, 0);
    assert.equal((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM kalite_merkezi_td_kalite_bilgisi_kaynagi WHERE kayit_kimligi = 'sup_m1'"))!.n, 0);
  });
});
