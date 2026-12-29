import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { isAdimlari, makineCizelgesi, type IsAdimlari, type MakineCizelgesi } from '#paylasilan/sozlesme/uretim-panosu-ayrinti.ts';
import { uretimPanosuCevabi, type SahaBolumu, type UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { istasyonlarBaglari } from '../../kablolama/istasyonlar.ts';
import { uygulamaSecenekleri } from '../../uygulama-secenekleri.ts';
import { makineSinyaliOkuyucusuKaydet } from '../istasyonlar/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { emirBaslat, emirDevam, emirDuraklat, emirDurdur, katil, katilimAyril, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import * as sorgular from './sorgular.ts';
import { terminalHaberiYaz } from './terminal-haberi.ts';
import { uretimPanosu } from './uretim-panosu.ts';
import { isinAdimlari, makineninCizelgesi } from './uretim-panosu-ayrinti.ts';

// Testlerin ortak atölyesi: işler gerçek komutlarla açılır ve başlar, anları test verir.
const PAROLA = 'dogru-parola-1';
interface Yer { istasyonId: number; konumId: number; kod: string; makineId: number; makineKodu: string }
interface Emir { id: number; isEmriId: number }
interface Kisi { kisi: Kullanici; cerez: string }

async function atolyeKur(ad: string) {
  const ortam: TestVeritabani = await testVeritabaniKur(ad);
  const { vt, sahip, ayar } = ortam;
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => vt.tx(f);
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await sahip.tek<{ id: number }>(sql, deger))!.id;
  const yonetici: Kullanici = (await tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }))))!;
  await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('UPS-', 0)");
  const projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.UPS', 'ORN proje adı', $1) RETURNING id", [yonetici.id]);
  const tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('UPS', 'ORN tip', 'TAL') RETURNING id");
  const plansizNeden = await ekle("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('UPS-D', 'ORN takım bekliyor', 'plansiz', 901) RETURNING id");
  const planliNeden = await ekle("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('UPS-P', 'ORN mola', 'planli', 902) RETURNING id");
  const hurdaNedeniId = await ekle("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('UPS-H', 'ORN çizik', 903) RETURNING id");
  const app: FastifyInstance = await uygulamaKur(uygulamaSecenekleri(vt, ayar));
  let sira = 0;
  const merkezKur = (): Promise<number> => ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $1) RETURNING id', [`UPS-M${String((sira += 1))}`]);
  const merkez = await merkezKur();

  async function giris(kullaniciAdi: string): Promise<string> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0]!;
  }
  const cerez = await giris('yonetici');
  async function kisiKur(kullaniciAdi: string, islemler: readonly string[]): Promise<Kisi> {
    const rol = await ekle('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${kullaniciAdi}`]);
    await sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [rol, islemler]);
    const yoneticiRolu = await ekle("SELECT id FROM rol WHERE kod = 'yonetici'");
    const kisi = await tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `ORN ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonetici.id, id, rol);
      await rolAl(db, yonetici.id, id, yoneticiRolu);
      return (await kullaniciYukle(db, id))!;
    });
    return { kisi, cerez: await giris(kullaniciAdi) };
  }
  const kapsamla = (k: Kisi, isMerkeziId: number) => sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [k.kisi.id, isMerkeziId]);
  const yetkinlik = (kisiId: number, istasyonId: number) => sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [kisiId, istasyonId]);
  const makineEkle = (y: { kod: string; istasyonId: number }, ek: string): Promise<number> => ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'ORN tezgah', $2) RETURNING id", [`${y.kod}-${ek}`, y.istasyonId]);
  async function yerKur(isMerkeziId = merkez): Promise<Yer> {
    const kod = `UPS${String((sira += 1))}`;
    const istasyonId = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif, tip) VALUES ($1, $2, $3, true, 'talasli') RETURNING id", [kod, `ORN ${kod}`, isMerkeziId]);
    await yetkinlik(yonetici.id, istasyonId);
    const konumId = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', 'ORN istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [istasyonId]);
    return { istasyonId, konumId, kod, makineKodu: `${kod}-M`, makineId: await makineEkle({ kod, istasyonId }, 'M') };
  }
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    const kimlik = `ups-${String((sira += 1))}`;
    return ekle(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'UPS-', $3, 'aktif', $4, $5, $5) RETURNING no AS id`,
      [kimlik, tur, sira, JSON.stringify({ id: kimlik, com: { ad: `ORN ${kimlik}`, birim: 'adet' } }), yonetici.id]);
  }
  // OP 10 adet başına bir hammadde ister; rota yürürlüktedir.
  async function emirAc(yer: Yer, ek: { adet?: number; ayarDk?: string; birimDk?: string; kisiyle?: boolean } = {}): Promise<Emir> {
    const [urun, hammadde] = [await kart('mamul'), await kart('hammadde')];
    const revizyon = await ekle("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [urun, yonetici.id]);
    await sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, 10, $2)', [urun, revizyon]);
    const adim = await ekle("INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, 10, 1, $3, 'Freze') RETURNING id", [revizyon, urun, tipId]);
    await sahip.sorgu('INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar) VALUES ($1, $2, 1)', [adim, hammadde]);
    await sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, '100', now())", [hammadde, yer.konumId]);
    await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [revizyon, yonetici.id]);
    await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [revizyon, yonetici.id]);
    await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = now() WHERE id = $1", [revizyon, yonetici.id]);
    const c = await tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: urun, adet: ek.adet ?? 20, teslim: null, kaynakRotaRevizyonId: revizyon, projeId,
      isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Freze', operasyonTipiId: tipId, kaynak: ek.kisiyle === true ? { tur: 'kisi', id: yonetici.id } : { tur: 'makine', id: yer.makineId },
        ayarSuresiDk: ek.ayarDk ?? '10', birimSureDk: ek.birimDk ?? '1', terminGun: null,
        bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hammadde, miktar: '1' }],
      }],
    }));
    return { id: c.uretimEmriId, isEmriId: c.isEmriIdleri[0]! };
  }
  const baslat = (e: Emir, y: { makineId: number }, k: Kullanici = yonetici, makineler = [y.makineId]) => tx((db) => emirBaslat(db, k, e.id, makineler, undefined, e.isEmriId));
  // İşin süren (ya da en son) çalışmasını verilen anlara taşır.
  async function tasi(e: Emir, bas: string, bit: string | null = null): Promise<void> {
    await sahip.sorgu('UPDATE uretim_emirleri_makine_kullanimi SET baslama = $2, bitis = CASE WHEN bitis IS NULL THEN NULL ELSE $3::timestamptz END WHERE is_emri_id = $1', [e.isEmriId, bas, bit]);
    await sahip.sorgu('UPDATE uretim_emirleri_katilim SET giris = $2, cikis = CASE WHEN cikis IS NULL THEN NULL ELSE COALESCE($3::timestamptz, cikis) END WHERE is_emri_id = $1', [e.isEmriId, bas, bit]);
  }
  // Sayım satırı, verilen anla. ek: kaynak 'gecmis' ya da kalite kararı.
  const sayimYaz = (e: Emir, y: Yer, tur: 'saglam' | 'hurda' | 'red', adet: number, an: string, ek: { gecmis?: boolean; karar?: boolean; makineId?: number } = {}) => sahip.sorgu(
    `INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, kisi_id, makine_id, tur, adet, zaman, duzeltme, hurda_nedeni_id, kaynak, karar_veren_kisi_id, karar_zamani)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [e.id, e.isEmriId, y.istasyonId, yonetici.id, ek.makineId ?? y.makineId, tur, adet, an, adet < 0 || ek.karar === true, tur === 'hurda' ? hurdaNedeniId : null, ek.gecmis === true ? 'gecmis' : null,
      ek.karar === true ? yonetici.id : null, ek.karar === true ? an : null]);
  const ata = (tur: 'makine' | 'istasyon', hedef: number, kisiId: number, gun = '2026-01-01') => sahip.sorgu(
    tur === 'makine' ? 'INSERT INTO makine_kisi (makine_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, $3, 100)' : 'INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, $3, 100)', [hedef, kisiId, gun]);
  // Çalışan işe katılmak istasyonun ekibinde olmayı ister.
  async function ekibe(istasyonId: number, kisiId: number): Promise<void> {
    const ekip = await ekle("INSERT INTO ekip (kod, ad, istasyon_id) VALUES ($1, 'ORN ekip', $2) RETURNING id", [`UPSE${String((sira += 1))}`, istasyonId]);
    await sahip.sorgu("INSERT INTO ekip_uye (ekip_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2026-01-01', 10)", [ekip, kisiId]);
  }
  // Haftanın her günü aynı vardiya.
  const vardiyaKur = (bas: string, bit: string): Promise<number> => ekle('INSERT INTO vardiya (ad, baslangic, bitis) VALUES ($1, $2, $3) RETURNING id', [`UPS ${String((sira += 1))}`, bas, bit]);
  const merkezVardiyasi = (isMerkeziId: number, vardiyaId: number) => sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 7) g', [isMerkeziId, vardiyaId]);
  const kisiVardiyasi = (kisiId: number, vardiyaId: number) => sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisiId, vardiyaId]);
  async function izinYaz(kisiId: number, gun: string, ek: { bitis?: string; gunSayisi?: number; tur?: string } = {}): Promise<void> {
    const no = await ekle(
      `INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, is_merkezi_id, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ($1, 'Ad', 'Deneme', $2, $3, $4, $4) RETURNING no AS id`,
      [`ups_${String(kisiId)}`, kisiId, merkez, yonetici.id]);
    await sahip.sorgu(
      `INSERT INTO ik_izin (kimlik, personel_no, tur, baslangic, bitis, gun, durum, olusturan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, $3, $4, $5, $6, 'Onaylandı', $7, $7)`, [`ups_izin_${String((sira += 1))}`, no, ek.tur ?? 'Yıllık izin', gun, ek.bitis ?? gun, ek.gunSayisi ?? 1, yonetici.id]);
  }
  const arizaBelgesi = (kimlik: string, govde: object) => tx((db) => sorgular.belgeYaz(db, 'maint', kimlik, { id: kimlik, type: 'ariza', status: 'open', ...govde }, 1, yonetici.id));
  const makineHali = (makineId: number, durum: 'ariza' | 'bakim', an: string) => sahip.sorgu('INSERT INTO istasyonlar_makine_durumu (makine_id, durum, degistiren_kisi_id, degisme) VALUES ($1, $2, $3, $4)', [makineId, durum, yonetici.id, an]);

  // Anlar iki yazımla gelir (veritabanı +03.00, hesap Z); testler tek yazımla karşılaştırsın diye Z'ye çevrilir.
  const tekYazim = (c: UretimPanosuCevabi): UretimPanosuCevabi =>
    JSON.parse(JSON.stringify(c), (_, d: unknown) => (typeof d === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+\+\d\d:\d\d$/.test(d) ? new Date(d).toISOString() : d)) as UretimPanosuCevabi;
  const panoAt = (simdi: number, k: Kullanici = yonetici): Promise<UretimPanosuCevabi> => vt.okumaTx(async (db) => tekYazim(uretimPanosuCevabi.parse(await uretimPanosu(db, k, simdi))));
  const cagir = (k: string, yol: string, govde?: object) => app.inject({ method: govde === undefined ? 'GET' : 'POST', url: `/api${yol}`, headers: { cookie: k, 'istek-kimligi': randomUUID() }, ...(govde === undefined ? {} : { payload: govde }) });
  const durumu = (p: UretimPanosuCevabi, makineId: number) => p.makine!.durumlar.find((d) => d.makineId === makineId)!;
  const sahasi = (p: UretimPanosuCevabi, makineId: number): SahaBolumu['makineler'][number] => p.saha!.makineler.find((m) => m.makineId === makineId)!;
  const kisisi = (p: UretimPanosuCevabi, kisiId: number): SahaBolumu['kisiler'][number] | undefined => p.saha!.kisiler.find((k) => k.id === kisiId);

  return {
    ortam, app, vt, sahip, tx, ekle, yonetici, cerez, merkez, projeId, plansizNeden, planliNeden, hurdaNedeniId,
    kisiKur, kapsamla, yetkinlik, merkezKur, yerKur, makineEkle, emirAc, baslat, tasi, sayimYaz, ata, ekibe, vardiyaKur, merkezVardiyasi, kisiVardiyasi, izinYaz, arizaBelgesi, makineHali,
    panoAt, cagir, durumu, sahasi, kisisi,
    kapat: async (): Promise<void> => { await app.close(); await ortam.kaldir(); },
  };
}
type Atolye = Awaited<ReturnType<typeof atolyeKur>>;

// 5338: Üretim > Canlı'nın sunucu yarısı. Bütün anlar verilir: salı günü 12.00'ye bakılır.
const GUN = '2026-11-10';
const saat = (dk: number, gun = GUN): string => new Date(tesisGunBasi(gun) + dk * 60_000).toISOString();
const OGLE = 12 * 60;
const SIMDI = Date.parse(saat(OGLE));
const once = (dk: number): string => saat(OGLE - dk);

describe('üretim panosu: saha (gerçek PostgreSQL)', () => {
  let a: Atolye;
  let no = 0;
  before(async () => { a = await atolyeKur('arkon_uretim_sahasi'); });
  after(async () => { await a?.kapat(); });
  const operator = async (istasyonlar: readonly number[]): Promise<Kisi> => {
    const k = await a.kisiKur(`op${String((no += 1))}`, ['terminal.uret', 'sayfa.uretim-terminali']);
    for (const i of istasyonlar) await a.yetkinlik(k.kisi.id, i);
    return k;
  };

  describe('son sayım', () => {
    const sonSayim = async (yaz: (x: { say: (tur: 'saglam' | 'hurda' | 'red', adet: number, dk: number, ek?: Parameters<Atolye['sayimYaz']>[5]) => Promise<unknown>; e: { id: number; isEmriId: number } }) => Promise<void>) => {
      const y = await a.yerKur();
      const e = await a.emirAc(y);
      await a.baslat(e, y);
      await a.tasi(e, once(600));
      await yaz({ e, say: (tur, adet, dk, ek) => a.sayimYaz(e, y, tur, adet, once(dk), ek) });
      const s = a.sahasi(await a.panoAt(SIMDI), y.makineId);
      return { son: s.sonSayim, uyari: s.sayimsizBeri };
    };

    test('geri alınan adet en yeni sayımdan geriye düşer', async () => {
      assert.equal((await sonSayim(async ({ say }) => { await say('saglam', 3, 60); await say('saglam', 2, 40); await say('saglam', -2, 30); })).son, once(60), 'son sayım tümüyle geri alındı');
      assert.equal((await sonSayim(async ({ say }) => { await say('saglam', 3, 60); await say('saglam', 4, 40); await say('saglam', -1, 30); })).son, once(40), 'bir kısmı geri alındı');
      assert.equal((await sonSayim(async ({ say }) => { await say('saglam', 3, 60); await say('saglam', 2, 40); await say('saglam', -3, 30); })).son, once(60), 'geri alma öncekine taştı');
      assert.equal((await sonSayim(async ({ say }) => { await say('saglam', 3, 60); await say('saglam', -3, 50); await say('saglam', 1, 20); })).son, once(20), 'geri almadan sonra yeni sayım');
    });

    test('bütün sayımlar geri alınınca sayım yoktur, uyarı çalışmanın başından sayar', async () => {
      assert.deepEqual(await sonSayim(async ({ say }) => { await say('saglam', 3, 60); await say('saglam', -3, 40); }), { son: null, uyari: once(600) });
    });

    test('hurda sayımdır ve kendi geri alınmasıyla düşer; kalite kararı ve geçmiş giriş sayım değildir', async () => {
      assert.equal((await sonSayim(async ({ say }) => { await say('saglam', 3, 60); await say('hurda', 1, 20); })).son, once(20));
      assert.equal((await sonSayim(async ({ say }) => { await say('saglam', 3, 60); await say('hurda', 1, 20); await say('hurda', -1, 10); })).son, once(60));
      assert.equal((await sonSayim(async ({ say }) => { await say('saglam', 3, 60); await say('red', 2, 5, { karar: true }); await say('saglam', -1, 5, { karar: true }); })).son, once(60));
      assert.equal((await sonSayim(async ({ say }) => { await say('saglam', 3, 60); await say('saglam', 2, 5, { gecmis: true }); })).son, once(60));
    });

    test('hatalı ayırma sayımdır; iptal edilince önceki sayıma döner', async () => {
      const ayir = async (e: { id: number; isEmriId: number }): Promise<void> => {
        await a.sahip.sorgu(
          `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, kisi_id, zaman) VALUES ($1, $2, $1, $2, $3, 1, $4, $5)`,
          [e.id, e.isEmriId, a.hurdaNedeniId, a.yonetici.id, once(15)]);
      };
      assert.equal((await sonSayim(async ({ say, e }) => { await say('saglam', 3, 60); await ayir(e); })).son, once(15));
      assert.equal((await sonSayim(async ({ say, e }) => {
        await say('saglam', 3, 60);
        await ayir(e);
        await a.sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = $2, iptal_kisi_id = $3 WHERE is_emri_id = $1', [e.isEmriId, once(10), a.yonetici.id]);
      })).son, once(60));
    });

    test('hurda kalan adetten düşer: 5 sağlam, 2 hurda sayılan işte kalan 7 eksiktir', async () => {
      const y = await a.yerKur();
      const e = await a.emirAc(y);
      await a.baslat(e, y);
      const isi = async () => (await a.panoAt(SIMDI)).isler.find((i) => i.isEmriId === e.isEmriId)!;
      const ilk = await isi();
      assert.equal(ilk.kalan, ilk.adet);
      await a.sayimYaz(e, y, 'saglam', 5, once(20));
      await a.sayimYaz(e, y, 'hurda', 2, once(10));
      const s = await isi();
      assert.deepEqual([s.biten, s.kalan], [5, ilk.adet - 7]);
    });

    test('gece yarısı sayımı ve işin başlangıcını kesmez: 23.50 sayımı 00.30 okumasında, üç günden eski iş kendi başlangıcıyla gelir', async () => {
      const y = await a.yerKur();
      const e = await a.emirAc(y);
      await a.baslat(e, y);
      await a.tasi(e, saat(480, '2026-11-04'));
      await a.sayimYaz(e, y, 'saglam', 2, saat(-10));
      const p = await a.panoAt(Date.parse(saat(30)));
      assert.deepEqual([a.sahasi(p, y.makineId).sonSayim, a.sahasi(p, y.makineId).sayimsizBeri, a.durumu(p, y.makineId).beri], [saat(-10), null, saat(480, '2026-11-04')]);
    });

    test('uyarı planlı duruşu, ayarı ve makinede yeni başlayan işi bilir', async () => {
      const [molali, ayarli, yeni] = [await a.yerKur(), await a.yerKur(), await a.yerKur()];
      const [m, u, eski, sonraki] = [await a.emirAc(molali), await a.emirAc(ayarli, { ayarDk: '180' }), await a.emirAc(yeni), await a.emirAc(yeni)];
      await a.baslat(m, molali); await a.tasi(m, once(110));
      await a.sahip.sorgu("INSERT INTO vardiya_planli_durus (baslik, durus_nedeni_id, kapsam, istasyon_id, baslangic, bitis, yazan_id) VALUES ('ORN toplantı', $1, 'istasyon', $2, $3, $4, $5)", [a.planliNeden, molali.istasyonId, once(60), once(30), a.yonetici.id]);
      await a.baslat(u, ayarli); await a.tasi(u, once(100));
      await a.baslat(eski, yeni); await a.tasi(eski, once(400)); await a.sayimYaz(eski, yeni, 'saglam', 1, once(180));
      await a.tx((db) => emirDuraklat(db, a.yonetici, eski.id, undefined, eski.isEmriId)); await a.tasi(eski, once(400), once(20));
      await a.baslat(sonraki, yeni); await a.tasi(sonraki, once(10));
      const p = await a.panoAt(SIMDI);
      assert.deepEqual([molali, ayarli, yeni].map((y) => [a.durumu(p, y.makineId).durum, a.sahasi(p, y.makineId).sayimsizBeri]), [['calisiyor', null], ['calisiyor', null], ['calisiyor', null]]);
      assert.equal(a.sahasi(p, yeni.makineId).sonSayim, null, 'önceki işin sayımı yeni işin değildir');
      const sonra = await a.panoAt(SIMDI + 10 * 60_000);
      assert.equal(a.sahasi(sonra, molali.makineId).sayimsizBeri, once(110), 'mola düşüldükten sonra 90 dakika doldu');
    });

    test('vardiyanın molası sayımsız süreye katılmaz: 11.05 sayımı molada uyarmaz, 90 çalışma dakikası dolunca uyarır', async () => {
      const m = await a.merkezKur();
      const y = await a.yerKur(m);
      const vardiya = await a.vardiyaKur('08:00', '18:00');
      await a.merkezVardiyasi(m, vardiya);
      await a.sahip.sorgu("INSERT INTO vardiya_molasi (vardiya_id, baslangic, bitis) VALUES ($1, '12:00', '13:00')", [vardiya]);
      const e = await a.emirAc(y);
      await a.baslat(e, y);
      await a.tasi(e, saat(8 * 60));
      await a.sayimYaz(e, y, 'saglam', 2, saat(11 * 60 + 5));
      const uyari = async (dk: number) => a.sahasi(await a.panoAt(Date.parse(saat(dk))), y.makineId).sayimsizBeri;
      assert.deepEqual([await uyari(12 * 60 + 50), await uyari(13 * 60 + 34), await uyari(13 * 60 + 35)], [null, null, saat(11 * 60 + 5)]);
    });
  });

  test('hâl: makinede biri duran biri süren iş varsa süreni; başka makinede devam eden iş ilk makineyi boşa çıkarır; duruş dünden sürer', async () => {
    const [y, iki, gece] = [await a.yerKur(), await a.yerKur(), await a.yerKur()];
    const m2 = await a.makineEkle(iki, 'N');
    const [duran, suren, tasinan, dunku] = [await a.emirAc(y), await a.emirAc(y), await a.emirAc(iki), await a.emirAc(gece)];
    const dur = (e: typeof duran) => a.tx((db) => emirDurdur(db, a.yonetici, e.id, a.plansizNeden, undefined, e.isEmriId));
    await a.baslat(duran, y); await dur(duran); await a.baslat(suren, y);
    await a.baslat(tasinan, iki); await dur(tasinan);
    await a.baslat(dunku, gece); await dur(dunku); await a.tasi(dunku, saat(-120), saat(-20));
    const p = await a.panoAt(Date.now()); // saat-serbest: hâl komutların bıraktığı kayıttan okunur, saate bakmaz
    assert.deepEqual([a.durumu(p, y.makineId).durum, a.durumu(p, y.makineId).isEmriId], ['calisiyor', suren.isEmriId]);
    assert.deepEqual([a.durumu(p, iki.makineId).durum, a.durumu(p, m2).durum], ['durdu', 'is-yok']);
    assert.deepEqual([a.durumu(p, gece.makineId).durum, a.durumu(p, gece.makineId).neden, a.durumu(p, gece.makineId).beri], ['durdu', 'ORN takım bekliyor', saat(-20)]);
    await a.tx((db) => emirDevam(db, a.yonetici, tasinan.id, [m2], undefined, tasinan.isEmriId));
    const q = await a.panoAt(Date.now()); // saat-serbest: hâl komutların bıraktığı kayıttan okunur, saate bakmaz
    assert.deepEqual([a.durumu(q, iki.makineId).durum, a.durumu(q, m2).durum, a.durumu(q, m2).isEmriId], ['is-yok', 'calisiyor', tasinan.isEmriId]);
  });

  test('arıza: elle hâl ya da açık kayıt; her rolde aynı, süresi arızanındır, içeriği kayda bakamayan role gitmez', async () => {
    const [elle, kayitli, cok, bos] = [await a.yerKur(), await a.yerKur(), await a.yerKur(), await a.yerKur()];
    const m2 = await a.makineEkle(cok, 'N');
    const e = await a.emirAc(elle);
    await a.baslat(e, elle); await a.tasi(e, once(300));
    await a.makineHali(elle.makineId, 'ariza', once(45));
    await a.arizaBelgesi('ups-a1', { st: kayitli.kod, title: 'ORN gizli başlık', openedAt: Date.parse(once(70)), openedBy: 'ORN gizli kişi' });
    await a.arizaBelgesi('ups-a2', { st: cok.kod, title: 'ORN gizli başlık', openedAt: Date.parse(once(30)) });
    await a.arizaBelgesi('ups-a3', { st: bos.kod, title: 'ORN gizli başlık', status: 'done', openedAt: Date.parse(once(30)) });
    const oku = (p: UretimPanosuCevabi) => ({
      haller: [elle.makineId, kayitli.makineId, cok.makineId, m2, bos.makineId].map((m) => { const d = a.durumu(p, m); return [d.durum, d.isEmriId, d.beri]; }),
      istasyonlar: p.saha!.arizaliIstasyonlar, sayi: p.ozet.makine!.arizali,
    });
    const beklenen = {
      haller: [['ariza', e.isEmriId, once(45)], ['ariza', null, once(70)], ['is-yok', null, null], ['is-yok', null, null], ['is-yok', null, null]], istasyonlar: [cok.istasyonId], sayi: 2,
    };
    assert.deepEqual(oku(await a.panoAt(SIMDI)), beklenen);
    for (const islem of ['arkon.planlama', 'arkon.hazirlik', 'arkon.kalite', 'arkon.amir', 'arkon.bakim', 'arkon.yonetici']) {
      const p = await a.panoAt(SIMDI, (await a.kisiKur(`ariza_${islem.replace('arkon.', '')}`, [islem, 'sayfa.arkon'])).kisi);
      assert.deepEqual(oku(p), beklenen, islem);
      if (p.bakim === null) assert.equal(JSON.stringify(p).includes('ORN gizli'), false, `${islem}: arıza kaydının içeriği`);
    }
  });

  test('kişi ayrılır, iş sürer: makinede çalışan yok; bir kişi iki makinede tek satır; bir makinede iki kişi iki ad', async () => {
    const [y, z] = [await a.yerKur(), await a.yerKur()];
    const [b, c] = [await operator([y.istasyonId, z.istasyonId]), await operator([y.istasyonId])];
    const [e, f] = [await a.emirAc(y), await a.emirAc(z)];
    await a.ata('istasyon', y.istasyonId, c.kisi.id);
    await a.ekibe(y.istasyonId, c.kisi.id);
    await a.baslat(e, y, b.kisi); await a.baslat(f, z, b.kisi);
    await a.tx((db) => katil(db, c.kisi, e.id, undefined, e.isEmriId));
    let p = await a.panoAt(Date.now()); // saat-serbest: açık katılımdan okunur
    assert.deepEqual([a.sahasi(p, y.makineId).calisanHali, a.sahasi(p, y.makineId).calisanlar.map((k) => k.id).sort()], ['belli', [b.kisi.id, c.kisi.id].sort()]);
    assert.equal(p.saha!.kisiler.filter((k) => k.id === b.kisi.id).length, 1);
    assert.deepEqual(a.kisisi(p, b.kisi.id)?.isler.map((i) => [i.isEmriId, i.makineId, i.suruyor]).sort(), [[e.isEmriId, y.makineId, true], [f.isEmriId, z.makineId, true]].sort());
    assert.equal(p.isler.find((i) => i.isEmriId === e.isEmriId)!.biten, 0);
    for (const k of [b, c]) await a.tx((db) => katilimAyril(db, k.kisi, e.id, undefined, e.isEmriId));
    p = await a.panoAt(Date.now()); // saat-serbest: açık katılımdan okunur
    assert.deepEqual([a.durumu(p, y.makineId).durum, a.sahasi(p, y.makineId).calisanHali, a.sahasi(p, y.makineId).calisanlar], ['calisiyor', 'yok', []]);
    assert.deepEqual([a.kisisi(p, c.kisi.id)?.hal, a.kisisi(p, c.kisi.id)?.isler], ['vardiya-yok', []], 'atanmış kişi listede kalır');
    assert.deepEqual(a.kisisi(p, b.kisi.id)?.isler.map((i) => i.isEmriId), [f.isEmriId]);
    await a.tx((db) => katilimAyril(db, b.kisi, f.id, undefined, f.isEmriId));
    assert.equal(a.kisisi(await a.panoAt(Date.now()), b.kisi.id), undefined, 'atanmamış kişi işinden ayrılınca listeden çıkar'); // saat-serbest: açık katılımdan okunur
  });

  test('iki makineye bölünmüş iş: iki makine de aynı işi gösterir, kimin hangisinde olduğu bilinmiyorsa yazılmaz', async () => {
    const y = await a.yerKur();
    const m2 = await a.makineEkle(y, 'N');
    const [b, c] = [await operator([y.istasyonId]), await operator([y.istasyonId])];
    const e = await a.emirAc(y);
    await a.baslat(e, y, b.kisi, [y.makineId, m2]);
    await a.tasi(e, once(60));
    await a.sayimYaz(e, y, 'saglam', 2, once(20));
    await a.ekibe(y.istasyonId, c.kisi.id);
    let p = await a.panoAt(SIMDI);
    assert.deepEqual([y.makineId, m2].map((m) => [a.durumu(p, m).isEmriId, a.sahasi(p, m).calisanHali, a.sahasi(p, m).calisanlar.map((k) => k.id), a.sahasi(p, m).sonSayim]), [
      [e.isEmriId, 'belli', [b.kisi.id], once(20)], [e.isEmriId, 'belli', [b.kisi.id], null],
    ]);
    assert.deepEqual(a.kisisi(p, b.kisi.id)?.isler.map((i) => i.makineId), [y.makineId, m2]);
    await a.tx((db) => katil(db, c.kisi, e.id, undefined, e.isEmriId));
    p = await a.panoAt(SIMDI);
    for (const m of [y.makineId, m2]) assert.deepEqual([a.sahasi(p, m).calisanHali, a.sahasi(p, m).calisanlar.length], ['belirsiz', 2]);
    assert.deepEqual(a.kisisi(p, c.kisi.id)?.isler, [{ isEmriId: e.isEmriId, makineId: null, istasyonId: y.istasyonId, suruyor: true }]);
  });

  test('kapsam: başka iş merkezinin makinesi, kişisi ve sayımı gelmez; orada işi açık olan kişi yalnız "başka iş merkezinde" yazar', async () => {
    const digeri = await a.merkezKur();
    const [ic, dis] = [await a.yerKur(), await a.yerKur(digeri)];
    const [gezen, disarili] = [await operator([ic.istasyonId, dis.istasyonId]), await operator([dis.istasyonId])];
    const [e, f] = [await a.emirAc(dis), await a.emirAc(ic)];
    await a.ata('makine', ic.makineId, gezen.kisi.id);
    await a.ata('istasyon', dis.istasyonId, disarili.kisi.id);
    await a.baslat(e, dis, gezen.kisi); await a.tasi(e, once(200));
    await a.baslat(f, ic); await a.tasi(f, once(200));
    const amir = await a.kisiKur('kapsamli_amir', ['arkon.amir', 'sayfa.arkon']);
    await a.kapsamla(amir, a.merkez);
    const p = await a.panoAt(SIMDI, amir.kisi);
    assert.equal(a.durumu(p, ic.makineId).durum, 'calisiyor');
    assert.deepEqual([a.sahasi(p, dis.makineId), a.kisisi(p, disarili.kisi.id)], [undefined, undefined]);
    assert.deepEqual(a.kisisi(p, gezen.kisi.id), { id: gezen.kisi.id, ad: gezen.kisi.ad, gorev: null, hal: 'baska-merkez', isler: [], yerler: [ic.makineKodu] });
    const metin = JSON.stringify(p);
    assert.deepEqual([metin.includes(dis.kod), metin.includes(disarili.kisi.ad)], [false, false]);
    assert.equal(a.kisisi(await a.panoAt(SIMDI), gezen.kisi.id)?.hal, 'iste', 'sınırsız kapsamlı işi görür');
  });

  test('vardiya ve izin: sabahçı listede, akşamcı ve moladaki değil; yarım gün izin yazılmaz; işi açık izinli işte görünür', async () => {
    const m = await a.merkezKur();
    const y = await a.yerKur(m);
    const [sabah, aksam] = [await a.vardiyaKur('08:00', '16:00'), await a.vardiyaKur('16:00', '23:00')];
    for (const v of [sabah, aksam]) await a.merkezVardiyasi(m, v);
    const [bos, aksamci, izinli, yarim, vardiyasiz, izinliCalisan] = [await operator([]), await operator([]), await operator([]), await operator([]), await operator([]), await operator([y.istasyonId])];
    for (const k of [bos, aksamci, izinli, yarim, izinliCalisan]) { await a.ata('istasyon', y.istasyonId, k.kisi.id); await a.kisiVardiyasi(k.kisi.id, k === aksamci ? aksam : sabah); }
    const vardiyasizYer = await a.yerKur();
    await a.ata('makine', vardiyasizYer.makineId, vardiyasiz.kisi.id);
    await a.izinYaz(izinli.kisi.id, GUN, { tur: 'Hastalık / rapor' });
    await a.izinYaz(yarim.kisi.id, GUN, { gunSayisi: 0.5 });
    await a.izinYaz(izinliCalisan.kisi.id, GUN);
    const e = await a.emirAc(y);
    await a.baslat(e, y, izinliCalisan.kisi); await a.tasi(e, once(30));
    const p = await a.panoAt(SIMDI);
    assert.deepEqual([bos, aksamci, izinli, yarim, vardiyasiz, izinliCalisan].map((k) => a.kisisi(p, k.kisi.id)?.hal), ['acik-is-yok', undefined, 'bugun-yok', 'acik-is-yok', 'vardiya-yok', 'iste']);
    assert.equal(/Hastalık|rapor|Yıllık/.test(JSON.stringify(p.saha)), false, 'izin türü');
    // Mola: açık işi olmayan yazılmaz, izinli ve çalışan yazılır.
    await a.sahip.sorgu("INSERT INTO vardiya_molasi (vardiya_id, baslangic, bitis) VALUES ($1, '13:00', '13:30')", [sabah]);
    const molada = await a.panoAt(Date.parse(saat(13 * 60 + 10)));
    assert.deepEqual([bos, izinli, izinliCalisan].map((k) => a.kisisi(molada, k.kisi.id)?.hal), [undefined, 'bugun-yok', 'iste']);
    // 17.00: sabahçı gitti, akşamcı geldi; işi açık kalan sürer.
    const q = await a.panoAt(Date.parse(saat(17 * 60)));
    assert.deepEqual([bos, aksamci, izinli, izinliCalisan].map((k) => a.kisisi(q, k.kisi.id)?.hal), [undefined, 'acik-is-yok', undefined, 'iste']);
  });

  test('gece vardiyası: ertesi gün başlayan izin vardiya bitene kadar yazılmaz; vardiyasız gecede makine "vardiya dışı", süresizdir', async () => {
    const [geceMerkezi, gunduzMerkezi] = [await a.merkezKur(), await a.merkezKur()];
    const [g, s] = [await a.yerKur(geceMerkezi), await a.yerKur(gunduzMerkezi)];
    const [gece, sabah] = [await a.vardiyaKur('22:00', '06:00'), await a.vardiyaKur('08:00', '16:00')];
    await a.merkezVardiyasi(geceMerkezi, gece); await a.merkezVardiyasi(gunduzMerkezi, sabah);
    const [k, sabahci] = [await operator([]), await operator([])];
    await a.ata('makine', g.makineId, k.kisi.id); await a.kisiVardiyasi(k.kisi.id, gece);
    await a.ata('makine', s.makineId, sabahci.kisi.id); await a.kisiVardiyasi(sabahci.kisi.id, sabah);
    await a.izinYaz(k.kisi.id, GUN);
    const e = await a.emirAc(s);
    await a.baslat(e, s); await a.tx((db) => emirDurdur(db, a.yonetici, e.id, a.plansizNeden, undefined, e.isEmriId)); await a.tasi(e, once(900), once(800));
    const p = await a.panoAt(Date.parse(saat(30)));
    assert.equal(a.kisisi(p, k.kisi.id)?.hal, 'acik-is-yok', 'dün 22.00 vardiyası sürüyor, izin bugün başlıyor');
    assert.equal(a.kisisi(await a.panoAt(Date.parse(saat(23 * 60))), k.kisi.id)?.hal, 'bugun-yok');
    assert.equal(a.kisisi(p, sabahci.kisi.id), undefined);
    assert.equal(a.durumu(p, s.makineId).durum, 'durdu', 'duran iş vardiya dışında da durur');
    await a.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = now(), saglam_adet = 20 WHERE id = $1", [e.isEmriId]);
    const d = a.durumu(await a.panoAt(Date.parse(saat(30))), s.makineId);
    assert.deepEqual([d.durum, d.beri, a.durumu(await a.panoAt(SIMDI), s.makineId).durum], ['vardiya-disi', null, 'is-yok']);
  });

  test('kişisiz başlayan iş: makine çalışıyor, kişi bilinmiyor; o makineye atanan "bilinmiyor", işte sayılmaz', async () => {
    const y = await a.yerKur();
    const k = await operator([]);
    await a.ata('makine', y.makineId, k.kisi.id);
    const e = await a.emirAc(y);
    await a.baslat(e, y);
    await a.sahip.sorgu('DELETE FROM uretim_emirleri_katilim WHERE is_emri_id = $1', [e.isEmriId]);
    const p = await a.panoAt(Date.now()); // saat-serbest: açık kullanımdan okunur, kişinin vardiyası yazılmamıştır
    assert.deepEqual([a.durumu(p, y.makineId).durum, a.sahasi(p, y.makineId).calisanHali, a.kisisi(p, k.kisi.id)?.hal, a.kisisi(p, k.kisi.id)?.isler], ['calisiyor', 'bilinmiyor', 'bilinmiyor', []]);
  });

  test('makinesiz istasyon aynı kuralla: süren iş, kişisi ve son sayımı', async () => {
    const y = await a.yerKur();
    await a.sahip.sorgu('UPDATE makine SET aktif = false WHERE id = $1', [y.makineId]);
    const e = await a.emirAc(y, { kisiyle: true });
    await a.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = $1', [e.isEmriId, y.istasyonId]);
    const satir = (p: UretimPanosuCevabi) => p.saha!.istasyonlar.find((i) => i.istasyonId === y.istasyonId);
    assert.equal(satir(await a.panoAt(SIMDI))?.durum, 'is-yok');
    await a.tx((db) => emirBaslat(db, a.yonetici, e.id, [], undefined, e.isEmriId));
    await a.tasi(e, once(200));
    await a.sayimYaz(e, y, 'saglam', 1, once(100));
    const s = satir(await a.panoAt(SIMDI));
    assert.deepEqual([s?.durum, s?.isEmriId, s?.beri, s?.sonSayim, s?.sayimsizBeri, s?.calisanlar.map((k) => k.id)], ['calisiyor', e.isEmriId, once(200), once(100), once(100), [a.yonetici.id]]);
  });

  test('proje adı yalnız projeleri okuyana; projesiz emir listede yok', async () => {
    const y = await a.yerKur();
    const [e, projesiz] = [await a.emirAc(y), await a.emirAc(y)];
    await a.sahip.sorgu('UPDATE uretim_emri SET proje_id = NULL WHERE id = $1', [projesiz.id]);
    const amir = await a.kisiKur('projesiz_amir', ['arkon.amir', 'sayfa.arkon']);
    const [hepsi, dar] = [await a.panoAt(SIMDI), await a.panoAt(SIMDI, amir.kisi)];
    const proje = (p: UretimPanosuCevabi, id: number) => p.saha!.projeler.find((x) => x.emirId === id);
    assert.deepEqual([proje(hepsi, e.id), proje(dar, e.id)], [{ emirId: e.id, kod: 'ORN.UPS', ad: 'ORN proje adı' }, { emirId: e.id, kod: 'ORN.UPS', ad: null }]);
    assert.equal(proje(hepsi, projesiz.id), undefined);
    assert.equal(JSON.stringify(dar).includes('ORN proje adı'), false);
  });

  test('cevabın kişi alanları: süre, sayım, izin nedeni ve sıralama yoktur', async () => {
    const y = await a.yerKur();
    const e = await a.emirAc(y);
    await a.baslat(e, y);
    const ham = (await a.cagir(a.cerez, '/arkon/uretim-panosu')).json<UretimPanosuCevabi>();
    const k = ham.saha!.kisiler.find((x) => x.id === a.yonetici.id)!;
    assert.deepEqual(Object.keys(k).sort(), ['ad', 'gorev', 'hal', 'id', 'isler', 'yerler']);
    assert.deepEqual(Object.keys(k.isler[0]!).sort(), ['isEmriId', 'istasyonId', 'makineId', 'suruyor']);
    assert.deepEqual(Object.keys(ham.saha!).sort(), ['arizaliIstasyonlar', 'istasyonlar', 'kisiler', 'makineler', 'projeler', 'sessizIstasyonlar']);
  });

  describe('tezgâh sinyali', () => {
    const okuma = (cihaz: string, an: string, durum = 'calisiyor') => a.sahip.sorgu(
      `INSERT INTO tezgah_okuma (cihaz_adi, durum, ogeler, okundu) VALUES ($1, $2, '[]', $3)
       ON CONFLICT (cihaz_adi) DO UPDATE SET durum = EXCLUDED.durum, okundu = EXCLUDED.okundu`, [cihaz, durum, an]);
    const esle = (cihaz: string, makineId: number) => a.sahip.sorgu('INSERT INTO tezgah_makine_esleme (cihaz_adi, makine_id, degistiren_kisi_id) VALUES ($1, $2, $3)', [cihaz, makineId, a.yonetici.id]);
    const smartes = async (kod: string, makineId: number, no: number, an: string) => {
      await a.sahip.sorgu("INSERT INTO smartes_esleme (tur, tmi_id, smartes_kod, guncelleyen_kisi_id) VALUES ('makine', $1, $2, $3)", [makineId, kod, a.yonetici.id]);
      await a.sahip.sorgu("INSERT INTO smartes_makine_durumu (makine_kodu, smartes_makine_id, durum, durum_baslangic, okundu) VALUES ($1, $2, 'calisiyor', $3, $3)", [kod, no, an]);
    };
    const hali = async (y: Yer, k?: Kullanici): Promise<[string, boolean]> => { const p = await a.panoAt(SIMDI, k); return [a.durumu(p, y.makineId).durum, a.sahasi(p, y.makineId).tezgahCalisiyor]; };

    test('açık işi olmayan makinede taze okuma "kayıtsız çalışıyor"dur; bağsız, duran ve eskimiş okuma hiçbir şey yazmaz; bir okuma kaçınca kutu değişmez', async () => {
      const y = await a.yerKur();
      // Okuma turu 5 saniyede birdir; iki turdan eski okuma eskimiştir.
      const saniyeOnce = (sn: number): string => new Date(SIMDI - sn * 1000).toISOString();
      await okuma('UPS-T1', once(0));
      assert.deepEqual(await hali(y), ['is-yok', false], 'eşleme yok');
      await esle('UPS-T1', y.makineId);
      assert.deepEqual(await hali(y), ['kayitsiz', true]);
      await okuma('UPS-T1', saniyeOnce(6));
      assert.deepEqual(await hali(y), ['kayitsiz', true], 'bir okuma kaçtı');
      await okuma('UPS-T1', saniyeOnce(15));
      assert.deepEqual(await hali(y), ['is-yok', false], 'eskimiş okuma');
      await okuma('UPS-T1', once(0), 'bekliyor');
      assert.deepEqual(await hali(y), ['is-yok', false], 'duran tezgâh');
    });

    test('SmartES okuması da sayılır, 5 dakikadan eskisi sayılmaz', async () => {
      const [taze, eski] = [await a.yerKur(), await a.yerKur()];
      await smartes('UPS-S1', taze.makineId, 901, once(4));
      await smartes('UPS-S2', eski.makineId, 902, once(6));
      assert.deepEqual([await hali(taze), await hali(eski)], [['kayitsiz', true], ['is-yok', false]]);
    });

    test('duran iş duran kalır, tezgâhın çalıştığı ayrıca bildirilir; süren işte hâl değişmez', async () => {
      const [duran, suren] = [await a.yerKur(), await a.yerKur()];
      const [e, f] = [await a.emirAc(duran), await a.emirAc(suren)];
      await a.baslat(e, duran);
      await a.tx((db) => emirDurdur(db, a.yonetici, e.id, a.plansizNeden, undefined, e.isEmriId));
      await a.baslat(f, suren);
      for (const [cihaz, y] of [['UPS-T2', duran], ['UPS-T3', suren]] as const) { await okuma(cihaz, once(0)); await esle(cihaz, y.makineId); }
      assert.deepEqual([await hali(duran), await hali(suren)], [['durdu', true], ['calisiyor', true]]);
    });

    test('kapsam: başka iş merkezinin sinyali gelmez', async () => {
      const [ic, dis] = [await a.yerKur(), await a.yerKur(await a.merkezKur())];
      const amir = await a.kisiKur('sinyal_amiri', ['arkon.amir', 'sayfa.arkon']);
      await a.kapsamla(amir, a.merkez);
      for (const [cihaz, y] of [['UPS-T4', ic], ['UPS-T5', dis]] as const) { await okuma(cihaz, once(0)); await esle(cihaz, y.makineId); }
      const p = await a.panoAt(SIMDI, amir.kisi);
      assert.equal(a.sahasi(p, ic.makineId).tezgahCalisiyor, true);
      assert.equal(p.saha!.makineler.some((m) => m.makineId === dis.makineId), false);
    });

    test('okuyucu hata verirse pano sinyalsiz açılır; sorgu hatası asıl nedeniyle döner', async () => {
      const y = await a.yerKur();
      await okuma('UPS-T6', once(0));
      await esle('UPS-T6', y.makineId);
      makineSinyaliOkuyucusuKaydet(() => Promise.reject(new Error('okuma ayarı bozuk')));
      try {
        assert.deepEqual(await hali(y), ['is-yok', false]);
        makineSinyaliOkuyucusuKaydet(async (db) => { await db.sorgu('SELECT 1 / 0'); return []; });
        await assert.rejects(hali(y), { code: '22012' });
      } finally { istasyonlarBaglari().find((b) => b.ad.startsWith('tezgâh ve SmartES sinyali'))!.kur(); }
      assert.deepEqual(await hali(y), ['kayitsiz', true]);
    });
  });

  describe('terminalden haber', () => {
    const bagla = async (y: Yer): Promise<string> => { const cihaz = randomUUID(); await sorgular.cihazBagiEkle(a.sahip, cihaz, y.istasyonId, null, a.yonetici.id); return cihaz; };
    const haber = (cihaz: string, dk: number, k: Kullanici = a.yonetici) => a.tx((db) => terminalHaberiYaz(db, k, cihaz, SIMDI - dk * 60_000));
    const sessizMi = async (y: Yer, k?: Kullanici): Promise<boolean> => (await a.panoAt(SIMDI, k)).saha!.sessizIstasyonlar.includes(y.istasyonId);
    const satirlari = (cihaz: string) => a.sahip.sorgu<{ an: string }>('SELECT son_gorulme::text AS an FROM arkon_terminal_haberi WHERE cihaz = $1', [cihaz]);
    const isli = async (yer?: Promise<Yer>): Promise<Yer> => { const y = await (yer ?? a.yerKur()); await a.baslat(await a.emirAc(y), y); return y; };

    test('açık işi olan istasyonun terminalleri 20 dakika susunca yazar; biri konuşuyorsa, iş yoksa ya da hiç haber gelmediyse yazmaz', async () => {
      const [y, issiz, habersiz] = [await isli(), await a.yerKur(), await isli()];
      const [eski, yeni] = [await bagla(y), await bagla(y)];
      await bagla(habersiz);
      await haber(eski, 20);
      await haber(await bagla(issiz), 20);
      assert.deepEqual([await sessizMi(y), await sessizMi(issiz), await sessizMi(habersiz)], [true, false, false]);
      await haber(yeni, 15);
      assert.equal(await sessizMi(y), false);
    });

    test('vardiyası biten istasyonda işi açık kalsa da yazılmaz; vardiya içinde yazılır', async () => {
      const m = await a.merkezKur();
      await a.merkezVardiyasi(m, await a.vardiyaKur('08:00', '17:00'));
      const y = await isli(a.yerKur(m));
      const cihaz = await bagla(y);
      const gun = (dk: number) => Date.parse(saat(dk));
      await a.tx((db) => terminalHaberiYaz(db, a.yonetici, cihaz, gun(15 * 60)));
      const yazdi = async (dk: number) => (await a.panoAt(gun(dk))).saha!.sessizIstasyonlar.includes(y.istasyonId);
      assert.deepEqual([await yazdi(16 * 60), await yazdi(17 * 60 + 30)], [true, false]);
    });

    test('akşam kapanan tablet ertesi sabah vardiya başında hemen yazılmaz; 20 dakikada açılmazsa yazılır', async () => {
      const m = await a.merkezKur();
      await a.merkezVardiyasi(m, await a.vardiyaKur('08:00', '17:00'));
      const y = await isli(a.yerKur(m));
      const cihaz = await bagla(y);
      const gun = (dk: number) => Date.parse(saat(dk));
      await a.tx((db) => terminalHaberiYaz(db, a.yonetici, cihaz, gun(17 * 60 - 24 * 60)));
      const yazdi = async (dk: number) => (await a.panoAt(gun(dk))).saha!.sessizIstasyonlar.includes(y.istasyonId);
      assert.deepEqual([await yazdi(8 * 60 + 1), await yazdi(8 * 60 + 19), await yazdi(8 * 60 + 20)], [false, false, true]);
    });

    test('başka istasyona bağlanan tablet eski istasyonu susturmaz; başka iş merkezinin istasyonu gelmez', async () => {
      const [ilk, sonra, dis] = [await isli(), await isli(), await isli(a.yerKur(await a.merkezKur()))];
      const cihaz = await bagla(ilk);
      await sorgular.cihazBagiEkle(a.sahip, cihaz, sonra.istasyonId, null, a.yonetici.id);
      await haber(cihaz, 60);
      await haber(await bagla(dis), 60);
      const amir = await a.kisiKur('haber_amiri', ['arkon.amir', 'sayfa.arkon']);
      await a.kapsamla(amir, a.merkez);
      assert.deepEqual([await sessizMi(ilk), await sessizMi(sonra), await sessizMi(dis)], [false, true, true]);
      assert.deepEqual([await sessizMi(sonra, amir.kisi), await sessizMi(dis, amir.kisi)], [true, false]);
    });

    test('yalnız istasyona bağlı cihaz ve terminali açabilen kişi yazar; saat beş dakikaya iner, geri gitmez, tek satır kalır', async () => {
      const y = await a.yerKur();
      const [cihaz, bagsiz] = [await bagla(y), randomUUID()];
      const depocu = await a.kisiKur('haber_depo', ['sayfa.stok']);
      await haber(bagsiz, 0);
      await haber(cihaz, 0, depocu.kisi);
      assert.deepEqual([await satirlari(bagsiz), await satirlari(cihaz)], [[], []]);
      for (const dk of [7, 1, 30]) await haber(cihaz, dk);
      const l = await satirlari(cihaz);
      assert.deepEqual(l.map((s) => Date.parse(s.an)), [SIMDI - 5 * 60_000]);
    });

    test('uçtan: nabız haberi taşır, terminal kimliği nabız tablolarına girmez; biçimi bozuk kimlik ve arkon hatası nabzı düşürmez', async () => {
      const cihaz = await bagla(await a.yerKur());
      const govde = { surum: '1', kuyruk: null, sonEsitlemeSn: null, jsHata: 0 };
      const nabiz = async (terminal: string, k: string) => { const c = await a.cagir(k, '/oturum/nabiz', { ...govde, terminal }); return [c.statusCode, c.json<{ yazildi: boolean }>().yazildi]; };
      const [ilk, ikinci, ucuncu] = [await operator([]), await operator([]), await operator([])];
      assert.deepEqual(await nabiz(cihaz, ilk.cerez), [200, true]);
      const [satir] = await satirlari(cihaz);
      assert.equal(Date.parse(satir!.an) % 300_000, 0);
      const nabizlar = await a.sahip.sorgu<{ satir: string }>('SELECT to_jsonb(n)::text AS satir FROM oturum_cihaz_nabzi n UNION ALL SELECT to_jsonb(g)::text FROM oturum_cihaz_nabzi_gunluk g');
      assert.ok(nabizlar.length >= 2);
      assert.equal(nabizlar.some((n) => n.satir.includes(cihaz)), false);
      const defter = await a.sahip.sorgu("SELECT 1 FROM denetim_kaydi WHERE yol LIKE '%nabiz%' OR govde::text LIKE '%' || $1 || '%'", [cihaz]);
      assert.deepEqual(defter, []);
      // Aynı oturumun sık nabzı yazılmaz ama haberi geçer.
      await a.sahip.sorgu('DELETE FROM arkon_terminal_haberi WHERE cihaz = $1', [cihaz]);
      assert.deepEqual(await nabiz(cihaz, ilk.cerez), [200, false]);
      assert.equal((await satirlari(cihaz)).length, 1);
      assert.deepEqual(await nabiz('bozuk kimlik', ikinci.cerez), [200, true]);
      await a.sahip.sorgu('ALTER TABLE arkon_terminal_haberi RENAME TO arkon_terminal_haberi_x');
      try { assert.deepEqual(await nabiz(cihaz, ucuncu.cerez), [200, true]); } finally { await a.sahip.sorgu('ALTER TABLE arkon_terminal_haberi_x RENAME TO arkon_terminal_haberi'); }
    });
  });

  // Okumanın sonucu ve attığı sorgu sayısı.
  const sayarak = <T>(oku: (db: Db) => Promise<T>): Promise<[T, number]> => a.vt.okumaTx(async (db) => {
    let n = 0;
    const sayan = new Proxy(db, {
      get: (h, ad, alici) => {
        const d = Reflect.get(h, ad, alici) as unknown;
        if (typeof d !== 'function') return d;
        return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      },
    });
    return [await oku(sayan), n];
  });

  test('sorgu sayısı makine, iş ve kişi sayısıyla büyümez', async () => {
    const say = async (): Promise<[number, number]> => { const [p, n] = await sayarak((db) => uretimPanosu(db, a.yonetici, SIMDI)); return [p.saha!.kisiler.length, n]; };
    const doldur = async (): Promise<void> => {
      const y = await a.yerKur();
      const [isli, atanan] = [await operator([y.istasyonId]), await operator([])];
      await a.ata('makine', y.makineId, atanan.kisi.id);
      await a.baslat(await a.emirAc(y), y, isli.kisi);
    };
    await doldur();
    const [kisiOnce, once_] = await say();
    for (let i = 0; i < 4; i += 1) await doldur();
    const [kisiSonra, sonra] = await say();
    assert.equal(kisiSonra, kisiOnce + 8);
    assert.equal(sonra, once_, `${String(once_)} -> ${String(sonra)} sorgu`);
  });

  describe('ayrıntı: makinenin çizelgesi ve işin adımları', () => {
    const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => a.tx(f);
    const komut = (e: { id: number; isEmriId: number }, makineler: number[]) => ({
      baslat: (an: string) => tx((db) => emirBaslat(db, a.yonetici, e.id, makineler, an, e.isEmriId)),
      durdur: (an: string, neden = a.plansizNeden) => tx((db) => emirDurdur(db, a.yonetici, e.id, neden, an, e.isEmriId)),
      duraklat: (an: string) => tx((db) => emirDuraklat(db, a.yonetici, e.id, an, e.isEmriId)),
      devam: (an: string, yer = makineler) => tx((db) => emirDevam(db, a.yonetici, e.id, yer, an, e.isEmriId)),
    });
    const cizelge = (simdi: number, makineId: number, k: Kullanici = a.yonetici): Promise<MakineCizelgesi> => a.vt.okumaTx(async (db) => makineCizelgesi.parse(await makineninCizelgesi(db, k, makineId, simdi)));
    const adimlar = (isEmriId: number, k: Kullanici = a.yonetici): Promise<IsAdimlari> => a.vt.okumaTx(async (db) => isAdimlari.parse(await isinAdimlari(db, k, isEmriId)));
    // Günün dakikası; dün eksi yazılır.
    const dk = (z: string | null): number | null => (z === null ? null : (Date.parse(z) - tesisGunBasi(GUN)) / 60_000);
    const oku = (c: MakineCizelgesi) => ({ seritler: c.seritler.map((s) => [s.hal, dk(s.bas), dk(s.bit)]), duruslar: c.duruslar.map((d) => [d.hal, dk(d.bas), dk(d.bit), d.neden]) });

    test('bugün iki kez durup devam eden iş: iki duruş; duraklatma turuncu; süren duruş kartla aynı; komşu makinede iz yok', async () => {
      const y = await a.yerKur();
      const m2 = await a.makineEkle(y, 'N');
      const [e, komsu] = [await a.emirAc(y), await a.emirAc(y)];
      const [k, n] = [komut(e, [y.makineId]), komut(komsu, [m2])];
      await k.baslat(saat(480)); await n.baslat(saat(470));
      await k.durdur(saat(540)); await k.devam(saat(570));
      await k.durdur(saat(600), a.planliNeden); await k.devam(saat(615));
      await k.duraklat(saat(660)); await k.devam(saat(670));
      await k.durdur(saat(700));
      const c = oku(await cizelge(SIMDI, y.makineId));
      assert.deepEqual(c.duruslar, [['durdu', 540, 570, 'ORN takım bekliyor'], ['planli-durus', 600, 615, 'ORN mola'], ['durakli', 660, 670, null], ['durdu', 700, null, 'ORN takım bekliyor']]);
      assert.deepEqual(c.seritler, [
        ['calisti', 480, 540], ['durdu', 540, 570], ['calisti', 570, 600], ['planli-durus', 600, 615], ['calisti', 615, 660], ['durakli', 660, 670], ['calisti', 670, 700], ['durdu', 700, OGLE],
      ]);
      assert.deepEqual(oku(await cizelge(SIMDI, m2)), { seritler: [['calisti', 470, OGLE]], duruslar: [] }, 'komşu makine durmadı');
      const d = a.durumu(await a.panoAt(SIMDI), y.makineId);
      assert.deepEqual([d.durum, dk(d.beri), d.neden], ['durdu', 700, 'ORN takım bekliyor'], 'kart ile aynı hâl, başlangıç ve neden');
      // Neden sonradan düzeltilir.
      const olay = await a.ekle("SELECT id FROM uretim_olayi WHERE is_emri_id = $1 AND olay = 'durdur' ORDER BY zaman LIMIT 1", [e.isEmriId]);
      await a.sahip.sorgu("INSERT INTO uretim_olayi_duzeltmesi (olay_id, durus_nedeni_id, yazan_kisi_id, gerekce) VALUES ($1, $2, $3, 'ORN')", [olay, a.planliNeden, a.yonetici.id]);
      assert.deepEqual(oku(await cizelge(SIMDI, y.makineId)).duruslar[0], ['planli-durus', 540, 570, 'ORN mola']);
    });

    test('duruş, makinede başka iş başlayınca ve iş yalnız öteki makinede devam edince biter', async () => {
      const y = await a.yerKur();
      const m2 = await a.makineEkle(y, 'N');
      const [iki, e, f] = [await a.emirAc(y), await a.emirAc(y), await a.emirAc(y)];
      const k = komut(iki, [y.makineId, m2]);
      await k.baslat(saat(400)); await k.durdur(saat(420)); await k.devam(saat(430), [m2]);
      assert.deepEqual(oku(await cizelge(SIMDI, y.makineId)), { seritler: [['calisti', 400, 420], ['durdu', 420, 430]], duruslar: [['durdu', 420, 430, 'ORN takım bekliyor']] });
      const [ilk, sonraki] = [komut(e, [y.makineId]), komut(f, [y.makineId])];
      await ilk.baslat(saat(480)); await ilk.durdur(saat(500)); await sonraki.baslat(saat(520));
      const c = oku(await cizelge(SIMDI, y.makineId));
      assert.deepEqual(c.seritler.slice(2), [['calisti', 480, 500], ['durdu', 500, 520], ['calisti', 520, OGLE]]);
      assert.deepEqual(c.duruslar.slice(1), [['durdu', 500, 520, 'ORN takım bekliyor']], 'listede de biter');
    });

    test('dün 23.40 duruşu 00.30 okumasında gerçek saatiyle; kart aynı başlangıcı verir', async () => {
      const y = await a.yerKur();
      const k = komut(await a.emirAc(y), [y.makineId]);
      await k.baslat(saat(-300)); await k.durdur(saat(-20));
      const c = await cizelge(Date.parse(saat(30)), y.makineId);
      assert.deepEqual([dk(c.bas), oku(c)], [0, { seritler: [['durdu', 0, 30]], duruslar: [['durdu', -20, null, 'ORN takım bekliyor']] }]);
      assert.equal(dk(a.durumu(await a.panoAt(Date.parse(saat(30))), y.makineId).beri), -20);
    });

    test('gece vardiyası sürerken eksen dünden başlar', async () => {
      const m = await a.merkezKur();
      const y = await a.yerKur(m);
      await a.merkezVardiyasi(m, await a.vardiyaKur('22:00', '06:00'));
      const k = komut(await a.emirAc(y), [y.makineId]);
      await k.baslat(saat(-90));
      const c = await cizelge(Date.parse(saat(30)), y.makineId);
      assert.deepEqual([dk(c.bas), oku(c).seritler], [-120, [['calisti', -90, 30]]]);
    });

    test('açık işi olmayan arızalı makinede arıza çizilir, kaydın içeriği gelmez; kaydı olmayan makine boş çizelge verir', async () => {
      const [elle, belgeli, bos] = [await a.yerKur(), await a.yerKur(), await a.yerKur()];
      await a.makineHali(elle.makineId, 'bakim', once(45));
      await a.arizaBelgesi('ups-c1', { st: belgeli.kod, title: 'ORN gizli başlık', openedAt: Date.parse(once(70)), openedBy: 'ORN gizli kişi' });
      assert.deepEqual(oku(await cizelge(SIMDI, elle.makineId)).duruslar, [['bakim', OGLE - 45, null, null]]);
      const c = await cizelge(SIMDI, belgeli.makineId);
      assert.deepEqual([oku(c).duruslar, JSON.stringify(c).includes('gizli')], [[['ariza', OGLE - 70, null, null]], false]);
      assert.deepEqual(oku(await cizelge(SIMDI, bos.makineId)), { seritler: [], duruslar: [] });
    });

    test('planlanan iş: bölünmüş işte makinenin kendi payının saati; öteki makineninki gelmez', async () => {
      const y = await a.yerKur();
      const m2 = await a.makineEkle(y, 'N');
      const [duz, bolunmus] = [await a.emirAc(y), await a.emirAc(y)];
      const yaz = (e: { isEmriId: number }, bas: number, bit: number) => a.sahip.sorgu('INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, $3, $4, $5)', [e.isEmriId, y.makineId, saat(bas), saat(bit), a.yonetici.id]);
      await yaz(duz, 690, 760); await yaz(bolunmus, 760, 1000);
      for (const [no, makineId, bas, bit] of [[1, y.makineId, 760, 800], [2, m2, 780, 1000]] as const) {
        await a.sahip.sorgu('INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, 10, $3, $4, $5)', [bolunmus.isEmriId, no, makineId, saat(bas), saat(bit)]);
      }
      const plan = async (m: number) => (await cizelge(SIMDI, m)).planlar.map((p) => [p.isEmriId, dk(p.bas), dk(p.bit)]);
      assert.deepEqual(await plan(y.makineId), [[duz.isEmriId, OGLE, 760], [bolunmus.isEmriId, 760, 800]]);
      assert.deepEqual(await plan(m2), [[bolunmus.isEmriId, 780, 1000]]);
    });

    test('adımlar: iptal adım gelmez, fasonda gönderilen ve dönen sayılır, biten adımın hedefi uydurulmaz; kişi adı yoktur', async () => {
      const y = await a.yerKur();
      const e = await a.emirAc(y);
      await a.baslat(e, y);
      await a.sayimYaz(e, y, 'saglam', 4, once(10));
      const c = await adimlar(e.isEmriId);
      assert.deepEqual(c.adimlar, [{ isEmriId: e.isEmriId, opNo: 10, ad: 'Freze', yer: y.makineKodu, fason: false, durum: 'calisiyor', biten: 4, adet: 20 }]);
      const adim = (sira: number, ek: { fason?: boolean }) => a.ekle(
        `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, ad, operasyon_tipi_id, istasyon_id, fason_firmasiz, durum, ayar_suresi_dk, birim_sure_dk)
         SELECT uretim_emri_id, $2::int, $2::int * 10, 'ORN adım', operasyon_tipi_id, CASE WHEN $3 THEN NULL ELSE istasyon_id END, $3, $4, CASE WHEN NOT $3 THEN 0 END, CASE WHEN NOT $3 THEN 1 END FROM uretim_emirleri_is_emri WHERE id = $1 RETURNING id`,
        [e.isEmriId, sira, ek.fason === true, 'bekliyor']);
      const [fason, iptal] = [await adim(2, { fason: true }), await adim(3, {})];
      await a.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [iptal]);
      for (const [yon, adet] of [['gidis', 9], ['donus', 6]] as const) {
        await a.sahip.sorgu(`INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, zaman, kisi_id) VALUES ($1, $2, $3, $5, now(), $4)`, [fason, yon, adet, a.yonetici.id, yon === 'donus' ? 0 : null]);
      }
      const d = await adimlar(e.isEmriId);
      assert.deepEqual(d.adimlar.map((x) => [x.opNo, x.yer, x.fason, x.biten, x.adet]), [[10, y.makineKodu, false, 4, 20], [20, null, true, 6, 9]]);
      assert.deepEqual(Object.keys(d.adimlar[0]!).sort(), ['ad', 'adet', 'biten', 'durum', 'fason', 'isEmriId', 'opNo', 'yer']);
      assert.equal(JSON.stringify(d).includes(a.yonetici.ad), false);
      const say = async (): Promise<[number, number]> => { const [x, n] = await sayarak((db) => isinAdimlari(db, a.yonetici, e.isEmriId)); return [x.adimlar.length, n]; };
      const [adimOnce, sorguOnce] = await say();
      for (const sira of [4, 5, 6]) await adim(sira, {});
      assert.deepEqual(await say(), [adimOnce + 3, sorguOnce], 'sorgu sayısı adım sayısıyla büyümez');
      await a.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = now(), saglam_adet = 4 WHERE id = $1", [e.isEmriId]);
      assert.deepEqual((await adimlar(e.isEmriId)).adimlar.slice(0, 2).map((x) => [x.opNo, x.durum, x.biten, x.adet]), [[10, 'tamam', 4, null], [20, 'bekliyor', 6, 9]], 'ayrıntı açıkken biten iş de okunur');
    });

    test('uçlar: kapsam dışı, pasif ve olmayan 404; sayı olmayan kimlik 400; operatör 403; oturumsuz 401', async () => {
      const [ic, dis] = [await a.yerKur(), await a.yerKur(await a.merkezKur())];
      const [e, f] = [await a.emirAc(ic), await a.emirAc(dis)];
      const amir = await a.kisiKur('ayrinti_amiri', ['arkon.amir', 'sayfa.arkon']);
      await a.kapsamla(amir, a.merkez);
      const op = await operator([ic.istasyonId]);
      const durum = async (cerez: string, yol: string) => (await a.cagir(cerez, `/arkon/uretim-panosu/${yol}`)).statusCode;
      const [m, i] = [(id: number | string) => `makineler/${String(id)}`, (id: number | string) => `isler/${String(id)}`];
      assert.deepEqual([await durum(amir.cerez, m(ic.makineId)), await durum(amir.cerez, i(e.isEmriId))], [200, 200]);
      const [mDis, iDis] = [await a.cagir(amir.cerez, `/arkon/uretim-panosu/${m(dis.makineId)}`), await a.cagir(amir.cerez, `/arkon/uretim-panosu/${i(f.isEmriId)}`)];
      const [mYok, iYok] = [await a.cagir(amir.cerez, `/arkon/uretim-panosu/${m(999_999)}`), await a.cagir(amir.cerez, `/arkon/uretim-panosu/${i(999_999)}`)];
      const ileti = (r: typeof mDis) => [r.statusCode, r.json<{ hata: { mesaj: string } }>().hata?.mesaj ?? r.body.replace(/"istekKimligi":"[^"]*"/, '')];
      assert.deepEqual([ileti(mDis), ileti(iDis)], [ileti(mYok), ileti(iYok)], 'kapsam dışı olanla olmayan aynı cevabı alır');
      assert.deepEqual([mDis.statusCode, iDis.statusCode, mDis.body.includes(dis.kod)], [404, 404, false]);
      assert.deepEqual([await durum(a.cerez, m('x')), await durum(a.cerez, i('x'))], [400, 400]);
      assert.deepEqual([await durum(op.cerez, m(ic.makineId)), await durum(op.cerez, i(e.isEmriId))], [403, 403]);
      assert.deepEqual([await durum('', m(ic.makineId)), await durum('', i(e.isEmriId))], [401, 401]);
      await a.sahip.sorgu('UPDATE makine SET aktif = false WHERE id = $1', [ic.makineId]);
      assert.equal(await durum(a.cerez, m(ic.makineId)), 404, 'pasif makine');
    });

    test('sorgu sayısı duruş ve iş sayısıyla büyümez', async () => {
      const y = await a.yerKur();
      const k = komut(await a.emirAc(y), [y.makineId]);
      await k.baslat(saat(480)); await k.durdur(saat(490)); await k.devam(saat(495));
      const [c1, n1] = await sayarak((db) => makineninCizelgesi(db, a.yonetici, y.makineId, SIMDI));
      for (const d of [500, 520, 540]) { await k.durdur(saat(d)); await k.devam(saat(d + 5)); }
      const [c2, n2] = await sayarak((db) => makineninCizelgesi(db, a.yonetici, y.makineId, SIMDI));
      assert.deepEqual([c1.duruslar.length, c2.duruslar.length, n2], [1, 4, n1]);
    });
  });
});
