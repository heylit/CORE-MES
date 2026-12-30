import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KmHataliIncelemeCevabi, KmHataliKararCevabi, KmHataliKararGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { HataliKurulBirimi, KurulKipi } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import type { KmHataliKurulu, KmKurulImzaCevabi, KmKurullarCevabi } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import { malzemeIstegiCevabi, toplamaAyrintiCevabi, uretimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { HataliKarari, TelafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { emirBaslat, emirBitir, onaylananKarariUygula, uretimEmriAc } from '../../uretim-emirleri/disari.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../../test-ortak.ts';
import { formKurulu } from './servis.ts';
import { izleriDenetle } from '../izler/iz-tam-ortak.test.ts';

// 4877: majör ve kritik hatalı parçada kurul imzası (KR maddeleri). Stok ve emir ölçüsü elle yazılmaz: aynı kararın minörde tek kişiyle
// verilmiş hâli referanstır ve test içinde gerçekten koşar.
const PAROLA = 'dogru-parola-1';
const KARARLAR: readonly HataliKarari[] = ['hurda', 'red', 'rework', 'kabul', 'sartli_kabul'];
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'], operator: ['stok.istek'] };
// Kişi, rolü ve ek işlemle aldığı kurul birimleri. Kurul rolleri göçle dağıtılır; burada kurulun kendisi ölçülür.
const KURUL = { kalite: 'kurul-kalite', uretim: 'kurul-uretim', satin: 'kurul-satin-alma', cam: 'kurul-cam', kym: 'kurul-kalite-yonetim', gm: 'kurul-genel-mudur' } as const;
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('hatalı parça kurulu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let hazirlikKonumu = 0;
  let projeId = 0;
  let tip = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const islemVer = (ad: string, islem: string) => o().sahip.sorgu(
    'INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [kisiler.get(ad), `kalite-merkezi.${islem}`, kisiler.get('yonetici')]);
  const islemAl = (ad: string, islem: string) => o().sahip.sorgu('DELETE FROM kisi_islemi WHERE kisi_id = $1 AND islem = $2', [kisiler.get(ad), `kalite-merkezi.${islem}`]);
  async function girisYap(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  // rol null: kişi sistem yöneticisi kalır.
  async function kisiEkle(ad: string, rolKodu: string | null, islemler: readonly string[] = []): Promise<void> {
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const rol = rolKodu === null ? null : await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      if (rol !== null) { await rolAta(db, kisiler.get('yonetici')!, y, rol!.id); await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id); }
      return y;
    }));
    for (const i of islemler) await islemVer(ad, i);
    await girisYap(ad);
  }
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['KRL-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'KRL-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`krl-dnm-${sira}`, tur, sira, JSON.stringify({ id: `krl-dnm-${sira}`, com: { ad: `ORN kalite ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KRM${sira}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`KRS${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KRK${sira}`, 'Tezgah', ist]))!.id;
    return { id: ist, makine };
  }
  const revizyonlar = new Map<number, number>();
  async function emirAc(mm: number, hm: number | number[] | null, makine: number, adimSayisi: number, adet: number): Promise<number> {
    const bilesenler = (hm === null ? [] : Array.isArray(hm) ? hm : [hm]).map((no) => ({ malzemeNo: no, miktar: '1' }));
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const revizyon = revizyonlar.get(mm) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]))!.id;
    revizyonlar.set(mm, revizyon);
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mm, adet, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: Array.from({ length: adimSayisi }, (_, i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `Adım ${String(i + 1)}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: i === 0 ? bilesenler : [],
      })),
    }))).uretimEmriId;
  }
  const malKabul = async (malzemeId: number, miktar: string): Promise<number> => {
    const c = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!.id;
  };
  async function toplaVeBitir(t: ToplamaAyrintiCevabi): Promise<void> {
    let surum = t.toplama.surum;
    for (const a of t.adimlar) {
      const c = await istek<ToplamaAyrintiCevabi>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/adimlar/${a.id}/topla`, { surum });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      surum = c.govde.toplama.surum;
    }
    const k = await istek('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/kapat`, { surum, durum: 'bitti' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
  }
  // Lotlu emir: HM kabulde, istek emre bağlı, hazırlıkta UL doğar, lot istasyona gider ve operatör alır.
  async function istasyondaLot(miktar: string, adet: number, adimSayisi: number) {
    const mm = await kart('mamul');
    const hm = await kart('hammadde');
    const a = await istasyon();
    const e = await emirAc(mm, hm, a.makine, adimSayisi, adet);
    const lt = await malKabul(hm, '40');
    const i = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: hm, miktar, istasyonId: a.id, uretimEmriId: e, not: null, kaynakKimligi: randomUUID() });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    const t = await istek('depo', 'POST', '/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler: [malzemeIstegiCevabi.parse(i.govde).istek.id], hedef: { konumId: hazirlikKonumu } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    await toplaVeBitir(toplamaAyrintiCevabi.parse(t.govde));
    const ul = uretimLotlariCevabi.parse((await istek('depo', 'GET', '/stok/uretim-lotlari')).govde).lotlar.filter((x) => x.uretimEmriId === e && x.malzemeId === hm).sort((p, q) => p.id - q.id).at(-1)!;
    const g = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar, statuId: null, kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a.id }, refakatPartisiId: ul.id, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const al = await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: miktar });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const ulParti = (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [ul.id, hm]))!.id;
    const adim = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no LIMIT 1', [e]))!.id;
    return { mm, hm, a, e, lt, ul, ulParti, adim };
  }
  before(async () => {
    ortam = await testVeritabaniKur('km_hatali_kurul');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('KALITE.KURUL', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KRL-TIP', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KRL-KAL', 'ORN kalite', 'KAL')");
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('KRL-HN', 'ORN neden', 996)");
    // Kurul işlemlerini yalnız bu testin verdiği kişiler taşır.
    await ortam.sahip.sorgu("DELETE FROM rol_islemi WHERE islem LIKE 'kalite-merkezi.kurul-%'");
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    await girisYap('yonetici');
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol, rol);
    await kisiEkle('kalite', 'kalite', [KURUL.kalite]);
    await kisiEkle('uretim', 'uretim_muduru', [KURUL.uretim]);
    await kisiEkle('satin', 'satin_alma', [KURUL.satin]);
    await kisiEkle('cam', 'cam', [KURUL.cam]);
    await kisiEkle('kym', 'operator', [KURUL.kym]);
    await kisiEkle('mudur', 'genel_mudur', [KURUL.gm]);
    await malKabulAlaniCiz(ortam.vt);
    hazirlikKonumu = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HZR', 'ORN hazirlik', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await ayarYaz('stok.uretim-lotu-akisi', true);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  const ayarYaz = (anahtar: string, deger: unknown) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $1, $2::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [anahtar, JSON.stringify(deger)]);

  const kullanici = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;
  type Yol = 'kol' | 'kok';
  async function calisan(yol: Yol, adimSayisi = 2) {
    const adet = yol === 'kol' ? 10 : 5;
    const x = await istasyondaLot(String(adet), adet, adimSayisi);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, $3)', [x.hm, x.e, adet]);
    const k = await kullanici('operator');
    await o().vt.tx((db) => emirBaslat(db, k, x.e, undefined, undefined, undefined, { refakatPartisiId: x.ul.id, gerekce: null }));
    return x;
  }
  type Kurulum = Awaited<ReturnType<typeof calisan>>;
  async function hatali(x: Kurulum, adet: number, emirId = x.e): Promise<number> {
    const c = await istek<{ kayitId: number } & Hata>('operator', 'POST', `/uretim-emirleri/${emirId}/hatali`, { hurdaNedeniKodu: 'KRL-HN', adet, aciklama: 'ORN aciklama' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.kayitId;
  }

  const basla = async (emirId: number, ulId: number | null = null) => {
    const k = await kullanici('operator');
    await o().vt.tx((db) => emirBaslat(db, k, emirId, undefined, undefined, undefined, { refakatPartisiId: ulId, gerekce: ulId === null ? 'ORN gerekce' : null }));
  };
  const bitir = async (emirId: number, adet: number) => { const k = await kullanici('operator'); await o().vt.tx((db) => emirBitir(db, k, emirId, adet)); };
  const emirDurumu = async (e: number) => (await o().vt.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [e]))!.durum;
  const arsiveAl = async (e: number) => istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${e}/arsive-al`,
    { surum: (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e]))!.surum, onay: true });
  // Karar beklerken iptal edilen parti artık oluşmaz (5489); önceden böyle kalmış kayıt da imzada takılmamalı.
  const eskidenIptalKol = async (e: number): Promise<void> => {
    await o().vt.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), surum = surum + 1 WHERE id = $1", [(await kayitlar(e))[0]!.hedef]);
  };
  // İki isteği, üst emrin kilidi arkasında verilen sırayla bekletir: önce gelen önce girer.
  async function sirayla<A, B>(e: number, bir: () => Promise<A>, iki: () => Promise<B>): Promise<[A, B]> {
    let ikisi: Promise<[A, B]> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [e]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const a = bir();
      await kilitteBekleyenler(o().sahip, pid, 1);
      const b = iki();
      await kilitteBekleyenler(o().sahip, pid, 2);
      ikisi = Promise.all([a, b]);
    });
    return ikisi!;
  }

  type KararEki = Partial<Pick<KmHataliKararGovdesi, 'adet' | 'beklenenAdet' | 'inceleme' | 'ciddiyet' | 'ncrKimlik'>> & { kim?: string };
  const kararIste = (kayit: number, karar: HataliKarari, { kim = 'kalite', ...ek }: KararEki = {}) =>
    istek<KmHataliKararCevabi & Hata>(kim, 'POST', `/kalite-merkezi/hatali/${kayit}/karar`, {
      karar, ncrKimlik: randomUUID(), ciddiyet: 'Majör', not: karar === 'sartli_kabul' ? 'ORN sart' : null, ...ek,
    });
  async function kararVer(kayit: number, karar: HataliKarari, ek: KararEki = {}): Promise<KmHataliKararCevabi> {
    const c = await kararIste(kayit, karar, ek);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  }
  const kurulAc = async (kayit: number, karar: HataliKarari, ek: KararEki = {}): Promise<number> => (await kararVer(kayit, karar, ek)).kurul!.id;
  const imza = (kim: string, kurulId: number, birim: HataliKurulBirimi, karar: 'onay' | 'ret' = 'onay', aciklama: string | null = null, kimlik?: string) =>
    istek<KmKurulImzaCevabi & Hata>(kim, 'POST', `/kalite-merkezi/kurullar/${kurulId}/imza`, { birim, karar, aciklama }, kimlik);
  const kurulOku = async (kim: string, id: number): Promise<KmHataliKurulu> => {
    const c = await istek<KmHataliKurulu>(kim, 'GET', `/kalite-merkezi/kurullar/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const listem = async (kim: string, hataliId?: number): Promise<number[]> => {
    const c = await istek<KmKurullarCevabi>(kim, 'GET', `/kalite-merkezi/kurullar${hataliId === undefined ? '' : `?hataliId=${hataliId}`}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.kurullar.map((k) => k.id);
  };
  const cevap = (c: Cevap<Hata>) => [c.durum, c.govde.mesaj];
  const oneri = async (kayit: number) => (await o().vt.tek<{ id: number; surum: number; durum: string }>(
    'SELECT id, surum, durum FROM uretim_emirleri_rework_onerisi WHERE hatali_kaydi_id = $1 ORDER BY id DESC LIMIT 1', [kayit]));
  // 5453: rework kararı planlama onayıyla uygulanır.
  const planlamaOnayi = async (kayit: number): Promise<void> => {
    const { id, surum } = (await oneri(kayit))!;
    const adim = { ad: 'ORN rework', operasyonTipiId: tip, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null };
    const c = await istek<Hata>('planlama_proje', 'POST', `/rework-onerileri/${id}/onayla`, { surum, adim });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const uygula = async (kayit: number, karar: HataliKarari): Promise<void> => {
    await kararVer(kayit, karar, { ciddiyet: 'Minör' });
    if (karar === 'rework') await planlamaOnayi(kayit);
  };
  // Açık imza ve ret kabulü görevleri: kime, hangi birim.
  const gorevler = async (kurulId: number, tur = 'kurul-imza-bekliyor') => (await o().vt.sorgu<{ kim: string; birim: string }>(
    `SELECT k.kullanici_adi AS kim, split_part(b.tekil_anahtar, ':', 3) AS birim FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id
      WHERE b.tur = $2 AND split_part(b.tekil_anahtar, ':', 2) = $1 AND b.okundu IS NULL ORDER BY 2, 1`, [String(kurulId), `kalite-merkezi.${tur}`])).map((r) => `${r.birim}:${r.kim}`);
  const kayitKarari = async (kayit: number) => (await o().vt.tek<{ karar: string | null }>('SELECT karar FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [kayit]))!.karar;
  const ncrSayisi = async (kurulId: number) => (await o().vt.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM kalite_merkezi_belge b JOIN kalite_merkezi_kurul k ON k.ncr_kimlik = b.kimlik WHERE b.koleksiyon = 'ncr' AND b.govde IS NOT NULL AND k.id = $1`, [kurulId]))!.n;
  const imzaSayisi = async (kurulId: number) => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_kurul_imzasi WHERE kurul_id = $1', [kurulId]))!.n;

  const kayitlar = (e: number) => o().vt.sorgu<{ id: number; adet: number; karar: string | null; bolunen: number | null; ilk: number | null; hedef: number }>(
    `SELECT id, adet, karar, bolunen_kayit_id AS bolunen, ilk_adet AS ilk, hedef_emir_id AS hedef FROM uretim_emirleri_hatali_kaydi
      WHERE uretim_emri_id = $1 AND iptal_zamani IS NULL ORDER BY id`, [e]);

  async function sonuc(x: Kurulum) {
    const emirler = (await o().vt.sorgu<{ id: number }>(
      `WITH RECURSIVE z(id) AS (SELECT $1::int UNION SELECT e.id FROM z JOIN uretim_emri e ON e.ust_emir_id = z.id) SELECT id FROM z`, [x.e])).map((r) => r.id);
    const kollar = await o().vt.sorgu<{ kok: boolean; adet: number }>(
      `SELECT e.id = $2 AS kok, e.ust_emir_id = $2 AS "koku", e.adet, e.durum, e.bolunme_sira AS "bolunmeSira", e.birlesme_op_no AS "birlesmeOpNo", e.birlestigi_emir_id IS NOT NULL AS katildi,
              (SELECT json_agg(json_build_array(i.sira, i.op_no, i.ad, i.tur, i.durum, i.saglam_adet, i.istasyon_id IS NOT NULL,
                 (SELECT json_agg(json_build_array(s.tur, s.adet) ORDER BY s.tur, s.adet) FROM (SELECT tur, sum(adet)::int AS adet FROM uretim_sayimi y WHERE y.is_emri_id = i.id GROUP BY tur) s)) ORDER BY i.sira)
                 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id) AS adimlar
         FROM uretim_emri e WHERE e.id = ANY($1::int[]) ORDER BY e.id <> $2, e.adet, e.durum, e.bolunme_sira`, [emirler, x.e]);
    const stok = await o().vt.sorgu(
      `SELECT CASE b.malzeme_id WHEN $1 THEN 'hm' ELSE 'mm' END AS malzeme, k.tur, b.statu_id AS statu, b.kalite_durumu AS kalite, sum(b.miktar)::text AS miktar
         FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id IN ($1, $2) GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4`, [x.hm, x.mm]);
    const hareket = await o().vt.sorgu(
      `SELECT CASE malzeme_id WHEN $1 THEN 'hm' ELSE 'mm' END AS malzeme, tur, cikis_nedeni AS neden, sum(miktar)::text AS miktar
         FROM stok_hareketi WHERE malzeme_id IN ($1, $2) AND tur <> 'transfer' GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [x.hm, x.mm]);
    const rezerve = await o().vt.sorgu(
      `SELECT CASE r.malzeme_id WHEN $1 THEN 'hm' ELSE 'mm' END AS malzeme, r.uretim_emri_id = $3 AS kok, sum(r.miktar)::text AS miktar
         FROM stok_rezerve r WHERE r.malzeme_id IN ($1, $2) GROUP BY 1, 2 ORDER BY 1, 2`, [x.hm, x.mm, x.e]);
    const lotlar = (await istek<{ lotlar: { uretimEmriId: number; adet: number | null; lotNo: string; durum: string }[] }>('depo', 'GET', '/stok/uretim-lotlari')).govde.lotlar
      .filter((l) => emirler.includes(l.uretimEmriId) && l.durum !== 'birlesti' && !/-[HK]\d*$/.test(l.lotNo)).map((l) => [l.adet, l.durum]).sort((p, q) => String(p).localeCompare(String(q)));
    const karantina = await o().vt.sorgu(
      `SELECT r.adet, r.kalite_karari AS karar FROM stok_refakat_partisi r WHERE r.hatali_kaydi_id = ANY($1::int[]) AND r.durum = 'acik' ORDER BY r.adet`, [(await kayitlar(x.e)).map((k) => k.id)]);
    const { durum, govde: telafi } = await istek<Record<string, unknown>>('planlama_proje', 'GET', `/adimli-emirler/${x.e}/telafi`);
    assert.equal(durum, 200, JSON.stringify(telafi));
    const ncr = (await o().vt.tek<{ adet: number }>(
      `SELECT COALESCE(sum((b.govde->>'miktar')::int), 0)::int AS adet FROM kalite_merkezi_belge b
        WHERE b.koleksiyon = 'ncr' AND b.kimlik IN (SELECT ncr_kimlik FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = ANY($1::int[]))`, [emirler]))!.adet;
    return { kollar, stok, hareket, rezerve, lotlar, karantina, telafi: { ...telafi, kaynak: null, kuruldaki: null }, ncr };
  }
  // Emir numarasının sonu kolun açılış sırasıdır; bölünmüşte ayrılan kol sonra açılır.
  const sade = (s: Awaited<ReturnType<typeof sonuc>>): unknown => JSON.parse(JSON.stringify(s).replace(/ORN istasyon \d+/g, 'ORN istasyon'));

  test('KR-1: minörde karar bugünkü gibi hemen uygulanır, kurul açılmaz', async () => {
    const x = await calisan('kol');
    const h = await hatali(x, 2);
    const c = await kararVer(h, 'hurda', { ciddiyet: 'Minör' });
    assert.deepEqual([c.kurul, c.kayit.karar, c.ncrNo !== null, await kayitKarari(h)], [null, 'hurda', true, 'hurda']);
    assert.deepEqual(await listem('kalite', h), []);
  });

  for (const yol of ['kol', 'kok'] as const) {
    test(`KR-2 ${yol}: majörde karar imzalar bitene dek hiçbir şeye dokunmaz; son imzada minördeki tek kişi kararıyla aynı sonucu bir kez verir`, async () => {
      for (const karar of KARARLAR) {
        const r = await calisan(yol);
        await uygula(await hatali(r, 5), karar);
        const beklenen = await sonuc(r);

        const x = await calisan(yol);
        const h = await hatali(x, 5);
        const once = await sonuc(x);
        const c = await kararVer(h, karar);
        assert.deepEqual([c.kayit.karar, c.kayit.kurul, c.ncrNo, c.kurul?.bekleyenler], [null, { karar, ciddiyet: 'Majör' }, null, ['Üretim', 'Müdür']], karar);
        const id = c.kurul!.id;
        assert.deepEqual(await gorevler(id), ['uretim:uretim'], 'onay görevi değerlendirme bitmeden açılmaz');
        assert.deepEqual(sade(await sonuc(x)), sade(once), `${karar}: imza beklerken`);
        const bir = await imza('uretim', id, 'uretim');
        assert.deepEqual([bir.durum, bir.govde.hal], [200, 'bekliyor']);
        assert.deepEqual(await gorevler(id), ['kalite-yonetim:kym']);
        assert.deepEqual([sade(await sonuc(x)), await kayitKarari(h), await ncrSayisi(id)], [sade(once), null, 0]);
        const son = await imza('kym', id, 'kalite-yonetim');
        assert.deepEqual([son.durum, son.govde.hal], [200, 'onaylandi'], JSON.stringify(son.govde));
        if (karar === 'rework') {
          assert.deepEqual([sade(await sonuc(x)), await kayitKarari(h), await ncrSayisi(id), (await oneri(h))!.durum], [sade(once), null, 0, 'bekliyor'], 'son imza planlamanın onayına düşürür');
          await planlamaOnayi(h);
        }
        assert.deepEqual(sade(await sonuc(x)), sade(beklenen), `${karar}: minördekiyle aynı`);
        assert.deepEqual([await kayitKarari(h), await ncrSayisi(id), await gorevler(id)], [karar, 1, []]);
        assert.deepEqual(cevap(await imza('kym', id, 'kalite-yonetim')), [409, 'Kurul kapandı; imza eklenemez.']);
        const k = await kurulOku('kalite', id);
        assert.deepEqual([k.hal, k.kapanis?.kisi, k.yazan, k.satirlar.map((s) => [s.birim, s.hal, s.imza?.kisi])], ['onaylandi', 'Deneme kym', 'Deneme kalite',
          [['kalite', 'uygun', 'Deneme kalite'], ['uretim', 'uygun', 'Deneme uretim'], ['kalite-yonetim', 'uygun', 'Deneme kym']]]);
      }
    });
  }

  test('5489: imza bekleyen partinin iptali reddedilir, hiçbir şey değişmez; karar geri çekilince metin kararı söyler, hurda bugünkü gibi işler (lot akışı açık)', async () => {
    const kolu = async (h: number) => (await o().vt.tek<{ k: number }>('SELECT hedef_emir_id AS k FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [h]))!.k;
    const iptal = async (e: number) => cevap(await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${e}/iptal`, { surum: (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e]))!.surum }));
    const r = await calisan('kol');
    await uygula(await hatali(r, 2), 'hurda');
    const x = await calisan('kol');
    const h = await hatali(x, 2);
    const kol = await kolu(h);
    const id = await kurulAc(h, 'rework');
    const once = await sonuc(x);
    assert.deepEqual(await iptal(kol), [409, 'Bu partinin 2 parçasının kararı kurul imzasında; önce imzalansın ya da karar geri çekilsin.']);
    assert.deepEqual([await sonuc(x), (await kurulOku('kalite', id)).hal, (await oneri(h))!.durum], [once, 'bekliyor', 'imzada']);
    assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/kurullar/${id}/geri-cek`, { gerekce: 'ORN yanlış karar' })).durum, 200);
    assert.deepEqual(await iptal(kol), [409, "Bu partinin 2 parçası kalite kararı bekliyor; önce Kalite Merkezi'nde karar verin ya da ayırmayı geri alın."]);
    await uygula(h, 'hurda');
    assert.deepEqual(sade(await sonuc(x)), sade(await sonuc(r)));
  });

  test('KR-3, KR-4: onay imzası son sıradadır; kritikte beş değerlendirme, sonra genel müdür', async () => {
    const x = await calisan('kol');
    const h = await hatali(x, 2);
    const c = await kararVer(h, 'hurda', { ciddiyet: 'Kritik' });
    const id = c.kurul!.id;
    assert.deepEqual(c.kurul!.bekleyenler, ['Üretim', 'Satın alma', 'CAD/CAM', 'Müdür', 'Genel müdür']);
    assert.deepEqual(await gorevler(id), ['cam:cam', 'kalite-yonetim:kym', 'satin-alma:satin', 'uretim:uretim']);
    assert.deepEqual(cevap(await imza('mudur', id, 'genel-mudur')), [409, 'Önce değerlendirmeler tamamlanmalı.']);
    for (const [kim, birim] of [['kym', 'kalite-yonetim'], ['cam', 'cam'], ['uretim', 'uretim']] as const) assert.equal((await imza(kim, id, birim)).govde.hal, 'bekliyor', kim);
    assert.deepEqual(cevap(await imza('mudur', id, 'genel-mudur')), [409, 'Önce değerlendirmeler tamamlanmalı.']);
    assert.deepEqual([await gorevler(id), await kayitKarari(h)], [['satin-alma:satin'], null]);
    assert.equal((await imza('satin', id, 'satin-alma')).govde.hal, 'bekliyor');
    assert.deepEqual(await gorevler(id), ['genel-mudur:mudur']);
    assert.equal((await imza('mudur', id, 'genel-mudur')).govde.hal, 'onaylandi');
    assert.deepEqual([await kayitKarari(h), await ncrSayisi(id), await gorevler(id)], ['hurda', 1, []]);
  });

  test('KR-5: tek ret kurulu kapatır; stok ve emir karardan öncekiyle birebir aynı, yeni karar yeni kurul açar ve aynı kişi yeniden imzalar', async () => {
    const x = await calisan('kol');
    const h = await hatali(x, 5);
    const once = await sonuc(x);
    const ilk = await kurulAc(h, 'red');
    await imza('uretim', ilk, 'uretim');
    assert.deepEqual(cevap(await imza('kym', ilk, 'kalite-yonetim', 'ret')), [400, 'Uygun değilse gerekçe yazın.']);
    const ret = await imza('kym', ilk, 'kalite-yonetim', 'ret', 'ORN ölçü yetersiz');
    assert.deepEqual([ret.durum, ret.govde.hal], [200, 'reddedildi']);
    assert.deepEqual([sade(await sonuc(x)), await gorevler(ilk), await gorevler(ilk, 'kurul-ret-kabulu-bekliyor')], [sade(once), [], []]);
    const bildirim = await o().vt.tek<{ kim: string; metin: string }>(
      `SELECT k.kullanici_adi AS kim, b.metin FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id WHERE b.tur = 'kalite-merkezi.kurul-karari-reddedildi' ORDER BY b.id DESC LIMIT 1`);
    assert.deepEqual(bildirim, { kim: 'kalite', metin: 'ORN ölçü yetersiz' });
    const iki = await kurulAc(h, 'red');
    assert.equal((await kurulOku('kalite', iki)).satirlar.filter((y) => y.imza !== null).length, 1, 'eski kurulun imzası taşınmaz');
    await imza('uretim', iki, 'uretim');
    assert.equal((await imza('kym', iki, 'kalite-yonetim')).govde.hal, 'onaylandi');
    assert.deepEqual([await listem('kalite', h), (await kurulOku('kalite', ilk)).hal, await kayitKarari(h)], [[ilk, iki], 'reddedildi', 'red']);
  });

  test('KR-32: kurulun reddettiği karar minör seçilince tek kişiyle uygulanır; reddedilen kurul ve gerekçesi kayıtta kalır', async () => {
    const x = await calisan('kol');
    const h = await hatali(x, 5);
    const ilk = await kurulAc(h, 'hurda');
    await imza('uretim', ilk, 'uretim', 'ret', 'ORN neden');
    const c = await kararVer(h, 'hurda', { ciddiyet: 'Minör' });
    assert.deepEqual([c.kurul, await kayitKarari(h), await listem('kalite', h)], [null, 'hurda', [ilk]]);
    const k = await kurulOku('kalite', ilk);
    assert.deepEqual([k.hal, k.ciddiyet, k.kapanis?.gerekce], ['reddedildi', 'Majör', 'ORN neden']);
  });

  test('KR-33: kurulun reddettiği kaydı operatör iptal edip parçayı işe döndüremez; geri çekilen karar iptale engel değildir', async () => {
    const x = await calisan('kol');
    const h = await hatali(x, 3);
    const iptal = () => istek<Hata>('operator', 'POST', `/uretim-emirleri/${x.e}/hatali-kayitlari/${h}/iptal`);
    await imza('uretim', await kurulAc(h, 'hurda'), 'uretim', 'ret', 'ORN neden');
    assert.deepEqual(cevap(await iptal()), [409, 'Bu hatalı kaydı kaliteden düzeltilir.']);

    const y = await calisan('kol');
    const ikinci = await hatali(y, 2);
    assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/kurullar/${await kurulAc(ikinci, 'hurda')}/geri-cek`, { gerekce: 'ORN yanlış karar' })).durum, 200);
    assert.equal((await istek('operator', 'POST', `/uretim-emirleri/${y.e}/hatali-kayitlari/${ikinci}/iptal`)).durum, 200);
  });

  test('KR-6, KR-18: yetkilisi olmayan birimi sistem yöneticisi gerekçeyle imzalar; onayı kararı yazan ya da başka imzası olan yönetici veremez', async () => {
    await islemAl('kym', KURUL.kym);
    try {
      const x = await calisan('kol');
      const id = await kurulAc(await hatali(x, 1), 'hurda');
      await imza('uretim', id, 'uretim');
      assert.deepEqual([await gorevler(id), (await kurulOku('kalite', id)).satirlar.at(-1)?.hal], [['kalite-yonetim:yonetici'], 'yetkilisiz']);
      assert.deepEqual(cevap(await imza('kym', id, 'kalite-yonetim')), [403, 'Bu işlem için yetkiniz yok.']);
      assert.deepEqual(cevap(await imza('yonetici', id, 'kalite-yonetim')), [400, 'Birimin yerine imzalarken gerekçe yazın.']);
      assert.equal((await imza('yonetici', id, 'kalite-yonetim', 'onay', 'ORN rol boş')).govde.hal, 'onaylandi');
      assert.deepEqual((await kurulOku('kalite', id)).satirlar.at(-1)?.imza?.yerine, true);

      // Kararı tek yönetici yazdı: kalite imzası ayrıca beklenir, onayı verecek kimse yoktur; karar geri çekilir.
      const y = await calisan('kol');
      const h = await hatali(y, 1);
      const iki = await kurulAc(h, 'hurda', { kim: 'yonetici' });
      assert.deepEqual(await gorevler(iki), ['kalite:kalite', 'uretim:uretim']);
      await imza('kalite', iki, 'kalite');
      await imza('uretim', iki, 'uretim');
      assert.deepEqual([await gorevler(iki), (await kurulOku('kalite', iki)).satirlar.at(-1)?.hal], [[], 'imzacisiz']);
      assert.deepEqual(cevap(await imza('yonetici', iki, 'kalite-yonetim', 'onay', 'ORN neden')), [409, 'Kararı siz yazdınız; aynı karara başka imza veremezsiniz.']);
      assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/kurullar/${iki}/geri-cek`, { gerekce: 'ORN imzacı yok' })).durum, 200);
      assert.deepEqual([(await kurulOku('kalite', iki)).hal, await kayitKarari(h)], ['geri_cekildi', null]);
    } finally { await islemVer('kym', KURUL.kym); }
  });

  test('KR-18: iki birimin tek yetkilisi birini imzalayınca ötekini yönetici gerekçeyle imzalar', async () => {
    await islemVer('uretim', KURUL.cam);
    await islemAl('cam', KURUL.cam);
    try {
      const id = await kurulAc(await hatali(await calisan('kol'), 1), 'kabul', { ciddiyet: 'Kritik' });
      assert.deepEqual((await gorevler(id)).filter((g) => /cam|uretim/.test(g)), ['cam:uretim', 'uretim:uretim']);
      await imza('uretim', id, 'uretim');
      assert.deepEqual((await gorevler(id)).filter((g) => /cam|uretim/.test(g)), ['cam:yonetici']);
      assert.deepEqual(cevap(await imza('uretim', id, 'cam')), [409, 'Bu kurulda başka imzanız var; bu birimi başka biri imzalar.']);
      assert.equal((await imza('yonetici', id, 'cam', 'onay', 'ORN tek yetkili')).govde.hal, 'bekliyor');
    } finally { await islemAl('uretim', KURUL.cam); await islemVer('cam', KURUL.cam); }
  });

  test('KR-7, KR-15: yetkili varken yerine imza, yazanın ve aynı kişinin ikinci imzası 409; yetkisi olmayan ya da yetkisi alınan 403, satır yazılmaz', async () => {
    const id = await kurulAc(await hatali(await calisan('kol'), 1), 'hurda');
    assert.deepEqual(cevap(await imza('yonetici', id, 'uretim', 'onay', 'ORN neden')), [409, 'Üretim biriminin yetkilisi var; yerine imzalanamaz.']);
    await islemVer('kalite', KURUL.uretim);
    assert.deepEqual(cevap(await imza('kalite', id, 'uretim')), [409, 'Kararı siz yazdınız; aynı karara başka imza veremezsiniz.']);
    await islemAl('kalite', KURUL.uretim);
    assert.equal((await imza('operator', id, 'uretim')).durum, 403);
    assert.deepEqual(cevap(await imza('satin', id, 'satin-alma')), [409, 'Satın alma bu kurulda imzalamaz.']);
    assert.deepEqual(cevap(await imza('satin', id, 'uretim')), [403, 'Üretim adına imza yetkiniz yok.']);
    assert.equal(await imzaSayisi(id), 1);
    await imza('uretim', id, 'uretim');
    await islemAl('uretim', KURUL.uretim);
    try {
      assert.deepEqual((await kurulOku('kalite', id)).satirlar[1]?.imza?.kisi, 'Deneme uretim', 'rolü alınanın imzası kalır');
      assert.equal((await imza('kym', id, 'kalite-yonetim')).govde.hal, 'onaylandi');
      const iki = await kurulAc(await hatali(await calisan('kol'), 1), 'hurda');
      assert.equal((await imza('uretim', iki, 'uretim')).durum, 403);
    } finally { await islemVer('uretim', KURUL.uretim); }
  });

  test('KR-9: aynı imza isteği iki kez gelince ilk cevap döner; tek imza, tek uygulama', async () => {
    const x = await calisan('kol');
    const h = await hatali(x, 2);
    const id = await kurulAc(h, 'hurda');
    await imza('uretim', id, 'uretim');
    const kimlik = randomUUID();
    const [bir, iki] = [await imza('kym', id, 'kalite-yonetim', 'onay', null, kimlik), await imza('kym', id, 'kalite-yonetim', 'onay', null, kimlik)];
    assert.deepEqual([bir.durum, iki.durum, iki.govde], [200, 200, bir.govde]);
    assert.deepEqual([await imzaSayisi(id), await ncrSayisi(id)], [3, 1]);
  });

  test('KR-11: imza beklerken ikinci karar, kısmi karar, inceleme ve operatör iptali reddedilir', async () => {
    const x = await calisan('kol');
    const h = await hatali(x, 3);
    const id = await kurulAc(h, 'rework');
    const KURULDA = 'Kararı kurul imzasında; imzalar bitene ya da karar geri çekilene dek değişmez.';
    assert.deepEqual(cevap(await kararIste(h, 'hurda')), [409, KURULDA]);
    assert.deepEqual(cevap(await kararIste(h, 'hurda', { ciddiyet: 'Minör' })), [409, KURULDA]);
    assert.deepEqual(cevap(await kararIste(h, 'hurda', { adet: 1, beklenenAdet: 3 })), [409, KURULDA]);
    assert.deepEqual(cevap(await istek<Hata>('kalite', 'POST', `/kalite-merkezi/hatali/${h}/inceleme`, { beklenenSira: 0, kokNeden: 'takim', bulgu: null, olcumler: [] })), [409, KURULDA]);
    assert.deepEqual(cevap(await istek<Hata>('operator', 'POST', `/uretim-emirleri/${x.e}/hatali-kayitlari/${h}/iptal`)), [409, KURULDA]);
    assert.deepEqual([(await listem('kalite', h)), await imzaSayisi(id)], [[id], 1]);
    assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/kurullar/${id}/geri-cek`, { gerekce: 'ORN yanlış karar' })).durum, 200);
    assert.deepEqual(await gorevler(id), []);
    assert.deepEqual(cevap(await imza('uretim', id, 'uretim')), [409, 'Kurul kapandı; imza eklenemez.']);
    assert.equal((await kararVer(h, 'hurda', { ciddiyet: 'Minör' })).kayit.karar, 'hurda');
  });

  test('4877: kurulu olmayan, imzası süren, başka kararla açılmış ya da reddedilmiş kayda karar hiçbir çağırandan uygulanmaz', async () => {
    const h = await hatali(await calisan('kol'), 1);
    const uygula = (karar: HataliKarari = 'hurda') => o().vt.tx((db) => onaylananKarariUygula(db, kisiler.get('kalite')!, h, { karar, not: null, ncrKimlik: null }));
    const ONAYSIZ = { message: 'Karar, kurul imzaları tamamlanmadan uygulanamaz.' };
    await assert.rejects(uygula(), ONAYSIZ);
    const id = await kurulAc(h, 'hurda');
    await assert.rejects(uygula(), ONAYSIZ);
    await assert.rejects(uygula('kabul'), ONAYSIZ);
    assert.equal((await imza('uretim', id, 'uretim', 'ret', 'ORN neden')).durum, 200);
    await assert.rejects(uygula(), ONAYSIZ);
  });
  test('KR-22: kısmi kararın iki parçası birbirini beklemez; reddedilen kendi kaydıyla döner', async () => {
    const x = await calisan('kol');
    const bes = await hatali(x, 5);
    const c = await kararVer(bes, 'hurda', { adet: 2, beklenenAdet: 5 });
    const ayrilan = c.kayit.id;
    assert.deepEqual([c.kayit.adet, c.kayit.karar, c.kalan], [2, null, { kayitId: bes, adet: 3 }]);
    await kararVer(bes, 'rework', { ciddiyet: 'Minör', beklenenAdet: 3 });
    await planlamaOnayi(bes);
    assert.deepEqual((await kayitlar(x.e)).map((k) => [k.adet, k.karar]), [[3, 'rework'], [2, null]]);
    assert.equal((await imza('uretim', c.kurul!.id, 'uretim', 'ret', 'ORN neden')).govde.hal, 'reddedildi');
    assert.deepEqual((await kayitlar(x.e)).map((k) => [k.adet, k.karar]), [[3, 'rework'], [2, null]]);
    assert.equal((await kararVer(ayrilan, 'hurda', { ciddiyet: 'Minör' })).kayit.karar, 'hurda');
  });

  test('KR-8, KR-21: aynı anda gelen iki değerlendirme de yazılır; ret, geri çekme ve arşivle yarışta tek sonuç kalır', async () => {
    const x = await calisan('kol');
    const id = await kurulAc(await hatali(x, 1), 'hurda', { ciddiyet: 'Kritik' });
    await imza('uretim', id, 'uretim');
    await imza('kym', id, 'kalite-yonetim');
    const iki = await sirayla(x.e, () => imza('cam', id, 'cam'), () => imza('satin', id, 'satin-alma'));
    assert.deepEqual(iki.map((c) => [c.durum, c.govde.hal]), [[200, 'bekliyor'], [200, 'bekliyor']]);
    assert.deepEqual([await imzaSayisi(id), await gorevler(id)], [5, ['genel-mudur:mudur']]);
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tekil_anahtar LIKE $1", [`%:${id}:genel-mudur%`]))!.n, 1, 'onay görevi bir kez açılır');

    for (const once of [true, false]) {
      // Onay imzası ile başka birimin reddi.
      const y = await calisan('kol');
      const h = await hatali(y, 1);
      const a = await kurulAc(h, 'hurda');
      const onay = () => imza('kym', a, 'kalite-yonetim');
      const ret = () => imza('uretim', a, 'uretim', 'ret', 'ORN neden');
      const c = once ? await sirayla(y.e, onay, ret) : await sirayla(y.e, ret, onay);
      assert.deepEqual([c.map((r) => r.durum), (await kurulOku('kalite', a)).hal, await kayitKarari(h)], [once ? [409, 200] : [200, 409], 'reddedildi', null]);

      // Son imza ile geri çekme.
      const b = await kurulAc(h, 'hurda');
      await imza('uretim', b, 'uretim');
      const son = () => imza('kym', b, 'kalite-yonetim');
      const geri = () => istek<Hata>('kalite', 'POST', `/kalite-merkezi/kurullar/${b}/geri-cek`, { gerekce: 'ORN neden' });
      const d = once ? await sirayla<Cevap, Cevap>(y.e, son, geri) : await sirayla<Cevap, Cevap>(y.e, geri, son);
      assert.deepEqual([d.map((r) => r.durum), await kayitKarari(h), await ncrSayisi(b)], [[200, 409], once ? 'hurda' : null, once ? 1 : 0]);

      // Son imza ile emrin arşive alınması: arşivde rework imzalanmaz, önce imzalanan öneri arşivle düşer.
      const z = await calisan('kol');
      const r = await hatali(z, 1);
      const e = await kurulAc(r, 'rework');
      await imza('uretim', e, 'uretim');
      const f = once ? await sirayla<Cevap, Cevap>(z.e, () => imza('kym', e, 'kalite-yonetim'), () => arsiveAl(z.e))
        : await sirayla<Cevap, Cevap>(z.e, () => arsiveAl(z.e), () => imza('kym', e, 'kalite-yonetim'));
      assert.deepEqual([f.map((q) => q.durum), await kayitKarari(r), await imzaSayisi(e), (await oneri(r))!.durum], [[200, once ? 200 : 409], null, once ? 3 : 2, 'dustu']);
    }
  });

  test('KR-10, KR-16: arşive alınan emirde hurda, red ve kabul son imzada uygulanır; rework ve iptal edilen kolda imza yazılmaz, görevler kapanır, karar geri çekilir', async () => {
    for (const karar of ['hurda', 'red', 'kabul', 'sartli_kabul'] as const) {
      const r = await calisan('kol');
      const rh = await hatali(r, 2);
      assert.equal((await arsiveAl(r.e)).durum, 200);
      await kararVer(rh, karar, { ciddiyet: 'Minör' });
      const x = await calisan('kol');
      const h = await hatali(x, 2);
      const id = await kurulAc(h, karar);
      assert.equal((await arsiveAl(x.e)).durum, 200);
      assert.deepEqual(await gorevler(id), ['uretim:uretim'], karar);
      await imza('uretim', id, 'uretim');
      assert.equal((await imza('kym', id, 'kalite-yonetim')).govde.hal, 'onaylandi', karar);
      assert.deepEqual([sade(await sonuc(x)), await kayitKarari(h), await emirDurumu(x.e)], [sade(await sonuc(r)), karar, 'iptal'], karar);
    }
    for (const yol of ['arsiv', 'kol'] as const) {
      const x = await calisan('kol');
      const h = await hatali(x, 2);
      const id = await kurulAc(h, yol === 'arsiv' ? 'rework' : 'hurda');
      await imza('uretim', id, 'uretim');
      if (yol === 'arsiv') assert.equal((await arsiveAl(x.e)).durum, 200);
      else await eskidenIptalKol(x.e);
      const once = await sonuc(x);
      if (yol === 'arsiv') assert.deepEqual(await gorevler(id), []);
      const c = await imza('kym', id, 'kalite-yonetim');
      assert.deepEqual(cevap(c), [409, yol === 'arsiv' ? 'Arşivdeki emirde rework kararı verilmez; hurda, red ya da kabul verin.' : 'Bitmiş, iptal edilmiş ya da arşivdeki emir değişmez.']);
      assert.deepEqual([(await kurulOku('kalite', id)).hal, await imzaSayisi(id), await kayitKarari(h), await ncrSayisi(id)], ['bekliyor', 2, null, 0]);
      assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/kurullar/${id}/geri-cek`, { gerekce: 'ORN uygulanamadı' })).durum, 200);
      assert.deepEqual(sade(await sonuc(x)), sade(once));
    }
  });

  test('KR-10, KR-16: uygulanamayacak karara ara onay imzası da yazılmaz, sıradaki birime görev açılmaz; ret ve geri çekme açıktır', async () => {
    for (const yol of ['arsiv', 'kol'] as const) {
      for (const cikis of ['ret', 'geri-cek'] as const) {
        const x = await calisan('kol');
        const id = await kurulAc(await hatali(x, 2), yol === 'arsiv' ? 'rework' : 'hurda', { ciddiyet: 'Kritik' });
        if (yol === 'arsiv') assert.equal((await arsiveAl(x.e)).durum, 200);
        else await eskidenIptalKol(x.e);
        assert.deepEqual(cevap(await imza('uretim', id, 'uretim')),
          [409, yol === 'arsiv' ? 'Arşivdeki emirde rework kararı verilmez; hurda, red ya da kabul verin.' : 'Bitmiş, iptal edilmiş ya da arşivdeki emir değişmez.']);
        assert.equal(await imzaSayisi(id), 1, `${yol}: yalnız yazanın imzası`);
        if (yol === 'arsiv') assert.deepEqual(await gorevler(id), []);
        const c = cikis === 'ret' ? await imza('uretim', id, 'uretim', 'ret', 'ORN uygulanamaz') : await istek('kalite', 'POST', `/kalite-merkezi/kurullar/${id}/geri-cek`, { gerekce: 'ORN' });
        assert.deepEqual([c.durum, (await kurulOku('kalite', id)).hal], [200, cikis === 'ret' ? 'reddedildi' : 'geri_cekildi'], `${yol} ${cikis}`);
      }
    }
  });

  // Planlama imzadaki öneriyi görmez ve onaylayamaz; kurul bitirmeden karar da öneri de işlemez.
  test('K9: imzadaki rework önerisi planlamaya düşmez ve onaylanmaz; ret düşürür, geri çekme geri çeker, son imza planlamaya düşürür', async () => {
    const listede = async (e: number): Promise<number> => (await istek<{ isler: { emir: { id: number } }[] }>('planlama_proje', 'GET', '/adimli-emirler/bekleyen-isler')).govde.isler.filter((i) => i.emir.id === e).length;
    const adim = { ad: 'ORN rework', operasyonTipiId: tip, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null };
    const x = await calisan('kol');
    const h = await hatali(x, 2);
    const once = await sonuc(x);
    const iptal = () => istek<Hata>('operator', 'POST', `/uretim-emirleri/${x.e}/hatali-kayitlari/${h}/iptal`);
    const ilk = await kurulAc(h, 'rework');
    const imzadaki = (await oneri(h))!;
    assert.deepEqual([imzadaki.durum, await listede(x.e), await gorevler(ilk)], ['imzada', 0, ['uretim:uretim']]);
    assert.equal((await istek('planlama_proje', 'POST', `/rework-onerileri/${imzadaki.id}/onayla`, { surum: imzadaki.surum, adim })).durum, 409);
    assert.equal((await istek('planlama_proje', 'POST', `/rework-onerileri/${imzadaki.id}/geri-ver`, { surum: imzadaki.surum, neden: 'ORN' })).durum, 409);
    assert.equal((await iptal()).durum, 409);
    await imza('uretim', ilk, 'uretim', 'ret', 'ORN ölçü yetersiz');
    assert.deepEqual([(await oneri(h))!.durum, await listede(x.e), await kayitKarari(h)], ['dustu', 0, null]);
    assert.deepEqual(sade(await sonuc(x)), sade(once));

    const iki = await kurulAc(h, 'rework');
    assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/kurullar/${iki}/geri-cek`, { gerekce: 'ORN yanlış karar' })).durum, 200);
    assert.deepEqual([(await oneri(h))!.durum, await listede(x.e)], ['geri_cekildi', 0]);

    const uc = await kurulAc(h, 'rework');
    await imza('uretim', uc, 'uretim');
    assert.deepEqual([(await oneri(h))!.durum, await listede(x.e)], ['imzada', 0], 'ara imza planlamaya düşürmez');
    await imza('kym', uc, 'kalite-yonetim');
    assert.deepEqual([(await oneri(h))!.durum, await listede(x.e), await kayitKarari(h)], ['bekliyor', 1, null]);
    await planlamaOnayi(h);
    assert.deepEqual([(await oneri(h))!.durum, await listede(x.e), await kayitKarari(h)], ['acildi', 0, 'rework']);
  });

  test('K27: kurulumda kurul imzası bekleyen eski rework kararı son imzada boş işle planlamaya düşer, onayla bir kez uygulanır', async () => {
    const r = await calisan('kol');
    const rh = await hatali(r, 2);
    await uygula(rh, 'rework');
    const x = await calisan('kol');
    const h = await hatali(x, 2);
    const id = await kurulAc(h, 'rework');
    // Eski karar öneri kaydı olmadan imzaya gitmiştir; öneri silinemediği için tetikleyici yalnız burada kapatılır.
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_rework_onerisi DISABLE TRIGGER USER');
    try { await o().sahip.sorgu('DELETE FROM uretim_emirleri_rework_onerisi WHERE hatali_kaydi_id = $1', [h]); } finally { await o().sahip.sorgu('ALTER TABLE uretim_emirleri_rework_onerisi ENABLE TRIGGER USER'); }
    await imza('uretim', id, 'uretim');
    assert.equal(await oneri(h), null);
    await imza('kym', id, 'kalite-yonetim');
    const dusen = await o().vt.tek(
      `SELECT q.durum, q.operasyon_tipi_id AS tip, q.sartname_id AS sartname, k.kullanici_adi AS kim FROM uretim_emirleri_rework_onerisi q JOIN kisi k ON k.id = q.oneren_kisi_id WHERE q.hatali_kaydi_id = $1`, [h]);
    assert.deepEqual([dusen, await kayitKarari(h), await ncrSayisi(id)], [{ durum: 'bekliyor', tip: null, sartname: null, kim: 'kalite' }, null, 0]);
    await planlamaOnayi(h);
    assert.deepEqual([await kayitKarari(h), await ncrSayisi(id)], ['rework', 1]);
    assert.deepEqual(sade(await sonuc(x)), sade(await sonuc(r)));
  });

  test('5458: imza beklerken karardan önce sayılmış tekrar operasyonu ara imzada da durdurur; karar geri çekilince rework verilir', async () => {
    const x = await calisan('kol');
    const h = await hatali(x, 2);
    const id = await kurulAc(h, 'hurda', { ciddiyet: 'Kritik' });
    const kol = (await kayitlar(x.e))[0]!.hedef;
    // Kurulumdan önce sayılmış iş: komut bugün reddedildiği için satır doğrudan yazılır.
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id)
      SELECT $1, $2, (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $3 AND istasyon_id IS NOT NULL LIMIT 1), 'saglam', 2, i.id
        FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 ORDER BY i.sira DESC LIMIT 1`, [kol, kisiler.get('operator'), x.e]);
    const c = await imza('uretim', id, 'uretim');
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj, /2 parça kalite kararı gelmeden sayılmış.*Kurul isteği geri çekilince karar değiştirilebilir\./);
    assert.equal(await imzaSayisi(id), 1);
    assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/kurullar/${id}/geri-cek`, { gerekce: 'ORN rework verilecek' })).durum, 200);
    await uygula(h, 'rework');
    assert.equal(await kayitKarari(h), 'rework');
  });

  test('KR-10: imza beklerken emir ilerleyip birleşme adımını geçtiyse son imza, o anda verilen tek kişi kararıyla aynı sonucu verir', async () => {
    const ilerlet = async (x: Kurulum) => { await bitir(x.e, 8); await basla(x.e); await bitir(x.e, 8); };
    for (const karar of ['kabul', 'rework', 'hurda'] as const) {
      const r = await calisan('kol', 3);
      const rh = await hatali(r, 2);
      await ilerlet(r);
      await uygula(rh, karar);
      const x = await calisan('kol', 3);
      const h = await hatali(x, 2);
      const id = await kurulAc(h, karar);
      await ilerlet(x);
      await imza('uretim', id, 'uretim');
      assert.equal((await imza('kym', id, 'kalite-yonetim')).govde.hal, 'onaylandi', karar);
      if (karar === 'rework') await planlamaOnayi(h);
      assert.deepEqual(sade(await sonuc(x)), sade(await sonuc(r)), karar);
    }
  });

  test('KR-22: kuruldan dönen ayrılmış parça yeniden incelenir, ayrıldığı andan önceki incelemeyi taşır, yeniden bölünmez, operatör geri alamaz', async () => {
    const x = await calisan('kol');
    const bes = await hatali(x, 5);
    const incele = (id: number, bulgu: string, beklenenSira: number) =>
      istek<{ incelemeler: { sira: number; bulgu: string | null }[] } & Hata>('kalite', 'POST', `/kalite-merkezi/hatali/${id}/inceleme`, { beklenenSira, kokNeden: null, bulgu, olcumler: [] });
    const bulgular = async (id: number) =>
      (await istek<{ incelemeler: { bulgu: string | null }[] }>('kalite', 'GET', `/kalite-merkezi/hatali/${id}`)).govde.incelemeler.map((i) => i.bulgu);
    assert.equal((await incele(bes, 'ORN ilk', 0)).durum, 200);
    const c = await kararVer(bes, 'hurda', { adet: 2, beklenenAdet: 5 });
    const iki = c.kayit.id;
    assert.equal((await incele(bes, 'ORN kalan', 1)).durum, 200);
    assert.deepEqual([await bulgular(iki), (await kurulOku('uretim', c.kurul!.id)).inceleme], [['ORN ilk'], 'ORN ilk'], 'kalanın sonraki incelemesi kuruldakini değiştirmez');
    await imza('uretim', c.kurul!.id, 'uretim', 'ret', 'ORN neden');
    assert.deepEqual(cevap(await kararIste(iki, 'hurda', { adet: 1, beklenenAdet: 2 })), [409, 'Bu parça önceki kısmi karardan ayrılmıştı, yeniden bölünmez; bütün adede tek karar verilir.']);
    assert.equal((await istek('operator', 'POST', `/uretim-emirleri/${x.e}/hatali-kayitlari/${iki}/iptal`)).durum, 409);
    assert.equal((await incele(iki, 'ORN ayrılan', 1)).durum, 200);
    assert.deepEqual([await bulgular(iki), await bulgular(bes)], [['ORN ilk', 'ORN ayrılan'], ['ORN ilk', 'ORN kalan']]);
    const yeni = await kurulAc(iki, 'hurda');
    assert.deepEqual([(await kurulOku('uretim', yeni)).inceleme, (await kurulOku('kalite', c.kurul!.id)).inceleme], ['ORN ayrılan', 'ORN ilk']);
  });

  const ncrHali = async (kurulId: number) => (await o().vt.tek<{ durum: string; surum: number; kimlik: string }>(
    `SELECT b.govde->>'durum' AS durum, b.surum, b.kimlik FROM kalite_merkezi_belge b JOIN kalite_merkezi_kurul k ON k.ncr_kimlik = b.kimlik WHERE b.koleksiyon = 'ncr' AND k.id = $1`, [kurulId]));
  const belge = async (koleksiyon: string, kimlik: string) =>
    (await o().vt.tek<{ govde: Record<string, unknown>; surum: number }>('SELECT govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = $1 AND kimlik = $2', [koleksiyon, kimlik]))!;
  const belgeYaz = async (koleksiyon: string, kimlik: string, degisen: Record<string, unknown>) => {
    const b = await belge(koleksiyon, kimlik);
    return istek<Hata>('kalite', 'POST', `/kalite-merkezi/kayitlar/${koleksiyon}/${kimlik}/onayla`, { govde: { ...b.govde, ...degisen }, surum: b.surum });
  };

  // Ayar ve karar başına: karar yazıldı mı, sonraki adım başlar mı, emir kapanır mı, stok değişti mi, uygunsuzluk kaydı. İmzadan önce ve sonra.
  for (const kip of ['durdur', 'uyar', 'gec'] as const satisfies readonly KurulKipi[]) {
    test(`KR-12 ${kip}: beş kararda imzadan önceki ve sonraki hâl`, async () => {
      for (const karar of KARARLAR) await ayarYaz(`kalite-merkezi.kurul-${karar.replace('_', '-')}`, kip);
      try {
        for (const karar of KARARLAR) {
          const hal = async (x: Kurulum, h: number) => ({ karar: await kayitKarari(h), emir: await emirDurumu(x.e), sonuc: sade(await sonuc(x)) });
          // Geç'te rework kurulu planlama onayıyla açılır: ondan önce uygulanacak karar yoktur.
          const kurulKur = async (h: number, kk: HataliKarari): Promise<number> => {
            if (kk !== 'rework' || kip !== 'gec') return kurulAc(h, kk);
            assert.equal((await kararVer(h, kk)).kurul, null);
            await planlamaOnayi(h);
            return (await listem('kalite', h)).at(-1)!;
          };
          const imzala = async (id: number) => { await imza('uretim', id, 'uretim'); assert.equal((await imza('kym', id, 'kalite-yonetim')).govde.hal, 'onaylandi'); };
          // Tek adımlı emrin bütün parçası hatalı: karar yazılınca emir kapanır (rework açık bırakır).
          const r = await calisan('kok', 1);
          const rh = await hatali(r, 5);
          const bekleyen = await hal(r, rh);
          await uygula(rh, karar);
          const uygulanmis = await hal(r, rh);
          const x = await calisan('kok', 1);
          const h = await hatali(x, 5);
          const id = await kurulKur(h, karar);
          assert.deepEqual([await hal(x, h), (await ncrHali(id))?.durum], kip === 'gec' ? [uygulanmis, 'Açık'] : [bekleyen, undefined], `${karar}: imzadan önce`);
          await imzala(id);
          if (karar === 'rework' && kip !== 'gec') await planlamaOnayi(h);
          assert.deepEqual([await hal(x, h), (await ncrHali(id))!.durum], [uygulanmis, karar === 'hurda' ? 'Kapalı' : 'Açık'], `${karar}: imzadan sonra`);

          // Kısmı hatalı: sağlam parçalar sonraki adıma geçer mi?
          const y = await calisan('kol');
          const k = await kurulKur(await hatali(y, 2), karar);
          await bitir(y.e, 8);
          if (kip === 'durdur') {
            await assert.rejects(basla(y.e), /Bu adıma katılacak 2 parçanın kararı kurul imzasında; imzalar bitmeden adım başlamaz\./);
            await imzala(k);
            if (karar === 'kabul' || karar === 'sartli_kabul' || karar === 'rework') continue; // Kol artık katılmayı bekler: bugünkü kural.
          }
          await basla(y.e);
        }
      } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar LIKE 'kalite-merkezi.kurul-%'"); }
    });
  }

  test('KR-13: ayar imza sürerken değişirse açık kurul yazıldığı andaki ayarla biter', async () => {
    try {
      const uyar = await hatali(await calisan('kol'), 1);
      const bir = await kurulAc(uyar, 'kabul');
      await ayarYaz('kalite-merkezi.kurul-kabul', 'gec');
      assert.equal(await kayitKarari(uyar), null);
      const y = await calisan('kol');
      const gec = await hatali(y, 1);
      const iki = await kurulAc(gec, 'kabul');
      assert.equal(await kayitKarari(gec), 'kabul');
      await ayarYaz('kalite-merkezi.kurul-kabul', 'durdur');
      const once = sade(await sonuc(y));
      for (const id of [bir, iki]) { await imza('uretim', id, 'uretim'); assert.equal((await imza('kym', id, 'kalite-yonetim')).govde.hal, 'onaylandi'); }
      assert.deepEqual([await kayitKarari(uyar), await ncrSayisi(bir), await ncrSayisi(iki), sade(await sonuc(y))], ['kabul', 1, 1, once]);
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar LIKE 'kalite-merkezi.kurul-%'"); }
  });

  test('KR-27: karar penceresi imzalar sürerken ne olacağını ayardan bilir; yazdırılan form yalnız geçerli kurulun imzalarını basar', async () => {
    const kipler = async (kayit: number) => (await istek<KmHataliIncelemeCevabi>('kalite', 'GET', `/kalite-merkezi/hatali/${kayit}`)).govde.kurulKipleri;
    const form = async (kayit: number, kararli: boolean) => {
      const f = await o().vt.tx((db) => formKurulu(db, kayit, kararli));
      return f && [f.karar, f.satirlar.map((s) => `${s.birim}:${s.hal}:${s.imza?.kisi ?? '-'}`).join(' ')];
    };
    try {
      const x = await calisan('kol');
      const kayit = await hatali(x, 1);
      const uyar = { rework: 'uyar', kabul: 'uyar', sartli_kabul: 'uyar', hurda: 'uyar', red: 'uyar' };
      assert.deepEqual([await kipler(kayit), await form(kayit, false)], [uyar, null]);
      await ayarYaz('kalite-merkezi.kurul-red', 'gec');
      await ayarYaz('kalite-merkezi.kurul-sartli-kabul', 'durdur');
      assert.deepEqual(await kipler(kayit), { ...uyar, red: 'gec', sartli_kabul: 'durdur' });
      const bir = await kurulAc(kayit, 'hurda');
      assert.deepEqual(await form(kayit, false), ['hurda', 'kalite:uygun:Deneme kalite uretim:imzalanmadi:- kalite-yonetim:imzalanmadi:-']);
      assert.equal((await imza('uretim', bir, 'uretim', 'ret', 'ORN neden')).durum, 200);
      assert.equal(await form(kayit, false), null);
      const iki = await kurulAc(kayit, 'kabul');
      await imza('uretim', iki, 'uretim');
      assert.equal((await imza('kym', iki, 'kalite-yonetim')).govde.hal, 'onaylandi');
      assert.deepEqual(await form(kayit, true), ['kabul', 'kalite:uygun:Deneme kalite uretim:uygun:Deneme uretim kalite-yonetim:uygun:Deneme kym']);
      const pdf = await app.inject({ method: 'GET', url: `/api/kalite-merkezi/hatali/${kayit}/pdf`, headers: { cookie: cerezler.get('kalite') ?? '' } });
      assert.deepEqual([pdf.statusCode, pdf.headers['content-type']], [200, 'application/pdf']);
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar LIKE 'kalite-merkezi.kurul-%'"); }
  });

  test('KR-29: son imzada kararı yazana etiket sökme ve telafi yolu söylenir; telafi yalnız emir açabilene, Geç\'te ve ayrılan parçada yinelenmez', async () => {
    const emirAcanlar = [kisiler.get('kalite'), kisiler.get('kym')];
    const SOK = 'Parçadaki hatalı etiketini sökün';
    const bitirKurul = async (kayit: number, karar: HataliKarari, ek: KararEki = {}) => {
      const id = await kurulAc(kayit, karar, ek);
      await imza('uretim', id, 'uretim');
      const c = await imza('kym', id, 'kalite-yonetim');
      assert.equal(c.govde.hal, 'onaylandi', JSON.stringify(c.govde));
      const b = await o().vt.tek<{ kim: string; metin: string; yol: string }>(
        `SELECT k.kullanici_adi AS kim, b.metin, b.yol FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id WHERE b.tur = 'kalite-merkezi.kurul-karari-onaylandi' ORDER BY b.id DESC LIMIT 1`);
      return { uyari: c.govde.uyari ?? '', telafi: c.govde.telafiEmriId, bildirim: b! };
    };
    try {
      const x = await calisan('kol');
      const [bir, iki, uc] = [await hatali(x, 1), await hatali(x, 1), await hatali(x, 2)];
      const kabul = await bitirKurul(bir, 'kabul');
      assert.ok(kabul.uyari.startsWith(SOK), kabul.uyari);
      assert.deepEqual(kabul.bildirim, { kim: 'kalite', metin: `İmzalar tamamlandı. ${kabul.uyari}`, yol: `/kalite-merkezi/hatali-parcalar?ac=${bir}` });
      assert.equal(kabul.telafi, null);
      const hurda = await bitirKurul(iki, 'hurda');
      assert.deepEqual([hurda.telafi, hurda.bildirim.yol, /telafi/.test(hurda.bildirim.metin)], [null, `/kalite-merkezi/hatali-parcalar?ac=${iki}`, false]);
      // Ayrılan parça yeni etiket alır.
      assert.ok(!(await bitirKurul(uc, 'sartli_kabul', { adet: 1, beklenenAdet: 2 })).uyari.includes(SOK));
      await o().sahip.sorgu("INSERT INTO kisi_islemi (kisi_id, islem, veren_id) SELECT k, 'uretim-emirleri.emir-ac', $2 FROM unnest($1::int[]) k", [emirAcanlar, kisiler.get('yonetici')]);
      const red = await bitirKurul(uc, 'red', { beklenenAdet: 1 });
      assert.deepEqual([red.telafi, red.bildirim.yol], [x.e, `/kalite-merkezi/hatali-parcalar?ac=${uc}`]);
      assert.match(red.bildirim.metin, /Eksik kalan adet için kayıttan telafi emri açabilirsiniz\.$/);
      await ayarYaz('kalite-merkezi.kurul-hurda', 'gec');
      await ayarYaz('kalite-merkezi.kurul-kabul', 'gec');
      const y = await calisan('kol');
      const [gecHurda, gecKabul] = [await bitirKurul(await hatali(y, 1), 'hurda'), await bitirKurul(await hatali(y, 1), 'kabul')];
      assert.deepEqual([gecHurda.telafi, gecHurda.uyari, gecHurda.bildirim.metin, gecKabul.uyari], [null, '', 'İmzalar tamamlandı.', '']);
    } finally {
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar LIKE 'kalite-merkezi.kurul-%'");
      await o().sahip.sorgu("DELETE FROM kisi_islemi WHERE kisi_id = ANY($1::int[]) AND islem = 'uretim-emirleri.emir-ac'", [emirAcanlar]);
    }
  });

  test('KR-28: imza beklerken Planlama hurda ve red adedini telafide ayrı görür, öneriye girmez; açılmış telafi varken karar geri dönerse haber gider, kabulde gitmez', async () => {
    // Olay bildirimleri yönetici açana dek kapalıdır (3478).
    await o().sahip.sorgu("INSERT INTO bildirim_olay_acik (tur, acik) VALUES ('kalite-merkezi.telafili-karar-dondu', true) ON CONFLICT (tur) DO UPDATE SET acik = true");
    const x = await calisan('kol');
    const [h1, h2] = [await hatali(x, 2), await hatali(x, 1)];
    const telafi = async () => {
      const c = await istek<TelafiDurumuCevabi>('planlama_proje', 'GET', `/adimli-emirler/${x.e}/telafi`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const t = c.govde;
      return { hurda: t.hurda, red: t.red, onerilen: t.onerilen, kuruldaki: t.kuruldaki, engel: t.engel };
    };
    const haber = async () => (await o().vt.sorgu<{ kisi: number; metin: string }>(
      "SELECT kisi_id AS kisi, metin FROM bildirim_kaydi WHERE tur = 'kalite-merkezi.telafili-karar-dondu' ORDER BY id")).filter((b) => b.kisi === kisiler.get('planlama_proje')).map((b) => b.metin);
    assert.deepEqual(await telafi(), { hurda: 0, red: 0, onerilen: 0, kuruldaki: 0, engel: null });
    const bir = await kurulAc(h1, 'hurda');
    const iki = await kurulAc(h2, 'kabul');
    assert.deepEqual(await telafi(), { hurda: 0, red: 0, onerilen: 0, kuruldaki: 2, engel: null });
    const no = `ORN-TF-${randomUUID().slice(0, 8)}`;
    await o().sahip.sorgu(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, emir_turu, telafi_kaynak_emir_id)
       VALUES ($1, 'P', 'Deneme', 2, $2, $3, 'telafi', $4)`, [no, kisiler.get('planlama_proje'), x.mm, x.e]);
    assert.equal((await imza('uretim', iki, 'uretim', 'ret', 'ORN neden')).durum, 200);
    assert.deepEqual(await haber(), []);
    assert.equal((await imza('uretim', bir, 'uretim', 'ret', 'ORN neden')).durum, 200);
    assert.deepEqual(await haber(), [`Açık telafi emri: ${no}. 2 adet yeniden karar bekliyor.`]);
    const uc = await kurulAc(h1, 'red');
    assert.equal((await telafi()).kuruldaki, 2);
    await imza('uretim', uc, 'uretim');
    assert.equal((await imza('kym', uc, 'kalite-yonetim')).govde.hal, 'onaylandi');
    assert.deepEqual(await telafi(), { hurda: 0, red: 2, onerilen: 0, kuruldaki: 0, engel: null });
  });

  test('KR-14, KR-20: Geç\'te ret stoku geri almaz; uygunsuzluk kaydı ret kabul edilene ya da bağlı DÖF kapanana dek kapanmaz, karar geri çekilmez', async () => {
    await ayarYaz('kalite-merkezi.kurul-kabul', 'gec');
    await ayarYaz('kalite-merkezi.kurul-hurda', 'gec');
    try {
      const NCR = [409, 'Hatalı parça kararının kurul imzası sürüyor ya da ret çözülmedi; uygunsuzluk kaydı kapatılamaz, silinemez.'];
      const reddedilen = async (ret: 'uretim' | 'kym') => {
        const x = await calisan('kol');
        const h = await hatali(x, 1);
        const id = await kurulAc(h, 'kabul');
        const ncr = (await ncrHali(id))!.kimlik;
        assert.deepEqual(cevap(await belgeYaz('ncr', ncr, { durum: 'Kapalı' })), NCR);
        assert.deepEqual(cevap(await istek('kalite', 'POST', `/kalite-merkezi/kurullar/${id}/geri-cek`, { gerekce: 'ORN neden' })),
          [409, 'Karar yazıldığında uygulandı; geri çekilemez. Uygun bulmuyorsanız kurulda "Uygun değil" imzalayın.']);
        const once = sade(await sonuc(x));
        if (ret === 'kym') await imza('uretim', id, 'uretim');
        await imza(ret, id, ret === 'kym' ? 'kalite-yonetim' : 'uretim', 'ret', 'ORN uygun değil');
        assert.deepEqual([sade(await sonuc(x)), await kayitKarari(h), (await kurulOku('kalite', id)).redBekliyor], [once, 'kabul', true]);
        assert.deepEqual(cevap(await belgeYaz('ncr', ncr, { durum: 'Kapalı' })), NCR);
        return { id, ncr };
      };
      const kabul = (kim: string, id: number, gerekce = 'ORN risk kabul') => istek<Hata>(kim, 'POST', `/kalite-merkezi/kurullar/${id}/ret-kabul`, { gerekce });
      const YETKI = [403, 'Reddi onaylayan birimin yetkilisi kabul eder; kararı yazan ve reddeden kabul edemez.'];

      const a = await reddedilen('uretim');
      assert.deepEqual(await gorevler(a.id, 'kurul-ret-kabulu-bekliyor'), [':kym']);
      assert.deepEqual([cevap(await kabul('uretim', a.id)), cevap(await kabul('kalite', a.id))], [YETKI, YETKI]);
      assert.equal((await kabul('kym', a.id)).durum, 200);
      assert.deepEqual([await gorevler(a.id, 'kurul-ret-kabulu-bekliyor'), (await kurulOku('kalite', a.id)).redKabulu?.kisi], [[], 'Deneme kym']);
      assert.deepEqual(cevap(await kabul('kym', a.id)), [409, 'Bu kurulda kabul bekleyen ret yok.']);
      assert.equal((await belgeYaz('ncr', a.ncr, { durum: 'Kapalı' })).durum, 200);

      // Onaylayan birimin tek yetkilisi reddetti: kabul yöneticinindir. DÖF'ün açılması yetmez, kapanması çözer.
      const b = await reddedilen('kym');
      assert.deepEqual(await gorevler(b.id, 'kurul-ret-kabulu-bekliyor'), [':yonetici']);
      const dof = randomUUID();
      assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/kayitlar/capa/${dof}/yaz`, { govde: { id: dof, no: 'ORN-DOF-1', ncrRef: b.ncr, durum: 'Açık' }, surum: null })).durum, 200);
      assert.deepEqual(cevap(await belgeYaz('ncr', b.ncr, { durum: 'Kapalı' })), NCR);
      assert.equal((await belgeYaz('capa', dof, { durum: 'Kapalı', adim: 8, etkinlik: 'Etkin', kokNeden: 'ORN neden' })).durum, 200);
      assert.deepEqual([await gorevler(b.id, 'kurul-ret-kabulu-bekliyor'), (await kurulOku('kalite', b.id)).redBekliyor], [[], false]);
      assert.equal((await belgeYaz('ncr', b.ncr, { durum: 'Kapalı' })).durum, 200);

      // Onayı verebilecek kimse yok: Geç'te tek çıkış role kişi atamaktır, o ana dek kayıt kapanmaz.
      const c = await kurulAc(await hatali(await calisan('kol'), 1), 'hurda', { kim: 'yonetici' });
      await islemAl('kym', KURUL.kym);
      try {
        await imza('kalite', c, 'kalite');
        await imza('uretim', c, 'uretim');
        assert.deepEqual([(await kurulOku('kalite', c)).satirlar.at(-1)?.hal, (await ncrHali(c))!.durum], ['imzacisiz', 'Açık']);
      } finally { await islemVer('kym', KURUL.kym); }
      assert.equal((await imza('kym', c, 'kalite-yonetim')).govde.hal, 'onaylandi');
      assert.equal((await ncrHali(c))!.durum, 'Kapalı');
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar LIKE 'kalite-merkezi.kurul-%'"); }
  });

  test('KR-19: müdürün etkin vekili kurulda müdür yerine imzalayamaz', async () => {
    await kisiEkle('vekil', 'satin_alma', [KURUL.satin]);
    await o().sahip.sorgu(
      `INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id) VALUES ($1, $2, 'satin-alma.onayla', current_date - 1, current_date + 1, $1)`,
      [kisiler.get('mudur'), kisiler.get('vekil')]);
    try {
      assert.ok((await kullanici('vekil')).vekaletIslemleri?.includes('satin-alma.onayla'), 'vekâlet etkin');
      const id = await kurulAc(await hatali(await calisan('kol'), 1), 'hurda', { ciddiyet: 'Kritik' });
      for (const [kim, birim] of [['uretim', 'uretim'], ['cam', 'cam'], ['kym', 'kalite-yonetim'], ['satin', 'satin-alma']] as const) await imza(kim, id, birim);
      assert.deepEqual([cevap(await imza('vekil', id, 'genel-mudur')), await gorevler(id), await imzaSayisi(id)],
        [[403, 'Genel müdür adına imza yetkiniz yok.'], ['genel-mudur:mudur'], 5]);
    } finally { await islemAl('vekil', KURUL.satin); }
  });

  test('KR-23: imza beklerken hatalı parçanın etiketi okutulursa "Kurul imzasında" der, komut açmaz', async () => {
    const x = await calisan('kol');
    const h = await hatali(x, 2);
    const lot = (await o().vt.tek<{ no: string }>('SELECT lot_no AS no FROM stok_refakat_partisi WHERE hatali_kaydi_id = $1', [h]))!.no;
    interface Okutma { lotSecenekleri?: Record<'isEmri' | 'teslimEt', { acik: boolean; metin: string }> }
    const okut = async () => {
      const c = await istek<Okutma & Hata>('operator', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(lot)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return [c.govde.lotSecenekleri?.isEmri, c.govde.lotSecenekleri?.teslimEt].map((s) => [s?.acik, s?.metin]);
    };
    const KURULDA = 'Kurul imzasında; imzalar bitince karar uygulanır.';
    assert.deepEqual(await okut(), [[false, 'Kalite kararı bekliyor.'], [false, 'Kalite kararı bekliyor.']]);
    const id = await kurulAc(h, 'hurda');
    assert.deepEqual(await okut(), [[false, KURULDA], [false, KURULDA]]);
    await imza('uretim', id, 'uretim', 'ret', 'ORN neden');
    assert.deepEqual(await okut(), [[false, 'Kalite kararı bekliyor.'], [false, 'Kalite kararı bekliyor.']]);
  });

  test('KR-24: geç imzada karar, sayım ve stok uygulama anına ve yazan adına girer; yazıldığı an kurulda kalır', async () => {
    const x = await calisan('kol');
    const h = await hatali(x, 2);
    const id = await kurulAc(h, 'hurda');
    await o().sahip.sorgu('ALTER TABLE kalite_merkezi_kurul DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE kalite_merkezi_kurul SET yazildi = yazildi - interval '30 hours' WHERE id = $1", [id]);
    await o().sahip.sorgu('ALTER TABLE kalite_merkezi_kurul ENABLE TRIGGER USER');
    await imza('uretim', id, 'uretim');
    assert.equal((await imza('kym', id, 'kalite-yonetim')).govde.hal, 'onaylandi');
    const r = (await o().vt.tek<{ kisi: number; karar: number; sayim: number; stok: number; sayimKisi: number }>(
      `SELECT h.karar_kisi_id AS kisi, extract(epoch FROM h.karar_zamani - k.yazildi)::int / 3600 AS karar,
              (SELECT extract(epoch FROM max(y.zaman) - k.yazildi)::int / 3600 FROM uretim_sayimi y WHERE y.is_emri_id = h.kalite_is_emri_id) AS sayim,
              (SELECT y.kisi_id FROM uretim_sayimi y WHERE y.is_emri_id = h.kalite_is_emri_id ORDER BY y.id DESC LIMIT 1) AS "sayimKisi",
              (SELECT extract(epoch FROM max(s.zaman) - k.yazildi)::int / 3600 FROM stok_hareketi s WHERE s.malzeme_id = $2) AS stok
         FROM kalite_merkezi_kurul k JOIN uretim_emirleri_hatali_kaydi h ON h.id = k.hatali_kaydi_id WHERE k.id = $1`, [id, x.hm]))!;
    assert.deepEqual(r, { kisi: kisiler.get('kalite'), karar: 30, sayim: 30, stok: 30, sayimKisi: kisiler.get('kalite') });
    const k = await kurulOku('kalite', id);
    assert.equal(Math.round((Date.parse(k.kapanis!.zaman) - Date.parse(k.zaman)) / 3_600_000), 30);
  });

  test('KR-25: imzacı yalnız kendi kurulunu görür; sırası gelmeyen, yabancı ve olmayan kurul 404', async () => {
    const id = await kurulAc(await hatali(await calisan('kol'), 1), 'hurda');
    const oku = async (kim: string, kurulId = id) => [(await istek(kim, 'GET', `/kalite-merkezi/kurullar/${kurulId}`)).durum, (await listem(kim)).includes(kurulId)];
    assert.deepEqual([await oku('uretim'), await oku('kym'), await oku('satin')], [[200, true], [404, false], [404, false]]);
    for (const yol of ['', `/${id}`]) assert.equal((await istek('operator', 'GET', `/kalite-merkezi/kurullar${yol}`)).durum, 403);
    await imza('uretim', id, 'uretim');
    assert.deepEqual([await oku('uretim'), await oku('kym'), await oku('kalite'), await oku('kalite', 999999)], [[200, true], [200, true], [200, true], [404, false]]);
    assert.deepEqual(Object.keys(await kurulOku('kym', id)).sort(), [
      'adet', 'ciddiyet', 'dosyalar', 'emirNo', 'geriCekebilir', 'gerekce', 'hakkim', 'hal', 'hataliId', 'id', 'inceleme', 'kapanis', 'karar', 'kip', 'lot', 'neden',
      'opAd', 'opNo', 'parcaAd', 'parcaNo', 'redBekliyor', 'redKabulEdebilir', 'redKabulu', 'satirlar', 'yazan', 'zaman'].sort());
    // Lot numarası yalnız Kalite Merkezi'ni görene döner.
    const kritik = await kurulAc(await hatali(await calisan('kol'), 1), 'hurda', { ciddiyet: 'Kritik' });
    const lotlar = [(await kurulOku('kalite', kritik)).lot, (await kurulOku('satin', kritik)).lot];
    assert.deepEqual([lotlar[0] === null, lotlar[1]], [false, null]);
    // Kararın uygunsuzluk kaydı da.
    const kayitlar = [(await kurulOku('kalite', kritik)).ncrKimlik, (await kurulOku('satin', kritik)).ncrKimlik];
    assert.deepEqual([typeof kayitlar[0], kayitlar[1]], ['string', undefined]);
    assert.equal((await istek('kym', 'GET', `/kalite-merkezi/kurullar/${id}/dosyalar/${randomUUID()}`)).durum, 404);
  });

  test('KR-26: karardan sonra ciddiyet yükseltilemez; düşürülebilir', async () => {
    const YUKSELMEZ = [409, 'Ciddiyet karardan sonra yükseltilemez.'];
    const h = await hatali(await calisan('kol'), 1);
    const minor = await kararVer(h, 'kabul', { ciddiyet: 'Minör' });
    assert.deepEqual(cevap(await belgeYaz('ncr', minor.kayit.ncrKimlik!, { ciddiyet: 'Majör' })), YUKSELMEZ);
    const id = await kurulAc(await hatali(await calisan('kol'), 1), 'kabul');
    await imza('uretim', id, 'uretim');
    await imza('kym', id, 'kalite-yonetim');
    const ncr = (await ncrHali(id))!.kimlik;
    assert.deepEqual(cevap(await belgeYaz('ncr', ncr, { ciddiyet: 'Kritik' })), YUKSELMEZ);
    assert.equal((await belgeYaz('ncr', ncr, { ciddiyet: 'Minör' })).durum, 200);
    assert.equal((await belgeYaz('ncr', ncr, { ciddiyet: 'Majör' })).durum, 200, 'kurulun imzaladığı düzeye geri döner');
  });

  test('KR-29: kararı sistem yöneticisi yazdıysa telafi yolu ona da söylenir', async () => {
    const id = await kurulAc(await hatali(await calisan('kol'), 1), 'hurda', { kim: 'yonetici' });
    await imza('kalite', id, 'kalite');
    await imza('uretim', id, 'uretim');
    const son = await imza('kym', id, 'kalite-yonetim');
    assert.deepEqual([son.durum, son.govde.hal], [200, 'onaylandi'], JSON.stringify(son.govde));
    const b = await o().vt.tek<{ metin: string }>(
      "SELECT metin FROM bildirim_kaydi WHERE tur = 'kalite-merkezi.kurul-karari-onaylandi' AND kisi_id = $1 ORDER BY id DESC LIMIT 1", [kisiler.get('yonetici')]);
    assert.match(b!.metin, /Eksik kalan adet için kayıttan telafi emri açabilirsiniz\.$/);
  });

  const dosyaEkle = async (kayit: number, kimlik: string, ad: string) => {
    const pdf = Buffer.from(`%PDF-1.4\n% ${kimlik}\n%%EOF\n`);
    const ozet = createHash('sha256').update(pdf).digest('hex');
    assert.equal((await istek('kalite', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: pdf.toString('base64') })).durum, 200);
    const b = await istek<Hata>('kalite', 'POST', `/kalite-merkezi/dosyalar/${kimlik}/bagla`, { ozet, ad });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const y = await istek<Hata>('kalite', 'POST', `/kalite-merkezi/kayitlar/belge/b-${kimlik}/yaz`,
      { govde: { id: `b-${kimlik}`, ad, assetId: kimlik, mime: 'application/pdf', tarih: '2026-01-01', bagli: { col: 'hatali', id: String(kayit) } }, surum: null });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
  };
  const ham = async (kim: string, yol: string) => (await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerezler.get(kim) ?? '' } })).statusCode;

  test('KR-25: imzacı yalnız kendi kurulunun dosyasını açar; karardan sonra eklenen dosya işaretlidir', async () => {
    const x = await calisan('kol');
    const [h, baska] = [await hatali(x, 1), await hatali(x, 1)];
    await dosyaEkle(h, 'orn-e1-once', 'ORN once.pdf');
    await dosyaEkle(baska, 'orn-e1-baska', 'ORN baska.pdf');
    const id = await kurulAc(h, 'hurda');
    await dosyaEkle(h, 'orn-e1-sonra', 'ORN sonra.pdf');
    assert.deepEqual((await kurulOku('uretim', id)).dosyalar.map((d) => [d.kimlik, d.sonradan]).sort(), [['orn-e1-once', false], ['orn-e1-sonra', true]]);
    const ac = (kim: string, kimlik: string) => ham(kim, `/kalite-merkezi/kurullar/${id}/dosyalar/${kimlik}`);
    assert.deepEqual([await ac('uretim', 'orn-e1-once'), await ac('uretim', 'orn-e1-baska'), await ac('cam', 'orn-e1-once')], [200, 404, 404]);
  });

  test('4877: yazanın hesabı kapansa da karar yazan adına uygulanır; hesabı kapanan imzacı yetkili sayılmaz', async () => {
    await kisiEkle('yazan', 'kalite', [KURUL.kalite]);
    const h = await hatali(await calisan('kol'), 1);
    const id = await kurulAc(h, 'hurda', { kim: 'yazan' });
    await o().sahip.sorgu("UPDATE kisi SET aktif = false WHERE kullanici_adi = 'yazan'");
    await imza('uretim', id, 'uretim');
    await o().sahip.sorgu("UPDATE kisi SET aktif = false WHERE kullanici_adi = 'kym'");
    try {
      assert.deepEqual((await kurulOku('yonetici', id)).satirlar.at(-1)?.hal, 'yetkilisiz');
      assert.deepEqual([(await listem('yonetici')).includes(id), (await kurulOku('yonetici', id)).hakkim], [true, { birim: 'kalite-yonetim', yerine: true }]);
    } finally { await o().sahip.sorgu("UPDATE kisi SET aktif = true WHERE kullanici_adi = 'kym'"); }
    const son = await imza('kym', id, 'kalite-yonetim');
    assert.deepEqual([son.durum, son.govde.hal, await kayitKarari(h)], [200, 'onaylandi', 'hurda'], JSON.stringify(son.govde));
    assert.equal((await o().vt.tek<{ k: number }>('SELECT karar_kisi_id AS k FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [h]))!.k, kisiler.get('yazan'));
  });

  test('KR-14: Geç\'te kurul sürerken uygunsuzluk kaydı silinemez', async () => {
    await ayarYaz('kalite-merkezi.kurul-kabul', 'gec');
    try {
      const id = await kurulAc(await hatali(await calisan('kol'), 1), 'kabul');
      const n = (await ncrHali(id))!;
      const c = await istek<Hata>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${n.kimlik}/sil`, { surum: n.surum });
      assert.deepEqual(cevap(c), [409, 'Hatalı parça kararının kurul imzası sürüyor ya da ret çözülmedi; uygunsuzluk kaydı kapatılamaz, silinemez.']);
      assert.equal((await ncrHali(id))?.durum, 'Açık');
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar LIKE 'kalite-merkezi.kurul-%'"); }
  });

  test('KR-14: Geç\'te retten önce kapanmış DÖF reddi çözmez', async () => {
    await ayarYaz('kalite-merkezi.kurul-kabul', 'gec');
    try {
      const id = await kurulAc(await hatali(await calisan('kol'), 1), 'kabul');
      const n = (await ncrHali(id))!;
      const dof = randomUUID();
      assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/kayitlar/capa/${dof}/yaz`, { govde: { id: dof, no: 'ORN-DOF-E4', ncrRef: n.kimlik, durum: 'Açık' }, surum: null })).durum, 200);
      assert.equal((await belgeYaz('capa', dof, { durum: 'Kapalı', adim: 8, etkinlik: 'Etkin', kokNeden: 'ORN neden' })).durum, 200);
      assert.equal((await imza('uretim', id, 'uretim', 'ret', 'ORN neden')).durum, 200);
      assert.deepEqual([(await kurulOku('kalite', id)).redBekliyor, (await belgeYaz('ncr', n.kimlik, { durum: 'Kapalı' })).durum], [true, 409]);
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar LIKE 'kalite-merkezi.kurul-%'"); }
  });

  test('KR-28: karar geri çekilince de açık telafi varsa Planlamaya haber gider', async () => {
    await o().sahip.sorgu("INSERT INTO bildirim_olay_acik (tur, acik) VALUES ('kalite-merkezi.telafili-karar-dondu', true) ON CONFLICT (tur) DO UPDATE SET acik = true");
    const x = await calisan('kol');
    const id = await kurulAc(await hatali(x, 2), 'hurda');
    const no = `ORN-TF-${randomUUID().slice(0, 8)}`;
    await o().sahip.sorgu(`INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, emir_turu, telafi_kaynak_emir_id)
       VALUES ($1, 'P', 'Deneme', 2, $2, $3, 'telafi', $4)`, [no, kisiler.get('planlama_proje'), x.mm, x.e]);
    assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/kurullar/${id}/geri-cek`, { gerekce: 'ORN neden' })).durum, 200);
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'kalite-merkezi.telafili-karar-dondu' AND kisi_id = $1 AND metin LIKE $2", [kisiler.get('planlama_proje'), `%${no}%`]))!.n, 1);
  });

  test('KR-14: Geç\'te onay biriminin yetkilisi kararı kendi yazdıysa reddi kabul edemez', async () => {
    await ayarYaz('kalite-merkezi.kurul-kabul', 'gec');
    await islemVer('kalite', KURUL.kym);
    await islemAl('kym', KURUL.kym);
    try {
      const id = await kurulAc(await hatali(await calisan('kol'), 1), 'kabul');
      await imza('uretim', id, 'uretim', 'ret', 'ORN neden');
      assert.deepEqual(await gorevler(id, 'kurul-ret-kabulu-bekliyor'), [':yonetici']);
      assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/kurullar/${id}/ret-kabul`, { gerekce: 'ORN' })).durum, 403);
    } finally { await islemAl('kalite', KURUL.kym); await islemVer('kym', KURUL.kym); await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar LIKE 'kalite-merkezi.kurul-%'"); }
  });

  test('KR-8: aynı anda iki karar: tek kurul açılır, öteki 409', async () => {
    const x = await calisan('kol');
    const h = await hatali(x, 2);
    const c = await sirayla(x.e, () => kararIste(h, 'hurda'), () => kararIste(h, 'kabul', { ciddiyet: 'Kritik' }));
    assert.deepEqual([c.map((r) => r.durum), (await listem('kalite', h)).length], [[200, 409], 1]);
    const y = await calisan('kol');
    const g = await hatali(y, 2);
    const d = await sirayla<Cevap, Cevap>(y.e, () => kararIste(g, 'hurda'), () => istek('operator', 'POST', `/uretim-emirleri/${y.e}/hatali-kayitlari/${g}/iptal`));
    assert.deepEqual([d.map((r) => r.durum), (await kayitlar(y.e)).length], [[200, 409], 1]);
  });

  test('4877: ciddiyeti boş ya da tanınmayan karar 400; kurul açılmaz, karar yazılmaz', async () => {
    const h = await hatali(await calisan('kol'), 1);
    for (const ciddiyet of ['', 'Ağır', null, 'minör']) assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/hatali/${h}/karar`, { karar: 'hurda', ncrKimlik: randomUUID(), ciddiyet, not: null })).durum, 400, String(ciddiyet));
    assert.deepEqual([await listem('kalite', h), await kayitKarari(h)], [[], null]);
  });

  test('KR-12: Durdur\'da katılacağı adım zaten başlamışsa durmaz', async () => {
    await ayarYaz('kalite-merkezi.kurul-hurda', 'durdur');
    try {
      const x = await calisan('kol', 3);
      const h = await hatali(x, 2);
      await bitir(x.e, 8);
      await basla(x.e);
      const id = await kurulAc(h, 'hurda');
      await bitir(x.e, 8);
      await assert.rejects(basla(x.e), /kurul imzasında; imzalar bitmeden adım başlamaz/);
      await imza('uretim', id, 'uretim');
      assert.equal((await imza('kym', id, 'kalite-yonetim')).govde.hal, 'onaylandi');
      await basla(x.e);
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar LIKE 'kalite-merkezi.kurul-%'"); }
  });

  test('4877: Geç\'te hurdanın MRB kararı bu arada değiştiyse son imza kaydı kapatmaz', async () => {
    await ayarYaz('kalite-merkezi.kurul-hurda', 'gec');
    try {
      const id = await kurulAc(await hatali(await calisan('kol'), 1), 'hurda');
      const n = (await ncrHali(id))!;
      assert.equal((await belgeYaz('ncr', n.kimlik, { mrb: 'Karar bekliyor' })).durum, 200);
      await imza('uretim', id, 'uretim');
      assert.equal((await imza('kym', id, 'kalite-yonetim')).govde.hal, 'onaylandi');
      assert.equal((await ncrHali(id))!.durum, 'Açık');
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar LIKE 'kalite-merkezi.kurul-%'"); }
  });

  test('4877: yalnız onay verip Kalite Merkezi yazmayan kişi kurula karar gönderemez', async () => {
    await kisiEkle('yazmaz', 'operator', ['oku', 'onayla']);
    const h = await hatali(await calisan('kol'), 1);
    assert.equal((await kararIste(h, 'hurda', { kim: 'yazmaz' })).durum, 403);
    assert.deepEqual([await listem('kalite', h), await kayitKarari(h)], [[], null]);
  });

  test('4877: imzacı ve onay yetkisi olmayan kişi kararı geri çekemez', async () => {
    await kisiEkle('onaysiz', 'operator', ['oku', 'yaz']);
    const id = await kurulAc(await hatali(await calisan('kol'), 1), 'hurda');
    for (const kim of ['uretim', 'onaysiz']) assert.equal((await istek(kim, 'POST', `/kalite-merkezi/kurullar/${id}/geri-cek`, { gerekce: 'ORN neden' })).durum, 403, kim);
    assert.equal((await kurulOku('kalite', id)).hal, 'bekliyor');
  });

  test('5364: bu dosyadaki her kayıt yazmasının izi vardır, izi yazan kaydı yazandır', async () => {
    assert.ok(await izleriDenetle(ortam!) > 0);
  });
});
