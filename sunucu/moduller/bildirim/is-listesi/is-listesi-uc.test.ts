import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { turSinifi, type BildirimTuru } from '#paylasilan/sozlesme/bildirim.ts';
import {
  bekleyenIslerCevabi, bekleyenSayacCevabi, bilgiListeCevabi, type BekleyenIslerCevabi, type BekleyenSayacCevabi, type BilgiListeCevabi,
} from '#paylasilan/sozlesme/bildirim-is.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { bildirimKapat } from '../disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../olay-anahtari.ts';

// 4875 a: bekleyen iş, bilgi ve zil sayısı uçları. Satırlar doğrudan tabloya yazılır; veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';

describe('bekleyen iş ve bilgi uçları (4875, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): number => {
    const id = kisiler.get(ad);
    if (id === undefined) throw new Error(`kişi yok: ${ad}`);
    return id;
  };
  async function istek(ad: string | null, yontem: 'GET' | 'POST', yol: string): Promise<{ durum: number; govde: unknown }> {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: ad === null ? {} : { cookie: cerezler.get(ad) ?? '' } });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  async function tamam(ad: string, yontem: 'GET' | 'POST', yol: string): Promise<unknown> {
    const c = await istek(ad, yontem, yol);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  }
  const bekleyen = async (ad: string): Promise<BekleyenIslerCevabi> => bekleyenIslerCevabi.parse(await tamam(ad, 'GET', '/bildirimler/bekleyen'));
  const sayac = async (ad: string): Promise<BekleyenSayacCevabi> => bekleyenSayacCevabi.parse(await tamam(ad, 'GET', '/bildirimler/bekleyen/sayac'));
  const bilgi = async (ad: string, sorgu = ''): Promise<BilgiListeCevabi> => bilgiListeCevabi.parse(await tamam(ad, 'GET', `/bildirimler/bilgi${sorgu}`));

  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kisiEkle(kullaniciAdi: string, islem: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>(
      'SELECT r.id FROM rol r JOIN rol_islemi i ON i.rol_id = r.id WHERE NOT r.yonetici AND i.islem = $1 ORDER BY r.id LIMIT 1', [islem]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error(`rol yok: ${islem}`);
    kisiler.set(kullaniciAdi, await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return yeni;
    }));
    await giris(kullaniciAdi);
  }

  interface Ek { onem?: string; okundu?: boolean; onay?: boolean; kendi?: boolean; yayin?: number; dakika?: number }
  async function yaz(ad: string, tur: BildirimTuru, kimlik: string | null, ek: Ek = {}): Promise<number> {
    return (await o().sahip.tek<{ id: number }>(
      `INSERT INTO bildirim_kaydi (kisi_id, tur, onem, baslik, kaynak_modul, sinif, tekil_anahtar, okundu, onay_istenir, kendi_gonderdi, yayin_id, olusturuldu)
       VALUES ($1, $2, $3, $4, split_part($2, '.', 1), $5, $6, CASE WHEN $7 THEN now() END, $8, $9, $10, now() - make_interval(mins => $11::int)) RETURNING id`,
      [kim(ad), tur, ek.onem ?? 'bilgi', `ORN ${tur}`, turSinifi(tur), kimlik === null ? null : `${tur}:${kimlik}`, ek.okundu ?? ek.kendi ?? false, ek.onay ?? false,
        ek.kendi ?? false, ek.yayin ?? null, ek.dakika ?? 0],
    ))?.id ?? 0;
  }
  const takip = (ad: string, kayit: string, kademe: number): Promise<unknown> => o().sahip.sorgu(
    `INSERT INTO bildirim_kademe_takip (kaynak, kayit, no, baslik, yol, son_gun, kademe, gecikme_gun, yapanlar, ustler)
     VALUES ('satin-alma.teslim', $1, 'ORN-SAS-1', 'ORN teslim bekleniyor', '/satin-alma/talepler', '2030-01-05', $2, $3, ARRAY[$4::int], '{}')`,
    [kayit, kademe, kademe >= 3 ? kademe - 2 : null, kim(ad)],
  );

  before(async () => {
    ortam = await testVeritabaniKur('bildirim_is_listesi');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await kisiEkle('satinalmaci', 'satin-alma.yaz');
    await kisiEkle('satisci', 'siparisler.yaz');
  });
  beforeEach(async () => { await o().sahip.sorgu('DELETE FROM bildirim_kaydi'); await o().sahip.sorgu('DELETE FROM bildirim_kademe_takip'); });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('ISL-5: başkasının işi dönmez, başkasının bilgisi dönmez, toplu okundu başkasına dokunmaz; oturumsuz 401', async () => {
    await yaz('satisci', 'siparisler.onay-bekliyor', '1');
    await yaz('satisci', 'siparisler.teklif-verildi', '1');
    await takip('satisci', 'ORN-1:t1:2030-01-05', 3);
    assert.deepEqual((await bekleyen('satinalmaci')).isler, []);
    assert.equal((await bilgi('satinalmaci')).toplam, 0);
    assert.deepEqual(await tamam('satinalmaci', 'POST', '/bildirimler/bilgi/tumunu-okundu'), { isaretlenen: 0 });
    assert.deepEqual(await sayac('satinalmaci'), { bekleyenIs: 0, okunmamisBilgi: 0, acil: false });
    assert.equal((await sayac('satisci')).okunmamisBilgi, 1);
    for (const [y, yol] of [['GET', '/bildirimler/bekleyen'], ['GET', '/bildirimler/bekleyen/sayac'], ['GET', '/bildirimler/bilgi'], ['POST', '/bildirimler/bilgi/tumunu-okundu']] as const) {
      assert.equal((await istek(null, y, yol)).durum, 401, yol);
    }
  });

  test('ISL-6: okumak ve "tümünü okundu" işi düşürmez; iş kapanınca satır ve sayı düşer', async () => {
    const id = await yaz('satinalmaci', 'satin-alma.siparis-bekliyor', 'ORN-1:siparis-bekliyor');
    await yaz('satinalmaci', 'satin-alma.siparis-verildi', 'ORN-9');
    await tamam('satinalmaci', 'POST', `/bildirimler/${String(id)}/okundu`);
    assert.deepEqual(await tamam('satinalmaci', 'POST', '/bildirimler/bilgi/tumunu-okundu'), { isaretlenen: 1 });
    await tamam('satinalmaci', 'POST', '/bildirimler/tumunu-okundu');
    assert.deepEqual(await sayac('satinalmaci'), { bekleyenIs: 1, okunmamisBilgi: 0, acil: false });
    assert.deepEqual((await bekleyen('satinalmaci')).isler.map((i) => [i.okunmamis, i.olaylar.map((b) => b.id)]), [[false, [id]]]);
    await o().vt.tx((db) => bildirimKapat(db, { tur: 'satin-alma.siparis-bekliyor', kaynakKimlik: 'ORN-1:siparis-bekliyor' }));
    assert.deepEqual([(await bekleyen('satinalmaci')).toplam, (await sayac('satinalmaci')).bekleyenIs], [0, 0]);
  });

  test('ISL-7: "tümünü okundu" yalnız bilgiyi işaretler; okunmamış iş okunmamış kalır', async () => {
    await yaz('satinalmaci', 'satin-alma.siparis-bekliyor', 'ORN-1:siparis-bekliyor');
    await yaz('satinalmaci', 'satin-alma.siparis-verildi', 'ORN-9');
    await tamam('satinalmaci', 'POST', '/bildirimler/bilgi/tumunu-okundu');
    assert.equal((await bekleyen('satinalmaci')).isler[0]?.okunmamis, true);
  });

  test('ISL-8: "Okudum, anladım" bekleyen haber iş listesindedir, onaylanınca bilgiye geçer; geri çekilen yayın onay istemez', async () => {
    const id = await yaz('satinalmaci', 'satin-alma.siparis-verildi', 'ORN-9', { onay: true });
    assert.deepEqual((await bekleyen('satinalmaci')).isler.map((i) => [i.bolum, i.onayBekleyen]), [['onay', [id]]]);
    assert.equal((await bilgi('satinalmaci')).toplam, 0);
    await tamam('satinalmaci', 'POST', `/bildirimler/${String(id)}/onayla`);
    assert.deepEqual([(await bekleyen('satinalmaci')).toplam, (await bilgi('satinalmaci')).toplam], [0, 1]);

    const yayin = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO bildirim_yayini (tur, simge, baslik, yazan_kisi_id, hedef_turu, ortada, onay_istenir, yayin_zamani, dagitildi, alici_sayisi, geri_cekildi, geri_ceken_kisi_id)
       VALUES ('duyuru', 'bell', 'ORN duyuru', $1, 'herkes', false, true, now(), now(), 1, now(), $1) RETURNING id`, [yoneticiId]))?.id ?? 0;
    await yaz('satinalmaci', 'satin-alma.siparis-verildi', null, { onay: true, yayin });
    assert.equal((await bekleyen('satinalmaci')).toplam, 0);
    assert.equal((await bilgi('satinalmaci', '?goster=duyuru')).satirlar[0]?.yayin?.geriCekildi !== null, true);
  });

  test('ISL-9: geciken kayıt görevle tek satırdır, nedeni yazılabilir; arşive kaldırılan bildirimle düşmez, yaklaşan düşer', async () => {
    await takip('satinalmaci', 'ORN-1:t1:2030-01-05', 4);
    await takip('satinalmaci', 'ORN-2:t1:2030-01-05', 2);
    const gec = await yaz('satinalmaci', 'satin-alma.kademe-teslim-gecikti', 'ORN-1:t1:2030-01-05:k3');
    const yak = await yaz('satinalmaci', 'satin-alma.kademe-teslim-yaklasiyor', 'ORN-2:t1:2030-01-05:k2');
    const l = (await bekleyen('satinalmaci')).isler;
    assert.deepEqual(l.map((i) => [i.bolum, i.kademe, i.gecikmeGun, i.sonGun, i.gecikme?.kayit ?? null, i.olaylar.length]),
      [['gecikti', 4, 2, '2030-01-05', 'ORN-1:t1:2030-01-05', 1], ['yaklasiyor', 2, null, '2030-01-05', null, 1]]);
    assert.deepEqual(await sayac('satinalmaci'), { bekleyenIs: 2, okunmamisBilgi: 0, acil: true });
    for (const id of [gec, yak]) await tamam('satinalmaci', 'POST', `/bildirimler/${String(id)}/arsivle`);
    assert.deepEqual((await bekleyen('satinalmaci')).isler.map((i) => [i.gecikme?.kayit, i.olaylar.length]), [['ORN-1:t1:2030-01-05', 0]]);
  });

  test('ISL-10: kaynağı okuyamayanın takip satırı dönmez; kendi gönderdiği onay satırı işe ve sayıya girmez', async () => {
    await takip('satisci', 'ORN-1:t1:2030-01-05', 4);
    await yaz('satisci', 'siparisler.onay-bekliyor', '1', { kendi: true });
    assert.deepEqual([(await bekleyen('satisci')).toplam, (await sayac('satisci')).bekleyenIs], [0, 0]);
  });

  test('ISL-11: bilgi listesi yeniden eskiye, sayfalı ve süzgeçli; görev girmez; okunmamış acil haber zili kırmızı yapar', async () => {
    const eski = await yaz('satinalmaci', 'satin-alma.siparis-verildi', '1', { dakika: 9, okundu: true });
    const acil = await yaz('satinalmaci', 'satin-alma.siparis-verildi', '2', { dakika: 5, onem: 'acil' });
    const yeni = await yaz('satinalmaci', 'satin-alma.siparis-verildi', '3');
    await yaz('satinalmaci', 'satin-alma.siparis-bekliyor', 'ORN-1:siparis-bekliyor');
    const idler = async (sorgu: string) => (await bilgi('satinalmaci', sorgu)).satirlar.map((b) => b.id);
    assert.deepEqual(await idler(''), [yeni, acil, eski]);
    assert.deepEqual(await idler('?sayfa=2&sayfaBoyu=2'), [eski]);
    assert.deepEqual([await idler('?goster=okunmamis'), await idler('?goster=onemli'), await idler('?goster=bilgi'), await idler('?goster=duyuru')],
      [[yeni, acil], [acil], [yeni, eski], []]);
    assert.equal((await istek('satinalmaci', 'GET', '/bildirimler/bilgi?goster=arsiv')).durum, 400);
    assert.deepEqual(await sayac('satinalmaci'), { bekleyenIs: 1, okunmamisBilgi: 2, acil: true });
    await tamam('satinalmaci', 'POST', `/bildirimler/${String(acil)}/arsivle`);
    assert.deepEqual([await idler(''), await sayac('satinalmaci')], [[yeni, eski], { bekleyenIs: 1, okunmamisBilgi: 1, acil: false }], 'arşive kaldırılan haber listeden ve zilden düşer');
  });

  test('ISL-12: 1200 açık bildirimde liste 500 işte kesilir, toplam ve zil sayısı kesilmez', async () => {
    await o().sahip.sorgu(
      `INSERT INTO bildirim_kaydi (kisi_id, tur, onem, baslik, kaynak_modul, sinif, tekil_anahtar)
       SELECT $1, 'stok.gkk-bekliyor', 'uyari', 'ORN ' || n, 'stok', 'gorev', 'stok.gkk-bekliyor:' || n FROM generate_series(1, 1200) n`, [kim('satinalmaci')]);
    const c = await bekleyen('satinalmaci');
    assert.deepEqual([c.isler.length, c.toplam, (await sayac('satinalmaci')).bekleyenIs], [500, 1200, 1200]);
  });
});
