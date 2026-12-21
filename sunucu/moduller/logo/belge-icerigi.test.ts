import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoBelgeIcerigiCevabi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { BELGE_ICERIGI_AYARI, belgeIceriginiAyikla, belgeIcerigiOku, sayiMetni } from './belge-icerigi.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import { sahteBelgeIcerigiKur } from './sahte-belge-icerigi.ts';
import type { SahteBelgeIcerigi } from './sahte-belge-icerigi.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';

// 4172-6: Logo belge içeriği; yalnız okur. Veri uydurmadır (ORN-); ağ yalnız 127.0.0.1'deki sahte köprü.
const PAROLA = 'dogru-parola-1';
const FATURA = {
  type: 'fatura', logicalRef: 61, number: 'ORN-FT-1', docNumber: 'ORN-BN-1', date: '2026-11-20T00:00:00', trCode: 1, status: 0, cancelled: false,
  arpCode: 'ORN-C-3001', arpName: 'ORN Tedarik', paymentPlanCode: 'ORN-30G', projectCode: 'ORN-PRJ-1', currencyType: 0, rate: 1,
  grossTotal: 1000, totalDiscounts: 100, totalVat: 180, netTotal: 1080,
  lines: [{ logicalRef: 62, lineType: 0, code: 'HM-DEN-00001', name: 'ORN mil', amount: 10, unitCode: 'ADET', price: 100, total: 1000, vatRate: 20, meetAmount: null, status: null, orderNo: 'SAS-ORN-1' }],
};

describe('4172-6 belge içeriği: ayıklama', () => {
  test('fiyat görünmezse tutar alanları null; miktar ve kodlar kalır; biçim dışı cevap okunamadı', () => {
    const acik = belgeIceriginiAyikla(FATURA, 'fatura', true);
    assert.deepEqual([acik?.brut, acik?.iskonto, acik?.kdv, acik?.net, acik?.satirlar[0]?.fiyat, acik?.tarih], ['1000', '100', '180', '1080', '100', '2026-11-20']);
    const gizli = belgeIceriginiAyikla(FATURA, 'fatura', false);
    assert.deepEqual([gizli?.brut, gizli?.iskonto, gizli?.kdv, gizli?.net, gizli?.kur, gizli?.satirlar[0]?.fiyat, gizli?.satirlar[0]?.tutar], [null, null, null, null, null, null, null]);
    assert.equal(gizli?.satirlar[0]?.miktar, '10');
    assert.equal(belgeIceriginiAyikla(FATURA, 'irsaliye', true), null, 'tür tutmazsa okunamadı');
    assert.equal(belgeIceriginiAyikla({ ...FATURA, lines: [{ logicalRef: 62 }] }, 'fatura', true), null, 'miktarsız satır');
    assert.equal(sayiMetni(1e-7), '0', 'üslü yazım ondalığa döner');
    assert.equal(sayiMetni(1e21), null, 'ondalığa sığmayan sayı uydurulmaz');
  });
  test('4464: sipariş ve teklif satırında döviz fiyatı ve türü okunur; eski yardımcı (alan yok) geçerli, alanlar null; fiyat görünmezse döviz fiyatı da null', () => {
    const teklif = { ...FATURA, type: 'teklif', currencyType: 1, lines: [{ ...FATURA.lines[0], price: 455.25, currencyPrice: 12.5, currencyType: 1, lineRate: 36.42 }] };
    const r = belgeIceriginiAyikla(teklif, 'teklif', true);
    assert.deepEqual([r?.satirlar[0]?.fiyat, r?.satirlar[0]?.dovizFiyati, r?.satirlar[0]?.dovizTuru, r?.satirlar[0]?.satirKuru], ['455.25', '12.5', 1, '36.42']);
    const gizli = belgeIceriginiAyikla(teklif, 'teklif', false);
    assert.deepEqual([gizli?.satirlar[0]?.fiyat, gizli?.satirlar[0]?.dovizFiyati], [null, null]);
    const eski = belgeIceriginiAyikla({ ...teklif, lines: [FATURA.lines[0]] }, 'teklif', true);
    assert.ok(eski !== null, 'eski yardımcı cevabı okunur');
    assert.deepEqual([eski.satirlar[0]?.dovizFiyati, eski.satirlar[0]?.dovizTuru, eski.satirlar[0]?.satirKuru], [null, null, null]);
  });
  test('4667: talep satır türü yalnız yardımcı okuduğunu söylerse (lineTypeKnown) alınır; eski yardımcının 0\'ı tür sayılmaz; öteki türlerde alan yok', () => {
    const talep = { ...FATURA, type: 'talep', lineTypeKnown: true, lines: [{ ...FATURA.lines[0], lineType: 4 }, { ...FATURA.lines[0], logicalRef: 63, lineType: 0 }] };
    assert.deepEqual(belgeIceriginiAyikla(talep, 'talep', false)?.satirlar.map((x) => x.satirTuru), [4, 0]);
    const eski = { ...talep, lineTypeKnown: undefined };
    assert.deepEqual(belgeIceriginiAyikla(eski, 'talep', false)?.satirlar.map((x) => x.satirTuru), [null, null]);
    assert.deepEqual(belgeIceriginiAyikla({ ...talep, lineTypeKnown: false }, 'talep', false)?.satirlar.map((x) => x.satirTuru), [null, null]);
    assert.equal(belgeIceriginiAyikla(FATURA, 'fatura', false)?.satirlar[0] !== undefined && 'satirTuru' in belgeIceriginiAyikla(FATURA, 'fatura', false)!.satirlar[0]!, false);
  });
});

describe('4172-6 belge içeriği: anahtar, yetki ve sahte köprü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let sahte: SahteBelgeIcerigi;
  let yoneticiId = 0;
  const cerez = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const ayar = async (anahtar: string, deger: boolean): Promise<void> => {
    const c = await app.inject({
      method: 'POST', url: `/api/ayarlar/${anahtar}/degistir`, headers: { cookie: cerez.get('bi-yonetici') ?? '', 'istek-kimligi': randomUUID() }, payload: { deger },
    });
    assert.equal(c.statusCode, 200, `${anahtar}: ${c.body}`);
  };
  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const kod = `gecici_bi_${kullaniciAdi.replace(/-/g, '_')}`;
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [kod]);
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    await vt().tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, kisi, rol.id);
      await rolAl(db, yoneticiId, kisi, yoneticiRolu.id);
    });
    await giris(kullaniciAdi);
  }
  const iste = async (kim: string, yol: string) => {
    const c = await app.inject({ method: 'GET', url: `/api/logo/belge-icerigi/${yol}`, headers: { cookie: cerez.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: c.json<LogoBelgeIcerigiCevabi>() };
  };
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { yardimciSurumDurumu: () => 'ayni' });
  const oku = (tur: 'talep' | 'irsaliye' | 'fatura', ref: number, fiyat: boolean) => belgeIcerigiOku({ tx: (f) => vt().tx(f) }, istemci(), tur, ref, fiyat);

  before(async () => {
    ortam = await testVeritabaniKur('logobelgeicerigi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'bi-yonetici', parola: PAROLA }));
    await giris('bi-yonetici');
    await girisliKisi('bi-alis', ['satin-alma.oku']);
    await girisliKisi('bi-irsaliye', ['logo.irsaliye-oku']);
    await girisliKisi('bi-satis', ['siparisler.oku', 'siparisler.fiyat-oku']);
    await girisliKisi('bi-irs-satis-fiyat', ['logo.irsaliye-oku', 'siparisler.fiyat-oku']);
    await girisliKisi('bi-irs-alis-fiyat', ['logo.irsaliye-oku', 'satin-alma.fiyat-oku']);
    await ayar('logo.baglanti', true);
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    await kopru?.kapat();
    kopru = await sahteKopruAc();
    sahte = sahteBelgeIcerigiKur(kopru);
    sahte.belgeler.push(structuredClone(FATURA));
    await ayar(BELGE_ICERIGI_AYARI, false);
  });

  test('BI-1 anahtar kapalıyken köprüye istek yok; açıkken fatura okunur, olmayan belge "yok", bilinmeyen tür uca gelmez', async () => {
    assert.equal((await oku('fatura', 61, true)).durum, 'kapali');
    assert.equal(kopru.istekler.length, 0);
    await ayar(BELGE_ICERIGI_AYARI, true);
    const r = await oku('fatura', 61, true);
    assert.equal(r.durum, 'tamam');
    assert.equal(r.belge?.net, '1080');
    assert.equal(r.belge?.satirlar[0]?.siparisNo, 'SAS-ORN-1');
    assert.equal((await oku('fatura', 99, true)).durum, 'yok');
    assert.equal((await oku('irsaliye', 61, true)).durum, 'yok', 'tür ve kayıt birlikte');
    assert.ok(kopru.istekler.every((i) => i.yontem === 'GET'), 'yalnız GET');
    assert.equal((await iste('bi-yonetici', 'siparis/61')).durum, 400, 'tür listede değil');
    await ayar('logo.baglanti', false);
    try {
      const kesik = kopru.istekler.length;
      assert.equal((await oku('fatura', 61, true)).durum, 'kapali', 'anahtar açık, bağlantı kapalı');
      assert.equal(kopru.istekler.length, kesik);
    } finally { await ayar('logo.baglanti', true); }
  });

  test('BI-2 yetki: talep satın alma okuyana, irsaliye ve fatura Logo irsaliyelerini görene; başkası 403', async () => {
    await ayar(BELGE_ICERIGI_AYARI, true);
    assert.equal((await iste('bi-alis', 'talep/5')).durum, 200);
    assert.equal((await iste('bi-alis', 'fatura/61')).durum, 403);
    assert.equal((await iste('bi-irsaliye', 'fatura/61')).durum, 200);
    assert.equal((await iste('bi-irsaliye', 'talep/5')).durum, 403);
    assert.equal((await iste('bi-satis', 'fatura/61')).durum, 403, 'satış fiyatı görmek belgeyi görmeye yetmez');
    assert.equal((await iste('bi-satis', 'satis-siparisi/41')).durum, 200, 'madde 2 a: satış siparişi ve teklif satış okuyana');
    assert.equal((await iste('bi-satis', 'teklif/44')).durum, 200);
    assert.equal((await iste('bi-alis', 'satis-siparisi/41')).durum, 403);
    assert.equal((await iste('bi-alis', 'satin-alma-siparisi/71')).durum, 200);
    assert.equal((await iste('bi-satis', 'satin-alma-siparisi/71')).durum, 403);
    assert.equal((await iste('bi-satis', 'talep/5')).durum, 403, 'talep satış okuyana açılmaz');
  });

  test('BI-4 durum: anahtar kapalıyken düğme çizilmez; köprüsüz ortamda açık sayılmaz; yetkisiz 403', async () => {
    const durum = async (kim: string) => {
      const c = await app.inject({ method: 'GET', url: '/api/logo/belge-icerigi-durumu', headers: { cookie: cerez.get(kim) ?? '' } });
      return { kod: c.statusCode, acik: c.statusCode === 200 ? c.json<{ acik: boolean }>().acik : null };
    };
    assert.deepEqual(await durum('bi-alis'), { kod: 200, acik: false });
    await ayar(BELGE_ICERIGI_AYARI, true);
    assert.deepEqual(await durum('bi-alis'), { kod: 200, acik: false }, 'test ortamında köprü adresi yok');
  });

  test('BI-5 tutar türe göre: satış siparişinde satış fiyatı, satın alma siparişinde alış fiyatı yetkisi yeter', async () => {
    await ayar(BELGE_ICERIGI_AYARI, true);
    assert.equal((await iste('bi-satis', 'satis-siparisi/41')).govde.fiyatGorunur, true);
    assert.equal((await iste('bi-alis', 'satin-alma-siparisi/71')).govde.fiyatGorunur, false, 'yalnız satin-alma.oku fiyatsızdır');
    assert.equal((await iste('bi-irsaliye', 'irsaliye/61')).govde.fiyatGorunur, false);
  });

  test('BI-3 tutar: irsaliye görene fiyatsız; yalnız iki tarafın fiyat yetkisi olan (yönetici) tutarı görür', async () => {
    await ayar(BELGE_ICERIGI_AYARI, true);
    const kisi = await iste('bi-irsaliye', 'fatura/61');
    assert.equal(kisi.govde.fiyatGorunur, false);
    assert.equal((await iste('bi-irs-satis-fiyat', 'fatura/61')).govde.fiyatGorunur, false, 'yalnız satış fiyatı yetmez');
    assert.equal((await iste('bi-irs-alis-fiyat', 'irsaliye/61')).govde.fiyatGorunur, false, 'yalnız alış fiyatı yetmez');
    const yon = await iste('bi-yonetici', 'fatura/61');
    assert.equal(yon.govde.fiyatGorunur, true);
    // Uç testte köprüsüzdür (ortam değişkeni yok); tutarın gizlenmesi okumada ayıklamayla sınanır.
    assert.equal(yon.govde.durum, 'ortam-degiskeni-yok');
    const gizli = await oku('fatura', 61, false);
    assert.equal(gizli.belge?.net, null);
    assert.equal(gizli.fiyatGorunur, false);
  });
});
