import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { rolluGiris } from '#cekirdek/test-yetki.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { GirdilerCevabi, Toplanti, ToplantiAcGovdesi, ToplantiListesiCevabi } from '#paylasilan/sozlesme/toplantilar.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { rfqToplantilari, takvimKayitlari } from './disari.ts';
import { kablola } from '../../kablolama.ts';
import { onayKarari } from '../../test-ortak.ts';
import { isler } from './isler.ts';
import { aksiyonHatirlatmalari, aksiyonuGoreveEsitle } from './servis.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';

const PAROLA = 'dogru-parola-1';
const GUN_MS = 86_400_000;
const gun = (fark: number): string => tesisGunu(Date.now() + fark * GUN_MS);
const an = (g: string, saat: string): string => `${g}T${saat}:00+03:00`;

interface Cevap<T> { durum: number; govde: T }
type Yontem = 'GET' | 'POST' | 'PUT';

describe('toplantılar (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  const c: Record<'yonetici' | 'katilimci' | 'yabanci', string> = { yonetici: '', katilimci: '', yabanci: '' };
  const kisi: Record<'yonetici' | 'katilimci' | 'yabanci', number> = { yonetici: 0, katilimci: 0, yabanci: 0 };
  let projeId = 0;

  async function istek<T>(cerez: string, yontem: Yontem, url: string, payload?: unknown): Promise<Cevap<T>> {
    const cevap = await app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: { cookie: cerez, ...(yontem === 'GET' ? {} : { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }) },
    });
    return { durum: cevap.statusCode, govde: cevap.json() as T };
  }
  async function tamam<T>(cerez: string, yontem: Yontem, url: string, payload?: unknown): Promise<T> {
    const cevap = await istek<T>(cerez, yontem, url, payload);
    assert.equal(cevap.durum, 200, JSON.stringify(cevap.govde));
    return cevap.govde;
  }
  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }
  const bildirimler = (kisiId: number): Promise<{ tur: string; yol: string }[]> =>
    ortam.vt.tx((db) => db.sorgu<{ tur: string; yol: string }>(
      "SELECT tur, yol FROM bildirim_kaydi WHERE kisi_id = $1 AND tur LIKE 'toplantilar.%' ORDER BY id", [kisiId]));

  const govde = (ek: Partial<ToplantiAcGovdesi> = {}): ToplantiAcGovdesi => ({
    baslik: 'Haftalık üretim', tur: 'uretim', baslangic: an(gun(1), '09:30'), bitis: an(gun(1), '10:15'), yer: 'Toplantı salonu',
    konu: { tur: 'serbest' }, katilimcilar: [{ kisiId: kisi.katilimci, zorunlu: true }], gundem: ['Geciken emirler', 'Bakım planı'], epostaGonder: false,
    ...ek,
  });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('toplantilar');
    // 3478: olaylar varsayılan kapalıdır; bu dosya 3478'den önceki gibi açık olaylarla çalışır.
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisi.yonetici = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c.yonetici = await girisCerezi('yonetici');
    const roller = (await tamam<{ roller: { id: number; ad: string }[] }>(c.yonetici, 'GET', '/roller')).roller;
    const operatorRolu = roller.find((r) => r.ad === 'Operatör')!.id;
    for (const ad of ['katilimci', 'yabanci'] as const) {
      kisi[ad] = await ortam.vt.tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        const k = await rolAta(db, kisi.yonetici, id, operatorRolu);
        for (const r of k.roller) if (r.id !== operatorRolu) await rolAl(db, kisi.yonetici, id, r.id);
        return id;
      });
      c[ad] = await girisCerezi(ad);
    }
    projeId = (await ortam.vt.tx((db) => db.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.TOP', 'Deneme proje', $1) RETURNING id", [kisi.yonetici])))!.id;
  });

  after(async () => {
    await app.close();
    await ortam.kaldir();
  });

  test('açılan toplantıyı katılımcı görür ve davet alır; yabancı görmez, katılımcı yazamaz', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde());
    assert.equal(t.durum, 'planlandi');
    assert.deepEqual(t.gundem, ['Geciken emirler', 'Bakım planı']);
    assert.deepEqual(t.katilimcilar.map((k) => [k.kisiId, k.zorunlu]), [[kisi.katilimci, true]]);
    assert.equal(t.konuTuru, 'serbest');
    assert.equal(t.konu, null);

    const kendi = await tamam<Toplanti>(c.katilimci, 'GET', `/toplantilar/${String(t.id)}`);
    assert.equal(kendi.izinler.yaz, false);
    assert.ok((await tamam<ToplantiListesiCevabi>(c.katilimci, 'GET', '/toplantilar')).toplantilar.some((x) => x.id === t.id));
    assert.deepEqual(await bildirimler(kisi.katilimci), [{ tur: 'toplantilar.davet', yol: `/profil/toplantilarim/${String(t.id)}` }]);
    assert.deepEqual(await bildirimler(kisi.yonetici), [], 'yapan kendi davetini almaz');

    // Yabancı: liste veri getirir ama bu toplantı yoktur; ayrıntı 403.
    assert.equal((await istek(c.yabanci, 'GET', `/toplantilar/${String(t.id)}`)).durum, 403);
    assert.ok(!(await tamam<ToplantiListesiCevabi>(c.yabanci, 'GET', '/toplantilar')).toplantilar.some((x) => x.id === t.id));
    assert.equal((await istek(c.katilimci, 'POST', `/toplantilar/${String(t.id)}/kararlar`, { metin: 'Karar' })).durum, 403);
  });

  test('TOP-28: liste toplantıyı açanı ve son değiştireni verir; değişmemişse düzenleyen boştur', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ baslik: 'İz denemesi' }));
    const satir = async (cerez: string) => (await tamam<ToplantiListesiCevabi>(cerez, 'GET', '/toplantilar')).toplantilar.find((x) => x.id === t.id)!;
    const ilk = await satir(c.katilimci);
    assert.equal(ilk.iz?.acan.ad, 'Deneme Yönetici');
    assert.ok(ilk.iz?.acan.zaman);
    assert.equal(ilk.iz?.duzenleyen, null);
    const degistiren = await rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur })(['toplantilar.oku', 'toplantilar.yaz']);
    await tamam(degistiren, 'POST', `/toplantilar/${String(t.id)}/iptal`, { neden: 'Deneme iptali', surum: t.surum });
    const son = await satir(c.katilimci);
    assert.equal(son.iz?.acan.ad, 'Deneme Yönetici');
    assert.equal(son.iz?.duzenleyen?.ad, 'Yetki Denemesi');
  });

  test('toplantilar.yaz göremediği toplantıya yazamaz; düzenlediği ya da katıldığına yazar', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ baslik: 'Yetki denemesi' }));
    const yazar = await rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz']);
    const yol = `/toplantilar/${String(t.id)}`;
    const ret = [
      await istek(yazar, 'POST', `${yol}/kararlar`, { metin: 'Karar' }),
      await istek(yazar, 'POST', `${yol}/aksiyonlar`, { metin: 'Aksiyon', sorumluKisiId: kisi.katilimci, sonTarih: gun(3) }),
      await istek(yazar, 'PUT', yol, { ...govde({ baslik: 'Değişti' }), surum: t.surum }),
      await istek(yazar, 'POST', `${yol}/iptal`, { neden: 'Deneme', surum: t.surum }),
    ];
    assert.deepEqual(ret.map((r) => r.durum), [403, 403, 403, 403]);
    assert.equal((await tamam<Toplanti>(c.yonetici, 'GET', yol)).kararlar.length, 0, 'reddedilen yazma iz bırakmaz');

    // Kendi açtığına yazar (düzenleyen).
    const kendi = await tamam<Toplanti>(yazar, 'POST', '/toplantilar', govde({ baslik: 'Kendi toplantısı' }));
    assert.equal((await istek(yazar, 'POST', `/toplantilar/${String(kendi.id)}/kararlar`, { metin: 'Karar' })).durum, 200);
  });

  test('toplantı tek günlüktür; bitiş başlangıçtan sonra olur; olmayan konu reddedilir', async () => {
    const ertesi = await istek<{ alan?: string }>(c.yonetici, 'POST', '/toplantilar', govde({ baslangic: an(gun(1), '23:30'), bitis: an(gun(2), '00:30') }));
    assert.equal(ertesi.durum, 400);
    assert.equal(ertesi.govde.alan, 'bitis');
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde());
    const gece = await istek<{ alan?: string }>(c.yonetici, 'PUT', `/toplantilar/${String(t.id)}`,
      { ...govde({ baslangic: an(gun(1), '23:30'), bitis: an(gun(2), '00:30') }), surum: t.surum });
    assert.deepEqual([gece.durum, gece.govde.alan], [400, 'bitis'], 'değiştirmede de tek gün');
    const ters = await istek(c.yonetici, 'POST', '/toplantilar', govde({ bitis: an(gun(1), '09:00') }));
    assert.equal(ters.durum, 400);
    const yokProje = await istek(c.yonetici, 'POST', '/toplantilar', govde({ konu: { tur: 'proje', id: 999999 } }));
    assert.ok([409, 422].includes(yokProje.durum), String(yokProje.durum));
  });

  test('değişiklik: eklenen davet, kalan değişiklik, çıkan iptal bildirimi alır; eski sürüm 409', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ katilimcilar: [{ kisiId: kisi.katilimci, zorunlu: true }] }));
    const once = (await bildirimler(kisi.katilimci)).length;
    const yeni = await tamam<Toplanti>(c.yonetici, 'PUT', `/toplantilar/${String(t.id)}`, {
      ...govde(), bitis: an(gun(1), '10:45'), katilimcilar: [{ kisiId: kisi.katilimci, zorunlu: false }, { kisiId: kisi.yabanci, zorunlu: true }], surum: t.surum,
    });
    assert.equal(yeni.surum, t.surum + 1);
    assert.deepEqual((await bildirimler(kisi.katilimci)).slice(once).map((b) => b.tur), ['toplantilar.degisti']);
    assert.deepEqual((await bildirimler(kisi.yabanci)).map((b) => b.tur), ['toplantilar.davet']);
    assert.equal((await tamam<Toplanti>(c.yabanci, 'GET', `/toplantilar/${String(t.id)}`)).id, t.id);

    await tamam(c.yonetici, 'PUT', `/toplantilar/${String(t.id)}`, { ...govde(), katilimcilar: [{ kisiId: kisi.yabanci, zorunlu: true }], surum: yeni.surum });
    assert.deepEqual((await bildirimler(kisi.katilimci)).slice(once).map((b) => b.tur), ['toplantilar.degisti', 'toplantilar.iptal']);
    assert.equal((await istek(c.katilimci, 'GET', `/toplantilar/${String(t.id)}`)).durum, 403, 'çıkarılan kişi artık görmez');

    assert.equal((await istek(c.yonetici, 'PUT', `/toplantilar/${String(t.id)}`, { ...govde(), surum: t.surum })).durum, 409);
  });

  test('yapıldı başlamadan işaretlenmez; işaretlenince değişmez ama karar ve aksiyon yazılır', async () => {
    const gelecek = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde());
    assert.equal((await istek(c.yonetici, 'POST', `/toplantilar/${String(gelecek.id)}/yapildi`, { surum: gelecek.surum })).durum, 400);

    const gecmis = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ baslangic: an(gun(-1), '09:30'), bitis: an(gun(-1), '10:00') }));
    const yapildi = await tamam<Toplanti>(c.yonetici, 'POST', `/toplantilar/${String(gecmis.id)}/yapildi`, { surum: gecmis.surum });
    assert.equal(yapildi.durum, 'yapildi');
    assert.equal((await istek(c.yonetici, 'PUT', `/toplantilar/${String(gecmis.id)}`, { ...govde(), surum: yapildi.surum })).durum, 409);
    await tamam(c.yonetici, 'POST', `/toplantilar/${String(gecmis.id)}/kararlar`, { metin: 'Bakım cumartesi yapılır.' });
    const son = await tamam<Toplanti>(c.yonetici, 'POST', `/toplantilar/${String(gecmis.id)}/aksiyonlar`, {
      metin: 'Bakım planını yayınla', sorumluKisiId: kisi.katilimci, sonTarih: gun(3),
    });
    assert.deepEqual(son.kararlar.map((k) => k.metin), ['Bakım cumartesi yapılır.']);
    assert.deepEqual(son.aksiyonlar.map((a) => [a.metin, a.durum, a.gorev]), [['Bakım planını yayınla', 'acik', null]]);
    const bitti = await tamam<Toplanti>(c.yonetici, 'POST', `/toplantilar/${String(gecmis.id)}/aksiyonlar/${String(son.aksiyonlar[0]!.id)}/durum`, {
      durum: 'bitti', surum: son.aksiyonlar[0]!.surum,
    });
    assert.equal(bitti.aksiyonlar[0]!.durum, 'bitti');
  });

  test('iptal nedenle olur, katılımcıya iptal gider; iptalden sonra karar yazılmaz', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ katilimcilar: [{ kisiId: kisi.yabanci, zorunlu: true }] }));
    const iptal = await tamam<Toplanti>(c.yonetici, 'POST', `/toplantilar/${String(t.id)}/iptal`, { neden: 'Müşteri erteledi', surum: t.surum });
    assert.equal(iptal.durum, 'iptal');
    assert.equal(iptal.iptalNedeni, 'Müşteri erteledi');
    assert.equal((await bildirimler(kisi.yabanci)).at(-1)?.tur, 'toplantilar.iptal');
    assert.equal((await istek(c.yonetici, 'POST', `/toplantilar/${String(t.id)}/kararlar`, { metin: 'Karar' })).durum, 409);
    assert.equal((await istek(c.yonetici, 'POST', `/toplantilar/${String(t.id)}/iptal`, { neden: 'Yine', surum: iptal.surum })).durum, 409);
  });

  test('projeli toplantının aksiyonu projede görev olur; eşzamanlı iki çevirmeden biri geçer', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ konu: { tur: 'proje', id: projeId } }));
    assert.deepEqual([t.konuTuru, t.konu?.no, t.konu?.durum], ['proje', 'ORN.TOP', 'Aktif']);
    const a = (await tamam<Toplanti>(c.yonetici, 'POST', `/toplantilar/${String(t.id)}/aksiyonlar`, {
      metin: 'Fikstür çizimini hazırla', sorumluKisiId: kisi.katilimci, sonTarih: gun(5),
    })).aksiyonlar[0]!;
    const yol = `/toplantilar/${String(t.id)}/aksiyonlar/${String(a.id)}/gorev`;
    const [bir, iki] = await Promise.all([istek<Toplanti>(c.yonetici, 'POST', yol, { surum: a.surum }), istek<Toplanti>(c.yonetici, 'POST', yol, { surum: a.surum })]);
    assert.deepEqual([bir.durum, iki.durum].sort(), [200, 409]);
    const sonra = await tamam<Toplanti>(c.yonetici, 'GET', `/toplantilar/${String(t.id)}`);
    const gorev = sonra.aksiyonlar[0]!.gorev;
    assert.ok(gorev !== null);
    assert.equal(gorev.durum, 'yapilacak');
    const satir = await ortam.vt.tx((db) => db.tek<{ proje_id: number; ad: string; sorumlu_kisi_id: number; plan_baslangic: string; plan_bitis: string }>(
      'SELECT proje_id, ad, sorumlu_kisi_id, plan_baslangic, plan_bitis FROM projeler_gorev WHERE id = $1', [gorev.id]));
    assert.deepEqual(satir, { proje_id: projeId, ad: 'Fikstür çizimini hazırla', sorumlu_kisi_id: kisi.katilimci, plan_baslangic: gun(0), plan_bitis: gun(5) });
    // Görevi açık aksiyon yeniden çevrilmez.
    assert.equal((await istek(c.yonetici, 'POST', yol, { surum: sonra.aksiyonlar[0]!.surum })).durum, 409);
  });

  test('projesiz toplantının aksiyonu projesiz proje görevi olur; sorumlu Görevlerim\'de görür ve açar, proje yönetiminde düzenlenmez', async () => {
    const sorumlu = await rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur })(['sayfa.proje-gorevlerim', 'projeler.gorev-isle']);
    const sorumluId = (await ortam.vt.tx((db) => db.tek<{ id: number }>('SELECT max(id) AS id FROM kisi')))!.id;
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ katilimcilar: [{ kisiId: sorumluId, zorunlu: true }] }));
    const a = (await tamam<Toplanti>(c.yonetici, 'POST', `/toplantilar/${String(t.id)}/aksiyonlar`, {
      metin: 'ORN projesiz aksiyon', sorumluKisiId: sorumluId, sonTarih: gun(4),
    })).aksiyonlar[0]!;
    const sonra = await tamam<Toplanti>(c.yonetici, 'POST', `/toplantilar/${String(t.id)}/aksiyonlar/${String(a.id)}/gorev`, { surum: a.surum });
    const gorev = sonra.aksiyonlar[0]!.gorev;
    assert.ok(gorev !== null);
    const satir = await ortam.vt.tx((db) => db.tek<{ proje_id: number | null; toplanti_aksiyon_id: number }>(
      'SELECT proje_id, toplanti_aksiyon_id FROM projeler_gorev WHERE id = $1', [gorev.id]));
    assert.deepEqual(satir, { proje_id: null, toplanti_aksiyon_id: a.id });
    const liste = await tamam<{ gorevler: { id: number; projeId: number | null; projeKod: string | null }[] }>(sorumlu, 'GET', '/projeler/gorevlerim/liste');
    assert.deepEqual(liste.gorevler.filter((x) => x.id === gorev.id).map((x) => [x.projeId, x.projeKod]), [[null, null]]);
    const ayr = await tamam<{ proje: unknown; izinler: { baslayabilir: boolean } }>(sorumlu, 'GET', `/projeler/gorevler/${String(gorev.id)}/ayrinti`);
    assert.equal(ayr.proje, null);
    assert.equal(ayr.izinler.baslayabilir, true);
    // Proje yönetiminde düzenlenmez: geçerli gövde de 409 alır, satır değişmez.
    type Ayr = { gorev: { surum: number; durum: string } };
    const ayrYol = `/projeler/gorevler/${String(gorev.id)}/ayrinti`;
    const ilk = (await tamam<Ayr>(sorumlu, 'GET', ayrYol)).gorev;
    const duzenle = await istek<{ mesaj: string }>(c.yonetici, 'POST', `/projeler/gorevler/${String(gorev.id)}/guncelle`, {
      ad: 'ORN değişti', planBaslangic: gun(0), planBitis: gun(4), sorumluKisiId: sorumluId, ilerleme: 0, durum: 'yapilacak', surum: ilk.surum,
    });
    assert.equal(duzenle.durum, 409);
    assert.match(duzenle.govde.mesaj, /proje yönetiminde düzenlenmez/);
    assert.equal((await tamam<Ayr>(sorumlu, 'GET', ayrYol)).gorev.surum, ilk.surum);
    // Sorumlu projesiz görevi başlatır ve bitirir (proje kilidi atlanır).
    const basladi = await tamam<Ayr>(sorumlu, 'POST', `/projeler/gorevler/${String(gorev.id)}/basla`, { surum: ilk.surum });
    assert.equal(basladi.gorev.durum, 'suruyor');
    const bitti = await tamam<Ayr>(sorumlu, 'POST', `/projeler/gorevler/${String(gorev.id)}/bitir`, { surum: basladi.gorev.surum });
    assert.equal(bitti.gorev.durum, 'bitti');
    // Elle açılan görevde proje zorunlu kalır (kısıt).
    await assert.rejects(ortam.vt.tx((db) => db.sorgu(
      "INSERT INTO projeler_gorev (proje_id, ad, plan_baslangic, plan_bitis, olusturan_id) VALUES (NULL, 'ORN elle', $1, $1, $2)", [gun(0), kisi.yonetici])));
    // İkinci kez çevrilmez.
    assert.equal((await istek(c.yonetici, 'POST', `/toplantilar/${String(t.id)}/aksiyonlar/${String(a.id)}/gorev`, { surum: sonra.aksiyonlar[0]!.surum })).durum, 409);
  });

  test('göreve çevirme projeler.gorev-yaz da ister: yalnız toplantilar.yaz 403 alır, düğmesi kapalı gelir', async () => {
    const giris = rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur });
    const cevir = async (islemler: string[]): Promise<[number, boolean]> => {
      const cerez = await giris(['sayfa.toplantilar', 'toplantilar.yaz', ...islemler]);
      const t = await tamam<Toplanti>(cerez, 'POST', '/toplantilar', govde({ konu: { tur: 'proje', id: projeId } }));
      const sonra = await tamam<Toplanti>(cerez, 'POST', `/toplantilar/${String(t.id)}/aksiyonlar`, { metin: 'Aksiyon', sorumluKisiId: kisi.katilimci, sonTarih: gun(4) });
      const a = sonra.aksiyonlar[0]!;
      const r = await istek(cerez, 'POST', `/toplantilar/${String(t.id)}/aksiyonlar/${String(a.id)}/gorev`, { surum: a.surum });
      return [r.durum, sonra.izinler.gorevAc];
    };
    assert.deepEqual(await cevir([]), [403, false]);
    assert.deepEqual(await cevir(['projeler.gorev-yaz']), [200, true]);
  });

  test('takvim: kişi kendi toplantısını görür; toplantilar.oku hepsini', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ baslik: 'Takvim denemesi', katilimcilar: [{ kisiId: kisi.katilimci, zorunlu: true }] }));
    const oku = (id: number, islemler: string[]) => ortam.vt.tx((db) => takvimKayitlari(db, gun(1), gun(1), { id, ad: 'x', islemler } as never));
    const kendi = (await oku(kisi.katilimci, [])).find((k) => k.kimlik === String(t.id));
    assert.deepEqual(kendi && { tarih: kendi.tarih, no: kendi.no, baslik: kendi.baslik, durum: kendi.durum, bitti: kendi.bitti },
      { tarih: gun(1), no: '09:30-10:15', baslik: 'Takvim denemesi', durum: 'Planlandı', bitti: false });
    assert.ok(!(await oku(kisi.yabanci, [])).some((k) => k.kimlik === String(t.id)));
    assert.ok((await oku(kisi.yabanci, ['toplantilar.oku'])).some((k) => k.kimlik === String(t.id)));
  });
  // --- 3842 a: şablon, tutanak notu, katılım, girdiler, kapanış görüntüsü, aksiyon bildirimi ve hatırlatma

  const sablonlu = (ek: Partial<ToplantiAcGovdesi> = {}): ToplantiAcGovdesi => govde({
    baslik: 'Üretim GG', sablon: 'uretim-gg', gundem: ['Güvenlik', 'Kalite', 'Teslim', 'Verim', 'İnsan'],
    baslangic: an(gun(-1), '08:00'), bitis: an(gun(-1), '08:15'), ...ek,
  });

  test('şablonlu toplantı: şablon, tür ve gündem saklanır; şablonsuzun girdisi yoktur', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', sablonlu());
    assert.equal(t.sablon, 'uretim-gg');
    assert.equal(t.tur, 'uretim');
    assert.ok((await tamam<ToplantiListesiCevabi>(c.yonetici, 'GET', '/toplantilar?kapsam=gecmis')).toplantilar.some((x) => x.id === t.id && x.sablon === 'uretim-gg'));
    const duz = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde());
    assert.equal(duz.sablon, null);
    assert.deepEqual(await tamam<GirdilerCevabi>(c.yonetici, 'GET', `/toplantilar/${String(duz.id)}/girdiler`), { kaynak: 'yok', alindi: null, gun: null, bloklar: [] });
  });

  test('tutanak notu: gündem maddesine bağlanır; yalnız yazanı değiştirir ve siler; kapanınca değişmez', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', sablonlu());
    const yol = `/toplantilar/${String(t.id)}`;
    assert.equal((await istek(c.yonetici, 'POST', `${yol}/notlar`, { metin: 'Yok madde', gundemSira: 6 })).durum, 400);
    const bir = await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/notlar`, { metin: 'Hurda T-104 kaynaklı', gundemSira: 2 });
    assert.deepEqual(bir.notlar.map((n) => [n.metin, n.gundemSira, n.degistirebilir]), [['Hurda T-104 kaynaklı', 2, true]]);
    const n = bir.notlar[0]!;

    // Başka bir yazar (katılımcı olarak eklenmiş) notu görür ama değiştiremez.
    const yazar = await rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz']);
    const yazarKisi = (await ortam.vt.tx((db) => db.tek<{ id: number }>('SELECT max(id) AS id FROM kisi')))!.id;
    const g = await tamam<Toplanti>(c.yonetici, 'PUT', yol, { ...sablonlu(), katilimcilar: [{ kisiId: kisi.katilimci, zorunlu: true }, { kisiId: yazarKisi, zorunlu: false }], surum: t.surum });
    const gorulen = await tamam<Toplanti>(yazar, 'GET', yol);
    assert.equal(gorulen.notlar[0]!.degistirebilir, false);
    assert.equal((await istek(yazar, 'POST', `${yol}/notlar/${String(n.id)}/degistir`, { metin: 'Başkası', surum: n.surum })).durum, 403);
    assert.equal((await istek(yazar, 'POST', `${yol}/notlar/${String(n.id)}/sil`, { surum: n.surum })).durum, 403);

    const degisti = await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/notlar/${String(n.id)}/degistir`, { metin: 'Hurda T-104 takım aşınması', surum: n.surum });
    assert.deepEqual(degisti.notlar.map((x) => [x.metin, x.surum]), [['Hurda T-104 takım aşınması', n.surum + 1]]);
    assert.equal((await istek(c.yonetici, 'POST', `${yol}/notlar/${String(n.id)}/degistir`, { metin: 'Eski sürüm', surum: n.surum })).durum, 409);
    const ikinci = (await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/notlar`, { metin: 'Silinecek', gundemSira: null })).notlar.find((x) => x.metin === 'Silinecek')!;
    assert.deepEqual((await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/notlar/${String(ikinci.id)}/sil`, { surum: ikinci.surum })).notlar.map((x) => x.metin),
      ['Hurda T-104 takım aşınması']);

    await tamam(c.yonetici, 'POST', `${yol}/yapildi`, { surum: g.surum });
    assert.equal((await istek(c.yonetici, 'POST', `${yol}/notlar`, { metin: 'Geç not', gundemSira: null })).durum, 409);
    assert.equal((await istek(c.yonetici, 'POST', `${yol}/notlar/${String(n.id)}/sil`, { surum: n.surum + 1 })).durum, 409);
    const kapali = await tamam<Toplanti>(c.yonetici, 'GET', yol);
    assert.equal(kapali.notlar[0]!.degistirebilir, false);
  });

  test('katılım: katılımcıya yazılır, kaldırılır; katılımcı olmayana 400; katılımcı listesi değişince işaret kalır', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', sablonlu());
    const yol = `/toplantilar/${String(t.id)}`;
    const geldi = await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/katilim`, { kisiId: kisi.katilimci, katilim: 'geldi' });
    assert.deepEqual(geldi.katilimcilar.map((k) => [k.kisiId, k.katilim]), [[kisi.katilimci, 'geldi']]);
    assert.equal((await istek(c.yonetici, 'POST', `${yol}/katilim`, { kisiId: kisi.yabanci, katilim: 'gelmedi' })).durum, 400);
    const sonra = await tamam<Toplanti>(c.yonetici, 'PUT', yol, {
      ...sablonlu(), katilimcilar: [{ kisiId: kisi.katilimci, zorunlu: false }, { kisiId: kisi.yabanci, zorunlu: true }], surum: geldi.surum,
    });
    assert.deepEqual(sonra.katilimcilar.map((k) => [k.kisiId, k.katilim]).sort(), [[kisi.katilimci, 'geldi'], [kisi.yabanci, null]].sort());
    const kaldir = await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/katilim`, { kisiId: kisi.katilimci, katilim: null });
    assert.equal(kaldir.katilimcilar.find((k) => k.kisiId === kisi.katilimci)!.katilim, null);
    assert.equal((await istek(c.katilimci, 'POST', `${yol}/katilim`, { kisiId: kisi.katilimci, katilim: 'geldi' })).durum, 403);
  });

  test('karar ve aksiyon gündem maddesine bağlanır; olmayan madde 400', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', sablonlu());
    const yol = `/toplantilar/${String(t.id)}`;
    assert.equal((await istek(c.yonetici, 'POST', `${yol}/kararlar`, { metin: 'Karar', gundemSira: 9 })).durum, 400);
    const k = await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/kararlar`, { metin: 'Karar', gundemSira: 1 });
    assert.deepEqual(k.kararlar.map((x) => x.gundemSira), [1]);
    const a = await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/aksiyonlar`, { metin: 'Aksiyon', sorumluKisiId: kisi.katilimci, sonTarih: gun(3), gundemSira: 4 });
    assert.deepEqual(a.aksiyonlar.map((x) => x.gundemSira), [4]);
  });

  test('girdiler: oee.oku ve kalite-merkezi.oku olmayana blok yetkisiz; kapanışta görüntü saklanır ve okuyana göre süzülür', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', sablonlu());
    const yol = `/toplantilar/${String(t.id)}`;
    const canli = await tamam<GirdilerCevabi>(c.yonetici, 'GET', `${yol}/girdiler`);
    assert.equal(canli.kaynak, 'canli');
    assert.equal(canli.gun, gun(-2));
    assert.deepEqual(canli.bloklar.map((b) => [b.kod, b.durum]),
      [['onceki-aksiyonlar', 'tamam'], ['uretim', 'tamam'], ['oee', 'tamam'], ['durus', 'tamam'], ['kalite', 'tamam']]);
    // Sayım yok: değer uydurulmaz.
    assert.equal(canli.bloklar.find((b) => b.kod === 'uretim')!.ozet, null);

    const yazar = await rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz']);
    const kendi = await tamam<Toplanti>(yazar, 'POST', '/toplantilar', sablonlu());
    const kisitli = await tamam<GirdilerCevabi>(yazar, 'GET', `/toplantilar/${String(kendi.id)}/girdiler`);
    assert.deepEqual(kisitli.bloklar.map((b) => [b.kod, b.durum]),
      [['onceki-aksiyonlar', 'tamam'], ['uretim', 'yetkisiz'], ['oee', 'yetkisiz'], ['durus', 'yetkisiz'], ['kalite', 'yetkisiz']]);

    await tamam(c.yonetici, 'POST', `${yol}/yapildi`, { surum: t.surum });
    const goruntu = await tamam<GirdilerCevabi>(c.yonetici, 'GET', `${yol}/girdiler`);
    assert.equal(goruntu.kaynak, 'goruntu');
    assert.ok(goruntu.alindi !== null);
    assert.deepEqual(goruntu.bloklar, canli.bloklar.map((b) => (b.kod === 'onceki-aksiyonlar' ? goruntu.bloklar[0]! : b)));
    // Görüntü yalnız eklenir.
    await assert.rejects(ortam.vt.tx((db) => db.sorgu('UPDATE toplantilar_girdi_goruntusu SET veri = $2 WHERE toplanti_id = $1', [t.id, '[]'])));
  });

  test('devir-teslim (dilim 2): devreden vardiyanın aralığı okunur; vardiya yoksa uydurulmaz; oee.oku olmayana yetkisiz', async () => {
    const dt = (ek: Partial<ToplantiAcGovdesi> = {}): ToplantiAcGovdesi => govde({
      baslik: 'Vardiya Devir-Teslim', sablon: 'devir-teslim', gundem: ['Güvenlik', 'Duran tezgahlar', 'Yarım kalan işler', 'Kalite', 'Devreden notlar'],
      baslangic: an(gun(-1), '14:05'), bitis: an(gun(-1), '14:15'), ...ek,
    });
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', dt());
    assert.equal(t.sablon, 'devir-teslim');
    assert.equal(t.tur, 'uretim');
    const yol = `/toplantilar/${String(t.id)}/girdiler`;
    const bos = await tamam<GirdilerCevabi>(c.yonetici, 'GET', yol);
    assert.equal(bos.gun, gun(-1));
    assert.deepEqual(bos.bloklar.map((b) => [b.kod, b.durum]),
      [['onceki-aksiyonlar', 'tamam'], ['vardiya-durus', 'tamam'], ['duran-tezgahlar', 'tamam'], ['yarim-isler', 'tamam'], ['kalite', 'tamam']]);
    assert.deepEqual(bos.bloklar[1]!.satirlar, [{ etiket: 'Devreden vardiya bulunamadı', deger: null, ton: 'notr', mesaj: true }]);

    await ortam.vt.tx((db) => db.sorgu("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('ORN-DT Sabah', '06:00', '14:00'), ('ORN-DT Öğle', '14:00', '22:00')"));
    try {
      const dolu = await tamam<GirdilerCevabi>(c.yonetici, 'GET', yol);
      const b = dolu.bloklar.find((x) => x.kod === 'vardiya-durus')!;
      assert.deepEqual(b.satirlar[0], { etiket: 'ORN-DT Sabah', deger: '06:00-14:00', ton: 'notr' });
      assert.equal(b.ozet, null);

      // Vardiya içinde 30 dk duruş (09:00-09:30) sayılır; vardiya dışındaki (15:00-16:00) sayılmaz.
      const merkez = (await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'ORN-DT', ad: 'ORN-DT merkez', aciklama: null })).id;
      const istasyon = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'ORN-DT-I', ad: 'ORN-DT istasyon', isMerkeziId: merkez })).id;
      await tamam(c.yonetici, 'POST', '/makineler', { kod: 'ORN-DT-M', ad: 'ORN-DT makine', istasyonId: istasyon });
      await ortam.vt.tx(async (db) => {
        const emir = (await db.tek<{ id: number }>(
          "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, durum, acan_id, baslama) VALUES ('ORN-DT-P', 'ORN-DT parça', 1, $1, 'basladi', $2, $3) RETURNING id",
          [istasyon, kisi.yonetici, an(gun(-1), '07:00')]))!.id;
        const olay = (ad: 'durdur' | 'devam', saat: string) => db.sorgu(
          `INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, durus_nedeni_id, zaman)
           VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'durdur' THEN (SELECT min(id) FROM durus_nedeni) END, $5)`, [emir, kisi.yonetici, istasyon, ad, an(gun(-1), saat)]);
        await olay('durdur', '09:00');
        await olay('devam', '09:30');
        await olay('durdur', '15:00');
        await olay('devam', '16:00');
      });
      const durus = (await tamam<GirdilerCevabi>(c.yonetici, 'GET', yol)).bloklar.find((x) => x.kod === 'vardiya-durus')!;
      assert.equal(durus.ozet, '30 dk');
      assert.deepEqual(durus.satirlar, [
        { etiket: 'ORN-DT Sabah', deger: '06:00-14:00', ton: 'notr' },
        { etiket: 'ORN-DT-I · ORN-DT istasyon', deger: '30 dk', ton: 'notr' },
      ]);

      // 3863: şu an süren duruş, yarım kalan ve sıradaki işler. Emir 1'in ilk adımı çalışıyor (yarım), ikinci adımı sırada değildir;
      // emir 2'nin ilk adımı bekliyor (sıradaki). Emir 1 30 dk önce durdu, devam etmedi.
      const neden = await ortam.vt.tx(async (db) => {
        const tip = (await db.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
        const emir1 = (await db.tek<{ id: number }>("SELECT id FROM uretim_emri WHERE parca_no = 'ORN-DT-P'"))!.id;
        const emir2 = (await db.tek<{ id: number }>(
          "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-DT-P2', 'ORN-DT parça 2', 1, $1, $2) RETURNING id",
          [istasyon, kisi.yonetici]))!.id;
        const adim = (emir: number, sira: number, ad: string, calisiyor: boolean) => db.sorgu(
          `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, durum, baslama)
           VALUES ($1, $2, $2 * 10, $3, $4, $5, $6, $7)`, [emir, sira, tip, ad, istasyon, calisiyor ? 'calisiyor' : 'bekliyor', calisiyor ? an(gun(-1), '07:00') : null]);
        await adim(emir1, 1, 'ORN-Freze', true);
        await adim(emir1, 2, 'ORN-Taşlama', false);
        await adim(emir2, 1, 'ORN-Torna', false);
        // 10 sn pay: değer 30 dk; istek 40 sn'den yavaşsa 31 dk (test ikisini de kabul eder).
        const durdur = (emir: number, once: string) => db.sorgu(
          `INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, durus_nedeni_id, zaman)
           VALUES ($1, $2, $3, 'durdur', (SELECT min(id) FROM durus_nedeni), now() - $4::interval)`, [emir, kisi.yonetici, istasyon, once]);
        await durdur(emir1, '29 minutes 50 seconds');
        // Sürmeyen duruşlar gelmez: planlı (başlamamış) emirdeki durdur ve durdurdan sonra bitirilen emir.
        await durdur(emir2, '20 minutes');
        const emir3 = (await db.tek<{ id: number }>(
          "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, durum, acan_id, baslama) VALUES ('ORN-DT-P3', 'ORN-DT parça 3', 1, $1, 'basladi', $2, now() - interval '1 hour') RETURNING id",
          [istasyon, kisi.yonetici]))!.id;
        await durdur(emir3, '20 minutes');
        await db.sorgu("INSERT INTO uretim_kaydi (emir_id, kisi_id, istasyon_id, olay, saglam_adet, zaman) VALUES ($1, $2, $3, 'bitir', 1, now() - interval '10 minutes')",
          [emir3, kisi.yonetici, istasyon]);
        return (await db.tek<{ ad: string }>('SELECT ad FROM durus_nedeni ORDER BY id LIMIT 1'))!.ad;
      });
      const no = async (parca: string) => (await ortam.vt.tx((db) => db.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE parca_no = $1', [parca])))!.no;
      const [no1, no2] = [await no('ORN-DT-P'), await no('ORN-DT-P2')];
      const simdi = await tamam<GirdilerCevabi>(c.yonetici, 'GET', yol);
      const blok = (kod: string) => simdi.bloklar.find((x) => x.kod === kod)!;
      assert.equal(blok('duran-tezgahlar').ozet, '1');
      const duran = blok('duran-tezgahlar').satirlar;
      assert.deepEqual(duran.map((x) => x.etiket), [`ORN-DT-I · ORN-DT istasyon · ${neden}`]);
      assert.match(duran[0]!.deger ?? '', /^(30|31) dk$/);
      assert.deepEqual(blok('yarim-isler').satirlar, [{ etiket: `${no1} · Op 10 ORN-Freze`, deger: 'ORN-DT-I', ton: 'notr' }]);
      const hz = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', dt({ baslik: 'Hazırlık', sablon: 'hazirlik-gg', gundem: ['Malzeme'] }));
      const hazirlik = await tamam<GirdilerCevabi>(c.yonetici, 'GET', `/toplantilar/${String(hz.id)}/girdiler`);
      assert.deepEqual(hazirlik.bloklar.map((x) => x.kod), ['onceki-aksiyonlar', 'siradaki-isler', 'duran-tezgahlar']);
      assert.deepEqual(hazirlik.bloklar[1]!.satirlar, [{ etiket: `${no2} · Op 10 ORN-Torna`, deger: 'ORN-DT-I', ton: 'notr' }]);

      const yazar = await rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz']);
      const kendi = await tamam<Toplanti>(yazar, 'POST', '/toplantilar', dt());
      const kisitli = await tamam<GirdilerCevabi>(yazar, 'GET', `/toplantilar/${String(kendi.id)}/girdiler`);
      assert.deepEqual(kisitli.bloklar.map((x) => [x.kod, x.durum]),
        [['onceki-aksiyonlar', 'tamam'], ['vardiya-durus', 'yetkisiz'], ['duran-tezgahlar', 'yetkisiz'], ['yarim-isler', 'yetkisiz'], ['kalite', 'yetkisiz']]);
    } finally {
      // Açık duruş ve iş yalnız bu testin yeni bloklarında görünür; sonraki testler bu blokları okumaz.
      await ortam.vt.tx((db) => db.sorgu("UPDATE vardiya SET aktif = false WHERE ad LIKE 'ORN-DT %'"));
    }
  });

  test('devreye alma (3904-2): proje konulu toplantı projenin hazırlık görevlerini okur; projesizde uydurulmaz; projeler.oku olmayana yetkisiz', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ baslik: 'Kick-off', tur: 'proje', sablon: 'devreye-alma', gundem: ['Üretime aktarma'], konu: { tur: 'proje', id: projeId }, baslangic: an(gun(-1), '08:00'), bitis: an(gun(-1), '09:00') }));
    assert.deepEqual([t.sablon, t.tur], ['devreye-alma', 'proje']);
    const yol = `/toplantilar/${String(t.id)}/girdiler`;
    const blok = async (k: typeof c.yonetici, y = yol) => (await tamam<GirdilerCevabi>(k, 'GET', y)).bloklar.find((x) => x.kod === 'proje-hazirlik')!;
    assert.deepEqual((await blok(c.yonetici)).satirlar.map((x) => x.etiket), ['Hazırlık görevi yok']);
    await ortam!.vt.tx((db) => db.sorgu(
      `INSERT INTO projeler_gorev (proje_id, ad, durum, hazirlik_maddesi, hazirlik_emri_id, sorumlu_kisi_id, plan_baslangic, plan_bitis, olusturan_id, gercek_baslangic, gercek_bitis, ilerleme)
       VALUES ($1, 'ORN CNC programı', 'yapilacak', 'cnc', 900001, $2, $3, $3, $2, NULL, NULL, 0), ($1, 'ORN Malzeme', 'bitti', 'malzeme', 900001, $2, $4, $4, $2, $4, $4, 100),
              ($1, 'ORN İptal', 'iptal', 'cizim', 900001, $2, $4, $4, $2, NULL, NULL, 0)`,
      [projeId, kisi.yonetici, gun(-2), gun(-5)]));
    const dolu = await blok(c.yonetici);
    assert.deepEqual([dolu.durum, dolu.ozet, dolu.ton], ['tamam', '1/2 tamam', 'kotu']);
    assert.deepEqual(dolu.satirlar.map((x) => [x.etiket, x.ton]), [['ORN CNC programı · Deneme Yönetici', 'kotu'], ['ORN Malzeme · Deneme Yönetici', 'iyi']]);

    const projesiz = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ baslik: 'Kick-off serbest', tur: 'proje', sablon: 'devreye-alma', gundem: ['Üretime aktarma'] }));
    assert.deepEqual((await blok(c.yonetici, `/toplantilar/${String(projesiz.id)}/girdiler`)).satirlar.map((x) => x.etiket), ['Konu proje değil; proje seçilince dolar']);

    const yazar = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz']);
    const kendi = await tamam<Toplanti>(yazar, 'POST', '/toplantilar', govde({ baslik: 'Kick-off yazar', tur: 'proje', sablon: 'devreye-alma', gundem: ['Üretime aktarma'], konu: { tur: 'proje', id: projeId } }));
    const kisitli = await tamam<GirdilerCevabi>(yazar, 'GET', `/toplantilar/${String(kendi.id)}/girdiler`);
    assert.deepEqual(kisitli.bloklar.map((x) => [x.kod, x.durum]), [['onceki-aksiyonlar', 'tamam'], ['proje-hazirlik', 'yetkisiz']]);

    // 3905 a: projeler.gorev-tumu olmayan okuyan yalnız kendi görevini görür; canlıda da kapanış görüntüsünde de. Görüntü kapatanın
    // (yönetici) gördüğüyle alınır, okurken okuyana göre süzülür; özet kalan satırlardan kurulur, görev kimliği cevapta yoktur.
    const planlamaci = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.oku', 'projeler.oku']);
    const planlamaciId = (await ortam!.vt.tx((db) => db.tek<{ id: number }>('SELECT max(id) AS id FROM kisi')))!.id;
    await ortam!.vt.tx((db) => db.sorgu(
      `INSERT INTO projeler_gorev (proje_id, ad, durum, hazirlik_maddesi, hazirlik_emri_id, sorumlu_kisi_id, plan_baslangic, plan_bitis, olusturan_id, gercek_baslangic, gercek_bitis, ilerleme)
       VALUES ($1, 'ORN Aparat', 'yapilacak', 'aparat', 900001, $2, $3, $3, $4, NULL, NULL, 0)`,
      [projeId, planlamaciId, gun(3), kisi.yonetici]));
    assert.equal((await blok(c.yonetici)).ozet, '1/3 tamam');
    const kendiGorevi = await blok(planlamaci);
    assert.deepEqual([kendiGorevi.ozet, kendiGorevi.ton, kendiGorevi.satirlar.map((x) => x.etiket)], ['0/1 tamam', 'uyari', [`ORN Aparat · ${kendiGorevi.satirlar[0]!.etiket.split(' · ')[1]!}`]]);
    await tamam(c.yonetici, 'POST', `/toplantilar/${String(t.id)}/yapildi`, { surum: t.surum });
    const yonGoruntu = await tamam<GirdilerCevabi>(c.yonetici, 'GET', yol);
    assert.equal(yonGoruntu.kaynak, 'goruntu');
    assert.equal(yonGoruntu.bloklar.find((x) => x.kod === 'proje-hazirlik')!.ozet, '1/3 tamam');
    assert.ok(!JSON.stringify(yonGoruntu).includes('gorevId'));
    const planGoruntu = (await tamam<GirdilerCevabi>(planlamaci, 'GET', yol)).bloklar.find((x) => x.kod === 'proje-hazirlik')!;
    assert.deepEqual([planGoruntu.ozet, planGoruntu.satirlar.length, planGoruntu.satirlar[0]!.etiket.startsWith('ORN Aparat')], ['0/1 tamam', 1, true]);
  });

  test('üretilebilirlik GG (3904-1): RFQ konulu toplantı RFQ özetini okuyana göre okur; kapanışta saklanmaz, kapanmışta canlıdır; RFQ okuyamayan bağlayamaz', async () => {
    const rfqId = (await ortam!.vt.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri', 'musteri', $1) RETURNING id", [kisi.yonetici]))!.id;
      return db.tek<{ id: number }>("INSERT INTO siparisler_rfq (no, firma_id, konu, olusturan_id) VALUES ('ORN-RFQ-1', $1, 'ORN Flanş', $2) RETURNING id", [firma, kisi.yonetici]);
    }))!.id;
    const ara = await tamam<{ sonuclar: { id: number; kod: string; ad: string }[] }>(c.yonetici, 'GET', '/toplantilar/konu-ara?tur=rfq&q=ORN-RFQ');
    assert.deepEqual(ara.sonuclar.map((x) => [x.id, x.kod, x.ad]), [[rfqId, 'ORN-RFQ-1', 'ORN Flanş · ORN Müşteri']]);
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({
      baslik: 'Üretilebilirlik', tur: 'diger', sablon: 'uretilebilirlik-gg', gundem: ['Riskler'], konu: { tur: 'rfq', id: rfqId },
      baslangic: an(gun(-1), '10:00'), bitis: an(gun(-1), '10:45'), katilimcilar: [{ kisiId: kisi.katilimci, zorunlu: true }],
    }));
    assert.deepEqual([t.tur, t.konuTuru, t.konu?.no, t.konu?.durum], ['muhendislik', 'rfq', 'ORN-RFQ-1', 'Taslak']);
    const yol = `/toplantilar/${String(t.id)}/girdiler`;
    const bloklar = async (k: string) => (await tamam<GirdilerCevabi>(k, 'GET', yol));
    const canli = await bloklar(c.yonetici);
    assert.equal(canli.kaynak, 'canli');
    const ozet = canli.bloklar.find((x) => x.kod === 'rfq-ozet')!;
    assert.deepEqual([ozet.durum, ozet.ozet, ozet.satirlar.map((x) => [x.etiket, x.deger])],
      ['tamam', 'ORN-RFQ-1', [['Konu', 'ORN Flanş'], ['Durum', 'Taslak'], ['Müşteri', 'ORN Müşteri'], ['Müşteri RFQ no', null], ['Kalem yok', null]]]);
    assert.deepEqual(canli.bloklar.find((x) => x.kod === 'rfq-on-teknik')!.satirlar.map((x) => [x.etiket, x.deger]),
      [['Ön teknik değerlendirme yapılmadı', null], ['Go/No-Go', 'Karar bekliyor']]);
    assert.notEqual(canli.bloklar.find((x) => x.kod === 'rfq-dosyalar')!.durum, 'okunamadi');

    // RFQ okuyamayan (siparisler işlemi yok) bağlayamaz, aramada görmez; katıldığı toplantıda konu ve RFQ blokları ona kapalıdır.
    const yazar = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz', 'toplantilar.oku']);
    assert.deepEqual((await tamam<{ sonuclar: unknown[] }>(yazar, 'GET', '/toplantilar/konu-ara?tur=rfq&q=ORN')).sonuclar, []);
    const red = await istek(yazar, 'POST', '/toplantilar', govde({ sablon: 'uretilebilirlik-gg', gundem: ['Riskler'], konu: { tur: 'rfq', id: rfqId } }));
    assert.equal(red.durum, 400);
    assert.equal((await istek(yazar, 'POST', '/toplantilar', govde({ sablon: 'uretilebilirlik-gg', gundem: ['Riskler'], konu: { tur: 'rfq', id: 999_999 } }))).durum, 400);
    const gorunen = await tamam<Toplanti>(yazar, 'GET', `/toplantilar/${String(t.id)}`);
    assert.deepEqual([gorunen.konuTuru, gorunen.konu], ['rfq', null]);
    assert.deepEqual((await bloklar(yazar)).bloklar.filter((x) => x.kod.startsWith('rfq-')).map((x) => x.durum), ['yetkisiz', 'yetkisiz', 'yetkisiz']);

    // Kapanış görüntüsü RFQ verisini saklamaz; kapanmış toplantıda RFQ blokları okuyan için canlıdır (RFQ'daki değişiklik görünür).
    await tamam(c.yonetici, 'POST', `/toplantilar/${String(t.id)}/yapildi`, { surum: t.surum });
    const saklanan = await ortam!.vt.tx((db) => db.tek<{ veri: string }>('SELECT veri::text AS veri FROM toplantilar_girdi_goruntusu WHERE toplanti_id = $1', [t.id]));
    assert.ok(saklanan !== null && !saklanan.veri.includes('ORN-RFQ-1') && !saklanan.veri.includes('ORN Flanş'), saklanan?.veri);
    await ortam!.vt.tx((db) => db.sorgu("UPDATE siparisler_rfq SET durum = 'degerlendirmede' WHERE id = $1", [rfqId]));
    const kapali = await bloklar(c.yonetici);
    assert.equal(kapali.kaynak, 'goruntu');
    assert.deepEqual(kapali.bloklar.find((x) => x.kod === 'rfq-ozet')!.satirlar[1], { etiket: 'Durum', deger: 'Değerlendirmede', ton: 'notr' });
    assert.deepEqual((await bloklar(yazar)).bloklar.filter((x) => x.kod.startsWith('rfq-')).map((x) => x.durum), ['yetkisiz', 'yetkisiz', 'yetkisiz']);

    // Konu RFQ değilse veri uydurulmaz.
    const serbest = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ sablon: 'uretilebilirlik-gg', gundem: ['Riskler'] }));
    const bos = await tamam<GirdilerCevabi>(c.yonetici, 'GET', `/toplantilar/${String(serbest.id)}/girdiler`);
    assert.deepEqual(bos.bloklar.find((x) => x.kod === 'rfq-ozet')!.satirlar.map((x) => x.etiket), ['Konu RFQ değil; RFQ seçilince dolar']);
  });

  test('TOP-30 çakışma: aynı saatte başka toplantısı olan kişi ve dolu yer yalnız ad ve saatle döner; bitişik, iptal ve kendi toplantısı sayılmaz', async () => {
    const [bas, bit] = [an(gun(40), '10:00'), an(gun(40), '11:00')];
    const oteki = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({
      baslik: 'ORN gizli başlık', baslangic: bas, bitis: bit, yer: 'ORN Salon 30', katilimcilar: [{ kisiId: kisi.katilimci, zorunlu: true }],
    }));
    const sor = async (s: string, e: string, ek = '', cerez = c.yonetici) => (await tamam<{ cakismalar: { tur: string; ad: string; baslangic: string }[] }>(
      cerez, 'GET', `/toplantilar/cakismalar?baslangic=${encodeURIComponent(s)}&bitis=${encodeURIComponent(e)}${ek}`)).cakismalar;
    const icinde = [an(gun(40), '10:30'), an(gun(40), '11:30')] as const;
    const yazar = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz']);
    const bulunan = await sor(...icinde, `&yer=${encodeURIComponent('orn salon 30')}&kisi=${String(kisi.katilimci)}&kisi=${String(kisi.yabanci)}`, yazar);
    assert.deepEqual(bulunan.map((x) => [x.tur, Date.parse(x.baslangic)]).sort(), [['kisi', Date.parse(bas)], ['yer', Date.parse(bas)]]);
    assert.ok(bulunan.every((x) => x.ad !== ''));
    assert.equal(JSON.stringify(bulunan).includes('gizli'), false, 'öteki toplantının başlığı dönmez');
    assert.deepEqual((await sor(...icinde)).map((x) => x.tur), ['kisi'], 'kaydeden düzenleyen olarak sayılır');
    assert.deepEqual(await sor(...icinde, `&toplanti=${String(oteki.id)}&kisi=${String(kisi.katilimci)}`), [], 'değiştirilen toplantı kendisiyle çakışmaz');
    const komsu = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({ baslangic: an(gun(42), '10:00'), bitis: an(gun(42), '11:00') }));
    assert.deepEqual((await sor(...icinde, `&toplanti=${String(komsu.id)}`, yazar)).map((x) => x.tur), ['kisi'], 'başkasının toplantısını değiştirirken onun düzenleyeni aranır');
    assert.deepEqual(await sor(bit, an(gun(40), '12:00'), `&kisi=${String(kisi.katilimci)}`), [], 'bitişik saat çakışma değildir');
    assert.equal((await istek(c.yonetici, 'GET', `/toplantilar/cakismalar?baslangic=${encodeURIComponent(bit)}&bitis=${encodeURIComponent(bas)}`)).durum, 400);
    assert.equal((await istek(c.yonetici, 'GET', `/toplantilar/cakismalar?baslangic=${encodeURIComponent(bas)}&bitis=${encodeURIComponent(an(gun(41), '11:00'))}`)).durum, 400, 'aralık tek gündür');
    await tamam(c.yonetici, 'POST', `/toplantilar/${String(oteki.id)}/iptal`, { neden: 'ORN', surum: oteki.surum });
    assert.deepEqual(await sor(...icinde, `&kisi=${String(kisi.katilimci)}`), [], 'iptal edilen toplantı yer tutmaz');
  });

  test('TOP-32 listede katılımcı sayısı düzenleyeni de sayar, düzenleyen katılımcı yazılırsa iki kez sayılmaz', async () => {
    const say = async (ids: number[]) => {
      const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({
        baslangic: an(gun(41), '10:00'), bitis: an(gun(41), '11:00'), katilimcilar: ids.map((kisiId) => ({ kisiId, zorunlu: true })),
      }));
      return (await tamam<{ toplantilar: { id: number; katilimciSayisi: number }[] }>(c.yonetici, 'GET', '/toplantilar')).toplantilar.find((x) => x.id === t.id)?.katilimciSayisi;
    };
    assert.deepEqual([await say([kisi.katilimci]), await say([kisi.katilimci, kisi.yonetici])], [2, 2]);
  });

  test('RFQ sayfasından toplantı (3904-3): kimlikle tek RFQ okunur; iptal RFQ ne aranır ne bağlanır; rfqToplantilari okuyana göre, en yenisi önce', async () => {
    const [rfqId, iptalId, digerId] = await ortam!.vt.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri 3', 'musteri', $1) RETURNING id", [kisi.yonetici]))!.id;
      const yeni = async (no: string) => (await db.tek<{ id: number }>("INSERT INTO siparisler_rfq (no, firma_id, konu, olusturan_id) VALUES ($1, $2, 'ORN Mil', $3) RETURNING id", [no, firma, kisi.yonetici]))!.id;
      const ids = [await yeni('ORN-RFQ-31'), await yeni('ORN-RFQ-32'), await yeni('ORN-RFQ-33')];
      await db.sorgu("UPDATE siparisler_rfq SET durum = 'iptal', iptal_nedeni = 'ORN neden' WHERE id = $1", [ids[1]]);
      return ids as [number, number, number];
    });
    const ara = (k: string, sorgu: string) => tamam<{ sonuclar: { id: number; kod: string }[] }>(k, 'GET', `/toplantilar/konu-ara?${sorgu}`);
    assert.deepEqual((await ara(c.yonetici, `tur=rfq&id=${String(rfqId)}`)).sonuclar.map((x) => [x.id, x.kod]), [[rfqId, 'ORN-RFQ-31']]);
    assert.deepEqual((await ara(c.yonetici, `tur=rfq&id=${String(iptalId)}`)).sonuclar, []);
    assert.deepEqual((await ara(c.yonetici, 'tur=rfq&id=999999')).sonuclar, []);
    assert.deepEqual((await ara(c.yonetici, 'tur=rfq&q=ORN-RFQ-32')).sonuclar, []);
    assert.equal((await istek(c.yonetici, 'GET', '/toplantilar/konu-ara?tur=firma&id=1')).durum, 400);
    const yazar = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz']);
    assert.deepEqual((await ara(yazar, `tur=rfq&id=${String(rfqId)}`)).sonuclar, []);
    const iptal = await istek(c.yonetici, 'POST', '/toplantilar', govde({ sablon: 'uretilebilirlik-gg', gundem: ['Riskler'], konu: { tur: 'rfq', id: iptalId } }));
    assert.deepEqual([iptal.durum, JSON.stringify(iptal.govde).includes('RFQ bulunamadı.')], [400, true]);

    const ac = (baslik: string, gunu: number, katilimcilar: { kisiId: number; zorunlu: boolean }[]) => tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({
      baslik, sablon: 'uretilebilirlik-gg', gundem: ['Riskler'], konu: { tur: 'rfq', id: rfqId }, baslangic: an(gun(gunu), '10:00'), bitis: an(gun(gunu), '10:45'), katilimcilar,
    }));
    // Geç başlayan önce açılır: sıra kimliğe değil başlangıca göredir.
    const yeni = await ac('ORN GG yeni', 3, []);
    const eski = await ac('ORN GG eski', 1, [{ kisiId: kisi.katilimci, zorunlu: true }]);
    await ac('ORN GG diger', 2, []).then((t) => ortam!.vt.tx((db) => db.sorgu(
      'WITH u AS (UPDATE toplantilar_toplanti SET rfq_id = $1 WHERE id = $2) UPDATE toplantilar_ilgili SET rfq_id = $1 WHERE toplanti_id = $2 AND ana', [digerId, t.id])));
    const oku = (id: number, islemler: string[]) => ortam!.vt.tx((db) => rfqToplantilari(db, { id, ad: 'x', islemler } as never, rfqId));
    const hepsi = await oku(kisi.yonetici, ['toplantilar.oku']);
    assert.deepEqual(hepsi.map((x) => [x.id, x.baslik, x.durum]), [[yeni.id, 'ORN GG yeni', 'planlandi'], [eski.id, 'ORN GG eski', 'planlandi']]);
    assert.equal(hepsi[0]!.baslangic, yeni.baslangic);
    assert.deepEqual((await oku(kisi.katilimci, [])).map((x) => x.id), [eski.id]);
    assert.deepEqual(await oku(kisi.yabanci, []), []);
  });

  test('ilgili kayıt araması (4142-1): sipariş ve malzeme sahibinin aramasıyla bulunur; okuma işlemi olmayana ve iki harften kısa aramada boş', async () => {
    const siparisId = await ortam!.vt.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri 42', 'musteri', $1) RETURNING id", [kisi.yonetici]))!.id;
      const sp = (await db.tek<{ id: number }>(
        `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
         VALUES ('ORN-SP-4142', 'taslak', $1, current_date, current_date + 3, 20, $2) RETURNING id`, [firma, kisi.yonetici]))!.id;
      return sp;
    });
    await ortam!.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORNTOP-', 0) ON CONFLICT (onek) DO NOTHING");
    const mNo = (await ortam!.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orntop-1', 'sarf', 'ORNTOP-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orntop-1', com: { ad: 'ORN Matkap', birim: 'adet' } }), kisi.yonetici]))!.no;
    const ara = (k: string, sorgu: string) => tamam<{ sonuclar: { id: number; kod: string; ad: string }[] }>(k, 'GET', `/toplantilar/konu-ara?${sorgu}`);
    const sp = (await ara(c.yonetici, 'tur=siparis&q=ORN-SP-4142')).sonuclar;
    assert.deepEqual(sp.map((x) => [x.id, x.kod]), [[siparisId, 'ORN-SP-4142']]);
    assert.ok(sp[0]!.ad.includes('ORN Müşteri 42'), sp[0]!.ad);
    const mz = (await ara(c.yonetici, 'tur=malzeme&q=ORNTOP')).sonuclar;
    assert.deepEqual(mz.map((x) => x.id), [mNo]);
    assert.ok(mz[0]!.ad.includes('ORN Matkap'), mz[0]!.ad);
    assert.deepEqual((await ara(c.yonetici, 'tur=siparis&q=O')).sonuclar, []);
    // Sipariş ve malzeme okuması olmayan toplantı yazarı bu türlerde hiçbir kayıt görmez (varlık sızmaz).
    const yazar = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz']);
    assert.deepEqual((await ara(yazar, 'tur=siparis&q=ORN-SP-4142')).sonuclar, []);
    assert.deepEqual((await ara(yazar, 'tur=malzeme&q=ORNTOP')).sonuclar, []);
    const okur = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz', 'siparisler.oku']);
    assert.deepEqual((await ara(okur, 'tur=siparis&q=ORN-SP-4142')).sonuclar.map((x) => x.id), [siparisId]);
    assert.deepEqual((await ara(okur, 'tur=malzeme&q=ORNTOP')).sonuclar, []);
    const malzemeci = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz', 'sayfa.malzemeler']);
    assert.deepEqual((await ara(malzemeci, 'tur=malzeme&q=ORNTOP')).sonuclar.map((x) => x.id), [mNo]);
    // Arama ucu toplantı yazma işlemi ister.
    const okuyucu = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.oku', 'siparisler.oku']);
    assert.equal((await istek(okuyucu, 'GET', '/toplantilar/konu-ara?tur=siparis&q=ORN-SP-4142')).durum, 403);
  });

  test('çoklu ilgili kayıt (4142-2): ana kayıt ve öteki kayıtlar sırasıyla saklanır; okuyamayana gizli, değiştirmede korunur; RFQ sayfası öteki kaydı da görür', async () => {
    const [firma, rfqId, siparisId, siparis2] = await ortam!.vt.tx(async (db) => {
      const f = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri 43', 'musteri', $1) RETURNING id", [kisi.yonetici]))!.id;
      const r = (await db.tek<{ id: number }>("INSERT INTO siparisler_rfq (no, firma_id, konu, olusturan_id) VALUES ('ORN-RFQ-43', $1, 'ORN Burç', $2) RETURNING id", [f, kisi.yonetici]))!.id;
      const sp = (await db.tek<{ id: number }>(
        `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
         VALUES ('ORN-SP-4143', 'taslak', $1, current_date, current_date + 3, 20, $2) RETURNING id`, [f, kisi.yonetici]))!.id;
      const sp2 = (await db.tek<{ id: number }>(
        `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
         VALUES ('ORN-SP-4144', 'taslak', $1, current_date, current_date + 3, 20, $2) RETURNING id`, [f, kisi.yonetici]))!.id;
      return [f, r, sp, sp2] as const;
    });
    await ortam!.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORNTIG-', 0) ON CONFLICT (onek) DO NOTHING");
    const malzeme = (await ortam!.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orntig-1', 'sarf', 'ORNTIG-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orntig-1', com: { ad: 'ORN Pens', birim: 'adet' } }), kisi.yonetici]))!.no;

    // Kurallar sözleşmede: ana kayıtsız öteki kayıt, ana kaydı tekrar eden ve iki kez eklenen reddedilir.
    for (const g of [
      { konu: { tur: 'serbest' as const }, ilgililer: [{ tur: 'firma' as const, id: firma }] },
      { konu: { tur: 'firma' as const, id: firma }, ilgililer: [{ tur: 'firma' as const, id: firma }] },
      { konu: { tur: 'firma' as const, id: firma }, ilgililer: [{ tur: 'rfq' as const, id: rfqId }, { tur: 'rfq' as const, id: rfqId }] },
    ]) assert.equal((await istek(c.yonetici, 'POST', '/toplantilar', govde(g))).durum, 400, JSON.stringify(g));

    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde({
      konu: { tur: 'siparis', id: siparisId }, ilgililer: [{ tur: 'rfq', id: rfqId }, { tur: 'malzeme', id: malzeme }, { tur: 'firma', id: firma }],
    }));
    assert.deepEqual([t.konuTuru, t.konu?.no, t.konu?.ad], ['siparis', 'ORN-SP-4143', 'ORN Müşteri 43']);
    assert.deepEqual(t.ilgililer.map((i) => [i.tur, i.id, i.no, i.ana]), [
      ['siparis', siparisId, 'ORN-SP-4143', true], ['rfq', rfqId, 'ORN-RFQ-43', false], ['malzeme', malzeme, t.ilgililer[2]!.no, false], ['firma', firma, null, false],
    ]);
    const eskiSutun = await ortam!.vt.tx((db) => db.tek<{ n: number }>('SELECT num_nonnulls(proje_id, uretim_emri_id, firma_id, rfq_id)::int AS n FROM toplantilar_toplanti WHERE id = $1', [t.id]));
    assert.equal(eskiSutun!.n, 0, 'sipariş ana kayıt eski sütunlara yazılmaz');
    const liste = await tamam<ToplantiListesiCevabi>(c.yonetici, 'GET', '/toplantilar?kapsam=yaklasan');
    assert.equal(liste.toplantilar.find((x) => x.id === t.id)?.konuTuru, 'siparis');

    // Okuma işlemi olmayan katılımcı yazar: sipariş, RFQ ve malzeme gizli (yalnız tür); eklediği firma görünür.
    const yazar = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz']);
    const yazarId = (await ortam!.vt.tx((db) => db.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Yetki Denemesi' ORDER BY id DESC LIMIT 1")))!.id;
    const t2 = await tamam<Toplanti>(c.yonetici, 'PUT', `/toplantilar/${String(t.id)}`, {
      ...govde({ konu: { tur: 'firma', id: firma }, ilgililer: [{ tur: 'siparis', id: siparisId }, { tur: 'rfq', id: rfqId }, { tur: 'malzeme', id: malzeme }] }),
      katilimcilar: [{ kisiId: yazarId, zorunlu: true }], surum: t.surum,
    });
    assert.deepEqual(t2.ilgililer.map((i) => [i.tur, i.ana]), [['firma', true], ['siparis', false], ['rfq', false], ['malzeme', false]]);
    assert.equal((await ortam!.vt.tx((db) => db.tek<{ firma_id: number }>('SELECT firma_id FROM toplantilar_toplanti WHERE id = $1', [t.id])))!.firma_id, firma);
    const gorunen = await tamam<Toplanti>(yazar, 'GET', `/toplantilar/${String(t.id)}`);
    assert.deepEqual(gorunen.ilgililer.map((i) => [i.tur, i.id, i.no, i.ad]), [['firma', firma, null, 'ORN Müşteri 43'], ['siparis', null, null, null], ['rfq', null, null, null], ['malzeme', null, null, null]]);
    // Formda gizli kayıt yoktur; yazar yalnız başlığı değiştirse de gizli kayıtlar korunur. Okuyamadığı siparişi ekleyemez.
    const yazarGovdesi = { ...govde({ baslik: 'ORN değişti', konu: { tur: 'firma', id: firma } }), katilimcilar: [{ kisiId: yazarId, zorunlu: true }], surum: gorunen.surum };
    const sonra = await tamam<Toplanti>(yazar, 'PUT', `/toplantilar/${String(t.id)}`, yazarGovdesi);
    assert.deepEqual(sonra.ilgililer.map((i) => i.tur), ['firma', 'siparis', 'rfq', 'malzeme']);
    const sipRed = await istek(yazar, 'PUT', `/toplantilar/${String(t.id)}`, { ...yazarGovdesi, ilgililer: [{ tur: 'siparis', id: siparis2 }], surum: sonra.surum });
    assert.deepEqual([sipRed.durum, JSON.stringify(sipRed.govde).includes('Sipariş bulunamadı.')], [400, true]);

    // RFQ sayfası RFQ'nun öteki ilgili kayıt olduğu toplantıyı da listeler.
    const rfqdekiler = await ortam!.vt.tx((db) => rfqToplantilari(db, { id: kisi.yonetici, ad: 'x', islemler: ['toplantilar.oku'] } as never, rfqId));
    assert.deepEqual(rfqdekiler.map((x) => x.id), [t.id]);
  });

  test('gizli ana kayıt (4142-2): okuyamayan yazar ana kaydı ne kaldırır ne değiştirir, "gizli" gönderip başlığı değiştirir; görmediği malzemeyi ekleyemez; en çok 10 kayıt; listede ilgili kayıtlar (4142-3)', async () => {
    const [firma, siparisId, firmalar] = await ortam!.vt.tx(async (db) => {
      const f = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri 45', 'musteri', $1) RETURNING id", [kisi.yonetici]))!.id;
      const sp = (await db.tek<{ id: number }>(
        `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
         VALUES ('ORN-SP-4145', 'taslak', $1, current_date, current_date + 3, 20, $2) RETURNING id`, [f, kisi.yonetici]))!.id;
      const ek = await db.sorgu<{ id: number }>(
        "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) SELECT 'ORN Firma 45-' || n, 'musteri', $1 FROM generate_series(1, 9) n RETURNING id", [kisi.yonetici]);
      return [f, sp, ek.map((x) => x.id)] as const;
    });
    await ortam!.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORNTIH-', 0) ON CONFLICT (onek) DO NOTHING");
    const malzeme = (await ortam!.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ornTih-1', 'sarf', 'ORNTIH-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'ornTih-1', com: { ad: 'ORN Rakor', birim: 'adet' } }), kisi.yonetici]))!.no;
    const yazar = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz']);
    const yazarId = (await ortam!.vt.tx((db) => db.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Yetki Denemesi' ORDER BY id DESC LIMIT 1")))!.id;
    const katilan = { katilimcilar: [{ kisiId: yazarId, zorunlu: true }] };
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', { ...govde({ konu: { tur: 'siparis', id: siparisId }, ilgililer: [{ tur: 'firma', id: firma }] }), ...katilan });
    const gorunen = await tamam<Toplanti>(yazar, 'GET', `/toplantilar/${String(t.id)}`);
    assert.deepEqual([gorunen.konu, gorunen.ilgililer.map((i) => [i.tur, i.id, i.ana])], [null, [['siparis', null, true], ['firma', firma, false]]]);
    const red = async (cerez: string, ek: Record<string, unknown>, ileti: string, surum: number) => {
      const r = await istek(cerez, 'PUT', `/toplantilar/${String(t.id)}`, { ...govde({ ilgililer: [{ tur: 'firma', id: firma }] }), ...katilan, surum, ...ek });
      assert.deepEqual([r.durum, JSON.stringify(r.govde).includes(ileti)], [400, true], `${JSON.stringify(ek)} ${JSON.stringify(r.govde)}`);
    };
    // Serbest yapmak ya da başka ana seçmek gizli anayı silerdi: reddedilir.
    await red(yazar, { konu: { tur: 'serbest' }, ilgililer: [] }, 'Göremediğiniz ana kayıt değiştirilemez.', gorunen.surum);
    await red(yazar, { konu: { tur: 'firma', id: firmalar[0] } }, 'Göremediğiniz ana kayıt değiştirilemez.', gorunen.surum);
    // "gizli" ana olduğu gibi kalır; başlık değişir.
    const sonra = await tamam<Toplanti>(yazar, 'PUT', `/toplantilar/${String(t.id)}`, {
      ...govde({ baslik: 'ORN gizli ana', konu: { tur: 'gizli' } as never, ilgililer: [{ tur: 'firma', id: firma }] }), ...katilan, surum: gorunen.surum,
    });
    assert.equal(sonra.baslik, 'ORN gizli ana');
    const yazilan = await tamam<Toplanti>(c.yonetici, 'GET', `/toplantilar/${String(t.id)}`);
    assert.deepEqual([yazilan.konuTuru, yazilan.ilgililer.map((i) => [i.tur, i.id, i.ana])], ['siparis', [['siparis', siparisId, true], ['firma', firma, false]]]);
    // Görebilen yazar "gizli" gönderemez; okuyamayan yazar malzeme ekleyemez (sayfa.malzemeler).
    await red(c.yonetici, { konu: { tur: 'gizli' } }, 'Konu seçin.', sonra.surum);
    await red(yazar, { konu: { tur: 'gizli' }, ilgililer: [{ tur: 'malzeme', id: malzeme }] }, 'Malzeme bulunamadı.', sonra.surum);

    // Ana görünür, öteki gizli: konu serbest olamaz (gizli öteki anasız kalırdı); gizli + formdakiler 10'u aşamaz.
    const t2 = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', { ...govde({ konu: { tur: 'firma', id: firma }, ilgililer: [{ tur: 'siparis', id: siparisId }] }), ...katilan });
    const red2 = async (ek: Record<string, unknown>, ileti: string) => {
      const r = await istek(yazar, 'PUT', `/toplantilar/${String(t2.id)}`, { ...govde(), ...katilan, surum: t2.surum, ...ek });
      assert.deepEqual([r.durum, JSON.stringify(r.govde).includes(ileti)], [400, true], `${JSON.stringify(ek)} ${JSON.stringify(r.govde)}`);
    };
    await red2({ konu: { tur: 'serbest' }, ilgililer: [] }, 'Göremediğiniz ilgili kayıtlar var; konu serbest yapılamaz.');
    await red2({ konu: { tur: 'firma', id: firma }, ilgililer: firmalar.map((id) => ({ tur: 'firma', id })) }, 'En çok 10 ilgili kayıt olur.');
    const dokuz = await tamam<Toplanti>(yazar, 'PUT', `/toplantilar/${String(t2.id)}`, {
      ...govde({ konu: { tur: 'firma', id: firma }, ilgililer: firmalar.slice(0, 8).map((id) => ({ tur: 'firma' as const, id })) }), ...katilan, surum: t2.surum,
    });
    assert.equal(dokuz.ilgililer.length, 10);

    // 4142-3: liste her toplantının ilgili kayıtlarını ana başta getirir; okuyamayana gizli kayıt yalnız türüyle gelir.
    const satir = async (cerez: string, id: number) => (await tamam<ToplantiListesiCevabi>(cerez, 'GET', '/toplantilar?kapsam=yaklasan')).toplantilar.find((x) => x.id === id);
    assert.deepEqual((await satir(c.yonetici, t.id))?.ilgililer.map((i) => [i.tur, i.id, i.no, i.ana]), [['siparis', siparisId, 'ORN-SP-4145', true], ['firma', firma, null, false]]);
    assert.deepEqual((await satir(yazar, t.id))?.ilgililer.map((i) => [i.tur, i.id, i.no, i.ad, i.ana]), [['siparis', null, null, null, true], ['firma', firma, null, 'ORN Müşteri 45', false]]);
    assert.equal((await satir(yazar, dokuz.id))?.ilgililer.length, 10);
  });

  test("RFQ maddelerinden toplantı (4057 a): gündem RFQ maddesine bağlanır; toplantıda yazılan RFQ'ya kaydolur ve tutanağa düşer; yetki ve RFQ aşaması sunucuda", async () => {
    const rfqId = (await ortam!.vt.tx(async (db) => {
      const firma = (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri 57', 'musteri', $1) RETURNING id", [kisi.yonetici]))!.id;
      return db.tek<{ id: number }>("INSERT INTO siparisler_rfq (no, firma_id, konu, olusturan_id) VALUES ('ORN-RFQ-57', $1, 'ORN Burç', $2) RETURNING id", [firma, kisi.yonetici]);
    }))!.id;
    const ODEME = 'rfq:odeme';
    const KARAR = 'go-no-go:musteri-onemi';
    // RFQ sayfasından seçilen maddeler: bilinmeyen ve tekrarlanan düşer; RFQ okuyamayana boş.
    const secilen = await tamam<{ maddeler: { anahtar: string; etiket: string; yazilir: boolean }[] }>(
      c.yonetici, 'GET', `/toplantilar/rfq-maddeleri?rfq=${String(rfqId)}&madde=${ODEME}&madde=${KARAR}&madde=rfq:yok-boyle&madde=${ODEME}`);
    assert.deepEqual(secilen.maddeler.map((m) => [m.anahtar, m.yazilir]), [[ODEME, true], [KARAR, false]]);
    assert.equal((await istek(c.yonetici, 'GET', `/toplantilar/rfq-maddeleri?rfq=${String(rfqId)}&madde=Kotu Anahtar`)).durum, 400);
    const toplantici = await rolluGiris({ giris: app, vt: ortam!.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz', 'toplantilar.oku']);
    assert.deepEqual((await tamam<{ maddeler: unknown[] }>(toplantici, 'GET', `/toplantilar/rfq-maddeleri?rfq=${String(rfqId)}&madde=${ODEME}`)).maddeler, []);

    const acGovdesi = (gundem: ToplantiAcGovdesi['gundem'], konu: ToplantiAcGovdesi['konu'] = { tur: 'rfq', id: rfqId }) =>
      govde({ baslik: 'ORN üretilebilirlik', sablon: 'uretilebilirlik-gg', gundem, konu, baslangic: an(gun(1), '10:00'), bitis: an(gun(1), '11:00') });
    // Bağ yalnız RFQ konusunda, aynı madde bir kez, madde RFQ'da olmalı; okuyamayan bağlayamaz.
    const ret = async (cerez: string, g: ToplantiAcGovdesi, ileti: string) => {
      const r = await istek<{ hata?: { mesaj?: string } }>(cerez, 'POST', '/toplantilar', g);
      assert.deepEqual([r.durum, JSON.stringify(r.govde).includes(ileti)], [400, true], JSON.stringify(r.govde));
    };
    await ret(c.yonetici, acGovdesi([{ metin: 'Ödeme', rfqMadde: ODEME }], { tur: 'serbest' }), 'yalnız RFQ konulu');
    await ret(c.yonetici, acGovdesi([{ metin: 'Ödeme', rfqMadde: ODEME }, { metin: 'Ödeme 2', rfqMadde: ODEME }]), 'iki kez');
    await ret(c.yonetici, acGovdesi([{ metin: 'Yok', rfqMadde: 'rfq:yok-boyle' }]), 'RFQ maddesi bulunamadı');
    assert.equal((await istek(c.yonetici, 'POST', '/toplantilar', acGovdesi([{ metin: 'Kötü', rfqMadde: 'Kotu' }]))).durum, 400);

    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', acGovdesi([{ metin: 'Ödeme şartı', rfqMadde: ODEME }, { metin: 'Müşteri önemi', rfqMadde: KARAR }, 'Genel']));
    assert.deepEqual(t.gundem, ['Ödeme şartı', 'Müşteri önemi', 'Genel']);
    assert.deepEqual(t.gundemMaddeleri.map((m) => [m.sira, m.rfqMadde, m.rfq?.deger ?? null, m.yazabilir]), [[1, ODEME, null, true], [2, KARAR, null, false], [3, null, null, false]]);
    const yol = `/toplantilar/${String(t.id)}`;

    // Toplantıda yazılan RFQ formuna kaydolur ve o maddenin tutanağına düşer (tek giriş).
    const yazildi = await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/gundem/1/rfq-yaz`, { deger: '60 gün', not: 'ORN teyit alınacak', beklenen: { deger: null, not: null } });
    assert.deepEqual([yazildi.gundemMaddeleri[0]!.rfq?.deger, yazildi.gundemMaddeleri[0]!.rfq?.not], ['60 gün', 'ORN teyit alınacak']);
    assert.deepEqual(yazildi.notlar.map((n) => [n.gundemSira, n.metin]), [[1, "RFQ'ya yazıldı · Ödeme şartı: 60 gün · ORN teyit alınacak"]]);
    const rfqCevabi = await ortam!.vt.tx((db) => db.tek<{ deger: string }>(
      "SELECT icerik->'cevaplar'->'odeme'->>'deger' AS deger FROM siparisler_rfq_form_kaydi WHERE rfq_id = $1 AND tur = 'rfq' ORDER BY id DESC LIMIT 1", [rfqId]));
    assert.equal(rfqCevabi?.deger, '60 gün');
    // Aynı değer yeniden yazılmaz: tutanağa yinelenen not düşmez.
    const gordugu = { deger: '60 gün', not: 'ORN teyit alınacak' };
    assert.equal((await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/gundem/1/rfq-yaz`, { ...gordugu, beklenen: gordugu })).notlar.length, 1);
    // Kayıp güncelleme yok: formu açtıktan sonra alan değiştiyse (arada başkası yazdı) eski görüntüyle yazılmaz, değer korunur.
    const eski = await istek<{ hata?: { mesaj?: string } }>(c.yonetici, 'POST', `${yol}/gundem/1/rfq-yaz`, { deger: '90 gün', not: null, beklenen: { deger: null, not: null } });
    assert.deepEqual([eski.durum, JSON.stringify(eski.govde).includes('siz açtıktan sonra değişti')], [409, true]);
    assert.equal((await tamam<Toplanti>(c.yonetici, 'GET', yol)).gundemMaddeleri[0]!.rfq?.deger, '60 gün');
    assert.equal((await istek(c.yonetici, 'POST', `${yol}/gundem/1/rfq-yaz`, { deger: '90 gün' })).durum, 400);
    // Bağsız madde, olmayan madde, RFQ'nun izin vermediği alan.
    assert.equal((await istek(c.yonetici, 'POST', `${yol}/gundem/3/rfq-yaz`, { deger: 'x', beklenen: { deger: null, not: null } })).durum, 400);
    assert.equal((await istek(c.yonetici, 'POST', `${yol}/gundem/9/rfq-yaz`, { deger: 'x', beklenen: { deger: null, not: null } })).durum, 404);
    assert.equal((await istek(c.yonetici, 'POST', `${yol}/gundem/2/rfq-yaz`, { deger: '3', beklenen: { deger: null, not: null } })).durum, 409);
    // Toplantı yazarı RFQ alanının yetkisi olmadan yazamaz; RFQ'yu okuyamayan bağın değerini görmez.
    assert.equal((await istek(toplantici, 'POST', `${yol}/gundem/1/rfq-yaz`, { deger: '30 gün', beklenen: gordugu })).durum, 403);
    const gorunen = await tamam<Toplanti>(toplantici, 'GET', yol);
    assert.deepEqual(gorunen.gundemMaddeleri.map((m) => [m.rfqMadde, m.rfq, m.yazabilir]), [[ODEME, null, false], [KARAR, null, false], [null, null, false]]);

    // Değiştirmede önceki bağ korunur (okuyamayan da başlığı değiştirebilir); konu RFQ'dan çıkarsa bağ reddedilir.
    const degisti = await tamam<Toplanti>(toplantici, 'PUT', yol, {
      ...acGovdesi(gorunen.gundemMaddeleri.map((m) => ({ metin: m.metin, rfqMadde: m.rfqMadde }))), baslik: 'ORN üretilebilirlik 2', surum: gorunen.surum,
    });
    assert.deepEqual(degisti.gundemMaddeleri.map((m) => m.rfqMadde), [ODEME, KARAR, null]);
    // Değiştirmede de bağ kuralı geçer: aynı madde iki kez ya da RFQ'da olmayan yeni madde reddedilir, toplantı değişmez.
    const retDegistir = async (gundem: ToplantiAcGovdesi['gundem'], ileti: string) => {
      const r = await istek(c.yonetici, 'PUT', yol, { ...acGovdesi(gundem), surum: degisti.surum });
      assert.deepEqual([r.durum, JSON.stringify(r.govde).includes(ileti)], [400, true], JSON.stringify(r.govde));
    };
    await retDegistir([{ metin: 'Ödeme', rfqMadde: ODEME }, { metin: 'Ödeme 2', rfqMadde: ODEME }], 'iki kez');
    await retDegistir([{ metin: 'Ödeme', rfqMadde: ODEME }, { metin: 'Yok', rfqMadde: 'rfq:yok-boyle' }], 'RFQ maddesi bulunamadı');
    assert.deepEqual((await tamam<Toplanti>(c.yonetici, 'GET', yol)).gundemMaddeleri.map((m) => m.rfqMadde), [ODEME, KARAR, null]);
    await ret(c.yonetici, acGovdesi([{ metin: 'Ödeme', rfqMadde: ODEME }], { tur: 'firma', id: 1 }), 'yalnız RFQ konulu');

    // Tutanak kapanınca toplantıdan RFQ'ya yazılmaz.
    await ortam!.vt.tx((db) => db.sorgu("UPDATE toplantilar_toplanti SET durum = 'yapildi', durum_zamani = now() WHERE id = $1", [t.id]));
    assert.equal((await istek(c.yonetici, 'POST', `${yol}/gundem/1/rfq-yaz`, { deger: '90 gün', beklenen: gordugu })).durum, 409);
    assert.equal((await tamam<Toplanti>(c.yonetici, 'GET', yol)).gundemMaddeleri[0]!.yazabilir, false);
  });

  test('önceki aksiyonlar: aynı şablonun önceki toplantısındaki açık aksiyon görünür; okuyanın göremediği toplantınınki gelmez, görüntüde de', async () => {
    const once = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', sablonlu({
      baslangic: an(gun(-3), '08:00'), bitis: an(gun(-3), '08:15'), katilimcilar: [{ kisiId: kisi.yabanci, zorunlu: true }],
    }));
    await tamam(c.yonetici, 'POST', `/toplantilar/${String(once.id)}/aksiyonlar`, { metin: 'ORN önceki aksiyon', sorumluKisiId: kisi.katilimci, sonTarih: gun(2), gundemSira: null });
    // İptal edilen ve başka şablonlu toplantının açık aksiyonu gelmez.
    const iptal = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', sablonlu({ baslangic: an(gun(-3), '09:00'), bitis: an(gun(-3), '09:15') }));
    await tamam(c.yonetici, 'POST', `/toplantilar/${String(iptal.id)}/aksiyonlar`, { metin: 'ORN iptal aksiyonu', sorumluKisiId: kisi.katilimci, sonTarih: gun(2), gundemSira: null });
    await tamam(c.yonetici, 'POST', `/toplantilar/${String(iptal.id)}/iptal`, { neden: 'Deneme', surum: iptal.surum });
    const baska = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', sablonlu({ baslangic: an(gun(-3), '10:00'), bitis: an(gun(-3), '10:15') }));
    await tamam(c.yonetici, 'POST', `/toplantilar/${String(baska.id)}/aksiyonlar`, { metin: 'ORN başka şablon aksiyonu', sorumluKisiId: kisi.katilimci, sonTarih: gun(2), gundemSira: null });
    await ortam.vt.tx((db) => db.sorgu("UPDATE toplantilar_toplanti SET sablon = 'devir-teslim' WHERE id = $1", [baska.id]));
    // Girdiler işlem ister (GIRDI_OKUMA_ISLEMLERI); kaynak işlemi olan katılımcı yeter.
    const okuyan = await rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur })(['oee.oku']);
    const okuyanId = (await ortam.vt.tx((db) => db.tek<{ id: number }>('SELECT max(id) AS id FROM kisi')))!.id;
    const sonra = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', sablonlu({ katilimcilar: [{ kisiId: kisi.katilimci, zorunlu: true }, { kisiId: okuyanId, zorunlu: false }] }));
    const g = await tamam<GirdilerCevabi>(c.yonetici, 'GET', `/toplantilar/${String(sonra.id)}/girdiler`);
    const blok = g.bloklar.find((b) => b.kod === 'onceki-aksiyonlar')!;
    assert.ok(blok.satirlar.some((x) => x.etiket.startsWith('ORN önceki aksiyon')), JSON.stringify(blok));
    assert.ok(!blok.satirlar.some((x) => x.etiket.startsWith('ORN iptal aksiyonu') || x.etiket.startsWith('ORN başka şablon aksiyonu')), JSON.stringify(blok));
    const onceki = (g2: GirdilerCevabi) => g2.bloklar.find((x) => x.kod === 'onceki-aksiyonlar')!.satirlar.some((x) => x.etiket.startsWith('ORN önceki aksiyon'));

    // toplantilar.oku olmayan yazar kendi toplantısında, göremediği önceki toplantının aksiyonunu görmez (TOP-6).
    const yazar = await rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur })(['sayfa.toplantilar', 'toplantilar.yaz']);
    const kendi = await tamam<Toplanti>(yazar, 'POST', '/toplantilar', sablonlu());
    assert.equal(onceki(await tamam<GirdilerCevabi>(yazar, 'GET', `/toplantilar/${String(kendi.id)}/girdiler`)), false);

    // Görüntü kapatanın gördüğüyle alınır; katılımcı önceki toplantıyı görmüyorsa satır ona gitmez, kaynak kimliği cevapta yoktur.
    await tamam(c.yonetici, 'POST', `/toplantilar/${String(sonra.id)}/yapildi`, { surum: sonra.surum });
    const yon = await tamam<GirdilerCevabi>(c.yonetici, 'GET', `/toplantilar/${String(sonra.id)}/girdiler`);
    assert.equal(yon.kaynak, 'goruntu');
    assert.equal(onceki(yon), true);
    assert.ok(!JSON.stringify(yon).includes('kaynakToplantiId'));
    const kat = await tamam<GirdilerCevabi>(okuyan, 'GET', `/toplantilar/${String(sonra.id)}/girdiler`);
    assert.equal(onceki(kat), false);
    // İşlemsiz katılımcı toplantıyı görür, girdileri görmez.
    assert.equal((await istek(c.katilimci, 'GET', `/toplantilar/${String(sonra.id)}`)).durum, 200);
    assert.equal((await istek(c.katilimci, 'GET', `/toplantilar/${String(sonra.id)}/girdiler`)).durum, 403);
  });

  test('kapanış katılımcılara tutanak özeti gönderir; aksiyon sorumlusuna görev bildirimi gider, bitince kapanır', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', sablonlu({ katilimcilar: [{ kisiId: kisi.yabanci, zorunlu: true }] }));
    const yol = `/toplantilar/${String(t.id)}`;
    const once = (await bildirimler(kisi.yabanci)).length;
    const a = (await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/aksiyonlar`, { metin: 'Takımı değiştir', sorumluKisiId: kisi.yabanci, sonTarih: gun(2), gundemSira: 2 })).aksiyonlar[0]!;
    await tamam(c.yonetici, 'POST', `${yol}/kararlar`, { metin: 'Karar', gundemSira: null });
    await tamam(c.yonetici, 'POST', `${yol}/yapildi`, { surum: t.surum });
    assert.deepEqual((await bildirimler(kisi.yabanci)).slice(once).map((b) => b.tur), ['toplantilar.aksiyon', 'toplantilar.tutanak']);
    const baslik = await ortam.vt.tx((db) => db.tek<{ baslik: string }>(
      "SELECT baslik FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = 'toplantilar.tutanak' ORDER BY id DESC LIMIT 1", [kisi.yabanci]));
    assert.equal(baslik?.baslik, 'Üretim GG: 1 karar, 1 aksiyon');
    assert.equal((await bildirimler(kisi.yonetici)).filter((b) => b.yol === `/profil/toplantilarim/${String(t.id)}`).length, 0, 'yapan kendi bildirimini almaz');

    await tamam(c.yonetici, 'POST', `${yol}/aksiyonlar/${String(a.id)}/durum`, { durum: 'bitti', surum: a.surum });
    const acik = await ortam.vt.tx((db) => db.tek<{ n: number }>(
      'SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tekil_anahtar = $1 AND yapildi IS NULL', [`toplantilar.aksiyon:${String(a.id)}`]));
    assert.equal(acik?.n, 0);
  });

  test('hatırlatma: yarın son tarihli ve gecikmiş açık aksiyona birer kez gider', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', sablonlu({ katilimcilar: [{ kisiId: kisi.katilimci, zorunlu: true }] }));
    const yol = `/toplantilar/${String(t.id)}`;
    await tamam(c.yonetici, 'POST', `${yol}/aksiyonlar`, { metin: 'Yarın biten', sorumluKisiId: kisi.katilimci, sonTarih: gun(1), gundemSira: null });
    const son = await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/aksiyonlar`, { metin: 'Gecikmiş', sorumluKisiId: kisi.katilimci, sonTarih: gun(1), gundemSira: null });
    const gec = son.aksiyonlar.find((x) => x.metin === 'Gecikmiş')!;
    await ortam.vt.tx((db) => db.sorgu('UPDATE toplantilar_aksiyon SET son_tarih = $2 WHERE id = $1', [gec.id, gun(-2)]));
    const anahtarlar = son.aksiyonlar.flatMap((x) => [`toplantilar.aksiyon-yaklasti:${String(x.id)}`, `toplantilar.aksiyon-gecikti:${String(x.id)}`]);
    const izler = () => ortam.vt.tx((db) => db.sorgu<{ tur: string; tekil_anahtar: string }>(
      'SELECT tur, tekil_anahtar FROM bildirim_kaydi WHERE kisi_id = $1 AND tekil_anahtar = ANY($2) ORDER BY tur', [kisi.katilimci, anahtarlar]));
    await ortam.vt.tx((db) => aksiyonHatirlatmalari(db));
    const bir = await izler();
    assert.deepEqual(bir.map((x) => x.tur), ['toplantilar.aksiyon-gecikti', 'toplantilar.aksiyon-yaklasti']);
    assert.equal(bir[0]!.tekil_anahtar, `toplantilar.aksiyon-gecikti:${String(gec.id)}`);
    await ortam.vt.tx((db) => aksiyonHatirlatmalari(db));
    assert.equal((await izler()).length, 2, 'ikinci çalışma yeniden göndermez');
  });

  // --- 4973: aksiyon ile görevi birlikte kapanır ---
  type Gorev = { id: number; surum: number; durum: string };
  const gorevSatiri = async (id: number): Promise<Gorev> =>
    (await ortam.vt.tx((db) => db.tek<Gorev>('SELECT id, surum, durum FROM projeler_gorev WHERE id = $1', [id])))!;
  const acikBildirim = async (anahtar: string): Promise<number> =>
    (await ortam.vt.tx((db) => db.tek<{ n: number }>('SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tekil_anahtar = $1 AND okundu IS NULL', [anahtar])))!.n;
  const acikSayisi = async (id: number): Promise<number | undefined> =>
    (await tamam<ToplantiListesiCevabi>(c.yonetici, 'GET', '/toplantilar')).toplantilar.find((x) => x.id === id)?.acikAksiyon;
  // Sorumlusu yönetici olan, göreve çevrilmiş aksiyon; `konu` verilmezse projesizdir.
  async function gorevliAksiyon(projeli: boolean, sorumluKisiId = kisi.yonetici) {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde(projeli ? { konu: { tur: 'proje', id: projeId } } : {}));
    const yol = `/toplantilar/${String(t.id)}`;
    const a = (await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/aksiyonlar`, { metin: 'ORN eş aksiyon', sorumluKisiId, sonTarih: gun(3) })).aksiyonlar[0]!;
    const b = (await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/aksiyonlar/${String(a.id)}/gorev`, { surum: a.surum })).aksiyonlar[0]!;
    const oku = async () => (await tamam<Toplanti>(c.yonetici, 'GET', yol)).aksiyonlar[0]!;
    const durumYaz = async (durum: 'acik' | 'bitti' | 'iptal') => istek<{ mesaj: string }>(c.yonetici, 'POST', `${yol}/aksiyonlar/${String(a.id)}/durum`, { durum, surum: (await oku()).surum });
    return { t, yol, aksiyonId: a.id, gorevId: b.gorev!.id, oku, durumYaz };
  }
  const gorevKomutu = async (gorevId: number, komut: string, ek: object = {}) =>
    istek<{ mesaj: string }>(c.yonetici, 'POST', `/projeler/gorevler/${String(gorevId)}/${komut}`, { surum: (await gorevSatiri(gorevId)).surum, ...ek });

  test('TOP-28 görev bitince aksiyonu da biter: açık sayısı düşer, aksiyon bildirimi kapanır', async () => {
    const x = await gorevliAksiyon(true);
    assert.equal(await acikSayisi(x.t.id), 1);
    assert.equal((await gorevKomutu(x.gorevId, 'bitir')).durum, 200);
    assert.equal((await x.oku()).durum, 'bitti');
    assert.equal(await acikSayisi(x.t.id), 0);
    // Bitmiş görevin aksiyonu toplantıdan geri açılmaz ya da iptal edilmez.
    assert.equal((await x.durumYaz('acik')).durum, 409);
    assert.equal((await x.durumYaz('iptal')).durum, 409);
    assert.equal((await gorevSatiri(x.gorevId)).durum, 'bitti');
  });

  test('TOP-33 sorumlu kendi aksiyonunu düzenleme yetkisi olmadan bitirir; iptal, yeniden açma, başkasının aksiyonu ve göremediği toplantı 403', async () => {
    const t = await tamam<Toplanti>(c.yonetici, 'POST', '/toplantilar', govde());
    const yol = `/toplantilar/${String(t.id)}`;
    const ekle = async (sorumluKisiId: number) =>
      (await tamam<Toplanti>(c.yonetici, 'POST', `${yol}/aksiyonlar`, { metin: 'ORN sorumlu', sorumluKisiId, sonTarih: gun(3) })).aksiyonlar.at(-1)!.id;
    const [kendi, baskasi, disarida] = [await ekle(kisi.katilimci), await ekle(kisi.yonetici), await ekle(kisi.yabanci)];
    const aksiyonlar = async (cerez: string) => (await tamam<Toplanti>(cerez, 'GET', yol)).aksiyonlar;
    const yaz = async (cerez: string, id: number, durum: string) =>
      (await istek(cerez, 'POST', `${yol}/aksiyonlar/${String(id)}/durum`, { durum, surum: (await aksiyonlar(c.yonetici)).find((a) => a.id === id)!.surum })).durum;
    assert.deepEqual((await aksiyonlar(c.katilimci)).map((a) => a.bitirebilir), [true, false, false]);
    assert.deepEqual((await aksiyonlar(c.yonetici)).map((a) => a.bitirebilir), [true, true, true]);
    assert.deepEqual([await yaz(c.katilimci, kendi, 'iptal'), await yaz(c.katilimci, baskasi, 'bitti'), await yaz(c.yabanci, disarida, 'bitti')], [403, 403, 403]);
    assert.deepEqual((await aksiyonlar(c.yonetici)).map((a) => a.durum), ['acik', 'acik', 'acik']);
    assert.equal(await acikBildirim(`toplantilar.aksiyon:${String(kendi)}`), 1);
    assert.equal(await yaz(c.katilimci, kendi, 'bitti'), 200);
    assert.deepEqual([(await aksiyonlar(c.katilimci))[0]!.durum, (await aksiyonlar(c.katilimci))[0]!.bitirebilir, await acikBildirim(`toplantilar.aksiyon:${String(kendi)}`)], ['bitti', false, 0]);
    assert.equal(await yaz(c.katilimci, kendi, 'acik'), 403, 'yeniden açmak düzenleyendedir');
    // İptal edilen aksiyonu sorumlu "Bitti"ye çeviremez.
    const iptalli = await ekle(kisi.katilimci);
    assert.equal(await yaz(c.yonetici, iptalli, 'iptal'), 200);
    assert.equal(await yaz(c.katilimci, iptalli, 'bitti'), 409);
  });

  test('TOP-33 sorumlunun bitirdiği aksiyonun kendi görevi de biter; görev başkasına devredildiyse 409 ve ikisi de açık kalır; iptal edilen toplantıda 409', async () => {
    const bitir = async (x: Awaited<ReturnType<typeof gorevliAksiyon>>) =>
      istek<{ mesaj: string }>(c.katilimci, 'POST', `${x.yol}/aksiyonlar/${String(x.aksiyonId)}/durum`, { durum: 'bitti', surum: (await x.oku()).surum });
    const x = await gorevliAksiyon(false, kisi.katilimci);
    assert.equal((await bitir(x)).durum, 200);
    assert.deepEqual([(await x.oku()).durum, (await gorevSatiri(x.gorevId)).durum], ['bitti', 'bitti']);
    const y = await gorevliAksiyon(false, kisi.katilimci);
    await ortam.vt.tx((db) => db.sorgu('UPDATE projeler_gorev SET sorumlu_kisi_id = $2 WHERE id = $1', [y.gorevId, kisi.yabanci]));
    const ret = await bitir(y);
    assert.deepEqual([ret.durum, ret.govde.mesaj], [409, 'Bu aksiyonun görevi başka kişide; görev bitince aksiyon da biter.']);
    assert.deepEqual([(await y.oku()).durum, (await gorevSatiri(y.gorevId)).durum], ['acik', 'yapilacak']);
    assert.equal((await tamam<Toplanti>(c.katilimci, 'GET', y.yol)).aksiyonlar[0]!.bitirebilir, false);
    const z = await gorevliAksiyon(false, kisi.katilimci);
    await tamam(c.yonetici, 'POST', `${z.yol}/iptal`, { neden: 'ORN ertelendi', surum: z.t.surum });
    assert.equal((await bitir(z)).durum, 409);
  });

  test('TOP-29 projesiz görevde yanlış "Bitti" toplantıdan geri alınır: görev sürüyor olur, sorumluya yeniden haber gider, geçmişe yazılır', async () => {
    const x = await gorevliAksiyon(false, kisi.katilimci);
    const atandi = `projeler.gorev-atandi:gorev-${String(x.gorevId)}`;
    assert.equal((await x.durumYaz('bitti')).durum, 200);
    assert.deepEqual([(await gorevSatiri(x.gorevId)).durum, await acikBildirim(atandi)], ['bitti', 0]);
    const iptal = await x.durumYaz('iptal');
    assert.deepEqual([iptal.durum, iptal.govde.mesaj], [409, 'Bu aksiyonun görevi bitti; iptal etmek için önce aksiyonu yeniden açın.']);
    assert.equal((await x.durumYaz('acik')).durum, 200);
    const son = await x.oku();
    assert.deepEqual([son.durum, son.gorev?.durum, await acikBildirim(atandi)], ['acik', 'suruyor', 1]);
    const g = await ortam.vt.tx((db) => db.tek<{ ilerleme: number; gercek_bitis: string | null }>('SELECT ilerleme, gercek_bitis FROM projeler_gorev WHERE id = $1', [x.gorevId]));
    assert.deepEqual(g, { ilerleme: 0, gercek_bitis: null });
    const olaylar = await ortam.vt.tx((db) => db.sorgu<{ olay: string; gerekce: string | null }>('SELECT olay, gerekce FROM projeler_gorev_olayi WHERE gorev_id = $1 ORDER BY id', [x.gorevId]));
    assert.deepEqual(olaylar, [{ olay: 'bitti', gerekce: null }, { olay: 'geri', gerekce: 'Toplantıdaki aksiyon yeniden açıldı.' }]);
    assert.equal((await x.durumYaz('bitti')).durum, 200, 'açılan aksiyon yeniden bitirilir');
    assert.equal((await gorevSatiri(x.gorevId)).durum, 'bitti');
  });

  test('TOP-29 geri alınan "Bitti" yalnız kendi işaretlediği adımları açar; önceden yapılan adım kalır, ilerleme ona göre yazılır', async () => {
    const x = await gorevliAksiyon(false, kisi.katilimci);
    await ortam.vt.tx((db) => db.sorgu(
      `INSERT INTO projeler_gorev_adimi (gorev_id, sira, ad, yapildi, yapan_id, an)
       VALUES ($1, 1, 'ORN yapılmış', true, $2, now() - interval '1 hour'), ($1, 2, 'ORN açık', false, NULL, NULL)`, [x.gorevId, kisi.katilimci]));
    const adimlar = () => ortam.vt.tx((db) => db.sorgu<{ yapildi: boolean }>('SELECT yapildi FROM projeler_gorev_adimi WHERE gorev_id = $1 ORDER BY sira', [x.gorevId]));
    assert.equal((await x.durumYaz('bitti')).durum, 200);
    assert.deepEqual((await adimlar()).map((a) => a.yapildi), [true, true]);
    assert.equal((await x.durumYaz('acik')).durum, 200);
    assert.deepEqual((await adimlar()).map((a) => a.yapildi), [true, false]);
    const g = await ortam.vt.tx((db) => db.tek<{ ilerleme: number }>('SELECT ilerleme FROM projeler_gorev WHERE id = $1', [x.gorevId]));
    assert.equal(g?.ilerleme, 50);
  });

  test('TOP-28 bitmiş görev proje yönetiminde yeniden açılınca aksiyon da açılır; iptal edilen görev aksiyonu açık bırakır', async () => {
    const x = await gorevliAksiyon(true);
    const duzenle = async (durum: string) => gorevKomutu(x.gorevId, 'guncelle', {
      ad: 'ORN eş aksiyon', planBaslangic: gun(0), planBitis: gun(3), sorumluKisiId: kisi.yonetici, ilerleme: 0, durum,
      ...(durum === 'bitti' ? { gercekBaslangic: gun(0), gercekBitis: gun(0) } : {}),
    });
    assert.equal((await duzenle('bitti')).durum, 200);
    assert.equal((await x.oku()).durum, 'bitti');
    const geri = await duzenle('suruyor');
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.equal((await x.oku()).durum, 'acik');
    assert.equal((await gorevKomutu(x.gorevId, 'iptal', { gerekce: 'ORN deneme' })).durum, 200);
    const son = await x.oku();
    assert.deepEqual([son.durum, son.gorev], ['acik', null]);
  });

  test('TOP-28 aksiyon bitince görevi biter, iptal edilince iptal olur; atama bildirimi kapanır, geçmişe yazılır', async () => {
    for (const [durum, olay] of [['bitti', 'bitti'], ['iptal', 'iptal']] as const) {
      const x = await gorevliAksiyon(true, kisi.katilimci);
      assert.equal(await acikBildirim(`projeler.gorev-atandi:gorev-${String(x.gorevId)}`), 1);
      assert.equal((await x.durumYaz(durum)).durum, 200);
      assert.equal((await gorevSatiri(x.gorevId)).durum, durum);
      assert.equal(await acikBildirim(`projeler.gorev-atandi:gorev-${String(x.gorevId)}`), 0);
      const olaylar = await ortam.vt.tx((db) => db.sorgu<{ olay: string; kisi_id: number }>('SELECT olay, kisi_id FROM projeler_gorev_olayi WHERE gorev_id = $1', [x.gorevId]));
      assert.deepEqual(olaylar, [{ olay, kisi_id: kisi.yonetici }]);
    }
  });

  test('TOP-28 kontrol edeni olan görev toplantıdan bitmez, aksiyon açık kalır; görev kontrole geçince değil onaylanınca aksiyon biter', async () => {
    const x = await gorevliAksiyon(true);
    await ortam.vt.tx((db) => db.sorgu('UPDATE projeler_gorev SET kontrol_kisi_id = $2 WHERE id = $1', [x.gorevId, kisi.yabanci]));
    const ret = await x.durumYaz('bitti');
    assert.equal(ret.durum, 409);
    assert.match(ret.govde.mesaj, /kontrol ister/);
    assert.deepEqual([(await x.oku()).durum, (await gorevSatiri(x.gorevId)).durum], ['acik', 'yapilacak']);
    assert.equal((await gorevKomutu(x.gorevId, 'bitir')).durum, 200);
    assert.deepEqual([(await x.oku()).durum, (await gorevSatiri(x.gorevId)).durum], ['acik', 'kontrolde']);
    // Bitiren kendi işini onaylayamaz: kontrol eden yönetici olsun diye bitiren kişi ve sorumlu başkası yapılır.
    await ortam.vt.tx(async (db) => {
      await db.sorgu('UPDATE projeler_gorev SET kontrol_kisi_id = $2, sorumlu_kisi_id = $3 WHERE id = $1', [x.gorevId, kisi.yonetici, kisi.yabanci]);
      await db.sorgu("INSERT INTO projeler_gorev_olayi (gorev_id, olay, kisi_id, an) VALUES ($1, 'bitti', $2, now() + interval '1 second')", [x.gorevId, kisi.yabanci]);
    });
    const onay = await gorevKomutu(x.gorevId, 'onayla');
    assert.equal(onay.durum, 200, JSON.stringify(onay.govde));
    assert.equal((await x.oku()).durum, 'bitti');
  });

  test('TOP-28 kanıt isteyen görev kanıtsız toplantıdan bitmez', async () => {
    const x = await gorevliAksiyon(true);
    await ortam.vt.tx((db) => db.sorgu('UPDATE projeler_gorev SET kanit_zorunlu = true WHERE id = $1', [x.gorevId]));
    assert.equal((await x.durumYaz('bitti')).durum, 409);
    assert.deepEqual([(await x.oku()).durum, (await gorevSatiri(x.gorevId)).durum], ['acik', 'yapilacak']);
  });

  // Görev yazan işlem önce görevi, sonra aksiyonu kilitler. Aksiyon komutu görevi beklerken aksiyonu tutuyorsa ikisi birbirini bekler.
  test('TOP-28 aksiyon komutu görevin kilidini beklerken aksiyonu kilitli tutmaz', async () => {
    const x = await gorevliAksiyon(true);
    let komut: Promise<Cevap<{ mesaj: string }>> | undefined;
    await ortam.vt.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM projeler_gorev WHERE id = $1 FOR UPDATE', [x.gorevId]);
      const surum = (await db.tek<{ surum: number }>('SELECT surum FROM toplantilar_aksiyon WHERE id = $1', [x.aksiyonId]))!.surum;
      komut = istek(c.yonetici, 'POST', `${x.yol}/aksiyonlar/${String(x.aksiyonId)}/durum`, { durum: 'bitti', surum });
      let bekleyen = 0;
      for (let i = 0; i < 100 && bekleyen === 0; i += 1) {
        await db.sorgu('SELECT pg_sleep(0.02)');
        bekleyen = (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))'))!.n;
      }
      assert.equal(bekleyen, 1, 'komut görevin kilidini beklemeliydi');
      await db.sorgu('SELECT 1 FROM toplantilar_aksiyon WHERE id = $1 FOR UPDATE NOWAIT', [x.aksiyonId]);
    });
    assert.equal((await komut!).durum, 200);
    assert.deepEqual([(await x.oku()).durum, (await gorevSatiri(x.gorevId)).durum], ['bitti', 'bitti']);
  });

  test('TOP-28 eskiden kalan uyuşmazlık saatlik işte kapanır: görevi bitmiş aksiyon biter, hatırlatma gitmez; görevi süren aksiyon kalır', async () => {
    const biten = await gorevliAksiyon(true);
    const suren = await gorevliAksiyon(true);
    await ortam.vt.tx(async (db) => {
      await db.sorgu("UPDATE projeler_gorev SET durum = 'bitti', gercek_baslangic = current_date, gercek_bitis = current_date, ilerleme = 100 WHERE id = $1", [biten.gorevId]);
      await db.sorgu('UPDATE toplantilar_aksiyon SET son_tarih = $2 WHERE id = $1', [biten.aksiyonId, gun(-2)]);
    });
    await ortam.vt.tx((db) => isler[0]!.calis!(db, { uyar: () => undefined, hata: () => undefined }));
    assert.deepEqual([(await biten.oku()).durum, (await suren.oku()).durum], ['bitti', 'acik']);
    assert.equal(await acikBildirim(`toplantilar.aksiyon-gecikti:${String(biten.aksiyonId)}`), 0);
  });

  test('TOP-28 aksiyon bitince görevin açık adımları işaretlenir; önceden bitmiş görev ikinci kez bitirilmez', async () => {
    const x = await gorevliAksiyon(true);
    await ortam.vt.tx((db) => db.sorgu("INSERT INTO projeler_gorev_adimi (gorev_id, sira, ad) VALUES ($1, 1, 'ORN adım')", [x.gorevId]));
    assert.equal((await x.durumYaz('bitti')).durum, 200);
    const adim = await ortam.vt.tx((db) => db.tek<{ yapildi: boolean; yapan_id: number }>('SELECT yapildi, yapan_id FROM projeler_gorev_adimi WHERE gorev_id = $1', [x.gorevId]));
    assert.deepEqual(adim, { yapildi: true, yapan_id: kisi.yonetici });
    // Eskiden kalan uyuşmazlık: görev bitmiş, aksiyon açık. Saatlik işten önce toplantıdan "Bitti" denir.
    await ortam.vt.tx((db) => db.sorgu("UPDATE toplantilar_aksiyon SET durum = 'acik' WHERE id = $1", [x.aksiyonId]));
    const once = (await gorevSatiri(x.gorevId)).surum;
    assert.equal((await x.durumYaz('bitti')).durum, 200);
    assert.deepEqual([(await x.oku()).durum, (await gorevSatiri(x.gorevId)).surum], ['bitti', once]);
  });

  test('TOP-28 kontrol bekleyen görevin aksiyonu iptal edilince kontrol bildirimi kapanır; iptal edilen aksiyon görevle birlikte bitmez', async () => {
    const x = await gorevliAksiyon(true);
    await ortam.vt.tx((db) => db.sorgu('UPDATE projeler_gorev SET kontrol_kisi_id = $2 WHERE id = $1', [x.gorevId, kisi.yabanci]));
    assert.equal((await gorevKomutu(x.gorevId, 'bitir')).durum, 200);
    const acik = async () => (await ortam.vt.tx((db) => db.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tekil_anahtar LIKE 'projeler.gorev-kontrol-bekliyor:' || $1::text || '%' AND okundu IS NULL", [x.gorevId])))!.n;
    assert.equal(await acik(), 1);
    assert.equal((await x.durumYaz('iptal')).durum, 200);
    assert.equal(await acik(), 0);
    assert.deepEqual(await ortam.vt.tx((db) => onayKarari(db, 'projeler.gorev-kontrol-bekliyor', x.gorevId)), ['geri-cekildi', kisi.yonetici, null]);
    await ortam.vt.tx((db) => aksiyonuGoreveEsitle(db, { aksiyonId: x.aksiyonId, bitti: true }));
    assert.equal((await x.oku()).durum, 'iptal');
  });
});
