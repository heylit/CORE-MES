import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { yerAdi } from '#cekirdek/kullanim-yerleri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { kartKullanimAyrintisi, type KartKullanimAyrintisi, type KatalogKartiKaydetCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { malzemelerBaglari } from '../../kablolama/malzemeler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kartKullanimiCozucusu } from './disari.ts';
import { BIRIM_KILITLEMEYEN_TABLOLAR, stokBirimiDegisimi, talepDortGozEngeli } from './kurallar.ts';
import { tamGovde } from './test-kart.ts';

const PAROLA = 'dogru-parola-1';
type Nesne = Record<string, unknown>;

describe('4946 stok birimi değişimi (saf)', () => {
  const kart = (birim: unknown, ek: Nesne = {}): Nesne => ({ com: { birim }, ...ek });
  const talep = (birim: unknown, ek: Nesne = {}): Nesne => ({ talep: { yeni: kart(birim, ek), durum: 'beklemede' } });

  test('karta yazılan ya da açılan talebin önerdiği birim; baştaki ve sondaki boşluk değişiklik değildir, büyük-küçük harf değişikliktir', () => {
    assert.deepEqual(stokBirimiDegisimi(kart('kg'), kart('adet')), { eski: 'kg', yeni: 'adet' });
    assert.deepEqual(stokBirimiDegisimi(kart('kg'), kart('kg', talep('adet'))), { eski: 'kg', yeni: 'adet' });
    assert.deepEqual(stokBirimiDegisimi(kart('Kg'), kart('kg')), { eski: 'Kg', yeni: 'kg' });
    assert.equal(stokBirimiDegisimi(kart('kg'), kart(' kg ', talep('kg '))), null);
  });

  test('birimi boş kart birimini alır; dolu birimi boşaltmak değişikliktir', () => {
    for (const bos of [undefined, null, '', '  ']) {
      assert.equal(stokBirimiDegisimi(kart(bos), kart('kg')), null);
      assert.deepEqual(stokBirimiDegisimi(kart('kg'), kart(bos)), { eski: 'kg', yeni: null });
    }
  });

  test('içeriği değişmeyen bekleyen talep yeniden denetlenmez, değişen denetlenir', () => {
    const eski = kart('kg', talep('adet'));
    assert.equal(stokBirimiDegisimi(eski, { ...eski, onay: { durum: 'pasif' } }), null);
    assert.deepEqual(stokBirimiDegisimi(eski, kart('kg', talep('adet', { fam: 'plastik' }))), { eski: 'kg', yeni: 'adet' });
    assert.equal(stokBirimiDegisimi(eski, kart('kg', talep('kg', { fam: 'plastik' }))), null);
  });

  test('dört göz: yalnız ayar ve onay akışı açıkken kendi talebini onaylayan engellenir', () => {
    const g = { kayitli: { talep: { by: 5 } }, talepOnaylandi: true, kisiId: 5, dortGozAcik: true, onayAkisiAcik: true };
    assert.match(talepDortGozEngeli(g) ?? '', /onaylayamazsın/);
    for (const ek of [{ kisiId: 6 }, { dortGozAcik: false }, { onayAkisiAcik: false }, { talepOnaylandi: false }]) assert.equal(talepDortGozEngeli({ ...g, ...ek }), null);
  });
});

describe('4946 kullanılan kartın stok birimi değişmez (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let onayci = { id: 0, cerez: '' };
  let onayci2 = { id: 0, cerez: '' };
  let yazar = { id: 0, cerez: '' };
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const istek = (cerez: string, url: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: tamGovde(url, govde) as object });
  async function girisYap(kullaniciAdi: string, rolKodu: string, aktor?: number): Promise<{ id: number; cerez: string }> {
    const rolId = async (kod: string): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const [yoneticiRolu, hedefRol] = [await rolId('yonetici'), await rolId(rolKodu)];
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (hedefRol !== yoneticiRolu && aktor !== undefined) {
        await rolAta(db, aktor, yeni, hedefRol);
        await rolAl(db, aktor, yeni, yoneticiRolu);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' };
  }
  const ayar = async (deger: boolean): Promise<void> => {
    const c = await istek(onayci.cerez, '/ayarlar/malzemeler.dort-goz/degistir', { deger });
    assert.equal(c.statusCode, 200, c.body);
  };

  interface Kart { kimlik: string; no: number; surum: number; kod: string; icerik: Nesne; rev: Nesne[] }
  const icerikKur = (kimlik: string, birim: string | null): Nesne =>
    ({ id: kimlik, tur: 'hammadde', fam: 'metal', com: { kod: 'HM-BRK-00001', ad: `ORNEK birim ${kimlik}`, ...(birim === null ? {} : { birim }) } });
  const birimli = (k: Kart, birim: string | null, com: Nesne = {}): Nesne => ({ ...k.icerik, com: { ...(k.icerik['com'] as Nesne), birim, ...com } });
  const gonder = (cerez: string, k: Kart, durum: string, kayit: Nesne): Promise<LightMyRequestResponse> => istek(cerez, `/malzeme-katalogu-kartlari/${k.kimlik}/kaydet`, {
    kayit: { ...kayit, onay: { durum } },
    ozet: { stok_kodu: k.kod, tur: 'hammadde', onay_durumu: durum, benzersiz_anahtar: `hammadde|metal|${k.kimlik}`, mukerrer_gerekcesi: null },
    surum: k.surum === 0 ? null : k.surum,
  });
  async function kaydet(cerez: string, k: Kart, durum: string, kayit: Nesne): Promise<void> {
    const c = await gonder(cerez, k, durum, kayit);
    assert.equal(c.statusCode, 200, c.body);
    const r = c.json() as KatalogKartiKaydetCevabi;
    k.surum = r.surum;
    k.kod = r.stok_kodu;
  }
  async function aktifKart(birim: string | null = 'kg'): Promise<Kart> {
    const kimlik = `brk${++sayac}`;
    const k: Kart = { kimlik, no: 0, surum: 0, kod: 'HM-BRK-00001', icerik: icerikKur(kimlik, birim ?? 'kg'), rev: [] };
    await kaydet(yazar.cerez, k, 'onayda', k.icerik);
    await kaydet(onayci2.cerez, k, 'aktif', { ...k.icerik, com: { ...(k.icerik['com'] as Nesne), kod: k.kod } });
    if (birim === null) await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET kayit = kayit #- '{com,birim}' WHERE kimlik = $1", [kimlik]);
    k.icerik = { ...icerikKur(kimlik, birim), com: { ...(icerikKur(kimlik, birim)['com'] as Nesne), kod: k.kod } };
    k.no = (await o().vt.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.no;
    return k;
  }
  // Ekranın `talepOlustur` ve `talepUygula` gövdeleri.
  function talepGovdesi(k: Kart, yeni: Nesne): Nesne {
    k.rev = [...k.rev, { t: 7, by: 1, ch: [] }];
    return { ...k.icerik, rev: k.rev, updatedAt: 7, talep: { id: 't1', durum: 'beklemede', yeni: { ...yeni, updatedAt: 7 }, farklar: [], by: 1, byAd: 'x', t: 7 } };
  }
  function talepsiz(k: Kart, icerik: Nesne): Nesne {
    k.rev = [...k.rev, { t: 8, by: 2, ch: [] }];
    return { ...icerik, id: k.kimlik, rev: k.rev, updatedAt: 8 };
  }
  const kayitOku = async (k: Kart): Promise<Nesne> => (await o().vt.tek<{ kayit: Nesne }>('SELECT kayit FROM malzeme_katalog_karti WHERE kimlik = $1', [k.kimlik]))!.kayit;
  const revSayisi = (kayit: Nesne): number => (Array.isArray(kayit['rev']) ? kayit['rev'].length : 0);
  const satir = async (k: Kart) => (await o().vt.tek<{ birim: string | null; surum: number; talep: boolean; durum: string }>(
    `SELECT kayit #>> '{com,birim}' AS birim, surum, COALESCE(jsonb_typeof(kayit -> 'talep') = 'object', false) AS talep, onay_durumu AS durum FROM malzeme_katalog_karti WHERE kimlik = $1`, [k.kimlik]))!;
  async function ret(cerez: string, k: Kart, kayit: Nesne): Promise<{ mesaj: string; ayrinti: KartKullanimAyrintisi }> {
    const once = await satir(k);
    const c = await gonder(cerez, k, 'aktif', kayit);
    const g = c.json() as { kod: string; alan: string; mesaj: string; ayrinti: unknown };
    assert.deepEqual({ durum: c.statusCode, kod: g.kod, alan: g.alan }, { durum: 409, kod: 'BAGIMLI_KAYIT', alan: 'kayit.com.birim' }, c.body);
    assert.deepEqual(await satir(k), once, 'reddedilen kayıt kartı değiştirmez');
    k.rev = k.rev.slice(0, revSayisi(await kayitOku(k)));
    return { mesaj: g.mesaj, ayrinti: kartKullanimAyrintisi.parse(g.ayrinti) };
  }
  const malKabul = async (k: Kart, miktar: string): Promise<void> => {
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = false WHERE no = $1', [k.no]);
    const c = await istek(onayci.cerez, '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k.no, miktar }] });
    assert.equal(c.statusCode, 200, c.body);
  };
  const emirAc = (k: Kart, no: string): Promise<unknown> => o().vt.sorgu(
    "INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no) VALUES ($1, 'ORN-P', 'ORN parça', 1, $2, $3)", [no, onayci.id, k.no]);

  before(async () => {
    ortam = await testVeritabaniKur('malzemebirimkilit');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    onayci = await girisYap('bk-onayci', 'yonetici');
    onayci2 = await girisYap('bk-onayci-iki', 'yonetici');
    yazar = await girisYap('bk-yazar', 'satin_alma', onayci.id);
    malzemelerBaglari().find((x) => x.ad.startsWith('kart kullanımı'))!.kur();
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { kartKullanimiCozucusu(() => ({})); await app?.close(); await ortam?.kaldir(); });

  test('kartı tutan her tablo adlıdır: ya birimi kilitler ya da kilitlemeyenler listesindedir', async () => {
    const baglar = await o().vt.sorgu<{ tablo: string; sutunlu: number; hedef: string }>(
      `SELECT c.relname AS tablo, cardinality(k.conkey)::int AS sutunlu, h.attname AS hedef FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
         JOIN pg_attribute h ON h.attrelid = k.confrelid AND h.attnum = k.confkey[1]
        WHERE k.contype = 'f' AND k.confrelid = 'malzeme_katalog_karti'::regclass AND k.conparentid = 0 AND k.confdeltype IN ('a', 'r')`);
    const muaf = new Set(BIRIM_KILITLEMEYEN_TABLOLAR);
    const tablolar = new Set(baglar.map((b) => b.tablo));
    assert.deepEqual([...muaf].filter((t) => !tablolar.has(t)), [], 'listede kartı tutmayan tablo var');
    assert.deepEqual((await o().vt.sorgu<{ ad: string }>(
      `SELECT DISTINCT c.relname || '.' || a.attname AS ad FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE c.oid = ANY($1::regclass[]) AND c.relname <> 'malzeme_katalog_karti' AND a.attname ~ '(miktar|adet|seviye|fiyat|maliyet|carpan)'`, [[...muaf]])).map((x) => x.ad), [],
    'miktar taşıyan tablo kilitlemeyenler listesinde olamaz');
    const kilitleyen = baglar.filter((b) => !muaf.has(b.tablo) && b.tablo !== 'malzemeler_demirbas_teknik');
    assert.deepEqual(kilitleyen.filter((b) => b.sutunlu !== 1 || b.hedef !== 'no'), [], 'bu bağ sayılamaz (bagliTablolariSay tek sütunlu "no" bağını sayar)');
    assert.deepEqual([...new Set(kilitleyen.filter((b) => yerAdi(b.tablo) === b.tablo.replaceAll('_', ' ')).map((b) => b.tablo))], [],
      'karta bağlı yeni tablo: miktarı kartın birimindeyse adını sunucu/cekirdek/kullanim-yerleri.ts YER_ADLARI\'na, değilse tabloyu BIRIM_KILITLEMEYEN_TABLOLAR\'a yazın');
  });

  test('kartla birlikte silinen ya da kopan bağlar da adlıdır: miktar taşıyan yeni tablo gözden kaçmaz', async () => {
    // Birim kilidi yalnız kart silinmesini engelleyen bağları sayar; öteki silme türündeki tablo miktar taşırsa kilitlenmez.
    const gerekce: Record<string, string> = {
      malzeme_logo_gecis_izi: 'Logo geçişinin izi; miktar tutmaz',
      plan_urun_plani: 'planın sürümü ve yazanı; adetler plan_urun_aylik_adet satırlarında',
      takimhane_ozellik: 'takımın özellikleri; miktar tutmaz',
    };
    const oteki = await o().vt.sorgu<{ tablo: string }>(
      `SELECT DISTINCT c.relname AS tablo FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
        WHERE k.contype = 'f' AND k.confrelid = 'malzeme_katalog_karti'::regclass AND k.conparentid = 0 AND k.confdeltype NOT IN ('a', 'r') ORDER BY 1`);
    assert.deepEqual(oteki.map((x) => x.tablo), Object.keys(gerekce).sort(),
      'karta bağlı yeni tablo miktarı kartın birimindeyse bağı NO ACTION olmalı; değilse gerekçesiyle bu listeye yazın');
  });

  test('stok hareketi olan kart: onay yetkilisi de birimi değiştiremez, stok miktarı aynı kalır; ileti nedeni, yeri ve doğru yolu yazar', async () => {
    const k = await aktifKart();
    await malKabul(k, '280');
    const stok = () => o().vt.sorgu("SELECT sum(miktar)::text AS miktar FROM stok_bakiye WHERE malzeme_id = $1", [k.no]);
    const once = await stok();
    const { mesaj, ayrinti } = await ret(onayci.cerez, k, birimli(k, 'adet'));
    assert.deepEqual(ayrinti.kullanim, [{ tur: 'stok hareketi', adet: 1, yetkisiz: false, ornekler: [] }]);
    assert.ok(ayrinti.diger?.moduller.includes('Stok bakiyeleri') && !ayrinti.diger.moduller.includes('Stok hareketleri'), JSON.stringify(ayrinti));
    assert.ok(mesaj.startsWith(`${k.kod} kartının stok birimi "kg" yerine "adet" yapılamaz; kart kullanılıyor: 1 stok hareketi, `), mesaj);
    assert.match(mesaj, /Doğru birimle yeni kart açın, eldeki stoğu yeni karta geçirin, bu kartı pasife alın\.$/);
    assert.match((await ret(onayci.cerez, k, birimli(k, null))).mesaj, /yerine boş yapılamaz/);
    assert.deepEqual(await stok(), once);
    assert.equal(Number((once[0] as { miktar: string }).miktar), 280);
    // Birim dışındaki alanlar ve boşluk farkı bugünkü gibi kaydolur.
    await kaydet(onayci.cerez, k, 'aktif', birimli(k, 'kg ', { not: 'ORN not' }));
  });

  test('değişiklik talebi açılamaz; talepteki öteki alanlar da yazılmaz', async () => {
    const k = await aktifKart();
    await emirAc(k, 'ORN-UE-BK-1');
    const { ayrinti } = await ret(yazar.cerez, k, talepGovdesi(k, birimli(k, 'adet', { not: 'ORN not' })));
    assert.deepEqual(ayrinti.kullanim.map((x) => ({ tur: x.tur, adet: x.adet })), [{ tur: 'üretim emri', adet: 1 }]);
    assert.equal(ayrinti.diger, null, 'adıyla yazılan emir "diğer kayıtlar"da ikinci kez sayılmaz');
    await kaydet(yazar.cerez, k, 'aktif', talepGovdesi(k, birimli(k, 'kg', { not: 'ORN not' })));
  });

  test('kart kullanılmadan açılmış talep: kullanımdan sonra onaylanamaz, dururken pasife alma ve ret çalışır', async () => {
    const k = await aktifKart();
    await kaydet(yazar.cerez, k, 'aktif', talepGovdesi(k, birimli(k, 'adet')));
    await malKabul(k, '5');
    await ret(onayci.cerez, k, talepsiz(k, birimli(k, 'adet')));
    const kayitli = await kayitOku(k);
    await kaydet(onayci.cerez, k, 'pasif', { ...kayitli, rev: [...(kayitli['rev'] as Nesne[]), { t: 9, by: 2, ch: [] }] });
    assert.deepEqual({ ...(await satir(k)), surum: 0 }, { birim: 'kg', surum: 0, talep: true, durum: 'pasif' });
    const { talep: _talep, ...reddedilen } = await kayitOku(k);
    await kaydet(onayci.cerez, k, 'pasif', { ...reddedilen, rev: [...(reddedilen['rev'] as Nesne[]), { t: 10, by: 2, ch: [] }] });
    assert.equal((await satir(k)).talep, false);
  });

  test('kullanılmamış kartın birimi değişir; talebi açılır ve onaylanır; miktarı olmayan bağ (eşdeğer grubu, tedarik termini) kilitlemez', async () => {
    const k = await aktifKart();
    await kaydet(yazar.cerez, k, 'aktif', talepGovdesi(k, birimli(k, 'adet')));
    await kaydet(onayci.cerez, k, 'aktif', talepsiz(k, birimli(k, 'adet')));
    assert.equal((await satir(k)).birim, 'adet');
    await o().vt.sorgu('INSERT INTO malzeme_esdeger_bagi (kart_no, grup, ekleyen_kisi_id) VALUES ($1, $1, $2)', [k.no, onayci.id]);
    await o().vt.sorgu('INSERT INTO satin_alma_tedarik_termini (malzeme_no) VALUES ($1)', [k.no]);
    await kaydet(onayci.cerez, k, 'aktif', talepsiz(k, birimli(k, 'm')));
    assert.equal((await satir(k)).birim, 'm');
  });

  test('hiçbir modülün saymadığı kayıt (teklif isteği kalemi) ve miktar taşıyan ayarlar da kilitler, adıyla yazılır', async () => {
    const firma = (await o().vt.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (kod, ad, tur, olusturan_id) VALUES ('ORN-BK', 'ORN Firma', 'musteri', $1) RETURNING id", [onayci.id]))!.id;
    const rfq = (await o().vt.tek<{ id: number }>("INSERT INTO siparisler_rfq (no, firma_id, konu, olusturan_id) VALUES ('ORN-RFQ-BK', $1, 'ORN Mil', $2) RETURNING id", [firma, onayci.id]))!.id;
    const bagla: Record<string, (no: number) => Promise<unknown>> = {
      'Müşteri teklif istekleri': (no) => o().vt.sorgu("INSERT INTO siparisler_rfq_kalemi (rfq_id, sira, malzeme_no, tanim, miktar) VALUES ($1, 1, $2, 'ORN Mil', 5)", [rfq, no]),
      'Stok ayarı': (no) => o().vt.sorgu('INSERT INTO stok_malzeme_ayari (malzeme_id, kritik_seviye) VALUES ($1, 10)', [no]),
      'Malzeme maliyeti': (no) => o().vt.sorgu('INSERT INTO finans_malzeme_maliyet (malzeme_no, birim_maliyet, guncelleyen_id) VALUES ($1, 12.5, $2)', [no, onayci.id]),
    };
    for (const [yer, yaz] of Object.entries(bagla)) {
      const k = await aktifKart();
      await yaz(k.no);
      const { mesaj, ayrinti } = await ret(onayci.cerez, k, birimli(k, 'adet'));
      assert.deepEqual(ayrinti, { kullanim: [], diger: { adet: 1, moduller: [yer] } });
      assert.ok(mesaj.includes(`1 diğer kayıt (${yer})`), mesaj);
    }
  });

  test('birimi boş kullanılan kart birimini bir kez alır, sonra kilitlenir', async () => {
    const k = await aktifKart(null);
    await malKabul(k, '3');
    await kaydet(onayci.cerez, k, 'aktif', birimli(k, 'kg'));
    await ret(onayci.cerez, k, birimli(k, 'adet'));
  });

  test('Logo kaydı olan kart yalnız Logo iletisini alır; talebi de açılmaz', async () => {
    const k = await aktifKart();
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET logo_kayit_no = 990001, logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_hata = NULL WHERE kimlik = $1", [k.kimlik]);
    await emirAc(k, 'ORN-UE-BK-2');
    for (const [cerez, kayit] of [[onayci.cerez, birimli(k, 'adet')], [yazar.cerez, talepGovdesi(k, birimli(k, 'adet'))]] as const) {
      const c = await gonder(cerez, k, 'aktif', kayit);
      assert.deepEqual({ durum: c.statusCode, mesaj: c.json().mesaj }, { durum: 422, mesaj: 'Logo\'ya gönderilmiş kartın birimi değişmez.' }, c.body);
    }
  });

  test('hata veren modül okuyucusu kilidi açmaz; yetkisi olmayan türde yalnız sayı görünür', async () => {
    const gercek = malzemelerBaglari().find((x) => x.ad.startsWith('kart kullanımı'))!;
    const k = await aktifKart();
    await emirAc(k, 'ORN-UE-BK-3');
    kartKullanimiCozucusu(() => ({ 'Üretim emirleri': async (db) => { await db.sorgu('SELECT * FROM boyle_bir_tablo_yok'); return { kullanim: [], kapsananIzler: [] }; } }));
    try {
      const { ayrinti } = await ret(onayci.cerez, k, birimli(k, 'adet'));
      assert.deepEqual(ayrinti, { kullanim: [], diger: { adet: 1, moduller: ['Üretim emirleri'] } });
    } finally { gercek.kur(); }
  });

  test('bağlar okunamazsa "kullanılmıyor" sayılmaz: istek başarısız olur, birim değişmez', async () => {
    const k = await aktifKart();
    const kullanici = (await o().vt.tek<{ k: string }>('SELECT current_user AS k'))!.k;
    await o().sahip.sorgu(`REVOKE SELECT ON stok_uretim_etiketi FROM ${kullanici}`);
    try {
      const c = await gonder(onayci.cerez, k, 'aktif', birimli(k, 'adet'));
      assert.equal(c.statusCode, 500, c.body);
      assert.equal((await satir(k)).birim, 'kg');
    } finally { await o().sahip.sorgu(`GRANT SELECT ON stok_uretim_etiketi TO ${kullanici}`); }
  });

  test('yarış: bitmemiş kayıt kartı tutarken gelen birim değişikliği bekler ve sonra reddedilir', async () => {
    const k = await aktifKart();
    let istekSonucu: Promise<LightMyRequestResponse> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu("INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no) VALUES ('ORN-UE-BK-4', 'ORN-P', 'ORN parça', 1, $1, $2)", [onayci.id, k.no]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      istekSonucu = gonder(onayci.cerez, k, 'aktif', birimli(k, 'adet'));
      await kilitteBekleyenler(o().vt, pid, 1);
    });
    const c = await istekSonucu!;
    assert.equal(c.statusCode, 409, c.body);
    assert.equal((await satir(k)).birim, 'kg');
  });

  test('yarış: aynı anda gelen stok girişi ile birim değişikliği kilitlenmez; giriş önce bittiyse birim reddedilir', async () => {
    for (let i = 0; i < 8; i += 1) {
      const k = await aktifKart();
      await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = false WHERE no = $1', [k.no]);
      const giris = () => istek(onayci.cerez, '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k.no, miktar: '3' }] });
      const degisim = () => gonder(onayci.cerez, k, 'aktif', birimli(k, 'adet'));
      const [g, d] = i % 2 === 0 ? await Promise.all([giris(), degisim()]) : await Promise.all([degisim(), giris()]).then(([a, b]) => [b, a] as const);
      assert.equal(g.statusCode, 200, g.body);
      assert.ok(d.statusCode === 200 || d.statusCode === 409, d.body);
      assert.equal((await satir(k)).birim, d.statusCode === 200 ? 'adet' : 'kg');
    }
  });

  test('dört göz açıkken kendi değişiklik talebi onaylanamaz, geri çekilir; başkası onaylar; kapalıyken kendi talebi onaylanır', async () => {
    const k = await aktifKart();
    const yeni = birimli(k, 'kg', { not: 'ORN not' });
    await ayar(true);
    try {
      await kaydet(onayci.cerez, k, 'aktif', talepGovdesi(k, yeni));
      const rev = k.rev;
      const c = await gonder(onayci.cerez, k, 'aktif', talepsiz(k, yeni));
      assert.deepEqual({ durum: c.statusCode, mesaj: c.json().mesaj }, { durum: 403, mesaj: 'Kendi gönderdiğin değişiklik talebini onaylayamazsın.' }, c.body);
      assert.equal((await satir(k)).talep, true);
      k.rev = rev;
      await kaydet(onayci.cerez, k, 'aktif', talepsiz(k, k.icerik));
      await kaydet(onayci.cerez, k, 'aktif', talepGovdesi(k, yeni));
      await kaydet(onayci2.cerez, k, 'aktif', talepsiz(k, yeni));
      k.icerik = yeni;
    } finally { await ayar(false); }
    const sonraki = birimli(k, 'kg', { not: 'ORN ikinci not' });
    await kaydet(onayci.cerez, k, 'aktif', talepGovdesi(k, sonraki));
    await kaydet(onayci.cerez, k, 'aktif', talepsiz(k, sonraki));
    assert.equal((await satir(k)).talep, false);
  });
});
