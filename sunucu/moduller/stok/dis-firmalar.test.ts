import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { disFirma, disFirmalarCevabi, type DisFirmalarCevabi } from '#paylasilan/sozlesme/stok-dis-firmalar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { disFirmalar } from './servis.ts';

const PAROLA = 'dogru-parola-1';

// 4707: Türkiye haritasında dışarıda işi olan firmalar. Miktar yalnız stok bakiyesidir, yetki genişlemez, sorgu sayısı firmayla artmaz.
// Fasonun ve müşteri sevkinin gerçek akışla okunması fason-iki-adim ve urun-sevki testlerindedir. Veriler uydurmadır.
describe('stok dış firmalar (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let kart = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).'); return ortam; };
  const oku = async (kim: string | null): Promise<{ durum: number; govde: DisFirmalarCevabi }> => {
    const c = await app.inject({ method: 'GET', url: '/api/stok/dis-firmalar', headers: kim === null ? {} : { cookie: cerezler.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: c.json() as DisFirmalarCevabi };
  };
  const tek = async (sql: string, p: unknown[]): Promise<number> => Number((await o().sahip.tek<{ id: number }>(sql, p))!.id);

  async function kisi(ad: string, islemler: string[]): Promise<void> {
    const rol = await tek('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad}`]);
    const yoneticiRolu = await tek("SELECT id FROM rol WHERE kod = 'yonetici'", []);
    for (const i of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol);
      await rolAl(db, yoneticiId, id, yoneticiRolu);
    });
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function firma(ek: { tur?: string; il?: string; konumlu?: boolean; aktif?: boolean } = {}): Promise<number> {
    sayac += 1;
    return tek(`INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason, il, enlem, boylam, aktif) VALUES ($1, $2, $3, $2 = 'tedarikci', $4, $5, $6, $7) RETURNING id`,
      [`ORN Dış Firma ${sayac}`, ek.tur ?? 'tedarikci', yoneticiId, ek.il ?? 'Ankara', ek.konumlu ? 39.5 : null, ek.konumlu ? 32.5 : null, ek.aktif ?? true]);
  }
  const konum = (firmaId: number, tur: 'yolda' | 'fason'): Promise<number> => tek(
    "INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, $1, $2, $3 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`${tur === 'yolda' ? 'YLD' : 'FSN'}-${firmaId}`, tur, firmaId]);
  const parti = (): Promise<number> => { sayac += 1; return tek("INSERT INTO stok_parti (malzeme_id, tedarikci_parti_no, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $2) RETURNING id", [kart, `ORN-P${sayac}`, yoneticiId]); };
  const koy = (konumId: number, partiId: number, miktar: number) => o().sahip.sorgu(
    'INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, now())', [kart, konumId, partiId, miktar]);

  before(async () => {
    ortam = await testVeritabaniKur('stok_dis_firmalar');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await kisi('stokcu', ['sayfa.stok']);
    await kisi('firmaci', ['sayfa.stok', 'musteri-tedarikci.oku']);
    await kisi('yetkisiz', ['musteri-tedarikci.oku']);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DF-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    kart = await tek(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
      VALUES ('df-dnm-1', 'hammadde', 'DF-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no AS id`, [JSON.stringify({ id: 'df-dnm-1', com: { ad: 'Deneme çubuk', birim: 'kg' } }), yoneticiId]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('yetki: oturumsuz 401, stok okumayan 403; koordinat yalnız firma kartını okuyana', async () => {
    const f = await firma({ konumlu: true, il: 'Konya' });
    await koy(await konum(f, 'fason'), await parti(), 7);
    assert.deepEqual([(await oku(null)).durum, (await oku('yetkisiz')).durum], [401, 403]);
    const satir = async (kim: string) => {
      const c = await oku(kim);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return disFirmalarCevabi.parse(c.govde).firmalar.find((x) => x.firmaId === f)!;
    };
    const stokcu = await satir('stokcu');
    assert.deepEqual([stokcu.enlem, stokcu.boylam, stokcu.il], [null, null, 'Konya'], 'firma kartını okumayan yalnız ili görür');
    const firmaci = await satir('firmaci');
    assert.deepEqual([firmaci.enlem, firmaci.boylam], [39.5, 32.5]);
    assert.deepEqual(firmaci.isler, [{ yer: 'firmada', tur: 'fason', malzeme: 'Deneme çubuk', miktar: '7', birim: 'kg', uretimEmriId: null, emirNo: null, opNo: null, adim: null, tarih: null, gecikme: null }]);
  });

  test('cevap kapalı alan listesidir: açık adres, telefon ya da fiyat alanı reddedilir', () => {
    const f = { firmaId: 1, ad: 'ORN', tur: 'musteri', fason: false, il: null, yurtDisi: false, enlem: null, boylam: null,
      isler: [{ yer: 'yolda', tur: 'sevkiyat', malzeme: null, miktar: '1', birim: null, uretimEmriId: null, emirNo: null, opNo: null, adim: null, tarih: null, gecikme: null }] };
    assert.equal(disFirma.safeParse(f).success, true);
    for (const alan of ['adres', 'telefon', 'ePosta', 'vergiNo']) assert.equal(disFirma.safeParse({ ...f, [alan]: 'x' }).success, false, alan);
    assert.equal(disFirma.safeParse({ ...f, isler: [{ ...f.isler[0], birimFiyat: '1' }] }).success, false);
  });

  test('işi biten firma düşer, pasif firmanın kalan işi görünür, müşteriye yoldaki parça sevkiyattır', async () => {
    const [bos, pasif, musteri] = [await firma(), await firma({ aktif: false }), await firma({ tur: 'musteri' })];
    await konum(bos, 'fason');
    await koy(await konum(pasif, 'fason'), await parti(), 3);
    await koy(await konum(musteri, 'yolda'), await parti(), 4);
    const l = (await oku('stokcu')).govde.firmalar;
    assert.equal(l.some((x) => x.firmaId === bos), false, 'bakiyesi olmayan firma listede yok');
    assert.deepEqual(l.find((x) => x.firmaId === pasif)?.isler.map((i) => [i.yer, i.tur, i.miktar]), [['firmada', 'fason', '3']]);
    assert.deepEqual(l.find((x) => x.firmaId === musteri)?.isler.map((i) => [i.yer, i.tur, i.miktar]), [['yolda', 'sevkiyat', '4']]);
  });

  test('fabrikanın yeri: önce Sistem Ayarı, yoksa kayıtlı aktif fabrika noktası, o da yoksa null', async () => {
    const yer = async () => (await oku('stokcu')).govde.fabrika;
    assert.equal(await yer(), null);
    await o().sahip.sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, aktif) VALUES ('Deneme fabrika', 'fabrika', 39.1, 32.1, true)");
    assert.deepEqual(await yer(), { enlem: 39.1, boylam: 32.1 });
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('sevkiyat.fabrika-enlem', '39.9', $1), ('sevkiyat.fabrika-boylam', '32.7', $1)", [yoneticiId]);
    assert.deepEqual(await yer(), { enlem: 39.9, boylam: 32.7 });
  });

  test('sorgu sayısı firma sayısıyla artmaz (1 ve 50 firma)', async () => {
    const say = (): Promise<[DisFirmalarCevabi, number]> => o().vt.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, {
        get: (h, ad, al) => {
          const d = Reflect.get(h, ad, al) as unknown;
          if (typeof d !== 'function') return d;
          return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        },
      }) as Db;
      return [await disFirmalar(sayan, { id: yoneticiId, islemler: ['sayfa.stok'] } as unknown as Kullanici), n];
    });
    await o().sahip.sorgu('DELETE FROM stok_bakiye');
    await koy(await konum(await firma(), 'fason'), await parti(), 1);
    const [bir, birSorgu] = await say();
    for (let i = 0; i < 49; i += 1) await koy(await konum(await firma(), 'fason'), await parti(), 1);
    const [elli, elliSorgu] = await say();
    assert.deepEqual([bir.firmalar.length, elli.firmalar.length], [1, 50]);
    assert.equal(elliSorgu, birSorgu);
  });
});
