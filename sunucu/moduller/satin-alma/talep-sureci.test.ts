import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc, testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { AYAR_TANIMLARI } from '#paylasilan/ayarlar.ts';
import type { Talebim, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { ILETILER } from './kurallar.ts';
import { uclar } from './uclar.ts';

const PAROLA = 'dogru-parola-1';
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const RFQ_GOCU = '_satin_alma_rfq_no.sql';

describe('4414 (B1) T13: talebe RFQ numarası sütunu ekleyen göç (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let goc = '';
  before(async () => {
    ortam = await testSemasiAc('sarfqno');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-sarfqno-'));
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith(RFQ_GOCU)) ?? '';
    assert.ok(goc, 'RFQ numarası göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  });
  after(async () => {
    await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('eski talep numarasız kalır; geçerli numara yazılır; aynı numara ikinci talepte, boş ve kırpılmamış numara reddedilir', async () => {
    const o = ortam!;
    const talep = (db: { sorgu: (s: string, p: unknown[]) => Promise<unknown> }, id: string, kisi: number) =>
      db.sorgu("INSERT INTO satin_alma_talep (id, no, baslik, talep_eden_kisi_id, acan_kisi_id) VALUES ($1, $2, 'Deneme talep', $3, $3)", [id, `ORN-ST-${id.slice(0, 8)}`, kisi]);
    const eski = randomUUID();
    const kisi = await o.vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'deneme-yonetici', parola: PAROLA });
      await talep(db, eski, k);
      return k;
    });
    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(o.ayar, klasor, { sema: o.sema }), [goc]);
    assert.equal((await o.vt.tek<{ rfq_no: string | null }>('SELECT rfq_no FROM satin_alma_talep WHERE id = $1', [eski]))?.rfq_no, null);

    const a = randomUUID();
    const b = randomUUID();
    await o.vt.tx(async (db) => { await talep(db, a, kisi); await talep(db, b, kisi); });
    await o.vt.tx((db) => db.sorgu("UPDATE satin_alma_talep SET rfq_no = 'RFQ-ORN-001' WHERE id = $1", [a]));
    assert.equal((await o.vt.tek<{ rfq_no: string }>('SELECT rfq_no FROM satin_alma_talep WHERE id = $1', [a]))?.rfq_no, 'RFQ-ORN-001');
    const kisit = async (deger: string, ad: string) => {
      await assert.rejects(o.vt.tx((db) => db.sorgu('UPDATE satin_alma_talep SET rfq_no = $2 WHERE id = $1', [b, deger])),
        (h: { constraint?: string }) => h.constraint === ad);
    };
    await kisit('RFQ-ORN-001', 'satin_alma_talep_rfq_no_tekil');
    await kisit('', 'satin_alma_talep_rfq_no_bicim');
    await kisit(' RFQ-ORN-002', 'satin_alma_talep_rfq_no_bicim');
    await kisit('R'.repeat(41), 'satin_alma_talep_rfq_no_bicim');
  });

  test('ayar: RFQ numarası kalıbı numara türünde, satın alma modülünde ve yıllık sayaçla gelir', () => {
    const t = AYAR_TANIMLARI['satin-alma.rfq-no'];
    assert.equal(t?.tur, 'numara');
    assert.equal(t?.modul, 'satin-alma');
    assert.equal(t?.varsayilan, 'RFQ-{YYYY}-{SAYAC:3}');
  });
});

describe('4414 (C1) T14: GET /satin-alma-taleplerim/:id/surec iskeleti (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', talep: '', operator: '' };
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const al = (cerez: string, id: string) => app.inject({ method: 'GET', url: `/api/satin-alma-taleplerim/${id}/surec`, headers: cerez ? { cookie: cerez } : {} });
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await ortam!.vt.tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    await ortam!.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
    });
    return giris(kullaniciAdi);
  }
  let talepId = '';

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('sa_talep_sureci');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c.yonetici = await giris('yonetici');
    c.talep = await rolluKisi('cam', 'cam');
    c.operator = await rolluKisi('operator', 'operator');
    const r = await app.inject({ method: 'POST', url: '/api/satin-alma-talepleri/hizli-ac', headers: { cookie: c.talep, 'istek-kimligi': randomUUID() },
      payload: { id: randomUUID(), aciklama: 'Deneme not', kalemler: [{ ad: 'Deneme eldiven', birim: 'çift', miktar: '2' }] } });
    assert.equal(r.statusCode, 200, r.body);
    talepId = (r.json() as Talebim).id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('uç tanımı: var olan talep-ac işlemi, yeni işlem yok', () => {
    assert.equal(uclar.find((x) => x.yol === '/satin-alma-taleplerim/:id/surec')?.yetki, 'satin-alma.talep-ac');
  });

  test('izinli: talep eden süreci alır, satın alma bölümleri kapalı; yönetici satın alma ve fiyat bayrağıyla alır', async () => {
    const r = await al(c.talep, talepId);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json() as TalepSureci, { talepId, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] });
    const y = await al(c.yonetici, talepId);
    assert.equal(y.statusCode, 200, y.body);
    assert.deepEqual([(y.json() as TalepSureci).satinAlmaGorur, (y.json() as TalepSureci).fiyatGorur], [true, true]);
  });

  test('yasak: işlemi olmayan 403, kimliksiz 401, olmayan talep 404', async () => {
    assert.equal((await al(c.operator, talepId)).statusCode, 403);
    assert.equal((await al('', talepId)).statusCode, 401);
    const yok = await al(c.talep, randomUUID());
    assert.equal(yok.statusCode, 404, yok.body);
    assert.equal((yok.json() as { mesaj: string }).mesaj, ILETILER.talepYok);
  });
});
