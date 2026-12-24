import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Proje, ProjeListesiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4612 a, 4613 a: proje siparişsiz açılır, kategorisi zorunludur; kod {YY}-{ONEK}-{SAYAC:3} kalıbından kendiliğinden verilir. Önek
// müşteri projesinde firmanın kısaltması (Müşteri ve Tedarikçiler kartı), öteki kategorilerde kategori kodudur; her önek ayrı sayar.
describe('proje kodu ve kategori (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let yy = '';
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const gonder = (yol: string, govde: unknown, kimlik: string = randomUUID()): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': kimlik } });
  const oku = (yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  async function firmaAc(ad: string, kisaltma?: string): Promise<{ id: number; kisaltma: string; surum: number }> {
    const c = await gonder('/musteri-tedarikci/firmalar/ekle', { ad, tur: 'musteri', ...(kisaltma === undefined ? {} : { kisaltma }) });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<{ firma: { id: number; kisaltma: string; surum: number } }>().firma;
  }
  async function ac(govde: Record<string, unknown>): Promise<Proje> {
    const c = await gonder('/projeler', govde);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<Proje>();
  }

  before(async () => {
    ortam = await testVeritabaniKur('projekodu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'pk-yon', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'pk-yon', parola: PAROLA } });
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    yy = (await vt().tek<{ yy: string }>("SELECT to_char(now() AT TIME ZONE 'Europe/Istanbul', 'YY') AS yy"))?.yy ?? '';
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('firma kısaltması: addan kendiliğinden (Türkçe harf ASCII, ilk 3; doluysa ilk 2 + rakam); elle büyük harfe çevrilir; ayrılmış ve dolu reddedilir', async () => {
    assert.equal((await firmaAc('Çağ Deneme Makina')).kisaltma, 'CAG');
    assert.equal((await firmaAc('Çağrı Deneme')).kisaltma, 'CA2');
    assert.equal((await firmaAc('Deneme Elle', 'ab1')).kisaltma, 'AB1');
    // Kategori kodları ve GEN ayrılmıştır: adı onlarla başlayan firma onları almaz, sonraki adayı alır.
    assert.equal((await firmaAc('Satış Deneme')).kisaltma, 'SA2');
    assert.equal((await firmaAc('Genel Deneme')).kisaltma, 'GE2');
    assert.equal((await firmaAc('Diğer Deneme')).kisaltma, 'DI2');
    for (const kisaltma of ['ARG', 'gen', 'A', 'ABCDEF', 'A-B']) {
      const c = await gonder('/musteri-tedarikci/firmalar/ekle', { ad: `Deneme ${kisaltma}`, tur: 'musteri', kisaltma });
      assert.equal(c.statusCode, 400, `${kisaltma}: ${c.body}`);
    }
    const dolu = await gonder('/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Dolu', tur: 'musteri', kisaltma: 'AB1' });
    assert.deepEqual([dolu.statusCode, dolu.json().mesaj], [409, 'Bu kısaltma başka bir firmada kullanılıyor.']);
  });

  test('PRJ-51 müşteri projesi: önek firmanın kısaltması, sayaç önek başına; gövdedeki kod yok sayılır; kısaltma değişince eski kod kalır', async () => {
    const a = await firmaAc('Deneme Aksu', 'AKS');
    const b = await firmaAc('Deneme Bora', 'BOR');
    const p1 = await ac({ ad: 'İlk iş', kategori: 'PRJ', firmaId: a.id, kod: 'ELLE.1' });
    const p2 = await ac({ ad: 'İkinci iş', kategori: 'PRJ', firmaId: a.id });
    const p3 = await ac({ ad: 'Başka müşteri', kategori: 'PRJ', firmaId: b.id });
    assert.deepEqual([p1.kod, p2.kod, p3.kod], [`${yy}-AKS-001`, `${yy}-AKS-002`, `${yy}-BOR-001`]);
    assert.deepEqual([p1.kategori, p1.firmaId, p1.siparisId], ['PRJ', a.id, null]);
    const kart = (await oku(`/musteri-tedarikci/firmalar/${a.id}`)).json<{ firma: Record<string, unknown> }>().firma;
    const d = await gonder(`/musteri-tedarikci/firmalar/${a.id}/guncelle`, { ...kart, kisaltma: 'AKX' });
    assert.equal(d.statusCode, 200, d.body);
    assert.equal((await oku(`/projeler/${p1.id}`)).json<Proje>().kod, `${yy}-AKS-001`, 'açılmış kod değişmez');
    assert.equal((await ac({ ad: 'Yeni kısaltmayla', kategori: 'PRJ', firmaId: a.id })).kod, `${yy}-AKX-001`);
    const yine = (await oku(`/musteri-tedarikci/firmalar/${a.id}`)).json<{ firma: Record<string, unknown> }>().firma;
    const { kisaltma: _k, ...kisaltmasiz } = yine;
    assert.equal((await gonder(`/musteri-tedarikci/firmalar/${a.id}/guncelle`, kisaltmasiz)).statusCode, 200);
    assert.equal((await oku(`/musteri-tedarikci/firmalar/${a.id}`)).json<{ firma: { kisaltma: string } }>().firma.kisaltma, 'AKX', 'gönderilmeyen kısaltma kalır');
  });

  test('PRJ-51 iç kategori: önek kategori kodu; müşteri kategorisi firmasız ya da tedarikçi firmalı, kategorisiz ve siparişli iç kategori reddedilir', async () => {
    assert.equal((await ac({ ad: 'Prototip', kategori: 'ARG' })).kod, `${yy}-ARG-001`);
    assert.equal((await ac({ ad: 'Prototip 2', kategori: 'ARG' })).kod, `${yy}-ARG-002`);
    const once = await vt().tek('SELECT count(*)::int AS n FROM projeler_proje');
    const firmasiz = await gonder('/projeler', { ad: 'Firmasız', kategori: 'PRJ' });
    assert.deepEqual([firmasiz.statusCode, firmasiz.json().mesaj], [400, 'Müşteri projesinde müşteri ya da sipariş seçin.']);
    const kategorisiz = await gonder('/projeler', { ad: 'Kategorisiz' });
    assert.deepEqual([kategorisiz.statusCode, kategorisiz.json().mesaj], [400, 'Kategori seçin.']);
    assert.equal((await gonder('/projeler', { ad: 'Bilinmeyen', kategori: 'XYZ' })).statusCode, 400);
    const sipli = await gonder('/projeler', { ad: 'Siparişli Ar-Ge', kategori: 'ARG', siparisId: 1 });
    assert.deepEqual([sipli.statusCode, sipli.json().mesaj], [400, 'Siparişli proje Müşteri kategorisindedir.']);
    const ted = (await gonder('/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Tedarik', tur: 'tedarikci' })).json().firma.id as number;
    const tedarikci = await gonder('/projeler', { ad: 'Tedarikçi projesi', kategori: 'PRJ', firmaId: ted });
    assert.deepEqual([tedarikci.statusCode, tedarikci.json().mesaj], [400, 'Müşteri projesinde firma müşteri türünde olmalı.']);
    assert.deepEqual(await vt().tek('SELECT count(*)::int AS n FROM projeler_proje'), once, 'reddedilen açılış kayıt bırakmaz');
  });

  test('PRJ-51 dolu kod atlanır (Logo\'dan ya da elle açılmış aynı kod); kalıp geçersiz kod verirse açılmaz', async () => {
    const f = await firmaAc('Deneme Dolu Kod', 'DLU');
    await vt().sorgu("INSERT INTO projeler_proje (kod, ad, kategori, olusturan_id) VALUES ($1, 'Önceden açılmış', 'PRJ', (SELECT min(id) FROM kisi))", [`${yy}-DLU-001`]);
    assert.equal((await ac({ ad: 'Sonraki', kategori: 'PRJ', firmaId: f.id })).kod, `${yy}-DLU-002`);
    const ayar = (deger: string) => app.inject({
      method: 'POST', url: '/api/ayarlar/projeler.proje-kodu/degistir', payload: { deger }, headers: { cookie: cerez, 'istek-kimligi': randomUUID() },
    });
    assert.equal((await ayar('{YY}/{ONEK}/{SAYAC:3}')).statusCode, 200);
    try {
      const c = await gonder('/projeler', { ad: 'Kalıp bozuk', kategori: 'BLG' });
      assert.deepEqual([c.statusCode, c.json().mesaj], [400, 'Ayarlardaki proje kodu kalıbı geçerli bir kod vermiyor (en çok 24 karakter; harf, rakam, nokta, alt çizgi, tire). Kalıbı Numara kuralları\'ndan düzeltin.']);
    } finally {
      assert.equal((await ayar('{YY}-{ONEK}-{SAYAC:3}')).statusCode, 200);
    }
  });

  test('PRJ-52 yıllık genel proje: sayaç yerine GEN, yılda bir; yalnız tekrar eden iç iş kategorilerinde; sayaç ilerlemez', async () => {
    const gen = await ac({ ad: 'İdari genel', kategori: 'IDR', genel: true });
    assert.equal(gen.kod, `${yy}-IDR-GEN`);
    const ikinci = await gonder('/projeler', { ad: 'İdari genel 2', kategori: 'IDR', genel: true });
    assert.deepEqual([ikinci.statusCode, ikinci.json().mesaj], [409, `Bu yılın genel projesi zaten açık: ${yy}-IDR-GEN. Onu kullanın.`]);
    assert.equal((await ac({ ad: 'İdari tek iş', kategori: 'IDR' })).kod, `${yy}-IDR-001`, 'genel proje sayacı ilerletmez');
    for (const kategori of ['ARG', 'PRJ', 'SAT', 'GAR', 'YAT', 'DIG']) {
      const c = await gonder('/projeler', { ad: 'Genel olamaz', kategori, genel: true, firmaId: null });
      assert.equal(c.statusCode, 400, `${kategori}: ${c.body}`);
    }
  });

  test('liste: kategori süzgeci; arşivdeki proje varsayılan listede yok, arşiv görünümünde var', async () => {
    const g = await ac({ ad: 'Garanti işi', kategori: 'GAR' });
    const y = await ac({ ad: 'Yatırım işi', kategori: 'YAT' });
    await vt().sorgu('UPDATE projeler_proje SET arsiv = true WHERE id = $1', [y.id]);
    const gar = (await oku('/projeler?kategori=GAR')).json<ProjeListesiCevabi>();
    assert.deepEqual(gar.satirlar.map((s) => [s.kod, s.kategori, s.arsiv]), [[g.kod, 'GAR', false]]);
    assert.equal((await oku('/projeler?kategori=YAT')).json<ProjeListesiCevabi>().toplam, 0, 'arşiv varsayılan listede yok');
    assert.deepEqual((await oku('/projeler?kategori=YAT&arsiv=1')).json<ProjeListesiCevabi>().satirlar.map((s) => s.id), [y.id]);
    assert.equal((await oku('/projeler?kategori=XYZ')).statusCode, 400);
  });

  test('PRJ-56 (4974) aynı kaydet isteği iki kez gelince tek proje açılır, ikisi de aynı projeyi alır; yeni istek yeni projedir', async () => {
    const say = async () => (await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM projeler_proje WHERE ad = 'ORN çift basış'"))?.n;
    const kimlik = randomUUID();
    const govde = { ad: 'ORN çift basış', kategori: 'IDR' };
    const [a, b] = await Promise.all([gonder('/projeler', govde, kimlik), gonder('/projeler', govde, kimlik)]);
    assert.deepEqual([a.statusCode, b.statusCode], [200, 200], `${a.body} ${b.body}`);
    assert.equal(a.json<Proje>().kod, b.json<Proje>().kod);
    assert.equal(await say(), 1);
    assert.equal((await gonder('/projeler', govde)).statusCode, 200);
    assert.equal(await say(), 2);
    const duzeltilen = randomUUID();
    assert.equal((await gonder('/projeler', { ...govde, kategori: 'XYZ' }, duzeltilen)).statusCode, 400);
    assert.equal((await gonder('/projeler', govde, duzeltilen)).statusCode, 200, 'reddedilen istek kimliği kilitlemez, düzeltilen form geçer');
    assert.equal(await say(), 3);
  });

  test('kategori ve kısaltma kısıtları veritabanında da durur', async () => {
    await assert.rejects(vt().tx((db) => db.sorgu("UPDATE projeler_proje SET kategori = 'XYZ' WHERE id = (SELECT min(id) FROM projeler_proje)")), /projeler_proje_kategori/);
    await assert.rejects(vt().tx((db) => db.sorgu("UPDATE musteri_tedarikci_firma SET kisaltma = 'IDR' WHERE id = (SELECT min(id) FROM musteri_tedarikci_firma)")),
      /musteri_tedarikci_firma_kisaltma_bicim/);
  });
});
