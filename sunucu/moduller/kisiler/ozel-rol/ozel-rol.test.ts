import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { RolEkleCevabi, RolIslemleriCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../disari.ts';
import { ILETILER as KISI_ILETILERI } from '../kurallar.ts';
import { ILETILER } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';

interface Oturum { cerez: string; kisiId: number; islemler: string[]; roller: string[]; gorunumRolleri?: string[]; acilisSayfasi: string | null }

describe('KS-12: rolü ekrandan açma, düzenleme, silme (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Oturum;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const rolId = async (kod: string): Promise<number> => {
    const r = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]);
    if (!r) throw new Error(`rol yok: ${kod}`);
    return r.id;
  };
  const rolSayisi = async (): Promise<number> => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM rol'))!.n;
  const kayitliIslemler = async (id: number): Promise<string[]> =>
    (await o().vt.sorgu<{ islem: string }>('SELECT islem FROM rol_islemi WHERE rol_id = $1 ORDER BY islem', [id])).map((r) => r.islem);

  async function girisYap(rol: number): Promise<Oturum> {
    const kullaniciAdi = `kisi-${(sayac += 1)}`;
    const yoneticiRolu = await rolId('yonetici');
    const kisiId = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rol !== yoneticiRolu) {
        await rolAta(db, yonetici.kisiId, yeni, rol);
        await rolAl(db, yonetici.kisiId, yeni, yoneticiRolu);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    const k = c.json().kullanici as Omit<Oturum, 'cerez' | 'kisiId'>;
    return { ...k, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', kisiId };
  }
  const gonder = (cerez: string | null, yol: string, payload: object = {}, kimlik: string = randomUUID()): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, headers: { ...(cerez === null ? {} : { cookie: cerez }), 'istek-kimligi': kimlik }, payload });
  const ac = (ad: string, baslangicRolId: number | null = null, acilisSayfasi: string | null = null, ek: object = {}): Promise<LightMyRequestResponse> =>
    gonder(yonetici.cerez, '/roller', { ad, baslangicRolId, acilisSayfasi, ...ek });
  async function acilan(ad: string, baslangic: number | null = null, sayfa: string | null = null): Promise<RolEkleCevabi['roller'][number]> {
    const c = await ac(ad, baslangic, sayfa);
    assert.equal(c.statusCode, 200, c.body);
    const govde = c.json() as RolEkleCevabi;
    return govde.roller.find((r) => r.id === govde.rolId)!;
  }
  const beklenen = (c: LightMyRequestResponse, durum: number, mesaj?: string): void => {
    assert.equal(c.statusCode, durum, c.body);
    if (mesaj !== undefined) assert.equal(c.json().mesaj, mesaj);
  };

  before(async () => {
    ortam = await testVeritabaniKur('ozelrol');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonetici = { kisiId: 0 } as Oturum;
    yonetici = await girisYap(await rolId('yonetici'));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('kopya: işlemleri aynı gelir, bayraksız ve yerleşik değildir; sonra iki rol bağımsızdır; giriş yalnız rolün işlemlerini ve kaynağın görünümünü taşır', async () => {
    const kaynak = await rolId('satin_alma');
    const rol = await acilan('Satın Alma Asistanı', kaynak, '/satin-alma');
    assert.deepEqual({ yonetici: rol.yonetici, yerlesik: rol.yerlesik, baslangicRolId: rol.baslangicRolId, acilisSayfasi: rol.acilisSayfasi, surum: rol.surum },
      { yonetici: false, yerlesik: false, baslangicRolId: kaynak, acilisSayfasi: '/satin-alma', surum: 1 });
    const matris = (await app.inject({ method: 'GET', url: '/api/rol-islemleri', headers: { cookie: yonetici.cerez } })).json() as RolIslemleriCevabi;
    assert.deepEqual([kaynak, rol.id].map((id) => matris.roller.find((r) => r.id === id)?.yerlesik), [true, false]);
    const satir = await o().vt.tek<{ kod: string; gorunum_kodu: string }>('SELECT kod, gorunum_kodu FROM rol WHERE id = $1', [rol.id]);
    assert.deepEqual(satir, { kod: `ozel_satin_alma_asistani_${rol.id}`, gorunum_kodu: 'satin_alma' });
    const kaynakIslemleri = await kayitliIslemler(kaynak);
    assert.ok(kaynakIslemleri.length > 5);
    assert.deepEqual(await kayitliIslemler(rol.id), kaynakIslemleri);

    beklenen(await gonder(yonetici.cerez, `/roller/${rol.id}/islem-degistir`, { islem: 'satin-alma.yaz', verildi: false }), 200);
    beklenen(await gonder(yonetici.cerez, `/roller/${rol.id}/islem-degistir`, { islem: 'finans.oku', verildi: true }), 200);
    assert.deepEqual(await kayitliIslemler(kaynak), kaynakIslemleri);
    beklenen(await gonder(yonetici.cerez, `/roller/${kaynak}/islem-degistir`, { islem: 'stok.sayim', verildi: true }), 200);
    assert.ok(!(await kayitliIslemler(rol.id)).includes('stok.sayim'));
    beklenen(await gonder(yonetici.cerez, `/roller/${kaynak}/islem-degistir`, { islem: 'stok.sayim', verildi: false }), 200);

    const kisi = await girisYap(rol.id);
    assert.deepEqual([...kisi.islemler].sort(), await kayitliIslemler(rol.id));
    assert.deepEqual({ roller: kisi.roller, gorunum: kisi.gorunumRolleri, sayfa: kisi.acilisSayfasi },
      { roller: [satir!.kod], gorunum: ['satin_alma'], sayfa: '/satin-alma' });
    // Yerleşik rolde alan gelmez: oturum cevabı eskisi gibidir.
    assert.equal((await girisYap(kaynak)).gorunumRolleri, undefined);
  });

  test('kopyanın kopyası aynı yerleşik görünümü alır; boş rol işlemsiz ve görünümsüz açılır; boş rolün kopyası da görünümsüzdür', async () => {
    const ilk = await acilan('Depo Yardımcısı', await rolId('depo'));
    const ikinci = await acilan('Depo Yardımcısı 2', ilk.id);
    const bos = await acilan('Boş Rol');
    const bosKopyasi = await acilan('Boş Rol 2', bos.id);
    const satirlar = await o().vt.sorgu<{ id: number; gorunum_kodu: string | null; baslangic_rol_id: number | null }>(
      'SELECT id, gorunum_kodu, baslangic_rol_id FROM rol WHERE id = ANY($1) ORDER BY id', [[ikinci.id, bos.id, bosKopyasi.id]]);
    assert.deepEqual(satirlar, [
      { id: ikinci.id, gorunum_kodu: 'depo', baslangic_rol_id: ilk.id }, { id: bos.id, gorunum_kodu: null, baslangic_rol_id: null },
      { id: bosKopyasi.id, gorunum_kodu: null, baslangic_rol_id: bos.id },
    ]);
    assert.deepEqual(bos.islemler, []);
  });

  test('kayıttan kalkmış işlem kopyalanmaz', async () => {
    const kaynak = await acilan('Eski İşlemli');
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'yok.boyle'), ($1, 'stok.sayim')", [kaynak.id]);
    assert.deepEqual(await kayitliIslemler((await acilan('Eski İşlemli Kopya', kaynak.id)).id), ['stok.sayim']);
  });

  test('yetki: rol yöneten ama bayraksız kişi 403, rol yönetmeyen 403, oturumsuz 401; hiçbir şey yazılmaz', async () => {
    const yoneten = await acilan('Rol Yöneten');
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'kisiler.rol-yonet'), ($1, 'kisiler.oku')", [yoneten.id]);
    const bayraksiz = await girisYap(yoneten.id);
    const yetkisiz = await girisYap(await rolId('depo'));
    const hedef = await acilan('Hedef Rol');
    const once = await rolSayisi();
    const govde = { ad: 'Kaçak Rol', baslangicRolId: null, acilisSayfasi: null };
    for (const [yol, g] of [
      ['/roller', govde], [`/roller/${hedef.id}/duzenle`, { ad: 'Kaçak Ad', acilisSayfasi: null, surum: 1 }], [`/roller/${hedef.id}/sil`, {}],
    ] as const) {
      beklenen(await gonder(bayraksiz.cerez, yol, g), 403, KISI_ILETILERI.matrisYetkisiz);
      beklenen(await gonder(yetkisiz.cerez, yol, g), 403);
      beklenen(await gonder(null, yol, g), 401);
    }
    assert.equal(await rolSayisi(), once);
    assert.equal((await o().vt.tek<{ ad: string }>('SELECT ad FROM rol WHERE id = $1', [hedef.id]))?.ad, 'Hedef Rol');
  });

  test('yönetici bayrağı ekrandan verilemez: Yönetici kopyalanmaz (422), gövdeyle gelen bayrak, yerleşiklik, kod ve görünüm 400', async () => {
    const once = await rolSayisi();
    beklenen(await ac('Gizli Yönetici', await rolId('yonetici')), 422, ILETILER.yoneticiKopyasi);
    const sqlBayrakli = (await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad, yonetici) VALUES ('sql_bayrakli', 'SQL Bayraklı', true) RETURNING id"))!.id;
    beklenen(await ac('Gizli Yönetici', sqlBayrakli), 422, ILETILER.yoneticiKopyasi);
    beklenen(await gonder(yonetici.cerez, `/roller/${sqlBayrakli}/duzenle`, { ad: 'Yeni Ad', acilisSayfasi: null, surum: 1 }), 422, ILETILER.bayrakli);
    beklenen(await gonder(yonetici.cerez, `/roller/${sqlBayrakli}/sil`), 422, ILETILER.bayrakli);
    for (const ek of [{ yonetici: true }, { yerlesik: true }, { kod: 'yonetici' }, { gorunumKodu: 'mudur' }]) beklenen(await ac('Gizli Yönetici', null, null, ek), 400);
    assert.equal(await rolSayisi(), once + 1);
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM rol WHERE yonetici AND kod LIKE 'ozel\\_%'"))?.n, 0);
  });

  test('ad tekildir: büyük-küçük harf, Türkçe harf ve boşluk farkı ayrı ad saymaz; yerleşik rolün adı da alınamaz', async () => {
    await acilan('Işıl Ekibi');
    const once = await rolSayisi();
    for (const ad of ['Işıl Ekibi', 'IŞIL EKİBİ', '  isil   ekibi ']) {
      const c = await ac(ad);
      beklenen(c, 409, ILETILER.adVar);
      assert.equal(c.json().alan, 'ad');
    }
    const yerlesikAd = (await o().vt.tek<{ ad: string }>("SELECT ad FROM rol WHERE kod = 'satin_alma'"))!.ad;
    beklenen(await ac(yerlesikAd.toLocaleUpperCase('tr')), 409, ILETILER.adVar);
    beklenen(await ac('***'), 400, ILETILER.adBos);
    assert.equal(await rolSayisi(), once);
  });

  test('aynı adla aynı anda gelen iki komuttan biri açar, öteki 409; aynı istek kimliği ikinci rolü açmaz', async () => {
    const durumlar = (await Promise.all([ac('Yarış Rolü'), ac('YARIŞ ROLÜ')])).map((c) => c.statusCode).sort();
    assert.deepEqual(durumlar, [200, 409]);
    const kimlik = randomUUID();
    const govde = { ad: 'Tek Rol', baslangicRolId: null, acilisSayfasi: null };
    const ilk = await gonder(yonetici.cerez, '/roller', govde, kimlik);
    const ikinci = await gonder(yonetici.cerez, '/roller', govde, kimlik);
    beklenen(ilk, 200);
    beklenen(ikinci, 200);
    assert.equal((ikinci.json() as RolEkleCevabi).rolId, (ilk.json() as RolEkleCevabi).rolId);
    // Tekil dizin son kapıdır: servis dışından gelen aynı ad da yazılamaz; yerleşik rolü göç açabilir.
    await assert.rejects(o().sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('ikinci_tek', 'TEK ROL')"), (h: { constraint?: string }) => h.constraint === 'rol_ozel_ad_tek');
    await o().sahip.sorgu("INSERT INTO rol (kod, ad, yerlesik) VALUES ('goc_tek', 'Tek Rol', true)");
    await o().sahip.sorgu("DELETE FROM rol WHERE kod = 'goc_tek'");
  });

  test('olmayan başlangıç rolü 404; rolün görmediği açılış sayfası 400 ve rol açılmaz', async () => {
    const once = await rolSayisi();
    beklenen(await ac('Kaynaksız', 2147483000), 404, ILETILER.baslangicYok);
    const c = await ac('Sayfasız', null, '/stok');
    beklenen(c, 400, ILETILER.sayfaGorunmez);
    assert.equal(c.json().alan, 'acilisSayfasi');
    assert.equal(await rolSayisi(), once);
  });

  test('düzenleme: ad ve açılış sayfası değişir, kod değişmez, sürüm artar; eski sürüm 409; başka rolün adı 409; yerleşik 422; olmayan 404', async () => {
    const rol = await acilan('Adı Değişecek', await rolId('depo'));
    const kod = async () => (await o().vt.tek<{ kod: string }>('SELECT kod FROM rol WHERE id = $1', [rol.id]))!.kod;
    const ilkKod = await kod();
    const duzenle = (id: number, g: object) => gonder(yonetici.cerez, `/roller/${id}/duzenle`, g);
    const c = await duzenle(rol.id, { ad: 'Yeni Adı', acilisSayfasi: '/stok', surum: 1 });
    beklenen(c, 200);
    const yeni = (c.json() as RolIslemleriCevabi).roller.find((r) => r.id === rol.id)!;
    assert.deepEqual({ ad: yeni.ad, sayfa: yeni.acilisSayfasi, surum: yeni.surum }, { ad: 'Yeni Adı', sayfa: '/stok', surum: 2 });
    assert.equal(await kod(), ilkKod);
    const eski = await duzenle(rol.id, { ad: 'Geç Kalan', acilisSayfasi: null, surum: 1 });
    beklenen(eski, 409);
    assert.equal(eski.json().ayrinti?.neden, 'eski-surum');
    // Yalnız harf büyüklüğü değişen kendi adı çakışma değildir.
    beklenen(await duzenle(rol.id, { ad: 'YENİ ADI', acilisSayfasi: '/stok', surum: 2 }), 200);
    await acilan('Başka Rol');
    beklenen(await duzenle(rol.id, { ad: 'başka rol', acilisSayfasi: '/stok', surum: 3 }), 409, ILETILER.adVar);
    beklenen(await duzenle(rol.id, { ad: 'YENİ ADI', acilisSayfasi: '/finans', surum: 3 }), 400, ILETILER.sayfaGorunmez);
    // Açılış sayfasının yetkisi sonradan alınsa da ad düzeltilebilir; sayfa boşaltılabilir.
    beklenen(await gonder(yonetici.cerez, `/roller/${rol.id}/islem-degistir`, { islem: 'sayfa.stok', verildi: false }), 200);
    beklenen(await duzenle(rol.id, { ad: 'Son Ad', acilisSayfasi: '/stok', surum: 3 }), 200);
    beklenen(await duzenle(rol.id, { ad: 'Son Ad', acilisSayfasi: null, surum: 4 }), 200);
    beklenen(await duzenle(await rolId('depo'), { ad: 'Depocu', acilisSayfasi: null, surum: 1 }), 422, ILETILER.yerlesik);
    beklenen(await duzenle(2147483000, { ad: 'Yok', acilisSayfasi: null, surum: 1 }), 404, KISI_ILETILERI.rolBulunamadi);
  });

  test('silme: kullanılmayan özel rol işlemleriyle gider, ondan kopyalanan rol kalır; kod geri gelmez; yerleşik 422, olmayan 404', async () => {
    const rol = await acilan('Silinecek', await rolId('depo'));
    const kopya = await acilan('Silinecekten Kopya', rol.id);
    const kod = (await o().vt.tek<{ kod: string }>('SELECT kod FROM rol WHERE id = $1', [rol.id]))!.kod;
    const c = await gonder(yonetici.cerez, `/roller/${rol.id}/sil`);
    beklenen(c, 200);
    assert.ok(!(c.json() as RolIslemleriCevabi).roller.some((r) => r.id === rol.id));
    assert.deepEqual(await kayitliIslemler(rol.id), []);
    assert.deepEqual(await o().vt.tek('SELECT baslangic_rol_id, gorunum_kodu FROM rol WHERE id = $1', [kopya.id]), { baslangic_rol_id: null, gorunum_kodu: 'depo' });
    beklenen(await gonder(yonetici.cerez, `/roller/${rol.id}/sil`), 404, KISI_ILETILERI.rolBulunamadi);
    const yeniden = await acilan('Silinecek');
    assert.notEqual((await o().vt.tek<{ kod: string }>('SELECT kod FROM rol WHERE id = $1', [yeniden.id]))!.kod, kod);
    beklenen(await gonder(yonetici.cerez, `/roller/${await rolId('depo')}/sil`), 422, ILETILER.yerlesik);
  });

  test('silme: kişiye atanmış rol 409, nedeni yazılır; rol alınınca silinir', async () => {
    const rol = await acilan('Atanmış Rol');
    const kisi = (await o().sahip.tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('ORN Kişi') RETURNING id"))!.id;
    await o().vt.tx((db) => rolAta(db, yonetici.kisiId, kisi, rol.id));
    const c = await gonder(yonetici.cerez, `/roller/${rol.id}/sil`);
    beklenen(c, 409, 'Rol kullanımda, silinmez. Kullanıldığı yerler: Rolü taşıyan kişiler 1.');
    await o().vt.tx((db) => rolAl(db, yonetici.kisiId, kisi, rol.id));
    beklenen(await gonder(yonetici.cerez, `/roller/${rol.id}/sil`), 200);
  });

  test('silme: rolü seçen ayar ve kayıt silmeyi durdurur, yeri adıyla söylenir; hiçbiri sessizce gitmez', async () => {
    const s = o().sahip;
    const yk = yonetici.kisiId;
    const klasor = (await s.tek<{ id: number }>(
      "INSERT INTO ortak_dosyalar_klasor (ad, ad_anahtari, ozel_yetki, olusturan_kisi_id) VALUES ('ORN klasör', 'orn klasör', true, $1) RETURNING id", [yk]))!.id;
    const yerler: [string, (rol: number, kod: string) => Promise<unknown>][] = [
      ['Çağrı alıcıları 1', (r) => s.sorgu("INSERT INTO bildirim_cagri_alicisi (ekip, rol_id) VALUES ('amir', $1)", [r])],
      ['Bildirim alıcıları 1', async (r) => {
        await s.sorgu("INSERT INTO bildirim_tur_ayari (tur) VALUES ('orn.tur')");
        await s.sorgu("INSERT INTO bildirim_tur_rolu (tur, rol_id) VALUES ('orn.tur', $1)", [r]);
      }],
      ['Klasör yetkileri 1', (r) => s.sorgu("INSERT INTO ortak_dosyalar_yetki (klasor_id, rol_id, duzey) VALUES ($1, $2, 'ekler')", [klasor, r])],
      ['Sorumluluk matrisi 1', async (r) => {
        const f = await s.tek<{ id: number }>("INSERT INTO raci_faaliyeti (surec, ad) VALUES ('diger', 'ORN faaliyet') RETURNING id");
        await s.sorgu("INSERT INTO raci_hucresi (faaliyet_id, rol_id, harf, degistiren_kisi_id) VALUES ($1, $2, 'R', $3)", [f!.id, r, yk]);
      }],
      ['Satın alma onay basamakları 1', (r) => s.sorgu("INSERT INTO satin_alma_onay_limiti (sira, azami_tutar, seviye, rol_id) VALUES (9, NULL, 'ORN basamak', $1)", [r])],
      ['Form şablonları 1', async (r) => {
        const k = await s.tek<{ id: number }>("INSERT INTO formlar_kategori (kod, ad) VALUES ('ORNK', 'ORN kategori') RETURNING id");
        await s.sorgu("INSERT INTO formlar_sablon (kod, ad, kategori, kategori_id, onaylayan_roller, olusturan_id) VALUES ('ORN-F', 'ORN form', 'ORN kategori', $1, ARRAY[$2::int], $3)", [k!.id, r, yk]);
      }],
      ['Bildirim kuralları 1', (r) => s.sorgu(
        "INSERT INTO bildirim_kurali (tur, ad, acik, kosullar, rol_idleri, sablon_baslik) VALUES ('orn.olay', 'ORN kural', false, '[]', ARRAY[$1::int], 'ORN')", [r])],
      ['Mesai dışı muaf roller 1', (_r, kod) => s.sorgu(
        "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('guvenlik.mesai-muaf-roller', to_jsonb('mudur,' || $1::text), $2)", [kod, yk])],
    ];
    for (const [yer, bagla] of yerler) {
      const rol = await acilan(`Bağlı ${yer}`);
      const kod = (await s.tek<{ kod: string }>('SELECT kod FROM rol WHERE id = $1', [rol.id]))!.kod;
      await bagla(rol.id, kod);
      beklenen(await gonder(yonetici.cerez, `/roller/${rol.id}/sil`), 409, `Rol kullanımda, silinmez. Kullanıldığı yerler: ${yer}.`);
    }
    // Anahtarlı ve anahtarsız yer birlikte: ikisi de tek iletide.
    const ikili = await acilan('İki Yerde');
    await s.sorgu("INSERT INTO bildirim_cagri_alicisi (ekip, rol_id) VALUES ('kalite', $1)", [ikili.id]);
    await s.sorgu("UPDATE bildirim_kurali SET rol_idleri = ARRAY[$1::int] WHERE ad = 'ORN kural'", [ikili.id]);
    beklenen(await gonder(yonetici.cerez, `/roller/${ikili.id}/sil`), 409, 'Rol kullanımda, silinmez. Kullanıldığı yerler: Çağrı alıcıları 1, Bildirim kuralları 1.');
    // Rolü yalnız dolduran olarak seçen şablon da durdurur: rol giderse form sessizce doldurulamaz kalırdı.
    const dolduran = await acilan('Formu Dolduran');
    await s.sorgu("UPDATE formlar_sablon SET dolduran_roller = ARRAY[$1::int], onaylayan_roller = '{}' WHERE kod = 'ORN-F'", [dolduran.id]);
    beklenen(await gonder(yonetici.cerez, `/roller/${dolduran.id}/sil`), 409, 'Rol kullanımda, silinmez. Kullanıldığı yerler: Form şablonları 1.');
    // Rolü yalnız gören olarak seçen şablon da durdurur (4893).
    const goren = await acilan('Formu Gören');
    await s.sorgu("UPDATE formlar_sablon SET dolduran_roller = '{}', goren_roller = ARRAY[$1::int] WHERE kod = 'ORN-F'", [goren.id]);
    beklenen(await gonder(yonetici.cerez, `/roller/${goren.id}/sil`), 409, 'Rol kullanımda, silinmez. Kullanıldığı yerler: Form şablonları 1.');
    // Arşivlenen şablon düzenlenemez; rolü sonsuza dek kilitlemez.
    const arsivli = await acilan('Arşivde');
    await s.sorgu("UPDATE formlar_sablon SET onaylayan_roller = ARRAY[$1::int], durum = 'arsiv' WHERE kod = 'ORN-F'", [arsivli.id]);
    beklenen(await gonder(yonetici.cerez, `/roller/${arsivli.id}/sil`), 200);
  });

  test('rolü gösteren hiçbir yabancı anahtar satırı sessizce silmez: yalnız rolün kendi işlemleri rolle gider', async () => {
    const satirlar = await o().vt.sorgu<{ tablo: string; tur: string }>(
      `SELECT conrelid::regclass::text AS tablo, confdeltype::text AS tur FROM pg_constraint
        WHERE contype = 'f' AND confrelid = 'rol'::regclass AND confdeltype NOT IN ('a', 'r') ORDER BY 1`);
    assert.deepEqual(satirlar, [{ tablo: 'rol', tur: 'n' }, { tablo: 'rol_islemi', tur: 'c' }]);
  });

  test('atama ile silme aynı anda: atama önce yazdıysa silme bekler ve 409; silme önce yazdıysa atama 404', async () => {
    const kisi = (await o().sahip.tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('ORN Yarış') RETURNING id"))!.id;
    const bekleyen = async (parca: string): Promise<void> => {
      const sinir = Date.now() + 15000;
      while (Date.now() < sinir) {
        const r = await o().vt.tek<{ n: number }>(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0 AND query LIKE '%' || $1 || '%'", [parca]);
        if ((r?.n ?? 0) > 0) return;
        await new Promise((coz) => setTimeout(coz, 25));
      }
      throw new Error(`"${parca}" beklemedi`);
    };
    const once = await acilan('Atama Önce');
    let silme: Promise<LightMyRequestResponse> | undefined;
    await o().vt.tx(async (db) => {
      await rolAta(db, yonetici.kisiId, kisi, once.id);
      silme = gonder(yonetici.cerez, `/roller/${once.id}/sil`);
      await bekleyen('DELETE FROM rol WHERE');
    });
    beklenen(await silme!, 409);

    const sonra = await acilan('Silme Önce');
    let atama: Promise<LightMyRequestResponse> | undefined;
    const surum = (await o().vt.tek<{ surum: number }>('SELECT surum FROM kisi WHERE id = $1', [kisi]))!.surum;
    await o().vt.tx(async (db) => {
      await db.sorgu('DELETE FROM rol WHERE id = $1', [sonra.id]);
      atama = gonder(yonetici.cerez, `/kisiler/${kisi}/rol-ata`, { rolId: sonra.id, surum });
      await bekleyen('INSERT INTO kisi_rolu');
    });
    beklenen(await atama!, 404, KISI_ILETILERI.rolBulunamadi);
  });

  test('denetim: açma tek özet satırıyla kimin hangi rolden kaç işlem açtığını yazar; açma ve silme deftere düşer', async () => {
    const depo = await rolId('depo');
    const rol = await acilan('Denetimli Rol', depo);
    beklenen(await gonder(yonetici.cerez, `/roller/${rol.id}/sil`), 200);
    const kayitlar = await o().vt.sorgu<{ yol: string; kisi_id: number; metin: string }>(
      "SELECT yol, kisi_id, row_to_json(d)::text AS metin FROM denetim_kaydi d WHERE row_to_json(d)::text LIKE '%Denetimli Rol%' ORDER BY id");
    assert.deepEqual(kayitlar.map((k) => [k.yol, k.kisi_id]), [['/roller', yonetici.kisiId], ['/roller/:id/sil', yonetici.kisiId]]);
    const depoAdi = (await o().vt.tek<{ ad: string }>('SELECT ad FROM rol WHERE id = $1', [depo]))!.ad;
    for (const parca of ['Rol açıldı', depoAdi, `"islemSayisi":${(await kayitliIslemler(depo)).length}`]) assert.ok(kayitlar[0]!.metin.replaceAll(' :', ':').replaceAll(': ', ':').includes(parca), `${parca}: ${kayitlar[0]!.metin}`);
    const defter = await o().vt.sorgu<{ islem: string }>("SELECT islem FROM denetim_degisiklik WHERE tablo = 'rol' AND anahtar::text LIKE '%' || $1 || '%' ORDER BY id", [String(rol.id)]);
    assert.equal(defter.length, 2);
  });

  test('görünüm kodu yetkiye girmez: veritabanında yönetici görünümü yazılı rol işlem kazanmaz, hiçbir korumalı uç açılmaz', async () => {
    const rol = await acilan('Görünümü Yönetici');
    await o().sahip.sorgu("UPDATE rol SET gorunum_kodu = 'yonetici' WHERE id = $1", [rol.id]);
    const kisi = await girisYap(rol.id);
    assert.deepEqual({ islemler: kisi.islemler, gorunum: kisi.gorunumRolleri }, { islemler: [], gorunum: ['yonetici'] });
    beklenen(await app.inject({ method: 'GET', url: '/api/rol-islemleri', headers: { cookie: kisi.cerez } }), 403);
    beklenen(await gonder(kisi.cerez, '/roller', { ad: 'Kaçak', baslangicRolId: null, acilisSayfasi: null }), 403);
    beklenen(await gonder(kisi.cerez, `/roller/${rol.id}/islem-degistir`, { islem: 'finans.oku', verildi: true }), 403);
    assert.deepEqual(await kayitliIslemler(rol.id), []);
  });
});
