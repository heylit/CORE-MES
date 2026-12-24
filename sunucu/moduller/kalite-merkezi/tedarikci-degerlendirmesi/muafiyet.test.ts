import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { TdAyrintiCevabi, TdCevap } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { TD_SORULAR } from '#paylasilan/tedarikci-degerlendirme-sorulari.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4513 D4: muafiyet (satın alma önerir, Kalite karar verir, öneren karar veremez), askıya alma, listeden çıkarma, yeniden açma (yönetici).
// Hepsi gerekçeli ve geçmişe girer; silme yok.
describe('Tedarikçi muafiyeti ve elle durum (gerçek PostgreSQL, gerçek giriş)', () => {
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
  const yol = (id: number, eylem: string) => `/kalite-merkezi/tedarikci-degerlendirmeleri/${String(id)}/${eylem}`;

  const firmaYolu = (firma: number, eylem: string) => `/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firma)}/${eylem}`;
  let sayac = 0;
  async function kanitYukle(firma: number, kim = 'satin_alma'): Promise<string> {
    sayac += 1;
    const icerik = Buffer.from(`%PDF-1.4\n% Deneme muafiyet kaniti ${String(sayac)}\n%%EOF\n`);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    assert.equal((await istek(kim, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') })).statusCode, 200);
    const b = await istek(kim, 'POST', firmaYolu(firma, 'muafiyet-belgeleri'), { ozet, ad: 'ORN-EYDEP.pdf' });
    assert.equal(b.statusCode, 200, b.body);
    return ozet;
  }
  const karar = (id: number) => `/kalite-merkezi/tedarikci-degerlendirmeleri/muafiyetler/${String(id)}/karar`;

  const haberler = (tur: string, id: number) => vt().sorgu<{ kullanici_adi: string; metin: string; yol: string }>(
    `SELECT k.kullanici_adi, b.metin, b.yol FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id
     WHERE b.tur = $1 AND b.tekil_anahtar LIKE '%' || $2 ORDER BY b.id`, [`kalite-merkezi.${tur}`, `:${String(id)}`]);

  before(async () => {
    ortam = await testVeritabaniKur('km_td_muaf');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'tdm-yon', parola: PAROLA }));
    for (const rol of ['satin_alma', 'kalite']) cerez[rol] = await girisYap(`tdm-${rol.replace('_', '-')}`, rol);
    cerez.yonetici = await girisYap('tdm-yonetici', null);
  });
  after(async () => {
    await app?.close();
    await ortam?.kaldir();
  });

  test('muafiyet kanıtsız ya da EYDEP bitişsiz 400; kanıtlı öneri, ikinci öneri 409; öneren karar veremez 403; Kalite onayı Onaylı + tür', async () => {
    const firma = await firmaAc('Deneme Muaf EYDEP');
    const sahte = createHash('sha256').update('yuklenmedi').digest('hex');
    assert.equal((await istek('satin_alma', 'POST', firmaYolu(firma, 'muafiyet'), { tur: 'eydep', kanitOzeti: sahte, bitis: '2099-06-30' })).statusCode, 400);
    const kanit = await kanitYukle(firma);
    assert.equal((await istek('satin_alma', 'POST', firmaYolu(firma, 'muafiyet'), { tur: 'eydep', kanitOzeti: kanit, bitis: null })).statusCode, 400);
    assert.equal((await istek('satin_alma', 'POST', firmaYolu(firma, 'muafiyet'), { tur: 'kurum', kanitOzeti: kanit, bitis: '2099-06-30' })).statusCode, 400);
    const o = await istek('satin_alma', 'POST', firmaYolu(firma, 'muafiyet'), { tur: 'eydep', kanitOzeti: kanit, bitis: '2099-06-30' });
    assert.equal(o.statusCode, 200, o.body);
    const { id, surum } = o.json() as { id: number; surum: number };
    assert.equal((await istek('satin_alma', 'POST', firmaYolu(firma, 'muafiyet'), { tur: 'kurum', kanitOzeti: kanit, bitis: null })).statusCode, 409);
    assert.equal((await istek('satin_alma', 'POST', karar(id), { surum, karar: 'onayla' })).statusCode, 403);
    // Öneren yönetici olsa da karar veremez (dört göz rolden bağımsız).
    const yf = await firmaAc('Deneme Muaf Yonetici');
    const yk = await kanitYukle(yf, 'yonetici');
    const yo = (await istek('yonetici', 'POST', firmaYolu(yf, 'muafiyet'), { tur: 'kurum', kanitOzeti: yk, bitis: null })).json() as { id: number; surum: number };
    assert.equal((await istek('yonetici', 'POST', karar(yo.id), { surum: yo.surum, karar: 'onayla' })).statusCode, 403);
    assert.equal((await istek('kalite', 'POST', karar(id), { surum: surum + 5, karar: 'onayla' })).statusCode, 409);
    const k = await istek('kalite', 'POST', karar(id), { surum, karar: 'onayla' });
    assert.equal(k.statusCode, 200, k.body);
    assert.deepEqual(await haberler('muafiyet-onaylandi', id), [{ kullanici_adi: 'tdm-satin-alma', metin: 'Deneme Muaf EYDEP', yol: '/kalite-merkezi/tedarikciler' }]);
    assert.deepEqual(await haberler('muafiyet-onaylandi', yo.id), [], '403 haber bırakmaz');
    assert.equal((await istek('kalite', 'POST', karar(id), { surum: surum + 1, karar: 'reddet' })).statusCode, 409);
    const a = await ayrinti(firma);
    assert.equal(a.durum, 'onayli');
    assert.equal(a.muafiyetTuru, 'eydep');
    assert.equal(a.sonrakiDegerlendirme, '2099-06-30');
    assert.equal(a.muafiyetler[0]?.asama, 'onaylandi');
    assert.equal(a.muafiyetler[0]?.kanit.ad, 'ORN-EYDEP.pdf');
    assert.equal(a.durumGecmisi[0]?.durum, 'onayli');
    const indir = await istek('kalite', 'GET', `${firmaYolu(firma, 'muafiyet-belgeleri')}/${kanit}`);
    assert.equal(indir.statusCode, 200);
  });

  test('Risk D4-1: firma başına tek açık öneriyi veritabanı da tutar (durum satırı olmayan firmada uygulama kilidi yok)', async () => {
    const firma = await firmaAc('Deneme Muaf Tek Acik');
    const ekle = () => vt().sorgu("INSERT INTO kalite_merkezi_td_muafiyet (firma_id, tur, kanit_kimligi, oneren_id) VALUES ($1, 'kurum', 'deneme', $2)", [firma, yonId]);
    await ekle();
    await assert.rejects(ekle(), /kalite_merkezi_td_muafiyet_tek_acik/);
    await vt().sorgu("UPDATE kalite_merkezi_td_muafiyet SET asama = 'reddedildi', karar_veren_id = (SELECT min(id) FROM kisi WHERE id <> $2), karar = now() WHERE firma_id = $1", [firma, yonId]);
    await assert.rejects(ekle().then(() => ekle()), /kalite_merkezi_td_muafiyet_tek_acik/);
  });

  test('reddedilen muafiyet durumu değiştirmez; kurum muafiyeti onayında sonraki değerlendirme yok', async () => {
    const firma = await firmaAc('Deneme Muaf Kurum');
    const kanit = await kanitYukle(firma);
    const r = (await istek('satin_alma', 'POST', firmaYolu(firma, 'muafiyet'), { tur: 'kurum', kanitOzeti: kanit, bitis: null })).json() as { id: number; surum: number };
    assert.equal((await istek('kalite', 'POST', karar(r.id), { surum: r.surum, karar: 'reddet' })).statusCode, 200);
    assert.deepEqual(await haberler('muafiyet-reddedildi', r.id), [{ kullanici_adi: 'tdm-satin-alma', metin: 'Deneme Muaf Kurum', yol: '/kalite-merkezi/tedarikciler' }]);
    assert.equal((await ayrinti(firma)).durum, null);
    const o = (await istek('satin_alma', 'POST', firmaYolu(firma, 'muafiyet'), { tur: 'kurum', kanitOzeti: kanit, bitis: null })).json() as { id: number; surum: number };
    assert.equal((await istek('kalite', 'POST', karar(o.id), { surum: o.surum, karar: 'onayla' })).statusCode, 200);
    const a = await ayrinti(firma);
    assert.equal(a.durum, 'onayli');
    assert.equal(a.muafiyetTuru, 'kurum');
    assert.equal(a.sonrakiDegerlendirme, null);
    assert.deepEqual(a.muafiyetler.map((m) => m.asama), ['onaylandi', 'reddedildi']);
  });

  test('askıya alma ve listeden çıkarma gerekçesiz 400, satın almaya 403; listeden çıkarılanı Kalite açamaz 403, yönetici açar: Aday + yeni ilk kayıt', async () => {
    const firma = await firmaAc('Deneme Askı');
    assert.equal((await istek('kalite', 'POST', firmaYolu(firma, 'askiya-al'), { surum: null, gerekce: ' ' })).statusCode, 400);
    assert.equal((await istek('satin_alma', 'POST', firmaYolu(firma, 'askiya-al'), { surum: null, gerekce: 'Deneme' })).statusCode, 403);
    assert.equal((await istek('kalite', 'POST', firmaYolu(firma, 'yeniden-ac'), { surum: null, gerekce: 'Deneme' })).statusCode, 403);
    const s1 = await istek('kalite', 'POST', firmaYolu(firma, 'askiya-al'), { surum: null, gerekce: 'Deneme teslim sorunu' });
    assert.equal(s1.statusCode, 200, s1.body);
    const { surum } = s1.json() as { surum: number };
    assert.equal((await istek('kalite', 'POST', firmaYolu(firma, 'askiya-al'), { surum, gerekce: 'Yine' })).statusCode, 409);
    assert.equal((await istek('kalite', 'POST', firmaYolu(firma, 'listeden-cikar'), { surum: null, gerekce: 'Eski sürüm' })).statusCode, 409);
    assert.equal((await istek('kalite', 'POST', firmaYolu(firma, 'listeden-cikar'), { surum: surum + 3, gerekce: 'Eski sürüm' })).statusCode, 409);
    assert.equal((await istek('kalite', 'POST', firmaYolu(firma, 'yeniden-ac'), { surum, gerekce: 'Deneme' })).statusCode, 403);
    const s2 = await istek('kalite', 'POST', firmaYolu(firma, 'listeden-cikar'), { surum, gerekce: 'Deneme kalıcı ret' });
    assert.equal(s2.statusCode, 200, s2.body);
    const s2s = (s2.json() as { surum: number }).surum;
    assert.equal((await istek('satin_alma', 'POST', firmaYolu(firma, 'ac'))).statusCode, 409);
    const kanit = await kanitYukle(firma);
    assert.equal((await istek('satin_alma', 'POST', firmaYolu(firma, 'muafiyet'), { tur: 'kurum', kanitOzeti: kanit, bitis: null })).statusCode, 409);
    assert.equal((await istek('kalite', 'POST', firmaYolu(firma, 'yeniden-ac'), { surum: s2s, gerekce: 'Deneme' })).statusCode, 403);
    const y = await istek('yonetici', 'POST', firmaYolu(firma, 'yeniden-ac'), { surum: s2s, gerekce: 'Deneme düzeltildi' });
    assert.equal(y.statusCode, 200, y.body);
    const a = await ayrinti(firma);
    assert.equal(a.durum, 'aday');
    assert.equal(a.degerlendirme?.tur, 'ilk');
    assert.equal(a.degerlendirme?.asama, 'taslak');
    assert.deepEqual(a.durumGecmisi.map((g) => [g.oncekiDurum, g.durum]), [['listeden_cikarildi', 'aday'], ['askida', 'listeden_cikarildi'], [null, 'askida']]);
    assert.equal(a.durumGecmisi[2]?.gerekce, 'Deneme teslim sorunu');
  });

  test('yanlış onay askıya alınır; onaylanan kayıt silinmez, yeni değerlendirme "yeniden" olarak açılır', async () => {
    const firma = await firmaAc('Deneme Yanlis Onay');
    const { id, surum } = await doldur(firma, cevaplar());
    const g = await istek('satin_alma', 'POST', yol(id, 'gonder'), { surum });
    assert.equal(g.statusCode, 200, g.body);
    assert.equal((await istek('kalite', 'POST', yol(id, 'onayla'), { surum: (g.json() as { surum: number }).surum })).statusCode, 200);
    const once = await ayrinti(firma);
    assert.equal(once.durum, 'onayli');
    assert.equal((await istek('kalite', 'POST', firmaYolu(firma, 'askiya-al'), { surum: once.durumSurumu, gerekce: 'Deneme yanlış onay' })).statusCode, 200);
    const yeni = await istek('satin_alma', 'POST', firmaYolu(firma, 'ac'));
    assert.equal(yeni.statusCode, 200, yeni.body);
    const a = await ayrinti(firma);
    assert.equal(a.durum, 'askida');
    assert.equal(a.degerlendirme?.tur, 'yeniden');
    assert.deepEqual(a.gecmis.map((d) => d.asama), ['taslak', 'onaylandi']);
    // Risk D3-1: onaya gönderme ve geri gönderme Askıda'yı açmaz; sipariş engeli yalnız Kalite onayıyla kalkar.
    const y = (yeni.json() as { id: number; surum: number });
    const c = await istek('satin_alma', 'POST', `/kalite-merkezi/tedarikci-degerlendirmeleri/${String(y.id)}/cevaplar`, { surum: y.surum, cevaplar: cevaplar() });
    const g2 = await istek('satin_alma', 'POST', yol(y.id, 'gonder'), { surum: (c.json() as { surum: number }).surum });
    assert.equal(g2.statusCode, 200, g2.body);
    assert.equal((await ayrinti(firma)).durum, 'askida');
    const r = await istek('kalite', 'POST', yol(y.id, 'geri-gonder'), { surum: (g2.json() as { surum: number }).surum, gerekce: 'Deneme eksik' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((await ayrinti(firma)).durum, 'askida');
  });
});
