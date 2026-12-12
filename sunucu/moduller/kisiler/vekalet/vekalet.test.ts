import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { VekaletlerCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../disari.ts';

const PAROLA = 'dogru-parola-1';

describe('onay vekaleti: GET /kisiler/vekaletler ve tablo kuralları (gerçek PostgreSQL)', () => {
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
    const v1 = await yaz(mudur.id, planlama.id, '2026-12-10', '2026-12-20');
    const v2 = await yaz(mudur2.id, satinalma.id, '2026-12-10', '2026-12-20');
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
});
