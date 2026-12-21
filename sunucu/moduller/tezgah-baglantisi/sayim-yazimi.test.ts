import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { TerminalDurumCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import type { TezgahBaglantisiDurumCevabi } from '#paylasilan/sozlesme/tezgah-baglantisi.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirSayim, kararliSayimiSonuclandir, SMARTES_URETIMI, TERMINAL_KAYNAK, TEZGAH_SAHIP_BILINMIYOR, TEZGAH_SMARTES_BASLATTI, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { BUYUK_FARK_CEVRIMI, denemeBeklemesiMs, dogrudanKarari, isAcilmadan, SAYAC_SIFIRLANDI, sayimYazimiKipi } from './deneme-kurallar.ts';
import { IS_ACILMADAN_TURU, isAcilmadanTuru, makineUyarilari, yeniIsAcilmadanBellegi } from './is-acilmadan.ts';
import type { Artis } from './deneme-kurallar.ts';
import { DOGRUDAN_YAZIYOR, dogrudanMakineleri, dogrudanTuru, KIP_KAPALI, makineyiYaz } from './sayim-yazimi.ts';
import { eslemeYaz, sayacDegisimiYaz } from './sorgular.ts';
import { farkOku, terminalHedefi } from './terminal-hedef.ts';
import { yenidenDene } from './terminal-komut.ts';
import { makineSeridi } from './serit.ts';

// Kart 4289 D3: Doğrudan kip. Gerçek PostgreSQL; makine, cihaz ve emir adları uydurmadır (ORN-). Anlar sabittir (2026-04-10) ve tura
// "şimdi" olarak verilir; beklenti sunucunun saatine bağlı değildir.
const PAROLA = 'dogru-parola-1';
const z = (hhmmss: string) => new Date(`2026-04-10T${hhmmss.length === 5 ? `${hhmmss}:00` : hhmmss}Z`);
const BICIM = { program: 'ORN-P-1-OP10.H', kip: 'AUTOMATIC', dryrun: false, singleblock: false };

describe('Doğrudan kip kuralları (kart 4289 D3, saf)', () => {
  const art = (dk: number, adet: number, ek: Partial<Artis> = {}): Artis =>
    ({ zaman: z(`08:${String(dk).padStart(2, '0')}`).getTime(), adet, uretim: true, program: null, geriGitti: false, sayilmayan: false, deger: 0, ...ek });
  const fark = (n: number | null) => ({ fark: n, tezgah: null, terminal: null, neden: n === null ? SAYAC_SIFIRLANDI : null });
  test('yazılan yeni artışla farkın küçüğü; artış yok, fark sıfır ya da eksi yazmaz; sıçrama ve geri gidiş bekler', () => {
    assert.deepEqual(dogrudanKarari({ artislar: [art(1, 1), art(2, 2), art(3, 1, { uretim: false })], cevrimdeParca: 2, fark: fark(9) }), { tur: 'yaz', adet: 6, bit: z('08:02').getTime() });
    assert.deepEqual(dogrudanKarari({ artislar: [art(1, 3)], cevrimdeParca: 1, fark: fark(1) }), { tur: 'yaz', adet: 1, bit: z('08:01').getTime() }, 'eksi düzeltme geri eklenmez');
    assert.deepEqual(dogrudanKarari({ artislar: [art(1, 3)], cevrimdeParca: 1, fark: fark(0) }), { tur: 'ilerlet', bit: z('08:01').getTime() });
    assert.deepEqual(dogrudanKarari({ artislar: [art(1, 3, { uretim: false })], cevrimdeParca: 1, fark: fark(5) }), { tur: 'yok' }, 'deneme artışı yazılmaz');
    assert.deepEqual(dogrudanKarari({ artislar: [], cevrimdeParca: 1, fark: fark(5) }), { tur: 'yok' });
    assert.deepEqual(dogrudanKarari({ artislar: [art(1, BUYUK_FARK_CEVRIMI + 1)], cevrimdeParca: 1, fark: fark(99) }), { tur: 'bekle', bekleme: 'buyuk-fark' });
    assert.equal(dogrudanKarari({ artislar: [art(1, BUYUK_FARK_CEVRIMI)], cevrimdeParca: 1, fark: fark(99) }).tur, 'yaz');
    assert.deepEqual(dogrudanKarari({ artislar: [art(1, 0, { geriGitti: true }), art(2, 1)], cevrimdeParca: 1, fark: fark(5) }), { tur: 'bekle', bekleme: 'sayac-sifirlandi' });
    assert.deepEqual(dogrudanKarari({ artislar: [art(1, 1)], cevrimdeParca: 1, fark: fark(null) }), { tur: 'bekle', bekleme: 'sayac-sifirlandi' });
  });
  test('deneme beklemesi 1, 2, 4, 8, en çok 15 dakika; tanınmayan kip Onayla', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 9].map((d) => denemeBeklemesiMs(d) / 60_000), [1, 2, 4, 8, 15, 15]);
    assert.deepEqual(['dogrudan', 'kapali', 'onayla', 'baska', null].map(sayimYazimiKipi), ['dogrudan', 'kapali', 'onayla', 'onayla', 'onayla']);
  });
  // 4289 D4 (plan satırı 46).
  test('iş açılmadan çalışma: çalışıyor + son 5 dk üretim artışı + taze okuma + açık iş yok; başı ilk üretim artışı', () => {
    const simdi = z('08:10').getTime();
    const g = { durum: 'calisiyor', okumaTaze: true, acikIsVar: false, artislar: [art(2, 1), art(7, 1)], simdi };
    assert.deepEqual(isAcilmadan(g), { bas: z('08:02').getTime() });
    assert.equal(isAcilmadan({ ...g, artislar: [art(2, 1), art(7, 1, { uretim: false })] }), null, 'son 5 dk yalnız deneme/Dryrun');
    assert.equal(isAcilmadan({ ...g, artislar: [art(7, 1, { uretim: false })] }), null);
    assert.equal(isAcilmadan({ ...g, acikIsVar: true }), null);
    assert.equal(isAcilmadan({ ...g, okumaTaze: false }), null);
    assert.equal(isAcilmadan({ ...g, durum: 'bekliyor' }), null);
    assert.equal(isAcilmadan({ ...g, artislar: [] }), null);
  });
});

describe('Doğrudan kip yazımı (kart 4289 D3, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let yonetici: Kullanici;
  let tipId = 0;
  let urunNo = 0;
  let revId = 0;
  let projeId = 0;
  let istasyonId = 0;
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
  const ayar = (anahtar: string, deger: unknown) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [anahtar, JSON.stringify(deger), yoneticiId]);
  const kip = (k: 'kapali' | 'onayla' | 'dogrudan') => ayar('tezgah-baglantisi.sayim-yazimi', k);
  const komut = (kim: string, cihaz: string, k: string, payload?: Record<string, unknown>, kimlik = randomUUID()) => app.inject({
    method: 'POST', url: `/api/tezgah-baglantisi/terminal/${cihaz}/${k}`,
    headers: { cookie: cerez.get(kim) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik }, ...(payload === undefined ? {} : { payload }),
  });
  const durum = async (cihaz: string) => {
    const c = await app.inject({ method: 'GET', url: `/api/tezgah-baglantisi/terminal/${cihaz}`, headers: { cookie: cerez.get('yonetici') ?? '' } });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<TerminalDurumCevabi>();
  };

  interface Makine { cihaz: string; makineId: number; emirId: number; isEmriId: number; sayac: number }
  let sira = 0;
  const yeniMakine = async (kod: string) => (await o().sahip.tek<{ id: number }>(
    'INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [kod, 'ORN tezgah', istasyonId]))!.id;
  const emirAc = (adimlar: IsEmriGirdisi[], adet = 100) => o().vt.tx((db) => uretimEmriAc(db, yonetici, {
    malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: revId, projeId, isEmirleri: adimlar,
  }));
  const adim = (makineId: number, s = 1, bagimlilik: IsEmriGirdisi['bagimlilik'] = 'bekleyen'): IsEmriGirdisi => ({
    sira: s, opNo: s * 10, ad: `Adım ${s}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, bagimlilik, devirAdedi: bagimlilik === 'akisli' ? 1 : null, talimatSurumu: null, kontrolListesi: [],
  });
  // Eşlenmiş makine, 08:00'de başlamış tek adımlı emir, 07:59 sayaç tabanı ve taze okuma.
  async function kur(o2: { cevrimdeParca?: number; baslatan?: Kullanici; basla?: string; adet?: number } = {}): Promise<Makine> {
    sira += 1;
    const cihaz = `ORN-D${String(sira).padStart(2, '0')}`;
    const makineId = await yeniMakine(`ORN-MD-${String(sira)}`);
    const acilan = await emirAc([adim(makineId)], o2.adet);
    const m: Makine = { cihaz, makineId, emirId: acilan.uretimEmriId, isEmriId: acilan.isEmriIdleri[0]!, sayac: 100 };
    // Çevrimde parça adımda durur (eşlemedeki yalnız adım değeri yoksa); adım rotadan gelir, test doğrudan yazar.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET cevrimde_parca = $2 WHERE id = $1', [m.isEmriId, o2.cevrimdeParca ?? 1]);
    await o().vt.tx((db) => emirBaslat(db, o2.baslatan ?? yonetici, m.emirId, [makineId], z(o2.basla ?? '08:00').toISOString(), m.isEmriId));
    await o().vt.tx(async (db) => {
      await eslemeYaz(db, cihaz, { makineId, cevrimdeParca: o2.cevrimdeParca ?? 1, durusEsigiDk: 5 }, yoneticiId);
      await sayacDegisimiYaz(db, cihaz, z('07:59'), null, m.sayac, BICIM);
    });
    return m;
  }
  const artir = async (m: Makine, an: string, n = 1, ek: Partial<typeof BICIM> = {}) => {
    await o().vt.tx(async (db) => {
      for (let k = 0; k < n; k += 1) { await sayacDegisimiYaz(db, m.cihaz, new Date(z(an).getTime() + k * 1000), m.sayac, m.sayac + 1, { ...BICIM, ...ek }); m.sayac += 1; }
    });
  };
  // Tur: bütün eşlenmiş makinelerin okuması tura göre tazelenir (okuma eskiliği ayrı testte).
  const tazeTur = async (an: string, haric: readonly Makine[] = []) => {
    const hepsi = await o().sahip.sorgu<{ cihaz: string }>('SELECT cihaz_adi AS cihaz FROM tezgah_makine_esleme WHERE makine_id IS NOT NULL');
    for (const { cihaz } of hepsi) {
      if (haric.some((h) => h.cihaz === cihaz)) continue;
      await o().sahip.sorgu(`INSERT INTO tezgah_okuma (cihaz_adi, durum, ogeler, okundu) VALUES ($1, 'calisiyor', '[]', $2)
        ON CONFLICT (cihaz_adi) DO UPDATE SET okundu = EXCLUDED.okundu`, [cihaz, z(an)]);
    }
    return dogrudanTuru(o().vt, z(an));
  };
  const sayimlar = (m: Makine) => o().sahip.sorgu<{ tur: string; adet: number; makineId: number | null; kisiId: number }>(
    'SELECT tur, adet, makine_id AS "makineId", kisi_id AS "kisiId" FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id', [m.isEmriId]);
  const yazimlar = (m: Makine) => o().sahip.sorgu<{ kaynak: string; adet: number; kisiId: number; sayac: string | null }>(
    'SELECT kaynak, adet, kisi_id AS "kisiId", sayac::text AS sayac FROM tezgah_sayim_yazimi WHERE makine_id = $1 ORDER BY id', [m.makineId]);
  const imlec = async (m: Makine) => o().sahip.tek<{ imlec: Date; bekleme: string | null; hata: string | null; deneme: number; sonraki: Date | null }>(
    'SELECT imlec, bekleme, hata, deneme, sonraki_deneme AS sonraki FROM tezgah_sayim_imleci WHERE makine_id = $1', [m.makineId]);
  const toplam = async (m: Makine) => (await sayimlar(m)).reduce((t, s) => t + s.adet, 0);

  before(async () => {
    ortam = await testVeritabaniKur('tezdogrudan');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await islemliKisi('sayfaci4289d3', ['sayfa.tezgah-baglantisi']);
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('TZ.DRG', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('TZD-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-P-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-p-1', 'mamul', 'ORN-P-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orn-p-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    revId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('TZDM', 'Deneme Merkezi') RETURNING id");
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('TZDI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    await ayar('tezgah-baglantisi.okuma', true);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('ayar yazılmamışsa kip Onayla: tur yazmaz, imleç yok; Kapalı kipte Sayımı onayla 409', async () => {
    const m = await kur();
    await artir(m, '08:01', 2);
    assert.equal(await tazeTur('08:05'), null);
    assert.equal(await imlec(m), null);
    assert.deepEqual(await sayimlar(m), []);
    assert.equal((await durum(m.cihaz)).kip, 'onayla');
    await kip('kapali');
    assert.equal(await tazeTur('08:06'), null);
    const c = await komut('yonetici', m.cihaz, 'sayim-onayla', { fark: 2 });
    assert.equal(c.statusCode, 409, c.body);
    assert.equal(c.json<{ mesaj: string }>().mesaj, KIP_KAPALI);
    assert.deepEqual(await sayimlar(m), []);
    await kip('dogrudan');
    // Okuma kapalıyken yazılmaz (Risk d11).
    await ayar('tezgah-baglantisi.okuma', false);
    assert.equal(await tazeTur('08:07'), null);
    assert.equal(await imlec(m), null);
    await ayar('tezgah-baglantisi.okuma', true);
  });

  test('geçişten önceki artış yazılmaz; sonraki artış × çevrimde parça işi açan adına, ilk parça kararı bekler; iz ve imleç', async () => {
    await kip('onayla');
    await tazeTur('08:00');
    const m = await kur({ cevrimdeParca: 2 });
    await artir(m, '08:02', 4);
    await kip('dogrudan');
    await tazeTur('08:05');
    assert.deepEqual(await sayimlar(m), [], 'geçiş anına kadar birikmiş fark yazılmadı');
    assert.equal((await imlec(m))?.imlec.toISOString(), z('08:05').toISOString());
    await artir(m, '08:06', 3);
    const r = await tazeTur('08:09');
    assert.ok(r !== null && r.yazilan >= 1);
    assert.deepEqual(await sayimlar(m), [{ tur: 'karar_bekliyor', adet: 6, makineId: m.makineId, kisiId: yoneticiId }]);
    assert.deepEqual(await yazimlar(m), [{ kaynak: 'dogrudan', adet: 6, kisiId: yoneticiId, sayac: String(m.sayac) }]);
    assert.equal((await imlec(m))?.imlec.toISOString(), z('08:06:02').toISOString());
    // Aynı artış ikinci turda yeniden yazılmaz.
    await tazeTur('08:10');
    assert.equal(await toplam(m), 6);
    // Fire sonrası tur farkı aşan adet yazmaz. Fark adımın ilk kullanımından sayılır (geçiş öncesi 4 çevrim dahil): tezgâh 14,
    // terminal 6; fire 10 farkı -2 yapar, bir çevrimlik yeni artış (2) farkı sıfıra getirir, yazılmaz, imleç ilerler.
    const hurda = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('TZD-H1', 'Deneme hurdası', 951) RETURNING id"))!.id;
    await o().vt.tx((db) => emirSayim(db, yonetici, m.emirId, { tur: 'hurda', adet: 10, hurdaNedeniId: hurda, makineId: m.makineId }, { isEmriId: m.isEmriId }));
    await artir(m, '08:11');
    await tazeTur('08:12');
    assert.equal(await toplam(m), 16, 'yalnız fire eklendi');
    assert.equal((await imlec(m))?.imlec.toISOString(), z('08:11').toISOString());
    // Eksi düzeltme geri eklenmez: -2 farkı 2 yapar ama yeni artış yokken yazılmaz; sonra yalnız yeni artış (1 çevrim = 2) yazılır.
    await o().vt.tx((db) => emirSayim(db, yonetici, m.emirId, { tur: 'saglam', adet: -2, makineId: m.makineId }, { isEmriId: m.isEmriId }));
    await tazeTur('08:13');
    assert.equal(await toplam(m), 14);
    await artir(m, '08:14');
    await tazeTur('08:15');
    assert.equal(await toplam(m), 16);
    assert.deepEqual((await yazimlar(m)).map((y) => y.adet), [6, 2]);
  });

  test('Doğrudan -> Onayla -> Doğrudan: aradaki artış yazılmaz; imleç Onayla\'da boşalır; sonradan eşlenen makinede birikmiş yazılmaz', async () => {
    await kip('dogrudan');
    const m = await kur();
    await tazeTur('08:20');
    await artir(m, '08:21');
    await tazeTur('08:22');
    assert.equal(await toplam(m), 1);
    await kip('onayla');
    await tazeTur('08:23');
    assert.equal(await imlec(m), null);
    await artir(m, '08:24', 3);
    await kip('dogrudan');
    await tazeTur('08:25');
    await artir(m, '08:26');
    await tazeTur('08:27');
    assert.equal(await toplam(m), 2, 'Onayla aralığındaki 3 yazılmadı');
    // Sonradan eşlenen makine: tur ilk gördüğünde imleç şimdidir.
    const y = await kur({ basla: '08:05' });
    // Adım başlamadan önceki 25 çevrim: pencere imleçten başlasaydı tek turda büyük fark sayılır, yazılmazdı.
    await artir(y, '08:01', 25);
    await artir(y, '08:10', 4);
    await tazeTur('08:28');
    assert.equal(await toplam(y), 0);
    // İmleç başka adımdaysa ve adımdan eskiyse pencere adımın bu makinedeki ilk kullanımıdır.
    await o().sahip.sorgu("UPDATE tezgah_sayim_imleci SET imlec = $2, is_emri_id = NULL WHERE makine_id = $1", [y.makineId, z('07:00')]);
    await tazeTur('08:29');
    assert.equal(await toplam(y), 4, 'adım başından (08:05) sonraki artış; öncesi ve 07:59 tabanı sayılmaz');
    // İzdeki pencere de adım başından açılır (Risk s1): imleçten (07:00) değil.
    const iz = await o().sahip.tek<{ bas: Date }>('SELECT bas FROM tezgah_sayim_yazimi WHERE makine_id = $1', [y.makineId]);
    assert.equal(iz?.bas.toISOString(), new Date(z('08:05').getTime() - 1).toISOString());
  });

  test('eş zamanlı iki yazım tek yazar; aynı pencere ikinci kez eklenemez (kısıt)', async () => {
    await kip('dogrudan');
    const m = await kur();
    await tazeTur('08:30');
    await artir(m, '08:31', 2);
    await tazeTur('08:31:30', [m]);
    await o().sahip.sorgu("UPDATE tezgah_okuma SET okundu = $2 WHERE cihaz_adi = $1", [m.cihaz, z('08:32')]);
    const liste = await o().vt.tx((db) => dogrudanMakineleri(db, z('08:32')));
    const hedef = liste.find((x) => x.makineId === m.makineId)!;
    const sonuclar = await Promise.all([0, 1].map(() => o().vt.tx((db) => makineyiYaz(db, hedef, z('08:32'), true))));
    assert.deepEqual(sonuclar.sort(), ['yazildi', 'yok']);
    assert.equal(await toplam(m), 2);
    const satir = (await o().sahip.tek<Record<string, unknown>>('SELECT * FROM tezgah_sayim_yazimi WHERE makine_id = $1', [m.makineId]))!;
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO tezgah_sayim_yazimi (makine_id, cihaz_adi, is_emri_id, uretim_emri_id, kisi_id, kaynak, bas, bit, tezgah_adedi, terminal_adedi, adet, olusma)
       VALUES ($1, $2, $3, $4, $5, 'dogrudan', $6, $7, 1, 0, 1, now())`,
      [satir['makine_id'], satir['cihaz_adi'], satir['is_emri_id'], satir['uretim_emri_id'], satir['kisi_id'], satir['bas'], satir['bit']],
    ), /tezgah_sayim_yazimi_pencere_tek/);
    await assert.rejects(o().sahip.sorgu('DELETE FROM tezgah_sayim_yazimi WHERE makine_id = $1', [m.makineId]));
  });

  test('araya giren sayım farkı eksiye düşürürse yazı geri alınır ve hata bekler', async () => {
    await kip('dogrudan');
    const m = await kur();
    await tazeTur('08:40');
    await artir(m, '08:41', 2);
    await o().sahip.sorgu(`CREATE FUNCTION orn_araya_sayim() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id)
        VALUES (NEW.emir_id, NEW.kisi_id, NEW.istasyon_id, 'saglam', 5, false, NEW.zaman, NEW.is_emri_id); RETURN NEW; END $$`);
    await o().sahip.sorgu(`CREATE TRIGGER orn_araya_sayim AFTER INSERT ON uretim_sayimi FOR EACH ROW
        WHEN (NEW.makine_id = ${String(m.makineId)} AND pg_trigger_depth() < 1) EXECUTE FUNCTION orn_araya_sayim()`);
    try {
      await tazeTur('08:42');
    } finally {
      await o().sahip.sorgu('DROP TRIGGER orn_araya_sayim ON uretim_sayimi');
      await o().sahip.sorgu('DROP FUNCTION orn_araya_sayim()');
    }
    assert.deepEqual(await sayimlar(m), []);
    assert.equal((await imlec(m))?.bekleme, 'hata');
    assert.match((await imlec(m))?.hata ?? '', /Fark değişti/);
  });

  test('tek turda büyük sıçrama bekler; Doğrudan\'da onay yalnız beklerken açık, onay izi kaynak onay ve imleç ilerler', async () => {
    await kip('dogrudan');
    const m = await kur();
    await tazeTur('08:50');
    await artir(m, '08:51');
    await tazeTur('08:52');
    assert.equal(await toplam(m), 1);
    const ret = await komut('yonetici', m.cihaz, 'sayim-onayla', { fark: 1 });
    assert.equal(ret.statusCode, 409, ret.body);
    assert.equal(ret.json<{ mesaj: string }>().mesaj, DOGRUDAN_YAZIYOR);
    await artir(m, '08:53', BUYUK_FARK_CEVRIMI + 1);
    await tazeTur('08:54');
    assert.equal(await toplam(m), 1);
    const d = await durum(m.cihaz);
    assert.equal(d.bekleme, 'buyuk-fark');
    assert.equal(d.kip, 'dogrudan');
    assert.ok(d.beklemeMetni !== null);
    const onay = await komut('yonetici', m.cihaz, 'sayim-onayla', { fark: d.fark });
    assert.equal(onay.statusCode, 200, onay.body);
    assert.equal(await toplam(m), BUYUK_FARK_CEVRIMI + 2);
    assert.deepEqual((await yazimlar(m)).map((y) => [y.kaynak, y.adet]), [['dogrudan', 1], ['onay', BUYUK_FARK_CEVRIMI + 1]]);
    assert.equal((await imlec(m))?.bekleme, null);
    await tazeTur('08:55');
    assert.equal(await toplam(m), BUYUK_FARK_CEVRIMI + 2, 'onaylanan artış tur tarafından yeniden yazılmaz');
  });

  test('4399 Risk k2: Doğrudan kipte onay beklerken farkı terminal yazarsa (makinesiz toplu giriş) Yeniden dene ve sonraki tur aynı parçayı yeniden yazmaz', async () => {
    await kip('dogrudan');
    const m = await kur();
    const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM makine WHERE id = $1', [m.makineId]))!.kod;
    await tazeTur('09:10');
    await artir(m, '09:11', BUYUK_FARK_CEVRIMI + 1);
    await tazeTur('09:12');
    assert.equal(await toplam(m), 0);
    const d = await durum(m.cihaz);
    assert.equal(d.bekleme, 'buyuk-fark');
    const once = await o().vt.tx((db) => makineSeridi(db, kod, z('09:12')));
    assert.deepEqual([once.fark, once.yazilabilir], [BUYUK_FARK_CEVRIMI + 1, true]);
    // Üretim Terminali'nin toplu girişi sayımı makinesiz yazar (Arkon sayım gövdesinde makine yok).
    await o().vt.tx((db) => emirSayim(db, yonetici, m.emirId, { tur: 'saglam', adet: once.fark! }, { isEmriId: m.isEmriId }));
    assert.equal(await toplam(m), BUYUK_FARK_CEVRIMI + 1);
    await o().vt.tx((db) => yenidenDene(db, m.cihaz, z('09:13')));
    await tazeTur('09:14');
    await tazeTur('09:30');
    assert.equal(await toplam(m), BUYUK_FARK_CEVRIMI + 1, 'terminalin yazdığı parça Doğrudan turunda ikinci kez yazılmaz');
    const sonra = await o().vt.tx((db) => makineSeridi(db, kod, z('09:30')));
    assert.deepEqual([sonra.fark, sonra.yazilabilir], [0, false]);
  });

  test('sayaç öğesi değişince yazılan taban satırı Doğrudan\'da yazılmaz, sıçrama beklemesi de açmaz; sonraki artış yazılır (4347 D3, Risk r1)', async () => {
    await kip('dogrudan');
    const m = await kur();
    await tazeTur('08:20');
    // Öğe değişti: yeni öğenin değeri (500) taban satırıdır; önceki öğeden (100) 400'lük artış sayılmaz.
    await o().vt.tx((db) => sayacDegisimiYaz(db, m.cihaz, z('08:21'), null, 500, BICIM, 'ORN-PC2'));
    await tazeTur('08:22');
    assert.deepEqual(await sayimlar(m), []);
    assert.equal((await imlec(m))?.bekleme ?? null, null);
    await o().vt.tx((db) => sayacDegisimiYaz(db, m.cihaz, z('08:23'), 500, 501, BICIM, 'ORN-PC2'));
    await tazeTur('08:24');
    assert.equal(await toplam(m), 1);
  });

  test('sayılmayan programın artışı Doğrudan\'da yazılmaz, Onayla farkına da girmez; listede olmayan program sayılır (4347 D4, Risk n1)', async () => {
    await kip('dogrudan');
    await ayar('tezgah-baglantisi.sayilmayan-programlar', 'ORN-ISINMA.H; ORN-PROB.H');
    try {
      const m = await kur();
      await tazeTur('08:30');
      await artir(m, '08:31', 3, { program: 'TNC:\\ORN\\orn-isinma.h' });
      await tazeTur('08:32');
      assert.deepEqual(await sayimlar(m), [], 'ısınma artışı yazılmaz');
      assert.equal((await imlec(m))?.bekleme ?? null, null, 'ısınma artışı bekleme de açmaz');
      const f = await o().vt.tx(async (db) => farkOku(db, await terminalHedefi(db, m.cihaz), z('08:32')));
      assert.equal(f.fark, 0, 'Onayla farkı ısınmayı saymaz');
      await artir(m, '08:33');
      await tazeTur('08:34');
      assert.equal(await toplam(m), 1, 'listede olmayan programın artışı yazılır');
    } finally {
      await ayar('tezgah-baglantisi.sayilmayan-programlar', '');
    }
  });

  test('sayaç geri gidince ve okuma eskiyse yazılmaz, nedeni bekler', async () => {
    await kip('dogrudan');
    const m = await kur();
    await tazeTur('09:00');
    await o().vt.tx((db) => sayacDegisimiYaz(db, m.cihaz, z('09:01'), m.sayac, 5, BICIM));
    m.sayac = 5;
    await artir(m, '09:02');
    await tazeTur('09:03');
    assert.equal(await toplam(m), 0);
    assert.equal((await imlec(m))?.bekleme, 'sayac-sifirlandi');
    const e = await kur();
    await tazeTur('09:04');
    await artir(e, '09:05');
    await o().sahip.sorgu("UPDATE tezgah_okuma SET okundu = $2 WHERE cihaz_adi = $1", [e.cihaz, z('09:00')]);
    await tazeTur('09:10', [e]);
    assert.equal(await toplam(e), 0);
    assert.equal((await imlec(e))?.bekleme, 'okuma-yok');
  });

  test('işi açan kişi pasif ya da terminal yetkisiz ise yazılmaz, kisi-yok bekler', async () => {
    await kip('dogrudan');
    // İşi açtıktan sonra terminal yetkisi alınan kişi (başlatma yetkisiz kişiye kapalıdır).
    const yetkisizId = await islemliKisi('yetkisiz4289d3', ['terminal.uret']);
    const yetkisiz = (await o().vt.tx((db) => kullaniciYukle(db, yetkisizId)))!;
    const m = await kur({ baslatan: yetkisiz });
    await tazeTur('09:20');
    await o().sahip.sorgu(
      `DELETE FROM rol_islemi WHERE islem = 'terminal.uret' AND rol_id = (SELECT id FROM rol WHERE kod = 'gecici_yetkisiz4289d3')`);
    await artir(m, '09:21');
    await tazeTur('09:22');
    assert.equal(await toplam(m), 0);
    assert.equal((await imlec(m))?.bekleme, 'kisi-yok');
    const operatorId = await islemliKisi('pasif4289d3', ['terminal.uret']);
    const operator = (await o().vt.tx((db) => kullaniciYukle(db, operatorId)))!;
    const p = await kur({ baslatan: operator });
    await tazeTur('09:23');
    await o().sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [operatorId]);
    await artir(p, '09:24');
    await tazeTur('09:25');
    assert.equal(await toplam(p), 0);
    assert.equal((await imlec(p))?.bekleme, 'kisi-yok');
  });

  test('CORE reddi: makine kendi işleminde hata bekler, öteki yazar; bekleme dolmadan denenmez, Yeniden dene hemen dener', async () => {
    await kip('dogrudan');
    const a = await kur();
    const b = await kur();
    await tazeTur('09:30');
    await artir(a, '09:31');
    await artir(b, '09:31');
    await o().sahip.sorgu(`CREATE FUNCTION orn_red() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ORN red'; END $$`);
    await o().sahip.sorgu(`CREATE TRIGGER orn_red BEFORE INSERT ON uretim_sayimi FOR EACH ROW WHEN (NEW.makine_id = ${String(a.makineId)}) EXECUTE FUNCTION orn_red()`);
    try {
      const r = await tazeTur('09:32');
      assert.equal(r?.hatali, 1);
      assert.equal(await toplam(a), 0);
      assert.equal(await toplam(b), 1);
      const im = await imlec(a);
      assert.equal(im?.bekleme, 'hata');
      assert.equal(im?.deneme, 1);
      assert.equal(im?.sonraki?.toISOString(), z('09:33').toISOString());
      await tazeTur('09:32:30');
      assert.equal((await imlec(a))?.deneme, 1, 'bekleme dolmadan denenmedi');
    } finally {
      await o().sahip.sorgu('DROP TRIGGER orn_red ON uretim_sayimi');
      await o().sahip.sorgu('DROP FUNCTION orn_red()');
    }
    const y = await o().vt.tx((db) => yenidenDene(db, a.cihaz, z('09:32:40')));
    assert.equal(y.bekleme, null);
    assert.equal(await toplam(a), 1);
  });

  // 4623 A: SmartES'in makineyi okuması tek başına kapatmaz; karar etkin üretim kaynağı ve çalışmanın sahibiyle (A tablosu). Bütün
  // satırlarda SmartES makineyi okur: sonuç okumadan bağımsızdır.
  test('4623 A: tezgâh yazımı kaynak ve sahibe göre açılır; SmartES okuması tek başına kapatmaz; kapalıda tur bekler, beş komut 409', async () => {
    await kip('dogrudan');
    const satirlar: { kaynak: 'terminal' | 'ikisi' | 'smartes' | 'yok'; sahip: 'terminal' | 'smartes' | null; red: string | null }[] = [
      { kaynak: 'terminal', sahip: null, red: null },
      { kaynak: 'ikisi', sahip: 'terminal', red: null },
      { kaynak: 'ikisi', sahip: 'smartes', red: TEZGAH_SMARTES_BASLATTI },
      { kaynak: 'ikisi', sahip: null, red: TEZGAH_SAHIP_BILINMIYOR },
      { kaynak: 'smartes', sahip: null, red: SMARTES_URETIMI },
      { kaynak: 'yok', sahip: null, red: TERMINAL_KAYNAK },
    ];
    let saat = 40;
    for (const [i, x] of satirlar.entries()) {
      const m = await kur();
      await o().sahip.sorgu(
        `INSERT INTO smartes_makine_durumu (makine_kodu, smartes_makine_id, durum, durum_baslangic, program_no, sayac, spindle_hizi, spindle_yuku, okundu)
         VALUES ($1, $2, 'calisiyor', now(), NULL, NULL, NULL, NULL, now())`, [m.cihaz.toLowerCase(), 9401 + i]);
      await o().sahip.sorgu('UPDATE makine SET uretim_kaynagi = $2, uretim_kaynagi_gecerlilik = $3 WHERE id = $1', [m.makineId, x.kaynak, z('07:00')]);
      // Sahip (çalışmayı başlatan kanal) yalnız eklenen defterdedir; satır bu kurulum için tetikleyici kapalıyken değiştirilir.
      await o().sahip.tx(async (db) => {
        await db.sorgu('ALTER TABLE uretim_kaydi DISABLE TRIGGER USER');
        await db.sorgu("UPDATE uretim_kaydi SET baslatan_kaynak = $2 WHERE is_emri_id = $1 AND olay = 'baslat'", [m.isEmriId, x.sahip]);
        await db.sorgu('ALTER TABLE uretim_kaydi ENABLE TRIGGER USER');
      });
      const an = (d: number) => `09:${String(saat + d).padStart(2, '0')}`;
      await tazeTur(an(0));
      await artir(m, an(1));
      await tazeTur(an(2));
      saat += 3;
      const etiket = `${x.kaynak}/${String(x.sahip)}`;
      if (x.red === null) {
        assert.equal(await toplam(m), 1, etiket);
        continue;
      }
      assert.equal(await toplam(m), 0, etiket);
      assert.equal((await imlec(m))?.bekleme, 'smartes', etiket);
      for (const k of ['sayim-onayla', 'fire', 'durdur', 'devam', 'bitir'] as const) {
        const c = await komut('yonetici', m.cihaz, k, k === 'fire' ? { adet: 1, hurdaNedeniId: 1 } : k === 'durdur' ? { durusNedeniId: 1 } : k === 'sayim-onayla' ? { fark: 1 } : undefined);
        assert.equal(c.statusCode, 409, `${etiket} ${k}: ${c.body}`);
        assert.equal(c.json<{ mesaj: string }>().mesaj, x.red, `${etiket} ${k}`);
      }
    }
  });

  // 4672 D5 (Risk notu): "hedefi aşan sayım" Durdurur iken sunucu reddi hata değil aşım beklemesidir; sayaç imleci ilerlemez, sayım kaybolmaz.
  test('4672: hedef aşımı Durdurur iken Doğrudan yazım reddi asim bekler (hata değil); sayım yazılmaz', async () => {
    const SATIR = 'uretim-emirleri.terminal-hedef-asimi';
    await o().sahip.sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, '\"durdur\"', $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [SATIR, yoneticiId]);
    try {
      await kip('dogrudan');
      sira += 1;
      const onceki = await yeniMakine(`ORN-MD-${String(sira)}`);
      const cihaz = `ORN-D${String(sira).padStart(2, '0')}`;
      const makineId = await yeniMakine(`ORN-MD-${String(sira)}B`);
      const acilan = await emirAc([adim(onceki, 1), adim(makineId, 2, 'akisli')]);
      const [a1, a2] = acilan.isEmriIdleri as [number, number];
      const emirId = acilan.uretimEmriId;
      // Sayım kendi anını (şimdi) taşır; ikinci adım ondan önce başlar (kayıt anı emrin son olayından önce olamaz).
      await o().vt.tx((db) => emirBaslat(db, yonetici, emirId, [onceki], z('08:00').toISOString(), a1));
      await o().vt.tx((db) => emirBaslat(db, yonetici, emirId, [makineId], z('08:01').toISOString(), a2));
      await o().vt.tx((db) => emirSayim(db, yonetici, emirId, { tur: 'saglam', adet: 2, makineId: onceki }, { isEmriId: a1 }));
      await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, emirId, 'onay', a1));
      const m: Makine = { cihaz, makineId, emirId, isEmriId: a2, sayac: 100 };
      await o().vt.tx(async (db) => {
        await eslemeYaz(db, cihaz, { makineId, cevrimdeParca: 1, durusEsigiDk: 5 }, yoneticiId);
        await sayacDegisimiYaz(db, cihaz, z('07:59'), null, m.sayac, BICIM);
      });
      await tazeTur('09:50');
      await artir(m, '09:51', 3);
      await tazeTur('09:52');
      assert.equal(await toplam(m), 0);
      const im = await imlec(m);
      assert.equal(im?.bekleme, 'asim', JSON.stringify(im));
      assert.equal(im?.hata ?? null, null);
    } finally {
      await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [SATIR]);
    }
  });

  test('aşım: adıma girenden fazla sayım kendiliğinden yazılmaz, asim bekler; onay uyarıyla yazar', async () => {
    await kip('dogrudan');
    sira += 1;
    const onceki = await yeniMakine(`ORN-MD-${String(sira)}`);
    const cihaz = `ORN-D${String(sira).padStart(2, '0')}`;
    const makineId = await yeniMakine(`ORN-MD-${String(sira)}B`);
    const acilan = await emirAc([adim(onceki, 1), adim(makineId, 2, 'akisli')]);
    const [a1, a2] = acilan.isEmriIdleri as [number, number];
    const emirId = acilan.uretimEmriId;
    // Sayım kendi anını (şimdi) taşır; ikinci adım ondan önce başlar (kayıt anı emrin son olayından önce olamaz).
    await o().vt.tx((db) => emirBaslat(db, yonetici, emirId, [onceki], z('08:00').toISOString(), a1));
    await o().vt.tx((db) => emirBaslat(db, yonetici, emirId, [makineId], z('08:01').toISOString(), a2));
    await o().vt.tx((db) => emirSayim(db, yonetici, emirId, { tur: 'saglam', adet: 2, makineId: onceki }, { isEmriId: a1 }));
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, emirId, 'onay', a1));
    const m: Makine = { cihaz, makineId, emirId, isEmriId: a2, sayac: 100 };
    await o().vt.tx(async (db) => {
      await eslemeYaz(db, cihaz, { makineId, cevrimdeParca: 1, durusEsigiDk: 5 }, yoneticiId);
      await sayacDegisimiYaz(db, cihaz, z('07:59'), null, m.sayac, BICIM);
    });
    await tazeTur('09:50');
    await artir(m, '09:51', 3);
    await tazeTur('09:52');
    assert.equal(await toplam(m), 0);
    const im = await imlec(m);
    assert.equal(im?.bekleme, 'asim');
    // Yazıp geri alınan aşım deneme beklemesi alır (Risk 2. tur a): bekleme dolmadan yeniden yazılıp geri alınmaz.
    assert.equal(im?.deneme, 1);
    assert.equal(im?.sonraki?.toISOString(), z('09:53').toISOString());
    await tazeTur('09:52:30');
    assert.equal((await imlec(m))?.deneme, 1);
    const onay = await komut('yonetici', cihaz, 'sayim-onayla', { fark: 3 });
    assert.equal(onay.statusCode, 200, onay.body);
    assert.equal(await toplam(m), 3);
    assert.deepEqual((await yazimlar(m)).map((y) => y.kaynak), ['onay']);
  });

  test('ters sıra: makinede açık iş yokken (bitmiş adım) tur dokunmaz, imleç ve bekleme değişmez; eşlenmemiş tezgâh yazılmaz', async () => {
    await kip('dogrudan');
    const m = await kur();
    await tazeTur('10:10');
    await artir(m, '10:11', 2);
    await tazeTur('10:12');
    assert.equal(await toplam(m), 2);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, m.emirId, 'onay', m.isEmriId));
    const b = await komut('yonetici', m.cihaz, 'bitir');
    assert.equal(b.statusCode, 200, b.body);
    const once = await imlec(m);
    await artir(m, '10:13', 3);
    await tazeTur('10:14');
    assert.equal(await toplam(m), 2, 'bitmiş adıma yazılmadı');
    // İmleç yerinde; iş kalmadığı için bekleyen neden de kalmaz (Bitir'in gerçek saatli yazımı okumayı eski bulmuş olabilir).
    const sonra = await imlec(m);
    assert.equal(sonra?.imlec.toISOString(), once?.imlec.toISOString(), 'imleç yerinde');
    assert.equal(sonra?.bekleme, null);
    assert.equal(sonra?.deneme, once?.deneme);
    assert.equal((await yazimlar(m)).length, 1);
    // Eşlenmemiş tezgâh: sayaç artsa da tur yazmaz, imleç açmaz (Risk d11, boş veri).
    await o().vt.tx(async (db) => {
      await eslemeYaz(db, 'ORN-DX', { makineId: null, cevrimdeParca: 1, durusEsigiDk: 5 }, yoneticiId);
      await sayacDegisimiYaz(db, 'ORN-DX', z('10:00'), null, 500, BICIM);
      await sayacDegisimiYaz(db, 'ORN-DX', z('10:15'), 500, 504, BICIM);
    });
    const yazimOnce = (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM tezgah_sayim_yazimi'))!.n;
    const sayimOnce = (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_sayimi'))!.n;
    await tazeTur('10:16');
    assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM tezgah_sayim_yazimi WHERE cihaz_adi = 'ORN-DX'"))!.n, 0);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM tezgah_sayim_yazimi'))!.n, yazimOnce);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_sayimi'))!.n, sayimOnce);
  });

  test('dar pencere (Risk d10): makinedeki eski kullanımın artışı ve sayımı yeni adımın farkını değiştirmez', async () => {
    await kip('onayla');
    const m = await kur({ basla: '11:00' });
    await artir(m, '11:01', 5);
    const onay = await komut('yonetici', m.cihaz, 'sayim-onayla', { fark: 5 });
    assert.equal(onay.statusCode, 200, onay.body);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, m.emirId, 'onay', m.isEmriId));
    assert.equal((await komut('yonetici', m.cihaz, 'bitir')).statusCode, 200);
    // Aynı makinede yeni emrin adımı: eski adımın 5 artışı ve 5 sayımı bu farka girmez.
    const yeni = await emirAc([adim(m.makineId)]);
    const isEmriId = yeni.isEmriIdleri[0]!;
    await o().vt.tx((db) => emirBaslat(db, yonetici, yeni.uretimEmriId, [m.makineId], z('11:10').toISOString(), isEmriId));
    const oku = () => o().vt.tx(async (db) => farkOku(db, await terminalHedefi(db, m.cihaz), z('11:20')));
    const f0 = await oku();
    assert.equal(Date.parse(f0.baslangic), z('11:10').getTime(), 'pencere yeni adımın ilk kullanımı');
    assert.equal(f0.fark, null, 'pencerede okuma yok: eski adımın artışı sayılmadı');
    await artir(m, '11:11', 2);
    const f1 = await oku();
    assert.deepEqual({ fark: f1.fark, tezgah: f1.tezgah, terminal: f1.terminal }, { fark: 2, tezgah: 2, terminal: 0 });
    assert.deepEqual((await durum(m.cihaz)).is, { emirId: yeni.uretimEmriId, isEmriId, durdu: false });
  });

  test('ilk adımda emir adedini aşan yazı kendiliğinden yazılmaz, aşım bekler; adet içindeki yazılır; onay yazar', async () => {
    await kip('dogrudan');
    const m = await kur({ adet: 3 });
    await tazeTur('10:20');
    await artir(m, '10:21', 2);
    await tazeTur('10:22');
    assert.equal(await toplam(m), 2);
    await artir(m, '10:23', 2);
    await tazeTur('10:24');
    assert.equal(await toplam(m), 2, 'kalan 1, artış 2: yazılmadı');
    assert.equal((await imlec(m))?.bekleme, 'asim');
    assert.equal((await durum(m.cihaz)).bekleme, 'asim');
    const onay = await komut('yonetici', m.cihaz, 'sayim-onayla', { fark: 2 });
    assert.equal(onay.statusCode, 200, onay.body);
    assert.equal(await toplam(m), 4);
    assert.equal((await imlec(m))?.bekleme, null);
    // Bağımsız adım (önceki adımı var ama ondan beslenmez): aşım uyarısı yoktur, sınır yine emir adedidir (Risk D3 2. tur notu, D4).
    sira += 1;
    const onceki = await yeniMakine(`ORN-MD-${String(sira)}`);
    const cihaz = `ORN-D${String(sira).padStart(2, '0')}`;
    const makineId = await yeniMakine(`ORN-MD-${String(sira)}C`);
    const acilan = await emirAc([adim(onceki, 1), adim(makineId, 2, 'bagimsiz')], 3);
    const b: Makine = { cihaz, makineId, emirId: acilan.uretimEmriId, isEmriId: acilan.isEmriIdleri[1]!, sayac: 100 };
    await o().vt.tx((db) => emirBaslat(db, yonetici, b.emirId, [makineId], z('10:30').toISOString(), b.isEmriId));
    await o().vt.tx(async (db) => {
      await eslemeYaz(db, cihaz, { makineId, cevrimdeParca: 1, durusEsigiDk: 5 }, yoneticiId);
      await sayacDegisimiYaz(db, cihaz, z('10:29'), null, b.sayac, BICIM);
    });
    await tazeTur('10:31');
    await artir(b, '10:32', 4);
    await tazeTur('10:33');
    assert.equal(await toplam(b), 0, 'emir adedi 3, artış 4');
    assert.equal((await imlec(b))?.bekleme, 'asim');
  });

  test('Yeniden dene ucu: terminal.uret ister, istek kimliği tekrarı tek kez işler', async () => {
    await kip('dogrudan');
    const m = await kur();
    await tazeTur('10:00');
    const yetkisiz = await komut('sayfaci4289d3', m.cihaz, 'yeniden-dene');
    assert.equal(yetkisiz.statusCode, 403, yetkisiz.body);
    const kimlik = randomUUID();
    const c = await komut('yonetici', m.cihaz, 'yeniden-dene', undefined, kimlik);
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(c.json(), { bekleme: null });
    const tekrar = await komut('yonetici', m.cihaz, 'yeniden-dene', undefined, kimlik);
    assert.equal(tekrar.statusCode, 200, tekrar.body);
    await kip('onayla');
    const onaylada = await komut('yonetici', m.cihaz, 'yeniden-dene');
    assert.equal(onaylada.statusCode, 409, onaylada.body);
  });
  // 4289 D4 (plan satırları 47, 48 sunucu tarafı): olay başına tek bildirim, iş açılınca kapanır; pano uyarısı durum cevabında.
  test('iş açılmadan çalışan tezgâh: uyarı ve tek bildirim; Dryrun, duran ve eski okumalı tezgâh uyarmaz; iş açılınca bildirim kapanır', async () => {
    await kip('onayla');
    await o().vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, yoneticiId));
    const yeni = async (cihaz: string) => {
      sira += 1;
      const makineId = await yeniMakine(`ORN-MA-${String(sira)}`);
      await o().vt.tx(async (db) => {
        await eslemeYaz(db, cihaz, { makineId, cevrimdeParca: 1, durusEsigiDk: 5 }, yoneticiId);
        await sayacDegisimiYaz(db, cihaz, z('11:59'), null, 100, BICIM);
      });
      return { cihaz, makineId, emirId: 0, isEmriId: 0, sayac: 100 } satisfies Makine;
    };
    const a = await yeni('ORN-DA1');
    const d = await yeni('ORN-DA2');
    const k = await yeni('ORN-DA3');
    await artir(a, '12:01');
    await artir(a, '12:04');
    await artir(d, '12:04', 1, { dryrun: true });
    await artir(k, '12:04');
    // Eşlenmemiş tezgâh üretim sayıp çalışsa da uyarmaz (plan satırı 46).
    const e: Makine = { cihaz: 'ORN-DA4', makineId: 0, emirId: 0, isEmriId: 0, sayac: 100 };
    await o().vt.tx((db) => sayacDegisimiYaz(db, e.cihaz, z('11:59'), null, 100, BICIM));
    await artir(e, '12:02');
    await artir(e, '12:04');
    await o().sahip.sorgu(`INSERT INTO tezgah_okuma (cihaz_adi, durum, ogeler, okundu) VALUES ($1, 'calisiyor', '[]', $2)
      ON CONFLICT (cihaz_adi) DO UPDATE SET durum = 'calisiyor', okundu = EXCLUDED.okundu`, [e.cihaz, z('12:05')]);
    await tazeTur('12:05');
    await o().sahip.sorgu("UPDATE tezgah_okuma SET durum = 'bekliyor' WHERE cihaz_adi = $1", [k.cihaz]);
    const bellek = yeniIsAcilmadanBellegi();
    const bildirimler = () => o().sahip.sorgu<{ okundu: Date | null }>('SELECT okundu FROM bildirim_kaydi WHERE tur = $1 AND kisi_id = $2', [IS_ACILMADAN_TURU, yoneticiId]);
    assert.deepEqual(await isAcilmadanTuru(o().vt, z('12:05'), bellek), { yeni: 1, kapanan: 0 });
    assert.equal((await bildirimler()).length, 1);
    assert.equal((await o().sahip.sorgu('SELECT 1 FROM bildirim_kaydi WHERE tur = $1 AND baslik LIKE $2', [IS_ACILMADAN_TURU, `%${e.cihaz}`])).length, 0, 'eşlenmemiş tezgâha bildirim yok');
    // Durum ucu gerçek saatle okur (ORN okumaları eski): uç alanı taşır, değeri sabit anla servisten.
    const c = await app.inject({ method: 'GET', url: '/api/tezgah-baglantisi/durum', headers: { cookie: cerez.get('yonetici') ?? '' } });
    assert.equal(c.statusCode, 200, c.body);
    assert.ok(Array.isArray(c.json<TezgahBaglantisiDurumCevabi>().makineUyarilari));
    const uyarilar = (await o().vt.tx((db) => makineUyarilari(db, z('12:05')))).filter((u) => u.cihazAdi.startsWith('ORN-DA'));
    assert.deepEqual(uyarilar.map((u) => [u.cihazAdi, u.isAcilmadan === null ? null : Date.parse(u.isAcilmadan.bas)]), [['ORN-DA1', z('12:01').getTime()]]);
    // Aynı olay ikinci turda yeniden bildirilmez.
    await artir(a, '12:06');
    await tazeTur('12:07');
    assert.deepEqual(await isAcilmadanTuru(o().vt, z('12:07'), bellek), { yeni: 0, kapanan: 0 });
    assert.equal((await bildirimler()).length, 1);
    // Eski okuma uyarmaz (boş veri).
    await o().sahip.sorgu('UPDATE tezgah_okuma SET okundu = $2 WHERE cihaz_adi = $1', [a.cihaz, z('12:00')]);
    assert.deepEqual(await isAcilmadanTuru(o().vt, z('12:07'), yeniIsAcilmadanBellegi()), { yeni: 0, kapanan: 0 });
    // İş açılınca bildirim kapanır, uyarı kalkar.
    await tazeTur('12:08');
    const acilan = await emirAc([adim(a.makineId)]);
    await o().vt.tx((db) => emirBaslat(db, yonetici, acilan.uretimEmriId, [a.makineId], z('12:08').toISOString(), acilan.isEmriIdleri[0]));
    assert.deepEqual(await isAcilmadanTuru(o().vt, z('12:08:30'), bellek), { yeni: 0, kapanan: 1 });
    assert.ok((await bildirimler())[0]?.okundu instanceof Date, 'bildirim kapandı');
    assert.deepEqual((await o().vt.tx((db) => makineUyarilari(db, z('12:08:30')))).filter((u) => u.cihazAdi.startsWith('ORN-DA')), []);
  });
});
