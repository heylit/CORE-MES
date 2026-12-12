import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Vekalet, VekaletlerCevabi, VekaletSecenekleriCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../disari.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { ILETILER } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
// Uç testlerinde aralık bugüne göreli kurulur: sonuç takvim yılından bağımsızdır; her aralık bugünden en az bir gün uzaktır (gece yarısı payı).
// saat-serbest: yalnız bugünün tesis günü okunur, assert gün farkına bağlıdır
const BUGUN = tesisGunu(Date.now());
const gun = (n: number): string => new Date(Date.parse(`${BUGUN}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('onay vekaleti: /kisiler/vekaletler uçları ve tablo kuralları (gerçek PostgreSQL)', () => {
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
    const kullaniciAdi = `v${(sayac += 1)}-${rolKodu.replaceAll('_', '-')}`;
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
  const yaz = (veren: number, vekil: number, baslangic: string, bitis: string): Promise<number> =>
    vt().tek<{ id: number }>(
      `INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id)
       VALUES ($1, $2, 'satin-alma.onayla', $3, $4, $1) RETURNING id`, [veren, vekil, baslangic, bitis]).then((r) => r!.id);
  const liste = async (cerez: string) => app.inject({ method: 'GET', url: '/api/kisiler/vekaletler', headers: { cookie: cerez } });
  const ekle = (cerez: string, verenKisiId: number, vekilKisiId: number, baslangic = gun(30), bitis = gun(39), aciklama = 'İzin') =>
    app.inject({ method: 'POST', url: '/api/kisiler/vekaletler/ekle', headers: { cookie: cerez }, payload: { verenKisiId, vekilKisiId, baslangic, bitis, aciklama } });
  const iptal = (cerez: string, id: number, surum: number, not = '') =>
    app.inject({ method: 'POST', url: `/api/kisiler/vekaletler/${id}/iptal`, headers: { cookie: cerez }, payload: { surum, not } });

  before(async () => {
    ortam = await testVeritabaniKur('vekalet');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    await kisi('yonetici');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('KIS-V4 liste: onayci yalnız verdiği ve aldığını, satın alma yöneticisi hepsini görür; yetkisiz 403', async () => {
    const mudur = await kisi('mudur');
    const mudur2 = await kisi('mudur');
    const planlama = await kisi('planlama_proje');
    const satinalma = await kisi('satin_alma');
    const v1 = await yaz(mudur.id, planlama.id, gun(400), gun(409));
    const v2 = await yaz(mudur2.id, satinalma.id, gun(400), gun(409));
    assert.equal((await liste(planlama.cerez)).statusCode, 403, 'onay ve ayar işlemi yok');
    const m = (await liste(mudur.cerez)).json() as VekaletlerCevabi;
    assert.deepEqual(m.vekaletler.map((v) => v.id), [v1]);
    assert.equal(m.yeniVerebilir, true);
    assert.equal(m.herkesAdina, false);
    assert.equal(m.vekaletler[0]?.iptalEdebilir, m.vekaletler[0]?.durum === 'etkin' || m.vekaletler[0]?.durum === 'planli');
    const s = (await liste(satinalma.cerez)).json() as VekaletlerCevabi;
    assert.ok(s.herkesAdina, 'satın alma rolü satin-alma.ayar taşır');
    assert.ok(s.vekaletler.some((v) => v.id === v1) && s.vekaletler.some((v) => v.id === v2));
  });

  test('göç: silinmez, iptal dışı güncelleme ve iki kez iptal reddedilir; kısıtlar adlı', async () => {
    const mudur = await kisi('mudur');
    const vekil = await kisi('planlama_proje');
    const id = await yaz(mudur.id, vekil.id, '2026-12-10', '2026-12-20');
    await assert.rejects(vt().sorgu('DELETE FROM kisi_vekaleti WHERE id = $1', [id]), /kisi_vekaleti_yalniz_iptal|silinmez/);
    await assert.rejects(vt().sorgu("UPDATE kisi_vekaleti SET bitis = '2026-12-30' WHERE id = $1", [id]), /yalnız iptal/);
    await assert.rejects(
      vt().sorgu("UPDATE kisi_vekaleti SET bitis = '2026-12-30', iptal_zamani = now(), iptal_eden_kisi_id = $2 WHERE id = $1", [id, mudur.id]),
      /yalnız iptal/, 'iptalle birlikte başka alan değişmez');
    await vt().sorgu('UPDATE kisi_vekaleti SET iptal_zamani = now(), iptal_eden_kisi_id = $2, surum = surum + 1 WHERE id = $1', [id, mudur.id]);
    await assert.rejects(vt().sorgu("UPDATE kisi_vekaleti SET iptal_notu = 'x' WHERE id = $1", [id]), /yalnız iptal/, 'iptal bir kez');
    await assert.rejects(yaz(mudur.id, mudur.id, '2026-12-10', '2026-12-20'), /kisi_vekaleti_kendine/);
    await assert.rejects(yaz(mudur.id, vekil.id, '2026-12-20', '2026-12-10'), /kisi_vekaleti_aralik/);
    await assert.rejects(
      vt().sorgu(`INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id)
                  VALUES ($1, $2, 'ayarlar.yaz', '2026-12-10', '2026-12-20', $1)`, [mudur.id, vekil.id]), /kisi_vekaleti_islem/);
  });

  test('KIS-V4 tanım: onaycı kendi adına 200, başkası adına 403; satın alma yöneticisi herkes adına; uygun olmayan veren ve vekil 400', async () => {
    const mudur = await kisi('mudur');
    const mudur2 = await kisi('mudur');
    const planlama = await kisi('planlama_proje');
    const operator = await kisi('operator');
    const satinalma = await kisi('satin_alma');
    const r = await ekle(mudur.cerez, mudur.id, planlama.id);
    assert.equal(r.statusCode, 200, r.body);
    const v = r.json() as Vekalet;
    assert.equal(v.veren.id, mudur.id);
    assert.equal(v.vekil.id, planlama.id);
    assert.equal(v.durum, 'planli');
    assert.match(v.tanimlayanAdi, /^Deneme v\d+-mudur$/, 'tanımlayan adı döner');
    const baska = await ekle(mudur.cerez, mudur2.id, planlama.id);
    assert.equal(baska.statusCode, 403);
    assert.match(baska.body, new RegExp(ILETILER.baskasiAdina));
    assert.equal((await ekle(planlama.cerez, planlama.id, mudur.id)).statusCode, 403, 'onay ve ayar işlemi yok: uç 403');
    const yon = await ekle(satinalma.cerez, mudur2.id, planlama.id);
    assert.equal(yon.statusCode, 200, yon.body);
    assert.equal((await vt().tek<{ t: number }>('SELECT tanimlayan_kisi_id AS t FROM kisi_vekaleti WHERE id = $1', [(yon.json() as Vekalet).id]))?.t, satinalma.id);
    const verenUygunsuz = await ekle(satinalma.cerez, planlama.id, mudur.id);
    assert.equal(verenUygunsuz.statusCode, 400, 'veren onay işlemini taşımıyor');
    assert.match(verenUygunsuz.body, new RegExp(ILETILER.verenUygunDegil));
    const vekilUygunsuz = await ekle(mudur.cerez, mudur.id, operator.id);
    assert.equal(vekilUygunsuz.statusCode, 400, 'vekil talep açamıyor');
    assert.match(vekilUygunsuz.body, new RegExp(ILETILER.vekilUygunDegil));
    await vt().sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [mudur2.id]);
    assert.equal((await ekle(mudur.cerez, mudur.id, mudur2.id)).statusCode, 400, 'pasif vekil');
    const sec = (await app.inject({ method: 'GET', url: '/api/kisiler/vekaletler/secenekler', headers: { cookie: mudur.cerez } })).json() as VekaletSecenekleriCevabi;
    assert.deepEqual(sec.verenler.map((x) => x.id), [mudur.id], 'onaycıya yalnız kendisi');
    assert.ok(sec.vekiller.some((x) => x.id === planlama.id) && !sec.vekiller.some((x) => x.id === operator.id) && !sec.vekiller.some((x) => x.id === mudur2.id));
    const secY = (await app.inject({ method: 'GET', url: '/api/kisiler/vekaletler/secenekler', headers: { cookie: satinalma.cerez } })).json() as VekaletSecenekleriCevabi;
    assert.ok(secY.verenler.some((x) => x.id === mudur.id) && !secY.verenler.some((x) => x.id === planlama.id), 'yöneticiye onay işlemi taşıyanlar');
  });

  test('KIS-V5: geçmiş başlangıç, ters aralık, kendine 400; eşzamanlı çakışan iki ekleme [200, 409]; iptalden sonra aynı aralık 200', async () => {
    const mudur = await kisi('mudur');
    const vekil = await kisi('planlama_proje');
    assert.equal((await ekle(mudur.cerez, mudur.id, vekil.id, gun(-1), gun(9))).statusCode, 400, 'geçmiş başlangıç');
    assert.equal((await ekle(mudur.cerez, mudur.id, vekil.id, gun(39), gun(30))).statusCode, 400, 'ters aralık');
    assert.equal((await ekle(mudur.cerez, mudur.id, mudur.id)).statusCode, 400);
    const ikisi = await Promise.all([ekle(mudur.cerez, mudur.id, vekil.id, gun(60), gun(69)), ekle(mudur.cerez, mudur.id, vekil.id, gun(64), gun(79))]);
    assert.deepEqual(ikisi.map((x) => x.statusCode).sort(), [200, 409]);
    assert.equal((await ekle(mudur.cerez, mudur.id, vekil.id, gun(80), gun(81))).statusCode, 200, 'kesişmeyen aralık kabul');
    const kazanan = (ikisi.find((x) => x.statusCode === 200)!.json() as Vekalet);
    assert.equal((await iptal(mudur.cerez, kazanan.id, kazanan.surum)).statusCode, 200);
    assert.equal((await ekle(mudur.cerez, mudur.id, vekil.id, kazanan.baslangic, kazanan.bitis)).statusCode, 200, 'iptal edilen çakışma sayılmaz');
  });

  test('KIS-V6 iptal: veren ve yönetici 200; vekil ve başka onaycı 403; iptal edilmiş, bitmiş ve eski sürüm 409; satır kalır', async () => {
    const mudur = await kisi('mudur');
    const mudur2 = await kisi('mudur');
    const vekil = await kisi('planlama_proje');
    const satinalma = await kisi('satin_alma');
    const v = (await ekle(mudur.cerez, mudur.id, vekil.id, gun(100), gun(109))).json() as Vekalet;
    assert.equal((await iptal(mudur2.cerez, v.id, v.surum)).statusCode, 403, 'başka onaycı');
    assert.equal((await iptal(vekil.cerez, v.id, v.surum)).statusCode, 403, 'vekilin onay ve ayar işlemi yok');
    assert.equal((await iptal(mudur.cerez, v.id, v.surum + 1)).statusCode, 409, 'eski sürüm');
    const r = await iptal(mudur.cerez, v.id, v.surum, 'Plan değişti');
    assert.equal(r.statusCode, 200, r.body);
    const ip = r.json() as Vekalet;
    assert.equal(ip.durum, 'iptal');
    assert.equal(ip.iptal?.not, 'Plan değişti');
    assert.equal(ip.iptalEdebilir, false);
    assert.equal((await iptal(mudur.cerez, v.id, ip.surum)).statusCode, 409, 'iki kez iptal');
    const y = (await ekle(mudur.cerez, mudur.id, vekil.id, gun(120), gun(129))).json() as Vekalet;
    assert.equal((await iptal(satinalma.cerez, y.id, y.surum)).statusCode, 200, 'yönetici');
    const eski = await yaz(mudur.id, vekil.id, '2020-01-01', '2020-01-05');
    assert.equal((await iptal(mudur.cerez, eski, 1)).statusCode, 409, 'bitmiş vekalet');
    assert.equal((await iptal(mudur.cerez, 999999, 1)).statusCode, 404);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM kisi_vekaleti WHERE id = ANY($1)', [[v.id, y.id, eski]]))?.n, 3, 'satırlar kalır');
  });
});
