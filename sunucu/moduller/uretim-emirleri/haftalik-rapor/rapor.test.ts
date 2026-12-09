import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { HaftalikRaporCevabi } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { haftalikRapor } from './rapor.ts';

// 4318: haftalık rapor ucu. Yetki yönetici ya da planlama; hafta adresle, verilmezse geçen hafta. Veriler uydurmadır.
describe('haftalık rapor (4318, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const rol = new Map<string, number>();
  let sayac = 0;
  const PAROLA = 'dogru-parola-1';
  const vt = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function kisi(rolKodu: string, ...ekIslemler: string[]): Promise<string> {
    const ad = `hr-${String((sayac += 1))}`;
    const rolId = rol.get(rolKodu) ?? 0;
    for (const i of ekIslemler) await vt().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [rolId, i]);
    await vt().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rolId);
      await rolAl(db, yoneticiId, yeni, rol.get('yonetici') ?? 0);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  const oku = (cerez: string, sorgu = '') => app.inject({ method: 'GET', url: `/api/uretim-emirleri/haftalik-rapor${sorgu}`, headers: { cookie: cerez } });

  before(async () => {
    ortam = await testVeritabaniKur('haftalik_rapor');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const r of await ortam.vt.sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')) rol.set(r.kod, r.id);
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('uç yetkisi: Arkon yöneticisi ve planlama okur, ikisi de olmayan 403', async () => {
    assert.equal((await oku(await kisi('depo', 'arkon.yonetici'), '?hafta=2026-W49')).statusCode, 200);
    assert.equal((await oku(await kisi('kalite', 'uretim-emirleri.plana-al'), '?hafta=2026-W49')).statusCode, 200);
    assert.equal((await oku(await kisi('operator'), '?hafta=2026-W49')).statusCode, 403);
  });

  test('hafta: adresteki hafta aralığı döner; yılda olmayan hafta 400, bozuk biçim 400', async () => {
    const cerez = await kisi('depo', 'arkon.yonetici');
    const r = await oku(cerez, '?hafta=2026-W49');
    const g = r.json<HaftalikRaporCevabi>();
    assert.deepEqual([g.hafta, g.baslangic, g.bitis, g.onceki], ['2026-W49', '2026-11-30', '2026-12-06', '2026-W48']);
    assert.deepEqual([g.ozet.tamamlanan, g.ozet.zamaninda, g.tamamlananlar.length], [0, null, 0], 'boş hafta sıfır değil null oran');
    assert.equal((await oku(cerez, '?hafta=2027-W53')).statusCode, 400);
    assert.equal((await oku(cerez, '?hafta=2026-49')).statusCode, 400);
  });

  test('hafta verilmezse geçen hafta; sonraki hafta geçen haftadan ileri gitmez (an dışarıdan)', async () => {
    const an = new Date(tesisGunBasi('2026-12-09') + 10 * 3_600_000);
    const g = await vt().vt.tx((db) => haftalikRapor(db, {}, an));
    assert.deepEqual([g.hafta, g.sonraki], ['2026-W49', null]);
    const h = await vt().vt.tx((db) => haftalikRapor(db, { hafta: '2026-W48' }, an));
    assert.equal(h.sonraki, '2026-W49');
  });
});
