// Hafta görünümü (4316 K1): kalem ve kalemsiz iş doğru güne, yöne ve duruma düşer; şerit, gecikmiş ve hafta sınırı. Gün sabittir.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { haftaCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { HaftaCevabi, HaftaOgesi, TumIsAsamasi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { hafta } from './hafta.ts';
import { gunPlaniDurumu, haftaBasi, haftaDurumu, haftaGecikti, haftaGunu } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
// Çarşamba; hafta 07-13 Aralık.
const BUGUN = '2026-12-09';

describe('hafta kuralları (saf)', () => {
  test('hafta pazartesi başlar; pazar önceki pazartesiye, pazartesi kendine', () => {
    assert.equal(haftaBasi('2026-12-09'), '2026-12-07');
    assert.equal(haftaBasi('2026-12-13'), '2026-12-07');
    assert.equal(haftaBasi('2026-12-07'), '2026-12-07');
    assert.equal(haftaBasi('2027-01-01'), '2026-12-28');
  });

  test('aşama ve işin varlığı haftanın durumunu verir', () => {
    const beklenen: [TumIsAsamasi, boolean, string][] = [
      ['hazir', false, 'plana-alinacak'], ['hazir-degil', false, 'hazir-olunca'], ['bekliyor', false, 'hazir-olunca'],
      ['havuzda', false, 'plana-alinacak'], ['havuzda', true, 'planda'], ['planlandi', true, 'aracta'], ['yolda', true, 'yolda'],
      ['depoda', false, 'depoda'], ['tamamlandi', true, 'tamamlandi'],
    ];
    for (const [asama, isVar, durum] of beklenen) assert.equal(haftaDurumu(asama, isVar), durum, `${asama} ${String(isVar)}`);
  });

  test('gün: işin günü, kapanmışta depo günü, yoksa hazır ya da istenen gün', () => {
    const s = { asama: 'havuzda' as const, isTarihi: null, depoGunu: null, hazirTarihi: '2026-12-10', istenenTarih: '2026-12-11' };
    assert.equal(haftaGunu(s), '2026-12-10');
    assert.equal(haftaGunu({ ...s, hazirTarihi: null }), '2026-12-11');
    assert.equal(haftaGunu({ ...s, isTarihi: '2026-12-12' }), '2026-12-12');
    assert.equal(haftaGunu({ ...s, asama: 'tamamlandi', depoGunu: '2026-12-08' }), '2026-12-08');
  });

  test('gecikmiş: plana alınacakta istenen gün, işte iş günü geçti; hazır olmayan ve kapanmış gecikmez', () => {
    const s = { asama: 'havuzda' as const, isTarihi: null, depoGunu: null, hazirTarihi: null, istenenTarih: '2026-12-08' };
    assert.equal(haftaGecikti(s, 'plana-alinacak', BUGUN), true);
    assert.equal(haftaGecikti({ ...s, istenenTarih: BUGUN }, 'plana-alinacak', BUGUN), false);
    assert.equal(haftaGecikti({ ...s, isTarihi: '2026-12-08' }, 'planda', BUGUN), true);
    assert.equal(haftaGecikti({ ...s, isTarihi: '2026-12-10' }, 'planda', BUGUN), false);
    // Bugünün işi gecikmiş değildir (sınır: gün < bugün).
    assert.equal(haftaGecikti({ ...s, isTarihi: BUGUN }, 'planda', BUGUN), false);
    assert.equal(haftaGecikti(s, 'hazir-olunca', BUGUN), false);
    assert.equal(haftaGecikti({ ...s, isTarihi: '2026-12-08' }, 'tamamlandi', BUGUN), false);
  });

  test('gün planı: yok, taslak, onaylı', () => {
    assert.equal(gunPlaniDurumu(undefined), 'yok');
    assert.equal(gunPlaniDurumu({ eskiOnayli: false, seferSayisi: 0, onayliSefer: 0 }), 'taslak');
    assert.equal(gunPlaniDurumu({ eskiOnayli: false, seferSayisi: 2, onayliSefer: 1 }), 'taslak');
    assert.equal(gunPlaniDurumu({ eskiOnayli: false, seferSayisi: 2, onayliSefer: 2 }), 'onayli');
    assert.equal(gunPlaniDurumu({ eskiOnayli: true, seferSayisi: 0, onayliSefer: 0 }), 'onayli');
  });
});

describe('hafta ucu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let firmaId = 0;
  let noktaId = 0;
  let yoneticiId = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function iste<T>(yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, ...(govde === undefined ? {} : { payload: govde as object }),
      headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
    });
    return { durum: c.statusCode, govde: c.json() as T };
  }
  async function elle(istenenTarih: string, aciklama: string, donusTarihi: string | null = null): Promise<number[]> {
    const c = await iste<{ kalemIdleri: number[] }>('POST', '/sevkiyat/tum-isler/elle', {
      tur: 'tamir', yon: 'gidis', firmaId, malzemeNo: null, adet: '3', istenenTarih, aciklama, tasima: 'biz', donusTarihi,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.kalemIdleri;
  }
  async function iseCevir(kalemId: number, tarih: string): Promise<number> {
    const c = await iste<{ is: { id: number } }>('POST', `/sevkiyat/bekleyenler/${String(kalemId)}/ise-cevir`, {
      tarih, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: noktaId, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.is.id;
  }
  const bul = (h: HaftaCevabi, anahtar: string): HaftaOgesi | undefined => h.ogeler.find((x) => x.anahtar === anahtar);

  before(async () => {
    ortam = await testVeritabaniKur('sevkiyat_hafta');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(giris.statusCode, 200, giris.body);
    cerez = String(giris.headers['set-cookie']).split(';')[0] ?? '';
    firmaId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Hafta Firma', 'tedarikci', $1) RETURNING id", [yoneticiId]))!.id;
    noktaId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('ORN Hafta Noktası', 'tedarikci', 40.1, 29.1, $1) RETURNING id", [firmaId]))!.id;
  });

  after(async () => {
    await app?.close();
    await ortam?.kaldir();
  });

  test('kalem ve kalemsiz iş doğru güne, yöne ve duruma; şerit, gecikmiş ve hafta dışı', async () => {
    const [serit] = await elle('2026-12-10', 'ORN şerit');
    const [gidis, donus] = await elle('2026-12-10', 'ORN dönüşlü', '2026-12-11');
    const gidisIsi = await iseCevir(gidis!, '2026-12-10');
    const [gecmis] = await elle('2026-12-01', 'ORN geçmiş');
    // Geçen haftanın açık (havuzdaki) işi bu haftada Gecikmiş olarak görünür.
    const [gecenHafta] = await elle('2026-12-02', 'ORN geçen haftanın işi');
    const gecenIs = await iseCevir(gecenHafta!, '2026-12-02');
    const [sonraki] = await elle('2026-12-15', 'ORN sonraki hafta');
    await iseCevir(sonraki!, '2026-12-15');
    const alim = await iste<{ is: { id: number } }>('POST', '/sevkiyat/isler/ekle', {
      tarih: '2026-12-12', tur: 'alim', alisNoktasiId: noktaId, birakisNoktasiId: null, agirlikKilogram: 10, paletSayisi: 0, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: 'ORN-IRS-1', aciklama: 'ORN elle alım', sabitAracId: null,
    });
    assert.equal(alim.durum, 200, JSON.stringify(alim.govde));

    // Çarşamba istenir; hafta pazartesiden başlar.
    const h = haftaCevabi.parse(await hafta(o().vt, '2026-12-09', BUGUN));
    assert.equal(h.baslangic, '2026-12-07');
    assert.deepEqual(h.gunler.map((g) => g.tarih), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
    assert.ok(h.gunler.every((g) => g.plan === 'yok' && g.aracSayisi === 0));

    assert.deepEqual(
      (({ gun, yon, durum, isId, gecikti, firmaAd }) => ({ gun, yon, durum, isId, gecikti, firmaAd }))(bul(h, `kalem:${String(serit)}`)!),
      { gun: '2026-12-10', yon: 'gidis', durum: 'plana-alinacak', isId: null, gecikti: false, firmaAd: 'ORN Hafta Firma' },
    );
    const g = bul(h, `kalem:${String(gidis)}`)!;
    assert.deepEqual([g.gun, g.yon, g.durum, g.isId], ['2026-12-10', 'gidis', 'planda', gidisIsi]);
    // Dönüş, gidiş depodan çıkmadan hazır değildir: Gelecek'te "Hazır olunca".
    const d = bul(h, `kalem:${String(donus)}`)!;
    assert.deepEqual([d.gun, d.yon, d.durum, d.gecikti], ['2026-12-11', 'gelis', 'hazir-olunca', false]);
    const gc = bul(h, `kalem:${String(gecmis)}`)!;
    assert.deepEqual([gc.durum, gc.gecikti], ['plana-alinacak', true]);
    assert.equal(bul(h, `kalem:${String(sonraki)}`), undefined, 'başka haftanın işi görünmez');
    const gh = bul(h, `kalem:${String(gecenHafta)}`)!;
    assert.deepEqual([gh.gun, gh.durum, gh.isId, gh.gecikti], ['2026-12-02', 'planda', gecenIs, true]);
    const k = bul(h, `is:${String(alim.govde.is.id)}`)!;
    assert.deepEqual([k.gun, k.yon, k.durum, k.kalemId, k.belge, k.firmaAd], ['2026-12-12', 'gelis', 'planda', null, 'ORN-IRS-1', 'ORN Hafta Firma']);

    // Sonraki haftada geçen haftanın gecikmiş açık kalemi kalır, şeritteki kalem de kalır.
    const s = await hafta(o().vt, '2026-12-14', '2026-12-14');
    assert.equal(bul(s, `kalem:${String(sonraki)}`)?.durum, 'planda');
    assert.equal(bul(s, `kalem:${String(serit)}`)?.gecikti, true);
  });

  test('uç: istenen günün haftasını sözleşmeye uygun döner; tarih bozuksa 400', async () => {
    const c = await iste<HaftaCevabi>('GET', '/sevkiyat/hafta?baslangic=2026-12-10');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(haftaCevabi.parse(c.govde).baslangic, '2026-12-07');
    assert.equal((await iste('GET', '/sevkiyat/hafta?baslangic=2026-02-30')).durum, 400);
  });

  test('yetki: sevkiyat.oku olmayan haftayı göremez (403)', async () => {
    const rol = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'operator'");
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme Operatör', kullaniciAdi: 'operator', parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol!.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu!.id);
    });
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'operator', parola: PAROLA } });
    assert.equal(giris.statusCode, 200, giris.body);
    const c = await app.inject({ method: 'GET', url: '/api/sevkiyat/hafta?baslangic=2026-12-07', headers: { cookie: String(giris.headers['set-cookie']).split(';')[0] ?? '' } });
    assert.equal(c.statusCode, 403, c.body);
  });
});
