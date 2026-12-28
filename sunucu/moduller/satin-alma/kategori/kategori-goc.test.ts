import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Talebim, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { kablola } from '../../../kablolama.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';

// Var olan kurulumda göç: eski talep numarasını ve kategorisini korur, yolda olan talep yalnız 2. onayı bekler, sayaçlar geriye dönmez.
// Veriler uydurmadır.
const GOC_KLASORU = fileURLToPath(new URL('../../../gocler/', import.meta.url));
const ILK_GOC = '20261228160000_satin_alma_kategori_kurallari.sql';
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;

describe('talep kategorisi ve planlama onayı göçü var olan veride (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let klasor = '';
  const cerez: Record<string, string> = {};
  const bekleyen = randomUUID();
  const onayli = randomUUID();

  const istek = (kim: string, yontem: 'GET' | 'POST', url: string, payload?: object): Promise<Cevap> => app.inject({
    method: yontem, url: `/api${url}`, payload, headers: yontem === 'POST' ? { cookie: cerez[kim]!, 'istek-kimligi': randomUUID() } : { cookie: cerez[kim]! },
  });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  const satir = async (id: string): Promise<Talebim> =>
    tamam<TaleplerimCevabi>(await istek('mudur', 'GET', '/satin-alma-taleplerim?sinir=500&kapsam=hepsi')).talepler.find((x) => x.id === id)!;

  before(async () => {
    kablola();
    ortam = await testSemasiAc('kategorigoc');
    klasor = await mkdtemp(join(tmpdir(), 'kategori-goc-'));
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    assert.ok(hepsi.includes(ILK_GOC), 'göç bulunamadı');
    const kopyala = async (uygun: (ad: string) => boolean) => { for (const ad of hepsi.filter(uygun)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad)); };
    await kopyala((ad) => ad < ILK_GOC);
    await gocleriUygula(ayar, klasor, { sema });

    const yonetici = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    for (const [kim, rolKodu] of [['mudur', 'satin_alma_muduru'], ['depo', 'depo']] as const) {
      await vt.tx(async (db) => {
        const rol = (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]))!;
        const id = await yoneticiOlustur(db, { ad: `Deneme ${kim}`, kullaniciAdi: kim, parola: PAROLA });
        const k = await rolAta(db, yonetici, id, rol.id);
        for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yonetici, id, r.id);
      });
    }
    for (const [id, no, durum] of [[bekleyen, 'ST-2026-007', 'talep_onayda'], [onayli, 'ST-2026-006', 'teklif_isteniyor']] as const) {
      await sahip.sorgu("INSERT INTO satin_alma_talep (id, no, baslik, talep_eden_kisi_id, acan_kisi_id, durum, kategori) VALUES ($1, $2, 'ORN eldiven', $3, $3, $4, 'ORN Eski kategori')",
        [id, no, yonetici, durum]);
      await sahip.sorgu("INSERT INTO satin_alma_talep_onayi (talep_id, tur, kisi_id) VALUES ($1, 'gonder', $2)", [id, yonetici]);
    }
    await sahip.sorgu("INSERT INTO satin_alma_talep_onayi (talep_id, tur, kisi_id) VALUES ($1, 'onay', $2)", [onayli, yonetici]);
    await sahip.sorgu("INSERT INTO ayar_numara_sayaci (anahtar, donem, firma_kodu, son_sira) VALUES ('satin-alma.talep-no', '2026', '', 7)");

    await kopyala((ad) => ad >= ILK_GOC);
    await gocleriUygula(ayar, klasor, { sema });
    app = await uygulamaKur({ vt, ayar, kimlik: kimlikCozucu(vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const kim of ['mudur', 'depo']) {
      const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: kim, parola: PAROLA } });
      assert.equal(r.statusCode, 200, r.body);
      cerez[kim] = String(r.headers['set-cookie']).split(';')[0] ?? '';
    }
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('eski talep numarasını ve kategorisini korur; onaylanmış talep onaylı kalır, 1. onayı "gerekmedi" görünür', async () => {
    const t = await satir(onayli);
    assert.deepEqual([t.no, t.kategori, t.durum, t.satinAlmaSorumlusu], ['ST-2026-006', 'ORN Eski kategori', 'teklif_isteniyor', null]);
    assert.deepEqual([t.onayAdimlari?.planlama.hal, t.onayAdimlari?.onay.hal], ['gerekmedi', 'verildi']);
  });

  test('göç anında onay bekleyen talep 1. onaya düşmez; 2. onaycı bugünkü gibi onaylar', async () => {
    const t = await satir(bekleyen);
    assert.deepEqual([t.no, t.onayAdimlari?.planlama.hal, t.onayAdimlari?.onay.hal], ['ST-2026-007', 'gerekmedi', 'bekliyor']);
    tamam(await istek('mudur', 'POST', `/satin-alma-talepleri/${bekleyen}/talep-onayi`, { sonuc: 'onay', notlar: '', surum: t.surum }));
    const sonra = await satir(bekleyen);
    assert.deepEqual([sonra.durum, sonra.onayAdimlari?.onay.hal], ['taslak', 'verildi']);
  });

  test('sayaç: ST kaldığı sıradan sürer, yeni kategori kendi sırasını 001\'den başlatır', async () => {
    const st = await ortam!.sahip.tek<{ son: number }>("SELECT son_sira AS son FROM ayar_numara_sayaci WHERE anahtar = 'satin-alma.talep-no' AND donem = '2026' AND firma_kodu = 'ST'");
    assert.equal(st?.son, 7);
    const yeni = tamam<Talebim>(await istek('depo', 'POST', '/satin-alma-talepleri/hizli-ac', { id: randomUUID(), kategori: 'Sarf', tur: 'malzeme', kalemler: [{ ad: 'ORN eldiven', birim: 'çift', miktar: '2' }] }));
    assert.match(yeni.no, /^SRF-\d{4}-001$/);
  });
});
