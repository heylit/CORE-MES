import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KomutCevabi, SeceneklerCevabi } from '#paylasilan/sozlesme/rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { onRotadanTaslakAc, onRotadanTaslakOnizle, revizyonGetir, type OnRotaAdimGirdisi, type OnRotaAktarimi } from './disari.ts';
import { onRotaAdimlariniKur, type OnRotaTipi } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';

const girdi = (opNo: number, ek: Partial<OnRotaAdimGirdisi> = {}): OnRotaAdimGirdisi => ({
  opNo, operasyonTipiId: 1, tanim: null, istasyonId: null, makineIdleri: [], ayarDk: null, birimDk: null, dis: null, ...ek,
});

// 3958-6 b: ön rotanın adımları rotaya eşlenir; aparat, takım ve ölçüm durumu taşınmaz, kaynak yalnız ön rota ve sürümdür.
describe('ön rotadan taslak eşlemesi (saf kural)', () => {
  const tipler = new Map<number, OnRotaTipi>([
    [1, { ad: 'Torna', aktif: true, kod: 'TRN', grup: 'TAL' }], [2, { ad: 'Eski', aktif: false, kod: 'ESK', grup: null }],
    [3, { ad: 'Giriş kalite kontrol', aktif: true, kod: 'GKK', grup: 'KAL' }], [4, { ad: 'Kaynağında muayene', aktif: true, kod: 'KYM', grup: 'KAL' }],
  ]);

  test('sıra ön rotanın OP numarasıdır; ad tanım, yoksa dış işlem, yoksa tip adı; dış adım firmasız fason', () => {
    const r = onRotaAdimlariniKur([
      girdi(30, { dis: { islem: 'Isıl işlem', tur: 'isil-islem' } }),
      girdi(10, { istasyonId: 5, makineIdleri: [7, 7, 8], ayarDk: 20, birimDk: 3 }),
      girdi(20, { tanim: 'İkinci bağlama' }),
    ], [], 99, tipler);
    assert.deepEqual(r.hatalar, []);
    assert.deepEqual(r.adimlar.map((a) => a.ad), ['Torna', 'İkinci bağlama', 'Isıl işlem']);
    assert.deepEqual(r.adimlar[0], { onRotaOpNo: 10, operasyonTipiId: 1, ad: 'Torna', kaynak: { tur: 'istasyon', id: 5 }, ayarDk: 20, islemDk: 3, makineIdleri: [7, 8], kontrolDisi: false });
    assert.deepEqual(r.adimlar[2]?.kaynak, { tur: 'fason', id: null });
  });

  test('tipsiz, pasif tipli, 80 karakteri aşan ve makineli dış adım alanıyla reddedilir; sıfır uydurulmaz', () => {
    const r = onRotaAdimlariniKur([
      girdi(10, { operasyonTipiId: null }),
      girdi(20, { operasyonTipiId: 2 }),
      girdi(30, { tanim: 'x'.repeat(81) }),
      girdi(40, { dis: { islem: 'Kaplama', tur: 'yuzey-kaplama' }, makineIdleri: [3] }),
    ], [], 99, tipler);
    assert.deepEqual(r.hatalar.map((h) => h.alan), ['adimlar.0.operasyonTipiId', 'adimlar.1.operasyonTipiId', 'adimlar.2.tanim', 'adimlar.3.makineIdleri']);
    assert.equal(onRotaAdimlariniKur([], [], 99, tipler).hatalar[0]?.ileti, 'Ön rotada operasyon yok.');
  });

  // 4298 D1c: GKK ve kaynağında muayene dış türü rotada kaynaksız, süresiz dış kontrol adımı olur; tipi GKK ya da KYM olmalıdır.
  test('4298: dış türü GKK ya da kaynağında muayene olan operasyon dış kontrol adımı olur; başka tipte alanıyla reddedilir', () => {
    const r = onRotaAdimlariniKur([
      girdi(10, { dis: { islem: 'Isıl işlem', tur: 'isil-islem' } }),
      girdi(20, { operasyonTipiId: 3, dis: { islem: 'Giriş kontrol', tur: 'gkk' }, ayarDk: 15, birimDk: 2 }),
      girdi(30, { operasyonTipiId: 4, dis: { islem: 'Muayene', tur: 'kaynaginda-muayene' } }),
    ], [], 99, tipler);
    assert.deepEqual(r.hatalar, []);
    assert.deepEqual(r.adimlar.map((a) => [a.kontrolDisi, a.kaynak, a.ayarDk, a.islemDk]),
      [[false, { tur: 'fason', id: null }, null, null], [true, null, null, null], [true, null, null, null]]);
    const red = onRotaAdimlariniKur([girdi(10, { dis: { islem: 'Kontrol', tur: 'gkk' } })], [], 99, tipler);
    assert.deepEqual(red.hatalar.map((h) => h.alan), ['adimlar.0.operasyonTipiId']);
    assert.match(red.hatalar[0]?.ileti ?? '', /^OP 10: Dış kontrol yalnız GKK/);
  });

  test('ürün kendi bileşeni olamaz; aynı bileşen iki kez verilemez', () => {
    const r = onRotaAdimlariniKur([girdi(10)], [{ malzemeId: 99, miktar: 1 }, { malzemeId: 5, miktar: 2 }, { malzemeId: 5, miktar: 1 }], 99, tipler);
    assert.deepEqual(r.hatalar.map((h) => h.alan), ['bilesenler.0.malzemeId', 'bilesenler.2.malzemeId']);
  });
});

describe('ön rotadan taslak (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let onaylayici = '';
  let yoneticiId = 0;
  let tipler: SeceneklerCevabi['operasyonTipleri'] = [];
  let istasyon = 0;
  let makine = 0;
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200, cevap.body);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const cevap = await app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
    });
    assert.equal(cevap.statusCode, 200, `${yontem} ${url}: ${cevap.body}`);
    return cevap.json();
  }
  // Kartı açan onaylayamaz: ikinci yönetici onaylar.
  async function kartAc(tur: 'mamul' | 'hammadde'): Promise<number> {
    const kimlik = `or${++sayac}`;
    const zorunlu = tur === 'hammadde' ? { grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 + sayac } } : { g: { ad: `Deneme mamul ${sayac}` } };
    const kod = `${tur === 'hammadde' ? 'HM' : 'MM'}-ORN-00001`;
    const govde = (d: string, surum: number | null) => ({
      kayit: { id: kimlik, tur, fam: 'metal', com: { kod, ad: `Deneme ${tur} ${sayac}`, birim: 'adet' }, onay: { durum: d }, ...zorunlu },
      ozet: { stok_kodu: kod, tur, onay_durumu: d, benzersiz_anahtar: `${tur}|${kimlik}`, mukerrer_gerekcesi: null },
      surum,
    });
    const r = await tamam<{ surum: number }>(yonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('taslak', null));
    const g = await tamam<{ surum: number }>(yonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('onayda', r.surum));
    await tamam(onaylayici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('aktif', g.surum));
    return (await vt().tx((db) => db.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik])))!.no;
  }
  const tip = (kod: string): number => {
    const t = tipler.find((x) => x.kod === kod);
    if (!t) throw new Error(`Operasyon tipi yok: ${kod}`);
    return t.id;
  };
  const kisi = (islemler: string[]): Kullanici => ({ id: yoneticiId, ad: 'Deneme Yönetici', islemler: islemler as never });
  const aktarim = (urunId: number, ek: Partial<OnRotaAktarimi> = {}): OnRotaAktarimi => ({
    urunId, rotaId: null, kaynak: { onRotaId: 41, onRotaSurumu: 3 },
    adimlar: [
      { opNo: 7, operasyonTipiId: tip('TRN'), tanim: null, istasyonId: null, makineIdleri: [], ayarDk: null, birimDk: null, dis: { islem: 'Isıl işlem', tur: 'isil-islem' } },
      { opNo: 5, operasyonTipiId: tip('TRN'), tanim: 'Ön torna', istasyonId: istasyon, makineIdleri: [makine], ayarDk: 30, birimDk: 2.5, dis: null },
    ],
    ...ek,
  });
  const revizyonSayisi = async (urun: number) => (await vt().tx((db) => db.tek<{ n: number }>('SELECT count(*)::int AS n FROM rota_revizyonu WHERE malzeme_id = $1', [urun])))!.n;

  before(async () => {
    ortam = await testVeritabaniKur('rota_on_rota');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Onaycı', kullaniciAdi: 'onayci', parola: PAROLA }));
    yonetici = await girisCerezi('yonetici');
    onaylayici = await girisCerezi('onayci');
    tipler = (await tamam<SeceneklerCevabi>(yonetici, 'GET', '/rota/secenekler')).operasyonTipleri;
    const merkez = await tamam<{ id: number }>(yonetici, 'POST', '/is-merkezleri', { kod: 'OR-IM', ad: 'Deneme merkez', aciklama: null });
    istasyon = (await tamam<{ id: number }>(yonetici, 'POST', '/istasyonlar', { kod: 'OR-A', ad: 'Deneme A', isMerkeziId: merkez.id })).id;
    makine = (await tamam<{ id: number }>(yonetici, 'POST', '/makineler', { kod: 'OR-MA', ad: 'Deneme makine A', istasyonId: istasyon })).id;
  });

  after(async () => { await ortam?.kaldir(); });

  test('önizleme yazmaz; açılan taslak önizlenenle aynıdır ve kaynağı ön rota ile sürümüdür', async () => {
    const urun = await kartAc('mamul');
    const bilesen = await kartAc('hammadde');
    const g = aktarim(urun, { bilesenler: [{ malzemeId: bilesen, miktar: 2 }] });
    const onizleme = await vt().tx((db) => onRotadanTaslakOnizle(db, g));
    assert.deepEqual(onizleme.hatalar, []);
    assert.equal(onizleme.hedef.acikTaslakVar, false);
    assert.equal(onizleme.hedef.sonrakiHarf, 'A');
    assert.deepEqual(onizleme.adimlar.map((a) => [a.opNo, a.ad, a.kaynak?.tur ?? null]), [[10, 'Ön torna', 'istasyon'], [20, 'Isıl işlem', 'fason']]);
    assert.equal(await revizyonSayisi(urun), 0);

    const { revizyonId, rotaId, opEslemesi } = await vt().tx((db) => onRotadanTaslakAc(db, kisi(['rota.taslak-ac']), g));
    assert.deepEqual(opEslemesi, [{ onRotaOpNo: 5, rotaOpNo: 10 }, { onRotaOpNo: 7, rotaOpNo: 20 }]);
    const r = await vt().tx((db) => revizyonGetir(db, revizyonId));
    assert.ok(r);
    assert.equal(r.durum, 'taslak');
    assert.deepEqual(r.kaynakOnRota, { id: 41, surum: 3 });
    assert.deepEqual(r.adimlar.map((a) => [a.opNo, a.ad]), onizleme.adimlar.map((a) => [a.opNo, a.ad]));
    assert.deepEqual(r.adimlar[0]?.kaynak, { tur: 'istasyon', id: istasyon });
    assert.deepEqual(r.adimlar[0]?.adaylar.map((x) => x.kaynak), [{ tur: 'makine', id: makine }]);
    assert.deepEqual(r.adimlar[0]?.bilesenler.map((b) => [b.malzemeId, Number(b.miktar)]), [[bilesen, 2]]);
    assert.deepEqual(r.adimlar[1]?.fason, { firmaId: null, terminGun: null, tur: null, donusKontrolu: null, kontrolBeklemeGun: null });
    assert.deepEqual(r.adimlar[1]?.bilesenler, []);
    const ayrinti = await tamam<{ adimlar: { ayarDk: string | null; ayar: boolean; islemSuresiDk: string | null }[]; revizyon: { rotaId: number } }>(yonetici, 'GET', `/rota/revizyonlar/${revizyonId}`);
    assert.equal(ayrinti.revizyon.rotaId, rotaId);
    assert.equal(ayrinti.adimlar[0]?.ayar, true);
    assert.equal(Number(ayrinti.adimlar[0]?.ayarDk), 30);
    assert.equal(Number(ayrinti.adimlar[0]?.islemSuresiDk), 2.5);
  });

  test('işlem süresi ön rotadan gelen taslak hiç düzenlenmeden onaya gider; birim süre işlem süresidir', async () => {
    const urun = await kartAc('mamul');
    const adim = aktarim(urun).adimlar[1]!;
    const g = aktarim(urun, { adimlar: [{ ...adim, makineIdleri: [] }], bilesenler: [{ malzemeId: await kartAc('hammadde'), miktar: 2 }] });
    const { revizyonId } = await vt().tx((db) => onRotadanTaslakAc(db, kisi(['rota.taslak-ac']), g));
    const r = await vt().tx((db) => revizyonGetir(db, revizyonId));
    const { revizyon } = await tamam<{ revizyon: { surum: number } }>(yonetici, 'GET', `/rota/revizyonlar/${String(revizyonId)}`);
    await tamam(yonetici, 'POST', `/rota/revizyonlar/${String(revizyonId)}/onaya-gonder`, { surum: revizyon.surum });
    assert.equal(Number(r?.adimlar[0]?.birimSureDk), 2.5);
  });

  test('4298 D1c: dış kontrol türlü operasyon rotaya kaynaksız, süresiz dış kontrol adımı olarak açılır', async () => {
    const urun = await kartAc('mamul');
    const g = aktarim(urun, { adimlar: [
      aktarim(urun).adimlar[1]!,
      { opNo: 9, operasyonTipiId: tip('KYM'), tanim: null, istasyonId: null, makineIdleri: [], ayarDk: 10, birimDk: null, dis: { islem: 'Kaynağında muayene', tur: 'kaynaginda-muayene' } },
    ] });
    const onizleme = await vt().tx((db) => onRotadanTaslakOnizle(db, g));
    assert.deepEqual(onizleme.hatalar, []);
    assert.deepEqual(onizleme.adimlar.map((a) => [a.kontrolDisi, a.kaynak]), [[false, { tur: 'istasyon', id: istasyon }], [true, null]]);
    const { revizyonId } = await vt().tx((db) => onRotadanTaslakAc(db, kisi(['rota.taslak-ac']), g));
    const r = await vt().tx((db) => revizyonGetir(db, revizyonId));
    assert.deepEqual(r?.adimlar.map((a) => [a.kontrolDisi, a.kaynak, a.fason, a.ayarSuresiDk]),
      [[null, { tur: 'istasyon', id: istasyon }, null, '30.00'], [{ terminGun: null }, null, null, null]]);
  });

  test('rota.taslak-ac olmayan açamaz; açık taslak varken önizleme söyler, açma çakışmadır; tipsiz adım alanıyla reddedilir', async () => {
    const urun = await kartAc('mamul');
    await assert.rejects(vt().tx((db) => onRotadanTaslakAc(db, kisi(['rota.yaz']), aktarim(urun))), { kod: 'YETKI_YOK' });
    assert.equal(await revizyonSayisi(urun), 0);

    const eksik = aktarim(urun, { adimlar: [{ ...aktarim(urun).adimlar[1]!, operasyonTipiId: null }] });
    await assert.rejects(vt().tx((db) => onRotadanTaslakAc(db, kisi(['rota.taslak-ac']), eksik)), { kod: 'DOGRULAMA', alan: 'adimlar.0.operasyonTipiId' });

    await tamam<KomutCevabi>(yonetici, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const onizleme = await vt().tx((db) => onRotadanTaslakOnizle(db, aktarim(urun)));
    assert.equal(onizleme.hedef.acikTaslakVar, true);
    assert.equal(onizleme.hatalar[0]?.alan, 'rotaId');
    await assert.rejects(vt().tx((db) => onRotadanTaslakAc(db, kisi(['rota.taslak-ac']), aktarim(urun))), { kod: 'CAKISMA' });
    assert.equal(await revizyonSayisi(urun), 1);
  });

  test('kaynak ön rota ve sürümü birlikte dolu ya da boştur (rota_revizyonu_kaynak_on_rota_butun)', async () => {
    const urun = await kartAc('mamul');
    const { id } = await tamam<KomutCevabi>(yonetici, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
    await assert.rejects(
      vt().tx((db) => db.sorgu('UPDATE rota_revizyonu SET kaynak_on_rota_id = 5 WHERE id = $1', [id])),
      /rota_revizyonu_kaynak_on_rota_butun/,
    );
  });
});
