import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SiparisAyrintisi, SiparisBirimleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { korunanBirimFiyatlari, revizyonBirimleriniUygula } from './birim-servis.ts';
import type { KalemSatiri } from './sorgular.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import {
  BIRIM_MIKTARI_ONDALIK, BIRIM_TUTARI_SAPAR, KATSAYI_DEGISMEZ, REVIZYONDA_YENI_KALEM_BIRIMSIZ, birimFiyatiBolunmez, birimTutarSapmasi, SIPARIS_BIRIMI_YOK, siparisBirimiCevir, siparisBirimiDegisiklikReddi, siparisBirimiFiyati, siparisBirimiReddi,
} from './kurallar.ts';

const PAROLA = 'dogru-parola-1';

describe('3996 a: sipariş birimi çevrimi (kural)', () => {
  test('miktar katsayıyla çarpılır, fiyat bölünür; fiyat dört ondalığa yarım yukarı yuvarlanır; fiyatsız kalem fiyatsız kalır', () => {
    assert.deepEqual(siparisBirimiCevir('5', '1250', '10'), { miktar: '50', birimFiyat: '125' });
    assert.deepEqual(siparisBirimiCevir('5', '1250', '12'), { miktar: '60', birimFiyat: '104.1667' });
    assert.deepEqual(siparisBirimiCevir('2.5', null, '10.000000'), { miktar: '25', birimFiyat: null });
    assert.deepEqual(siparisBirimiCevir('3', '7', '1'), { miktar: '3', birimFiyat: '7' });
    assert.deepEqual(siparisBirimiCevir('0.5', '1', '0.25'), { miktar: '0.125', birimFiyat: '4' });
  });
  test('kartın biriminde üç ondalığı aşan ya da sığmayan miktar reddedilir', () => {
    assert.deepEqual(siparisBirimiCevir('0.001', '1', '0.5'), { ret: BIRIM_MIKTARI_ONDALIK, alan: 'miktar' });
    assert.ok('ret' in siparisBirimiCevir('99999999999', '1', '10000'));
  });
  test('Risk R1: temel fiyat yuvarlaması kalem tutarını saptırırsa fiyat reddedilir; tutar aynı kalırsa geçer', () => {
    // 1000 Set (12) x 1250: 12000 x 104.1667 = 1250000.40, girilen 1250000.00.
    assert.deepEqual(siparisBirimiCevir('1000', '1250', '12'), { ret: birimFiyatiBolunmez('12', '1250000.00', '1250000.40'), alan: 'birimFiyat' });
    assert.deepEqual(birimTutarSapmasi('12000', '104.1667', '1000', '1250'), { girilen: '1250000.00', yazilan: '1250000.40' });
    assert.deepEqual(siparisBirimiCevir('1000', '1249.92', '12'), { miktar: '12000', birimFiyat: '104.16' });
    assert.equal(birimTutarSapmasi('60', '104.1667', '5', '1250'), null, '5 set: sapma yuvarlamada kaybolur, tutar aynı');
    assert.equal(birimTutarSapmasi('3', '0.3333', '1', '1'), null);
    assert.ok('ret' in siparisBirimiCevir('100', '1', '3'), '100 x 1/3: 300 x 0.3333 = 99.99');
  });
  test('girilen fiyatı bilinmeyen kalemde fiyat iki ondalıkla geri hesaplanır', () => {
    assert.equal(siparisBirimiFiyati('104.1667', '12'), '1250');
    assert.equal(siparisBirimiFiyati('125', '10'), '1250');
    assert.equal(siparisBirimiFiyati('0.3333', '3'), '1');
  });
  test('birim seçimi: tanımsız ya da pasif (kayıtlı değilse) red; temel birim kartın birimi olmalı (büyük-küçük harf farkı sayılmaz)', () => {
    const set = { id: 1, ad: 'Set (10)', katsayi: '10', temelBirim: 'adet', aktif: true };
    assert.equal(siparisBirimiReddi(undefined, 'adet', false), SIPARIS_BIRIMI_YOK);
    assert.equal(siparisBirimiReddi({ ...set, aktif: false }, 'adet', false), SIPARIS_BIRIMI_YOK);
    assert.equal(siparisBirimiReddi({ ...set, aktif: false }, 'adet', true), null);
    assert.equal(siparisBirimiReddi(set, 'Adet', false), null);
    assert.match(siparisBirimiReddi(set, 'kg', false) ?? '', /adet birimli kartlar içindir; bu kartın birimi kg/);
    assert.match(siparisBirimiReddi(set, null, false) ?? '', /tanımsız/);
  });
  test('kullanılmış birimin katsayısı ve temel birimi değişmez; sayı olarak eşit katsayı değişiklik sayılmaz', () => {
    const m = { katsayi: '10.000000', temelBirim: 'adet' };
    assert.equal(siparisBirimiDegisiklikReddi(m, { katsayi: '12', temelBirim: 'adet' }, 0), null);
    assert.equal(siparisBirimiDegisiklikReddi(m, { katsayi: '10', temelBirim: 'adet' }, 3), null);
    assert.equal(siparisBirimiDegisiklikReddi(m, { katsayi: '12', temelBirim: 'adet' }, 3), KATSAYI_DEGISMEZ);
    assert.equal(siparisBirimiDegisiklikReddi(m, { katsayi: '10', temelBirim: 'kg' }, 1), KATSAYI_DEGISMEZ);
  });
});

// Test2 N2: fiyatı görmeyenin birimli kalem düzenlemesi ve revizyonu (saf, veritabanısız).
const kayitliKalem = (a: Partial<KalemSatiri>): KalemSatiri => ({
  id: 7, malzeme_no: 2, siparis_birimi_id: 4, birim_fiyat: '104.1667', birim_fiyati: '1250.0000', birim_katsayisi: '12.000000', birim_miktari: '5.000', ...a,
} as KalemSatiri);
describe('3996 a: fiyatı görmeyenin birimli kalemi (Test2 N2)', () => {
  const g = (miktar: string) => ({ siparisBirimiId: 4, miktar, katsayi: '12', birimFiyat: null });
  test('güncellemede girilen fiyat aynı kalemden alınır; bulunmazsa temelden geri hesaplanır', () => {
    const [a] = korunanBirimFiyatlari([kayitliKalem({})], [{ malzemeNo: 2, miktar: '72', birimFiyat: '104.1667', birimGirdisi: g('6') }]);
    assert.equal(a?.birimGirdisi?.birimFiyat, '1250.0000');
    const [b] = korunanBirimFiyatlari([], [{ malzemeNo: 2, miktar: '72', birimFiyat: '104.1667', birimGirdisi: g('6') }]);
    assert.equal(b?.birimGirdisi?.birimFiyat, '1250');
    const [c] = korunanBirimFiyatlari([kayitliKalem({})], [{ malzemeNo: 2, miktar: '72', birimFiyat: null, birimGirdisi: g('6') }]);
    assert.equal(c?.birimGirdisi?.birimFiyat, null, 'fiyatsız kalem fiyatsız kalır');
  });
  test('güncellemede kayıtlı fiyat yeni miktarda tutarı saptırırsa reddedilir', () => {
    assert.throws(() => korunanBirimFiyatlari([kayitliKalem({})], [{ malzemeNo: 2, miktar: '12000', birimFiyat: '104.1667', birimGirdisi: g('1000') }]),
      (h: Error) => h.message.includes(BIRIM_TUTARI_SAPAR) || JSON.stringify(h).includes(BIRIM_TUTARI_SAPAR));
  });
  test('revizyonda fiyatı görmeyen: miktar kayıtlı katsayıyla çevrilir, girilen fiyat kayıtlıdan gelir; sapan miktar reddedilir', () => {
    const [r] = revizyonBirimleriniUygula([kayitliKalem({})], [{ id: 7, malzemeNo: 2, miktar: '6', birimFiyat: null, siparisBirimiId: 4 }], false);
    assert.equal(r?.miktar, '72');
    assert.equal(r?.birimFiyati, '1250.0000');
    assert.throws(() => revizyonBirimleriniUygula([kayitliKalem({})], [{ id: 7, malzemeNo: 2, miktar: '1000', birimFiyat: null, siparisBirimiId: 4 }], false));
  });
  test('revizyonda eklenen kalem birimle girilemez; mesajı yeni kalemi söyler (Test2 N3)', () => {
    assert.throws(() => revizyonBirimleriniUygula([kayitliKalem({})], [{ malzemeNo: 2, miktar: '1', birimFiyat: '1', siparisBirimiId: 4 }], true),
      (h: Error) => JSON.stringify({ m: h.message, h }).includes(REVIZYONDA_YENI_KALEM_BIRIMSIZ));
  });
});

describe('3996 a: sipariş birimi tanımı ve kalemde kullanımı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let satis = '';
  let sayac = 0;
  let musteriId = 0;
  let adetKart = 0;
  let kgKart = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `sip-birim-${(sayac += 1)}`;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });

  async function kartAc(birim: string): Promise<number> {
    sayac += 1;
    const kimlik = `sip-birim-kart-${sayac}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORN-SB-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: `ORN Birimli ${sayac}`, birim } }), yoneticiId],
    ))!.no;
  }
  const govde = (satirlar: unknown[], ek: Record<string, unknown> = {}) => ({
    firmaId: musteriId, musteriSiparisNo: null, siparisTarihi: '2026-11-30', termin: '2026-12-20', kdvOrani: '20', odemeKosulu: null, aciklama: null,
    satirlar, ...ek,
  });
  async function birimEkle(ad: string, katsayi: string, temelBirim = 'adet'): Promise<number> {
    const c = await gonder(yonetici, '/siparisler/siparis-birimleri/ekle', { ad, katsayi, temelBirim });
    assert.equal(c.statusCode, 200, c.body);
    const b = c.json<SiparisBirimleriCevabi>().birimler.find((x) => x.ad === ad);
    assert.ok(b);
    return b.id;
  }
  const birimler = async (): Promise<SiparisBirimleriCevabi> => (await oku(yonetici, '/siparisler/siparis-birimleri')).json<SiparisBirimleriCevabi>();

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_birim');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    satis = (await girisYap('satis')).cerez;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-SB-', 0) ON CONFLICT (onek) DO NOTHING");
    adetKart = await kartAc('adet');
    kgKart = await kartAc('kg');
    const f = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma Birim', tur: 'musteri' });
    assert.equal(f.statusCode, 200, f.body);
    musteriId = f.json<{ firma: { id: number } }>().firma.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('tanım: yalnız ayarlar.yaz yazar (satış 403, okur); ad tekildir; temel birim listeden; kullanılmamış birimin katsayısı değişir', async () => {
    assert.equal((await gonder(satis, '/siparisler/siparis-birimleri/ekle', { ad: 'Set (10)', katsayi: '10', temelBirim: 'adet' })).statusCode, 403);
    const id = await birimEkle('Set (10)', '10');
    assert.equal((await oku(satis, '/siparisler/siparis-birimleri')).statusCode, 200, 'kalem yazan listeyi okur');
    const ayni = await gonder(yonetici, '/siparisler/siparis-birimleri/ekle', { ad: 'set (10)', katsayi: '8', temelBirim: 'adet' });
    assert.equal(ayni.statusCode, 409, ayni.body);
    assert.match(ayni.body, /Bu adda bir sipariş birimi var/);
    const yok = await gonder(yonetici, '/siparisler/siparis-birimleri/ekle', { ad: 'Kasa', katsayi: '12', temelBirim: 'ORN-yok' });
    assert.equal(yok.statusCode, 400, yok.body);
    assert.equal((await gonder(yonetici, '/siparisler/siparis-birimleri/ekle', { ad: 'Sıfır', katsayi: '0', temelBirim: 'adet' })).statusCode, 400);
    const b = (await birimler()).birimler.find((x) => x.id === id)!;
    assert.deepEqual([b.katsayi, b.temelBirim, b.aktif, b.kalemSayisi], ['10.000000', 'adet', true, 0]);
    const d = await gonder(yonetici, `/siparisler/siparis-birimleri/${id}/guncelle`, { ad: 'Set (10)', katsayi: '10', temelBirim: 'adet', aktif: true, surum: b.surum });
    assert.equal(d.statusCode, 200, d.body);
    const eski = await gonder(yonetici, `/siparisler/siparis-birimleri/${id}/guncelle`, { ad: 'Set (10)', katsayi: '10', temelBirim: 'adet', aktif: true, surum: b.surum });
    assert.equal(eski.statusCode, 409, 'eski sürümle yazılmaz');
  });

  test('kalem: 5 set (10) = 50 adet, fiyat set başına girilir; stok ve emir için miktar ve fiyat adettir; girilen hal geri okunur', async () => {
    const setId = await birimEkle('Set10 kalem', '10');
    const ac = await gonder(satis, '/siparisler/ekle', govde([{ malzemeNo: adetKart, miktar: '5', birimFiyat: '1250', termin: null, aciklama: null, siparisBirimiId: setId }]));
    assert.equal(ac.statusCode, 200, ac.body);
    const s = ac.json<SiparisAyrintisi>();
    const k = s.satirlar[0]!;
    assert.deepEqual([k.miktar, k.birimFiyat, k.tutar], ['50.000', '125.0000', '6250.00']);
    assert.deepEqual(k.siparisBirimi, { id: setId, ad: 'Set10 kalem', katsayi: '10.000000', miktar: '5.000', birimFiyat: '1250.0000' });
    const db = await o().sahip.tek<{ miktar: string }>('SELECT miktar::text FROM siparisler_siparis_satiri WHERE id = $1', [k.id]);
    assert.equal(db?.miktar, '50.000', 'veritabanındaki miktar kartın birimindedir');

    // Katsayı 12: fiyat 104.1667'ye yuvarlanır, girilen fiyat yuvarlanmadan kalır.
    const on2 = await birimEkle('Düzine', '12');
    const g = await gonder(yonetici, `/siparisler/${s.id}/guncelle`, {
      ...govde([{ malzemeNo: adetKart, miktar: '5', birimFiyat: '1250', termin: null, aciklama: null, siparisBirimiId: on2 }]), surum: s.surum,
    });
    assert.equal(g.statusCode, 200, g.body);
    const k2 = g.json<SiparisAyrintisi>().satirlar[0]!;
    assert.deepEqual([k2.miktar, k2.birimFiyat, k2.tutar, k2.siparisBirimi?.birimFiyat], ['60.000', '104.1667', '6250.00', '1250.0000']);

    // Risk R1: 1000 Düzine x 1250 tutarı 0.40 saptırır, reddedilir; 12'ye bölünen fiyat geçer ve tutar girilenle aynıdır.
    const sapan = await gonder(yonetici, `/siparisler/${s.id}/guncelle`, {
      ...govde([{ malzemeNo: adetKart, miktar: '1000', birimFiyat: '1250', termin: null, aciklama: null, siparisBirimiId: on2 }]), surum: g.json<SiparisAyrintisi>().surum,
    });
    assert.equal(sapan.statusCode, 400, sapan.body);
    assert.match(sapan.body, /satirlar\.0\.birimFiyat/);
    assert.match(sapan.body, /1250000\.40/);

    // Birimi kaldırılan kalem bugünkü gibi adetle girilir.
    const s2 = g.json<SiparisAyrintisi>();
    const d = await gonder(yonetici, `/siparisler/${s.id}/guncelle`, { ...govde([{ malzemeNo: adetKart, miktar: '7', birimFiyat: '100', termin: null, aciklama: null }]), surum: s2.surum });
    assert.equal(d.statusCode, 200, d.body);
    assert.deepEqual([d.json<SiparisAyrintisi>().satirlar[0]?.miktar, d.json<SiparisAyrintisi>().satirlar[0]?.siparisBirimi], ['7.000', null]);
  });

  test('kalem: kartın birimine uymayan, pasif ve ondalığı taşan birim 400 alanıyla reddedilir; kayıt açılmaz', async () => {
    const setId = await birimEkle('Set10 ret', '10');
    const kg = await gonder(yonetici, '/siparisler/ekle', govde([{ malzemeNo: kgKart, miktar: '5', birimFiyat: '10', termin: null, aciklama: null, siparisBirimiId: setId }]));
    assert.equal(kg.statusCode, 400, kg.body);
    assert.match(kg.body, /satirlar\.0\.siparisBirimiId/);
    const ondalik = await gonder(yonetici, '/siparisler/ekle', govde([{ malzemeNo: adetKart, miktar: '0.0001', birimFiyat: '10', termin: null, aciklama: null, siparisBirimiId: setId }]));
    assert.equal(ondalik.statusCode, 400, ondalik.body);
    // 0.25 set = 2.5 adet: adet kartında tam sayı kuralı kartın biriminde işler.
    const yarim = await gonder(yonetici, '/siparisler/ekle', govde([{ malzemeNo: adetKart, miktar: '0.25', birimFiyat: '10', termin: null, aciklama: null, siparisBirimiId: setId }]));
    assert.equal(yarim.statusCode, 400, yarim.body);
    assert.match(yarim.body, /tam sayı/);
    const b = (await birimler()).birimler.find((x) => x.id === setId)!;
    const pasif = await gonder(yonetici, `/siparisler/siparis-birimleri/${setId}/guncelle`, { ad: b.ad, katsayi: '10', temelBirim: 'adet', aktif: false, surum: b.surum });
    assert.equal(pasif.statusCode, 200, pasif.body);
    const r = await gonder(yonetici, '/siparisler/ekle', govde([{ malzemeNo: adetKart, miktar: '5', birimFiyat: '10', termin: null, aciklama: null, siparisBirimiId: setId }]));
    assert.equal(r.statusCode, 400, r.body);
    assert.match(r.body, /pasif/);
    assert.equal((await gonder(yonetici, '/siparisler/ekle', govde([{ malzemeNo: adetKart, miktar: '5', birimFiyat: '10', termin: null, aciklama: null, siparisBirimiId: 999999 }]))).statusCode, 400);
  });

  test('kullanılmış birimin katsayısı değişmez (400), adı ve durumu değişir; pasif birim o siparişin taslağında kalır', async () => {
    const setId = await birimEkle('Set10 kilit', '10');
    const ac = await gonder(yonetici, '/siparisler/ekle', govde([{ malzemeNo: adetKart, miktar: '2', birimFiyat: '500', termin: null, aciklama: null, siparisBirimiId: setId }]));
    assert.equal(ac.statusCode, 200, ac.body);
    const b = (await birimler()).birimler.find((x) => x.id === setId)!;
    assert.equal(b.kalemSayisi, 1);
    const kats = await gonder(yonetici, `/siparisler/siparis-birimleri/${setId}/guncelle`, { ad: b.ad, katsayi: '12', temelBirim: 'adet', aktif: true, surum: b.surum });
    assert.equal(kats.statusCode, 400, kats.body);
    assert.match(kats.body, /katsayısı ve temel birimi değişmez/);
    const ad = await gonder(yonetici, `/siparisler/siparis-birimleri/${setId}/guncelle`, { ad: 'Set10 eski', katsayi: '10.0', temelBirim: 'adet', aktif: false, surum: b.surum });
    assert.equal(ad.statusCode, 200, ad.body);
    const s = ac.json<SiparisAyrintisi>();
    const g = await gonder(yonetici, `/siparisler/${s.id}/guncelle`, {
      ...govde([{ id: s.satirlar[0]!.id, malzemeNo: adetKart, miktar: '3', birimFiyat: '500', termin: null, aciklama: null, siparisBirimiId: setId }]), surum: s.surum,
    });
    assert.equal(g.statusCode, 200, g.body);
    assert.deepEqual([g.json<SiparisAyrintisi>().satirlar[0]?.miktar, g.json<SiparisAyrintisi>().satirlar[0]?.siparisBirimi?.ad], ['30.000', 'Set10 eski']);
  });

  test('onaylı siparişin yeni sürümü: miktar kayıtlı birimde gelir, fiyat set başına değişir; birim değişmez (400)', async () => {
    const setId = await birimEkle('Set10 surum', '10');
    const ac = await gonder(yonetici, '/siparisler/ekle', govde([{ malzemeNo: adetKart, miktar: '4', birimFiyat: '1000', termin: null, aciklama: null, siparisBirimiId: setId }]));
    assert.equal(ac.statusCode, 200, ac.body);
    const taslak = ac.json<SiparisAyrintisi>();
    const on = await gonder(yonetici, `/siparisler/${taslak.id}/onayla`, { surum: taslak.surum });
    assert.equal(on.statusCode, 200, on.body);
    const onayli = on.json<SiparisAyrintisi>();
    const kalem = { id: onayli.satirlar[0]!.id, malzemeNo: adetKart, miktar: '4', birimFiyat: '1100', termin: null, aciklama: null, siparisBirimiId: setId };
    const r = await gonder(yonetici, `/siparisler/${onayli.id}/yeni-surum`, { ...govde([kalem]), surum: onayli.surum, gerekce: 'Set fiyatı değişti' });
    assert.equal(r.statusCode, 200, r.body);
    const k = r.json<SiparisAyrintisi>().satirlar[0]!;
    assert.deepEqual([k.miktar, k.birimFiyat, k.siparisBirimi?.miktar, k.siparisBirimi?.birimFiyat], ['40.000', '110.0000', '4.000', '1100.0000']);
    const s2 = r.json<SiparisAyrintisi>();
    const birimsiz = await gonder(yonetici, `/siparisler/${s2.id}/yeni-surum`, { ...govde([{ ...kalem, siparisBirimiId: null, miktar: '40' }]), surum: s2.surum, gerekce: 'Birim kalksın' });
    assert.equal(birimsiz.statusCode, 400, birimsiz.body);
    assert.match(birimsiz.body, /sipariş birimi değişmez/);
  });
});
