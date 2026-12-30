import { crc32 } from 'node:zlib';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { AYAR_TANIMLARI, ayarAnahtariMi, varsayilanDeger } from '#paylasilan/ayarlar.ts';
import { KAPATILABILIR_YOLLAR, yolKapaliMi } from '#paylasilan/sayfalar.ts';
import type { Ayar, AyarlarCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { ROL_MATRISI } from '../../../araclar/yetki-beklentisi.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { modulAyariDegistir, sistemAyariOku } from './disari.ts';
import { ayarDegistir } from './servis.ts';
import { ayarDegeriniOku, ayarDegeriniYaz } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
const DORT_GOZ = 'malzemeler.dort-goz';
const VARSAYILAN = AYAR_TANIMLARI[DORT_GOZ].varsayilan;
const DEGISTIR_YOLU = '/ayarlar/:anahtar/degistir';

interface Rol { id: number; ad: string; yonetici: boolean | null }
interface Satir { anahtar: string; deger: unknown; kisi: number; guncelleme: Date }
interface Kayit { kisi_id: number | null; parametre: unknown; govde: unknown }

describe('ayarlar (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let ikinciYonetici = '';
  let ikinciYoneticiId = 0;
  // Bütün işlemleri vermeyen her rol için o rolü tek başına taşıyan bir kişi.
  let bayraksizlar: { rol: Rol; cerez: string }[] = [];

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  const istek = (cerez: string | null, yontem: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method: yontem, url: `/api${url}`, headers: cerez === null ? {} : { cookie: cerez }, payload: payload as object | undefined });

  const listele = (cerez: string | null = yonetici) => istek(cerez, 'GET', '/ayarlar');
  const degistir = (deger: unknown, cerez: string | null = yonetici, anahtar: string = DORT_GOZ) =>
    istek(cerez, 'POST', `/ayarlar/${anahtar}/degistir`, deger === undefined ? {} : { deger });

  async function listedeki(anahtar: string = DORT_GOZ): Promise<Ayar | undefined> {
    const cevap = await listele();
    assert.equal(cevap.statusCode, 200, cevap.body);
    return (cevap.json() as AyarlarCevabi).ayarlar.find((a) => a.anahtar === anahtar);
  }

  const disaridanOku = (): Promise<boolean> => vt().tx((db) => sistemAyariOku(db, DORT_GOZ));
  const satirlar = (): Promise<Satir[]> =>
    vt().sorgu<Satir>('SELECT anahtar, deger, guncelleyen_kisi_id AS kisi, guncelleme FROM ayar ORDER BY anahtar');
  // Uç katmanının komut kaydı gövdede yalnız yeni değeri taşır; değişiklik kaydı eski değeri de taşır.
  const degisiklikKayitlari = (): Promise<Kayit[]> =>
    vt().sorgu<Kayit>("SELECT kisi_id, parametre, govde FROM denetim_kaydi WHERE yol = $1 AND govde ? 'eski' ORDER BY id", [DEGISTIR_YOLU]);
  const islemleri = async (cerez: string): Promise<string[]> =>
    ((await istek(cerez, 'GET', '/oturum')).json() as { kullanici: { islemler: string[] } }).kullanici.islemler;

  // Kişi yönetici rolüyle doğar; istenen rol uygulamanın kendi atama ve alma işleviyle verilir.
  async function kisiEkle(kullaniciAdi: string, rolId: number): Promise<void> {
    await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'Deneme Kişi', kullaniciAdi, parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, id, rolId);
      for (const rol of kisi.roller) if (rol.id !== rolId) await rolAl(db, yoneticiId, id, rol.id);
    });
  }

  before(async () => {
    ortam = await testVeritabaniKur('ayarlar');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = await girisCerezi('yonetici');
    ikinciYoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme İkinci Yönetici', kullaniciAdi: 'yonetici2', parola: PAROLA }));
    ikinciYonetici = await girisCerezi('yonetici2');
    const roller = ((await istek(yonetici, 'GET', '/roller')).json() as { roller: Rol[] }).roller;
    for (const rol of roller.filter((r) => r.yonetici !== true)) {
      const kullaniciAdi = `rol-${String(rol.id)}`;
      await kisiEkle(kullaniciAdi, rol.id);
      bayraksizlar.push({ rol, cerez: await girisCerezi(kullaniciAdi) });
    }
  });

  after(async () => { await ortam?.kaldir(); });

  // Her test hiç yazılmamış ayarla başlar.
  beforeEach(async () => { await vt().sorgu('DELETE FROM ayar'); });

  test('yönetici ayarları okur ve değiştirir; bayraksız hiçbir rol okuyamaz, değiştiremez; oturumsuz istek 401 alır', async () => {
    assert.equal(bayraksizlar.length > 0, true, 'bütün işlemleri vermeyen rol yok');
    for (const { rol, cerez } of bayraksizlar) {
      assert.equal((await listele(cerez)).statusCode, 403, `${rol.ad}: okuma`);
      assert.equal((await degistir(!VARSAYILAN, cerez)).statusCode, 403, `${rol.ad}: yazma`);
    }
    assert.equal((await listele(null)).statusCode, 401);
    assert.equal((await degistir(!VARSAYILAN, null)).statusCode, 401);
    // Reddedilen yazmalar değeri değiştirmedi; kabul edilen değiştirir.
    assert.deepEqual(await satirlar(), []);
    assert.equal((await listele()).statusCode, 200);
    assert.equal((await degistir(!VARSAYILAN)).statusCode, 200);
    assert.equal(await disaridanOku(), !VARSAYILAN);
  });

  test('sayfayı yalnız yönetici ve Satın Alma Müdürü açar; yazma işlemi hiçbir role verilmemiştir', async () => {
    const yoneticininki = await islemleri(yonetici);
    assert.equal(yoneticininki.includes('sayfa.ayarlar'), true);
    assert.equal(yoneticininki.includes('ayarlar.yaz'), true);
    assert.ok(bayraksizlar.some(({ rol }) => rol.ad === ROL_MATRISI.satin_alma_muduru.ad));
    for (const { rol, cerez } of bayraksizlar) {
      const liste = await islemleri(cerez);
      assert.equal(liste.includes('sayfa.ayarlar'), rol.ad === ROL_MATRISI.satin_alma_muduru.ad, rol.ad);
      assert.equal(liste.includes('ayarlar.yaz'), false, rol.ad);
    }
  });

  test('hiç yazılmamış ayar tanımın varsayılanını döner; okumak satır oluşturmaz', async () => {
    const ayar = await listedeki();
    assert.deepEqual(ayar, {
      anahtar: DORT_GOZ, baslik: AYAR_TANIMLARI[DORT_GOZ].baslik, aciklama: AYAR_TANIMLARI[DORT_GOZ].aciklama,
      tur: 'boolean', deger: VARSAYILAN, varsayilan: VARSAYILAN,
    });
    assert.equal(await disaridanOku(), VARSAYILAN);
    assert.deepEqual(await satirlar(), []);
    // Kullanıcı kararı (4663, 21.12 a): dört göz kuralı kimse dokunmadıkça kapalıdır, satın almadaki gibi.
    assert.equal(await disaridanOku(), false);
  });

  test('yazılan değer listeden ve dışa açık okumadan geri okunur; ilk yazma satırı açar, sonraki aynı satırı günceller', async () => {
    const ilk = await degistir(!VARSAYILAN);
    assert.equal(ilk.statusCode, 200, ilk.body);
    assert.equal((ilk.json() as Ayar).deger, !VARSAYILAN);
    assert.equal((await listedeki())?.deger, !VARSAYILAN);
    assert.equal(await disaridanOku(), !VARSAYILAN);
    assert.deepEqual((await satirlar()).map(({ anahtar, deger, kisi }) => ({ anahtar, deger, kisi })),
      [{ anahtar: DORT_GOZ, deger: !VARSAYILAN, kisi: yoneticiId }]);

    // Varsayılana geri dönüş de saklanır: satır varken varsayılan değil saklanan geçerlidir.
    assert.equal((await degistir(VARSAYILAN)).statusCode, 200);
    assert.equal((await listedeki())?.deger, VARSAYILAN);
    assert.equal(await disaridanOku(), VARSAYILAN);
    assert.deepEqual((await satirlar()).map(({ anahtar, deger }) => ({ anahtar, deger })), [{ anahtar: DORT_GOZ, deger: VARSAYILAN }]);
  });

  test('tanımsız anahtar yazılamaz (404) ve listede yoktur; veritabanında kalmış tanımsız satır da listeye girmez', async () => {
    const cevap = await degistir(true, yonetici, 'malzemeler.boyle-ayar-yok');
    assert.equal(cevap.statusCode, 404, cevap.body);
    assert.equal((await degistir(true, yonetici, 'toString')).statusCode, 404);
    assert.deepEqual(await satirlar(), []);

    await vt().sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('eski.kaldirilan', 'true', $1)", [yoneticiId]);
    const liste = await listele();
    assert.equal(liste.statusCode, 200, liste.body);
    const anahtarlar = (liste.json() as AyarlarCevabi).ayarlar.map((a) => a.anahtar);
    assert.equal(anahtarlar.includes(DORT_GOZ), true);
    assert.equal(anahtarlar.includes('eski.kaldirilan'), false);
  });

  test('tanımın türüne uymayan değer 400 ile reddedilir ve değeri değiştirmez', async () => {
    for (const deger of ['false', 0, null, undefined, { acik: false }]) {
      const cevap = await degistir(deger);
      assert.equal(cevap.statusCode, 400, `${JSON.stringify(deger)}: ${cevap.body}`);
      assert.equal((cevap.json() as { alan?: string }).alan, 'deger');
    }
    assert.equal(await disaridanOku(), VARSAYILAN);
    assert.deepEqual(await satirlar(), []);
    // Karşı örnek: aynı yoldan doğru türdeki değer kabul edilir.
    assert.equal((await degistir(!VARSAYILAN)).statusCode, 200);
  });

  test('her değişiklik denetim kaydına kim, hangi ayar, eski ve yeni değerle düşer', async () => {
    const onceki = (await degisiklikKayitlari()).length;
    assert.equal((await degistir(!VARSAYILAN)).statusCode, 200);
    assert.equal((await degistir(VARSAYILAN)).statusCode, 200);
    assert.deepEqual((await degisiklikKayitlari()).slice(onceki), [
      { kisi_id: yoneticiId, parametre: { anahtar: DORT_GOZ }, govde: { eski: VARSAYILAN, yeni: !VARSAYILAN } },
      { kisi_id: yoneticiId, parametre: { anahtar: DORT_GOZ }, govde: { eski: !VARSAYILAN, yeni: VARSAYILAN } },
    ]);
  });

  test('değişiklik kaydı uç kaydı gibi modülü ve yetkiyi taşır', async () => {
    assert.equal((await degistir(!VARSAYILAN)).statusCode, 200);
    assert.equal((await degistir(VARSAYILAN)).statusCode, 200);
    const kayitlar = await vt().sorgu<{ modul: string | null; yetki: string | null }>(
      "SELECT modul, yetki FROM denetim_kaydi WHERE yol = $1 AND govde ? 'eski' ORDER BY id", [DEGISTIR_YOLU]);
    assert.ok(kayitlar.length >= 2);
    for (const k of kayitlar) assert.deepEqual(k, { modul: 'ayarlar', yetki: 'ayarlar.yaz' });
  });

  test('değiştiren kişi komutu veren kişidir: satır ve değişiklik kaydı her seferinde o kişiyi taşır', async () => {
    assert.notEqual(ikinciYoneticiId, yoneticiId);
    const onceki = (await degisiklikKayitlari()).length;
    assert.equal((await degistir(!VARSAYILAN, ikinciYonetici)).statusCode, 200);
    assert.deepEqual((await satirlar()).map((s) => s.kisi), [ikinciYoneticiId]);
    assert.equal((await degistir(VARSAYILAN, yonetici)).statusCode, 200);
    assert.deepEqual((await satirlar()).map((s) => s.kisi), [yoneticiId]);
    assert.equal((await degistir(!VARSAYILAN, ikinciYonetici)).statusCode, 200);
    assert.deepEqual((await satirlar()).map((s) => s.kisi), [ikinciYoneticiId]);
    assert.deepEqual((await degisiklikKayitlari()).slice(onceki).map((k) => k.kisi_id), [ikinciYoneticiId, yoneticiId, ikinciYoneticiId]);
  });

  test('aynı değeri yazmak değişiklik değildir: kabul edilir, değişiklik kaydı düşmez, satır yazılmaz ve güncellenmez', async () => {
    const onceki = (await degisiklikKayitlari()).length;
    // Satır yokken varsayılanı yazmak satır açmaz.
    assert.equal((await degistir(VARSAYILAN)).statusCode, 200);
    assert.deepEqual(await satirlar(), []);
    assert.equal((await degisiklikKayitlari()).length, onceki);

    assert.equal((await degistir(!VARSAYILAN)).statusCode, 200);
    const yazilan = await satirlar();
    assert.equal((await degisiklikKayitlari()).length, onceki + 1);
    const yinelenen = await degistir(!VARSAYILAN);
    assert.equal(yinelenen.statusCode, 200);
    assert.equal((yinelenen.json() as Ayar).deger, !VARSAYILAN);
    assert.deepEqual(await satirlar(), yazilan);
    assert.equal((await degisiklikKayitlari()).length, onceki + 1);
  });

  test('5366: her ayarın satırında koddaki varsayılan durur; yazmak onu değiştirmez, yazma cevabı da taşır', async () => {
    const hepsi = async () => new Map(((await listele()).json() as AyarlarCevabi).ayarlar.map((a) => [a.anahtar, a]));
    const once = await hepsi();
    assert.deepEqual([...once.keys()].sort(), Object.keys(AYAR_TANIMLARI).sort());
    // Dokunulmamış kurulumda hiçbir ayar değiştirilmiş görünmez.
    for (const [anahtar, ayar] of once) {
      if (ayarAnahtariMi(anahtar)) assert.deepEqual([ayar.varsayilan, ayar.deger], [varsayilanDeger(anahtar), varsayilanDeger(anahtar)], anahtar);
    }
    const cevap = await degistir(!VARSAYILAN);
    assert.equal(cevap.statusCode, 200, cevap.body);
    assert.equal((cevap.json() as { varsayilan?: unknown }).varsayilan, VARSAYILAN);
    const sonra = (await hepsi()).get(DORT_GOZ);
    assert.deepEqual([sonra?.deger, sonra?.varsayilan], [!VARSAYILAN, VARSAYILAN]);
  });

  test('saklanan değer tanımın türüne uymuyorsa okuma varsayılana dönmez: dış okuma hata verir, liste o ayarı değersiz ve işaretli verir', async () => {
    await vt().sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, '"kapali"', $2)`, [DORT_GOZ, yoneticiId]);
    // Kullanıcının düzeltebileceği bir hata değildir: uygulama hatası olarak değil, beklenmeyen hata olarak çıkar.
    await assert.rejects(disaridanOku(), (hata: unknown) => hata instanceof Error && !(hata instanceof UygulamaHatasi));
    // KD-015: tek bozuk satır listeyi düşürmez; o ayar null ve işaretli, ötekiler değeriyle gelir.
    const liste = await listele();
    assert.equal(liste.statusCode, 200, liste.body);
    const ayarlar = (liste.json() as AyarlarCevabi).ayarlar;
    assert.equal(ayarlar.length, Object.keys(AYAR_TANIMLARI).length);
    assert.deepEqual(ayarlar.find((a) => a.anahtar === DORT_GOZ), {
      anahtar: DORT_GOZ, baslik: AYAR_TANIMLARI[DORT_GOZ].baslik, aciklama: AYAR_TANIMLARI[DORT_GOZ].aciklama,
      gecersiz: true, tur: 'boolean', deger: null, varsayilan: VARSAYILAN,
    });
    for (const ayar of ayarlar.filter((a) => a.anahtar !== DORT_GOZ)) {
      assert.equal(ayar.gecersiz, undefined, ayar.anahtar);
      // Ötekilerin satırı yoktur: her biri kendi varsayılanıyla gelir; varsayılanı boş olan sayı ayarı null gelir.
      assert.equal(ayarAnahtariMi(ayar.anahtar), true, ayar.anahtar);
      if (ayarAnahtariMi(ayar.anahtar)) assert.equal(ayar.deger, varsayilanDeger(ayar.anahtar), ayar.anahtar);
    }
    // Karşı örnek: aynı satır doğru türde olunca okunur ve işaret kalkar.
    await vt().sorgu(`UPDATE ayar SET deger = 'false' WHERE anahtar = $1`, [DORT_GOZ]);
    assert.equal(await disaridanOku(), false);
    assert.deepEqual(await listedeki(), {
      anahtar: DORT_GOZ, baslik: AYAR_TANIMLARI[DORT_GOZ].baslik, aciklama: AYAR_TANIMLARI[DORT_GOZ].aciklama, tur: 'boolean', deger: false, varsayilan: VARSAYILAN,
    });
  });

  test('4213-3: terminalin eksik bitirme ve talimat eksiği kipleri varsayılan Direkt geç (kullanıcı kararı 07.12); hedef aşımı gerekçeyle (4695 b, 22.12)', () => {
    assert.equal(varsayilanDeger('uretim-emirleri.terminal-hedef-asimi'), 'sor');
    for (const a of ['uretim-emirleri.terminal-eksik-bitirme', 'uretim-emirleri.terminal-talimat-eksigi'] as const) {
      assert.equal(varsayilanDeger(a), 'gec', a);
    }
  });

  test('3168: değiştiren ekranı bildirilen ayarı genel uç yazmaz (422, değer değişmez), modülün komutu yazar; bayraksız ayarların genel ucu değişmedi', async () => {
    const bayrakli = Object.entries(AYAR_TANIMLARI).flatMap(([a, t]) => ('degistirenEkran' in t ? [a] : []));
    assert.deepEqual([...bayrakli].sort(), [
      'atolye.raf-kodlama', 'guvenlik.engel-mesai-disi', 'guvenlik.mesai-muaf-roller', 'guvenlik.mesai-penceresi', 'logo.satin-alma-irsaliyesi', 'logo.sevk-irsaliyesi',
      'uretim-emirleri.elle-engel-atama-disi', 'uretim-emirleri.elle-engel-cizim', 'uretim-emirleri.elle-engel-fason-gidis-asimi', 'uretim-emirleri.elle-engel-fason-sira', 'uretim-emirleri.elle-engel-hammadde-once', 'uretim-emirleri.elle-engel-hazirlik', 'uretim-emirleri.elle-engel-ilk-parca', 'uretim-emirleri.elle-engel-istasyon-dolu', 'uretim-emirleri.elle-engel-kapsam',
      'uretim-emirleri.elle-engel-makine-ayrimi', 'uretim-emirleri.elle-engel-makine-dolu', 'uretim-emirleri.elle-engel-malzeme-yok', 'uretim-emirleri.elle-engel-smartes-makinesi', 'uretim-emirleri.elle-engel-yetkinlik',
      'uretim-emirleri.fazla-sayim-stogu', 'uretim-emirleri.gonderme-adim', 'uretim-emirleri.gonderme-bilgi', 'uretim-emirleri.gonderme-liste', 'uretim-emirleri.gonderme-plan', 'uretim-emirleri.gonderme-resim', 'uretim-emirleri.gonderme-seri',
      'uretim-emirleri.onceki-hatali-gecisi', 'uretim-emirleri.onceki-teslim-gecisi',
      'uretim-emirleri.terminal-atama-disi', 'uretim-emirleri.terminal-bekleme-bitmedi', 'uretim-emirleri.terminal-durusta-sayim', 'uretim-emirleri.terminal-eksik-bitirme', 'uretim-emirleri.terminal-emir-beklemede', 'uretim-emirleri.terminal-emir-makinesi-disi', 'uretim-emirleri.terminal-hedef-asimi',
      'uretim-emirleri.terminal-ilk-parca-bitirme', 'uretim-emirleri.terminal-kapsam-disi', 'uretim-emirleri.terminal-kartsiz-baslatma', 'uretim-emirleri.terminal-kisi-karti', 'uretim-emirleri.terminal-lotta-hurda', 'uretim-emirleri.terminal-makine-ayrimi',
      'uretim-emirleri.terminal-makine-secilmeli', 'uretim-emirleri.terminal-makine-yetkinligi', 'uretim-emirleri.terminal-malzeme-yok', 'uretim-emirleri.terminal-muayene-belgesi',
      'uretim-emirleri.terminal-otomatik-malzeme-istegi', 'uretim-emirleri.terminal-smartes-calisiyor', 'uretim-emirleri.terminal-talimat-eksigi', 'uretim-emirleri.terminal-yetkinlik',
      'uretim-emirleri.uyari-baslatma-malzeme-eksik', 'uretim-emirleri.uyari-eksi-bakiye', 'uretim-emirleri.uyari-girdi-stokta-yok', 'uretim-emirleri.uyari-girdi-teslim',
      'uretim-emirleri.uyari-girenden-fazla', 'uretim-emirleri.uyari-istasyonda-red', 'uretim-emirleri.uyari-parca-baska-kart', 'uretim-emirleri.uyari-parca-teslim',
      'uretim-emirleri.uyari-rotada-girdi-yok', 'uretim-emirleri.uyari-sayim-bekliyor', 'uretim-emirleri.uyari-sira-disi-baslatma', 'uretim-emirleri.uyari-tezgah-okuma-yok', 'uretim-emirleri.uyari-uygunsuz-malzeme',
    ]);
    // 4213: Üretim Terminali kuralları yalnız Arkon Ayarlar › Üretim'den (uretim-emirleri.terminal-kural) yazılır.
    const terminal = await degistir('sor', yonetici, 'uretim-emirleri.terminal-kartsiz-baslatma');
    assert.equal(terminal.statusCode, 422, terminal.body);
    assert.equal(await vt().tx((db) => sistemAyariOku(db, 'uretim-emirleri.terminal-kartsiz-baslatma')), 'gec', '4706: ayar satırı yokken Uyarır');
    const red = await degistir('bolme-kat-goz', yonetici, 'atolye.raf-kodlama');
    assert.equal(red.statusCode, 422, red.body);
    assert.match((red.json() as { mesaj: string }).mesaj, /Sistem Ayarları > Stok ve malzeme > Raf kodlama ve harita ekranından/);
    assert.equal(await vt().tx((db) => sistemAyariOku(db, 'atolye.raf-kodlama')), 'duz-sayi');
    assert.equal((await listedeki('atolye.raf-kodlama'))?.degistirenEkran, 'Sistem Ayarları > Stok ve malzeme > Raf kodlama ve harita');
    // Bayraksız her ayar genel uçtan yazılır (tanımın varsayılanı: değer değişmez, satır açılmaz).
    for (const anahtar of Object.keys(AYAR_TANIMLARI).filter((a) => !bayrakli.includes(a))) {
      if (!ayarAnahtariMi(anahtar)) continue;
      const c = await degistir(varsayilanDeger(anahtar), yonetici, anahtar);
      assert.equal(c.statusCode, 200, `${anahtar}: ${c.body}`);
    }
    // 3694: irsaliye yazma ayarları genel uçtan açılamaz (ölçüm kapısı Logo modülünün komutundadır); değer kapalı kalır.
    for (const anahtar of ['logo.satin-alma-irsaliyesi', 'logo.sevk-irsaliyesi'] as const) {
      const irsaliye = await degistir(true, yonetici, anahtar);
      assert.equal(irsaliye.statusCode, 422, `${anahtar}: ${irsaliye.body}`);
      assert.match((irsaliye.json() as { mesaj: string }).mesaj, /Logo > Irsaliye ayarları ekranından/);
      assert.equal(await vt().tx((db) => sistemAyariOku(db, anahtar)), false);
    }
    const yeni = await vt().tx((db) => modulAyariDegistir(db, yoneticiId, 'atolye.raf-kodlama', 'bolme-kat-goz', 'duz-sayi', { modul: 'atolye', yol: '/stok/raf-kodlama/degistir', yetki: 'stok.tanim' }));
    assert.equal(yeni, 'bolme-kat-goz');
    await vt().tx((db) => modulAyariDegistir(db, yoneticiId, 'atolye.raf-kodlama', 'duz-sayi', 'bolme-kat-goz', { modul: 'atolye', yol: '/stok/raf-kodlama/degistir', yetki: 'stok.tanim' }));
  });

  test('türe uymayan saklanan değer ekrandan onarılır: liste onu işaretli verir, değiştirme kabul edilir, kayıt ham eski değeri taşır', async () => {
    await vt().sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, '"kapali"', $2)`, [DORT_GOZ, yoneticiId]);
    const onceki = (await degisiklikKayitlari()).length;
    assert.equal((await listedeki())?.gecersiz, true);
    // Geçersiz yeni değer bozuk satırda da reddedilir; onarım yalnız türe uyan değerle olur.
    assert.equal((await degistir('acik')).statusCode, 400);
    assert.equal((await listedeki())?.gecersiz, true);

    const cevap = await degistir(false);
    assert.equal(cevap.statusCode, 200, cevap.body);
    assert.equal((await listedeki())?.gecersiz, undefined);
    assert.equal((await listedeki())?.deger, false);
    assert.equal(await disaridanOku(), false);
    assert.deepEqual((await degisiklikKayitlari()).slice(onceki), [
      { kisi_id: yoneticiId, parametre: { anahtar: DORT_GOZ }, govde: { eski: 'kapali', yeni: false } },
    ]);
  });

  // İlk komut transaction'ını açık tutar; ikinci komut başlar ve kilit beklediği görülünce ilki biter.
  async function ustUste(ilk: boolean, ikinci: boolean): Promise<Ayar> {
    let ikinciKomut: Promise<Ayar> | undefined;
    await vt().tx(async (db) => {
      await ayarDegistir(db, yoneticiId, DORT_GOZ, ilk);
      ikinciKomut = vt().tx((db2) => ayarDegistir(db2, ikinciYoneticiId, DORT_GOZ, ikinci));
      ikinciKomut.catch(() => undefined);
      for (let tur = 0; ; tur += 1) {
        const bekleyen = await vt().tek<{ sayi: number }>(
          "SELECT count(*)::int AS sayi FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
        if ((bekleyen?.sayi ?? 0) > 0) break;
        if (tur > 400) throw new Error('ikinci komut kilit beklemedi');
        await new Promise((bitti) => setTimeout(bitti, 10));
      }
    });
    if (!ikinciKomut) throw new Error('ikinci komut başlamadı');
    return ikinciKomut;
  }

  test('KD-016: aynı ayarı aynı anda değiştiren ikinci komut birinciyi bekler; kaydı birincinin yazdığını eski değer olarak taşır', async () => {
    // Satır varken: ikisi de aynı değeri yazar; ikincisi değişiklik değildir, ikinci kayıt düşmez.
    assert.equal((await degistir(!VARSAYILAN)).statusCode, 200);
    let onceki = (await degisiklikKayitlari()).length;
    assert.equal((await ustUste(VARSAYILAN, VARSAYILAN)).deger, VARSAYILAN);
    assert.deepEqual((await degisiklikKayitlari()).slice(onceki), [
      { kisi_id: yoneticiId, parametre: { anahtar: DORT_GOZ }, govde: { eski: !VARSAYILAN, yeni: VARSAYILAN } },
    ]);
    assert.deepEqual((await satirlar()).map(({ deger, kisi }) => ({ deger, kisi })), [{ deger: VARSAYILAN, kisi: yoneticiId }]);

    // Satır yokken: ikisi de satırı açmaya çalışır; ikincisi açılanı eski değer olarak görür ve üstüne yazar.
    await vt().sorgu('DELETE FROM ayar');
    onceki = (await degisiklikKayitlari()).length;
    assert.equal((await ustUste(!VARSAYILAN, VARSAYILAN)).deger, VARSAYILAN);
    assert.deepEqual((await degisiklikKayitlari()).slice(onceki), [
      { kisi_id: yoneticiId, parametre: { anahtar: DORT_GOZ }, govde: { eski: VARSAYILAN, yeni: !VARSAYILAN } },
      { kisi_id: ikinciYoneticiId, parametre: { anahtar: DORT_GOZ }, govde: { eski: !VARSAYILAN, yeni: VARSAYILAN } },
    ]);
    assert.deepEqual((await satirlar()).map(({ deger, kisi }) => ({ deger, kisi })), [{ deger: VARSAYILAN, kisi: ikinciYoneticiId }]);
    assert.equal(await disaridanOku(), VARSAYILAN);

    // Satır yokken ikisi de aynı değeri yazar: tek satır, tek kayıt.
    await vt().sorgu('DELETE FROM ayar');
    onceki = (await degisiklikKayitlari()).length;
    assert.equal((await ustUste(!VARSAYILAN, !VARSAYILAN)).deger, !VARSAYILAN);
    assert.deepEqual((await degisiklikKayitlari()).slice(onceki).map((k) => k.kisi_id), [yoneticiId]);
    assert.deepEqual((await satirlar()).map(({ deger, kisi }) => ({ deger, kisi })), [{ deger: !VARSAYILAN, kisi: yoneticiId }]);
  });

  test('beklenen değer verilirse saklanan ondan farklıysa 409 döner ve değer değişmez; aynı değere yazmak çakışma sayılmaz', async () => {
    const yaz = (deger: unknown, beklenen: unknown, cerez = yonetici) => istek(cerez, 'POST', `/ayarlar/${DORT_GOZ}/degistir`, { deger, beklenen });
    // İki yönetici aynı ekranı açtı; ikisi de varsayılanı gördü.
    assert.equal((await yaz(!VARSAYILAN, VARSAYILAN)).statusCode, 200);
    const onceki = (await degisiklikKayitlari()).length;
    const ikinci = await yaz(VARSAYILAN, VARSAYILAN, ikinciYonetici);
    assert.equal(ikinci.statusCode, 409, ikinci.body);
    assert.deepEqual((ikinci.json() as { ayrinti: unknown }).ayrinti, { neden: 'eski-surum' });
    assert.equal((await listedeki())?.deger, !VARSAYILAN);
    assert.equal((await degisiklikKayitlari()).length, onceki);
    // Ekranı yenileyen ikinci yönetici güncel değeri görür ve yazar.
    assert.equal((await yaz(VARSAYILAN, !VARSAYILAN, ikinciYonetici)).statusCode, 200);
    // Hedef değer zaten yazılmışsa (çift tıklama, yinelenen istek) eski beklenen çakışma değildir.
    assert.equal((await yaz(VARSAYILAN, !VARSAYILAN)).statusCode, 200);
    // Beklenensiz komut eskisi gibi yazar.
    assert.equal((await degistir(!VARSAYILAN)).statusCode, 200);
  });

  test('beklenen değer boş sayı ayarında null ile karşılaştırılır; türe uymayan saklanan değer listedeki gibi null sayılır', async () => {
    const SAYI = 'arkon.anomali-giris-yok-dk';
    const yaz = (deger: unknown, beklenen: unknown) => istek(yonetici, 'POST', `/ayarlar/${SAYI}/degistir`, { deger, beklenen });
    const ilk = (await listedeki(SAYI))?.deger;
    assert.equal((await yaz(null, ilk)).statusCode, 200);
    assert.equal((await yaz(30, 60)).statusCode, 409);
    assert.equal((await yaz(30, null)).statusCode, 200);
    await vt().sorgu("UPDATE ayar SET deger = '\"bozuk\"' WHERE anahtar = $1", [SAYI]);
    assert.equal((await listedeki(SAYI))?.deger, null);
    assert.equal((await yaz(45, 30)).statusCode, 409);
    assert.equal((await yaz(45, null)).statusCode, 200);
  });

  test('geri alınan komut iz bırakmaz: değer, satır ve değişiklik kaydı birlikte geri alınır', async () => {
    const onceki = (await degisiklikKayitlari()).length;
    const yarida = new Error('komut yarıda kaldı');
    await assert.rejects(vt().tx(async (db) => {
      const ayar = await ayarDegistir(db, yoneticiId, DORT_GOZ, !VARSAYILAN);
      // Değişiklik transaction içinde görünüyordu; geri alınan hayali bir yazı değil.
      assert.equal(ayar.deger, !VARSAYILAN);
      assert.equal(await sistemAyariOku(db, DORT_GOZ), !VARSAYILAN);
      throw yarida;
    }), yarida);
    assert.equal(await disaridanOku(), VARSAYILAN);
    assert.deepEqual(await satirlar(), []);
    assert.equal((await degisiklikKayitlari()).length, onceki);
  });

  test('80 karakteri aşan anahtar aranmadan 400 ile reddedilir; sınırdaki tanımsız anahtar 404 alır', async () => {
    const uzun = await degistir(true, yonetici, 'a'.repeat(81));
    assert.equal(uzun.statusCode, 400, uzun.body);
    assert.equal((uzun.json() as { alan?: string }).alan, 'anahtar');
    assert.equal((await degistir(true, yonetici, 'a'.repeat(80))).statusCode, 404);
  });

  test('tablo: değersiz satır, biçimsiz anahtar ve var olmayan kişi reddedilir; değiştireni olan kişi silinemez', async () => {
    const ekle = (anahtar: string, deger: string | null, kisi: number) =>
      vt().sorgu('INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2::jsonb, $3)', [anahtar, deger, kisi]);
    await assert.rejects(ekle('deneme.ayar', null, yoneticiId), /"deger"/);
    await assert.rejects(ekle('Deneme Ayar', 'true', yoneticiId), /ayar_anahtar_bicimi/);
    await assert.rejects(ekle('deneme.ayar', 'true', 2147483647), /ayar_guncelleyen_kisi_id_fkey/);
    // Girişi olmayan personel: başka hiçbir tabloda izi yoktur, silinmesini yalnız ayar satırı engeller.
    const personel = (await vt().tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('Deneme Personel') RETURNING id"))?.id ?? 0;
    await ekle('deneme.ayar', 'true', personel);
    await assert.rejects(ekle('deneme.ayar', 'false', yoneticiId), /ayar_pkey/);
    await assert.rejects(vt().sorgu('DELETE FROM kisi WHERE id = $1', [personel]), /ayar_guncelleyen_kisi_id_fkey/);
    assert.deepEqual((await satirlar()).map((s) => s.kisi), [personel]);
    // Karşı örnek: ayar satırı gidince aynı kişi silinir.
    await vt().sorgu('DELETE FROM ayar');
    await vt().sorgu('DELETE FROM kisi WHERE id = $1', [personel]);
  });

  // Boş sayı ayarı (null) satırıyla saklanır: satırın yokluğu "hiç yazılmamış" demektir ve varsayılana düşer,
  // boş değer düşmemelidir (varsayılanı dolu bir sayı ayarında ikisi ayrı şeylerdir).
  test('boş değer satırıyla yazılır ve satırıyla okunur; satırsız ayardan ayrılır', async () => {
    const anahtar = 'deneme.bos-sayi';
    assert.equal(await ayarDegeriniOku(vt(), anahtar), null);
    try {
      await ayarDegeriniYaz(vt(), anahtar, 20, yoneticiId);
      await ayarDegeriniYaz(vt(), anahtar, null, yoneticiId);
      assert.deepEqual(await ayarDegeriniOku(vt(), anahtar), { deger: null });
    } finally {
      await vt().sorgu('DELETE FROM ayar WHERE anahtar = $1', [anahtar]);
    }
  });

  describe('kapalı sayfalar', () => {
    const oku = (cerez: string | null = yonetici) => istek(cerez, 'GET', '/kapali-sayfalar');
    const yaz = (yol: unknown, kapali: unknown, cerez: string | null = yonetici) =>
      istek(cerez, 'POST', '/kapali-sayfalar/degistir', { yol, kapali });
    const kayitlar = (): Promise<{ govde: unknown }[]> =>
      vt().sorgu("SELECT govde FROM denetim_kaydi WHERE yol = '/kapali-sayfalar/degistir' AND govde ? 'eski' ORDER BY id");

    test('ana sayfa ve Sistem Ayarları kapatılamaz; kapalı yolun altı da kapalıdır', () => {
      assert.equal(KAPATILABILIR_YOLLAR.includes('/'), false);
      assert.equal(KAPATILABILIR_YOLLAR.some((y) => y === '/ayarlar' || y.startsWith('/ayarlar/')), false);
      assert.equal(KAPATILABILIR_YOLLAR.includes('/finans'), true);
      assert.equal(yolKapaliMi('/finans/cari', ['/finans']), true);
      assert.equal(yolKapaliMi('/finans', ['/finans']), true);
      assert.equal(yolKapaliMi('/finansal', ['/finans']), false);
    });

    test('her oturum okur, yalnız ayar yazan değiştirir; liste kod sırasıyla tutulur; değişiklik eski ve yeniyle kaydedilir', async () => {
      assert.deepEqual((await oku()).json(), { kapali: [] });
      assert.equal((await oku(null)).statusCode, 401);
      for (const { rol, cerez } of bayraksizlar) assert.equal((await yaz('/finans', true, cerez)).statusCode, 403, rol.ad);
      assert.deepEqual(await satirlar(), []);
      const ikisi = KAPATILABILIR_YOLLAR.slice(0, 2);
      assert.equal((await yaz(ikisi[1], true)).statusCode, 200);
      const cevap = await yaz(ikisi[0], true);
      assert.equal(cevap.statusCode, 200, cevap.body);
      assert.deepEqual(cevap.json(), { kapali: ikisi });
      for (const { rol, cerez } of bayraksizlar) assert.deepEqual((await oku(cerez)).json(), { kapali: ikisi }, rol.ad);
      assert.equal(await listedeki('kabuk.kapali-sayfalar'), undefined);
      // Aynı durumu yeniden yazmak değişiklik değildir.
      assert.equal((await yaz(ikisi[0], true)).statusCode, 200);
      assert.equal((await yaz(ikisi[0], false)).statusCode, 200);
      assert.equal((await yaz(ikisi[1], false)).statusCode, 200);
      assert.deepEqual(await satirlar(), []);
      assert.deepEqual((await kayitlar()).map((k) => k.govde), [
        { eski: [], yeni: [ikisi[1]] }, { eski: [ikisi[1]], yeni: ikisi }, { eski: ikisi, yeni: [ikisi[1]] }, { eski: [ikisi[1]], yeni: [] },
      ]);
    });

    test('bir sayfayı açmak öteki kapalı sayfalara dokunmaz (eski liste gösteren ekran hepsini geri açamaz)', async () => {
      const [a, b, c] = KAPATILABILIR_YOLLAR;
      for (const yol of [a, b, c]) assert.equal((await yaz(yol, true)).statusCode, 200, yol);
      const cevap = await yaz(b, false);
      assert.equal(cevap.statusCode, 200, cevap.body);
      assert.deepEqual(cevap.json(), { kapali: [a, c] });
      // Eski biçim (liste) reddedilir: tüm listeyi ezen yazma yolu kalmaz.
      assert.equal((await istek(yonetici, 'POST', '/kapali-sayfalar/degistir', { kapali: [] })).statusCode, 400);
      assert.deepEqual((await oku()).json(), { kapali: [a, c] });
      for (const yol of [a, c]) assert.equal((await yaz(yol, false)).statusCode, 200, yol);
    });

    test('korunan ve bilinmeyen yol 400; saklı bilinmeyen yol okunurken düşer', async () => {
      for (const yol of ['/', '/ayarlar', '/olmayan-sayfa']) {
        const cevap = await yaz(yol, true);
        assert.equal(cevap.statusCode, 400, yol);
      }
      assert.deepEqual(await satirlar(), []);
      await vt().tx((db) => ayarDegeriniYaz(db, 'kabuk.kapali-sayfalar', ['/eski-sayfa', '/finans'], yoneticiId));
      assert.deepEqual((await oku()).json(), { kapali: ['/finans'] });
    });
  });

  describe('iş akışları (3874 a)', () => {
    const oku = (cerez: string | null = yonetici) => istek(cerez, 'GET', '/is-akislari');
    const yaz = (akislar: unknown, beklenen: unknown, cerez: string | null = yonetici) =>
      istek(cerez, 'POST', '/is-akislari/degistir', { akislar, beklenen });
    const kayitlar = (): Promise<{ govde: unknown }[]> =>
      vt().sorgu("SELECT govde FROM denetim_kaydi WHERE yol = '/is-akislari/degistir' AND govde ? 'eski' ORDER BY id");
    const SATIS = { anahtar: 'satis', ad: 'Satış', simge: 'target', adimlar: [
      { yol: '/siparisler/teklifler', ad: 'Teklif', simge: 'edit' },
      { yol: '/siparisler', ad: 'Sipariş', simge: 'list' },
    ] };
    const NUMUNE = { anahtar: 'orn-numune', ad: 'ORN-Numune', simge: 'layers', adimlar: [
      { yol: '/siparisler/rfq', ad: 'RFQ', simge: 'mail' },
      { yol: '/sevkiyat', ad: 'Sevk', simge: 'truck' },
    ] };

    test('her oturum okur (tanım yoksa null), yalnız ayar yazan değiştirir; değişiklik eski ve yeniyle kaydedilir; null varsayılana döner', async () => {
      assert.deepEqual((await oku()).json(), { akislar: null });
      assert.equal((await oku(null)).statusCode, 401);
      for (const { rol, cerez } of bayraksizlar) {
        assert.equal((await oku(cerez)).statusCode, 200, `${rol.ad}: okuma`);
        assert.equal((await yaz([SATIS], null, cerez)).statusCode, 403, `${rol.ad}: yazma`);
      }
      assert.deepEqual(await satirlar(), []);
      const cevap = await yaz([SATIS, NUMUNE], null);
      assert.equal(cevap.statusCode, 200, cevap.body);
      assert.deepEqual(cevap.json(), { akislar: [SATIS, NUMUNE] });
      for (const { rol, cerez } of bayraksizlar) assert.deepEqual((await oku(cerez)).json(), { akislar: [SATIS, NUMUNE] }, rol.ad);
      assert.equal(await listedeki('kabuk.is-akislari'), undefined);
      // Aynı listeyi yeniden yazmak değişiklik değildir.
      assert.equal((await yaz([SATIS, NUMUNE], [SATIS, NUMUNE])).statusCode, 200);
      assert.equal((await yaz(null, [SATIS, NUMUNE])).statusCode, 200);
      assert.deepEqual(await satirlar(), []);
      assert.deepEqual((await oku()).json(), { akislar: null });
      assert.deepEqual((await kayitlar()).map((k) => k.govde), [{ eski: null, yeni: [SATIS, NUMUNE] }, { eski: [SATIS, NUMUNE], yeni: null }]);
    });

    test('beklenen saklanandan farklıysa 409: arada kaydeden yöneticinin işi ezilmez', async () => {
      assert.equal((await yaz([SATIS], null, ikinciYonetici)).statusCode, 200);
      assert.equal((await yaz([NUMUNE], null)).statusCode, 409);
      assert.deepEqual((await oku()).json(), { akislar: [SATIS] });
    });

    test('bilinmeyen ya da parametreli yol, tek sayfanın tekrarı, yinelenen ad ve tek adımlı akış 400; adlar kırpılır', async () => {
      const bozuklar = [
        [{ ...SATIS, adimlar: [SATIS.adimlar[0], { yol: '/olmayan-sayfa', ad: 'X', simge: 'list' }] }],
        [{ ...SATIS, adimlar: [SATIS.adimlar[0], { ...SATIS.adimlar[0], ad: 'ORN-Teklif 2' }] }],
        [SATIS, { ...NUMUNE, ad: ' satış ' }],
        [SATIS, { ...SATIS }],
        [{ ...SATIS, adimlar: [SATIS.adimlar[0]] }],
        [{ ...SATIS, ad: '   ' }],
        [{ ...SATIS, adimlar: [SATIS.adimlar[0], { yol: 'siparisler', ad: 'X', simge: 'list' }] }],
      ];
      for (const [i, akislar] of bozuklar.entries()) assert.equal((await yaz(akislar, null)).statusCode, 400, String(i));
      assert.deepEqual(await satirlar(), []);
      const cevap = await yaz([{ ...SATIS, ad: '  Satış  ' }], null);
      assert.equal(cevap.statusCode, 200, cevap.body);
      assert.deepEqual(cevap.json(), { akislar: [SATIS] });
    });

    test('aynı sayfa bir akışta iki adım olabilir; en az iki farklı sayfa şartı iletisiyle 400 (4312)', async () => {
      const TEKRAR = { ...SATIS, adimlar: [SATIS.adimlar[0], SATIS.adimlar[1], { ...SATIS.adimlar[0], ad: 'ORN-Teklif 2' }] };
      const cevap = await yaz([TEKRAR], null);
      assert.equal(cevap.statusCode, 200, cevap.body);
      assert.deepEqual((await oku()).json(), { akislar: [TEKRAR] });
      const tek = await yaz([{ ...SATIS, adimlar: [SATIS.adimlar[0], SATIS.adimlar[0]] }], [TEKRAR]);
      assert.equal(tek.statusCode, 400);
      assert.deepEqual(tek.json(), { kod: 'DOGRULAMA', mesaj: '"Satış" akışında en az iki farklı sayfa olmalı.', alan: 'akislar.0.adimlar' });
      assert.deepEqual((await oku()).json(), { akislar: [TEKRAR] });
    });

    test('saklı tanım bugünkü şemaya uymuyorsa okunurken varsayılan (null) geçer', async () => {
      await vt().tx((db) => ayarDegeriniYaz(db, 'kabuk.is-akislari', [{ ad: 'eski biçim' }], yoneticiId));
      assert.deepEqual((await oku()).json(), { akislar: null });
    });
  });

  describe('kurum logosu', () => {
    // Tarayıcının yeniden çizdiği biçimde 1x1 PNG: IHDR, IDAT, IEND.
    const PNG_BAYT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
    const PNG = `data:image/png;base64,${PNG_BAYT}`;
    const logoOku = (cerez: string | null = yonetici) => istek(cerez, 'GET', '/kurum-logosu');
    const logoYaz = (logo: unknown, cerez: string | null = yonetici) => istek(cerez, 'POST', '/kurum-logosu/degistir', { logo });

    test('her oturum okur, yalnız ayar yazan değiştirir; oturumsuz 401; satır listeye ve genel uca girmez', async () => {
      assert.deepEqual((await logoOku()).json(), { logo: null });
      assert.equal((await logoOku(null)).statusCode, 401);
      assert.equal((await logoYaz(PNG, null)).statusCode, 401);
      for (const { rol, cerez } of bayraksizlar) assert.equal((await logoYaz(PNG, cerez)).statusCode, 403, rol.ad);
      assert.deepEqual(await satirlar(), []);
      const yazilan = await logoYaz(PNG);
      assert.equal(yazilan.statusCode, 200, yazilan.body);
      assert.deepEqual(yazilan.json(), { logo: PNG });
      for (const { rol, cerez } of bayraksizlar) assert.deepEqual((await logoOku(cerez)).json(), { logo: PNG }, rol.ad);
      assert.equal((await listedeki('kabuk.logo')), undefined);
      assert.equal((await degistir(PNG, yonetici, 'kabuk.logo')).statusCode, 404);
    });

    test('kaldırmak satırı siler; biçimsiz ve büyük resim 400; bozuk saklanan değer resim olarak verilmez', async () => {
      assert.equal((await logoYaz(PNG)).statusCode, 200);
      assert.equal((await logoYaz(null)).statusCode, 200);
      assert.deepEqual(await satirlar(), []);
      assert.deepEqual((await logoOku()).json(), { logo: null });
      for (const kotu of ['data:image/svg+xml;base64,PHN2Zz4=', 'javascript:alert(1)', `data:image/png;base64,${'A'.repeat(200_000)}`, 5]) {
        assert.equal((await logoYaz(kotu)).statusCode, 400, String(kotu).slice(0, 30));
      }
      assert.deepEqual(await satirlar(), []);
      await vt().tx((db) => ayarDegeriniYaz(db, 'kabuk.logo', 'data:text/html,<p>', yoneticiId));
      assert.deepEqual((await logoOku()).json(), { logo: null });
    });

    test('giriş logosu oturumsuz okunur ve yalnız yüklenen görseldir; logo ucu oturumlu kalır; yokken 204', async () => {
      const girisOku = () => istek(null, 'GET', '/giris-logosu');
      assert.equal((await girisOku()).statusCode, 204);
      assert.equal((await logoYaz(PNG)).statusCode, 200);
      assert.equal((await logoOku(null)).statusCode, 401);
      const okunan = await girisOku();
      assert.equal(okunan.statusCode, 200, okunan.body);
      assert.equal(okunan.headers['content-type'], 'image/png');
      assert.deepEqual(okunan.rawPayload, Buffer.from(PNG_BAYT, 'base64'));
      assert.equal(okunan.headers['cache-control'], 'private, no-store');
      assert.equal(okunan.headers['x-content-type-options'], 'nosniff');
      assert.equal(okunan.headers['content-security-policy'], "default-src 'none'; sandbox");
      assert.match(String(okunan.headers['content-disposition']), /filename="giris-logosu\.png"/);
      assert.equal((await logoYaz(null)).statusCode, 200);
      assert.equal((await girisOku()).statusCode, 204);
      // Tür baytlarla doğrulanır: resim adıyla gelen başka içerik ve türü tutmayan resim reddedilir, kopya yazılmaz.
      const ham = Buffer.from(PNG_BAYT, 'base64');
      const parca = (tur: string, veri: Buffer) => {
        const uzunluk = Buffer.alloc(4); uzunluk.writeUInt32BE(veri.length);
        const govde = Buffer.concat([Buffer.from(tur, 'latin1'), veri]);
        const saglama = Buffer.alloc(4); saglama.writeUInt32BE(crc32(govde));
        return Buffer.concat([uzunluk, govde, saglama]);
      };
      const ihdrSonu = 8 + 25;
      const metinli = Buffer.concat([ham.subarray(0, ihdrSonu), parca('tEXt', Buffer.from('Yorum\0<script>alert(1)</script>')), ham.subarray(ihdrSonu)]);
      const buyuk = Buffer.from(ham); buyuk.writeUInt32BE(4000, 16);
      const veri = (b: Buffer, tur = 'png') => `data:image/${tur};base64,${b.toString('base64')}`;
      const kotuler = [
        veri(Buffer.from('<script>alert(1)</script>')),
        veri(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]), 'jpeg'),
        veri(Buffer.concat([ham, Buffer.from('<?php gizli ?>')])),
        veri(metinli),
        veri(buyuk),
        veri(ham.subarray(0, ham.length - 4)),
      ];
      for (const kotu of kotuler) assert.equal((await logoYaz(kotu)).statusCode, 400, kotu.slice(0, 60));
      assert.equal((await girisOku()).statusCode, 204);
      // Kopya yalnız yüklemede yazılır: logo kaydına doğrudan yazılan değer giriş ekranına çıkmaz.
      await vt().tx((db) => ayarDegeriniYaz(db, 'kabuk.logo', PNG, yoneticiId));
      assert.equal((await girisOku()).statusCode, 204);
    });
  });

  describe('karşılama', () => {
    const oku = (cerez: string | null = yonetici) => istek(cerez, 'GET', '/karsilama');
    const METIN = 'kabuk.karsilama-metni';

    test('her oturum varsayılanla okur; oturumsuz 401; yalnız ayar yazan değiştirir ve değişiklik okunana yansır', async () => {
      const varsayilan = {
        acik: true, metin: 'Hoş geldin, iyi mesailer', geceMetni: 'İyi akşamlar, iyi mesailer', gunduzBaslangic: 6, geceBaslangic: 18,
        sozAcik: true, gunNotuAcik: true, ramazanBayrami: null, kurbanBayrami: null,
      };
      assert.deepEqual({
        acik: varsayilanDeger('kabuk.karsilama'),
        metin: varsayilanDeger(METIN),
        geceMetni: varsayilanDeger('kabuk.karsilama-gece-metni'),
        gunduzBaslangic: varsayilanDeger('kabuk.gunduz-baslangic'),
        geceBaslangic: varsayilanDeger('kabuk.gece-baslangic'),
        sozAcik: varsayilanDeger('kabuk.karsilama-soz'),
        gunNotuAcik: varsayilanDeger('kabuk.karsilama-gun-notu'),
        ramazanBayrami: null,
        kurbanBayrami: null,
      }, varsayilan);
      // Bayram günleri boş başlar: yönetici girmeden karşılama bayram notu çıkarmaz.
      assert.deepEqual([varsayilanDeger('kabuk.karsilama-ramazan'), varsayilanDeger('kabuk.karsilama-kurban')], ['', '']);
      assert.equal((await oku(null)).statusCode, 401);
      for (const { rol, cerez } of bayraksizlar) {
        const cevap = await oku(cerez);
        assert.equal(cevap.statusCode, 200, `${rol.ad}: ${cevap.body}`);
        assert.deepEqual(cevap.json(), varsayilan, rol.ad);
        assert.equal((await degistir('Başka', cerez, METIN)).statusCode, 403, rol.ad);
      }
      assert.deepEqual(await satirlar(), []);
      assert.equal((await degistir('  Kolay gelsin ', yonetici, METIN)).statusCode, 200);
      assert.equal((await degistir(false, yonetici, 'kabuk.karsilama')).statusCode, 200);
      for (const { rol, cerez } of bayraksizlar) assert.deepEqual((await oku(cerez)).json(), { ...varsayilan, acik: false, metin: 'Kolay gelsin' }, rol.ad);
      assert.equal((await listedeki(METIN))?.deger, 'Kolay gelsin');
    });

    test('gündüz ve gece saati yalnız ayar yazanca 0-23 tam sayı olarak değişir; boşaltılan saat varsayılana döner', async () => {
      for (const { rol, cerez } of bayraksizlar) {
        assert.equal((await degistir(20, cerez, 'kabuk.gece-baslangic')).statusCode, 403, rol.ad);
      }
      for (const kotu of [24, -1, 6.5, '7', true]) {
        const cevap = await degistir(kotu, yonetici, 'kabuk.gunduz-baslangic');
        assert.equal(cevap.statusCode, 400, `${JSON.stringify(kotu)}: ${cevap.body}`);
      }
      assert.deepEqual(await satirlar(), []);
      assert.equal((await degistir(7, yonetici, 'kabuk.gunduz-baslangic')).statusCode, 200);
      assert.equal((await degistir(20, yonetici, 'kabuk.gece-baslangic')).statusCode, 200);
      assert.equal((await degistir('Gece de kolay gelsin', yonetici, 'kabuk.karsilama-gece-metni')).statusCode, 200);
      const okunan = (await oku(bayraksizlar[0]?.cerez ?? yonetici)).json() as Record<string, unknown>;
      assert.deepEqual([okunan.gunduzBaslangic, okunan.geceBaslangic, okunan.geceMetni], [7, 20, 'Gece de kolay gelsin']);
      assert.equal((await degistir(null, yonetici, 'kabuk.gunduz-baslangic')).statusCode, 200);
      assert.equal(((await oku()).json() as Record<string, unknown>).gunduzBaslangic, 6);
    });

    test('2232: bayram günleri gg.aa.yyyy aralığıyla yazılır ve ISO gün olarak okunur; hatalı biçim 400; boşaltılan bayram null okunur', async () => {
      for (const { rol, cerez } of bayraksizlar) {
        assert.equal((await degistir('20.03.2026 - 22.03.2026', cerez, 'kabuk.karsilama-ramazan')).statusCode, 403, rol.ad);
      }
      for (const kotu of ['2026-03-20', '31.02.2026', '22.03.2026 - 20.03.2026', '01.03.2026 - 30.03.2026', 5]) {
        const cevap = await degistir(kotu, yonetici, 'kabuk.karsilama-kurban');
        assert.equal(cevap.statusCode, 400, `${JSON.stringify(kotu)}: ${cevap.body}`);
      }
      assert.deepEqual(await satirlar(), []);
      assert.equal((await degistir(' 20.03.2026 - 22.03.2026 ', yonetici, 'kabuk.karsilama-ramazan')).statusCode, 200);
      assert.equal((await degistir('27.05.2026', yonetici, 'kabuk.karsilama-kurban')).statusCode, 200);
      assert.equal((await degistir(false, yonetici, 'kabuk.karsilama-soz')).statusCode, 200);
      const okunan = (await oku(bayraksizlar[0]?.cerez ?? yonetici)).json() as Record<string, unknown>;
      assert.deepEqual([okunan.ramazanBayrami, okunan.kurbanBayrami, okunan.sozAcik, okunan.gunNotuAcik],
        [{ bas: '2026-03-20', bit: '2026-03-22' }, { bas: '2026-05-27', bit: '2026-05-27' }, false, true]);
      assert.equal((await degistir('', yonetici, 'kabuk.karsilama-ramazan')).statusCode, 200);
      assert.equal(((await oku()).json() as Record<string, unknown>).ramazanBayrami, null);
    });

    test('boş, sınırı aşan ve metin olmayan karşılama metni 400 ile reddedilir ve değeri değiştirmez', async () => {
      for (const kotu of ['', '   ', 'a'.repeat(121), 5, null, true]) {
        const cevap = await degistir(kotu, yonetici, METIN);
        assert.equal(cevap.statusCode, 400, `${JSON.stringify(kotu).slice(0, 20)}: ${cevap.body}`);
      }
      assert.deepEqual(await satirlar(), []);
      assert.equal((await degistir('a'.repeat(120), yonetici, METIN)).statusCode, 200);
    });
  });

  describe('kurum adı', () => {
    const oku = (cerez: string | null = yonetici) => istek(cerez, 'GET', '/kurum');
    const ANAHTAR = 'kabuk.kurum-adi';

    test('firma adı boş başlar; her oturum okur; oturumsuz 401; yalnız ayar yazan değiştirir; uzun ad reddedilir, boş ad girilmemiş sayılır', async () => {
      assert.equal(varsayilanDeger(ANAHTAR), '');
      assert.equal((await oku(null)).statusCode, 401);
      for (const { rol, cerez } of bayraksizlar) {
        const cevap = await oku(cerez);
        assert.equal(cevap.statusCode, 200, `${rol.ad}: ${cevap.body}`);
        assert.deepEqual(cevap.json(), { ad: '' }, rol.ad);
        assert.equal((await degistir('Başka', cerez, ANAHTAR)).statusCode, 403, rol.ad);
      }
      for (const kotu of ['a'.repeat(81), 5, null]) assert.equal((await degistir(kotu, yonetici, ANAHTAR)).statusCode, 400, String(kotu));
      assert.deepEqual(await satirlar(), []);
      assert.equal((await degistir('  ', yonetici, ANAHTAR)).statusCode, 200);
      assert.deepEqual((await oku()).json(), { ad: '' });
      assert.equal((await degistir(' Deneme Atölyesi ', yonetici, ANAHTAR)).statusCode, 200);
      for (const { rol, cerez } of bayraksizlar) assert.deepEqual((await oku(cerez)).json(), { ad: 'Deneme Atölyesi' }, rol.ad);
    });

    test('2002: giriş ekranı firma adını oturumsuz okur; cevapta yalnız ad vardır, kurumun öteki ayarları sızmaz', async () => {
      const girisAdi = (cerez: string | null) => istek(cerez, 'GET', '/giris-kurum-adi');
      assert.equal((await degistir('Giris Deneme Atolye', yonetici, ANAHTAR)).statusCode, 200);
      assert.equal((await degistir('Kurum ici karsilama', yonetici, 'kabuk.karsilama-metni')).statusCode, 200);
      for (const cerez of [null, yonetici]) {
        const cevap = await girisAdi(cerez);
        assert.equal(cevap.statusCode, 200, cevap.body);
        assert.deepEqual(cevap.json(), { ad: 'Giris Deneme Atolye' });
        assert.ok(!cevap.body.includes('karsilama'), 'karşılama metni giriş cevabında yok');
      }
      assert.equal((await istek(null, 'POST', '/giris-kurum-adi')).statusCode, 404);
    });

    test('2175: giriş sesi varsayılan kapalı; giriş ekranı oturumsuz okur, cevapta yalnız açık/kapalı; yalnız ayar yazan değiştirir', async () => {
      const ANAHTAR_SES = 'kabuk.giris-sesi';
      const sesOku = (cerez: string | null) => istek(cerez, 'GET', '/giris-sesi');
      assert.equal(varsayilanDeger(ANAHTAR_SES), false);
      assert.deepEqual((await sesOku(null)).json(), { acik: false, duzey: 70 });
      for (const { rol, cerez } of bayraksizlar) assert.equal((await degistir(true, cerez, ANAHTAR_SES)).statusCode, 403, rol.ad);
      assert.equal((await degistir('evet', yonetici, ANAHTAR_SES)).statusCode, 400);
      assert.equal((await degistir(true, yonetici, ANAHTAR_SES)).statusCode, 200);
      for (const cerez of [null, yonetici]) {
        const cevap = await sesOku(cerez);
        assert.equal(cevap.statusCode, 200, cevap.body);
        assert.deepEqual(cevap.json(), { acik: true, duzey: 70 });
      }
      assert.equal((await istek(null, 'POST', '/giris-sesi')).statusCode, 404);
    });

    test('2230b: giriş sesi düzeyi listeden (%10-%100); listede olmayan reddedilir; yalnız ayar yazan değiştirir; giriş ekranı sayı okur', async () => {
      const ANAHTAR_DUZEY = 'kabuk.giris-sesi-duzeyi';
      assert.equal(varsayilanDeger(ANAHTAR_DUZEY), '70');
      for (const { rol, cerez } of bayraksizlar) assert.equal((await degistir('30', cerez, ANAHTAR_DUZEY)).statusCode, 403, rol.ad);
      for (const yanlis of ['0', '35', '110', 30, 'yuksek']) assert.equal((await degistir(yanlis, yonetici, ANAHTAR_DUZEY)).statusCode, 400, String(yanlis));
      assert.equal((await degistir('30', yonetici, ANAHTAR_DUZEY)).statusCode, 200);
      assert.equal((await istek(null, 'GET', '/giris-sesi')).json().duzey, 30);
    });
  });

  describe('hareket dili ve açılış', () => {
    const HEPSI_ACIK = { 'grafik-hareket': true, 'deger-balonu': true, dalga: true, 'pencere-kayma': true, 'pencere-cekme': true, 'sekme-cizgi': true, 'menu-gecis': true, 'bildirim-kayma': true, 'tablo-iskelet': true, 'kopyala': true, 'canli-vurgu': true, 'yukleme-cizgisi': true, 'hata-odagi': true, 'toplu-islem': true, 'kisayol-yardimi': true, 'kaydedildi': true, 'yapiskan-baslik': true, 'takilma-korumasi': true };
    const oku = (cerez: string | null = yonetici) => istek(cerez, 'GET', '/gorunum');

    test('her oturum varsayılanı okur; oturumsuz 401; yalnız ayar yazan değiştirir; listede olmayan değer reddedilir', async () => {
      assert.equal((await oku(null)).statusCode, 401);
      for (const { rol, cerez } of bayraksizlar) {
        const cevap = await oku(cerez);
        assert.equal(cevap.statusCode, 200, `${rol.ad}: ${cevap.body}`);
        assert.deepEqual(cevap.json(), { hareket: 'orta', acilis: 'yok', acilisSuresi: 2, gecisHizi: 'normal', etkiler: HEPSI_ACIK }, rol.ad);
        assert.equal((await degistir('ultra', cerez, 'kabuk.hareket')).statusCode, 403, rol.ad);
      }
      for (const kotu of ['', 'hizli', 'Ultra', 5, null, true]) {
        assert.equal((await degistir(kotu, yonetici, 'kabuk.hareket')).statusCode, 400, String(kotu));
        assert.equal((await degistir(kotu, yonetici, 'kabuk.acilis')).statusCode, 400, String(kotu));
      }
      assert.deepEqual(await satirlar(), []);
      const yazilan = await degistir('ultra', yonetici, 'kabuk.hareket');
      assert.equal(yazilan.statusCode, 200);
      assert.equal((yazilan.json() as { tur: string }).tur, 'secim');
      assert.equal((await degistir('rastgele', yonetici, 'kabuk.acilis')).statusCode, 200);
      for (const kotu of [0.4, 5.1, 1.25, 'iki']) assert.equal((await degistir(kotu, yonetici, 'kabuk.acilis-suresi')).statusCode, 400, String(kotu));
      for (const kotu of ['', 'ultra', 'Hizli']) assert.equal((await degistir(kotu, yonetici, 'kabuk.gecis-hizi')).statusCode, 400, kotu);
      assert.equal((await degistir(3.5, yonetici, 'kabuk.acilis-suresi')).statusCode, 200);
      assert.equal((await degistir('yavas', yonetici, 'kabuk.gecis-hizi')).statusCode, 200);
      // Kart 2086: etkiler tek tek kapanır; boolean dışı değer reddedilir.
      for (const kotu of ['', 'acik', 1, null]) assert.equal((await degistir(kotu, yonetici, 'kabuk.etki-dalga')).statusCode, 400, String(kotu));
      assert.equal((await degistir(false, yonetici, 'kabuk.etki-dalga')).statusCode, 200);
      assert.equal((await degistir(false, yonetici, 'kabuk.etki-toplu-islem')).statusCode, 200);
      assert.equal((await degistir(false, yonetici, 'kabuk.etki-takilma-korumasi')).statusCode, 200);
      for (const { rol, cerez } of bayraksizlar) {
        assert.deepEqual((await oku(cerez)).json(), { hareket: 'ultra', acilis: 'rastgele', acilisSuresi: 3.5, gecisHizi: 'yavas', etkiler: { ...HEPSI_ACIK, dalga: false, 'toplu-islem': false, 'takilma-korumasi': false } }, rol.ad);
      }
    });

    test('5367: kalkan beş etkinin kayıtlı satırı okumayı bozmaz; açık kalmış eski sekmenin yazısı yenileme ister, öteki anahtar kaydolur', async () => {
      for (const ad of ['gantt-yardim', 'gantt-kayma', 'durdur-basili', 'hizli-artis', 'satir-kaydirma']) {
        await vt().sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, 'false', $2)", [`kabuk.etki-${ad}`, yoneticiId]);
        const ret = await degistir(true, yonetici, `kabuk.etki-${ad}`);
        assert.equal(ret.statusCode, 404, ad);
        assert.match((ret.json() as { mesaj: string }).mesaj, /Sayfayı yenileyin/);
      }
      assert.deepEqual((await oku()).json().etkiler, HEPSI_ACIK);
      assert.equal((await degistir(false, yonetici, 'kabuk.etki-kopyala')).statusCode, 200);
      assert.deepEqual((await oku()).json().etkiler, { ...HEPSI_ACIK, kopyala: false });
      assert.equal((await istek(yonetici, 'GET', '/ayarlar')).statusCode, 200);
    });
  });
});
