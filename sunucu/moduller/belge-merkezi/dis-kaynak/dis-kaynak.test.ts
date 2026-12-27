// 4886 D4b: mevzuat ve standart kayıtları gerçek roller, gerçek giriş ve gerçek PostgreSQL ile.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { aramaSade, basDeseni, icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { DisKaynakAyrintisi, DisKaynaklarCevabi } from '#paylasilan/sozlesme/dis-kaynak.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { belgeTakipGunleri, kayitAramaKaynaklari } from '../disari.ts';
import { ILETILER, ayEkle } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
const ROLLER = { kalite: 'kalite', operator: 'operator', satis: 'satis' } as const;
type Kisi = 'yon' | keyof typeof ROLLER;
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
type A = DisKaynakAyrintisi;
const BUGUN = tesisGunu(Date.now()); // saat-serbest: kontrol günü sunucunun bugününe bakar
const gunEkle = (n: number): string => new Date(Date.parse(`${BUGUN}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('mevzuat ve standart (4886 D4b)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerez = {} as Record<Kisi, string>;
  const kim = {} as Record<Kisi, number>;
  let bolumId = 0;
  let sira = 0;
  const vt = () => ortam!.vt;

  const istek = (kisi: Kisi, method: 'GET' | 'POST', url: string, payload?: object, kimlik: string = randomUUID()): Promise<Cevap> =>
    app.inject({ method, url: `/api${url}`, headers: { cookie: cerez[kisi], [ISTEK_KIMLIGI_BASLIGI]: kimlik }, ...(payload === undefined ? {} : { payload }) });
  async function tamam<T>(p: Promise<Cevap>): Promise<T> {
    const r = await p;
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as T;
  }
  async function ret(durum: number, p: Promise<Cevap>, ileti?: string): Promise<void> {
    const r = await p;
    assert.equal(r.statusCode, durum, r.body);
    if (ileti !== undefined) assert.equal((r.json() as { mesaj: string }).mesaj, ileti);
  }
  const bilgi = (ek: object = {}) => {
    sira += 1;
    return { tur: 'kanun', numara: `ORN-${String(sira)}`, ad: `ORN-Kanun ${String(sira)}`, yayimlayan: 'ORN-Kurum', baglanti: 'https://ornek.test/metin', yayin: 'ORN-RG 1', bolumler: [bolumId], aralikAy: 6, ...ek };
  };
  const ekle = (ek: object = {}, kisi: Kisi = 'kalite') => istek(kisi, 'POST', '/dis-kaynaklar', { bilgi: bilgi(ek) });
  const ac = (ek: object = {}) => tamam<A>(ekle(ek));
  const komut = (a: A, ad: string, g: object, kisi: Kisi = 'kalite', kimlik?: string) => istek(kisi, 'POST', `/dis-kaynaklar/${String(a.kaynak.id)}/${ad}`, { surum: a.kaynak.surum, ...g }, kimlik);
  const kontrol = (a: A, g: object = {}, kisi: Kisi = 'kalite', kimlik?: string) => komut(a, 'kontrol', { sonuc: 'ayni', tarih: BUGUN, aciklama: null, ...g }, kisi, kimlik);
  const oku = (id: number, kisi: Kisi = 'operator') => tamam<A>(istek(kisi, 'GET', `/dis-kaynaklar/${String(id)}`));
  const sayac = async (kisi: Kisi) => (await tamam<Record<string, number>>(istek(kisi, 'GET', '/yonetim-belgeleri/menu-sayaclari'))).sablonlar ?? 0;
  // Kayıt gününü geriye almak: "hiç bakılmamış" süresi kayıttan sayılır.
  const eskit = (id: number, gun: string) => ortam!.sahip.sorgu(`UPDATE belge_merkezi_dis_kaynak SET olusturma = $2::timestamptz WHERE id = $1`, [id, `${gun}T09:00:00+03:00`]);
  const kisitDuser = (sql: string, id: number, kisit: string) => assert.rejects(ortam!.sahip.sorgu(sql, [id]), (h: { constraint?: string }) => h.constraint === kisit);

  before(async () => {
    ortam = await testVeritabaniKur('diskaynak');
    app = await uygulamaKur({ vt: vt(), ayar: ortam.ayar, kimlik: kimlikCozucu(vt()), denetle: denetimYaz, tekrar: tekrarDeposu });
    const rol = new Map((await vt().sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')).map((r) => [r.kod, r.id]));
    for (const k of ['yon', ...Object.keys(ROLLER)] as Kisi[]) {
      kim[k] = await vt().tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `ORN-${k}`, kullaniciAdi: `dk-${k}`, parola: PAROLA });
        if (k !== 'yon') { await rolAta(db, kim.yon, id, rol.get(ROLLER[k])!); await rolAl(db, kim.yon, id, rol.get('yonetici')!); }
        return id;
      });
      const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `dk-${k}`, parola: PAROLA } });
      assert.equal(r.statusCode, 200, r.body);
      cerez[k] = String(r.headers['set-cookie']).split(';')[0]!;
    }
    bolumId = (await tamam<{ kategoriler: { id: number }[] }>(istek('yon', 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'URT', ad: 'ORN-Üretim' }))).kategoriler[0]!.id;
  });
  after(async () => {
    await app.close();
    await ortam?.kaldir();
  });

  test('herkes okur, yalnız hazırlayabilen yazar; olmayan kayıt ve bölüm geçmez', async () => {
    const a = await ac({ baglanti: null, numara: ' ', aralikAy: null });
    const o = await oku(a.kaynak.id);
    assert.deepEqual([o.hazirlar, o.kaynak.numara, o.baglanti, o.bolumAdlari], [false, null, null, ['ORN-Üretim']]);
    assert.equal((await tamam<DisKaynaklarCevabi>(istek('operator', 'GET', '/dis-kaynaklar'))).kaynaklar.some((x) => x.id === a.kaynak.id), true);
    await ret(403, ekle({}, 'operator'));
    for (const [ad, g] of [['bilgi', { bilgi: bilgi() }], ['kontrol', { sonuc: 'ayni', tarih: BUGUN, aciklama: null }], ['etki', { aciklama: 'x' }], ['kaldir', { neden: 'x' }]] as const) await ret(403, komut(a, ad, g, 'operator'));
    await ret(404, istek('operator', 'GET', '/dis-kaynaklar/999999'), ILETILER.yok);
    await ret(400, ekle({ bolumler: [bolumId, 999_999] }), ILETILER.bolumYok);
  });

  test('madde 11: çalıştırılabilir bağlantı ne eklenir ne sonradan yazılır; veritabanı da almaz', async () => {
    const a = await ac();
    for (const baglanti of ['javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'ornek.test']) {
      await ret(400, ekle({ baglanti }));
      await ret(400, komut(a, 'bilgi', { bilgi: bilgi({ baglanti }) }));
    }
    assert.equal((await oku(a.kaynak.id)).baglanti, 'https://ornek.test/metin');
    await kisitDuser(`UPDATE belge_merkezi_dis_kaynak SET baglanti = 'javascript:x' WHERE id = $1`, a.kaynak.id, 'belge_merkezi_dis_kaynak_baglanti');
  });

  test('aynı türde aynı numara ikinci kez açılmaz (boşluk ve harf farkıyla da); başka türde ve kaldırılınca açılır', async () => {
    const a = await ac({ numara: 'ORN İş 77' });
    await ret(409, ekle({ numara: 'orn iş77' }), ILETILER.numaraDolu);
    await ac({ numara: 'ORN İş 77', tur: 'teblig' });
    const b = await ac();
    await ret(409, komut(b, 'bilgi', { bilgi: bilgi({ numara: 'ORN İŞ 77' }) }), ILETILER.numaraDolu);
    await tamam(komut(a, 'kaldir', { neden: 'ORN-Yürürlükten kalktı' }));
    await ac({ numara: 'ORN İş 77' });
  });

  test('madde 10: kontrol çift dokunuşta bir kez yazılır; eski sayfadan ikinci kontrol 409', async () => {
    const a = await ac();
    const kimlik = randomUUID();
    const [x, y] = await Promise.all([kontrol(a, {}, 'kalite', kimlik), kontrol(a, {}, 'kalite', kimlik)]);
    assert.ok([x, y].some((r) => r.statusCode === 200), `${x.body} ${y.body}`);
    await tamam(kontrol(a, {}, 'kalite', kimlik));
    await ret(409, kontrol(a));
    const s = await oku(a.kaynak.id);
    assert.equal(s.kontroller.length, 1);
    assert.deepEqual([s.kontroller[0]!.kisi, s.kontroller[0]!.tarih, s.kaynak.sonKontrol, s.kaynak.sonrakiKontrol], ['ORN-kalite', BUGUN, BUGUN, ayEkle(BUGUN, 6)]);
    // İki kişi aynı anda, ayrı istekle: biri yazar, öteki sayfayı yeniler.
    const b = await ac();
    assert.deepEqual((await Promise.all([kontrol(b), kontrol(b, {}, 'yon')])).map((r) => r.statusCode).toSorted(), [200, 409]);
    assert.equal((await oku(b.kaynak.id)).kontroller.length, 1);
  });

  test('madde 10: gelecekteki ve son kontrolden önceki tarih, notsuz "değişmiş" yazılmaz', async () => {
    const a = await ac();
    await ret(400, kontrol(a, { tarih: gunEkle(1) }), ILETILER.gelecek);
    await ret(400, kontrol(a, { sonuc: 'degismis' }), ILETILER.neDegisti);
    const b = await tamam<A>(kontrol(a, { tarih: gunEkle(-3) }));
    await ret(400, kontrol(b, { tarih: gunEkle(-4) }), ILETILER.oncekinden);
    assert.equal((await oku(a.kaynak.id)).kontroller.length, 1);
  });

  test('madde 10: hiç bakılmamışta süre kayıt gününden; geçen kontrol yalnız hazırlayanın sayacında; kontrol sayacı düşürür; aralıksız kayıt hiç geçmez', async () => {
    const once = await sayac('kalite');
    const a = await ac({ aralikAy: 1 });
    const b = await ac({ aralikAy: null });
    for (const x of [a, b]) await eskit(x.kaynak.id, '2025-01-31');
    const o = await oku(a.kaynak.id);
    assert.deepEqual([o.kaynak.sonrakiKontrol, o.kaynak.gecti], ['2025-02-28', true]);
    assert.deepEqual([(await oku(b.kaynak.id)).kaynak.sonrakiKontrol, (await oku(b.kaynak.id)).kaynak.gecti], [null, false]);
    assert.deepEqual([await sayac('kalite'), await sayac('operator')], [once + 1, 0]);
    const takip = await vt().tx((db) => belgeTakipGunleri(db, { id: kim.operator, islemler: ['belge-merkezi.yonetim-oku'] }));
    assert.deepEqual(takip.filter((t) => t.id === a.kaynak.id || t.id === b.kaynak.id).map((t) => [t.tur, t.gun, t.gecti]), [['mevzuat', '2025-02-28', true]]);
    assert.deepEqual(await vt().tx((db) => belgeTakipGunleri(db, { id: kim.operator, islemler: [] })), []);
    await tamam(kontrol(a));
    assert.equal(await sayac('kalite'), once);
  });

  test('değişmişse etki işareti kalır, "aynı" kontrolü kapatmaz; değerlendirme bir kez yazılır ve yeni değişiklikte yeniden açılır', async () => {
    let a = await tamam<A>(kontrol(await ac(), { sonuc: 'degismis', aciklama: 'ORN-Madde 5' }));
    assert.equal(a.kaynak.etkiBekliyor, true);
    a = await tamam<A>(kontrol(a));
    assert.equal(a.kaynak.etkiBekliyor, true);
    a = await tamam<A>(komut(a, 'etki', { aciklama: 'ORN-Talimat yenilenecek' }));
    assert.deepEqual([a.kaynak.etkiBekliyor, a.kaynak.sonKontrol, a.kontroller.map((k) => k.sonuc)], [false, BUGUN, ['etki', 'ayni', 'degismis']]);
    await ret(409, komut(a, 'etki', { aciklama: 'ORN' }), ILETILER.etkiYok);
    a = await tamam<A>(kontrol(a, { sonuc: 'degismis', aciklama: 'ORN-Madde 6' }));
    assert.equal(a.kaynak.etkiBekliyor, true);
  });

  test('madde 17: kontrol değişmez, silinmez, boşaltılmaz; kaldırılan kayıt kontrolleriyle okunur, yazılmaz ve takipten çıkar', async () => {
    const a = await tamam<A>(kontrol(await ac(), { sonuc: 'degismis', aciklama: 'ORN' }));
    const id = a.kontroller[0]!.id;
    const KISIT = 'belge_merkezi_dis_kaynak_kontrolu_degismez';
    await kisitDuser(`UPDATE belge_merkezi_dis_kaynak_kontrolu SET sonuc = 'ayni' WHERE id = $1`, id, KISIT);
    await kisitDuser('DELETE FROM belge_merkezi_dis_kaynak_kontrolu WHERE id = $1', id, KISIT);
    await assert.rejects(ortam!.sahip.sorgu('TRUNCATE belge_merkezi_dis_kaynak_kontrolu'), (h: { constraint?: string }) => h.constraint === KISIT);
    await kisitDuser('DELETE FROM belge_merkezi_dis_kaynak WHERE id = $1', a.kaynak.id, 'belge_merkezi_dis_kaynak_kontrolu_kaynak');
    const k = await tamam<A>(komut(a, 'kaldir', { neden: 'ORN-Kalktı' }));
    assert.deepEqual([k.kaynak.durum, k.kaynak.etkiBekliyor, k.kaynak.sonrakiKontrol, k.kaldirma?.neden, k.kaldirma?.kaldiran, k.kontroller.length], ['kaldirildi', false, null, 'ORN-Kalktı', 'ORN-kalite', 1]);
    await ret(409, kontrol(k), ILETILER.kaldirildi);
    await ret(409, komut(k, 'kaldir', { neden: 'x' }), ILETILER.kaldirildi);
  });

  test('madde 8: genel arama numara ve addan bulur ("tezgah" "Tezgâh"ı); kaldırılan çıkmaz', async () => {
    const a = await ac({ ad: 'ORN-Tezgâh güvenliği', numara: 'ORNX 900' });
    const bul = async (q: string) => (await tamam<{ sonuclar?: { yol: string }[] }>(istek('operator', 'GET', `/arama?q=${encodeURIComponent(q)}`)));
    const yol = `/formlar/mevzuat/${String(a.kaynak.id)}`;
    for (const q of ['tezgah güvenliği', 'ornx 900']) assert.ok(JSON.stringify(await bul(q)).includes(yol), q);
    await tamam(komut(a, 'kaldir', { neden: 'ORN' }));
    assert.equal(JSON.stringify(await bul('ornx 900')).includes(yol), false);
  });

  // Kişinin dört okuma yolunda gördükleri: liste, tek kayıt, genel arama, takip günleri.
  const islemleri = async (kisi: Kisi) => (await tamam<{ kullanici: { islemler: Islem[] } }>(istek(kisi, 'GET', '/oturum'))).kullanici.islemler;
  async function yollar(kisi: Kisi, id: number, numara: string): Promise<Record<string, boolean>> {
    const yol = `/formlar/mevzuat/${String(id)}`;
    const islemler = await islemleri(kisi);
    const tek = await istek(kisi, 'GET', `/dis-kaynaklar/${String(id)}`);
    if (tek.statusCode !== 200) assert.deepEqual([tek.statusCode, (tek.json() as { mesaj: string }).mesaj], [404, ILETILER.yok]);
    return {
      liste: (await tamam<DisKaynaklarCevabi>(istek(kisi, 'GET', '/dis-kaynaklar'))).kaynaklar.some((x) => x.id === id),
      tek: tek.statusCode === 200,
      arama: (await istek(kisi, 'GET', `/arama?q=${encodeURIComponent(numara)}`)).body.includes(yol),
      takip: (await vt().tx((db) => belgeTakipGunleri(db, { id: kim[kisi], islemler }))).some((t) => t.yol === yol),
    };
  }
  const HEPSI = { liste: true, tek: true, arama: true, takip: true };
  const HICBIRI = { liste: false, tek: false, arama: false, takip: false };

  test('CZ-52 müşteri şartnamesi dört okuma yolunda da işlem listesine uyar; öteki türler herkese açıktır', async () => {
    const sart = await ac({ tur: 'musteri-sartnamesi', numara: 'ORNS 501' });
    const std = await ac({ tur: 'standart', numara: 'ORNS 502' });
    for (const [kisi, beklenen] of [['kalite', HEPSI], ['satis', HEPSI], ['yon', HEPSI], ['operator', HICBIRI]] as const) {
      assert.deepEqual(await yollar(kisi, sart.kaynak.id, 'ORNS 501'), beklenen, kisi);
      assert.deepEqual(await yollar(kisi, std.kaynak.id, 'ORNS 502'), HEPSI, kisi);
    }
  });

  test('CZ-52 görünürlük kaydın o anki türündendir: tür değişince ve kayıt kaldırılınca', async () => {
    const a = await ac({ tur: 'musteri-sartnamesi', numara: 'ORNS 601' });
    const std = await tamam<A>(komut(a, 'bilgi', { bilgi: bilgi({ tur: 'standart', numara: 'ORNS 601' }) }));
    assert.deepEqual(await yollar('operator', a.kaynak.id, 'ORNS 601'), HEPSI);
    const geri = await tamam<A>(komut(std, 'bilgi', { bilgi: bilgi({ tur: 'musteri-sartnamesi', numara: 'ORNS 601' }) }));
    assert.deepEqual(await yollar('operator', a.kaynak.id, 'ORNS 601'), HICBIRI);
    await tamam(komut(geri, 'kaldir', { neden: 'ORN' }));
    assert.deepEqual(await yollar('operator', a.kaynak.id, 'ORNS 601'), HICBIRI);
    assert.deepEqual(await yollar('satis', a.kaynak.id, 'ORNS 601'), { liste: true, tek: true, arama: false, takip: false });
  });

  test('CZ-52 arama sınırı görünen kayıtlardan sayılır: öndeki şartnameler arkadaki standardı düşürmez', async () => {
    for (const n of [1, 2, 3]) await ac({ tur: 'musteri-sartnamesi', numara: `ORNA 70${String(n)}`, ad: `ORN-A${String(n)}` });
    const std = await ac({ tur: 'standart', numara: 'ORNA 709', ad: 'ORN-Z' });
    const kaynak = kayitAramaKaynaklari.find((k) => k.tur === 'mevzuat')!;
    const ara = async (kisi: Kisi) => {
      const q = 'orna 70';
      const kullanici = { id: kim[kisi], islemler: await islemleri(kisi) };
      return (await vt().tx((db) => kaynak.ara(db, { q, sade: aramaSade(q), icindeDeseni: icindeDeseni(q), basDeseni: basDeseni(q), sinir: 3, kullanici }))).map((x) => x.anahtar);
    };
    assert.deepEqual(await ara('operator'), [String(std.kaynak.id)]);
    assert.equal((await ara('satis')).includes(String(std.kaynak.id)), false);
    assert.equal((await ara('satis')).length, 3);
  });
});
