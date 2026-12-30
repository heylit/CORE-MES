import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { DuzeltmeSatiri, IleriListesi, TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { calismaTakvimleri, duzenDegistiDinle, kisiVardiyalari, kisilerinIsGunleri, planDuzenleri, tesisIsGunleri, vardiyaKadrosu, vardiyaMatrisi, vardiyaTanimlari } from './disari.ts';
import { ileriDegisiklikIptal, ileriDegisiklikYaz } from './ileri.ts';
import { haftaGunu, tarihEkle } from './kurallar.ts';
import type { SakliDuzen } from './kurallar.ts';
import { duzeniSakla, gunlukMesai, ofisMesaisi, takvim } from './servis.ts';
import { bugun as bugunOku } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
const bekleme = () => { let resolve!: (d: undefined) => void; const promise = new Promise<undefined>((r) => { resolve = r; }); return { promise, resolve }; };

describe('4931 D2a: ileri tarihli vardiya değişikliği (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '', bugun = '';
  let merkez = 0, merkezB = 0, istasyonB = 0, gunduz = 0, aksam = 0, kisi = 0, kisiB = 0, ofisci = 0, departman = 0;
  let yonetici: Kullanici, planci: Kullanici, kisitli: Kullanici, tanimci: Kullanici, okur: Kullanici;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  // n gün sonra (eksi: önce).
  const g = (n: number): string => tarihEkle(bugun, n);
  const komut = async (url: string, payload: unknown) => {
    const y = await app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: payload as object });
    return { durum: y.statusCode, govde: y.json() as TakvimCevabi };
  };
  const tamam = async (url: string, payload: unknown) => {
    const y = await komut(url, payload);
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    return y.govde;
  };
  const kisiSatiri = (deger: number | null, hedefId = kisi): DuzeltmeSatiri => ({ tur: 'kisi', hedefId, deger });
  const matris = (n: number, ...deger: number[]): DuzeltmeSatiri => ({ tur: 'matris', hedefId: merkez, gun: haftaGunu(g(n)), deger });
  const saat = (hedefId: number, baslangic: string, bitis: string, mola = '10'): DuzeltmeSatiri => (
    { tur: 'vardiya', hedefId, deger: { baslangic, bitis, aktif: true, molalar: [{ baslangic: `${mola}:00`, bitis: `${mola}:30` }] } });
  const yaz = (n: number, satirlar: DuzeltmeSatiri[], kim: () => Kullanici = () => planci) => tx((db) => ileriDegisiklikYaz(db, kim(), { ilkGun: g(n), satirlar }));
  // İlk günü geçmiş kayıt komutla yazılamaz: günün gelmesi, kaydın ilk günü geriye alınarak denenir.
  const gunuGelsin = (n: number) => o().sahip.sorgu("UPDATE vardiya_ileri_degisiklik SET ilk_gun = ilk_gun - $1::int WHERE durum = 'bekliyor'", [n]);
  const kayitlar = () => o().sahip.sorgu<{ id: number; durum: string; kapatan: number | null; yazan: number; surum: number }>(
    'SELECT id, durum, kapatan_id AS kapatan, yazan_id AS yazan, surum FROM vardiya_ileri_degisiklik ORDER BY id');
  const durumlar = async () => (await kayitlar()).map((k) => k.durum);
  const gecmis = () => o().sahip.sorgu<{ g: string; duzen: SakliDuzen }>("SELECT to_char(son_gun, 'YYYY-MM-DD') AS g, duzen FROM vardiya_duzen_gecmisi ORDER BY son_gun");
  const kisininVardiyalari = (ilk: number, son: number, id = kisi) => tx(async (db) => {
    const sonuc: (number | null)[] = [];
    for (let i = ilk; i <= son; i += 1) sonuc.push((await gunlukMesai(db, g(i))).satirlar.find((x) => x.kisiId === id)!.vardiyaId);
    return sonuc;
  });
  const dakikalar = async (ilk: number, son: number, id = merkez) => (await tx((db) => calismaTakvimleri(db, [{ tur: 'is-merkezi', id }], { baslangic: g(ilk), bitis: g(son) })))
    .get(`is-merkezi:${id}`)!.gunler.map((x) => x.dakika);
  // Düzeni okuyan bütün işlevler, verilen aralıkta.
  const hepsi = (ilk: number, son: number) => tx(async (db) => {
    const gunler = Array.from({ length: son - ilk + 1 }, (_, i) => g(ilk + i));
    const aralik = { baslangic: g(ilk), bitis: g(son) };
    const sirayla = async <T>(is: (t: string) => Promise<T>) => { const l: T[] = []; for (const t of gunler) l.push(await is(t)); return l; };
    return {
      takvim: await takvim(db), takvimler: await sirayla((t) => takvim(db, t)),
      calisma: [...await calismaTakvimleri(db, [{ tur: 'is-merkezi', id: merkez }, { tur: 'is-merkezi', id: merkezB }, { tur: 'kisi', id: kisi }], aralik)],
      mesai: await sirayla((t) => gunlukMesai(db, t)), kadro: await sirayla((t) => vardiyaKadrosu(db, t)), bugunkuKadro: await vardiyaKadrosu(db),
      isGunleri: [...await kisilerinIsGunleri(db, [kisi, kisiB, ofisci], aralik)], tesis: await tesisIsGunleri(db, aralik),
      matris: await vardiyaMatrisi(db), kisiler: await kisiVardiyalari(db), vardiyalar: await vardiyaTanimlari(db), plan: await planDuzenleri(db),
    };
  });

  before(async () => {
    ortam = await testVeritabaniKur('vardiya_ileri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const kisiAc = (kullaniciAdi: string) => tx((db) => yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }));
    const kullanici = async (id: number) => (await tx((db) => kullaniciYukle(db, id)))!;
    const rollu = async (ad: string, islemler: string[]) => {
      const id = await kisiAc(ad);
      const rol = (await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${ad}`]))!.id;
      await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, i FROM unnest($2::text[]) i', [rol, islemler]);
      await o().sahip.sorgu('INSERT INTO kisi_rolu (kisi_id, rol_id) VALUES ($1, $2)', [id, rol]);
      await o().sahip.sorgu('DELETE FROM kisi_rolu WHERE kisi_id = $1 AND rol_id <> $2', [id, rol]);
      return id;
    };
    yonetici = await kullanici(await kisiAc('yonetici'));
    planci = await kullanici(await kisiAc('planci'));
    [kisi, kisiB, ofisci] = [await kisiAc('operatora'), await kisiAc('operatorb'), await kisiAc('ofisci')];
    cerez = String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } })).headers['set-cookie']).split(';')[0]!;
    merkez = (await tamam('/is-merkezleri', { kod: 'VI-A', ad: 'Deneme merkez', aciklama: null }) as unknown as { id: number }).id;
    merkezB = (await tamam('/is-merkezleri', { kod: 'VI-B', ad: 'Deneme merkez B', aciklama: null }) as unknown as { id: number }).id;
    const kisitliId = await rollu('kisitli', ['vardiya.yaz']);
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisitliId, merkez]);
    kisitli = await kullanici(kisitliId);
    tanimci = await kullanici(await rollu('tanimci', ['vardiya.tanim-yaz']));
    okur = await kullanici(await rollu('okur', ['sayfa.vardiya', 'vardiya.gecmis-yaz']));
    await rollu('yetkisiz', ['vardiya.durus-yaz']);
    for (const [kod, m, kisiId] of [['VI-I', merkez, kisi], ['VI-J', merkezB, kisiB]] as const) {
      istasyonB = (await tamam('/istasyonlar', { kod, ad: 'Deneme istasyon', isMerkeziId: m }) as unknown as { id: number }).id;
      await tamam('/makineler', { kod: `${kod}-M`, ad: 'Deneme makine', istasyonId: istasyonB });
      await o().sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE - 60, '100.00')", [istasyonB, kisiId]);
    }
    departman = (await o().sahip.tek<{ no: number }>(
      "INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('dnm_dep', 'Deneme departman', $1, $1) RETURNING no", [yonetici.id]))!.no;
    await o().sahip.sorgu(`INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, departman_no, is_merkezi_id, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('dnm_ofis', 'Ad', 'Deneme', $1, $2, $3, $4, $4)`, [ofisci, departman, merkez, yonetici.id]);
    bugun = await tx(bugunOku);
  });
  after(async () => { await ortam?.kaldir(); });

  beforeEach(async () => {
    // Defter yalnız eklenir; her test yerleşik düzenden başlasın diye tetik yalnız burada kapanır.
    for (const tablo of ['vardiya_duzeltme_iptali', 'vardiya_duzeltme_satiri', 'vardiya_duzeltme_islemi', 'vardiya_duzen_gecmisi']) {
      await o().sahip.sorgu(`ALTER TABLE ${tablo} DISABLE TRIGGER USER`);
      await o().sahip.sorgu(`DELETE FROM ${tablo}`);
      await o().sahip.sorgu(`ALTER TABLE ${tablo} ENABLE TRIGGER USER`);
    }
    for (const tablo of ['vardiya_ileri_degisiklik', 'vardiya_kisi', 'vardiya_departman', 'vardiya_varsayilani', 'vardiya_gunu', 'vardiya_matrisi', 'vardiya_molasi', 'vardiya']) await o().sahip.sorgu(`DELETE FROM ${tablo}`);
    const ac = async (ad: string, bas: string, bit: string) => (await o().sahip.tek<{ id: number }>('INSERT INTO vardiya (ad, baslangic, bitis) VALUES ($1, $2, $3) RETURNING id', [ad, bas, bit]))!.id;
    gunduz = await ac('Gündüz', '08:00', '16:00');
    aksam = await ac('Akşam', '16:00', '00:00');
    await o().sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, v FROM generate_series(1, 7) g, unnest($2::int[]) v', [merkez, [gunduz, aksam]]);
    await o().sahip.sorgu('INSERT INTO vardiya_gunu (vardiya_id, gun) SELECT $1, g FROM generate_series(1, 7) g', [gunduz]);
    await o().sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisi, gunduz]);
  });

  test('K20, K23: ileri değişiklik ilk gününden geçerlidir; bugünkü takvim ve tablolar değişmez, bugünkü değişiklik bekleyeni silmez', async () => {
    const once = await tx((db) => takvim(db));
    await yaz(3, [kisiSatiri(aksam), matris(3, gunduz)]);
    assert.deepEqual(await tx((db) => takvim(db)), once);
    assert.deepEqual(await kisininVardiyalari(0, 5), [gunduz, gunduz, gunduz, aksam, aksam, aksam]);
    assert.deepEqual(await dakikalar(-4, 10), [...Array<number>(7).fill(960), 480, ...Array<number>(6).fill(960), 480], 'yalnız ilk günden sonraki aynı hafta günleri');
    assert.deepEqual([await gecmis(), await durumlar()], [[], ['bekliyor', 'bekliyor']]);
    await tamam(`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId: null });
    assert.deepEqual(await kisininVardiyalari(-1, 4), [gunduz, null, null, null, aksam, aksam]);
    assert.deepEqual(await durumlar(), ['bekliyor', 'bekliyor']);
  });

  test('K21, K21a, K30: günü gelmiş kayıtlar işlenmeden ve işlendikten sonra bütün okumalarda aynıdır; saklanan geçmiş doğru günlerde biter', async () => {
    await yaz(10, [kisiSatiri(aksam), kisiSatiri(aksam, kisiB), matris(10, gunduz), { tur: 'departman', hedefId: departman, deger: gunduz }, saat(gunduz, '07:00', '15:00')]);
    await yaz(12, [kisiSatiri(null), { tur: 'varsayilan', deger: gunduz }, { tur: 'vardiya-gunu', hedefId: gunduz, gun: haftaGunu(g(0)), deger: false }]);
    await yaz(18, [saat(aksam, '06:00', '14:00'), kisiSatiri(gunduz)]);
    await gunuGelsin(13);
    assert.deepEqual(await kisininVardiyalari(-5, 6), [gunduz, gunduz, aksam, aksam, null, null, null, null, null, null, gunduz, gunduz]);
    assert.deepEqual((await kisininVardiyalari(-4, -3, kisiB)), [null, aksam], 'hiç tanımı olmayan kişinin ilk vardiyası geriye taşınmaz');
    const once = await hepsi(-8, 9);
    assert.equal(once.plan.ileri.length, 1);
    await tx((db) => duzeniSakla(db));
    assert.deepEqual(await durumlar(), [...Array<string>(8).fill('islendi'), 'bekliyor', 'bekliyor']);
    assert.deepEqual((await gecmis()).map((x) => x.g), [g(-4), g(-2), g(-1)]);
    assert.deepEqual(await hepsi(-8, 9), once);
    // Bugün yapılan değişiklik işlenmiş günleri bozmaz.
    await tamam(`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId: aksam });
    assert.deepEqual(await kisininVardiyalari(-5, 1), [gunduz, gunduz, aksam, aksam, null, aksam, aksam]);
  });

  test('ilk günü bugün olan kayıt: dün eski, bugün yeni; ilk yazma dünkü düzeni bir kez saklar', async () => {
    await yaz(1, [matris(0, gunduz)]);
    await gunuGelsin(1);
    assert.deepEqual(await dakikalar(-1, 1), [960, 480, 960]);
    const once = await hepsi(-8, 8);
    await tx((db) => duzeniSakla(db));
    await tx((db) => duzeniSakla(db));
    assert.deepEqual([(await gecmis()).map((x) => x.g), await durumlar()], [[g(-1)], ['islendi']]);
    assert.deepEqual(await hepsi(-8, 8), once);
  });

  test('K22: aynı hedefin kayıtları ilk gün sırasıyla işler; aynı güne yeniden yazılan öncekinin yerine geçer; iptal edilen işlemez', async () => {
    await yaz(4, [kisiSatiri(null)]);
    await yaz(2, [kisiSatiri(aksam)]);
    assert.deepEqual(await kisininVardiyalari(1, 5), [gunduz, aksam, aksam, null, null]);
    await yaz(4, [kisiSatiri(gunduz), kisiSatiri(aksam, kisiB)]);
    assert.deepEqual([await kisininVardiyalari(1, 5), await durumlar()], [[gunduz, aksam, aksam, gunduz, gunduz], ['iptal', 'bekliyor', 'bekliyor', 'bekliyor']]);
    const [, ikinci] = await kayitlar();
    await tx((db) => ileriDegisiklikIptal(db, yonetici, { kayitlar: [{ id: ikinci!.id, surum: ikinci!.surum }] }));
    assert.deepEqual(await kisininVardiyalari(1, 5), Array(5).fill(gunduz));
    assert.deepEqual((await kayitlar())[1], { id: ikinci!.id, durum: 'iptal', kapatan: yonetici.id, yazan: planci.id, surum: 2 });
    await assert.rejects(tx((db) => ileriDegisiklikIptal(db, yonetici, { kayitlar: [{ id: ikinci!.id, surum: 2 }] })), /artık beklemiyor/);
    await assert.rejects(tx((db) => ileriDegisiklikIptal(db, yonetici, { kayitlar: [{ id: 2147483647, surum: 1 }] })), /bulunamadı/);
  });

  test('E9: ilk günü gelen kayıt iptal edilemez, işlenmemiş olsa da', async () => {
    await yaz(1, [kisiSatiri(aksam)]);
    const [k] = await kayitlar();
    await assert.rejects(tx((db) => ileriDegisiklikIptal(db, yonetici, { kayitlar: [{ id: k!.id, surum: 9 }] })), /artık beklemiyor/, 'bayat sürüm');
    await gunuGelsin(1);
    await assert.rejects(tx((db) => ileriDegisiklikIptal(db, yonetici, { kayitlar: [{ id: k!.id, surum: k!.surum }] })), /artık beklemiyor/);
    assert.deepEqual([await durumlar(), await kisininVardiyalari(-1, 0)], [['bekliyor'], [gunduz, aksam]]);
  });

  test('K27: ilk gün yarından bir yıl sonrasına kadardır; değer bugünkü komutun kurallarından geçer', async () => {
    for (const n of [-3, 0]) await assert.rejects(yaz(n, [kisiSatiri(aksam)]), /en erken yarın/);
    await assert.rejects(yaz(367, [kisiSatiri(aksam)]), /en çok bir yıl/);
    await assert.rejects(yaz(1, [kisiSatiri(2147483647)]), /Vardiya bulunamadı/);
    await assert.rejects(yaz(1, [kisiSatiri(aksam, 2147483647)]), /Kişi bulunamadı/);
    await assert.rejects(yaz(1, [saat(gunduz, '08:00', '08:00')]), /aynı olamaz/);
    assert.deepEqual(await durumlar(), []);
    await yaz(366, [kisiSatiri(aksam)]);
    await yaz(1, [kisiSatiri(aksam)]);
    assert.deepEqual(await durumlar(), ['bekliyor', 'bekliyor']);
  });

  test('yetki ve kapsam bugünkü komutla aynıdır; iptal de aynı şartı ister', async () => {
    await assert.rejects(yaz(1, [kisiSatiri(aksam)], () => okur));
    await assert.rejects(yaz(1, [matris(1, gunduz)], () => tanimci));
    await assert.rejects(yaz(1, [kisiSatiri(aksam, kisiB)], () => kisitli));
    await assert.rejects(yaz(1, [{ tur: 'matris', hedefId: merkezB, gun: 1, deger: [] }], () => kisitli));
    await assert.rejects(yaz(1, [{ tur: 'varsayilan', deger: gunduz }], () => kisitli));
    assert.deepEqual(await durumlar(), []);
    await yaz(1, [matris(1, gunduz), kisiSatiri(aksam)], () => kisitli);
    await yaz(1, [{ tur: 'varsayilan', deger: gunduz }], () => tanimci);
    await yaz(1, [kisiSatiri(aksam, kisiB)]);
    const [kendi, , tesis, oteki] = await kayitlar();
    for (const [kim, k] of [[okur, kendi], [tanimci, kendi], [kisitli, tesis], [kisitli, oteki]] as const) await assert.rejects(tx((db) => ileriDegisiklikIptal(db, kim, { kayitlar: [{ id: k!.id, surum: 1 }] })));
    assert.deepEqual(await durumlar(), Array(4).fill('bekliyor'));
    await tx((db) => ileriDegisiklikIptal(db, kisitli, { kayitlar: [{ id: kendi!.id, surum: 1 }] }));
  });

  // Uçlar başka kişiyle: oturum çerezi kişiyi belirler.
  const giris = async (kullaniciAdi: string) => String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } })).headers['set-cookie']).split(';')[0]!;
  const istek = async (yontem: 'GET' | 'POST', yol: string, payload?: object, kim = cerez) => {
    const y = await app.inject({ method: yontem, url: `/api/vardiya-ileri-degisiklikleri${yol}`, headers: { cookie: kim, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(payload ? { payload } : {}) });
    return { durum: y.statusCode, govde: y.json() as IleriListesi };
  };
  const kisa = (l: IleriListesi) => l.degisiklikler.map((d) => [d.durum, d.ilkGun, d.yazan, d.iptalEdilebilir, d.satirlar.map((x) => [x.satir?.tur ?? null, x.hedefAd, x.uygulanir])]);

  test('R13: uçtan yazılan kayıt yazanın adıyla listelenir; birlikte yazılan satırlar tek kayıttır, kapsamı olan başkası tamamını iptal eder', async () => {
    const y = await istek('POST', '', { ilkGun: g(3), satirlar: [matris(3, gunduz), kisiSatiri(aksam)] });
    assert.equal(y.durum, 200);
    await yaz(2, [kisiSatiri(null, kisiB)]);
    const satirlar = [['matris', 'Deneme merkez', true], ['kisi', 'Deneme operatora', true]];
    const oteki = ['bekliyor', g(2), 'Deneme planci', true, [['kisi', 'Deneme operatorb', true]]];
    assert.deepEqual(kisa((await istek('GET', '')).govde), [oteki, ['bekliyor', g(3), 'Deneme yonetici', true, satirlar]]);
    // Bugünkü takvim değişmez, gelecek günün takvimi değişir.
    const takvimi = async (n?: number) => (await app.inject({ method: 'GET', url: `/api/vardiya-takvimi${n === undefined ? '' : `?tarih=${g(n)}`}`, headers: { cookie: cerez } })).json<TakvimCevabi>().kisiVardiyalari;
    assert.deepEqual([await takvimi(), await takvimi(2), await takvimi(3)], [[{ kisiId: kisi, vardiyaId: gunduz }], [{ kisiId: kisi, vardiyaId: gunduz }], [{ kisiId: kisi, vardiyaId: aksam }]]);
    const kisitliCerez = await giris('kisitli');
    const [gorunen, ...fazla] = (await istek('GET', '', undefined, kisitliCerez)).govde.degisiklikler;
    assert.deepEqual([fazla.length, gorunen!.iptalEdilebilir, gorunen!.satirlar.length], [0, true, 2]);
    const kayitlari = gorunen!.satirlar.map(({ id, surum }) => ({ id, surum }));
    const iptal = await istek('POST', '/iptal', { kayitlar: kayitlari }, kisitliCerez);
    assert.deepEqual([iptal.durum, iptal.govde.degisiklikler], [200, []]);
    assert.deepEqual(await durumlar(), ['iptal', 'iptal', 'bekliyor']);
    assert.equal((await istek('POST', '/iptal', { kayitlar: kayitlari }, kisitliCerez)).durum, 409);
  });

  test('iptal ya hepsi ya hiçbiri: satırlardan biri kapsam dışı, bayat ya da yok ise hiçbiri iptal edilmez', async () => {
    await yaz(2, [kisiSatiri(aksam), kisiSatiri(aksam, kisiB)]);
    const [a, b] = await kayitlar();
    const sec = (...l: [number, number][]) => ({ kayitlar: l.map(([id, surum]) => ({ id, surum })) });
    const kisitliCerez = await giris('kisitli');
    const [kismen] = (await istek('GET', '', undefined, kisitliCerez)).govde.degisiklikler;
    assert.deepEqual([kismen!.satirlar.map((x) => x.id), kismen!.iptalEdilebilir], [[a!.id], false]);
    assert.equal((await istek('POST', '/iptal', sec([a!.id, 1], [b!.id, 1]), kisitliCerez)).durum, 403);
    assert.equal((await istek('POST', '/iptal', sec([a!.id, 1], [b!.id, 7]))).durum, 409);
    assert.equal((await istek('POST', '/iptal', sec([a!.id, 1], [2147483647, 1]))).durum, 404);
    assert.equal((await istek('POST', '/iptal', sec([a!.id, 1], [a!.id, 1]))).durum, 400);
    assert.deepEqual(await durumlar(), ['bekliyor', 'bekliyor']);
  });

  test('uçların yetkisi: yalnız okuyan listeyi görür ve yazamaz; tanım yetkisi matris yazamaz; yetkisiz kişi listeyi de göremez', async () => {
    await yaz(2, [matris(2, gunduz)]);
    const [okurCerez, tanimciCerez, yetkisizCerez] = [await giris('okur'), await giris('tanimci'), await giris('yetkisiz')];
    const liste = await istek('GET', '', undefined, okurCerez);
    assert.deepEqual([liste.durum, liste.govde.degisiklikler.map((d) => d.iptalEdilebilir)], [200, [false]]);
    assert.deepEqual((await istek('GET', '', undefined, tanimciCerez)).govde.degisiklikler.map((d) => d.iptalEdilebilir), [false]);
    const govde = { ilkGun: g(2), satirlar: [kisiSatiri(aksam)] };
    assert.equal((await istek('POST', '', govde, okurCerez)).durum, 403);
    assert.equal((await istek('POST', '', { ...govde, satirlar: [matris(2, aksam)] }, tanimciCerez)).durum, 403);
    assert.equal((await istek('POST', '', { ...govde, ilkGun: g(0) })).durum, 400);
    assert.deepEqual(await durumlar(), ['bekliyor']);
    assert.equal((await istek('POST', '', govde, tanimciCerez)).durum, 200);
    for (const [yontem, yol, icerik] of [['GET', '', undefined], ['POST', '', govde], ['POST', '/iptal', { kayitlar: [{ id: 1, surum: 1 }] }]] as const) {
      assert.equal((await istek(yontem, yol, icerik, yetkisizCerez)).durum, 403, yontem + yol);
    }
  });

  test('uygulanmayacak satır önceden belli olur; günü gelince işlenmeden önce ve sonra "işlenemedi" listelenir, 30 gün kalır', async () => {
    await yaz(2, [kisiSatiri(aksam), kisiSatiri(null, kisiB)]);
    await o().sahip.sorgu('UPDATE vardiya SET aktif = false WHERE id = $1', [aksam]);
    const liste = async () => kisa((await istek('GET', '')).govde);
    assert.deepEqual(await liste(), [['bekliyor', g(2), 'Deneme planci', true, [['kisi', 'Deneme operatora', false], ['kisi', 'Deneme operatorb', true]]]]);
    await gunuGelsin(2);
    const beklenen = [['islenemedi', g(0), 'Deneme planci', false, [['kisi', 'Deneme operatora', false]]]];
    assert.deepEqual(await liste(), beklenen);
    await tx((db) => duzeniSakla(db));
    assert.deepEqual([await durumlar(), await liste()], [['islenemedi', 'islendi'], beklenen]);
    await o().sahip.sorgu("UPDATE vardiya_ileri_degisiklik SET kapandi = now() - interval '31 days'");
    assert.deepEqual(await liste(), []);
  });

  test('R12: biçimi okunamayan bekleyen kayıt hiçbir okumayı ve yazmayı durdurmaz, "işlenemedi" sayılır', async () => {
    const once = await hepsi(-1, 4);
    const boz = () => o().sahip.sorgu(`UPDATE vardiya_ileri_degisiklik SET deger = '{"eski": true}' WHERE durum = 'bekliyor'`);
    await yaz(2, [kisiSatiri(aksam)]);
    await boz();
    assert.deepEqual(await hepsi(-1, 4), once);
    const okunamayan = ['islenemedi', g(2), 'Deneme planci', false, [[null, null, false]]];
    assert.deepEqual(kisa((await istek('GET', '')).govde), [okunamayan]);
    assert.deepEqual((await istek('GET', '', undefined, await giris('kisitli'))).govde.degisiklikler, [], 'hedefi bilinmeyen kaydı yalnız tesis geneli gören görür');
    const [k] = await kayitlar();
    assert.equal((await istek('POST', '/iptal', { kayitlar: [{ id: k!.id, surum: 1 }] })).durum, 409);
    // Aynı hedefe aynı günden yazılan yeni kayıt okunamayana takılmaz.
    await yaz(2, [kisiSatiri(aksam)]);
    assert.deepEqual([await durumlar(), await kisininVardiyalari(1, 2)], [['islenemedi', 'bekliyor'], [gunduz, aksam]]);
    await boz();
    await tamam(`/kisi-vardiyalari/${kisiB}/belirle`, { vardiyaId: gunduz });
    assert.deepEqual(await durumlar(), ['islenemedi', 'islenemedi']);
  });

  test('K28, E10: vardiyası silinmiş ya da kapatılmış kaydın günü gelince düzen yazılabilir kalır, kayıt işlenemedi olur', async () => {
    const gece = (await o().sahip.tek<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('Gece', '00:00', '08:00') RETURNING id"))!.id;
    await yaz(2, [kisiSatiri(gece), kisiSatiri(aksam, kisiB), matris(0, gece), { tur: 'departman', hedefId: departman, deger: gece }, { tur: 'vardiya-gunu', hedefId: gece, gun: 1, deger: true }]);
    await gunuGelsin(2);
    await o().sahip.sorgu('DELETE FROM vardiya WHERE id = $1', [gece]);
    const once = await hepsi(-3, 3);
    assert.deepEqual([await kisininVardiyalari(-1, 1), await dakikalar(-1, 1)], [[gunduz, gunduz, gunduz], [960, 960, 960]]);
    await tamam(`/vardiyalar/${aksam}/guncelle`, { ad: 'Akşam', baslangic: '16:00', bitis: '00:00', molalar: [], aktif: true, surum: 1 });
    assert.deepEqual(await durumlar(), ['islenemedi', 'islendi', 'islenemedi', 'islenemedi', 'islenemedi']);
    assert.deepEqual((await hepsi(-3, 3)).mesai, once.mesai);
    // Kapatılmış vardiya: atama uygulanmaz; aynı gün yeniden açılıyorsa uygulanır.
    await o().sahip.sorgu('DELETE FROM vardiya_ileri_degisiklik');
    await yaz(2, [kisiSatiri(aksam)]);
    await o().sahip.sorgu('UPDATE vardiya SET aktif = false WHERE id = $1', [aksam]);
    assert.deepEqual(await kisininVardiyalari(1, 2), [gunduz, gunduz]);
    await yaz(2, [saat(aksam, '16:00', '00:00', '18')]);
    assert.deepEqual(await kisininVardiyalari(1, 2), [gunduz, aksam]);
  });

  test('K28, V-a: silinmiş iş merkezinin kaydı işlenemedi olur ve başkasının yazması düşmez; pasif iş merkezi ve kişi uygulanır', async () => {
    const merkezAc = async (kod: string) => (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ($1, 'Deneme') RETURNING id", [kod]))!.id;
    const [silinen, pasif] = [await merkezAc('VI-S'), await merkezAc('VI-P')];
    const hucre = (hedefId: number): DuzeltmeSatiri => ({ tur: 'matris', hedefId, gun: haftaGunu(g(0)), deger: [gunduz] });
    await yaz(2, [hucre(silinen), hucre(pasif), kisiSatiri(aksam, kisiB)]);
    await gunuGelsin(2);
    await o().sahip.sorgu('DELETE FROM is_merkezi WHERE id = $1', [silinen]);
    await o().sahip.sorgu('UPDATE is_merkezi SET aktif = false WHERE id = $1', [pasif]);
    await o().sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [kisiB]);
    await tamam(`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId: null });
    await o().sahip.sorgu('UPDATE kisi SET aktif = true WHERE id = $1', [kisiB]);
    assert.deepEqual(await durumlar(), ['islenemedi', 'islendi', 'islendi']);
    const t = await tx((db) => takvim(db));
    assert.deepEqual([t.matris.filter((m) => m.isMerkeziId !== merkez), t.kisiVardiyalari], [[{ isMerkeziId: pasif, gun: haftaGunu(g(0)), vardiyaId: gunduz }], [{ kisiId: kisiB, vardiyaId: aksam }]]);
  });

  test('V-b: matris hücresi bir vardiyası kapalıysa ya da boşsa uygulanır, hepsi kapalıysa uygulanmaz; kapalı vardiya varsayılan olmaz', async () => {
    await yaz(2, [matris(0, aksam), matris(1, gunduz, aksam), matris(2), { tur: 'varsayilan', deger: aksam }]);
    await gunuGelsin(2);
    await o().sahip.sorgu('DELETE FROM vardiya_matrisi WHERE vardiya_id = $1', [aksam]);
    await o().sahip.sorgu('UPDATE vardiya SET aktif = false WHERE id = $1', [aksam]);
    const gunun = async (n: number) => (await tx((db) => takvim(db))).matris.filter((m) => m.gun === haftaGunu(g(n))).map((m) => m.vardiyaId);
    for (const isle of [false, true]) {
      if (isle) await tx((db) => duzeniSakla(db));
      assert.deepEqual([await gunun(0), await gunun(1), await gunun(2), await gunun(3)], [[gunduz], [gunduz, aksam], [], [gunduz]], String(isle));
      assert.equal((await tx((db) => takvim(db))).varsayilanVardiyaId, null);
    }
    assert.deepEqual(await durumlar(), ['islenemedi', 'islendi', 'islendi', 'islenemedi']);
  });

  test('V-e: gelecek günün takvimi o günün düzenidir', async () => {
    await yaz(3, [kisiSatiri(aksam), saat(gunduz, '07:00', '15:00'), matris(3, gunduz)]);
    const oku = async (n: number) => {
      const t = await tx((db) => takvim(db, g(n)));
      return [t.kisiVardiyalari, t.vardiyalar[0]!.baslangic, t.matris.length, t.isMerkezleri.find((m) => m.id === merkez)!.haftalikDakika, t.kadro.filter((k) => k.kisiIdleri.includes(kisi)).map((k) => k.vardiyaId), t.bugun];
    };
    const bugunku = [[{ kisiId: kisi, vardiyaId: gunduz }], '08:00', 14, 6720, [gunduz], bugun];
    assert.deepEqual([await oku(0), await oku(2)], [bugunku, bugunku]);
    for (const n of [3, 40]) assert.deepEqual(await oku(n), [[{ kisiId: kisi, vardiyaId: aksam }], '07:00', 13, 7 * 450 + 6 * 480, [aksam], bugun]);
  });

  test('vardiyanın kapatılması ve açılması işlendikten sonra da aynı okunur; ofis mesaisi günü gelen kayda uyar', async () => {
    await o().sahip.sorgu('UPDATE vardiya SET aktif = false WHERE id = $1', [aksam]);
    await yaz(2, [{ tur: 'vardiya', hedefId: gunduz, deger: { baslangic: '08:00', bitis: '16:00', aktif: false, molalar: [] } }, saat(aksam, '16:00', '00:00', '18'), kisiSatiri(aksam, ofisci)]);
    await gunuGelsin(2);
    for (const isle of [false, true]) {
      if (isle) await tx((db) => duzeniSakla(db));
      assert.deepEqual((await tx((db) => vardiyaTanimlari(db))).map((v) => [v.id, v.aktif]), [[gunduz, false], [aksam, true]], String(isle));
      const ofis = await tx((db) => ofisMesaisi(db));
      assert.equal(ofis.personel.find((k) => k.kisiId === ofisci)!.vardiyaId, aksam, String(isle));
    }
  });

  test('K29, K31: günü gelen saat değişikliği vardiya sürümünü artırmaz; işleten B olsa da defterde yazan A görünür', async () => {
    await yaz(1, [saat(aksam, '14:00', '22:00', '18'), kisiSatiri(aksam)]);
    await gunuGelsin(1);
    const v = (await tx((db) => takvim(db))).vardiyalar.find((x) => x.id === aksam)!;
    assert.deepEqual([v.baslangic, v.surum, v.netDakika], ['14:00', 1, 450]);
    const t = await tamam(`/vardiyalar/${aksam}/guncelle`, { ad: v.ad, baslangic: '15:00', bitis: '23:00', molalar: [], aktif: true, surum: v.surum });
    assert.deepEqual([t.vardiyalar.find((x) => x.id === aksam)!.surum, t.kisiVardiyalari], [2, [{ kisiId: kisi, vardiyaId: aksam }]]);
    assert.deepEqual((await kayitlar()).map((k) => [k.durum, k.yazan, k.kapatan]), [['islendi', planci.id, yonetici.id], ['islendi', planci.id, yonetici.id]]);
    const defter = await o().sahip.sorgu<{ kisi: number }>("SELECT kisi_id AS kisi FROM denetim_degisiklik WHERE tablo = 'vardiya' AND anahtar = jsonb_build_object('id', $1::int) ORDER BY id", [aksam]);
    assert.deepEqual(defter.map((x) => x.kisi).filter((x) => x !== null), [planci.id, yonetici.id]);
  });

  test('K32: işleme sürerken okuyan eski düzeni almaz; işleme geri alınırsa kayıt bekler', async () => {
    await yaz(2, [kisiSatiri(aksam), matris(0, gunduz)]);
    await gunuGelsin(2);
    const once = await hepsi(-4, 4);
    const [islendi, birak] = [bekleme(), bekleme()];
    const isleyen = tx(async (db) => { await duzeniSakla(db); islendi.resolve(undefined); await birak.promise; throw new Error('vazgeç'); });
    await islendi.promise;
    const sirada = tx((db) => duzeniSakla(db));
    assert.deepEqual(await hepsi(-4, 4), once);
    birak.resolve(undefined);
    await assert.rejects(isleyen, /vazgeç/);
    await sirada;
    assert.deepEqual([await hepsi(-4, 4), await durumlar(), (await gecmis()).map((x) => x.g)], [once, ['islendi', 'islendi'], [g(-1)]]);
  });

  test('K32: düzen okunduktan sonra, geçmiş okunmadan araya işleme girerse gün yine kendi düzenini verir', async () => {
    await yaz(2, [kisiSatiri(aksam)]);
    await yaz(4, [kisiSatiri(null)]);
    await gunuGelsin(6);
    const oku = async (db: Db) => {
      const l: (number | null)[] = [];
      for (let i = -6; i <= 1; i += 1) l.push((await gunlukMesai(db, g(i))).satirlar.find((x) => x.kisiId === kisi)!.vardiyaId);
      return l;
    };
    const beklenen = [gunduz, gunduz, aksam, aksam, null, null, null, null];
    assert.deepEqual(await tx(oku), beklenen);
    let araya = 0;
    assert.deepEqual(await tx((db) => {
      const kesen = Object.create(db) as Db;
      kesen.tek = (async (...a: Parameters<Db['tek']>) => {
        if (araya === 0 && a[0].includes('vardiya_duzen_gecmisi')) { araya = 1; await tx((y) => duzeniSakla(y)); }
        return db.tek(...a);
      }) as Db['tek'];
      return oku(kesen);
    }), beklenen);
    assert.deepEqual([araya, await durumlar()], [1, ['islendi', 'islendi']]);
  });

  test('dönem listesi: bekleyen yoksa boş; her dönem bütün düzeni taşır', async () => {
    const oku = async () => (await tx((db) => planDuzenleri(db))).ileri;
    assert.deepEqual(await oku(), []);
    await yaz(3, [saat(gunduz, '07:00', '15:00'), kisiSatiri(aksam)]);
    await yaz(9, [{ tur: 'varsayilan', deger: aksam }]);
    const [ilk, ikinci, ...oteki] = await oku();
    const t = await tx((db) => takvim(db));
    assert.equal(oteki.length, 0);
    assert.deepEqual([ilk!.ilkGun, ilk!.vardiyalar.map((v) => [v.id, v.baslangic, v.netDakika]), ilk!.kisiVardiyalari, ilk!.matris, ilk!.vardiyaGunleri, ilk!.varsayilanVardiyaId],
      [g(3), [[gunduz, '07:00', 450], [aksam, '16:00', 480]], [{ kisiId: kisi, vardiyaId: aksam }], t.matris, t.vardiyaGunleri, null]);
    assert.deepEqual(ikinci, { ...ilk, ilkGun: g(9), varsayilanVardiyaId: aksam });
  });

  test('dünkü düzen: bugünkünden farklıysa gelir; değişim gününde, bugünkü değişiklikte ve dün düzeltilince; ad ve ileri kayıt fark sayılmaz', async () => {
    const dunku = () => tx(async (db) => (await planDuzenleri(db)).dunku);
    assert.equal(await dunku(), null);
    await yaz(1, [saat(aksam, '22:00', '06:00', '23'), kisiSatiri(null)]);
    assert.equal(await dunku(), null, 'yarın başlayacak değişiklik');
    await tamam(`/vardiyalar/${gunduz}/guncelle`, { ad: 'Yeni ad', baslangic: '08:00', bitis: '16:00', molalar: [], aktif: true, surum: 1 });
    assert.equal(await dunku(), null, 'yalnız ad değişti');
    await gunuGelsin(1);
    for (const isle of [false, true]) {
      if (isle) await tx((db) => duzeniSakla(db));
      const d = (await dunku())!;
      assert.deepEqual([d.ilkGun, d.vardiyalar.find((v) => v.id === aksam)!.baslangic, d.kisiVardiyalari, d.matris.length], [g(-1), '16:00', [{ kisiId: kisi, vardiyaId: gunduz }], 14], String(isle));
    }
    // Dün, bugünkü düzene düzeltilince fark kalmaz; bugün "hemen" değişince yine gelir.
    await tamam('/vardiya-duzeltmeleri', { ilkGun: g(-1), sonGun: g(-1), gerekce: 'ORN', satirlar: [kisiSatiri(null), saat(aksam, '22:00', '06:00', '23')] });
    assert.equal(await dunku(), null);
    await tamam(`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId: aksam });
    assert.deepEqual((await dunku())!.kisiVardiyalari, []);
  });

  test('dünkü düzen: satırların sırası fark sayılmaz', async () => {
    await yaz(1, [saat(gunduz, '17:00', '21:00', '18')]);
    await gunuGelsin(1);
    const hucre = matris(-1, gunduz, aksam);
    await tamam('/vardiya-duzeltmeleri', { ilkGun: g(-1), sonGun: g(-1), gerekce: 'ORN', satirlar: [hucre, kisiSatiri(gunduz), { tur: 'vardiya-gunu', hedefId: gunduz, gun: haftaGunu(g(-1)), deger: true }, saat(gunduz, '17:00', '21:00', '18')] });
    assert.equal((await tx((db) => planDuzenleri(db))).dunku, null);
  });

  test('düzen değişti olayı: hemen, ileri, yerine geçme, iptal ve dünkü düzeltme haber verir; ad, aynı değer, eski düzeltme ve işleme vermez', async () => {
    let olaylar: unknown[] = [];
    const cikan = async (is: () => Promise<unknown>) => { olaylar = []; await is(); return olaylar; };
    const olay = (n: number, isMerkeziIdleri: number[], kisiIdleri: number[], hepsi = false) => [{ ilkGun: g(n), isMerkeziIdleri, kisiIdleri, hepsi }];
    const birak = duzenDegistiDinle((_db, x) => { olaylar.push(x); return Promise.resolve(); });
    const vardiya = (ad: string, bitis: string, surum: number) => () => tamam(`/vardiyalar/${gunduz}/guncelle`, { ad, baslangic: '08:00', bitis, molalar: [], aktif: true, surum });
    const kisiye = (vardiyaId: number | null) => () => tamam(`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId });
    const duzelt = (n: number) => () => tamam('/vardiya-duzeltmeleri', { ilkGun: g(n), sonGun: g(n), gerekce: 'ORN', satirlar: [kisiSatiri(null)] });
    try {
      assert.deepEqual(await cikan(vardiya('Yeni ad', '16:00', 1)), []);
      assert.deepEqual(await cikan(kisiye(gunduz)), [], 'aynı değer');
      assert.deepEqual(await cikan(kisiye(aksam)), olay(0, [], [kisi]));
      assert.deepEqual(await cikan(vardiya('Yeni ad', '15:00', 2)), olay(0, [], [], true));
      assert.deepEqual(await cikan(() => tamam('/vardiya-matrisi/degistir', { isMerkeziId: merkez, gun: haftaGunu(g(4)), vardiyaId: aksam, acik: false })), olay(0, [merkez], []));
      for (const [i, satir] of ([{ tur: 'departman', hedefId: departman, deger: gunduz }, { tur: 'varsayilan', deger: gunduz }, { tur: 'vardiya-gunu', hedefId: gunduz, gun: 7, deger: false }] as const).entries()) {
        assert.deepEqual(await cikan(() => yaz(20 + i, [satir])), olay(20 + i, [], [], true), satir.tur);
      }
      assert.deepEqual(await cikan(() => yaz(5, [kisiSatiri(gunduz), matris(5, gunduz)])), olay(5, [merkez], [kisi]));
      assert.deepEqual(await cikan(() => yaz(5, [kisiSatiri(gunduz)])), [], 'aynı değerle yerine geçme');
      assert.deepEqual(await cikan(() => yaz(5, [kisiSatiri(null)])), olay(5, [], [kisi]));
      const son = (await kayitlar()).at(-1)!;
      assert.deepEqual(await cikan(() => tx((db) => ileriDegisiklikIptal(db, planci, { kayitlar: [{ id: son.id, surum: son.surum }] }))), olay(5, [], [kisi]));
      await gunuGelsin(5);
      assert.deepEqual(await cikan(() => tx((db) => duzeniSakla(db))), [], 'işleme');
      assert.deepEqual(await cikan(duzelt(-3)), []);
      assert.deepEqual(await cikan(duzelt(-1)), olay(-1, [], [kisi]));
      const { duzeltmeler } = (await app.inject({ method: 'GET', url: '/api/vardiya-duzeltmeleri', headers: { cookie: cerez } })).json() as { duzeltmeler: { id: number }[] };
      assert.deepEqual(await cikan(() => tamam(`/vardiya-duzeltmeleri/${duzeltmeler[0]!.id}/geri-al`, { gerekce: 'ORN' })), olay(-1, [], [kisi]));
      assert.deepEqual(await cikan(() => tamam('/vardiya-duzeltmeleri', { ilkGun: g(-3), sonGun: null, gerekce: 'ORN', satirlar: [kisiSatiri(null)] })), olay(-1, [], [kisi]));
    } finally { birak(); }
    assert.deepEqual(await cikan(kisiye(aksam)), []);
  });

  test('düzen değişti olayı: düzeni yazan toplu ve tesis geneli komutların her biri haber verir', async () => {
    // Merkez B'nin düzeni önceden var: hiç tanımı olmasaydı ilk tanımı dün için de geçerli olurdu.
    await o().sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 7) g', [merkezB, gunduz]);
    await o().sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisiB, gunduz]);
    const olaylar: unknown[] = [];
    const birak = duzenDegistiDinle((_db, x) => { olaylar.push(x); return Promise.resolve(); });
    const olay = (isMerkeziIdleri: number[], kisiIdleri: number[], hepsi: boolean) => ({ ilkGun: bugun, isMerkeziIdleri, kisiIdleri, hepsi });
    try {
      for (const [url, govde, beklenen] of [
        ['/vardiya-matrisi/hafta-uygula', { kaynakIsMerkeziId: merkez }, olay([merkezB], [], false)],
        ['/vardiya-matrisi/toplu-yaz', { isMerkeziIdleri: [merkez, merkezB], gunler: [1], vardiyaIdleri: [aksam], kip: 'kaldir' }, olay([merkez, merkezB], [], false)],
        ['/vardiya-matrisi/toplu-yaz', { isMerkeziIdleri: [merkezB], gunler: [2], vardiyaIdleri: [], kip: 'ayarla' }, olay([merkezB], [], false)],
        ['/vardiya-matrisi/kopyala', { kaynakIsMerkeziId: merkezB, hedefIsMerkeziIdleri: [merkez] }, olay([merkez], [], false)],
        ['/kisi-vardiyalari/toplu-belirle', { kisiIdleri: [kisi, kisiB], vardiyaId: aksam }, olay([], [kisi, kisiB], false)],
        ['/vardiya-gunleri/degistir', { vardiyaId: gunduz, gunler: [1, 2, 3] }, olay([], [], true)],
        [`/departman-vardiyalari/${departman}/belirle`, { vardiyaId: gunduz }, olay([], [], true)],
        ['/vardiya-varsayilani/belirle', { vardiyaId: gunduz }, olay([], [], true)],
      ] as const) {
        olaylar.length = 0;
        await tamam(url, govde);
        // Hiç tanımı olmayan departman ve varsayılan dün için de değişmiş sayılır; burada yalnız haberin geldiği ve kapsamı sınanır.
        assert.deepEqual(olaylar.map((x) => ({ ...(x as object), ilkGun: bugun })), [beklenen], url);
      }
    } finally { birak(); }
  });

  test('geçmiş düzeltmesi ve "bundan sonra", günü gelmiş kayıtla birlikte: düzeltme yalnız kendi günlerinde üstündür', async () => {
    await yaz(4, [kisiSatiri(aksam)]);
    await gunuGelsin(6);
    await tamam('/vardiya-duzeltmeleri', { ilkGun: g(-1), sonGun: g(-1), gerekce: 'ORN', satirlar: [kisiSatiri(null)] });
    assert.deepEqual([await kisininVardiyalari(-3, 1), await durumlar()], [[gunduz, aksam, null, aksam, aksam], ['bekliyor']]);
    await tamam('/vardiya-duzeltmeleri', { ilkGun: g(-1), sonGun: null, gerekce: 'ORN', satirlar: [kisiSatiri(gunduz)] });
    assert.deepEqual([await kisininVardiyalari(-3, 1), await durumlar()], [[gunduz, aksam, gunduz, gunduz, gunduz], ['islendi']]);
  });

  test('sorgu sayısı bekleyen kayıt sayısıyla artmaz', async () => {
    const say = () => tx(async (db) => {
      let n = 0;
      const sayan = Object.create(db) as Db;
      sayan.sorgu = ((...a: Parameters<Db['sorgu']>) => { n += 1; return db.sorgu(...a); }) as Db['sorgu'];
      sayan.tek = ((...a: Parameters<Db['tek']>) => { n += 1; return db.tek(...a); }) as Db['tek'];
      await calismaTakvimleri(sayan, [{ tur: 'is-merkezi', id: merkez }], { baslangic: g(-3), bitis: g(20) });
      return n;
    });
    await yaz(3, [kisiSatiri(aksam), matris(3, gunduz)]);
    const az = await say();
    for (let i = 4; i < 12; i += 1) await yaz(i, [kisiSatiri(i % 2 ? aksam : null), matris(i, aksam)]);
    assert.equal(await say(), az);
  });

  test('veritabanı: aynı hedef ve güne iki bekleyen, eksik gün ve durumsuz kapanış reddedilir', async () => {
    await yaz(3, [matris(3, gunduz), { tur: 'varsayilan', deger: gunduz }]);
    const ekle = (tur: string, hedef: number | null, gun: number | null, ek = '') => o().sahip.sorgu(
      `INSERT INTO vardiya_ileri_degisiklik (ilk_gun, tur, hedef_id, gun, deger, yazan_id${ek ? ', durum' : ''}) VALUES ($1, $2, $3, $4, 'null', $5${ek})`, [g(3), tur, hedef, gun, planci.id]);
    await assert.rejects(ekle('matris', merkez, haftaGunu(g(3))), /bekleyen_tekil/);
    await assert.rejects(ekle('varsayilan', null, null), /bekleyen_tekil/);
    await assert.rejects(ekle('matris', merkez, null), /gun_turu/);
    await assert.rejects(ekle('kisi', null, null), /hedef/);
    await assert.rejects(ekle('kisi', kisi, null, ", 'islendi'"), /kapanis/);
    await ekle('kisi', kisi, null);
  });
});
