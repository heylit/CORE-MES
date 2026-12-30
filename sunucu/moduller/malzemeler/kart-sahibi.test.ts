import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { KatalogKartiKaydetCevabi, MalzemeMusterileriCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { musteriMalzemesiMi, yalnizMusteriMalzemesiMi } from '#paylasilan/tedarik-tipi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { musteriKartlari, musterininKartlari } from './disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { kartSahipDenetimleri } from './kurallar.ts';
import { tamGovde } from './test-kart.ts';

const PAROLA = 'dogru-parola-1';
const MM = 'Müşteri malzemesi';
const mm = (sahipId: unknown, ek: Record<string, unknown> = {}) => ({ tedarik: [MM], sahipId, ...ek });

describe('müşteri malzemesi: kart kuralı (5459)', () => {
  test('eski tek metin ve yeni liste aynı okunur; yalnız tek başına seçilen kartın bütün miktarı müşterinindir', () => {
    assert.deepEqual([MM, [MM], ['Satın alma', MM], ['Satın alma'], [], '', null, undefined].map((t) => [musteriMalzemesiMi(t), yalnizMusteriMalzemesiMi(t)]),
      [[true, true], [true, true], [true, false], [false, false], [false, false], [false, false], [false, false], [false, false]]);
  });
  test('sahip taslakta boş kalabilir; seçimi önceden sahipsiz yapılmış kart yeniden kaydedilir; seçim kalkınca sahip düşer', () => {
    const d = (kayitli: Record<string, unknown> | null, g: Record<string, unknown>, durum = 'aktif', tur = 'hammadde') => {
      const s = kartSahipDenetimleri(kayitli === null ? null : { g: kayitli }, { g }, tur, durum);
      return Array.isArray(s) ? s.map((x) => [x.firmaId, x.tekSahip, x.tekSahipDegisti, x.ilkYazim]) : s.alan;
    };
    assert.deepEqual(d(null, { tedarik: [MM] }, 'taslak'), [[null, null, false, false]]);
    assert.equal(d(null, { tedarik: [MM] }), 'kayit.g.sahipId');
    assert.equal(d({ tedarik: [MM], sahipId: 5 }, { tedarik: [MM] }), 'kayit.g.sahipId', 'yazılmış sahip boşaltılamaz');
    assert.deepEqual(d({ tedarik: [MM] }, { tedarik: [MM] }), [[null, null, false, false]]);
    assert.deepEqual(d({ tedarik: [MM] }, mm(5)), [[5, 5, true, true]]);
    assert.deepEqual(d(null, { tedarik: ['Satın alma', MM] }), [[null, null, false, false]], 'birlikte seçilince sahip zorunlu değil');
    assert.deepEqual(d(mm(5), { tedarik: ['Satın alma'], sahipId: 5 }), [[null, null, true, false]]);
    assert.deepEqual(['demirbas', 'hizmet', 'ticari_mal'].map((t) => d(null, mm(5), 'aktif', t)), ['kayit.g.tedarik', 'kayit.g.tedarik', 'kayit.g.tedarik']);
    for (const kotu of ['5', 0, 1.5, 2147483648]) assert.equal(d(null, mm(kotu)), 'kayit.g.sahipId', String(kotu));
  });
});

describe('müşteri malzemesi: kartın sahibi (5459, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  let yoneticiId = 0;
  let a = 0;
  let b = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const istek = (kim: string, yontem: 'GET' | 'POST', url: string, govde?: unknown): Promise<LightMyRequestResponse> => app.inject({
    method: yontem, url: `/api${url}`, headers: { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) },
    ...(govde === undefined ? {} : { payload: tamGovde(url, govde) as object }),
  });
  const firmaAc = async (ad: string, tur: 'musteri' | 'tedarikci' | 'ikisi'): Promise<number> => {
    const c = await istek('yonetici', 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur });
    assert.equal(c.statusCode, 200, c.body);
    return (c.json() as { firma: { id: number } }).firma.id;
  };
  const kaydet = (kimlik: string, g: object, surum: number | null = null, kim = 'yonetici', durum = 'aktif', tur = 'hammadde') => istek(kim, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, {
    kayit: { id: kimlik, tur, ...(tur === 'hammadde' ? { fam: 'metal' } : {}), com: { kod: `${{ hammadde: 'HM', sarf: 'SF', yarimamul: 'YM', mamul: 'MM' }[tur] ?? 'HM'}-SHP-00001`, birim: 'adet' }, onay: { durum }, g },
    ozet: { benzersiz_anahtar: `${tur}|sahip|${kimlik}`, mukerrer_gerekcesi: null }, surum,
  });
  const yazildi = async (c: Promise<LightMyRequestResponse>): Promise<number> => {
    const r = await c;
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as KatalogKartiKaydetCevabi).surum;
  };
  const ret = async (c: Promise<LightMyRequestResponse>, durum: number): Promise<string> => {
    const r = await c;
    assert.equal(r.statusCode, durum, r.body);
    return String((r.json() as { mesaj: string }).mesaj);
  };
  const kart = async (kimlik: string): Promise<{ no: number; sahip: number | null }> => (await o().vt.tek<{ no: number; sahip: number | null }>(
    'SELECT no, sahip_firma_id AS sahip FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!;
  const stokla = async (no: number): Promise<void> => {
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) SELECT $1, id, 3, now() FROM stok_konum WHERE kod = 'KABUL'", [no]);
  };
  let sira = 0;
  // Müşterisi firma olan iş; malzeme ona ayrılır.
  const emir = async (firmaId: number): Promise<number> => {
    sira += 1;
    const im = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ($1, 'Deneme Merkezi') RETURNING id", [`KSM${String(sira)}`]))!.id;
    const ist = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, 'Deneme', $2, true) RETURNING id", [`KSI${String(sira)}`, im]))!.id;
    const p = (await o().sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.KS${String(sira)}`, firmaId, yoneticiId]))!.id;
    return (await o().sahip.tek<{ id: number }>("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, proje_id) VALUES ('ORN-KS', 'Deneme', 5, $1, $2, $3) RETURNING id", [ist, yoneticiId, p]))!.id;
  };
  const ayir = (db: { sorgu: (sql: string, p: unknown[]) => Promise<unknown> }, no: number, e: number) => db.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 1)', [no, e]);

  before(async () => {
    ortam = await testVeritabaniKur('malzeme_kart_sahibi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const rol = async (kod: string): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const yazar = (await ortam.sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('ks_yazar', 'Kart yazan') RETURNING id"))!.id;
    for (const i of ['malzemeler.oku', 'malzemeler.yaz']) await ortam.sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [yazar, i]);
    for (const [ad, rolId] of [['yazar', yazar], ['operator', await rol('operator')]] as const) {
      await ortam.vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, yoneticiId, k, rolId);
        await rolAl(db, yoneticiId, k, await rol('yonetici'));
      });
    }
    for (const ad of ['yonetici', 'yazar', 'operator']) {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
      cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    assert.equal((await istek('yonetici', 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false }, surum: null })).statusCode, 200);
    a = await firmaAc('Deneme Sahip A', 'musteri');
    b = await firmaAc('Deneme Sahip B', 'ikisi');
    await malKabulAlaniCiz(ortam.vt);
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KS-KRN', 'karantina' FROM stok_depo WHERE NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'karantina' AND aktif) ORDER BY id LIMIT 1");
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('sahip sütuna yazılır, seçim kalkınca boşalır; olmayan, pasif ya da müşteri olmayan firma reddedilir; tablo da reddeder', async () => {
    assert.match(await ret(kaydet('ks0', { tedarik: [MM] }), 400), /kimin olduğu yazılmadı/);
    const s1 = await yazildi(kaydet('ks1', mm(a)));
    const { no, sahip } = await kart('ks1');
    assert.equal(sahip, a);
    assert.deepEqual(await o().vt.tx((db) => musterininKartlari(db, [no])), new Map([[no, a]]));
    const s2 = await yazildi(kaydet('ks1', { tedarik: ['Satın alma', MM], sahipId: a }, s1));
    assert.equal((await kart('ks1')).sahip, a);
    assert.equal((await o().vt.tx((db) => musteriKartlari(db))).has(no), false, 'birlikte seçilen kart kurala girmez');
    await yazildi(kaydet('ks1', { tedarik: ['Satın alma'], sahipId: a }, s2));
    assert.equal((await kart('ks1')).sahip, null);
    const tedarikci = await firmaAc('Deneme Yalnız Tedarikçi', 'tedarikci');
    assert.match(await ret(kaydet('ks2', mm(tedarikci)), 400), /aktif bir müşteri değil/);
    assert.match(await ret(kaydet('ks2', mm(2147483000)), 400), /bulunamadı/);
    await assert.rejects(o().vt.tx((db) => db.sorgu('UPDATE malzeme_katalog_karti SET sahip_firma_id = 2147483000 WHERE no = $1', [no])),
      (h: { constraint?: string }) => h.constraint === 'malzeme_katalog_karti_sahip_firma');
    for (const [i, tur] of ['sarf', 'yarimamul', 'mamul'].entries()) await yazildi(kaydet(`ks3${String(i)}`, mm(a), null, 'yonetici', 'aktif', tur));
  });

  test('stokta miktar varken sahibi yalnız kartı onaylayan, nedenini yazarak değiştirir; stok yokken serbest; sahibi ilk kez yazmak neden istemez', async () => {
    const s1 = await yazildi(kaydet('ks4', mm(a)));
    const s2 = await yazildi(kaydet('ks4', mm(b), s1, 'yazar'));
    const { no } = await kart('ks4');
    await stokla(no);
    assert.match(await ret(kaydet('ks4', mm(a, { sahipNedeni: 'Yanlış yazılmış' }), s2, 'yazar'), 403), /yalnız malzeme kartını onaylayan/);
    assert.match(await ret(kaydet('ks4', mm(a), s2), 400), /nedenini yazın/);
    assert.match(await ret(kaydet('ks4', { tedarik: ['Satın alma'] }, s2), 400), /nedenini yazın/, 'seçimi kaldırmak da malı bizim yapar');
    assert.equal((await kart('ks4')).sahip, b);
    const s3 = await yazildi(kaydet('ks4', mm(b, { not: 'aynı sahip' }), s2, 'yazar'));
    await yazildi(kaydet('ks4', mm(a, { sahipNedeni: 'Yanlış yazılmış' }), s3));
    assert.equal((await kart('ks4')).sahip, a);
    // Seçim ilk dilimde yapılmış, sahibi yazılmamış stoklu kart.
    const s5 = await yazildi(kaydet('ks5', { tedarik: ['Satın alma'] }));
    const ilk = (await kart('ks5')).no;
    await stokla(ilk);
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{g,tedarik}', '["Müşteri malzemesi"]') WHERE no = $1`, [ilk]);
    await yazildi(kaydet('ks5', mm(a), s5, 'yazar'));
  });

  test('başka müşterinin işine ayrılmış malzemenin sahibi değişmez; aynı anda yapılan ayırma ile sahip yazma tutarlı kalır', async () => {
    const s1 = await yazildi(kaydet('ks6', { tedarik: ['Satın alma'] }));
    const { no } = await kart('ks6');
    const [onun, baska] = [await emir(a), await emir(b)];
    await ayir(o().sahip, no, onun);
    const s2 = await yazildi(kaydet('ks6', mm(a), s1));
    assert.match(await ret(kaydet('ks6', mm(b), s2), 409), /başka müşterinin işine ayrılmış/);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [no]);
    const s3 = await yazildi(kaydet('ks6', { tedarik: ['Satın alma'] }, s2));
    // Ayırma kartı paylaşımlı tutar: sahip yazma onu bekler, bitince ters düşen ayırmayı görür.
    let bitir = (): void => {};
    const bekle = new Promise<void>((r) => { bitir = r; });
    let tutuldu = (): void => {};
    const hazir = new Promise<void>((r) => { tutuldu = r; });
    const ayirma = o().vt.tx(async (db) => {
      assert.equal((await musterininKartlari(db, [no], true)).size, 0);
      await ayir(o().sahip, no, baska);
      tutuldu();
      await bekle;
    });
    await hazir;
    await assert.rejects(o().vt.tx((db) => db.sorgu('SELECT 1 FROM malzeme_katalog_karti WHERE no = $1 FOR UPDATE NOWAIT', [no])));
    let cevaplandi = false;
    const yazma = kaydet('ks6', mm(a), s3).finally(() => { cevaplandi = true; });
    await new Promise((r) => { setTimeout(r, 300); });
    assert.equal(cevaplandi, false, 'sahip yazma ayırmayı bekler');
    bitir();
    await ayirma;
    assert.match(await ret(yazma, 409), /başka müşterinin işine ayrılmış/);
    assert.equal((await kart('ks6')).sahip, null);
  });

  test('müşteri listesi: aktif müşteriler ve kartta duran sahip; kartı yazmayan ve müşterileri görmeyen okuyamaz', async () => {
    const c = await istek('yazar', 'GET', '/malzeme-musterileri');
    assert.equal(c.statusCode, 200, c.body);
    const adlar = (c.json() as MalzemeMusterileriCevabi).musteriler.map((x) => x.ad);
    assert.deepEqual([adlar.includes('Deneme Sahip A'), adlar.includes('Deneme Sahip B'), adlar.includes('Deneme Yalnız Tedarikçi')], [true, true, false]);
    await o().sahip.sorgu('UPDATE musteri_tedarikci_firma SET aktif = false WHERE id = ANY($1::int[])', [[a, b]]);
    assert.ok(((await istek('yazar', 'GET', '/malzeme-musterileri')).json() as MalzemeMusterileriCevabi).musteriler.some((x) => x.id === a), 'pasif olsa da kartın sahibi listede');
    await o().sahip.sorgu('UPDATE musteri_tedarikci_firma SET aktif = true WHERE id = ANY($1::int[])', [[a, b]]);
    assert.equal((await istek('operator', 'GET', '/malzeme-musterileri')).statusCode, 403);
  });

  describe('seçim değişince lotların sahibi', () => {
    const IKISI = { tedarik: ['Satın alma', MM] };
    const neden = { sahipNedeni: 'Bizim malı da alıyoruz' };
    const kabul = async (no: number, sahipFirmaId?: number | null) => istek('yonetici', 'POST', '/stok/mal-kabul', {
      tur: 'diger', ...(sahipFirmaId === undefined ? {} : { sahipFirmaId }),
      satirlar: [{ malzemeId: no, miktar: '5', konumId: (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'karantina' ORDER BY id LIMIT 1"))!.id }] });
    const lotlar = async (no: number): Promise<(number | null)[]> => (await o().vt.sorgu<{ s: number | null }>(
      'SELECT s.sahip_firma_id AS s FROM stok_parti p LEFT JOIN stok_parti_sahibi s ON s.parti_id = p.id WHERE p.malzeme_id = $1 ORDER BY p.id', [no])).map((x) => x.s);
    const bitir = (no: number, sahip: number) => o().sahip.sorgu(
      'DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IN (SELECT parti_id FROM stok_parti_sahibi WHERE sahip_firma_id = $2)', [no, sahip]);

    test('kart bizim malı da alınca eski lotlar müşterinin kalır; lotsuz stok varken kaydedilmez', async () => {
      const s1 = await yazildi(kaydet('ks8', mm(a)));
      const { no } = await kart('ks8');
      for (let i = 0; i < 2; i += 1) { const c = await kabul(no); assert.equal(c.statusCode, 200, c.body); }
      await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE parti_id = (SELECT min(id) FROM stok_parti WHERE malzeme_id = $1)', [no]);
      await stokla(no);
      assert.match(await ret(kaydet('ks8', { ...IKISI, ...neden }, s1), 409), /lotsuz stoğu var.*Müşteriye iade/);
      assert.deepEqual(await lotlar(no), [null, null]);
      await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL', [no]);
      const s2 = await yazildi(kaydet('ks8', { ...IKISI, ...neden }, s1));
      assert.deepEqual(await lotlar(no), [a, a], 'bitmiş lot da');
      assert.equal((await kabul(no)).statusCode, 400, 'artık kimin malı olduğu sorulur');
      assert.equal((await kabul(no, null)).statusCode, 200);
      await yazildi(kaydet('ks8', { ...IKISI, not: 'ORN' }, s2));
      assert.deepEqual(await lotlar(no), [a, a, null], 'bizim lota dokunulmaz');
    });
    test('başka müşterinin lotu eldeyken kart tek müşteriye verilmez', async () => {
      const s1 = await yazildi(kaydet('ks9', IKISI));
      const { no } = await kart('ks9');
      assert.equal((await kabul(no, b)).statusCode, 200);
      const ileti = await ret(kaydet('ks9', mm(a, neden), s1), 409);
      assert.match(ileti, /lotunun sahibi başka müşteri olarak yazılı/);
      assert.ok(!ileti.includes('Deneme Sahip'));
      const s2 = await yazildi(kaydet('ks9', mm(b, neden), s1));
      assert.match(await ret(kaydet('ks9', mm(a, neden), s2), 409), /lotunun sahibi başka müşteri/, 'tek müşteriden tek müşteriye');
      await bitir(no, b);
      await yazildi(kaydet('ks9', mm(a, neden), s2));
    });
    const yer = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'karantina' ORDER BY id LIMIT 1"))!.id;
    const satirlari = async (nolar: readonly number[]) => { const konumId = await yer(); return nolar.map((malzemeId) => ({ malzemeId, miktar: '4', konumId })); };
    const sonBelge = async (): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_mal_kabul'))!.id;
    const duzelt = async (belge: number, nolar: readonly number[], ek: object = {}) => istek('yonetici', 'POST', `/stok/mal-kabuller/${String(belge)}/duzelt`, { ...ek, satirlar: await satirlari(nolar) });
    test('belgedeki lotların sahipleri sonradan ayrılırsa düzeltme birini ötekinin yazmaz', async () => {
      const s1 = await yazildi(kaydet('ks10', mm(a)));
      for (const k of ['ks11', 'ks12']) await yazildi(kaydet(k, IKISI));
      const [x, y, w] = [(await kart('ks10')).no, (await kart('ks11')).no, (await kart('ks12')).no];
      const belgeler: number[] = [];
      for (let i = 0; i < 3; i += 1) {
        assert.equal((await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', sahipFirmaId: null, satirlar: await satirlari([x, y]) })).statusCode, 200);
        belgeler.push(await sonBelge());
      }
      const son = async (no: number) => (await lotlar(no)).at(-1);
      assert.equal((await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', sahipFirmaId: a, satirlar: await satirlari([x, y]) })).statusCode, 200);
      assert.equal((await duzelt(await sonBelge(), [x, y])).statusCode, 200, 'sahibini kartın söylediği satır karışıklık sayılmaz');
      assert.equal(await son(y), a);
      await yazildi(kaydet('ks10', { ...IKISI, ...neden }, s1));
      const once = [await lotlar(x), await lotlar(y)];
      for (const ek of [{}, { sahipFirmaId: null }, { sahipFirmaId: a }]) assert.match(await ret(duzelt(belgeler[0]!, [x, y], ek), 400), /sahipleri farklı.*ayrı belgeyle/);
      assert.deepEqual([await lotlar(x), await lotlar(y)], once);
      assert.equal((await duzelt(belgeler[0]!, [x])).statusCode, 200);
      assert.equal(await son(x), a);
      assert.equal((await duzelt(belgeler[1]!, [y])).statusCode, 200);
      assert.equal(await son(y), null);
      assert.equal((await duzelt(belgeler[2]!, [])).statusCode, 200, 'karışık belge iptal edilir');
      assert.equal((await kabul(x, a)).statusCode, 200);
      assert.equal((await duzelt(await sonBelge(), [w])).statusCode, 200);
      assert.equal(await son(w), a, 'yanlış kart düzeltilince mal yine müşterinindir');
    });
    test('kart yalnız müşterinin olunca onun yazılı lotuna girilir ve belgesi düzeltilir; bizim lot varken neden bunu söyler', async () => {
      const s1 = await yazildi(kaydet('ks13', IKISI));
      const { no } = await kart('ks13');
      assert.equal((await kabul(no, a)).statusCode, 200);
      const belge = await sonBelge(), partiId = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [no]))!.id;
      assert.match(await ret(kaydet('ks13', mm(a), s1), 400), /bizim olan da.*Nedenini yazın/);
      await yazildi(kaydet('ks13', mm(a, neden), s1));
      const [satir] = await satirlari([no]);
      assert.equal((await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ ...satir, partiId }] })).statusCode, 200);
      assert.equal((await duzelt(belge, [no])).statusCode, 200);
    });
    test('kart değişirken yazılan mal kabulün lotu sahipsiz kalmaz', async () => {
      for (let i = 0; i < 6; i += 1) {
        const kimlik = `ksy${String(i)}`;
        const s1 = await yazildi(kaydet(kimlik, mm(a)));
        const { no } = await kart(kimlik);
        assert.equal((await kabul(no)).statusCode, 200);
        const [k, m] = await Promise.all([kaydet(kimlik, { ...IKISI, ...neden }, s1), kabul(no)]);
        assert.equal(k.statusCode, 200, k.body);
        assert.ok(m.statusCode === 200 || m.statusCode === 400, m.body);
        assert.deepEqual(await lotlar(no), m.statusCode === 200 ? [a, a] : [a]);
      }
    });
  });
});
