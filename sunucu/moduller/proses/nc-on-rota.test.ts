import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { ncKutuphaneCevabi, ncProgramCevabi, type NcProgramEkleGovdesi } from '#paylasilan/sozlesme/proses.ts';
import type { OnRotaEkleGovdesi, OnRotaOperasyonGirdisi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 4077 a: NC programı önce eklenir (program kimliği tekil), ön rotanın (eBOM) serbest operasyon dizisine bağlanır ya da seçilir.
describe('proses: NC programı kimliği ve ön rota bağı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let parca = 0;
  let baskaParca = 0;
  const cerez: Record<string, string> = {};

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez[kim] ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function tamam<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek<T>(kim, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yontem} ${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde;
  }
  async function hata(kim: string, yol: string, govde: unknown, durum: number, parca?: string): Promise<void> {
    const c = await istek<{ hata?: string }>(kim, 'POST', yol, govde);
    assert.equal(c.durum, durum, `${yol}: ${JSON.stringify(c.govde)}`);
    if (parca !== undefined) assert.match(JSON.stringify(c.govde), new RegExp(parca));
  }
  async function giris(ad: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez[ad] = String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function kisi(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol!.id);
      for (const r of k.roller) if (r.id !== rol!.id) await rolAl(db, yoneticiId, id, r.id);
    });
    await giris(ad);
  }
  async function kart(kimlik: string, tur: string, sira: number): Promise<number> {
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-NO-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [kimlik, tur, sira, JSON.stringify({ id: kimlik, com: { ad: `ORN ${kimlik}` } }), yoneticiId],
    ))!.no;
  }
  const op = (ek: Pick<OnRotaOperasyonGirdisi, 'opNo' | 'sinif'> & Partial<OnRotaOperasyonGirdisi>): OnRotaOperasyonGirdisi => ({
    operasyonTipiId: null, tanim: null, disIslem: null, disTur: null, standart: null, istasyonId: null, makineIdleri: [], aparat: null, takim: null, takimNotu: null,
    olcumAleti: null, ayarDk: null, birimDk: null, onerilenAyarDk: null, onerilenBirimDk: null, ...ek,
  });
  // İki tornalama, araya ısıl işlem, üç frezeleme: dizi serbesttir (kullanıcı isteği 4077).
  const DIZI = [
    op({ opNo: 10, sinif: 'torna' }), op({ opNo: 20, sinif: 'torna', tanim: '2. bağlama' }),
    op({ opNo: 30, sinif: 'dis', disIslem: 'Islah', disTur: 'isil-islem' }),
    op({ opNo: 40, sinif: 'freze' }), op({ opNo: 50, sinif: 'freze' }), op({ opNo: 60, sinif: 'bes-eksen' }),
  ];
  const onRota = (ek: Partial<OnRotaEkleGovdesi> = {}): OnRotaEkleGovdesi => ({
    tanim: 'ORN mil', malzemeNo: null, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, balonNo: null, miktar: null,
    teminTipi: 'uretim', sertifikalar: [], notlar: null, operasyonlar: DIZI, ...ek,
  });
  const program = (ek: Partial<NcProgramEkleGovdesi>): NcProgramEkleGovdesi => ({
    programKimligi: 'O4130', malzemeNo: null, operasyonId: null, onRota: null, revizyonKodu: null, ad: 'ORN_MIL_OP10.H', kontrol: 'heidenhain', makineId: null,
    camYazilimi: null, camDosyasi: null, sifirNoktasi: null, cevrimSuresiDk: null, durum: 'taslak', aciklama: null, takimlar: [], aparatlar: [], ...ek,
  });
  const kutuphane = async () => ncKutuphaneCevabi.parse(await tamam('proses', 'GET', '/proses/nc-programlari')).programlar;

  before(async () => {
    ortam = await testVeritabaniKur('proses_nc_on_rota');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('mudur', 'uretim_muduru');
    // Ön rota yazar, NC yazmaz: seçim NC yazma yetkisidir.
    await kisi('plan', 'planlama_muduru');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-NO-', 0) ON CONFLICT (onek) DO NOTHING");
    parca = await kart('no-parca', 'mamul', 1);
    baskaParca = await kart('no-baska', 'mamul', 2);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('kimlik zorunlu ve harf yazımından bağımsız tekil; eski program kimliği bırakır', async () => {
    await hata('proses', '/proses/nc-programlari/ekle', program({ programKimligi: null, malzemeNo: parca }), 400, 'Program kimliği boş olamaz');
    await hata('proses', '/proses/nc-programlari/ekle', program({ programKimligi: 'O1', malzemeNo: null, onRota: null }), 400, 'Parça ya da ön rota');
    await hata('proses', '/proses/nc-programlari/ekle', program({ programKimligi: 'O1', malzemeNo: null, operasyonId: 1, onRota: { onRotaId: 1, opNo: 10 } }), 400, 'parça kartıyla');
    const a = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ programKimligi: 'ORN-Iİ-1', malzemeNo: parca }));
    await hata('proses', '/proses/nc-programlari/ekle', program({ programKimligi: 'orn-ıi-1', malzemeNo: baskaParca }), 409, 'başka bir programda');
    const g = ncProgramCevabi.parse(await tamam('proses', 'GET', `/proses/nc-programlari/${String(a.id)}`)).program;
    assert.deepEqual([g.programKimligi, g.malzemeNo, g.opNo, g.onRota], ['ORN-Iİ-1', parca, null, null]);
    await tamam('proses', 'POST', `/proses/nc-programlari/${String(a.id)}/kaydet`, { surum: a.surum, ...program({ programKimligi: 'ORN-Iİ-1', durum: 'eski' }) });
    await tamam('proses', 'POST', '/proses/nc-programlari/ekle', program({ programKimligi: 'orn-ıi-1', malzemeNo: baskaParca }));
  });

  test('kartsız eBOM parçasına program; dış operasyona bağ yok; seçim, bağ kaldırma ve onay için rota operasyonu', async () => {
    const r = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', onRota());
    await hata('proses', '/proses/nc-programlari/ekle', program({ programKimligi: 'O3001', onRota: { onRotaId: r.id, opNo: 30 } }), 400, 'Dış operasyonun');
    await hata('proses', '/proses/nc-programlari/ekle', program({ programKimligi: 'O3001', onRota: { onRotaId: r.id, opNo: 70 } }), 400, 'ön rotada yok');
    await hata('proses', '/proses/nc-programlari/ekle', program({ programKimligi: 'O3001', revizyonKodu: 'B', onRota: { onRotaId: r.id, opNo: 10 } }), 400, 'Tüm revizyonlar');
    const p10 = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ programKimligi: 'O3010', onRota: { onRotaId: r.id, opNo: 10 } }));
    const k = (await kutuphane()).find((x) => x.id === p10.id)!;
    assert.deepEqual([k.malzeme, k.opNo, k.onRota], [null, null, { id: r.id, tanim: 'ORN mil', opNo: 10 }]);
    await hata('proses', `/proses/nc-programlari/${String(p10.id)}/on-rota-bagla`, { surum: p10.surum, onRota: null }, 400, 'kaldırılamaz');
    // Kütüphanede bağsız duran program frezeye seçilir; sonra bağ kaldırılır.
    const serbest = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ programKimligi: 'O3040', malzemeNo: parca }));
    await hata('plan', `/proses/nc-programlari/${String(serbest.id)}/on-rota-bagla`, { surum: serbest.surum, onRota: { onRotaId: r.id, opNo: 40 } }, 403);
    const b = await tamam<{ surum: number }>('proses', 'POST', `/proses/nc-programlari/${String(serbest.id)}/on-rota-bagla`, { surum: serbest.surum, onRota: { onRotaId: r.id, opNo: 40 } });
    assert.equal(b.surum, serbest.surum + 1);
    const c = await tamam<{ surum: number }>('proses', 'POST', `/proses/nc-programlari/${String(serbest.id)}/on-rota-bagla`, { surum: b.surum, onRota: null });
    assert.equal((await kutuphane()).find((x) => x.id === serbest.id)?.onRota, null);
    // Onay rota operasyonu ister: ön rotada kalan program doğrulansa da onaylanmaz.
    const d = await tamam<{ surum: number }>('proses', 'POST', `/proses/nc-programlari/${String(p10.id)}/kaydet`, { surum: p10.surum, ...program({ programKimligi: 'O3010', durum: 'dogrulandi' }) });
    await hata('mudur', `/proses/nc-programlari/${String(p10.id)}/onayla`, { surum: d.surum }, 400, 'rotadaki bir operasyona');
    assert.ok(c.surum > 0);
  });

  test('ön rota kaydı programlı OP\'yi silemez, dış operasyona çeviremez, parça kartını değiştiremez; başka parçanın programı bağlanmaz', async () => {
    const r = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', onRota({ tanim: 'ORN flans', malzemeNo: parca }));
    const p = await tamam<{ id: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ programKimligi: 'O5050', onRota: { onRotaId: r.id, opNo: 50 } }));
    const yeni = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ programKimligi: 'O5051', malzemeNo: baskaParca }));
    await hata('proses', `/proses/nc-programlari/${String(yeni.id)}/on-rota-bagla`, { surum: yeni.surum, onRota: { onRotaId: r.id, opNo: 40 } }, 400, 'başka bir parçanın');
    assert.equal((await kutuphane()).find((x) => x.id === p.id)?.malzeme?.no, parca, 'program ön rotanın kartını alır');
    const kaydet = `/proses/on-rotalar/${String(r.id)}/kaydet`;
    const ops = DIZI.filter((x) => x.opNo !== 50);
    await hata('proses', kaydet, { surum: r.surum, ...onRota({ tanim: 'ORN flans', malzemeNo: parca, operasyonlar: ops }) }, 400, 'OP 50');
    const dis = DIZI.map((x) => (x.opNo === 50 ? op({ opNo: 50, sinif: 'dis', disIslem: 'Kaplama', disTur: 'yuzey-kaplama' }) : x));
    await hata('proses', kaydet, { surum: r.surum, ...onRota({ tanim: 'ORN flans', malzemeNo: parca, operasyonlar: dis }) }, 400, 'dış operasyona');
    await hata('proses', kaydet, { surum: r.surum, ...onRota({ tanim: 'ORN flans', malzemeNo: baskaParca }) }, 400, 'parça kartı değiştirilemez');
    // Araya yeni operasyon eklemek serbesttir (OP 45).
    const araya = [...DIZI, op({ opNo: 45, sinif: 'freze' })];
    await tamam('proses', 'POST', kaydet, { surum: r.surum, ...onRota({ tanim: 'ORN flans', malzemeNo: parca, operasyonlar: araya }) });
  });

  test('NC yalnız talaşlıda (4183-2): kaynak ya da kalite tipli operasyona program bağlanmaz; programlı talaşlı OP talaşlı olmayan tipe çevrilemez', async () => {
    const tip = async (kod: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = $1', [kod]))!.id;
    const [trn, tig, skk] = [await tip('TRN'), await tip('TIG'), await tip('SKK')];
    const ops = [op({ opNo: 10, sinif: 'torna', operasyonTipiId: trn }), op({ opNo: 20, sinif: 'diger', operasyonTipiId: tig }), op({ opNo: 30, sinif: 'olcum', operasyonTipiId: skk })];
    const r = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', onRota({ tanim: 'ORN kaynakli', operasyonlar: ops }));
    await hata('proses', '/proses/nc-programlari/ekle', program({ programKimligi: 'O8020', onRota: { onRotaId: r.id, opNo: 20 } }), 400, 'yalnız talaşlı');
    await hata('proses', '/proses/nc-programlari/ekle', program({ programKimligi: 'O8030', onRota: { onRotaId: r.id, opNo: 30 } }), 400, 'yalnız talaşlı');
    await tamam('proses', 'POST', '/proses/nc-programlari/ekle', program({ programKimligi: 'O8010', onRota: { onRotaId: r.id, opNo: 10 } }));
    const cevrik = ops.map((x) => (x.opNo === 10 ? op({ opNo: 10, sinif: 'diger', operasyonTipiId: tig }) : x));
    await hata('proses', `/proses/on-rotalar/${String(r.id)}/kaydet`, { surum: r.surum, ...onRota({ tanim: 'ORN kaynakli', operasyonlar: cevrik }) }, 400, 'talaşlı olmayan');
    // 4183 öncesi bağ (Risk 4183-2 D1): kaynak OP'sine SQL ile bağlı program; OP aynı kaldıkça kayıt geçer, tipi değişince reddedilir.
    const eski = await tamam<{ id: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ programKimligi: 'O8021', onRota: { onRotaId: r.id, opNo: 10 } }));
    await o().sahip.sorgu('UPDATE proses_nc_programi SET on_rota_op_no = 20 WHERE id = $1', [eski.id]);
    const k = await tamam<{ surum: number }>('proses', 'POST', `/proses/on-rotalar/${String(r.id)}/kaydet`, { surum: r.surum, ...onRota({ tanim: 'ORN kaynakli düzeltildi', operasyonlar: ops }) });
    const montaj = ops.map((x) => (x.opNo === 20 ? op({ opNo: 20, sinif: 'olcum', operasyonTipiId: skk }) : x));
    await hata('proses', `/proses/on-rotalar/${String(r.id)}/kaydet`, { surum: k.surum, ...onRota({ tanim: 'ORN kaynakli', operasyonlar: montaj }) }, 400, 'talaşlı olmayan');
    // Tip varsa grup karar verir (Test1 4183-2): sınıfı torna gelse de kaynak tipli OP'ye bağ yok, programlı OP kaynak tipine çevrilemez.
    const tornaKaynak = [...ops, op({ opNo: 40, sinif: 'torna', operasyonTipiId: tig })];
    const t = await tamam<{ surum: number }>('proses', 'POST', `/proses/on-rotalar/${String(r.id)}/kaydet`, { surum: k.surum, ...onRota({ tanim: 'ORN kaynakli', operasyonlar: tornaKaynak }) });
    await hata('proses', '/proses/nc-programlari/ekle', program({ programKimligi: 'O8040', onRota: { onRotaId: r.id, opNo: 40 } }), 400, 'yalnız talaşlı');
    const tornaTig = tornaKaynak.map((x) => (x.opNo === 10 ? op({ opNo: 10, sinif: 'torna', operasyonTipiId: tig }) : x));
    await hata('proses', `/proses/on-rotalar/${String(r.id)}/kaydet`, { surum: t.surum, ...onRota({ tanim: 'ORN kaynakli', operasyonlar: tornaTig }) }, 400, 'talaşlı olmayan');
    // Tipsiz programlı OP'de sınıf değişimi de denetlenir (Test1 4183-2-2): torna -> çapak alma 400.
    const tipsiz = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', onRota({ tanim: 'ORN tipsiz', operasyonlar: [op({ opNo: 10, sinif: 'torna' })] }));
    await tamam('proses', 'POST', '/proses/nc-programlari/ekle', program({ programKimligi: 'O8110', onRota: { onRotaId: tipsiz.id, opNo: 10 } }));
    await hata('proses', `/proses/on-rotalar/${String(tipsiz.id)}/kaydet`, { surum: tipsiz.surum, ...onRota({ tanim: 'ORN tipsiz', operasyonlar: [op({ opNo: 10, sinif: 'capak' })] }) }, 400, 'talaşlı olmayan');
  });

  test('aktarılmış ön rotaya program bağlanmaz ve eklenmez (Test D1)', async () => {
    const r = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', onRota({ tanim: 'ORN kapak', malzemeNo: parca }));
    const p = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ programKimligi: 'O7010', malzemeNo: parca }));
    await o().sahip.sorgu("UPDATE proses_on_rota SET durum = 'aktarildi', onaylayan_kisi_id = $2, onay = now() WHERE id = $1", [r.id, yoneticiId]);
    await hata('proses', `/proses/nc-programlari/${String(p.id)}/on-rota-bagla`, { surum: p.surum, onRota: { onRotaId: r.id, opNo: 10 } }, 400, 'aktarıl');
    await hata('proses', '/proses/nc-programlari/ekle', program({ programKimligi: 'O7011', onRota: { onRotaId: r.id, opNo: 10 } }), 400, 'aktarıl');
  });

  test('eskiye alınan program OP silmeyi ve parça kartı değişimini engellemez (Risk N1)', async () => {
    const r = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', onRota({ tanim: 'ORN burc' }));
    const p = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/nc-programlari/ekle', program({ programKimligi: 'O6010', onRota: { onRotaId: r.id, opNo: 10 } }));
    await tamam('proses', 'POST', `/proses/nc-programlari/${String(p.id)}/kaydet`, { surum: p.surum, ...program({ programKimligi: 'O6010', durum: 'eski' }) });
    const kaydet = `/proses/on-rotalar/${String(r.id)}/kaydet`;
    const s = await tamam<{ surum: number }>('proses', 'POST', kaydet, { surum: r.surum, ...onRota({ tanim: 'ORN burc', operasyonlar: DIZI.filter((x) => x.opNo !== 10) }) });
    await tamam('proses', 'POST', kaydet, { surum: s.surum, ...onRota({ tanim: 'ORN burc', malzemeNo: parca, operasyonlar: DIZI.filter((x) => x.opNo !== 10) }) });
  });
});
