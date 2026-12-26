import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { CizimSeciciCevabi, Toplanti, ToplantiAcGovdesi, ToplantiCizimleriCevabi } from '#paylasilan/sozlesme/toplantilar.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4129-2 (TOP-22): toplantıya Çizim Merkezi'nden PDF ve 3B model bağlama. Dosyalar sentetiktir (imza + rastgele bayt), ad ORN-.
const PAROLA = 'dogru-parola-1';
const GUN_MS = 86_400_000;
const gun = (fark: number): string => tesisGunu(Date.now() + fark * GUN_MS);
const an = (g: string, saat: string): string => `${g}T${saat}:00+03:00`;
const pdf = (): Buffer => Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(2000)]);
const step = (): Buffer => Buffer.concat([Buffer.from('ISO-10303-21;\nHEADER;\n'), randomBytes(1500)]);
const png = (): Buffer => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(500)]);

interface Cevap<T> { durum: number; govde: T }
type Kisi = { id: number; cerez: string };

describe('toplantı çizimleri (4129-2, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let yonetici: Kisi, yazar: Kisi, yabanciYazar: Kisi, cizimsizYazar: Kisi, okuyanKatilimci: Kisi, cizimsizKatilimci: Kisi, yabanci: Kisi;

  async function istek<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: { cookie: cerez, ...(yontem === 'GET' ? {} : { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }) },
    });
    return { durum: c.statusCode, govde: (c.headers['content-type'] ?? '').includes('json') ? c.json() as T : (undefined as T) };
  }
  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const c = await istek<T>(cerez, yontem, url, payload);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  }
  async function kisiAc(ad: string, islemler: readonly string[] | null): Promise<Kisi> {
    const kullaniciAdi = `${ad}${randomBytes(3).toString('hex')}`;
    const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi, parola: PAROLA }));
    if (islemler !== null) {
      await ortam.vt.tx(async (db) => {
        const rol = `rol_${kullaniciAdi}`;
        await db.sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [rol]);
        for (const i of islemler) await db.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, $2 FROM rol WHERE kod = $1', [rol, i]);
        await db.sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = $2) WHERE kisi_id = $1', [id, rol]);
      });
    }
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    return { id, cerez: String(g.headers['set-cookie']).split(';')[0] ?? '' };
  }
  async function yukle(icerik: Buffer): Promise<string> {
    const ozet = createHash('sha256').update(icerik).digest('hex');
    const r = await istek(yonetici.cerez, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    assert.equal(r.durum, 200);
    return ozet;
  }
  type Belge = { id: number; surum: number; revizyonlar: { id: number; durum: string }[] };
  async function belge(ad: string, tur: string, icerik: Buffer, dosyaAdi: string, yayinla = true): Promise<{ belgeId: number; revizyonId: number }> {
    const b = await tamam<Belge>(yonetici.cerez, 'POST', '/cizimler', { ad, tur, ozet: await yukle(icerik), dosyaAdi });
    if (yayinla) await tamam<Belge>(yonetici.cerez, 'POST', `/cizimler/${String(b.id)}/revizyonlar/${String(b.revizyonlar[0]!.id)}/yayinla`, { surum: b.surum });
    return { belgeId: b.id, revizyonId: b.revizyonlar[0]!.id };
  }
  const toplanti = (sahip: Kisi, ek: Partial<ToplantiAcGovdesi> = {}): Promise<Toplanti> => tamam<Toplanti>(sahip.cerez, 'POST', '/toplantilar', {
    baslik: 'ORN-Teknik gözden geçirme', tur: 'uretim', baslangic: an(gun(1), '09:30'), bitis: an(gun(1), '10:15'), yer: null,
    konu: { tur: 'serbest' }, epostaGonder: false, gundem: ['ORN-Flanş toleransı', 'ORN-Delik derinliği'],
    katilimcilar: [okuyanKatilimci, cizimsizKatilimci].map((k) => ({ kisiId: k.id, zorunlu: true })), ...ek,
  });

  before(async () => {
    ortam = await testVeritabaniKur('toplantilar_cizim');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonetici = await kisiAc('yonetici', null);
    yazar = await kisiAc('yazar', ['sayfa.toplantilar', 'toplantilar.yaz', 'belge-merkezi.oku']);
    yabanciYazar = await kisiAc('ybyazar', ['sayfa.toplantilar', 'toplantilar.yaz', 'belge-merkezi.oku']);
    cizimsizYazar = await kisiAc('cizimsiz', ['sayfa.toplantilar', 'toplantilar.yaz']);
    okuyanKatilimci = await kisiAc('okuyan', ['belge-merkezi.oku']);
    cizimsizKatilimci = await kisiAc('katilimci', []);
    yabanci = await kisiAc('yabanci', ['belge-merkezi.oku']);
  });
  after(async () => { await app.close(); await ortam.kaldir(); });

  test('TOP-22: yayındaki PDF ve 3B model gündeme bağlanır; okuyan katılımcı görür, çizim işlemi olmayan 403 (uç Çizim Merkezi okuma işlemi ister), yabancı 403', async () => {
    const resim = await belge('ORN-PRC-1042 Flanş', 'teknik-resim', pdf(), 'orn.pdf');
    const model = await belge('ORN-PRC-1042 Model', '3b-model', step(), 'orn.step');
    const t = await toplanti(yazar);
    const yol = `/toplantilar/${String(t.id)}/cizimler`;
    await tamam(yazar.cerez, 'POST', yol, { ...resim, gundemSira: 1 });
    const l = await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', yol, { ...model, gundemSira: null });
    assert.deepEqual(l.cizimler.map((c) => [c.gundemSira, c.ad, c.dosyaTuru, c.ekleyen.id]), [[null, 'ORN-PRC-1042 Model', 'step', yazar.id], [1, 'ORN-PRC-1042 Flanş', 'pdf', yazar.id]]);
    assert.deepEqual(l.izinler, { ekle: true, kopyaYaz: false });

    const okuyan = await tamam<ToplantiCizimleriCevabi>(okuyanKatilimci.cerez, 'GET', yol);
    assert.equal(okuyan.durum, 'tamam');
    assert.equal(okuyan.cizimler.length, 2);
    assert.deepEqual(okuyan.izinler, { ekle: false, kopyaYaz: false });
    assert.equal((await istek(cizimsizKatilimci.cerez, 'GET', yol)).durum, 403);
    // Toplantı işlemi çizimi açmaz: toplantı yazarı da Çizim Merkezi okuma işlemi ister.
    assert.equal((await istek(cizimsizYazar.cerez, 'GET', `/toplantilar/${String((await toplanti(cizimsizYazar)).id)}/cizimler`)).durum, 403);
    assert.equal((await istek(yabanci.cerez, 'GET', yol)).durum, 403);
    // Okuyan dosyayı Çizim Merkezi'nin revizyon ucundan açar; çizim işlemi olmayan açamaz.
    const dosya = `/cizimler/${String(resim.belgeId)}/revizyonlar/${String(resim.revizyonId)}/dosya`;
    assert.equal((await istek(okuyanKatilimci.cerez, 'GET', dosya)).durum, 200);
    assert.equal((await istek(cizimsizKatilimci.cerez, 'GET', dosya)).durum, 403);
  });

  test('TOP-22: taslak, görülmeyen ve PDF/3B dışı çizim bağlanmaz; aynı madde ve revizyon ikinci kez bağlanmaz; gündemde olmayan madde reddedilir', async () => {
    const resim = await belge('ORN-PRC-2001 Mil', 'teknik-resim', pdf(), 'orn.pdf');
    const taslak = await belge('ORN-PRC-2001 Taslak', 'teknik-resim', pdf(), 'orn.pdf', false);
    const fotograf = await belge('ORN-Foto', 'fotograf', png(), 'orn.png');
    const t = await toplanti(yazar);
    const yol = `/toplantilar/${String(t.id)}/cizimler`;
    assert.equal((await istek(yazar.cerez, 'POST', yol, { ...taslak, gundemSira: null })).durum, 404);
    assert.equal((await istek(yazar.cerez, 'POST', yol, { belgeId: resim.belgeId, revizyonId: resim.revizyonId + 99999, gundemSira: null })).durum, 404);
    assert.equal((await istek(yazar.cerez, 'POST', yol, { ...fotograf, gundemSira: null })).durum, 400);
    assert.equal((await istek(yazar.cerez, 'POST', yol, { ...resim, gundemSira: 3 })).durum, 400);
    await tamam(yazar.cerez, 'POST', yol, { ...resim, gundemSira: 2 });
    assert.equal((await istek(yazar.cerez, 'POST', yol, { ...resim, gundemSira: 2 })).durum, 409);
    // Aynı çizim başka maddeye ya da Genel'e bağlanabilir.
    const l = await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', yol, { ...resim, gundemSira: null });
    assert.equal(l.cizimler.length, 2);
    // Çizim işlemi olmayan yazar bağlayamaz (403), okuyamadığı seçiciyi açamaz.
    const kendi = await toplanti(cizimsizYazar);
    assert.equal((await istek(cizimsizYazar.cerez, 'POST', `/toplantilar/${String(kendi.id)}/cizimler`, { ...resim, gundemSira: null })).durum, 403);
    assert.equal((await istek(cizimsizYazar.cerez, 'GET', `/toplantilar/${String(kendi.id)}/cizim-secici?ara=ORN`)).durum, 403);
  });

  test('TOP-22: kaldırma tutanak açıkken; kapanınca bağlama ve kaldırma 409; toplantıyı görmeyen yazar ve çizim okuyamayan yazar 403', async () => {
    const resim = await belge('ORN-PRC-3001 Kapak', 'teknik-resim', pdf(), 'orn.pdf');
    const t = await toplanti(yazar, { baslangic: an(gun(-1), '09:30'), bitis: an(gun(-1), '10:15') });
    const yol = `/toplantilar/${String(t.id)}/cizimler`;
    const l = await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', yol, { ...resim, gundemSira: null });
    const ilk = l.cizimler[0]!.id;
    assert.equal((await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', `${yol}/${String(ilk)}/kaldir`)).cizimler.length, 0);
    assert.equal((await istek(yazar.cerez, 'POST', `${yol}/${String(ilk)}/kaldir`)).durum, 404);
    const ikinci = (await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', yol, { ...resim, gundemSira: 1 })).cizimler[0]!.id;
    // Başka toplantının bağı bu toplantının adresiyle silinmez.
    const b = await toplanti(yazar);
    const bYol = `/toplantilar/${String(b.id)}/cizimler`;
    const bBag = (await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', bYol, { ...resim, gundemSira: null })).cizimler[0]!.id;
    assert.equal((await istek(yazar.cerez, 'POST', `${yol}/${String(bBag)}/kaldir`)).durum, 404);
    assert.deepEqual((await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'GET', bYol)).cizimler.map((c) => c.id), [bBag]);
    // Toplantıyı görmeyen yazar (çizim okuyabilse de) bağlayamaz, kaldıramaz, seçiciyi açamaz; çizim okuyamayan yazar da kaldıramaz.
    assert.equal((await istek(yabanciYazar.cerez, 'POST', yol, { ...resim, gundemSira: 2 })).durum, 403);
    assert.equal((await istek(yabanciYazar.cerez, 'POST', `${yol}/${String(ikinci)}/kaldir`)).durum, 403);
    assert.equal((await istek(yabanciYazar.cerez, 'GET', `/toplantilar/${String(t.id)}/cizim-secici?ara=ORN`)).durum, 403);
    assert.equal((await istek(cizimsizYazar.cerez, 'POST', `${yol}/${String(ikinci)}/kaldir`)).durum, 403);
    assert.deepEqual((await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'GET', yol)).cizimler.map((c) => c.id), [ikinci]);
    const g = await tamam<Toplanti>(yazar.cerez, 'GET', `/toplantilar/${String(t.id)}`);
    await tamam(yazar.cerez, 'POST', `/toplantilar/${String(t.id)}/yapildi`, { surum: g.surum });
    assert.equal((await istek(yazar.cerez, 'POST', `${yol}/${String(ikinci)}/kaldir`)).durum, 409);
    assert.equal((await istek(yazar.cerez, 'POST', yol, { ...resim, gundemSira: null })).durum, 409);
    const kapali = await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'GET', yol);
    assert.deepEqual([kapali.cizimler.length, kapali.izinler.ekle], [1, false]);
  });

  test('TOP-22: bağ konuşulan revizyonda kalır; yeni revizyon yayınlanınca "yeni revizyon" bildirilir', async () => {
    const resim = await belge('ORN-PRC-4001 Gövde', 'teknik-resim', pdf(), 'orn.pdf');
    const t = await toplanti(yazar);
    const yol = `/toplantilar/${String(t.id)}/cizimler`;
    const once = await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', yol, { ...resim, gundemSira: null });
    assert.equal(once.cizimler[0]!.yeniRevKodu, null);
    const b = await tamam<Belge>(yonetici.cerez, 'POST', `/cizimler/${String(resim.belgeId)}/revizyon-ekle`, { ozet: await yukle(pdf()), dosyaAdi: 'orn-b.pdf', surum: (await tamam<Belge>(yonetici.cerez, 'GET', `/cizimler/${String(resim.belgeId)}`)).surum });
    const yeniRev = b.revizyonlar.find((r) => r.durum === 'taslak')!;
    await tamam(yonetici.cerez, 'POST', `/cizimler/${String(resim.belgeId)}/revizyonlar/${String(yeniRev.id)}/yayinla`, { surum: b.surum });
    const l = await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'GET', yol);
    assert.equal(l.cizimler[0]!.revizyonId, resim.revizyonId);
    assert.notEqual(l.cizimler[0]!.yeniRevKodu, null);
  });

  test('TOP-22: seçici konu üretim emriyse emrin parçasının çizimlerini önerir; arama yalnız PDF ve 3B getirir; okuma işlemi olmayana 403', async () => {
    const t = await toplanti(yazar);
    await belge('ORN-SEC-9 Resim', 'teknik-resim', pdf(), 'orn.pdf');
    await belge('ORN-SEC-9 Foto', 'fotograf', png(), 'orn.png');
    const s = await tamam<CizimSeciciCevabi>(yazar.cerez, 'GET', `/toplantilar/${String(t.id)}/cizim-secici?ara=ORN-SEC-9`);
    assert.deepEqual(s.bulunanlar.map((c) => [c.ad, c.dosyaTuru]), [['ORN-SEC-9 Resim', 'pdf']]);
    assert.deepEqual(s.oneriler, []);
    assert.equal((await istek(cizimsizYazar.cerez, 'GET', `/toplantilar/${String(t.id)}/cizim-secici?ara=ORN`)).durum, 403);

    // Emrin parçası örnek malzemedir; emir ürün kartıyla açılır (kart gerçek bir rota revizyonu ister).
    const secilen = (await modulOrnekVerileriniKesfet()).filter((m) => m.modul === 'malzemeler' || m.modul === 'kisiler');
    assert.equal((await ornekVeriYukle(ortam.vt, secilen, { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
    const mil = (await ortam.vt.tx((db) => ornekMalzemeNo(db, 'mil')))!;
    const rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [mil, yonetici.id],
    ))!.id;
    const emirId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, durum, malzeme_no, kaynak_rota_revizyonu_id) VALUES ('ORN-SEC-P', 'ORN parça', 1, $1, 'planli', $2, $3) RETURNING id",
      [yonetici.id, mil, rev],
    ))!.id;
    const b = await tamam<{ belgeler: { id: number; ad: string }[] }>(
      yonetici.cerez, 'POST', `/cizimler/malzemeler/${String(mil)}/belge-ekle`, { ad: 'ORN-Mil resmi', tur: 'teknik-resim', ozet: await yukle(pdf()), dosyaAdi: 'mil.pdf' },
    );
    const mb = b.belgeler.find((x) => x.ad === 'ORN-Mil resmi')!; // Malzemeye eklenen belge doğrudan yayında gelir.
    const et = await toplanti(yazar, { konu: { tur: 'uretim-emri', id: emirId } });
    const es = await tamam<CizimSeciciCevabi>(yazar.cerez, 'GET', `/toplantilar/${String(et.id)}/cizim-secici?ara=ORN-YOK-X`);
    assert.deepEqual(es.oneriler.map((c) => [c.ad, c.belgeId, c.dosyaTuru]), [['ORN-Mil resmi', mb.id, 'pdf']]);
    assert.deepEqual(es.bulunanlar, []);
  });
});
