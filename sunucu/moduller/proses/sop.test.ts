import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { ParcaSopCevabi } from '#paylasilan/sozlesme/proses-sop.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { sopKaynagi } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';

describe('proses: SOP kaynağı kuralı (3957)', () => {
  test('talimat kökenine göre: varsayılan şablondan, başka şablondan, elle; talimat yoksa varsayılan şablon ya da hiçbiri', () => {
    assert.equal(sopKaynagi({ koken: { sablonId: 5 } }, 5), 'varsayilan');
    assert.equal(sopKaynagi({ koken: { sablonId: 6 } }, 5), 'baska-sablon');
    assert.equal(sopKaynagi({ koken: { sablonId: 6 } }, null), 'baska-sablon');
    assert.equal(sopKaynagi({ koken: null }, 5), 'elle');
    assert.equal(sopKaynagi(null, 5), 'sablon');
    assert.equal(sopKaynagi(null, null), 'yok');
  });
});

describe('proses: parça SOP ucu (3957, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez: Record<string, string> = {};

  const vt = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function giris(kullaniciAdi: string): Promise<string> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function kisi(ad: string, rolKodu: string): Promise<void> {
    const rol = await vt().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    await vt().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol!.id);
      for (const r of k.roller) if (r.id !== rol!.id) await rolAl(db, yoneticiId, id, r.id);
    });
    cerez[ad] = await giris(ad);
  }
  const oku = async (ad: string, malzemeNo: number) => {
    const c = await app.inject({ method: 'GET', url: `/api/proses/sop?malzemeNo=${String(malzemeNo)}`, headers: { cookie: cerez[ad] ?? '' } });
    return { durum: c.statusCode, govde: c.json() as ParcaSopCevabi };
  };
  const yonet = async <T>(yontem: 'GET' | 'POST', url: string, payload?: unknown, kim = 'yonetici'): Promise<T> => {
    const basliklar = { cookie: cerez[kim] ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${url}`, headers: basliklar, ...(payload === undefined ? {} : { payload: payload as object }) });
    assert.equal(c.statusCode, 200, `${yontem} ${url}: ${c.body}`);
    return c.json() as T;
  };
  // Sentetik PNG: imza ve rastgele gövde (tür ilk baytlardan bulunur).
  async function resimYukle(kim: string): Promise<string> {
    const icerik = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(randomUUID())]);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await yonet('POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }, kim);
    return ozet;
  }
  async function kart(sira: number, tur: 'mamul' | 'hammadde'): Promise<number> {
    const onek = tur === 'mamul' ? 'SOP-DNM-' : 'SOP-HM-';
    await vt().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', [onek]);
    const kimlik = `${onek.toLowerCase()}${String(sira)}`;
    return (await vt().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, $3, $4, 'aktif', $5, $6, $6) RETURNING no`,
      [kimlik, tur, onek, sira, JSON.stringify({ id: kimlik, com: { ad: `Deneme ${kimlik}` } }), yoneticiId],
    ))!.no;
  }

  before(async () => {
    ortam = await testVeritabaniKur('proses_sop');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    cerez['yonetici'] = await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('operator', 'operator');
  });
  after(async () => { await ortam?.kaldir(); });

  test('rotasız parça: rota null, operasyon yok; olmayan kart 404', async () => {
    const no = await kart(1, 'mamul');
    const c = await oku('proses', no);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.malzeme.no, c.govde.rota, c.govde.operasyonlar], [no, null, []]);
    assert.equal((await oku('proses', 999999999)).durum, 404);
  });

  test('operasyon başına kaynak ve adımlar: varsayılan şablondan kopya, emre gelen şablon, varsayılanı olan tipte elle talimat (son sürüm), fason ve hiçbiri; taslak ayrı görünür', async () => {
    const parca = await kart(2, 'mamul');
    const hammadde = await kart(1, 'hammadde');
    const tipler = (await yonet<{ operasyonTipleri: { id: number }[] }>('GET', '/rota/secenekler')).operasyonTipleri.map((t) => t.id);
    const bagli = new Set((await yonet<{ sablonlar: { operasyonTipi: { id: number } | null; emreGelir: boolean; aktif: boolean }[] }>('GET', '/rota/talimat-sablonlari'))
      .sablonlar.filter((s) => s.emreGelir && s.aktif && s.operasyonTipi !== null).map((s) => s.operasyonTipi!.id));
    const bos = tipler.filter((t) => !bagli.has(t));
    assert.ok(bos.length >= 2, 'emre gelen şablonu olmayan iki operasyon tipi gerekir');
    const [tipA, tipB] = [bos[0]!, bos[1]!];
    const adimlar = [
      { baslik: 'Programı doğrula', metin: 'ORN program', kontrol: { tur: 'onay' }, zorunlu: true },
      { baslik: 'Parçayı bağla', metin: null, kontrol: { tur: 'yok' }, zorunlu: false },
    ];
    const sablon = (await yonet<{ sablon: { id: number; surum: number } }>('POST', '/rota/talimat-sablonlari/ekle',
      { kod: 'SOP-DNM', ad: 'Deneme varsayılan SOP', sartnameId: null, adimlar, operasyonTipiId: tipA, emreGelir: true })).sablon;

    const adim = (tip: number, ad: string) => ({
      opNo: null, operasyonTipiId: tip, ad, kaynak: null, ayarSuresiDk: 30, birimSureDk: 2, bagimlilik: 'bekleyen', devirAdedi: null,
      firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true, adaylar: [], bilesenler: [], yanUrunler: [],
    });
    const { id } = await yonet<{ id: number }>('POST', `/rota/urunler/${String(parca)}/taslak-ac`, { kaynak: { tur: 'bos' } }, 'proses');
    const k = await yonet<{ surum: number }>('POST', `/rota/revizyonlar/${String(id)}/kaydet`, {
      surum: 1, aciklama: null,
      adimlar: [
        { ...adim(tipA, 'Torna'), bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }] }, adim(tipA, 'Freze'), adim(tipA, 'Tesviye'),
        { ...adim(tipB, 'Kaplama'), kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 },
      ],
    }, 'proses');
    const g = await yonet<{ surum: number }>('POST', `/rota/revizyonlar/${String(id)}/onaya-gonder`, { surum: k.surum }, 'proses');
    await yonet('POST', `/rota/revizyonlar/${String(id)}/onayla`, { surum: g.surum, yururlugeAl: true });
    const resim = await resimYukle('proses');
    const [ilk, ...kalan] = adimlar;
    await yonet('POST', `/rota/urunler/${String(parca)}/talimat-adimli-yaz`,
      { opNo: 10, okunanSurum: null, adimlar: [{ ...ilk!, medya: [{ ozet: resim, ad: 'baglama.png' }] }, ...kalan], kaynakSablon: { id: sablon.id, surum: sablon.surum } }, 'proses');
    // Varsayılan şablonu olan tipte elle yazılmış talimat şablonla ezilmez; iki sürümden sonuncusu gelir.
    await yonet('POST', `/rota/urunler/${String(parca)}/talimat-yaz`, { opNo: 30, metin: 'Elle yazılmış talimat', okunanSurum: null }, 'proses');
    await yonet('POST', `/rota/urunler/${String(parca)}/talimat-yaz`, { opNo: 30, metin: 'İkinci sürüm talimatı', okunanSurum: 1 }, 'proses');
    await yonet('POST', `/rota/urunler/${String(parca)}/talimat-taslak-kaydet`,
      { opNo: 20, okunanSurum: null, taslakSurum: null, adimlar: [{ baslik: 'Taslak adım', metin: null, kontrol: { tur: 'yok' }, zorunlu: false }] }, 'proses');

    const c = await oku('proses', parca);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.notEqual(c.govde.rota, null);
    assert.deepEqual(c.govde.operasyonlar.map((o) => [o.opNo, o.kaynak, o.talimat?.surum ?? null, o.taslak !== null, o.varsayilan?.id ?? null, o.fason]), [
      [10, 'varsayilan', 1, false, sablon.id, false],
      [20, 'sablon', null, true, sablon.id, false],
      [30, 'elle', 2, false, sablon.id, false],
      [40, 'yok', null, false, null, true],
    ]);
    const [o10, o20, o30, o40] = c.govde.operasyonlar;
    assert.deepEqual(o10?.talimat?.koken, { sablon: { id: sablon.id, kod: 'SOP-DNM', ad: 'Deneme varsayılan SOP' }, surum: sablon.surum });
    // Talimatı olmayan operasyon emre giden şablonun adımlarını gösterir; taslak operatöre gitmez, adımlara karışmaz.
    assert.deepEqual(o20?.adimlar.map((a) => [a.baslik, a.kontrol, a.zorunlu]), [['Programı doğrula', 'onay', true], ['Parçayı bağla', 'yok', false]]);
    assert.deepEqual(o10?.adimlar.map((a) => [a.baslik, a.medyaSayisi]), [['Programı doğrula', 1], ['Parçayı bağla', 0]]);
    assert.deepEqual(o30?.adimlar.map((a) => a.baslik), ['İkinci sürüm talimatı']);
    assert.deepEqual(o40?.adimlar, []);
    assert.equal(o10?.operasyonTipi.id, tipA);
  });

  test('yetki: proses.oku olmayan rol 403, proses mühendisi 200', async () => {
    const no = await kart(3, 'mamul');
    assert.equal((await oku('operator', no)).durum, 403);
    assert.equal((await oku('proses', no)).durum, 200);
  });
});
