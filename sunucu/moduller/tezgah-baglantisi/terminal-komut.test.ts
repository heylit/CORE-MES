import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { cakisma, UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { MakineSeridiCevabi, TerminalDurumCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { BASKA_MAKINE_PAYI, SAYAC_OKUNMADI, SAYAC_SIFIRLANDI, artislar, durusBasi, sonCevrimSaniye, terminalFarki } from './deneme-kurallar.ts';
import { makineSeridi } from './serit.ts';
import { eslemeYaz, okumaYaz, ornekYaz, sayacDegisimiYaz } from './sorgular.ts';
import { ESLENMEDI, IS_DEGISTI, IS_DURDU, SUREN_IS_YOK, TEZGAH_CALISIYOR, farkOku, hedefDegismedi, terminalHedefi } from './terminal-komut.ts';

// Kart 4289: örnek makine terminali komutları. Gerçek PostgreSQL; makine, cihaz ve emir adları uydurmadır (ORN-). Anlar sabittir
// (2026-04-10); sunucunun "şimdi"si onlardan sonradır, beklenti şimdiye bağlı değildir. Farkı okuyan yardımcı ileri bir an verir (açık kullanım dahil).
const PAROLA = 'dogru-parola-1';
const KOMUTLAR = ['sayim-onayla', 'fire', 'durdur', 'devam', 'bitir'] as const;
const z = (hhmm: string) => `2026-04-10T${hhmm}:00Z`;
const BICIM = { program: 'ORN-P-1-OP10.H', kip: 'AUTOMATIC', dryrun: false, singleblock: false };

describe('Örnek makine terminali farkı (kart 4289, saf)', () => {
  const art = (dk: number, adet: number, ek: { uretim?: boolean; geriGitti?: boolean } = {}) =>
    ({ zaman: Date.parse(z(`08:${String(dk).padStart(2, '0')}`)), adet, uretim: ek.uretim ?? true, program: null, geriGitti: ek.geriGitti ?? false, sayilmayan: false, deger: 0 });
  const bas = Date.parse(z('08:00'));
  test('fark başlangıçtan bu yana üretim artışı × çevrimde parça eksi bu makine ve makinesiz sayımlar; başlangıçtan önceki artış sayılmaz', () => {
    const f = terminalFarki({ artislar: [{ ...art(0, 9), zaman: bas - 60_000 }, art(1, 1), art(2, 1), art(3, 1, { uretim: false }), art(4, 1)], baslangic: bas,
      cevrimdeParca: 4, makineId: 7, sayimlar: [{ makineId: 7, adet: 3 }, { makineId: null, adet: 5 }], okumaVar: true });
    assert.deepEqual(f, { fark: 4, tezgah: 12, terminal: 8, neden: null });
    const eksi = terminalFarki({ artislar: [art(1, 1)], baslangic: bas, cevrimdeParca: 1, makineId: 7, sayimlar: [{ makineId: null, adet: 5 }], okumaVar: true });
    assert.equal(eksi.fark, -4);
  });
  test('sayaç sıfırlandıysa, başka makine yazdıysa ya da okuma yoksa fark yok ve nedeni söylenir', () => {
    const g = { baslangic: bas, cevrimdeParca: 1, makineId: 7, okumaVar: true };
    assert.deepEqual(terminalFarki({ ...g, artislar: [art(1, 1), art(2, 0, { geriGitti: true })], sayimlar: [] }).neden, SAYAC_SIFIRLANDI);
    assert.deepEqual(terminalFarki({ ...g, artislar: [art(1, 1)], sayimlar: [{ makineId: 8, adet: 1 }] }).neden, BASKA_MAKINE_PAYI);
    assert.equal(terminalFarki({ ...g, artislar: [art(1, 1)], sayimlar: [{ makineId: 8, adet: 0 }] }).fark, 1, 'sıfırlanmış başka makine payı engel değil');
    assert.deepEqual(terminalFarki({ ...g, artislar: [], sayimlar: [], okumaVar: false }), { fark: null, tezgah: null, terminal: null, neden: SAYAC_OKUNMADI });
    assert.equal(artislar([{ zaman: bas, onceki: null, deger: 5, ...BICIM }], []).length, 0);
  });
  test('duruş başı çalışmayan son dizinin ilk örneğidir; çalışıyorsa ya da örnek yoksa yok', () => {
    const o = (dk: number, durum: string) => ({ zaman: Date.parse(z(`08:${String(dk).padStart(2, '0')}`)), durum });
    assert.equal(durusBasi([o(1, 'bekliyor'), o(2, 'calisiyor'), o(3, 'bekliyor'), o(4, 'alarm')]), Date.parse(z('08:03')));
    assert.equal(durusBasi([o(1, 'bekliyor'), o(2, 'calisiyor')]), null);
    assert.equal(durusBasi([]), null);
  });
  test('4399 son çevrim: son iki üretim artışı arası, son artışın adedine bölünür; deneme artışı atlanır, arada sıfırlama ya da tek artış null', () => {
    assert.equal(sonCevrimSaniye([art(1, 1), art(3, 1)]), 120);
    assert.equal(sonCevrimSaniye([art(1, 1), art(2, 1, { uretim: false }), art(5, 2)]), 120, 'denemeyi atlar, iki çevrim tek okumada');
    assert.equal(sonCevrimSaniye([art(1, 1), art(2, 0, { geriGitti: true }), art(3, 1)]), null);
    assert.equal(sonCevrimSaniye([art(3, 1)]), null);
    assert.equal(sonCevrimSaniye([]), null);
  });
});

describe('Örnek makine terminali komutları (kart 4289, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let yonetici: Kullanici;
  let operator: Kullanici;
  let makineId = 0;
  let istasyonId = 0;
  let emirId = 0;
  let isEmriId = 0;
  let hurdaNedeniId = 0;
  let durusNedeniId = 0;
  const cerez = new Map<string, string>();
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const giris = async (ad: string) => {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez.set(ad, String(c.headers['set-cookie']).split(';')[0] ?? '');
  };
  async function islemliKisi(ad: string, islemler: readonly string[]): Promise<number> {
    const rol = (await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad}`]))!.id;
    for (const islem of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, islem]);
    const yoneticiRolu = (await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu);
      return yeni;
    });
    await giris(ad);
    return id;
  }
  const komut = (kim: string, cihaz: string, k: string, payload?: Record<string, unknown>, kimlik = randomUUID()) => app.inject({
    method: 'POST', url: `/api/tezgah-baglantisi/terminal/${cihaz}/${k}`,
    headers: { cookie: cerez.get(kim) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik }, ...(payload === undefined ? {} : { payload }),
  });
  // 4623 A: makinenin üretim kaynağı geçici olarak SmartES; iş bitince eski hâline döner.
  const smartesKaynagiyla = async <T>(is: () => Promise<T>): Promise<T> => {
    await o().sahip.sorgu("UPDATE makine SET uretim_kaynagi = 'smartes', uretim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [makineId]);
    try {
      return await is();
    } finally {
      await o().sahip.sorgu('UPDATE makine SET uretim_kaynagi = NULL, uretim_kaynagi_gecerlilik = NULL WHERE id = $1', [makineId]);
    }
  };
  const sayimlar = () => o().sahip.sorgu<{ tur: string; adet: number; makineId: number | null }>(
    'SELECT tur, adet, makine_id AS "makineId" FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id', [isEmriId]);
  // Başlat ve bitir uretim_kaydi'nda, duruş ve devam uretim_olayi'nda; sıra anla.
  const olaylar = () => o().sahip.sorgu<{ olay: string; zaman: string }>(
    `SELECT olay, to_char(zaman AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS zaman
       FROM (SELECT olay, zaman FROM uretim_kaydi WHERE is_emri_id = $1 UNION ALL SELECT olay, zaman FROM uretim_olayi WHERE is_emri_id = $1) o
      ORDER BY o.zaman`, [isEmriId]);
  const durumTam = async (cihaz = 'ORN-T01') => {
    const c = await app.inject({ method: 'GET', url: `/api/tezgah-baglantisi/terminal/${cihaz}`, headers: { cookie: cerez.get('yonetici') ?? '' } });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<TerminalDurumCevabi>();
  };
  // D2 alanları (kip ve bekleme 4289 D3 testlerinde).
  const durumu = async (cihaz = 'ORN-T01') => {
    const d = await durumTam(cihaz);
    return { is: d.is, fark: d.fark, tezgah: d.tezgah, terminal: d.terminal, neden: d.neden };
  };
  let sayac = 100;
  const artir = async (hhmm: string, n = 1) => {
    await o().vt.tx(async (db) => {
      for (let k = 0; k < n; k += 1) { await sayacDegisimiYaz(db, 'ORN-T01', new Date(Date.parse(z(hhmm)) + k * 1000), sayac, sayac + 1, BICIM); sayac += 1; }
    });
  };
  const fark = async () => (await o().vt.tx(async (db) => farkOku(db, await terminalHedefi(db, 'ORN-T01'), new Date('2100-01-01T00:00:00Z'))));
  // Doğrudan emir komutunun sonucu (Üretim Terminali'nin yolu); yazı geri alınır.
  const dogrudan = async (is: (db: Parameters<Parameters<TestVeritabani['vt']['tx']>[0]>[0]) => Promise<unknown>): Promise<number> => {
    let durum = 200;
    await o().vt.tx(async (db) => {
      try { await is(db); } catch (e) { if (e instanceof UygulamaHatasi) durum = e.durum; else throw e; }
      throw new Error('geri al');
    }).catch((e: unknown) => { if (!(e instanceof Error && e.message === 'geri al')) throw e; });
    return durum;
  };

  before(async () => {
    ortam = await testVeritabaniKur('tezterm');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    const operatorId = await islemliKisi('operator4289', ['terminal.uret']);
    await islemliKisi('sayfaci4289', ['sayfa.tezgah-baglantisi']);
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    operator = (await ortam.vt.tx((db) => kullaniciYukle(db, operatorId)))!;
    const projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('TZ.TRM', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    const tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('TZT-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-P-', 0) ON CONFLICT (onek) DO NOTHING");
    const urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-p-1', 'mamul', 'ORN-P-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orn-p-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    const revId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('TZTM', 'Deneme Merkezi') RETURNING id");
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('TZTI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    const makine = async (kod: string) => (await ortam!.sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [kod, 'ORN tezgah', istasyonId]))!.id;
    makineId = await makine('ORN-M-1');
    const bos = await makine('ORN-M-2');
    hurdaNedeniId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('TZ-H1', 'Deneme hurdası', 941) RETURNING id"))!.id;
    durusNedeniId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('TZ-D1', 'Deneme duruşu', 'plansiz', 941) RETURNING id"))!.id;
    const adim: IsEmriGirdisi = {
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
      ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    };
    const acilan = await ortam.vt.tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: urunNo, adet: 100, teslim: null, kaynakRotaRevizyonId: revId, projeId, isEmirleri: [adim],
    }));
    emirId = acilan.uretimEmriId;
    isEmriId = acilan.isEmriIdleri[0]!;
    await ortam.vt.tx((db) => emirBaslat(db, yonetici, emirId, [makineId], z('08:00'), isEmriId));
    await ortam.vt.tx(async (db) => {
      await eslemeYaz(db, 'ORN-T01', { makineId, cevrimdeParca: 1, durusEsigiDk: 5 }, yoneticiId);
      await eslemeYaz(db, 'ORN-T02', { makineId: bos, cevrimdeParca: 1, durusEsigiDk: 5 }, yoneticiId);
      await eslemeYaz(db, 'ORN-T03', { makineId: null, cevrimdeParca: 1, durusEsigiDk: 5 }, yoneticiId);
      await sayacDegisimiYaz(db, 'ORN-T01', new Date(z('07:59')), null, sayac, BICIM);
      await ornekYaz(db, 'ORN-T01', new Date(z('08:00')), 'calisiyor', sayac);
    });
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('gövde doğrulanır: sıfır ve eksi fark, nedensiz fire, nedensiz duruş 400', async () => {
    for (const [k, govde] of [
      ['sayim-onayla', { fark: 0 }], ['sayim-onayla', { fark: -3 }], ['sayim-onayla', {}], ['fire', { adet: 1 }], ['fire', { adet: 0, hurdaNedeniId: 1 }], ['fire', { adet: 1, hurdaNedeniId: 0 }], ['fire', { adet: 1_000_001, hurdaNedeniId: 1 }],
      ['durdur', {}], ['durdur', { durusNedeniId: 0 }],
    ] as const) {
      const c = await komut('yonetici', 'ORN-T01', k, govde);
      assert.equal(c.statusCode, 400, `${k} ${JSON.stringify(govde)}: ${c.body}`);
    }
  });

  test('yetki terminal.uret: yalnız sayfa işlemi olan 403 ve yazı yok', async () => {
    for (const k of KOMUTLAR) {
      const c = await komut('sayfaci4289', 'ORN-T01', k, k === 'fire' ? { adet: 1, hurdaNedeniId } : k === 'durdur' ? { durusNedeniId } : k === 'sayim-onayla' ? { fark: 1 } : undefined);
      assert.equal(c.statusCode, 403, `${k}: ${c.body}`);
    }
    assert.deepEqual(await sayimlar(), []);
    // Okuma sayfa işlemiyle de açık (Varsayım 2); yazma yine terminal.uret ister.
    const okuma = await app.inject({ method: 'GET', url: '/api/tezgah-baglantisi/terminal/ORN-T01', headers: { cookie: cerez.get('sayfaci4289') ?? '' } });
    assert.equal(okuma.statusCode, 200, okuma.body);
  });

  test('4399 şerit iskeleti: makine kodu onaylı eşlemeyle tezgâha bağlanır; bilinmeyen makine eşlenmemiş, değerler boş; yetkisiz 403', async () => {
    const serit = async (kim: string, kod: string) => app.inject({ method: 'GET', url: `/api/tezgah-baglantisi/makine-seridi/${encodeURIComponent(kod)}`, headers: { cookie: cerez.get(kim) ?? '' } });
    const bos = { durum: null, program: null, alarm: null, tezgah: null, terminal: null, fark: null, durumSn: null, okunduSn: null, eski: false, sonCevrimSn: null, isEmriId: null, yazilabilir: false, dusulebilir: false, durus: null, smartesEmirsiz: null, smartesBaska: null };
    const esli = await serit('operator4289', 'ORN-M-1');
    assert.equal(esli.statusCode, 200, esli.body);
    assert.deepEqual(esli.json<MakineSeridiCevabi>(), { esli: true, cihazAdi: 'ORN-T01', ...bos });
    assert.deepEqual((await serit('operator4289', 'ORN-YOK')).json<MakineSeridiCevabi>(), { esli: false, cihazAdi: null, ...bos });
    await islemliKisi('hicbiri4399', ['oee.oku']);
    assert.equal((await serit('hicbiri4399', 'ORN-M-1')).statusCode, 403);
  });

  test('eşlenmemiş tezgâh ve süren işi olmayan makine 409 ile nedenini söyler; bilinmeyen tezgâh 404', async () => {
    const eslenmemis = await komut('yonetici', 'ORN-T03', 'devam');
    assert.equal(eslenmemis.statusCode, 409, eslenmemis.body);
    assert.equal(eslenmemis.json<{ mesaj: string }>().mesaj, ESLENMEDI);
    const issiz = await komut('yonetici', 'ORN-T02', 'bitir');
    assert.equal(issiz.statusCode, 409, issiz.body);
    assert.equal(issiz.json<{ mesaj: string }>().mesaj, SUREN_IS_YOK);
    assert.equal((await komut('yonetici', 'ORN-YOK', 'devam')).statusCode, 404);
  });

  test('sayaç okunmadıysa ekranın okuduğu fark yok ve nedeni yazar; onay 409, yazı yok', async () => {
    assert.deepEqual(await durumu(), { is: { emirId, isEmriId, durdu: false }, fark: null, tezgah: null, terminal: null, neden: SAYAC_OKUNMADI });
    assert.deepEqual(await durumu('ORN-T03'), { is: null, fark: null, tezgah: null, terminal: null, neden: ESLENMEDI });
    const c = await komut('yonetici', 'ORN-T01', 'sayim-onayla', { fark: 1 });
    assert.equal(c.statusCode, 409, c.body);
    assert.match(c.body, /fark/i);
    assert.deepEqual(await sayimlar(), []);
  });

  test('duruş: tezgâh çalışıyorsa 409; duruyorsa duruş başı (sunucunun okuma anı) olayın anı olur; devam durmuş işi sürdürür', async () => {
    const calisiyor = await komut('yonetici', 'ORN-T01', 'durdur', { durusNedeniId });
    assert.equal(calisiyor.statusCode, 409, calisiyor.body);
    assert.equal(calisiyor.json<{ mesaj: string }>().mesaj, TEZGAH_CALISIYOR);
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', new Date(z('08:30')), 'bekliyor', sayac));
    const c = await komut('yonetici', 'ORN-T01', 'durdur', { durusNedeniId });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual((await olaylar()).at(-1), { olay: 'durdur', zaman: z('08:30') });
    assert.deepEqual(await durumu(), { is: { emirId, isEmriId, durdu: true }, fark: null, tezgah: null, terminal: null, neden: IS_DURDU });
    const fire = await komut('yonetici', 'ORN-T01', 'fire', { adet: 1, hurdaNedeniId });
    assert.equal(fire.json<{ mesaj: string }>().mesaj, IS_DURDU);
    const d = await komut('yonetici', 'ORN-T01', 'devam');
    assert.equal(d.statusCode, 200, d.body);
    assert.equal((await olaylar()).at(-1)?.olay, 'devam');
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', new Date(z('08:35')), 'calisiyor', sayac));
  });

  test('istemcinin farkı eskiyse 409 "fark değişti", yazı yok; doğru fark sağlam yazılır, kadran farkı 0, iz kaynak ve sayaçla', async () => {
    await artir('08:01', 5);
    assert.deepEqual(await durumu(), { is: { emirId, isEmriId, durdu: false }, fark: 5, tezgah: 5, terminal: 0, neden: null });
    const eski = await komut('yonetici', 'ORN-T01', 'sayim-onayla', { fark: 7 });
    assert.equal(eski.statusCode, 409, eski.body);
    assert.match(eski.body, /Fark değişti, yeniden bakın \(tezgâh 5, terminal 0\)/);
    assert.deepEqual(await sayimlar(), []);
    const c = await komut('yonetici', 'ORN-T01', 'sayim-onayla', { fark: 5 });
    assert.equal(c.statusCode, 200, c.body);
    // İlk parça kuralı Üretim Terminali'ndeki gibi: ilk sayım karar bekler.
    assert.deepEqual(await sayimlar(), [{ tur: 'karar_bekliyor', adet: 5, makineId }]);
    assert.equal((await fark()).fark, 0);
    const iz = await o().sahip.tek<{ ek: unknown }>(
      "SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = '/tezgah-baglantisi/terminal/:cihazAdi/sayim-onayla' ORDER BY id DESC LIMIT 1");
    assert.deepEqual(iz?.ek, [{ kaynak: 'tezgah-terminali', cihaz: 'ORN-T01', isEmriId, sayac: 105, tezgahAdedi: 5, terminalAdedi: 0, adet: 5 }]);
  });

  test('eş zamanlı iki onaydan biri yazar, öteki 409; makinesiz sayım farktan düşer', async () => {
    await artir('08:10', 2);
    const sonuc = await Promise.all([komut('yonetici', 'ORN-T01', 'sayim-onayla', { fark: 2 }), komut('yonetici', 'ORN-T01', 'sayim-onayla', { fark: 2 })]);
    assert.deepEqual(sonuc.map((c) => c.statusCode).sort(), [200, 409]);
    assert.equal((await sayimlar()).length, 2);
    await artir('08:12', 3);
    await o().sahip.sorgu(
      "INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id, makine_id) VALUES ($1, $2, $3, 'saglam', 1, false, $4::timestamptz, $5, NULL)",
      [emirId, yoneticiId, istasyonId, z('08:13'), isEmriId]);
    // Adımın bu makinedeki başlangıcından (08:00) önce yazılmış sayım farktan düşmez (satır 5).
    await o().sahip.sorgu(
      "INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id, makine_id) VALUES ($1, $2, $3, 'saglam', 4, false, $4::timestamptz, $5, $6)",
      [emirId, yoneticiId, istasyonId, z('07:30'), isEmriId, makineId]);
    assert.equal((await fark()).fark, 2, 'tezgâh 3 artış, elle 1 yazıldı; 07:30 sayımı sayılmaz');
    const c = await komut('yonetici', 'ORN-T01', 'sayim-onayla', { fark: 2 });
    assert.equal(c.statusCode, 200, c.body);
  });

  test('fire hurda olarak nedeniyle ve makinesiyle yazılır; aynı istek kimliği ikinci kez yazmaz', async () => {
    const kimlik = randomUUID();
    const ilk = await komut('yonetici', 'ORN-T01', 'fire', { adet: 2, hurdaNedeniId }, kimlik);
    assert.equal(ilk.statusCode, 200, ilk.body);
    const tekrar = await komut('yonetici', 'ORN-T01', 'fire', { adet: 2, hurdaNedeniId }, kimlik);
    assert.equal(tekrar.statusCode, 200, tekrar.body);
    const hurda = (await sayimlar()).filter((s) => s.tur === 'hurda');
    assert.deepEqual(hurda, [{ tur: 'hurda', adet: 2, makineId }]);
  });

  test('Üretim Terminali ile aynı kurallar: operatörün sonucu doğrudan emir komutununkiyle aynı', async () => {
    const beklenen = await dogrudan((db) => emirSayim(db, operator, emirId, { tur: 'hurda', adet: 1, hurdaNedeniId, makineId }, { isEmriId }));
    const once = (await sayimlar()).length;
    const c = await komut('operator4289', 'ORN-T01', 'fire', { adet: 1, hurdaNedeniId });
    assert.equal(c.statusCode, beklenen, c.body);
    assert.equal((await sayimlar()).length, once + (beklenen === 200 ? 1 : 0));
  });

  test('duruş başı son olaydan önceyse duruş şimdiki anla yazılır', async () => {
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', new Date(z('08:40')), 'alarm', sayac));
    const d = await komut('yonetici', 'ORN-T01', 'durdur', { durusNedeniId });
    assert.equal(d.statusCode, 200, d.body);
    const son = (await olaylar()).at(-1)!;
    assert.equal(son.olay, 'durdur');
    assert.ok(son.zaman > z('08:40'), `an duruş başı değil şimdi: ${son.zaman}`);
    assert.equal((await komut('yonetici', 'ORN-T01', 'devam')).statusCode, 200);
  });

  test('hedef okunduktan sonra makinedeki iş değiştiyse 409, yazı yok', async () => {
    const once = (await sayimlar()).length;
    await assert.rejects(o().vt.tx(async (db) => farkOku(db, { ...(await terminalHedefi(db, 'ORN-T01')), isEmriId: isEmriId + 1000 }, new Date('2100-01-01T00:00:00Z'))),
      (e: unknown) => e instanceof UygulamaHatasi && e.message === IS_DEGISTI);
    assert.equal((await sayimlar()).length, once);
  });

  test('yazıdan sonra makinedeki açık iş başka adımsa 409; duruştan sonra açık iş yoksa geçer, başka iş açıldıysa 409', async () => {
    await o().vt.tx(async (db) => {
      const h = await terminalHedefi(db, 'ORN-T01');
      await hedefDegismedi(db, h, false);
      for (const [baska, kapanabilir] of [[{ ...h, isEmriId: h.isEmriId + 1000 }, false], [{ ...h, isEmriId: h.isEmriId + 1000 }, true], [{ ...h, emirId: h.emirId + 1000 }, false]] as const) {
        await assert.rejects(hedefDegismedi(db, baska, kapanabilir), (e: unknown) => e instanceof UygulamaHatasi && e.message === IS_DEGISTI);
      }
      await assert.rejects(hedefDegismedi(db, { ...h, makineId: h.makineId + 1000 }, false), (e: unknown) => e instanceof UygulamaHatasi && e.message === IS_DEGISTI);
      await hedefDegismedi(db, { ...h, makineId: h.makineId + 1000 }, true);
    });
  });

  // 4623 B4b: SmartES'te çalışan ama CORE'da emri olmayan iş şeritte; tezgâh eşlemesi olmayan makinede de (şerit yalnız bu satırı çizer).
  test('4623 B4b şerit: SmartES\'te CORE\'da emri olmayan iş makinenin şeridinde, eşlemesiz makinede de; eski okuma ve başka makine yok', async () => {
    const an = new Date(z('08:56'));
    const kisi = (await o().sahip.tek<{ id: number }>('SELECT id FROM kisi ORDER BY id LIMIT 1'))!.id;
    const esle = async (id: number, kod: string) => o().sahip.sorgu(
      "INSERT INTO smartes_esleme (tur, tmi_id, smartes_kod, guncelleyen_kisi_id) VALUES ('makine', $1, $2, $3)", [id, kod, kisi]);
    await esle(makineId, 'ORN-SM-M1');
    const bosId = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', ['ORN-M-B4B', 'ORN tezgah', istasyonId]))!.id;
    await esle(bosId, 'ORN-SM-M2');
    const satir = (id: number, no: string, kod: string, okundu: Date) => o().sahip.sorgu(
      `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, baslangic, ham, ilk_okuma, son_okuma) VALUES ($1, $2, $3, $4, '{}', $4, $4)`,
      [id, no, kod, okundu]);
    try {
      await satir(462701, 'ORN-YOK-1', 'ORN-SM-M1', an);
      await satir(462702, 'ORN-YOK-2', 'ORN-SM-M2', new Date(an.getTime() - 6 * 60_000));
      const s = await o().vt.tx((db) => makineSeridi(db, 'ORN-M-1', new Date(an.getTime() + 5000)));
      assert.deepEqual(s.smartesEmirsiz, { isEmriNo: 'ORN-YOK-1', baslangic: an.toISOString() });
      assert.deepEqual(s.smartesBaska, { isEmriNo: 'ORN-YOK-1', emirNo: null, opNo: null }, '4851: makinede terminal işi çalışıyor');
      const b = await o().vt.tx((db) => makineSeridi(db, 'ORN-M-B4B', new Date(an.getTime() + 5000)));
      assert.equal(b.esli, false);
      assert.equal(b.smartesEmirsiz, null, '5 dakikadan eski okuma sorulmaz');
      await o().sahip.sorgu('UPDATE smartes_is_emri_durumu SET son_okuma = $2 WHERE smartes_id = $1', [462702, an]);
      assert.equal((await o().vt.tx((db) => makineSeridi(db, 'ORN-M-B4B', new Date(an.getTime() + 5000)))).smartesEmirsiz?.isEmriNo, 'ORN-YOK-2', 'eşlemesiz makinede de');
      assert.equal(b.smartesBaska, null, '4851: iş olmayan makinede uyarı yok');
    } finally {
      await o().sahip.sorgu('DELETE FROM smartes_is_emri_durumu WHERE smartes_id IN (462701, 462702)');
      await o().sahip.sorgu("DELETE FROM smartes_esleme WHERE tur = 'makine' AND smartes_kod IN ('ORN-SM-M1', 'ORN-SM-M2')");
    }
  });

  test('4399 şerit: okuma, durum süresi, eskilik, son çevrim; fark ve terminal örnek terminalinkiyle aynı; uç operatöre açık', async () => {
    await artir('08:50', 4);
    await o().vt.tx(async (db) => {
      await ornekYaz(db, 'ORN-T01', new Date(z('08:55')), 'calisiyor', sayac);
      await okumaYaz(db, 'ORN-T01', { durum: 'calisiyor', calisma: 'ACTIVE', mod: 'AUTOMATIC', program: 'ORN-P-1-OP10.H', sayac, takim: null, isMiliHizi: null, isMiliYuku: null, isMiliSicakligi: null, ilerleme: null, alarm: 'ORN-ILETI 1' }, [], new Date(z('08:56')));
    });
    const d = await durumu();
    assert.ok(d.fark !== null && d.fark > 0, JSON.stringify(d));
    const s = await o().vt.tx((db) => makineSeridi(db, 'ORN-M-1', new Date('2026-04-10T08:56:05Z')));
    assert.deepEqual(s, {
      esli: true, cihazAdi: 'ORN-T01', durum: 'calisiyor', program: 'ORN-P-1-OP10.H', alarm: 'ORN-ILETI 1', tezgah: d.tezgah, terminal: d.terminal, fark: d.fark,
      durumSn: 65, okunduSn: 5, eski: false, okumaUyarisi: false, sonCevrimSn: 1, isEmriId, yazilabilir: true, dusulebilir: false, durus: null, smartesEmirsiz: null, smartesBaska: null,
    });
    const gec = await o().vt.tx((db) => makineSeridi(db, 'ORN-M-1', new Date(z('09:00'))));
    assert.equal(gec.eski, true);
    assert.equal(gec.okunduSn, 240);
    assert.equal(gec.okumaUyarisi, false, '5113: uyarı kapalı gelir');
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.uyari-tezgah-okuma-yok', 'true', min(id) FROM kisi");
    try {
      assert.equal((await o().vt.tx((db) => makineSeridi(db, 'ORN-M-1', new Date(z('09:00'))))).okumaUyarisi, true, 'ayar açılınca kesik okuma söylenir');
      assert.equal((await o().vt.tx((db) => makineSeridi(db, 'ORN-M-1', new Date('2026-04-10T08:56:05Z')))).okumaUyarisi, false, 'okuma varken söylenmez');
    } finally {
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.uyari-tezgah-okuma-yok'");
    }
    // Durum örneği okumayla başka durumu söylüyorsa süre bilinmez (null), uydurulmaz.
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', new Date(z('08:57')), 'bekliyor', sayac));
    assert.equal((await o().vt.tx((db) => makineSeridi(db, 'ORN-M-1', new Date(z('08:58'))))).durumSn, null);
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', new Date(z('08:58')), 'calisiyor', sayac));
    const uc = await app.inject({ method: 'GET', url: '/api/tezgah-baglantisi/makine-seridi/ORN-M-1', headers: { cookie: cerez.get('operator4289') ?? '' } });
    assert.equal(uc.statusCode, 200, uc.body);
    assert.equal(uc.json<MakineSeridiCevabi>().fark, d.fark);
  });

  test('4399 şerit yazılabilirlik ve düşülebilirlik kapısı: kip Kapalı ya da beklemesiz Doğrudan, SmartES makinesi, durmuş iş, sıfır fark ve araya giren iş değişimi yazdırmaz; eksi fark düşülür', async () => {
    const seritAl = (oku?: Parameters<typeof makineSeridi>[3]) => o().vt.tx((db) => makineSeridi(db, 'ORN-M-1', new Date(z('08:59')), oku));
    const kip = (k: string | null) => (k === null
      ? o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'tezgah-baglantisi.sayim-yazimi'")
      : o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('tezgah-baglantisi.sayim-yazimi', $1::jsonb, $2)
          ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(k), yoneticiId]));
    const once = await seritAl();
    assert.ok(once.fark !== null && once.fark > 0 && once.yazilabilir, JSON.stringify(once));
    await kip('kapali');
    assert.equal((await seritAl()).yazilabilir, false, 'Kapalı kip');
    await kip('dogrudan');
    assert.equal((await seritAl()).yazilabilir, false, 'Doğrudan kipte onay beklemeyen makine');
    await kip(null);
    assert.equal((await seritAl()).yazilabilir, true);
    await o().sahip.sorgu(
      `INSERT INTO smartes_makine_durumu (makine_kodu, smartes_makine_id, durum, durum_baslangic, program_no, sayac, spindle_hizi, spindle_yuku, okundu)
       VALUES ('orn-t01', 9499, 'calisiyor', now(), NULL, NULL, NULL, NULL, now())`);
    const okunan = await seritAl();
    const smartes = await smartesKaynagiyla(seritAl);
    await o().sahip.sorgu("DELETE FROM smartes_makine_durumu WHERE makine_kodu = 'orn-t01'");
    assert.equal(okunan.yazilabilir, true, '4623 A: SmartES okuması tek başına kapatmaz');
    assert.deepEqual([smartes.fark, smartes.yazilabilir], [once.fark, false], 'SmartES kaynaklı makine: fark görünür, yazılamaz');
    // Okuma ile fark arasında makinedeki iş değişirse (409) şerit hata vermez: fark yok, okuma görünür; başka hata yukarı gider.
    const degisti = await seritAl(async () => { throw cakisma(IS_DEGISTI); });
    assert.deepEqual([degisti.durum, degisti.fark, degisti.isEmriId, degisti.yazilabilir], ['calisiyor', null, null, false]);
    await assert.rejects(seritAl(async () => { throw new Error('vt koptu'); }), /vt koptu/);
    // Durmuş işte fark yazılmaz.
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', new Date(z('08:59')), 'bekliyor', sayac));
    assert.equal((await komut('yonetici', 'ORN-T01', 'durdur', { durusNedeniId })).statusCode, 200);
    const durdu = await seritAl();
    assert.deepEqual([durdu.isEmriId, durdu.fark, durdu.yazilabilir], [isEmriId, null, false]);
    assert.equal((await komut('yonetici', 'ORN-T01', 'devam')).statusCode, 200);
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', new Date('2026-04-10T08:59:30Z'), 'calisiyor', sayac));
    // Fark yazılınca sıfırdır, yazılamaz.
    const f = (await seritAl()).fark!;
    assert.equal((await komut('yonetici', 'ORN-T01', 'sayim-onayla', { fark: f })).statusCode, 200);
    const sifir = await seritAl();
    assert.deepEqual([sifir.fark, sifir.yazilabilir, sifir.dusulebilir], [0, false, false]);
    // N düş: terminal tezgâhtan fazla saymışsa (eksi fark) düşülebilir; yazılamaz. Kapalı kipte, SmartES makinesinde ve durmuş işte düşülmez.
    await o().vt.tx((db) => emirSayim(db, yonetici, emirId, { tur: 'saglam', adet: 2 }, { isEmriId }));
    const fazla = await seritAl();
    assert.deepEqual([fazla.fark, fazla.yazilabilir, fazla.dusulebilir], [-2, false, true]);
    await kip('dogrudan');
    assert.equal((await seritAl()).dusulebilir, true, 'Doğrudan kipte de düşülür');
    await kip('kapali');
    assert.deepEqual([(await seritAl()).fark, (await seritAl()).dusulebilir], [-2, false], 'Kapalı kip: fark görünür, düşülmez');
    await kip(null);
    await o().sahip.sorgu(
      `INSERT INTO smartes_makine_durumu (makine_kodu, smartes_makine_id, durum, durum_baslangic, program_no, sayac, spindle_hizi, spindle_yuku, okundu)
       VALUES ('orn-t01', 9499, 'calisiyor', now(), NULL, NULL, NULL, NULL, now())`);
    const okunanFazla = await seritAl();
    const smartesFazla = await smartesKaynagiyla(seritAl);
    await o().sahip.sorgu("DELETE FROM smartes_makine_durumu WHERE makine_kodu = 'orn-t01'");
    assert.equal(okunanFazla.dusulebilir, true, '4623 A: SmartES okuması tek başına kapatmaz');
    assert.equal(smartesFazla.dusulebilir, false, 'SmartES kaynaklı makine');
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', new Date('2026-04-10T08:59:40Z'), 'bekliyor', sayac));
    assert.equal((await komut('yonetici', 'ORN-T01', 'durdur', { durusNedeniId })).statusCode, 200);
    assert.equal((await seritAl()).dusulebilir, false, 'durmuş iş');
    assert.equal((await komut('yonetici', 'ORN-T01', 'devam')).statusCode, 200);
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', new Date('2026-04-10T08:59:50Z'), 'calisiyor', sayac));
    await o().vt.tx((db) => emirSayim(db, yonetici, emirId, { tur: 'saglam', adet: -2 }, { isEmriId }));
    assert.deepEqual([(await seritAl()).fark, (await seritAl()).dusulebilir], [0, false], 'düşülünce fark sıfır');
  });

  test('4399 şerit: makinede iş yoksa fark yok ve yazılamaz; okuma yine görünür', async () => {
    const issiz = await o().vt.tx(async (db) => {
      await okumaYaz(db, 'ORN-T02', { durum: 'bekliyor', calisma: 'READY', mod: null, program: null, sayac: null, takim: null, isMiliHizi: null, isMiliYuku: null, isMiliSicakligi: null, ilerleme: null, alarm: null }, [], new Date(z('08:56')));
      return makineSeridi(db, 'ORN-M-2', new Date(z('08:56')));
    });
    assert.equal(issiz.durum, 'bekliyor');
    assert.deepEqual([issiz.fark, issiz.tezgah, issiz.terminal, issiz.isEmriId, issiz.yazilabilir, issiz.dusulebilir, issiz.sonCevrimSn], [null, null, null, null, false, false, null]);
  });

  test('4398 şerit duruşu: tezgâh eşikten uzun durunca süre ve alarm; kısa duruşta, eski okumada, SmartES makinesinde, durmuş işte ve çalışırken yok', async () => {
    const t = (hms: string) => new Date(`2026-04-10T${hms}Z`);
    const okuma = (durum: 'calisiyor' | 'bekliyor' | 'alarm', an: string, alarm: string | null = null) => o().vt.tx((db) => okumaYaz(db, 'ORN-T01', {
      durum, calisma: durum === 'calisiyor' ? 'ACTIVE' : 'READY', mod: 'AUTOMATIC', program: 'ORN-P-1-OP10.H', sayac, takim: null, isMiliHizi: null, isMiliYuku: null, isMiliSicakligi: null, ilerleme: null, alarm,
    }, [], t(an)));
    const seritAl = (an: string) => o().vt.tx((db) => makineSeridi(db, 'ORN-M-1', t(an)));
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', t('09:10:00'), 'calisiyor', sayac));
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', t('09:11:00'), 'bekliyor', sayac));
    await okuma('bekliyor', '09:15:58');
    assert.equal((await seritAl('09:15:59')).durus, null, 'eşik (5 dk) altı');
    await okuma('bekliyor', '09:15:59');
    assert.deepEqual((await seritAl('09:16:00')).durus, { sn: 300, alarmli: false, basladi: '2026-04-10T09:11:00.000Z' });
    await okuma('bekliyor', '09:16:09', 'ORN-ILETI 3');
    assert.deepEqual((await seritAl('09:16:10')).durus, { sn: 310, alarmli: true, basladi: '2026-04-10T09:11:00.000Z' }, 'dururken açık ileti');
    // Duruş içinde alarm: süre aynı duruş başından, alarmlı.
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', t('09:16:30'), 'alarm', sayac));
    await okuma('alarm', '09:17:30');
    assert.deepEqual((await seritAl('09:17:31')).durus, { sn: 391, alarmli: true, basladi: '2026-04-10T09:11:00.000Z' }, 'alarm durumu, iletisiz (Test tur 1)');
    await okuma('alarm', '09:17:59', 'ORN-ILETI 2');
    assert.deepEqual((await seritAl('09:18:00')).durus, { sn: 420, alarmli: true, basladi: '2026-04-10T09:11:00.000Z' });
    assert.equal((await seritAl('09:30:00')).durus, null, 'eski okuma');
    await o().sahip.sorgu(
      `INSERT INTO smartes_makine_durumu (makine_kodu, smartes_makine_id, durum, durum_baslangic, program_no, sayac, spindle_hizi, spindle_yuku, okundu)
       VALUES ('orn-t01', 9499, 'bekliyor', now(), NULL, NULL, NULL, NULL, now())`);
    const okunanDurus = await seritAl('09:18:00');
    const smartes = await smartesKaynagiyla(() => seritAl('09:18:00'));
    await o().sahip.sorgu("DELETE FROM smartes_makine_durumu WHERE makine_kodu = 'orn-t01'");
    assert.notEqual(okunanDurus.durus, null, '4623 A: SmartES okuması tek başına kapatmaz');
    assert.equal(smartes.durus, null, 'SmartES kaynaklı makine (Risk k1)');
    assert.equal((await komut('yonetici', 'ORN-T01', 'durdur', { durusNedeniId })).statusCode, 200);
    // CORE'da durmuş işte süre döner; neden girilmiş mi kararı terminalindir (nedensiz durmuşsa yalnız neden ekler; Risk kod bakışı).
    assert.deepEqual((await seritAl('09:18:00')).durus, { sn: 420, alarmli: true, basladi: '2026-04-10T09:11:00.000Z' }, 'CORE\'da durmuş iş');
    assert.equal((await komut('yonetici', 'ORN-T01', 'devam')).statusCode, 200);
    // Tezgâh yeniden çalışınca soru kalkar.
    await o().vt.tx((db) => ornekYaz(db, 'ORN-T01', t('09:18:30'), 'calisiyor', sayac));
    await okuma('calisiyor', '09:18:59');
    assert.equal((await seritAl('09:19:00')).durus, null, 'çalışıyor');
  });

  test('bitir: ret Üretim Terminali\'ndekiyle aynı döner; karardan sonra adım biter, makinede iş kalmaz, sonraki komut "iş yok" der', async () => {
    const ret = await komut('yonetici', 'ORN-T01', 'bitir');
    assert.equal(ret.statusCode, 409, ret.body);
    assert.match(ret.json<{ mesaj: string }>().mesaj, /ilk parça kararı bekliyor/);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, emirId, 'onay', isEmriId));
    const c = await komut('yonetici', 'ORN-T01', 'bitir');
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((await olaylar()).at(-1)?.olay, 'bitir');
    const sonra = await komut('yonetici', 'ORN-T01', 'fire', { adet: 1, hurdaNedeniId });
    assert.equal(sonra.statusCode, 409, sonra.body);
    assert.equal(sonra.json<{ mesaj: string }>().mesaj, SUREN_IS_YOK);
  });
});
