import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type {
  Firma, FirmaCevabi, FirmaListesiCevabi, SiniflandirmaCevabi, SiniflandirmaKaydetGovdesi, SiniflandirmaSecenekleriCevabi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { KategoriAgaciDugumu } from '#paylasilan/sozlesme/kategori-agaci-sabitleri.ts';
import type { Db } from '#cekirdek/db.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { firmaDegistiDinle, firmaKategoriAnahtarlari, kategoriAgaciCozucusuKaydet } from './disari.ts';

// 4466: firma sınıflandırması (kategori ve sektör). Ağaç testte sabit çözücüdür (Malzemeler'in ağacına bağlı değil); firmalar uydurmadır.
const PAROLA = 'dogru-parola-1';
const AGAC: KategoriAgaciDugumu[] = [
  { tur: 'hizmet', kod: 'isil', ad: 'Isıl işlem', ustAd: 'Hizmet', aktif: true },
  { tur: 'hizmet', kod: 'yuzey', ad: 'Yüzey işlem ve kaplama', ustAd: 'Hizmet', aktif: true },
  { tur: 'hizmet', kod: 'eski', ad: 'Eski hizmet', ustAd: 'Hizmet', aktif: false },
  { tur: 'hammadde', kod: 'metal', ad: 'Metal', ustAd: 'Hammadde', aktif: true },
  { tur: 'sarf', kod: 'takim', ad: 'Kesici takım', ustAd: 'Sarf', aktif: true },
];
let agac: KategoriAgaciDugumu[] = AGAC;
const sabitAgac = (_db: Db) => Promise.resolve(agac);
interface Cevap<T = unknown> { durum: number; govde: T }

describe('firma sınıflandırması (4466) (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function istek<T = unknown>(kim: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string | null = randomUUID()): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = {};
    if (kim !== null) basliklar['cookie'] = cerez.get(kim) ?? '';
    if (yontem === 'POST' && kimlik !== null) basliklar[ISTEK_KIMLIGI_BASLIGI] = kimlik;
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const oku = (kim: string, id: number) => istek<SiniflandirmaCevabi>(kim, 'GET', `/musteri-tedarikci/firmalar/${id}/siniflandirma`);
  const kaydet = (kim: string, id: number, g: SiniflandirmaKaydetGovdesi, kimlik?: string) =>
    istek<SiniflandirmaCevabi>(kim, 'POST', `/musteri-tedarikci/firmalar/${id}/siniflandirma/kaydet`, g, kimlik);
  let sayac = 0;
  async function firmaKur(): Promise<Firma> {
    const c = await istek<FirmaCevabi>('yazan', 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: `Sinif Deneme ${(sayac += 1)}`, tur: 'tedarikci' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.firma;
  }
  const satirlar = async (id: number) => ({
    k: (await vt().sorgu<{ kod: string; aciklama: string | null }>(
      'SELECT kategori_turu || \'|\' || kategori_kodu AS kod, aciklama FROM musteri_tedarikci_firma_kategorisi WHERE firma_id = $1 ORDER BY 1', [id])),
    s: (await vt().sorgu<{ sektor_kodu: string }>('SELECT sektor_kodu FROM musteri_tedarikci_firma_sektoru WHERE firma_id = $1 ORDER BY 1', [id])).map((x) => x.sektor_kodu),
  });
  const kisitAdi = async (sql: string, p: unknown[]): Promise<string | null> => {
    try { await vt().sorgu(sql, p); return null; } catch (h) { return (h as { constraint?: string }).constraint ?? String((h as Error).message); }
  };

  async function girisliKisi(kullaniciAdi: string, rolKodu: string, islemler: string[]): Promise<void> {
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [rolKodu]);
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    await vt().tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, kisi, rol.id);
      await rolAl(db, yoneticiId, kisi, yoneticiRolu.id);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    kategoriAgaciCozucusuKaydet(sabitAgac);
    ortam = await testVeritabaniKur('mtsinif');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await girisliKisi('rolsuz', 'gecici_sinif_rolsuz', ['sayfa.finans']);
    await girisliKisi('okuyan', 'gecici_sinif_oku', ['sayfa.finans', 'musteri-tedarikci.oku']);
    await girisliKisi('yazan', 'gecici_sinif_yaz', ['sayfa.finans', 'musteri-tedarikci.oku', 'musteri-tedarikci.yaz']);
  });
  after(async () => { kategoriAgaciCozucusuKaydet(null); await ortam?.kaldir(); });

  test('T1 göç: sektör tohumu 10 satır; CHECK, FK ve birincil anahtar ihlali adıyla reddedilir', async () => {
    const f = await firmaKur();
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM musteri_tedarikci_sektor'))?.n, 10);
    const ekle = 'INSERT INTO musteri_tedarikci_firma_kategorisi (firma_id, kategori_turu, kategori_kodu, aciklama) VALUES ($1, $2, $3, $4)';
    assert.equal(await kisitAdi(ekle, [f.id, 'baska', 'x', null]), 'musteri_tedarikci_firma_kategorisi_tur');
    assert.equal(await kisitAdi(ekle, [f.id, 'hizmet', ' x', null]), 'musteri_tedarikci_firma_kategorisi_kod');
    assert.equal(await kisitAdi(ekle, [f.id, 'hizmet', 'x'.repeat(41), null]), 'musteri_tedarikci_firma_kategorisi_kod');
    assert.equal(await kisitAdi(ekle, [f.id, 'hizmet', 'x', 'n'.repeat(201)]), 'musteri_tedarikci_firma_kategorisi_aciklama');
    assert.equal(await kisitAdi(ekle, [f.id, 'hizmet', 'x', '']), 'musteri_tedarikci_firma_kategorisi_aciklama');
    assert.equal(await kisitAdi(ekle, [2_000_000_000, 'hizmet', 'x', null]), 'musteri_tedarikci_firma_kategorisi_firma');
    assert.equal(await kisitAdi(ekle, [f.id, 'hizmet', 'x', 'n'.repeat(200)]), null);
    assert.equal(await kisitAdi(ekle, [f.id, 'hizmet', 'x', null]), 'musteri_tedarikci_firma_kategorisi_pkey');
    assert.equal(await kisitAdi("INSERT INTO musteri_tedarikci_sektor (kod, ad) VALUES ('Buyuk', 'Deneme')", []), 'musteri_tedarikci_sektor_kod');
    assert.equal(await kisitAdi('INSERT INTO musteri_tedarikci_firma_sektoru (firma_id, sektor_kodu) VALUES ($1, $2)', [f.id, 'yok-boyle']), 'musteri_tedarikci_firma_sektoru_sektor');
    await vt().sorgu('DELETE FROM musteri_tedarikci_firma_kategorisi WHERE firma_id = $1', [f.id]);
  });

  test('T2 yetki: yetkisiz 403, okuyan okur (boş), okuyan yazamaz; seçenekler ağacı ve sektörleri verir', async () => {
    const f = await firmaKur();
    assert.equal((await oku('rolsuz', f.id)).durum, 403);
    assert.equal((await istek('rolsuz', 'GET', '/musteri-tedarikci/siniflandirma-secenekleri')).durum, 403);
    const bos = await oku('okuyan', f.id);
    assert.equal(bos.durum, 200);
    assert.deepEqual(bos.govde, { kategoriler: [], sektorler: [], faaliyetTurleri: [], faaliyetZorunlu: true, surum: f.surum });
    const s = await istek<SiniflandirmaSecenekleriCevabi>('okuyan', 'GET', '/musteri-tedarikci/siniflandirma-secenekleri');
    assert.equal(s.govde.agacVar, true);
    assert.equal(s.govde.kategoriler.length, AGAC.length);
    assert.equal(s.govde.sektorler.length, 10);
    const r = await kaydet('okuyan', f.id, { kategoriler: [{ tur: 'hizmet', kod: 'isil' }], sektorler: [], surum: f.surum });
    assert.equal(r.durum, 403);
    assert.deepEqual(await satirlar(f.id), { k: [], s: [] });
  });

  test('T6 kaydet: yeni hal okunur, kart sürümü artar; eski sürümle 409 ve satır değişmez; kart güncellemesi de eski sürümle 409', async () => {
    const f = await firmaKur();
    const c = await kaydet('yazan', f.id, {
      kategoriler: [{ tur: 'hizmet', kod: 'isil', aciklama: '  Vakum  ' }, { tur: 'hammadde', kod: 'metal' }], sektorler: ['savunma'], surum: f.surum,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.surum, f.surum + 1);
    assert.deepEqual(c.govde.kategoriler.map((k) => [k.tur, k.kod, k.ad, k.aciklama]), [['hizmet', 'isil', 'Isıl işlem', 'Vakum'], ['hammadde', 'metal', 'Metal', null]]);
    assert.deepEqual(c.govde.sektorler.map((s) => s.kod), ['savunma']);
    const eski = await kaydet('yazan', f.id, { kategoriler: [], sektorler: [], surum: f.surum });
    assert.equal(eski.durum, 409);
    assert.equal((await satirlar(f.id)).k.length, 2);
    const kart = await istek('yazan', 'POST', `/musteri-tedarikci/firmalar/${f.id}/guncelle`, { ad: f.ad, tur: 'tedarikci', surum: f.surum });
    assert.equal(kart.durum, 409);
  });

  test('T3, T5 kurallar uçta: ağaçta olmayan ve pasif yeni kategori 400; listede olmayan sektör 400; zaten kayıtlı pasif ya da ağaçtan kalkmış kalır', async () => {
    const f = await firmaKur();
    for (const k of [{ tur: 'hizmet', kod: 'yok' }, { tur: 'hizmet', kod: 'eski' }] as const) {
      const r = await kaydet('yazan', f.id, { kategoriler: [k], sektorler: [], surum: f.surum });
      assert.equal(r.durum, 400, k.kod);
    }
    assert.equal((await kaydet('yazan', f.id, { kategoriler: [], sektorler: ['uzay-yok'], surum: f.surum })).durum, 400);
    // Kayıtlı pasif ve ağaçtan kalkan: önce ağaçta ve aktifken kaydedilir, sonra ağaç değişir; kayıt sürer.
    agac = AGAC.map((d) => (d.kod === 'eski' ? { ...d, aktif: true } : d));
    const ilk = await kaydet('yazan', f.id, { kategoriler: [{ tur: 'hizmet', kod: 'eski' }, { tur: 'sarf', kod: 'takim' }], sektorler: [], surum: f.surum });
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    agac = AGAC.filter((d) => d.kod !== 'takim');
    try {
      const okunan = (await oku('yazan', f.id)).govde;
      assert.deepEqual(okunan.kategoriler.map((k) => [k.kod, k.ad, k.aktif]), [['eski', 'Eski hizmet', false], ['takim', null, false]]);
      const ikinci = await kaydet('yazan', f.id, {
        kategoriler: [{ tur: 'hizmet', kod: 'eski' }, { tur: 'sarf', kod: 'takim' }, { tur: 'hizmet', kod: 'isil' }], sektorler: [], surum: okunan.surum,
      });
      assert.equal(ikinci.durum, 200, JSON.stringify(ikinci.govde));
    } finally { agac = AGAC; }
  });

  test('T7 hurda istekte kısmi yazma yok: geçerli ve geçersiz karışık istek 400, satırlar aynen kalır', async () => {
    const f = await firmaKur();
    const ilk = await kaydet('yazan', f.id, { kategoriler: [{ tur: 'hizmet', kod: 'isil' }], sektorler: ['enerji'], surum: f.surum });
    const r = await kaydet('yazan', f.id, { kategoriler: [{ tur: 'hizmet', kod: 'yuzey' }, { tur: 'hizmet', kod: 'yok' }], sektorler: [], surum: ilk.govde.surum });
    assert.equal(r.durum, 400);
    assert.deepEqual(await satirlar(f.id), { k: [{ kod: 'hizmet|isil', aciklama: null }], s: ['enerji'] });
  });

  test('T8 farkla yazım: değişmeyen satır deftere düşmez, eklenen ve kaldırılan düşer', async () => {
    const f = await firmaKur();
    const ilk = await kaydet('yazan', f.id, { kategoriler: [{ tur: 'hizmet', kod: 'isil' }, { tur: 'hammadde', kod: 'metal' }], sektorler: ['savunma'], surum: f.surum });
    const defter = () => vt().sorgu<{ islem: string; anahtar: Record<string, string> }>(
      "SELECT islem, anahtar FROM denetim_degisiklik WHERE tablo IN ('musteri_tedarikci_firma_kategorisi', 'musteri_tedarikci_firma_sektoru') AND (anahtar ->> 'firma_id')::int = $1 ORDER BY id", [f.id]);
    const once = (await defter()).length;
    const r = await kaydet('yazan', f.id, { kategoriler: [{ tur: 'hizmet', kod: 'isil' }, { tur: 'sarf', kod: 'takim' }], sektorler: ['savunma'], surum: ilk.govde.surum });
    assert.equal(r.durum, 200);
    const yeni = (await defter()).slice(once);
    assert.deepEqual(yeni.map((d) => [d.islem, d.anahtar['kategori_kodu']]).sort(), [['ekle', 'takim'], ['sil', 'metal']]);
  });

  test('T8b silme tam anahtarla: aynı türden kategori ve komşu firmanın ortak sektörü kalır (Test bakışı N10, N11)', async () => {
    const a = await firmaKur();
    const b = await firmaKur();
    await kaydet('yazan', b.id, { kategoriler: [], sektorler: ['savunma'], surum: b.surum });
    const ilk = await kaydet('yazan', a.id, { kategoriler: [{ tur: 'hizmet', kod: 'isil' }, { tur: 'hizmet', kod: 'yuzey' }], sektorler: ['savunma', 'enerji'], surum: a.surum });
    const r = await kaydet('yazan', a.id, { kategoriler: [{ tur: 'hizmet', kod: 'yuzey' }], sektorler: ['enerji'], surum: ilk.govde.surum });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(await satirlar(a.id), { k: [{ kod: 'hizmet|yuzey', aciklama: null }], s: ['enerji'] });
    assert.deepEqual((await satirlar(b.id)).s, ['savunma']);
  });

  test('4513 D7 faaliyet türü: tekil ve sıralı yazılır; tedarikçide boş liste 400, müşteride kabul; gelmezse değişmez; göç kısıtları', async () => {
    const f = await firmaKur();
    const turler = async (id: number) => (await vt().sorgu<{ tur: string }>('SELECT tur FROM musteri_tedarikci_firma_faaliyet_turu WHERE firma_id = $1 ORDER BY tur', [id])).map((x) => x.tur);
    const a = await kaydet('yazan', f.id, { kategoriler: [], sektorler: [], faaliyetTurleri: ['hammadde', 'uretim', 'uretim'], surum: f.surum });
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    assert.deepEqual([a.govde.faaliyetTurleri, a.govde.faaliyetZorunlu], [['uretim', 'hammadde'], true]);
    const bos = await kaydet('yazan', f.id, { kategoriler: [], sektorler: [], faaliyetTurleri: [], surum: a.govde.surum });
    assert.equal(bos.durum, 400);
    assert.equal((bos.govde as unknown as { alan?: string }).alan, 'faaliyetTurleri');
    assert.equal((await kaydet('yazan', f.id, { kategoriler: [], sektorler: [], faaliyetTurleri: ['baska' as 'uretim'], surum: a.govde.surum })).durum, 400);
    const eski = await kaydet('yazan', f.id, { kategoriler: [], sektorler: ['savunma'], surum: a.govde.surum });
    assert.equal(eski.durum, 200);
    assert.deepEqual(await turler(f.id), ['hammadde', 'uretim']);
    const d = await kaydet('yazan', f.id, { kategoriler: [], sektorler: [], faaliyetTurleri: ['tasarim', 'uretim'], surum: eski.govde.surum });
    assert.deepEqual(d.govde.faaliyetTurleri, ['uretim', 'tasarim']);
    const m = await istek<FirmaCevabi>('yazan', 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: `Sinif Deneme ${(sayac += 1)}`, tur: 'musteri' });
    const mb = await kaydet('yazan', m.govde.firma.id, { kategoriler: [], sektorler: [], faaliyetTurleri: [], surum: m.govde.firma.surum });
    assert.equal(mb.durum, 200, JSON.stringify(mb.govde));
    assert.equal(mb.govde.faaliyetZorunlu, false);
    const ekle = 'INSERT INTO musteri_tedarikci_firma_faaliyet_turu (firma_id, tur) VALUES ($1, $2)';
    assert.equal(await kisitAdi(ekle, [f.id, 'baska']), 'musteri_tedarikci_firma_faaliyet_turu_tur');
    assert.equal(await kisitAdi(ekle, [f.id, 'uretim']), 'musteri_tedarikci_firma_faaliyet_turu_pkey');
    assert.equal(await kisitAdi(ekle, [2_000_000_000, 'uretim']), 'musteri_tedarikci_firma_faaliyet_turu_firma');
  });

  test('T9 kaydet firma değişti olayını yaymaz (sevkiyat noktası ve klasör eşitlemesi tetiklenmez)', async () => {
    const f = await firmaKur();
    let sayi = 0;
    const birak = firmaDegistiDinle(() => { sayi += 1; return Promise.resolve(); });
    try {
      assert.equal((await kaydet('yazan', f.id, { kategoriler: [{ tur: 'hizmet', kod: 'isil' }], sektorler: [], surum: f.surum })).durum, 200);
      assert.equal(sayi, 0);
    } finally { birak(); }
  });

  test('T10 tekrar: aynı istek kimliğiyle iki kaydet tek yazma, sürüm bir kez artar', async () => {
    const f = await firmaKur();
    const kimlik = randomUUID();
    const g = { kategoriler: [{ tur: 'hizmet' as const, kod: 'isil' }], sektorler: [], surum: f.surum };
    const a = await kaydet('yazan', f.id, g, kimlik);
    const b = await kaydet('yazan', f.id, g, kimlik);
    assert.equal(a.durum, 200);
    assert.equal(b.durum, 200);
    assert.equal(b.govde.surum, f.surum + 1);
    assert.equal((await vt().tek<{ surum: number }>('SELECT surum FROM musteri_tedarikci_firma WHERE id = $1', [f.id]))?.surum, f.surum + 1);
  });

  test('T11, T13, T14: komşu firma etkilenmez; pasif firmada kayıt yapılır; kart düzenlemesi sınıflandırmayı silmez', async () => {
    const a = await firmaKur();
    const b = await firmaKur();
    await kaydet('yazan', b.id, { kategoriler: [{ tur: 'hammadde', kod: 'metal' }], sektorler: ['medikal'], surum: b.surum });
    const ka = await kaydet('yazan', a.id, { kategoriler: [{ tur: 'hizmet', kod: 'isil' }], sektorler: [], surum: a.surum });
    await kaydet('yazan', a.id, { kategoriler: [], sektorler: [], surum: ka.govde.surum });
    assert.deepEqual(await satirlar(b.id), { k: [{ kod: 'hammadde|metal', aciklama: null }], s: ['medikal'] });
    const kartB = (await istek<FirmaCevabi>('yazan', 'GET', `/musteri-tedarikci/firmalar/${b.id}`)).govde.firma;
    const guncel = await istek('yazan', 'POST', `/musteri-tedarikci/firmalar/${b.id}/guncelle`, { ad: `${kartB.ad} Yeni`, tur: 'tedarikci', surum: kartB.surum });
    assert.equal(guncel.durum, 200, JSON.stringify(guncel.govde));
    assert.deepEqual(await satirlar(b.id), { k: [{ kod: 'hammadde|metal', aciklama: null }], s: ['medikal'] });
    await vt().sorgu('UPDATE musteri_tedarikci_firma SET aktif = false WHERE id = $1', [a.id]);
    const pasif = (await oku('yazan', a.id)).govde;
    assert.equal((await kaydet('yazan', a.id, { kategoriler: [{ tur: 'hizmet', kod: 'yuzey' }], sektorler: [], surum: pasif.surum })).durum, 200);
  });

  test('T12 çözücü bağlı değil: seçenekler ağaçsız, kaydet reddedilir ve kayıt durur', async () => {
    const f = await firmaKur();
    const ilk = await kaydet('yazan', f.id, { kategoriler: [{ tur: 'hizmet', kod: 'isil' }], sektorler: [], surum: f.surum });
    kategoriAgaciCozucusuKaydet(null);
    try {
      const s = await istek<SiniflandirmaSecenekleriCevabi>('okuyan', 'GET', '/musteri-tedarikci/siniflandirma-secenekleri');
      assert.equal(s.govde.agacVar, false);
      const r = await kaydet('yazan', f.id, { kategoriler: [], sektorler: [], surum: ilk.govde.surum });
      assert.equal(r.durum, 422);
      assert.match((r.govde as unknown as { mesaj: string }).mesaj, /Kategori listesi okunamadı/);
      assert.equal((await satirlar(f.id)).k.length, 1);
    } finally { kategoriAgaciCozucusuKaydet(sabitAgac); }
  });

  test('T17 liste süzgeci: kategori ve sektör VE ile süzer, toplam süzgeçle aynı; özet ilk iki ve toplam; desen dışı değer 400', async () => {
    const x = await firmaKur();
    const y = await firmaKur();
    const z = await firmaKur();
    await kaydet('yazan', x.id, { kategoriler: [{ tur: 'hizmet', kod: 'isil' }, { tur: 'hizmet', kod: 'yuzey' }, { tur: 'hammadde', kod: 'metal' }], sektorler: ['tarim'], surum: x.surum });
    await kaydet('yazan', y.id, { kategoriler: [{ tur: 'hizmet', kod: 'isil' }], sektorler: ['denizcilik'], surum: y.surum });
    const liste = (q: string) => istek<FirmaListesiCevabi>('okuyan', 'GET', `/musteri-tedarikci/firmalar?aktif=true&ara=Sinif%20Deneme&${q}`);
    const isil = await liste(`kategori=${encodeURIComponent('hizmet|isil')}&sayfaBoyu=1`);
    assert.equal(isil.durum, 200, JSON.stringify(isil.govde));
    assert.ok((isil.govde.toplam ?? 0) >= 2);
    const ikisi = (await liste(`kategori=${encodeURIComponent('hizmet|isil')}&sektor=tarim`)).govde;
    assert.deepEqual(ikisi.satirlar.map((f) => f.id), [x.id]);
    assert.equal(ikisi.toplam, 1);
    assert.deepEqual(ikisi.satirlar[0]!.kategoriOzeti, {
      ilkler: [{ tur: 'hizmet', kod: 'isil', ad: 'Isıl işlem' }, { tur: 'hizmet', kod: 'yuzey', ad: 'Yüzey işlem ve kaplama' }], toplam: 3,
    });
    // Yalnız kategori süzgeci (N14): o kategoride olmayan firma dönmez.
    const yuzey = (await liste(`kategori=${encodeURIComponent('hizmet|yuzey')}`)).govde;
    // Başka testlerin firmaları da "Sinif Deneme" adlıdır: yalnız bu testin üç firmasına bakılır.
    assert.deepEqual(yuzey.satirlar.map((f) => f.id).filter((id) => [x.id, y.id, z.id].includes(id)), [x.id]);
    assert.equal(yuzey.toplam, yuzey.satirlar.length);
    const tum = (await liste('sayfaBoyu=100')).govde.satirlar.find((f) => f.id === z.id);
    assert.deepEqual(tum?.kategoriOzeti, { ilkler: [], toplam: 0 });
    for (const q of [`kategori=${encodeURIComponent("hizmet|x' OR 1=1")}`, 'sektor=Savunma', 'kategori=baska%7Cx']) {
      assert.equal((await liste(q)).durum, 400, q);
    }
  });

  test('5360 firma ve sınıflandırması tek işlemde: sürüm bir kez artar; sınıflandırma reddedilirse firma da yazılmaz', async () => {
    const say = async () => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM musteri_tedarikci_firma'))!.n;
    const ekle = (ad: string, siniflandirma: unknown) =>
      istek<FirmaCevabi & { alan?: string }>('yazan', 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci', siniflandirma });
    const once = await say();
    const bosFaaliyet = await ekle('Birlikte Deneme', { kategoriler: [{ tur: 'hizmet', kod: 'isil' }], sektorler: [], faaliyetTurleri: [] });
    assert.equal(bosFaaliyet.durum, 400, JSON.stringify(bosFaaliyet.govde));
    assert.equal(bosFaaliyet.govde.alan, 'faaliyetTurleri');
    assert.equal((await ekle('Birlikte Deneme', { kategoriler: [{ tur: 'hizmet', kod: 'eski' }], sektorler: [], faaliyetTurleri: ['hizmet'] })).durum, 400);
    assert.equal(await say(), once, 'reddedilen sınıflandırma firmayı da geri alır');
    const c = await ekle('Birlikte Deneme', { kategoriler: [{ tur: 'hizmet', kod: 'isil' }], sektorler: ['savunma'], faaliyetTurleri: ['hizmet'] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const f = c.govde.firma;
    const guncelle = (g: object) => istek<FirmaCevabi>('yazan', 'POST', `/musteri-tedarikci/firmalar/${f.id}/guncelle`, { ad: f.ad, tur: 'tedarikci', kod: f.kod, ...g });
    const ret = await guncelle({ ad: 'Yazılmamalı', surum: f.surum, siniflandirma: { kategoriler: [], sektorler: ['yok-boyle'], faaliyetTurleri: ['hizmet'] } });
    assert.equal(ret.durum, 400);
    const g = await guncelle({ surum: f.surum, telefon: '000', siniflandirma: { kategoriler: [{ tur: 'sarf', kod: 'takim' }], sektorler: [], faaliyetTurleri: ['uretim'] } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual([g.govde.firma.ad, g.govde.firma.surum], [f.ad, f.surum + 1]);
    const s = (await oku('okuyan', f.id)).govde;
    assert.deepEqual([s.kategoriler.map((k) => k.kod), s.sektorler, s.faaliyetTurleri], [['takim'], [], ['uretim']]);
    const dokunmaz = await guncelle({ surum: f.surum + 1, telefon: '111' });
    assert.equal(dokunmaz.durum, 200);
    assert.deepEqual((await oku('okuyan', f.id)).govde.kategoriler.map((k) => k.kod), ['takim'], 'gönderilmezse kayıtlı sınıflandırma kalır');
  });

  test('T20 disari: satın almaya yalnız tür|kod verir, boş listede boş döner', async () => {
    const f = await firmaKur();
    await kaydet('yazan', f.id, { kategoriler: [{ tur: 'hizmet', kod: 'isil', aciklama: 'gizli not' }], sektorler: [], surum: f.surum });
    const m = await vt().tx((db) => firmaKategoriAnahtarlari(db, [f.id]));
    assert.deepEqual([...m.entries()], [[f.id, ['hizmet|isil']]]);
    assert.equal((await vt().tx((db) => firmaKategoriAnahtarlari(db, []))).size, 0);
  });
});
