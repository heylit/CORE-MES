// Uç envanteri ile yetki denemesi (kart 2273): her uç kimliksiz 401, tablodaki işlemle geçer, başka her işlemle 403.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { rolluGiris, uclarinYetkisiniDene } from '#cekirdek/test-yetki.ts';
import type { BeklenenYetkiler } from '#cekirdek/test-yetki.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { TOPLANTILAR_ISLEMLERI } from '#paylasilan/islemler/toplantilar.ts';
import { CIZIM_GOREN_ISLEMLER, GIRDI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uclar } from './uclar.ts';

// 3448-2 a: okuma oturumla (kişinin kendi toplantısı, süzme serviste); yazma uçları toplantilar.yaz (aksiyon durumu dışında).
const BEKLENEN: BeklenenYetkiler = {
  'GET /toplantilar': 'oturum',
  'GET /toplantilar/:id': 'oturum',
  'GET /toplantilar/:id/girdiler': { biri: GIRDI_OKUMA_ISLEMLERI },
  'GET /toplantilar/cakismalar': 'toplantilar.yaz',
  'GET /toplantilar/konu-ara': 'toplantilar.yaz',
  'GET /toplantilar/rfq-maddeleri': 'toplantilar.yaz',
  'POST /toplantilar': 'toplantilar.yaz',
  'PUT /toplantilar/:id': 'toplantilar.yaz',
  'POST /toplantilar/:id/iptal': 'toplantilar.yaz',
  'POST /toplantilar/:id/yapildi': 'toplantilar.yaz',
  'POST /toplantilar/:id/kararlar': 'toplantilar.yaz',
  'POST /toplantilar/:id/notlar': 'toplantilar.yaz',
  // 4057 a: maddenin RFQ yazma işlemi ayrıca serviste (TOP-21).
  'POST /toplantilar/:id/gundem/:sira/rfq-yaz': 'toplantilar.yaz',
  'POST /toplantilar/:id/notlar/:notId/degistir': 'toplantilar.yaz',
  'POST /toplantilar/:id/notlar/:notId/sil': 'toplantilar.yaz',
  'POST /toplantilar/:id/katilim': 'toplantilar.yaz',
  'POST /toplantilar/:id/aksiyonlar': 'toplantilar.yaz',
  // TOP-33: sorumlunun kendi aksiyonu; toplantilar.yaz denetimi serviste (toplantilar.test.ts "TOP-33").
  'POST /toplantilar/:id/aksiyonlar/:aksiyonId/durum': 'oturum',
  'POST /toplantilar/:id/aksiyonlar/:aksiyonId/gorev': 'toplantilar.yaz',
  // 4129-2 (TOP-22): çizim listesi Çizim Merkezi okuma işlemiyle; ayrıntılı okuma denetimi serviste (belge-merkezi/disari).
  'GET /toplantilar/:id/cizimler': { biri: CIZIM_GOREN_ISLEMLER },
  'GET /toplantilar/:id/cizim-secici': 'toplantilar.yaz',
  'POST /toplantilar/:id/cizimler': 'toplantilar.yaz',
  'POST /toplantilar/:id/cizimler/:cizimId/kaldir': 'toplantilar.yaz',
  // 4129-3 (TOP-23): işaret; görmek uçta çizim okuma işlemiyle, yazmak ayrıca serviste çizim okuma işlemi ister.
  'GET /toplantilar/:id/cizimler/:cizimId/isaretler': { biri: CIZIM_GOREN_ISLEMLER },
  'POST /toplantilar/:id/cizimler/:cizimId/isaretler': 'toplantilar.yaz',
  'POST /toplantilar/:id/cizimler/:cizimId/isaretler/:isaretId/degistir': 'toplantilar.yaz',
  'POST /toplantilar/:id/cizimler/:cizimId/isaretler/:isaretId/sil': 'toplantilar.yaz',
  'POST /toplantilar/:id/cizimler/:cizimId/kopya': 'toplantilar.yaz',
};

describe('toplantılar uç yetkileri (gerçek giriş, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;

  before(async () => {
    ortam = await testVeritabaniKur('toplantilar_yetki');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
  });

  after(async () => {
    await app.close();
    await ortam.kaldir();
  });

  test('her uç tablodaki işlemi ister; kimliksiz 401, başka işlem 403, doğru işlem geçer', async () => {
    const sapmalar = await uclarinYetkisiniDene({
      uygulama: app, uclar, beklenen: BEKLENEN, islemler: ['sayfa.toplantilar', ...TOPLANTILAR_ISLEMLERI],
      cerezAl: rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur }),
    });
    assert.deepEqual(sapmalar, []);
  });
});
