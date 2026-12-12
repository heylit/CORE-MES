import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { etkinVekaletler, etkinVekiller, kisilerinIslemleri, vekaletVerenleri, kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../disari.ts';
import { kendiIslemleri } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
const ONAYLA = 'satin-alma.onayla';
const SAYFA = 'sayfa.satin-alma';
// Yetki çözümü sabit günle sınanır (kullaniciYukle'ye bugun verilir); HTTP testleri gerçek güne bağlı olmasın diye geniş aralık kullanır.
const ARALIK = ['2030-01-10', '2030-01-20'] as const;

describe('onay vekaleti: yetki çözümü (KIS-V1..V3, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sayac = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const rolId = async (kod: string): Promise<number> => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
  async function kisi(rolKodu: string): Promise<{ id: number; cerez: string }> {
    const kullaniciAdi = `y${(sayac += 1)}-${rolKodu.replaceAll('_', '-')}`;
    const yRol = await rolId('yonetici');
    const hedef = await rolId(rolKodu);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (yoneticiId === 0) yoneticiId = yeni;
      if (hedef !== yRol) { await rolAta(db, yoneticiId, yeni, hedef); await rolAl(db, yoneticiId, yeni, yRol); }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' };
  }
  const yaz = (veren: number, vekil: number, baslangic: string = ARALIK[0], bitis: string = ARALIK[1]): Promise<number> =>
    vt().tek<{ id: number }>(
      `INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id)
       VALUES ($1, $2, 'satin-alma.onayla', $3, $4, $1) RETURNING id`, [veren, vekil, baslangic, bitis]).then((r) => r!.id);
  const islemler = async (kisiId: number, bugun: string): Promise<string[]> =>
    (await vt().tx((db) => kullaniciYukle(db, kisiId, null, bugun)))?.islemler ?? [];
  const kisitla = (kisiId: number, islem: string): Promise<unknown> =>
    vt().sorgu('INSERT INTO kisi_islem_kisiti (kisi_id, islem, alan_id) VALUES ($1, $2, $3)', [kisiId, islem, yoneticiId]);

  before(async () => {
    ortam = await testVeritabaniKur('vekalet_yetki');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    await kisi('yonetici');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('KIS-V1 sızıntı: vekile yalnız onay ve satın alma sayfası geçer; verenin öteki işlemleri geçmez', async () => {
    const veren = await kisi('satin_alma_muduru');
    const vekil = await kisi('kalite');
    await yaz(veren.id, vekil.id);
    const k = await vt().tx((db) => kullaniciYukle(db, vekil.id, null, '2030-01-15'));
    assert.ok(k);
    assert.ok(k.islemler.includes(ONAYLA) && k.islemler.includes(SAYFA));
    for (const i of ['satin-alma.ayar', 'satin-alma.yaz', 'satin-alma.fiyat-oku', 'satin-alma.oku', 'kisiler.oku']) assert.ok(!(k.islemler as readonly string[]).includes(i), i);
    assert.deepEqual([...(k.vekaletIslemleri ?? [])].sort(), [ONAYLA, SAYFA].sort());
    assert.ok(!kendiIslemleri(k).includes(ONAYLA), 'vekaletle gelen kendi işlemi sayılmaz (KIS-V2 zincir)');
    assert.ok(kendiIslemleri(k).includes('satin-alma.talep-ac'));
  });

  test('kendisinde olan işlem vekaletIslemleri\'ne girmez; vekaletsiz kişide alan yok', async () => {
    const veren = await kisi('mudur');
    const vekil = await kisi('planlama_proje');
    await yaz(veren.id, vekil.id);
    const k = await vt().tx((db) => kullaniciYukle(db, vekil.id, null, '2030-01-15'));
    assert.deepEqual(k?.vekaletIslemleri, [ONAYLA], 'planlama sayfa.satin-alma\'yı kendi rolünden taşır');
    const yok = await vt().tx((db) => kullaniciYukle(db, vekil.id, null, '2030-01-25'));
    assert.equal(yok?.vekaletIslemleri, undefined);
  });

  test('aralık ucu: başlangıçtan önceki gün yok, başlangıç ve bitiş günü var, bitişten sonraki gün yok', async () => {
    const veren = await kisi('mudur');
    const vekil = await kisi('kalite');
    await yaz(veren.id, vekil.id);
    assert.ok(!(await islemler(vekil.id, '2030-01-09')).includes(ONAYLA));
    assert.ok((await islemler(vekil.id, '2030-01-10')).includes(ONAYLA));
    assert.ok((await islemler(vekil.id, '2030-01-20')).includes(ONAYLA));
    assert.ok(!(await islemler(vekil.id, '2030-01-21')).includes(ONAYLA));
  });

  test('iptal edilmiş vekalet yetki vermez', async () => {
    const veren = await kisi('mudur');
    const vekil = await kisi('kalite');
    const id = await yaz(veren.id, vekil.id);
    await vt().sorgu('UPDATE kisi_vekaleti SET iptal_zamani = now(), iptal_eden_kisi_id = veren_kisi_id, surum = surum + 1 WHERE id = $1', [id]);
    assert.ok(!(await islemler(vekil.id, '2030-01-15')).includes(ONAYLA));
  });

  test('KIS-V2: veren pasif, veren rolü alındı ve verene kısıt; her hal vekaleti o istekten etkisiz kılar', async () => {
    const vekil = await kisi('kalite');
    const pasif = await kisi('mudur');
    await yaz(pasif.id, vekil.id, '2030-01-10', '2030-01-11');
    assert.ok((await islemler(vekil.id, '2030-01-10')).includes(ONAYLA), 'ön koşul');
    await vt().sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [pasif.id]);
    assert.ok(!(await islemler(vekil.id, '2030-01-10')).includes(ONAYLA), 'veren pasif');

    const rolsuz = await kisi('mudur');
    await yaz(rolsuz.id, vekil.id, '2030-01-12', '2030-01-13');
    assert.ok((await islemler(vekil.id, '2030-01-12')).includes(ONAYLA), 'ön koşul');
    await vt().tx(async (db) => { await rolAta(db, yoneticiId, rolsuz.id, await rolId('kalite')); await rolAl(db, yoneticiId, rolsuz.id, await rolId('mudur')); });
    assert.ok(!(await islemler(vekil.id, '2030-01-12')).includes(ONAYLA), 'veren rolü alındı');

    const kisitli = await kisi('mudur');
    await yaz(kisitli.id, vekil.id, '2030-01-14', '2030-01-15');
    assert.ok((await islemler(vekil.id, '2030-01-14')).includes(ONAYLA), 'ön koşul');
    await kisitla(kisitli.id, ONAYLA);
    assert.ok(!(await islemler(vekil.id, '2030-01-14')).includes(ONAYLA), 'verene kısıt');
  });

  test('KIS-V2 zincir: yalnız vekaletle onay taşıyan, aldığı yetkiyi başkasına veremez (403)', async () => {
    const veren = await kisi('mudur');
    const vekil = await kisi('kalite');
    const ucuncu = await kisi('kalite');
    // Bugünden bağımsız: aralık her olası test gününü kapsar.
    await yaz(veren.id, vekil.id, '2020-01-01', '2099-12-31');
    const r = await app.inject({
      method: 'POST', url: '/api/kisiler/vekaletler/ekle', headers: { cookie: vekil.cerez },
      payload: { verenKisiId: vekil.id, vekilKisiId: ucuncu.id, baslangic: '2030-01-01', bitis: '2030-01-10' },
    });
    assert.equal(r.statusCode, 403, r.body);
    // Vekil, vekaletle gelen onayla'ya rağmen başka modülün ve satın alma ayarının ucuna giremez.
    assert.equal((await app.inject({ method: 'GET', url: '/api/kisiler', headers: { cookie: vekil.cerez } })).statusCode, 403);
  });

  test('KIS-V3: vekile kısıtlanmış işlem vekaletle geri gelmez', async () => {
    const veren = await kisi('mudur');
    const vekil = await kisi('kalite');
    await yaz(veren.id, vekil.id);
    await kisitla(vekil.id, ONAYLA);
    const i = await islemler(vekil.id, '2030-01-15');
    assert.ok(!i.includes(ONAYLA) && !i.includes(SAYFA));
  });

  test('oturum: istemci işlem listesi vekaleti taşır; kişi listesi (kisilerinIslemleri) vekaletsiz kalır (Risk k2)', async () => {
    const veren = await kisi('mudur');
    const vekil = await kisi('kalite');
    const gelecek = await kisi('kalite');
    await yaz(veren.id, vekil.id, '2020-01-01', '2099-12-31');
    await yaz(veren.id, gelecek.id, '2099-01-01', '2099-12-31');
    const oturum = async (cerez: string) =>
      ((await app.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: cerez } })).json() as { kullanici: { islemler: string[]; vekaletIslemleri?: string[] } }).kullanici;
    const v = await oturum(vekil.cerez);
    assert.ok(v.islemler.includes(ONAYLA) && v.islemler.includes(SAYFA));
    assert.deepEqual([...(v.vekaletIslemleri ?? [])].sort(), [ONAYLA, SAYFA].sort());
    const g = await oturum(gelecek.cerez);
    assert.ok(!g.islemler.includes(ONAYLA));
    assert.equal(g.vekaletIslemleri, undefined);
    const harita = await vt().tx((db) => kisilerinIslemleri(db));
    assert.ok(!(harita.get(vekil.id) ?? []).includes(ONAYLA));
  });

  test('dışarı: etkinVekaletler başlangıcı eski önce, etkinVekiller yalnız bugün etkin vekiller', async () => {
    const eski = await kisi('mudur');
    const yeni = await kisi('mudur');
    const vekil = await kisi('kalite');
    const baska = await kisi('kalite');
    const v2 = await yaz(yeni.id, vekil.id, '2030-01-12', '2030-01-20');
    const v1 = await yaz(eski.id, vekil.id, '2030-01-10', '2030-01-20');
    await yaz(eski.id, baska.id, '2030-01-16', '2030-01-20');
    const liste = await vt().tx((db) => etkinVekaletler(db, vekil.id, ONAYLA, '2030-01-15'));
    assert.deepEqual(liste.map((x) => [x.id, x.verenId]), [[v1, eski.id], [v2, yeni.id]]);
    const vekiller = await vt().tx((db) => etkinVekiller(db, ONAYLA, '2030-01-15'));
    assert.ok(vekiller.includes(vekil.id));
    assert.ok(!vekiller.includes(baska.id), 'henüz başlamadı');
    const verenler = await vt().tx((db) => vekaletVerenleri(db, [v1, v2, v1]));
    assert.deepEqual([...verenler.keys()].sort((a, b) => a - b), [v1, v2].sort((a, b) => a - b));
    assert.equal(verenler.get(v2)?.verenId, yeni.id);
    assert.equal((await vt().tx((db) => vekaletVerenleri(db, []))).size, 0);
  });
});
