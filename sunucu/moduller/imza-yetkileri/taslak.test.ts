import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { ImzaIsEkleCevabi, ImzaIsiGovdesi, ImzaRevizyonlariCevabi, ImzaRevizyonu, ImzaTaslakCevabi, ImzaYetkileriCevabi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4674 D3: taslak uçları. Tutarlar ve adlar uydurmadır (ORN-).
describe('imza yetkileri taslağı (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = { id: 0, cerez: '' };
  let kalite = { id: 0, cerez: '' };
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const sayi = async (sql: string, degerler: unknown[] = []): Promise<number> => Number((await vt().tek<{ n: string }>(sql, degerler))?.n);

  async function kisiAc(kullaniciAdi: string, rolKodu: string): Promise<{ id: number; cerez: string }> {
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== 'yonetici') {
        const rol = async (kod: string): Promise<number> => (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
        await rolAta(db, yonetici.id, yeni, await rol(rolKodu));
        await rolAl(db, yonetici.id, yeni, await rol('yonetici'));
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' };
  }

  const yaz = (yol: string, govde?: unknown, kim = yonetici, kimlik: string = randomUUID()) => app.inject({
    method: 'POST', url: `/api/imza-yetkileri${yol}`, headers: { cookie: kim.cerez, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, ...(govde === undefined ? {} : { payload: govde as object }),
  });
  const oku = async (kim = yonetici): Promise<ImzaYetkileriCevabi> => {
    const c = await app.inject({ method: 'GET', url: '/api/imza-yetkileri', headers: { cookie: kim.cerez } });
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as ImzaYetkileriCevabi;
  };
  const taslak = async (): Promise<ImzaRevizyonu> => {
    const t = (await oku()).duzenleme?.taslak;
    if (!t) throw new Error('taslak yok');
    return t;
  };
  const anahtar = (t: ImzaRevizyonu) => ({ taslakId: t.id, surum: t.surum });
  const tamam = (c: { statusCode: number; body: string; json: () => unknown }): ImzaTaslakCevabi => { assert.equal(c.statusCode, 200, c.body); return c.json() as ImzaTaslakCevabi; };
  const red = (c: { statusCode: number; body: string }, kod: number, ileti?: RegExp) => { assert.equal(c.statusCode, kod, c.body); if (ileti) assert.match(c.body, ileti); };

  const hucre = (rol: ImzaIsiGovdesi['hucreler'][number]['rol'], ustSinir: string | null = null): ImzaIsiGovdesi['hucreler'][number] => ({
    rol, eylem: 'onaylar', ustSinir, vekil: null, vekilSiniri: null, metin: null, altMetin: null, birlikte: false,
  });
  const is = (ad: string, ek: Partial<ImzaIsiGovdesi> = {}): ImzaIsiGovdesi => ({
    bolum: 'ORN bölüm', ad, aciklama: null, gorus: null, aramaSozcukleri: null, olcu: 'tl', tur: 'standart', ciftImzaEsigi: null,
    hucreler: [hucre('birim-muduru', '700.50'), hucre('genel-mudur')], ...ek,
  });
  const yalin = (r: ImzaRevizyonu) => r.isler.map(({ id: _id, oncekiIsId: _o, ...i }) => i);
  const yayimGovdesi = (t: ImzaRevizyonu, karar: string | null = null) => ({ ...anahtar(t), kurulKararNo: karar, yururluk: karar === null ? null : '2026-01-01', degisiklikNotu: 'ORN değişti' });

  before(async () => {
    ortam = await testVeritabaniKur('imzataslak');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonetici = await kisiAc('taslak-yonetici', 'yonetici');
    kalite = await kisiAc('taslak-kalite', 'kalite');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('T20: hiç yayın yokken taslak limitsiz şablonla ve revizyon 0 ile açılır; ikinci taslak 409; limitler yazılmadan yayımlanmaz', async () => {
    tamam(await yaz('/taslak'));
    red(await yaz('/taslak'), 409, /Zaten bir taslak var/);
    const t = await taslak();
    assert.deepEqual([t.no, t.isler.length, t.belgeNo, t.kurallar], [0, 46, null, []]);
    assert.ok(t.isler.every((i) => i.ciftImzaEsigi === null && i.oncekiIsId === null && i.hucreler.every((h) => h.ustSinir === null && h.vekilSiniri === null)));
    red(await yaz('/taslak/yayimla', yayimGovdesi(t, 'ORN-KRR-1')), 409, /iş tamamlanmadı: .* iş daha/);
    assert.equal((await taslak()).surum, t.surum);
    tamam(await yaz('/taslak/birak', anahtar(t)));
    assert.deepEqual(await oku(), { yururlukte: null, duzenleme: { taslak: null, bekleyen: null } });
  });

  test('T19: rol yönetme işlemi olmayan her yazma ucunda 403 alır, taslağın varlığı cevaptan okunmaz; oturumsuz 401', async () => {
    const uclar: [string, unknown][] = [
      ['/taslak', undefined], ['/taslak/isler', {}], ['/taslak/isler/1/guncelle', {}], ['/taslak/isler/1/sil', {}], ['/taslak/belge', {}], ['/taslak/birak', {}], ['/taslak/yayimla', {}],
    ];
    const once = await Promise.all(uclar.map(async ([yol, g]) => (await yaz(yol, g, kalite)).json() as { kod: string; mesaj: string }));
    tamam(await yaz('/taslak'));
    const sonra = await Promise.all(uclar.map(async ([yol, g]) => (await yaz(yol, g, kalite)).json() as { kod: string; mesaj: string }));
    assert.deepEqual(once.map((c) => c.kod), uclar.map(() => 'YETKI_YOK'));
    assert.deepEqual(sonra.map((c) => [c.kod, c.mesaj]), once.map((c) => [c.kod, c.mesaj]));
    assert.deepEqual(await oku(kalite), { yururlukte: null });
    for (const [yol, g] of uclar) assert.equal((await yaz(yol, g, { id: 0, cerez: '' })).statusCode, 401, yol);
    tamam(await yaz('/taslak/birak', anahtar(await taslak())));
  });

  test('T21: iş eklenir, değişir, silinir; hücre reddinde iş satırı da kalmaz; eski sürüm ve aynı ad 409, olmayan iş 404', async () => {
    tamam(await yaz('/taslak'));
    const ilk = await taslak();
    const eklenen = tamam(await yaz('/taslak/isler', { ...anahtar(ilk), is: is('ORN iş') })) as ImzaIsEkleCevabi;
    assert.equal(eklenen.surum, ilk.surum + 1);
    assert.equal((await taslak()).isler.find((i) => i.id === eklenen.isId)?.ad, 'ORN iş');
    red(await yaz('/taslak/isler', { ...anahtar(ilk), is: is('ORN eski sürüm') }), 409, /eski-surum/);
    let t = await taslak();
    red(await yaz('/taslak/isler', { ...anahtar(t), is: is(' orn İŞ ') }), 409, /aynı adlı iş var/);
    // Denetimin görmediği hücre kısıtı veritabanında düşer: iş satırı da geri alınır.
    red(await yaz('/taslak/isler', { ...anahtar(t), is: is('ORN yarım', { hucreler: [{ ...hucre('birim-muduru', '5'), birlikte: true }, hucre('genel-mudur')] }) }), 422);
    assert.deepEqual((await taslak()).isler.map((i) => i.ad).filter((a) => a.startsWith('ORN')), ['ORN iş']);
    assert.equal((await taslak()).surum, t.surum);

    const id = t.isler.find((i) => i.ad === 'ORN iş')!.id;
    tamam(await yaz(`/taslak/isler/${String(id)}/guncelle`, { ...anahtar(t), is: is('ORN iş 2', { ciftImzaEsigi: '900', hucreler: [hucre('genel-mudur')] }) }));
    t = await taslak();
    const degisen = t.isler.find((i) => i.id === id)!;
    assert.deepEqual([degisen.ad, degisen.ciftImzaEsigi, degisen.hucreler.map((h) => h.rol)], ['ORN iş 2', '900.00', ['genel-mudur']]);
    red(await yaz('/taslak/isler/2147483647/guncelle', { ...anahtar(t), is: is('ORN yok') }), 404);
    red(await yaz('/taslak/isler/2147483647/sil', anahtar(t)), 404);
    tamam(await yaz(`/taslak/isler/${String(id)}/sil`, anahtar(t)));
    assert.equal(await sayi('SELECT count(*) AS n FROM imza_yetkisi_hucresi WHERE is_id = $1', [id]), 0);
    tamam(await yaz('/taslak/birak', anahtar(await taslak())));
    red(await yaz('/taslak/birak', anahtar(t)), 404, /Taslak bulunamadı/);
  });

  test('T22: kural bozan iş sunucuda reddedilir, uyarılı iş kaydedilir; ikiden çok ondalık, sıfır ve eksi tutar şemadan geçmez', async () => {
    tamam(await yaz('/taslak'));
    const t = await taslak();
    const ekle = (i: ImzaIsiGovdesi) => yaz('/taslak/isler', { ...anahtar(t), is: i });
    red(await ekle(is('ORN azalan', { hucreler: [hucre('birim-muduru', '700'), hucre('genel-mudur-yardimcisi', '600'), hucre('genel-mudur')] })), 422, /büyük olmalı/);
    red(await ekle(is('ORN sınırlı üst', { hucreler: [hucre('genel-mudur', '700')] })), 422, /limiti boş olmalı/);
    red(await ekle(is('ORN onaysız', { hucreler: [] })), 422, /En az bir rol/);
    for (const sinir of ['1.234', '0', '0.00', '-5', '1e3']) red(await ekle(is('ORN tutar', { hucreler: [hucre('birim-muduru', sinir), hucre('genel-mudur')] })), 400);
    red(await ekle(is('ORN çift rol', { hucreler: [hucre('genel-mudur'), hucre('genel-mudur')] })), 400);
    assert.equal((await taslak()).surum, t.surum);
    tamam(await ekle(is('ORN uyarılı', { hucreler: [hucre('birim-sefi', '500'), { ...hucre('birim-muduru', '1000'), vekil: 'birim-sefi' }, hucre('genel-mudur')] })));
    tamam(await yaz('/taslak/birak', anahtar(await taslak())));
  });

  // Şablon işleri çıkarılır, yerine tam bir iş yazılır.
  async function doluTaslak(ad: string): Promise<ImzaRevizyonu> {
    tamam(await yaz('/taslak'));
    const t = await taslak();
    await vt().sorgu('DELETE FROM imza_yetkisi_isi WHERE revizyon_id = $1', [t.id]);
    tamam(await yaz('/taslak/isler', { ...anahtar(t), is: is(ad, { ciftImzaEsigi: '900.25' }) }));
    tamam(await yaz('/taslak/belge', { ...anahtar(await taslak()), belgeNo: ' ORN-BLG-9 ', belgeAdi: '', belgeSahibi: null, kurallar: ['ORN kural bir', 'ORN kural iki'] }));
    return taslak();
  }

  test('T23: yayımla bozuk taslağı reddeder, karar no yürürlük ister; aynı istek kimliğiyle iki kez tek revizyon ve tek denetim satırı', async () => {
    let t = await doluTaslak('ORN yayımlanan');
    assert.deepEqual([t.belgeNo, t.belgeAdi, t.kurallar], ['ORN-BLG-9', null, ['ORN kural bir', 'ORN kural iki']]);
    // İstemci denetimini atlayan bozuk satır.
    const bozuk = (await vt().tek<{ id: number }>(`INSERT INTO imza_yetkisi_isi (revizyon_id, sira, bolum, ad, olcu) VALUES ($1, 9, 'ORN bölüm', 'ORN bozuk', 'tl') RETURNING id`, [t.id]))!.id;
    red(await yaz('/taslak/yayimla', yayimGovdesi(t)), 409, /1 iş tamamlanmadı: ORN bozuk\./);
    await vt().sorgu('DELETE FROM imza_yetkisi_isi WHERE id = $1', [bozuk]);
    red(await yaz('/taslak/yayimla', { ...yayimGovdesi(t), kurulKararNo: 'ORN-KRR-1' }), 400, /yürürlük tarihi/);
    red(await yaz('/taslak/yayimla', { ...yayimGovdesi(t), degisiklikNotu: ' ' }), 400);
    red(await yaz('/taslak/yayimla', { ...yayimGovdesi(t), surum: t.surum - 1 }), 409, /eski-surum/);

    t = await taslak();
    const kimlik = randomUUID();
    const satir = () => sayi(`SELECT count(*) AS n FROM denetim_kaydi WHERE yol LIKE '%/imza-yetkileri/taslak/yayimla' AND kisi_id = $1`, [yonetici.id]);
    const onceki = await satir();
    const iki = [tamam(await yaz('/taslak/yayimla', yayimGovdesi(t, 'ORN-KRR-1'), yonetici, kimlik)), tamam(await yaz('/taslak/yayimla', yayimGovdesi(t, 'ORN-KRR-1'), yonetici, kimlik))];
    assert.deepEqual(iki[0], iki[1]);
    assert.equal(await satir(), onceki + 1);
    assert.equal(await sayi('SELECT count(*) AS n FROM imza_yetkisi_revizyonu'), 1);
    const herkes = (await oku(kalite)).yururlukte!;
    assert.deepEqual([herkes.id, herkes.kurulKararNo, herkes.yururluk, herkes.degisiklikNotu, herkes.isler[0]?.ciftImzaEsigi], [t.id, 'ORN-KRR-1', '2026-01-01', 'ORN değişti', '900.25']);
    red(await yaz('/taslak/isler', { ...anahtar(herkes), is: is('ORN sonradan') }), 404);
  });

  test('T20 ve T24: yeni taslak yayındakini yeni kimliklerle birebir kopyalar; bırakınca yayındaki aynen kalır; değişikliksiz ve kararsız yayımlanmaz', async () => {
    const yayin = (await oku()).yururlukte!;
    tamam(await yaz('/taslak'));
    const t = await taslak();
    assert.deepEqual([t.no, t.belgeNo, t.kurallar, t.kurulKararNo, t.yururluk], [yayin.no + 1, yayin.belgeNo, yayin.kurallar, null, null]);
    assert.deepEqual(yalin(t), yalin(yayin));
    assert.deepEqual(t.isler.map((i) => i.oncekiIsId), yayin.isler.map((i) => i.id));
    assert.ok(t.isler.every((i) => !yayin.isler.some((y) => y.id === i.id)));
    red(await yaz('/taslak/yayimla', yayimGovdesi(t)), 409, /değişiklik yok/);
    // Yayındaki işin kimliği taslak ucundan yazılamaz ve silinemez.
    for (const [yol, ek] of [['guncelle', { is: is('ORN x') }], ['sil', {}]] as const) red(await yaz(`/taslak/isler/${String(yayin.isler[0]!.id)}/${yol}`, { ...anahtar(await taslak()), ...ek }), 404);
    // Silmesi geri alınan iş yayındaki karşılığını korur; başka kaynak ya da ikinci kopya karşılık almaz.
    const { oncekiIsId, id, ...ilk } = t.isler[0]!;
    tamam(await yaz(`/taslak/isler/${String(id)}/sil`, anahtar(await taslak())));
    for (const ek of [{ ad: ilk.ad, oncekiIsId }, { ad: 'ORN ikinci', oncekiIsId }, { ad: 'ORN yok', oncekiIsId: 2147483647 }]) {
      tamam(await yaz('/taslak/isler', { ...anahtar(await taslak()), is: { ...ilk, ad: ek.ad }, oncekiIsId: ek.oncekiIsId }));
    }
    assert.deepEqual((await taslak()).isler.map((i) => i.oncekiIsId), [oncekiIsId, null, null]);
    for (const i of (await taslak()).isler.slice(1)) tamam(await yaz(`/taslak/isler/${String(i.id)}/sil`, anahtar(await taslak())));
    const kalan = await taslak();
    tamam(await yaz(`/taslak/isler/${String(kalan.isler[0]!.id)}/sil`, anahtar(kalan)));
    red(await yaz('/taslak/yayimla', yayimGovdesi(await taslak())), 409, /iş yok/);
    tamam(await yaz('/taslak/birak', anahtar(await taslak())));
    assert.deepEqual((await oku()).yururlukte, yayin);
  });

  test('T25: yanlış yayın yeni revizyonla düzeltilir, eskisi hücreleriyle durur; karar bekleyen yayın sonraki taslağın kaynağıdır', async () => {
    const eski = (await oku()).yururlukte!;
    tamam(await yaz('/taslak'));
    let t = await taslak();
    tamam(await yaz(`/taslak/isler/${String(t.isler[0]!.id)}/guncelle`, { ...anahtar(t), is: is('ORN düzeltilen') }));
    tamam(await yaz('/taslak/yayimla', yayimGovdesi(await taslak())));
    const bekleyen = (await oku()).duzenleme!.bekleyen!;
    assert.deepEqual([bekleyen.no, bekleyen.isler[0]?.ad], [eski.no + 1, 'ORN düzeltilen']);
    assert.deepEqual((await oku(kalite)).yururlukte, eski);
    tamam(await yaz('/taslak'));
    t = await taslak();
    assert.deepEqual(yalin(t), yalin(bekleyen));
    // Karar no'su gelen revizyon değişiklik olmadan yayımlanır.
    // Farklı istek kimliğiyle aynı anda gelen iki yayımdan biri geçer (K4).
    const ikisi = await Promise.all([1, 2].map(() => yaz('/taslak/yayimla', yayimGovdesi(t, 'ORN-KRR-2'))));
    assert.deepEqual(ikisi.map((c) => c.statusCode).sort(), [200, 404]);
    assert.equal((await oku(kalite)).yururlukte?.isler[0]?.ad, 'ORN düzeltilen');
    const gecmis = (await app.inject({ method: 'GET', url: '/api/imza-yetkileri/revizyonlar', headers: { cookie: yonetici.cerez } })).json() as ImzaRevizyonlariCevabi;
    assert.deepEqual(gecmis.revizyonlar.map((r) => r.no), [2, 1, 0]);
    assert.equal(await sayi('SELECT count(*) AS n FROM imza_yetkisi_hucresi h JOIN imza_yetkisi_isi i ON i.id = h.is_id WHERE i.revizyon_id = $1', [eski.id]), eski.isler[0]!.hucreler.length);
  });
});
