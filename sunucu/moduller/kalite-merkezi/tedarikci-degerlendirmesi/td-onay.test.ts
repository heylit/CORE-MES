import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { TdAyrintiCevabi, TdCevap, TdListeCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { TD_SORULAR } from '#paylasilan/tedarikci-degerlendirme-sorulari.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { tedarikciDegerlendirmeDurumlari } from '../disari.ts';

const PAROLA = 'dogru-parola-1';

// 4513 D3: onaya gönderme (satın alma), onay ve geri gönderme (Kalite), dört göz sunucuda (yönetici dahil); durum ve geçmiş.
describe('Tedarikçi değerlendirmesi onayı (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  const cerez: Record<string, string> = {};
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function girisYap(kullaniciAdi: string, rolKodu: string | null): Promise<string> {
    const rol = async (kod: string) => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu === null) return;
      await rolAta(db, yonId, yeni, await rol(rolKodu));
      await rolAl(db, yonId, yeni, await rol('yonetici'));
    });
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  }
  const istek = (kim: string, method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url: `/api${url}`, headers: { cookie: cerez[kim]! }, ...(payload ? { payload } : {}) });
  const firmaAc = async (ad: string) =>
    (await vt().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'tedarikci', $2) RETURNING id", [ad, yonId]))!.id;
  const ayrinti = async (firma: number, kim = 'satin_alma'): Promise<TdAyrintiCevabi> => {
    const r = await istek(kim, 'GET', `/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firma)}`);
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as TdAyrintiCevabi;
  };
  // Bütün sorular cevaplı; `hayir` verilen sorular Hayır, ters sorular olumlu, belge soruları Hayır.
  const cevaplar = (hayir: readonly string[] = []): TdCevap[] => TD_SORULAR.map((s) => ({
    soruNo: s.no, cevap: s.ters === true || s.belge === true || hayir.includes(s.no) ? 'hayir' : 'evet', gerekce: null, belgeKimligi: null, gecerlilikBitis: null,
  }));
  async function doldur(firma: number, liste: TdCevap[], kim = 'satin_alma'): Promise<{ id: number; surum: number }> {
    const a = await istek(kim, 'POST', `/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firma)}/ac`);
    assert.equal(a.statusCode, 200, a.body);
    const { id, surum } = a.json() as { id: number; surum: number };
    const c = await istek(kim, 'POST', `/kalite-merkezi/tedarikci-degerlendirmeleri/${String(id)}/cevaplar`, { surum, cevaplar: liste });
    assert.equal(c.statusCode, 200, c.body);
    return { id, surum: (c.json() as { surum: number }).surum };
  }
  const haberler = (tur: string, id: number) => vt().sorgu<{ kullanici_adi: string; metin: string; yol: string }>(
    `SELECT k.kullanici_adi, b.metin, b.yol FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id
     WHERE b.tur = $1 AND b.tekil_anahtar LIKE '%' || $2 ORDER BY b.id`, [`kalite-merkezi.${tur}`, `:${String(id)}`]);
  const yol = (id: number, eylem: string) => `/kalite-merkezi/tedarikci-degerlendirmeleri/${String(id)}/${eylem}`;

  before(async () => {
    ortam = await testVeritabaniKur('km_td_onay');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'tdo-yon', parola: PAROLA }));
    for (const rol of ['satin_alma', 'kalite', 'planlama_proje']) cerez[rol] = await girisYap(`tdo-${rol.replace('_', '-')}`, rol);
    cerez.kalite_2 = await girisYap('tdo-kalite-2', 'kalite');
    cerez.yonetici = await girisYap('tdo-yonetici', null);
  });
  after(async () => {
    await app?.close();
    await ortam?.kaldir();
  });

  test('boş soru varken onaya gönderilemez (400); Kalite gönderemez (403)', async () => {
    const firma = await firmaAc('Deneme Boş');
    const { id, surum } = await doldur(firma, cevaplar().slice(1));
    assert.equal((await istek('satin_alma', 'POST', yol(id, 'gonder'), { surum })).statusCode, 400);
    assert.equal((await istek('kalite', 'POST', yol(id, 'gonder'), { surum })).statusCode, 403);
    assert.equal((await ayrinti(firma)).durum, null);
  });

  test('gönder -> Onay bekliyor; satın alma ve planlama onaylayamaz (403); başka Kalite onaylar -> Onaylı, sonraki tarih, geçmiş', async () => {
    const firma = await firmaAc('Deneme Onaylı');
    const { id, surum } = await doldur(firma, cevaplar());
    const g = await istek('satin_alma', 'POST', yol(id, 'gonder'), { surum });
    assert.equal(g.statusCode, 200, g.body);
    const s2 = (g.json() as { surum: number }).surum;
    assert.equal((await ayrinti(firma)).durum, 'onay_bekliyor');
    assert.equal((await istek('satin_alma', 'POST', yol(id, 'onayla'), { surum: s2 })).statusCode, 403);
    assert.equal((await istek('planlama_proje', 'POST', yol(id, 'onayla'), { surum: s2 })).statusCode, 403);
    assert.equal((await istek('kalite', 'POST', yol(id, 'onayla'), { surum: s2 + 3 })).statusCode, 409);
    assert.deepEqual(await haberler('degerlendirme-onaylandi', id), [], '403 ve 409 haber bırakmaz');
    const o = await istek('kalite', 'POST', yol(id, 'onayla'), { surum: s2 });
    assert.equal(o.statusCode, 200, o.body);
    assert.deepEqual(await haberler('degerlendirme-onaylandi', id), [{ kullanici_adi: 'tdo-satin-alma', metin: 'Deneme Onaylı', yol: '/kalite-merkezi/tedarikciler' }]);
    const a = await ayrinti(firma, 'planlama_proje');
    // Belge soruları Hayır: Kalite 9/10, Tasarım 12/13, Tesis 3/6, Bilişim 3/4 -> 70 üstü, Kalite RİSKLİ değil.
    assert.deepEqual([a.durum, a.kaynak, a.degerlendirme?.asama], ['onayli', 'degerlendirme', 'onaylandi']);
    assert.ok(a.ilkPuan !== null && a.ilkPuan >= 70);
    assert.ok(a.sonrakiDegerlendirme !== null);
    assert.deepEqual(a.durumGecmisi.map((x) => [x.oncekiDurum, x.durum]), [['onay_bekliyor', 'onayli'], [null, 'onay_bekliyor']]);
    // Onaylanmışı yeniden onaya göndermek 409; yeniden değerlendirme yeni kayıttır.
    assert.equal((await istek('satin_alma', 'POST', yol(id, 'gonder'), { surum: s2 + 1 })).statusCode, 409);
    const y = await istek('satin_alma', 'POST', `/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firma)}/ac`);
    assert.equal((y.json() as { id: number }).id !== id, true);
    assert.equal((await ayrinti(firma)).degerlendirme?.tur, 'yeniden');
    // disari: satın almanın okuduğu durum değerlendirmeden gelir.
    assert.equal((await tedarikciDegerlendirmeDurumlari(vt(), [firma])).get(firma)?.kaynak, 'degerlendirme');
  });

  test('dört göz: cevap yazan Kalite kişisi ve yönetici onaylayamaz (403); öteki Kalite onaylar', async () => {
    const firma = await firmaAc('Deneme Dört Göz');
    const { id, surum } = await doldur(firma, cevaplar());
    // Yönetici bir cevabı değiştirir (değerlendiren olur), sonra satın alma gönderir.
    const y = await istek('yonetici', 'POST', yol(id, 'cevaplar'), { surum, cevaplar: [cevaplar()[0]!] });
    assert.equal(y.statusCode, 200, y.body);
    const g = await istek('satin_alma', 'POST', yol(id, 'gonder'), { surum: (y.json() as { surum: number }).surum });
    const s2 = (g.json() as { surum: number }).surum;
    assert.equal((await istek('yonetici', 'POST', yol(id, 'onayla'), { surum: s2 })).statusCode, 403);
    assert.equal((await ayrinti(firma, 'yonetici')).degerlendirme?.degerlendirenMi, true);
    assert.equal((await ayrinti(firma, 'kalite_2')).degerlendirme?.degerlendirenMi, false);
    assert.equal((await istek('kalite_2', 'POST', yol(id, 'onayla'), { surum: s2 })).statusCode, 200);
  });

  test('geri gönderme gerekçesiz 400; gerekçeyle -> Aday, form yeniden yazılır; Kalite RİSKLİ ise Şartlı onaylı', async () => {
    const firma = await firmaAc('Deneme Şartlı');
    // Kalite başlığında 6 Hayır (belge 3.1 dahil): oran 0,4 RİSKLİ; puan 70 üstü kalır.
    const { id, surum } = await doldur(firma, cevaplar(['3.2', '3.3', '3.4', '3.5', '3.6']));
    const s2 = ((await istek('satin_alma', 'POST', yol(id, 'gonder'), { surum })).json() as { surum: number }).surum;
    assert.equal((await istek('kalite', 'POST', yol(id, 'geri-gonder'), { surum: s2, gerekce: '' })).statusCode, 400);
    const gg = await istek('kalite', 'POST', yol(id, 'geri-gonder'), { surum: s2, gerekce: 'Deneme: ISO belgesi eksik' });
    assert.equal(gg.statusCode, 200, gg.body);
    assert.deepEqual(await haberler('degerlendirme-geri-gonderildi', id), [{ kullanici_adi: 'tdo-satin-alma', metin: 'Deneme Şartlı · Neden: Deneme: ISO belgesi eksik', yol: '/kalite-merkezi/tedarikciler' }]);
    const a = await ayrinti(firma);
    assert.deepEqual([a.durum, a.degerlendirme?.asama, a.degerlendirme?.aciklama], ['aday', 'geri_gonderildi', 'Deneme: ISO belgesi eksik']);
    const s3 = (gg.json() as { surum: number }).surum;
    const yeniden = await istek('satin_alma', 'POST', yol(id, 'gonder'), { surum: s3 });
    assert.equal(yeniden.statusCode, 200, yeniden.body);
    assert.equal((await istek('kalite', 'POST', yol(id, 'onayla'), { surum: (yeniden.json() as { surum: number }).surum })).statusCode, 200);
    const son = await ayrinti(firma);
    assert.equal(son.durum, 'sartli_onayli');
    const liste = (await istek('kalite', 'GET', '/kalite-merkezi/tedarikci-degerlendirmeleri')).json() as TdListeCevabi;
    assert.equal(liste.firmalar.find((f) => f.id === firma)?.durum, 'sartli_onayli');
  });

  test('eş zamanlı iki Kalite kararı (onay ve geri gönderme): biri 200, öteki 409; durum geçmişinde gönderme ve tek karar satırı', async () => {
    const firma = await firmaAc('Deneme Eşzamanlı');
    const { id, surum } = await doldur(firma, cevaplar());
    const g = await istek('satin_alma', 'POST', yol(id, 'gonder'), { surum });
    assert.equal(g.statusCode, 200, g.body);
    const s = (g.json() as { surum: number }).surum;
    const [a, b] = await Promise.all([
      istek('kalite', 'POST', yol(id, 'onayla'), { surum: s }),
      istek('kalite_2', 'POST', yol(id, 'geri-gonder'), { surum: s, gerekce: 'Deneme eşzamanlı' }),
    ]);
    assert.deepEqual([a.statusCode, b.statusCode].sort(), [200, 409]);
    const gecmis = (await ayrinti(firma)).durumGecmisi;
    assert.equal(gecmis.length, 2);
    assert.equal(gecmis[1]?.durum, 'onay_bekliyor');
  });
});
