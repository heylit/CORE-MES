import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { KAPANIS_MADDELERI } from '#paylasilan/finans-motor/kapanis.ts';
import type { donemKilitleriCevabi } from '#paylasilan/sozlesme/finans.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { donemKilitle } from './servis.ts';

// Kişiler uydurmadır. Her test kendi ayını kullanır; aylar geçmiştedir, koşulan günden bağımsızdır.
const PAROLA = 'dogru-parola-1';
const NEDEN = 'Stok sayımı sonraki ay yapılacak';
interface Cevap<T = unknown> { durum: number; govde: T }
type Kilitler = z.infer<typeof donemKilitleriCevabi>;

describe('finans ay kilidi: eksik madde, gerekçe ve sıra (5303, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerez.get(kim) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = kimlik;
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, `${c.durum} ${JSON.stringify(c.govde)}`); return c.govde; };
  const metin = (c: Cevap): string => JSON.stringify(c.govde);
  const kilitle = (donem: string, neden?: string, kim = 'muhasebe', kimlik?: string) => istek(kim, 'POST', '/finans/donem-kilitle', { donem, ...(neden === undefined ? {} : { neden }) }, kimlik);
  const ac = (donem: string, neden = 'Fatura düzeltmesi', kim = 'yonetici') => istek(kim, 'POST', '/finans/donem-ac', { donem, neden });
  const isaretle = (donem: string, madde: string, isaretli = true, kim = 'muhasebe') => istek(kim, 'POST', '/finans/kapanis/isaretle', { donem, madde, isaretli });
  const hepsiniIsaretle = async (donem: string, haric: readonly string[] = []) => { for (const m of KAPANIS_MADDELERI) if (!haric.includes(m)) tamam(await isaretle(donem, m)); };
  const satirlar = (donem: string) => vt().sorgu<{ islem: string; neden: string | null }>('SELECT islem, neden FROM finans_donem_kilidi WHERE donem = $1 ORDER BY id', [donem]);
  // Kilitlemenin denetim izindeki alan: yazma isteğinin defter ekinden okunur.
  const izAlani = async (donem: string, alan: string): Promise<unknown> => {
    const satir = await vt().tek<{ ek: { alan: string; yeni: unknown }[] }>("SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = '/finans/donem-kilitle' AND govde->>'donem' = $1 AND govde ? '_ek' ORDER BY id DESC LIMIT 1", [donem]);
    return satir?.ek.find((x) => x.alan === alan)?.yeni;
  };

  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${kullaniciAdi}`]);
    const yr = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yr) throw new Error('rol');
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, i]);
    await vt().tx(async (db) => { const k = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }); await rolAta(db, yoneticiId, k, rol.id); await rolAl(db, yoneticiId, k, yr.id); });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  // İşlem kilidini tutar, istekleri başlatır, hepsi kilitte beklerken `arada`yı koşar ve bırakır: sıra zamanla değil kilitle ölçülür.
  async function siradayken<T>(istekler: () => Promise<T>[]): Promise<T[]> {
    let bekleyenler: Promise<T>[] = [];
    await vt().tx(async (db) => {
      await islemKilidiAl(db, 'finans-donem-kilidi');
      const pid = (await db.tek<{ p: number }>('SELECT pg_backend_pid() AS p'))!.p;
      bekleyenler = istekler();
      const bekleyen = async () => (await db.tek<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype = 'advisory' AND $1 = ANY(pg_blocking_pids(pid))", [pid]))!.n;
      for (let i = 0; i < 200 && await bekleyen() < bekleyenler.length; i += 1) await new Promise((r) => { setTimeout(r, 20); });
      assert.equal(await bekleyen(), bekleyenler.length, 'istekler kilitte beklemedi');
    });
    return Promise.all(bekleyenler);
  }

  before(async () => {
    ortam = await testVeritabaniKur('finans_kilit_gerekce');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez.set('yonetici', String(c.headers['set-cookie']).split(';')[0] ?? '');
    await girisliKisi('muhasebe', ['sayfa.finans', 'finans.oku', 'finans.yaz']);
    await girisliKisi('okuyan', ['sayfa.finans', 'finans.oku']);
  });
  after(async () => { await ortam?.kaldir(); });

  test('on madde tamamsa gerekçesiz kilitlenir; arada yazılmış gerekçe de saklanır, eksik listesi boştur', async () => {
    await hepsiniIsaretle('2026-01');
    tamam(await kilitle('2026-01'));
    assert.deepEqual(await satirlar('2026-01'), [{ islem: 'kilitle', neden: null }]);
    await hepsiniIsaretle('2026-02');
    tamam(await kilitle('2026-02', NEDEN));
    assert.deepEqual(await satirlar('2026-02'), [{ islem: 'kilitle', neden: NEDEN }]);
    assert.equal(await izAlani('2026-02', 'eksikMaddeler'), '[]');
  });

  test('eksik varken gerekçesiz ya da kısa gerekçeyle kilitlenmez, ileti maddeyi adıyla söyler; gerekçe kırpılır, eksikleri sunucu sayar', async () => {
    const AY = '2026-03';
    await hepsiniIsaretle(AY, ['cari', 'stok']);
    const kimlik = randomUUID();
    const c = await kilitle(AY, undefined, 'muhasebe', kimlik);
    assert.equal(c.durum, 422);
    assert.match(metin(c), /2 kapanış maddesi tamamlanmadı: Cari hesap mutabakatı, Stok sayımı veya kontrolü\./);
    for (const kisa of ['', '   ', ' ab ']) assert.equal((await kilitle(AY, kisa)).durum, 400, JSON.stringify(kisa));
    assert.deepEqual(await satirlar(AY), []);
    // Pencere iki eksik gösterirken üçüncü işaret kalkar: denetim izine sunucunun saydığı üç madde girer.
    tamam(await isaretle(AY, 'kasa', false));
    tamam(await kilitle(AY, `  ${NEDEN}  `, 'muhasebe', kimlik));
    assert.deepEqual(await satirlar(AY), [{ islem: 'kilitle', neden: NEDEN }]);
    assert.equal(await izAlani(AY, 'eksikMaddeler'), '["kasa","cari","stok"]');
    assert.equal(await izAlani(AY, 'kilitlemeNedeni'), NEDEN);
    // Aynı istek yeniden gelirse (bağlantı koptu) ikinci satır yazılmaz.
    tamam(await kilitle(AY, `  ${NEDEN}  `, 'muhasebe', kimlik));
    assert.equal((await satirlar(AY)).length, 1);
  });

  test('kilitli ayda madde değişmez; yönetici açınca değişir, yeniden kilitlemede eksik yeniden sayılır ve eski gerekçe geçmişte kalır', async () => {
    const AY = '2026-04';
    tamam(await kilitle(AY, NEDEN));
    for (const isaretli of [true, false]) {
      const c = await isaretle(AY, 'kasa', isaretli);
      assert.equal(c.durum, 422);
      assert.match(metin(c), /Bu ay kilitli; kapanış maddesi değişmez/);
    }
    assert.equal((await vt().sorgu('SELECT 1 FROM finans_kapanis WHERE donem = $1', [AY])).length, 0);
    tamam(await isaretle('2026-05', 'kasa'));
    tamam(await ac(AY));
    assert.equal((await ac(AY)).durum, 422, 'açık ay açılmaz');
    await hepsiniIsaretle(AY);
    tamam(await kilitle(AY));
    assert.deepEqual(await satirlar(AY), [{ islem: 'kilitle', neden: NEDEN }, { islem: 'ac', neden: 'Fatura düzeltmesi' }, { islem: 'kilitle', neden: null }]);
    const k = tamam(await istek<Kilitler>('okuyan', 'GET', '/finans/donem-kilitleri'));
    assert.match(k.bugun, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(k.kilitliDonemler.includes(AY));
    assert.deepEqual(k.gecmis.filter((g) => g.donem === AY).map((g) => [g.islem, g.kisiAdi]), [['kilitle', 'Deneme muhasebe'], ['ac', 'Deneme Yönetici'], ['kilitle', 'Deneme muhasebe']]);
    // Ekran bandı ilk satırdan okur: en yeni işlem üsttedir.
    assert.deepEqual(k.gecmis.filter((g) => g.donem === AY).map((g) => g.neden), [null, 'Fatura düzeltmesi', NEDEN]);
  });

  test('yetki: okuyan kilitleyemez ve işaretleyemez, muhasebe açamaz; hiçbir satır yazılmaz', async () => {
    const AY = '2026-06';
    assert.equal((await kilitle(AY, NEDEN, 'okuyan')).durum, 403);
    assert.equal((await isaretle(AY, 'kasa', true, 'okuyan')).durum, 403);
    assert.deepEqual(await satirlar(AY), []);
    tamam(await kilitle(AY, NEDEN));
    assert.equal((await ac(AY, 'Düzeltme', 'muhasebe')).durum, 403);
    assert.equal((await satirlar(AY)).length, 1);
  });

  test('sıra: eşzamanlı iki kilitleme ve iki açma tek satır yazar', async () => {
    const AY = '2026-07';
    const k = await siradayken(() => [kilitle(AY, NEDEN), kilitle(AY, 'İkinci kişi')]);
    assert.deepEqual(k.map((x) => x.durum).sort(), [200, 422]);
    assert.match(metin(k.find((x) => x.durum === 422)!), /zaten kilitli/);
    const a = await siradayken(() => [ac(AY), ac(AY, 'İkinci kişi')]);
    assert.deepEqual(a.map((x) => x.durum).sort(), [200, 422]);
    assert.deepEqual((await satirlar(AY)).map((s) => s.islem), ['kilitle', 'ac']);
    // Kilitleme ile açma birlikte: hangisi önce girerse girsin satırlar sırayla değişir, aynı işlem art arda yazılmaz.
    const b = await siradayken(() => [ac(AY), kilitle(AY, NEDEN)]);
    assert.ok(b.some((x) => x.durum === 200));
    const s = (await satirlar(AY)).map((x) => x.islem);
    assert.ok(s.every((x, i) => i === 0 || x !== s[i - 1]), s.join());
  });

  test('sıra: kilitleme ile madde işaretleme aynı anda gelirse ya işaret sayılır ya reddedilir', async () => {
    const AY = '2026-08';
    await hepsiniIsaretle(AY, ['stok']);
    const [k, i] = await siradayken(() => [kilitle(AY, NEDEN), isaretle(AY, 'stok')]);
    assert.equal(k!.durum, 200);
    const isaretli = (await vt().tek<{ i: boolean }>("SELECT isaretli AS i FROM finans_kapanis WHERE donem = $1 AND madde = 'stok'", [AY]))?.i === true;
    assert.equal(isaretli, i!.durum === 200);
    assert.equal(await izAlani(AY, 'eksikMaddeler'), isaretli ? '[]' : '["stok"]', 'denetim izindeki eksik, ayın son hâliyle aynıdır');
  });

  test('ay, tesis gününe göre bitince kilitlenir: 31 aralıkta aralık kilitlenmez, 1 ocakta kilitlenir', async () => {
    const kisi = { id: yoneticiId } as Kullanici;
    const dene = (bugun: string) => vt().tx((db) => donemKilitle(db, kisi, { donem: '2025-12', neden: NEDEN }, bugun, () => {}));
    await assert.rejects(dene('2025-12-31'), /tamamlanmış/);
    assert.deepEqual(await satirlar('2025-12'), []);
    assert.deepEqual(await dene('2026-01-01'), { donem: '2025-12', kilitli: true });
  });
});
