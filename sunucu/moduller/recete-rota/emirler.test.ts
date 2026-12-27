import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { bilesenIkamesiGeriAl, bilesenIkamesiYap, emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { emirleriCevir } from './kurallar.ts';
import type { EmirKaydi } from './kurallar.ts';

// Emir dilimi: uretim-emirleri kayıtları prototipin st.orders, opStatus ve opProg biçiminde (kart #1185). Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';

describe('recete-rota emir dilimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let revizyonId = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  // Terminal komutlarının HTTP ucu yok (238 H3): terminal onları Arkon üzerinden uretim-emirleri/disari.ts ile yapar.
  const terminalKomutu = async (id: number, yol: string, govde?: unknown): Promise<{ durum: number; govde: { mesaj?: string } }> => {
    const k = kullanicilar.get('operator')!;
    const komut = yol.replace(/^\//, '');
    try {
      await o().vt.tx((db) => {
        if (komut === 'baslat') return emirBaslat(db, k, id);
        if (komut === 'bitir') return emirBitir(db, k, id, (govde as { saglamAdet?: number } | undefined)?.saglamAdet);
        if (komut === 'sayim') return emirSayim(db, k, id, sayimGovdesi.parse(govde));
        throw new Error(`bilinmeyen komut ${yol}`);
      });
      return { durum: 200, govde: {} };
    } catch (h) {
      if (h instanceof UygulamaHatasi) return { durum: h.durum, govde: h.govde() };
      throw h;
    }
  };
  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    await giris(kullaniciAdi);
  }

  async function yalnizSayfaKisisi(kullaniciAdi: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi}`]);
    await o().vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.recete-rota')", [rol?.id]);
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
      for (const r of kisi.roller) if (r.id !== rol?.id) await rolAl(db, yoneticiId, yeni, r.id);
    });
    await giris(kullaniciAdi);
  }

  async function makineKur(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`REM${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`REI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]);
    // UE20: iş başlatan test kişileri bu istasyonda yetkindir.
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist?.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`REMK${sayac}`, 'Tezgah', ist?.id]);
    if (!m) throw new Error('makine kurulamadı');
    return m.id;
  }

  async function mamulKur(): Promise<number> {
    sayac += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('RE-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    const r = await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'RE-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`re-dnm-${sayac}`, sayac, JSON.stringify({ id: `re-dnm-${sayac}`, com: { ad: `Deneme mamul ${sayac}` } }), yoneticiId],
    );
    if (!r) throw new Error('kart kurulamadı');
    return r.no;
  }

  const adim = (sira: number, makine: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1.5',
    terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });

  async function emirAc(adetSayisi: number, ek: { taslak?: boolean } = {}): Promise<number> {
    const m = await makineKur();
    const kim = kullanicilar.get('planlama_proje');
    if (kim === undefined) throw new Error('planlama kişisi yok');
    const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, kim, {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: adetSayisi, baslangic: '2030-01-02', teslim: '2030-01-20', oncelik: 2, aciklama: 'Deneme notu', kaynakRotaRevizyonId: revizyonId,
      isEmirleri: [adim(1, m), adim(2, m), adim(3, m)], ...(ek.taslak ? { taslak: true } : {}),
    }));
    return uretimEmriId;
  }

  // Başlamış adımlar planın alanıdır (658 b): emir dilimiyle birlikte planın birleşik durum ucundan okunur (yetkisi durum ucununkiyle aynı).
  const durum = async (ad: string): Promise<DurumCevabi> => {
    const c = await istek<DurumCevabi>(ad, 'GET', '/plan/planlama-kaynagi');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const siparis = async (id: number) => {
    const d = await durum('yonetici');
    const emir = d.emirler?.orders.find((x) => x.id === String(id));
    assert.ok(emir, `emir dilimde yok: ${String(id)}`);
    return { emir, opStatus: d.emirler?.opStatus ?? {}, opProg: d.emirler?.opProg ?? {}, opSaglam: d.emirler?.opSaglam ?? {} };
  };
  const ayrinti = async (id: number): Promise<AdimliEmirAyrintisi> => (await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', `/adimli-emirler/${id}`)).govde.emir;

  before(async () => {
    ortam = await testVeritabaniKur('recete_rota_emir');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('RR.EMIR', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await giris('yonetici');
    await kisiEkle('planlama_proje', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    await yalnizSayfaKisisi('sadece_sayfa');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('RE-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    urunNo = await mamulKur();
    // Emrin kaynak revizyonu gerçek bir satırdır (emir -> revizyon yabancı anahtarı, karar 278 a).
    revizyonId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('EMR-1: açılan emir prototipin alan adlarıyla gelir; durum, öncelik, tarih, not ve kaynak revizyon eşlenir, bekleyen adım opStatus\'ta yoktur', async () => {
    const id = await emirAc(10);
    const { emir, opStatus, opProg } = await siparis(id);
    assert.deepEqual(
      { ...emir, no: 'x', created: 0 },
      { id: String(id), kayitNo: id, no: 'x', itemId: String(urunNo), qty: 10, start: '2030-01-02', due: '2030-01-20', priority: 2, note: 'Deneme notu', rev: String(revizyonId), parcaRev: null, parcaRevId: null,
        status: 'serbest', created: 0, doneAt: null, tur: 'seri', parentId: null, kol: null, birlestigiId: null, surum: emir.surum },
    );
    assert.match(emir.no, /\S/);
    assert.ok(emir.created > Date.parse('2020-01-01'), 'açılma zamanı milisaniyedir');
    assert.deepEqual(Object.keys(opStatus).filter((k) => k.startsWith(`${String(id)}|`)), []);
    assert.deepEqual(Object.keys(opProg).filter((k) => k.startsWith(`${String(id)}|`)), []);
    const taslak = await emirAc(5, { taslak: true });
    assert.equal((await siparis(taslak)).emir.status, 'taslak');
  });

  test('EMR-2: terminalde başlatılan iş emri çalışıyor, sayılan adet ilerleme, bitirilen tamam görünür; emir üretimde, bitince tamam ve doneAt dolu (Faz 5)', async () => {
    const id = await emirAc(10);
    const adimAnahtari = (sira: number) => `${String(id)}|root|${String(sira)}`;
    const terminal = (yol: string, govde?: unknown) => terminalKomutu(id, yol, govde);

    assert.equal((await terminal('/baslat')).durum, 200);
    let s = await siparis(id);
    assert.equal(s.emir.status, 'uretimde');
    assert.equal(s.opStatus[adimAnahtari(1)], 'calisiyor');
    assert.equal(s.opProg[adimAnahtari(1)], undefined, 'sayım gelmeden ilerleme yok');

    assert.equal((await terminal('/sayim', { tur: 'saglam', adet: 4 })).durum, 200);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    s = await siparis(id);
    assert.equal(s.opProg[adimAnahtari(1)], 4);
    assert.equal(s.opSaglam[adimAnahtari(1)], undefined, 'süren adımın sağlamı opProg\'dadır');

    assert.equal((await terminal('/bitir', { saglamAdet: 9 })).durum, 200);
    s = await siparis(id);
    assert.equal(s.opStatus[adimAnahtari(1)], 'tamam');
    assert.equal(s.opProg[adimAnahtari(1)], undefined, 'biten adımın ilerlemesi durumdan okunur');
    assert.equal(s.opSaglam[adimAnahtari(1)], 9, 'B18: biten adımın kayıtlı sağlamı');
    assert.equal(s.opSaglam[adimAnahtari(2)], undefined);
    assert.equal(s.opStatus[adimAnahtari(2)], undefined, 'sıradaki adım bekliyor');
    assert.equal(s.emir.status, 'uretimde');

    for (const sira of [2, 3]) {
      assert.equal((await terminal('/baslat')).durum, 200);
      assert.equal((await terminal('/bitir', { saglamAdet: 9 })).durum, 200);
      assert.equal((await ayrinti(id)).isEmirleri[sira - 1]?.durum, 'tamam');
    }
    s = await siparis(id);
    assert.equal(s.emir.status, 'tamam');
    assert.equal(typeof s.emir.doneAt, 'number');
    assert.deepEqual([1, 2, 3].map((n) => s.opStatus[adimAnahtari(n)]), ['tamam', 'tamam', 'tamam']);
  });

  test('EMR-9 (391 a): başlamış adım kalanı, makinesi, sağlam sayacı ve emir adedi plan modülünden gelir; biten adım listede yoktur', async () => {
    const id = await emirAc(10);
    const terminal = (yol: string, govde?: unknown) => terminalKomutu(id, yol, govde);
    const no = (await siparis(id)).emir.no;
    const opNo = (await ayrinti(id)).isEmirleri[0]?.opNo;
    const calisan = async () => (await durum('yonetici')).calisanAdimlar?.find((a) => a.anahtar === `${no}|${String(opNo)}`);
    assert.equal(await calisan(), undefined, 'başlamamış adım yok');

    assert.equal((await terminal('/baslat')).durum, 200);
    assert.equal((await terminal('/sayim', { tur: 'saglam', adet: 4 })).durum, 200);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    const a = await calisan();
    assert.ok(a, 'çalışan adım durumda');
    assert.equal(a.saglam, 4);
    assert.equal(a.adet, 10);
    assert.equal(typeof a.kalanVerimliDk, 'number');
    assert.ok(a.baslangic !== null && a.sayimAni !== null && a.sayimAni >= a.baslangic);

    assert.equal((await terminal('/bitir', { saglamAdet: 9 })).durum, 200);
    assert.equal(await calisan(), undefined, 'biten adım listeden çıkar');
  });

  test('EMR-9b (3649): durdurulup devam ile dönülen adımda hazırlık kalana yeniden eklenir, duraklat eklemez; dönüşten sonra sayım hazırlığı düşürür', async () => {
    const id = await emirAc(10);
    const terminal = (yol: string, govde?: unknown) => terminalKomutu(id, yol, govde);
    const no = (await siparis(id)).emir.no;
    const isEmri = (await ayrinti(id)).isEmirleri[0];
    const opNo = isEmri?.opNo;
    const calisan = async () => (await durum('yonetici')).calisanAdimlar?.find((a) => a.anahtar === `${no}|${String(opNo)}`);
    assert.equal((await terminal('/baslat')).durum, 200);
    assert.equal((await terminal('/sayim', { tur: 'saglam', adet: 4 })).durum, 200);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    const once = await calisan();
    assert.ok(once);
    // Hazırlık 10 dk, birim 1,5 dk: 4 parça sayılmış, kalan 6 x 1,5 = 9 dk, hazırlık yok.
    assert.equal(once.kalanVerimliDk, 9);
    const olay = (olayAdi: 'duraklat' | 'durdur' | 'devam', sn: number) => o().vt.tx((db) => db.sorgu(
      `INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, durus_nedeni_id, zaman, is_emri_id)
       SELECT $1, $2, i.istasyon_id, $3, CASE WHEN $3 = 'durdur' THEN (SELECT min(id) FROM durus_nedeni) END, now() + ($4 || ' seconds')::interval, i.id
         FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 AND i.sira = 1`, [id, yoneticiId, olayAdi, String(sn)]));
    await olay('duraklat', 1);
    await olay('devam', 2);
    assert.equal((await calisan())?.kalanVerimliDk, 9, 'duraklat dönüş sayılmaz');
    await olay('durdur', 3);
    await olay('devam', 4);
    const donus = await calisan();
    assert.equal(donus?.kalanVerimliDk, 19, 'hazırlık 10 dk yeniden eklenir');
    assert.ok(donus.sayimAni !== null && donus.sayimAni > (once.sayimAni ?? ''), 'kalan dönüş anından sayılır');
    await new Promise((r) => setTimeout(r, 4200));
    assert.equal((await terminal('/sayim', { tur: 'saglam', adet: 1 })).durum, 200);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    assert.equal((await calisan())?.kalanVerimliDk, 7.5, 'dönüşten sonra ilk parça hazırlığı bitirir');
  });

  test('EMR-9d (3649): hiç parça sayılmamış adımda durdur ve devam sonrası kalan dönüş anından sayılır', async () => {
    const id = await emirAc(10);
    const terminal = (yol: string, govde?: unknown) => terminalKomutu(id, yol, govde);
    const no = (await siparis(id)).emir.no;
    const opNo = (await ayrinti(id)).isEmirleri[0]?.opNo;
    const calisan = async () => (await durum('yonetici')).calisanAdimlar?.find((a) => a.anahtar === `${no}|${String(opNo)}`);
    assert.equal((await terminal('/baslat')).durum, 200);
    const once = await calisan();
    assert.ok(once);
    assert.equal(once.sayimAni, once.baslangic, 'sayım yok: kalan adım başından sayılır');
    const olay = (olayAdi: 'durdur' | 'devam', sn: number) => o().vt.tx((db) => db.sorgu(
      `INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, durus_nedeni_id, zaman, is_emri_id)
       SELECT $1, $2, i.istasyon_id, $3, CASE WHEN $3 = 'durdur' THEN (SELECT min(id) FROM durus_nedeni) END, now() + ($4 || ' seconds')::interval, i.id
         FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 AND i.sira = 1`, [id, yoneticiId, olayAdi, String(sn)]));
    await olay('durdur', 1);
    await olay('devam', 2);
    const sonra = await calisan();
    assert.ok(sonra?.sayimAni && sonra.baslangic && sonra.sayimAni > sonra.baslangic, 'kalan dönüş anından sayılır');
    assert.equal(sonra.kalanVerimliDk, once.kalanVerimliDk, 'hazırlık hâlâ kalan: süre değişmez');
  });

  test('EMR-9c (3649): duraklatma sırasında makineyi başka iş kullandıysa (makine devri) dönüşte hazırlık eklenir', async () => {
    const id = await emirAc(10);
    const baska = await emirAc(5);
    const terminal = (yol: string, govde?: unknown) => terminalKomutu(id, yol, govde);
    const no = (await siparis(id)).emir.no;
    const opNo = (await ayrinti(id)).isEmirleri[0]?.opNo;
    const baskaAdim = (await ayrinti(baska)).isEmirleri[0]?.id;
    const calisan = async () => (await durum('yonetici')).calisanAdimlar?.find((a) => a.anahtar === `${no}|${String(opNo)}`);
    assert.equal((await terminal('/baslat')).durum, 200);
    assert.equal((await terminal('/sayim', { tur: 'saglam', adet: 4 })).durum, 200);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    assert.equal((await calisan())?.kalanVerimliDk, 9);
    // Makine devri: duraklatma anında kullanım kapanır, makineyi başka emrin adımı alır, sonra bu adım devam eder.
    await o().vt.tx(async (db) => {
      await db.sorgu(
        `INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, zaman, is_emri_id)
         SELECT emir_id, $2, istasyon_id, 'duraklat', now() + interval '1 second', is_emri_id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL`, [id, yoneticiId]);
      await db.sorgu(`UPDATE uretim_emirleri_makine_kullanimi SET bitis = now() + interval '1 second', kapatan_id = $2 WHERE emir_id = $1 AND bitis IS NULL`, [id, yoneticiId]);
      await db.sorgu(
        `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama)
         SELECT $2, $3, istasyon_id, makine_id, $4, now() + interval '2 seconds' FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 ORDER BY id DESC LIMIT 1`, [id, baska, baskaAdim, yoneticiId]);
      await db.sorgu(
        `INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, zaman, is_emri_id)
         SELECT emir_id, $2, istasyon_id, 'devam', now() + interval '3 seconds', is_emri_id FROM uretim_olayi WHERE emir_id = $1 AND olay = 'duraklat' ORDER BY id DESC LIMIT 1`, [id, yoneticiId]);
    });
    assert.equal((await calisan())?.kalanVerimliDk, 19, 'makine devri dönüşünde hazırlık yeniden eklenir');
  });

  test('EMR-10 (24 a): sonraki adımın adedi önceki adımın hurdası kadar düşer; tek kaynak uretim-emirleri, farksız adım gelmez', async () => {
    const id = await emirAc(10);
    const terminal = (yol: string, govde?: unknown) => terminalKomutu(id, yol, govde);
    const no = (await siparis(id)).emir.no;
    const [op1, op2, op3] = (await ayrinti(id)).isEmirleri.map((i) => `${no}|${String(i.opNo)}`);
    const adetler = async () => (await durum('yonetici')).adimAdetleri ?? {};
    assert.deepEqual(Object.keys(await adetler()).filter((k) => k.startsWith(`${no}|`)), [], 'hurda yokken fark yok');

    assert.equal((await terminal('/baslat')).durum, 200);
    assert.equal((await terminal('/bitir', { saglamAdet: 7 })).durum, 200);
    const a = await adetler();
    assert.equal(a[op1 ?? ''], undefined, 'biten adım gelmez');
    assert.equal(a[op2 ?? ''], 7);
    assert.equal(a[op3 ?? ''], 7, 'kayıp sonraki adımlara taşınır');

    assert.equal((await terminal('/baslat')).durum, 200);
    const c = (await durum('yonetici')).calisanAdimlar?.find((x) => x.anahtar === op2);
    assert.equal(c?.adet, 7, 'çalışan adımın adedi adımın adedidir');
  });

  test('EMR-3: iptal edilen emir iptal görünür; bölünen parti ana emre bağlı alt emir, adım aralıklı bölme kol olur', async () => {
    const iptal = await emirAc(3);
    const ip = await istek('planlama_proje', 'POST', `/adimli-emirler/${iptal}/iptal`, { surum: (await ayrinti(iptal)).surum });
    assert.equal(ip.durum, 200, JSON.stringify(ip.govde));
    assert.equal((await siparis(iptal)).emir.status, 'iptal');

    // 4282: partiler emrin bütün adedini alır; ana emir üst kayıt olur ve ekrana öyle gider.
    const dagitilan = await emirAc(20);
    const parti = await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${dagitilan}/partilere-dagit`, { partiler: [{ adet: 5 }, { adet: 15 }], surum: (await ayrinti(dagitilan)).surum });
    assert.equal(parti.durum, 200, JSON.stringify(parti.govde));
    const p = (await siparis(parti.govde.altEmirIdleri[0]!)).emir;
    assert.deepEqual([p.parentId, p.kol, p.qty], [String(dagitilan), null, 5], 'adımın başından dağıtılan parti kol değildir');
    const ust = (await siparis(dagitilan)).emir;
    assert.deepEqual([ust.qty, ust.ustKayit], [0, true], 'ana emir üst kayıt');

    const ana = await emirAc(20);
    const kolBol = await istek<{ altEmirId: number }>('planlama_proje', 'POST', `/adimli-emirler/${ana}/bol`, { adimSira: 2, adet: 3, birlesmeOpNo: 30, surum: (await ayrinti(ana)).surum });
    assert.equal(kolBol.durum, 200, JSON.stringify(kolBol.govde));
    const k = (await siparis(kolBol.govde.altEmirId)).emir;
    assert.deepEqual([k.parentId, k.kol, k.qty], [String(ana), { n: 1, m: 3 }, 3], '2. adımdan ayrılıp 3. adımda ana emre katılır');
    const yerler = Object.keys((await durum('planlama_proje')).emirler?.opYer ?? {}).filter((x) => x.startsWith(`${String(kolBol.govde.altEmirId)}|`));
    assert.deepEqual(yerler, [`${String(kolBol.govde.altEmirId)}|root|2`], 'kolun tek adımı rotanın 2. adımıdır');
  });

  test('EMR-4: emir dilimi her açık emri tek sorgu setiyle verir ve emir yetkisi olmayana null gelir; yetkili kişide dolu', async () => {
    const id = await emirAc(2);
    const sade = await durum('sadece_sayfa');
    assert.equal(sade.emirler, null, 'sayfa.recete-rota emir okumaz');
    assert.equal(sade.calisanAdimlar, null, 'emir okumayan başlamış adımı da görmez');
    assert.equal(sade.adimAdetleri, null, 'emir okumayan adım adedini de görmez');
    assert.equal((await durum('planlama_proje')).emirler?.orders.some((x) => x.id === String(id)), true);
    assert.equal((await durum('yonetici')).emirler?.orders.some((x) => x.id === String(id)), true);
  });

  test('EMR-6: Reçete ve Rota\'nın açtığı emir salt okunur Üretim Emirleri listesinde, Arkon paket kuyruğunda (tmi-ie) ve terminalin okuduğu ayrıntıda görünür (kart #1185)', async () => {
    // emre-kopyala ucu üretim emrini bu işlevle açar (rota/servis.ts emreKopyala); köprünün emir-ac komutu o uca gider.
    const id = await emirAc(10);
    const liste = await istek<{ emirler: { id: number; emirNo: string; durum: string }[] }>('yonetici', 'GET', '/uretim-emirleri');
    assert.equal(liste.durum, 200);
    const satir = liste.govde.emirler.find((e) => e.id === id);
    assert.ok(satir, 'salt okunur liste emri göstermeli');
    assert.equal(satir.durum, 'planli');

    const ilk = (await ayrinti(id)).isEmirleri[0];
    assert.ok(ilk);
    const paketler = await istek<{ belgeler: { kimlik: string }[] }>('yonetici', 'GET', '/arkon/belgeler/pkgs');
    assert.equal(paketler.durum, 200, JSON.stringify(paketler.govde));
    assert.ok(paketler.govde.belgeler.some((b) => b.kimlik === `tmi-ie-${String(ilk.id)}`), 'Arkon paket kuyruğu iş emri paketini göstermeli');

    const terminal = await istek<{ emir: { id: number; emirNo: string } }>('operator', 'GET', `/uretim-emirleri/${id}`);
    assert.equal(terminal.durum, 200);
    assert.equal(terminal.govde.emir.emirNo, satir.emirNo);
  });

  test('2486-8 (B-2484-3): emir malzeme ihtiyacı emrin kendi kopyasından; emir okuyan 200, yalnız sayfa yetkili 403, bilinmeyen emir 404', async () => {
    sayac += 1;
    const ham = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'RE-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`re-dnm-${sayac}`, sayac, JSON.stringify({ id: `re-dnm-${sayac}`, com: { ad: `Deneme hammadde ${sayac}` } }), yoneticiId]))!.no;
    const m = await makineKur();
    const kim = kullanicilar.get('planlama_proje')!;
    const { uretimEmriId: id } = await o().vt.tx((db) => uretimEmriAc(db, kim, {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 5, baslangic: '2030-01-02', teslim: '2030-01-20', oncelik: 1, aciklama: null, kaynakRotaRevizyonId: revizyonId,
      isEmirleri: [{ ...adim(1, m), bilesenler: [{ malzemeNo: ham, miktar: '2' }] }, adim(2, m)],
    }));
    type Cevap = { stokGorunur: boolean; emirler: { emirId: number; hammadde: { malzemeNo: number; kod: string | null; brut: string; verilen: string; alinacak: string }[]; eksikler: unknown[] }[] };
    const c = await istek<Cevap>('planlama_proje', 'GET', `/recete-rota/malzeme-ihtiyaci?emir=${String(id)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(c.govde.emirler.map((e) => e.emirId), [id]);
    const satir = c.govde.emirler[0]?.hammadde.find((h) => h.malzemeNo === ham);
    assert.deepEqual([satir?.brut, satir?.verilen, satir?.alinacak, satir?.kod === null], ['10', '0', '10', false]);
    assert.equal(c.govde.emirler[0]?.eksikler.length, 1);
    // B-2501-1: tek kaynak: planın malzeme ihtiyacı aynı malzemede aynı brütü (sarf düşülmüş) verir.
    const mrp = await istek<{ satirlar: { malzeme: { id: number }; brut: number }[] }>('yonetici', 'GET', '/plan/mrp-ihtiyaci');
    assert.equal(mrp.durum, 200, JSON.stringify(mrp.govde));
    assert.equal(mrp.govde.satirlar.find((x) => x.malzeme.id === ham)?.brut, Number(satir?.brut) - Number(satir?.verilen));
    const hepsi = await istek<Cevap>('planlama_proje', 'GET', '/recete-rota/malzeme-ihtiyaci');
    assert.equal(hepsi.durum, 200);
    assert.ok(hepsi.govde.emirler.some((e) => e.emirId === id), 'emir verilmezse plandaki bütün emirler');
    assert.equal((await istek('sadece_sayfa', 'GET', `/recete-rota/malzeme-ihtiyaci?emir=${String(id)}`)).durum, 403);
    assert.equal((await istek('planlama_proje', 'GET', '/recete-rota/malzeme-ihtiyaci?emir=999999')).durum, 404);

    // 3175 (Risk D1): rezerve stok okuyana, satın alma durumu satın alma ya da açık sipariş okuyana; yoksa null, sıfır uydurulmaz.
    type Ek = { stokGorunur: boolean; satinAlmaGorunur: boolean; emirler: { emirId: number; hammadde: { malzemeNo: number; rezerve: string | null; satinAlma: unknown }[] }[] };
    const hamSatiri = (c: Ek) => c.emirler.find((e) => e.emirId === id)?.hammadde.find((h) => h.malzemeNo === ham);
    const once = await istek<Ek>('yonetici', 'GET', `/recete-rota/malzeme-ihtiyaci?emir=${String(id)}`);
    assert.deepEqual([once.govde.stokGorunur, once.govde.satinAlmaGorunur, hamSatiri(once.govde)?.rezerve, hamSatiri(once.govde)?.satinAlma], [true, true, '0', null],
      'ayrılan yokken bilinen sıfır, talep yokken null');
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 3)', [ham, id]);
    const sonra = await istek<Ek>('yonetici', 'GET', `/recete-rota/malzeme-ihtiyaci?emir=${String(id)}`);
    assert.equal(hamSatiri(sonra.govde)?.rezerve, '3');
    const tumu = await istek<Ek>('yonetici', 'GET', '/recete-rota/malzeme-ihtiyaci');
    assert.deepEqual([tumu.govde.satinAlmaGorunur, tumu.govde.emirler.find((e) => e.emirId === id)?.hammadde.find((h) => h.malzemeNo === ham)?.rezerve], [false, null],
      'emir verilmezse rezerve ve satın alma okunmaz');
    const rol = (await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('test_emir_okur', 'test_emir_okur') RETURNING id"))!.id;
    for (const islem of ['sayfa.recete-rota', 'sayfa.uretim-emirleri']) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, islem]);
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme emir okur', kullaniciAdi: 'emir_okur', parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, yeni, rol);
      for (const r of kisi.roller) if (r.id !== rol) await rolAl(db, yoneticiId, yeni, r.id);
    });
    await giris('emir_okur');
    const kisitli = await istek<Ek>('emir_okur', 'GET', `/recete-rota/malzeme-ihtiyaci?emir=${String(id)}`);
    assert.equal(kisitli.durum, 200, JSON.stringify(kisitli.govde));
    assert.deepEqual([kisitli.govde.stokGorunur, kisitli.govde.satinAlmaGorunur, hamSatiri(kisitli.govde)?.rezerve, hamSatiri(kisitli.govde)?.satinAlma],
      [false, false, null, null], 'stok ve satın alma okumayan rezerveyi ve satın almayı görmez');

    // 5312: alternatifle değişen malzemenin notu emri düzenleyemeyene de gider; yalnız iki kod taşır, öteki malzemeye sızmaz.
    const kartlar: { no: number; kod: string }[] = [];
    for (const ad of ['alternatif', 'ikinci']) {
      sayac += 1;
      const kimlik = `re-dnm-${sayac}`;
      const { no } = (await o().sahip.tek<{ no: number }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         VALUES ($1, 'hammadde', 'RE-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`, [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad } }), yoneticiId]))!;
      kartlar.push({ no, kod: `RE-DNM-${sayac}` });
    }
    const [alternatif, ikinci] = [kartlar[0]!, kartlar[1]!];
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar)
      SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND sira = 1`, [id, ikinci.no]);
    type Notlu = { emirler: { emirId: number; hammadde: Record<string, unknown>[] }[] };
    const notlar = async (yol = `?emir=${String(id)}`) => new Map((await istek<Notlu>('emir_okur', 'GET', `/recete-rota/malzeme-ihtiyaci${yol}`)).govde.emirler
      .find((e) => e.emirId === id)!.hammadde.map((h) => [h['malzemeNo'], h['ikame']]));
    assert.deepEqual([...(await notlar()).values()], [undefined, undefined], 'değişim yokken not yok');
    await o().vt.tx((db) => bilesenIkamesiYap(db, yoneticiId, { uretimEmriId: id, anaNo: ham, alternatifNo: alternatif.no, kaynak: 'Deneme', kart: { setId: null, metin: 'Deneme kartı' } }));
    const notlu = await notlar();
    const ikame = notlu.get(alternatif.no) as { kod: string; istenenKod: string };
    assert.deepEqual(Object.keys(ikame).sort(), ['istenenKod', 'kod'], 'kart adı ve onay ayrıntısı gitmez');
    assert.ok(ikame.kod !== ikame.istenenKod);
    assert.deepEqual([notlu.has(ham), notlu.get(ikinci.no)], [false, undefined]);
    assert.equal((await istek('emir_okur', 'GET', `/uretim-emirleri/${String(id)}/alternatifler`)).durum, 403, 'onay ayrıntısını taşıyan uç açılmadı');
    assert.equal((await notlar('')).get(alternatif.no), undefined, 'toplu okumada not okunmaz');
    await o().vt.tx((db) => bilesenIkamesiGeriAl(db, yoneticiId, { uretimEmriId: id, alternatifNo: alternatif.no }));
    assert.deepEqual([(await notlar()).has(ham), (await notlar()).get(ham)], [true, undefined], 'geri alınınca istenen karta döner, not kalkar');
  });

  test('EMR-5: çeviri kuralı saf: katılma adımı bulunamayan alt emir kol olmaz; ortadan ayrılıp katılmayan kol ana emrin sonuna kadar yürür', () => {
    const iseEmri = (sira: number) => ({
      sira, opNo: sira * 10, durum: 'bekliyor' as const, saglamAdet: null, canliAdet: null, ad: 'A', operasyonTipiId: 1, istasyonId: null, ayarSuresiDk: null, birimSureDk: null,
    });
    const temel = {
      malzemeNo: 1, adet: 5, baslangic: null, teslim: null, oncelik: 3, aciklama: null, kaynakRotaRevizyonId: null, durum: 'planli' as const,
      emirTuru: 'seri', acilma: '2030-01-01T00:00:00Z', bitis: null, birlestigiEmirId: null, surum: 0,
    };
    const ana: EmirKaydi = { ...temel, id: 1, emirNo: 'A', ustEmirId: null, bolunmeSira: null, birlesmeOpNo: null, isEmirleri: [1, 2, 3, 4].map(iseEmri) };
    const alt = (id: number, bolunmeSira: number, birlesmeOpNo: number | null): EmirKaydi => ({ ...temel, id, emirNo: `B${String(id)}`, ustEmirId: 1, bolunmeSira, birlesmeOpNo, isEmirleri: [] });
    const c = emirleriCevir([ana, alt(2, 2, 99), alt(3, 3, null), alt(4, 1, null)]).orders;
    assert.deepEqual(c.map((x) => x.kol), [null, null, { n: 2, m: 5 }, null]);
    assert.deepEqual(c.map((x) => x.start), [null, null, null, null], 'tarih yoksa null; uydurulmaz');
  });

  test('3517: koldan bölünen partinin yeri rotadadır (üst kolun kayması); kolun ilk adımından ayrılan parti de koldur', () => {
    const iseEmri = (sira: number, opNo: number, durum: 'bekliyor' | 'calisiyor' = 'bekliyor') => ({
      sira, opNo, durum, saglamAdet: null, canliAdet: null, ad: 'A', operasyonTipiId: 1, istasyonId: null, ayarSuresiDk: null, birimSureDk: null,
    });
    const temel = {
      malzemeNo: 1, adet: 2, baslangic: null, teslim: null, oncelik: 3, aciklama: null, kaynakRotaRevizyonId: 1, durum: 'planli' as const,
      emirTuru: 'seri', acilma: '2030-01-01T00:00:00Z', bitis: null, birlestigiEmirId: null, surum: 0,
    };
    const emir = (id: number, ust: number | null, bolunmeSira: number | null, birlesmeOpNo: number | null, isEmirleri: ReturnType<typeof iseEmri>[]): EmirKaydi =>
      ({ ...temel, id, emirNo: `E${String(id)}`, ustEmirId: ust, bolunmeSira, birlesmeOpNo, isEmirleri });
    // Rota OP10-20-30-40. 2, 1'den OP20'de ayrılır (kendi sırası OP20=1, OP30=2, OP40=3).
    const c = emirleriCevir([
      emir(1, null, null, null, [iseEmri(1, 10), iseEmri(2, 20), iseEmri(3, 30), iseEmri(4, 40)]),
      emir(2, 1, 2, null, [iseEmri(1, 20), iseEmri(2, 30), iseEmri(3, 40)]),
      emir(3, 2, 2, null, [iseEmri(1, 30, 'calisiyor'), iseEmri(2, 40)]),
      emir(4, 2, 1, 40, [iseEmri(1, 20), iseEmri(2, 30)]),
      emir(5, 2, 1, null, [iseEmri(1, 20), iseEmri(2, 30), iseEmri(3, 40)]),
    ]);
    assert.deepEqual(c.orders.map((x) => x.kol), [null, { n: 1, m: 5 }, { n: 2, m: 5 }, { n: 1, m: 4 }, { n: 1, m: 5 }],
      '3 kolun OP30\'unda ayrılır; 4 kolun ilk adımından ayrılıp OP40\'ta katılır; 5 kolun ilk adımından ayrılıp sona yürür');
    assert.equal(c.opStatus['3|root|3'], 'calisiyor', 'kolun kolunda durum anahtarı rotadaki yerdir (OP30 = 3)');
  });

  test('1082 a: bitmiş emir sahibinin kapanış sonucunu taşır; kaydı olmayan bitmiş emir null, bitmemiş emirde alan yok', () => {
    const temel = {
      malzemeNo: 1, adet: 5, baslangic: null, teslim: null, oncelik: 3, aciklama: null, kaynakRotaRevizyonId: 7, emirTuru: 'seri',
      acilma: '2030-01-01T00:00:00Z', bitis: '2030-01-02T00:00:00Z', ustEmirId: null, bolunmeSira: null, birlestigiEmirId: null, birlesmeOpNo: null, surum: 1, isEmirleri: [],
    };
    const emir = (id: number, durum: EmirKaydi['durum']): EmirKaydi => ({ ...temel, id, emirNo: `E${String(id)}`, durum });
    const c = emirleriCevir([emir(1, 'bitti'), emir(2, 'bitti'), emir(3, 'bitti'), emir(4, 'basladi')], new Map([[1, 'tamamlandi'], [2, 'saglamsiz']])).orders;
    assert.deepEqual(c.map((x) => x.kapanisSonucu), ['tamamlandi', 'saglamsiz', null, undefined]);
    assert.equal('kapanisSonucu' in (emirleriCevir([emir(4, 'basladi')]).orders[0] ?? {}), false);
  });

  test('4282: üst kayıt (partilere dağıtılmış ana emir) ekrana ustKayit: true ile gider; öbür emirde alan yok', () => {
    const temel = {
      malzemeNo: 1, adet: 0, baslangic: null, teslim: null, oncelik: 3, aciklama: null, kaynakRotaRevizyonId: 7, emirTuru: 'seri',
      acilma: '2030-01-01T00:00:00Z', bitis: null, ustEmirId: null, bolunmeSira: null, birlestigiEmirId: null, birlesmeOpNo: null, surum: 1, isEmirleri: [],
    };
    const c = emirleriCevir([
      { ...temel, id: 1, emirNo: 'E1', durum: 'basladi', ustKayit: true },
      { ...temel, id: 2, emirNo: 'E2', durum: 'planli', ustKayit: false },
      { ...temel, id: 3, emirNo: 'E3', durum: 'planli' },
    ]).orders;
    assert.equal(c[0]?.ustKayit, true);
    assert.equal('ustKayit' in (c[1] ?? {}), false);
    assert.equal('ustKayit' in (c[2] ?? {}), false);
  });

  test('EMR-8: rotalı emrin bitmemiş adımları emirdeki iç ya da dış üretimiyle gider (UE-URY); biten adım ve rotasız emir gitmez', () => {
    const temel = {
      malzemeNo: 1, adet: 5, baslangic: null, teslim: null, oncelik: 3, aciklama: null, durum: 'planli' as const, emirTuru: 'seri', acilma: '2030-01-01T00:00:00Z',
      bitis: null, ustEmirId: null, bolunmeSira: null, birlestigiEmirId: null, birlesmeOpNo: null, surum: 1,
    };
    const isEmri = { sira: 1, opNo: 10, durum: 'bekliyor' as const, saglamAdet: null, canliAdet: null, ad: 'Torna', operasyonTipiId: 3, istasyonId: 4, ayarSuresiDk: '5', birimSureDk: '2', kaynak: null, terminGun: null };
    const fason = { ...isEmri, sira: 2, opNo: 20, istasyonId: null, ayarSuresiDk: null, birimSureDk: null, kaynak: { tur: 'fason', id: 41 }, terminGun: 6 };
    const { opYer } = emirleriCevir([
      { ...temel, id: 1, emirNo: 'A', kaynakRotaRevizyonId: 8, isEmirleri: [{ ...isEmri, durum: 'tamam' }, fason, { ...isEmri, sira: 3, opNo: 30 }] },
      { ...temel, id: 2, emirNo: 'R', kaynakRotaRevizyonId: null, isEmirleri: [isEmri] },
    ]);
    assert.deepEqual(opYer, {
      '1|root|2': { fasonId: '41', terminGun: 6, stationId: null, setup: null, cycle: null },
      '1|root|3': { fasonId: null, terminGun: null, stationId: '4', setup: 5, cycle: 2 },
    });
  });

  test('697: durum anahtarı adımın rotadaki yeridir; ek adım yer almaz, ardından gelen rota adımı kaymaz; tür yoksa ve rotasız emirde sıra yerdir', () => {
    const temel = {
      malzemeNo: 1, adet: 5, baslangic: null, teslim: null, oncelik: 3, aciklama: null, durum: 'planli' as const, emirTuru: 'seri', acilma: '2030-01-01T00:00:00Z',
      bitis: null, birlestigiEmirId: null, surum: 1, kaynakRotaRevizyonId: 8,
    };
    const adim = (sira: number, opNo: number, durum: 'bekliyor' | 'tamam', tur?: 'rota' | 'rework') => ({
      sira, opNo, durum, saglamAdet: null, canliAdet: null, ad: 'A', operasyonTipiId: 1, istasyonId: 4, ayarSuresiDk: '5', birimSureDk: '2', ...(tur ? { tur } : {}),
    });
    // Ana emir: OP10, ek adım OP11 (bitti), OP20, OP30. Kol OP20'den ayrılır (ana sırası 3), OP30'da katılır.
    const ana: EmirKaydi = { ...temel, id: 1, emirNo: 'A', ustEmirId: null, bolunmeSira: null, birlesmeOpNo: null,
      isEmirleri: [adim(1, 10, 'tamam', 'rota'), adim(2, 11, 'tamam', 'rework'), adim(3, 20, 'bekliyor', 'rota'), adim(4, 30, 'bekliyor', 'rota')] };
    const kol: EmirKaydi = { ...temel, id: 2, emirNo: 'A/1', ustEmirId: 1, bolunmeSira: 3, birlesmeOpNo: 30, isEmirleri: [] };
    const c = emirleriCevir([ana, kol]);
    assert.deepEqual(c.opStatus, { '1|root|1': 'tamam' }, 'biten ek adım rota adımını bitmiş saydırmaz');
    assert.deepEqual(Object.keys(c.opYer ?? {}), ['1|root|2', '1|root|3'], 'OP20 ve OP30 rotadaki yerleriyle');
    assert.deepEqual(c.orders[1]!.kol, { n: 1, m: 3 }, 'kol rotanın 1. adımından sonra ayrılır, 3. adımda katılır');
    assert.deepEqual(c.orders[0]!.ekAdimlar, [{ opNo: 11, tur: 'rework', ad: 'A', opId: '1', durum: 'tamam', saglam: null }], '2530 a: kök emrin ek adımı ayrıca gelir');
    assert.equal('ekAdimlar' in c.orders[1]!, false, 'ek adımı olmayan emirde alan yok');
    const eski = emirleriCevir([{ ...ana, isEmirleri: ana.isEmirleri.map(({ tur: _t, ...i }) => i) }, kol]);
    assert.deepEqual(eski.opStatus, { '1|root|1': 'tamam', '1|root|2': 'tamam' }, 'tür verilmezse eski davranış');
    assert.deepEqual(eski.orders[1]!.kol, { n: 2, m: 4 });
    const rotasiz = emirleriCevir([{ ...ana, kaynakRotaRevizyonId: null, isEmirleri: [adim(1, 10, 'tamam', 'rework'), adim(2, 20, 'tamam', 'rework')] }]);
    assert.deepEqual(rotasiz.opStatus, { '1|root|1': 'tamam', '1|root|2': 'tamam' }, 'rotasız emrin adımları kendi sırasıyla');
    assert.equal('ekAdimlar' in rotasiz.orders[0]!, false, 'rotasız emrin adımları adimlar alanındadır');
    const sayili = emirleriCevir([{ ...ana, isEmirleri: [adim(1, 10, 'tamam', 'rota'), { ...adim(2, 15, 'tamam', 'rework'), tur: 'tamir' as const, saglamAdet: 4 },
      { ...adim(3, 18, 'bekliyor', 'rework'), durum: 'calisiyor' as const, tur: 'ek' as const, canliAdet: 2 }, adim(4, 20, 'bekliyor', 'rota')] }]);
    assert.deepEqual(sayili.orders[0]!.ekAdimlar?.map((x) => [x.opNo, x.tur, x.durum, x.saglam]), [[15, 'tamir', 'tamam', 4], [18, 'ek', 'calisiyor', 2]]);
  });

  test('701: kolun iş emri sırası 1\'den başlar; anahtarı rotadaki yeridir (ayrıldığı yer kadar kayar, kendi ek adımı yer almaz)', () => {
    const temel = {
      malzemeNo: 1, adet: 5, baslangic: null, teslim: null, oncelik: 3, aciklama: null, durum: 'planli' as const, emirTuru: 'seri', acilma: '2030-01-01T00:00:00Z',
      bitis: null, birlestigiEmirId: null, surum: 1, kaynakRotaRevizyonId: 8,
    };
    const adim = (sira: number, opNo: number, durum: 'bekliyor' | 'tamam', tur: 'rota' | 'rework' = 'rota') => ({
      sira, opNo, durum, saglamAdet: null, canliAdet: null, ad: 'A', operasyonTipiId: 1, istasyonId: 4, ayarSuresiDk: '5', birimSureDk: '2', tur,
    });
    const ana: EmirKaydi = { ...temel, id: 1, emirNo: 'A', ustEmirId: null, bolunmeSira: null, birlesmeOpNo: null,
      isEmirleri: [adim(1, 10, 'tamam'), adim(2, 20, 'bekliyor'), adim(3, 30, 'bekliyor'), adim(4, 40, 'bekliyor')] };
    // Kol ana emrin 2. sırasından (OP20) ayrılır, OP40'ta katılır; önde rework, sonra OP20 (bitti) ve OP30.
    const kol: EmirKaydi = { ...temel, id: 2, emirNo: 'A/1', ustEmirId: 1, bolunmeSira: 2, birlesmeOpNo: 40,
      isEmirleri: [adim(1, 15, 'tamam', 'rework'), adim(2, 20, 'tamam'), adim(3, 30, 'bekliyor')] };
    const c = emirleriCevir([ana, kol]);
    assert.deepEqual(c.orders[1]!.kol, { n: 1, m: 4 });
    assert.deepEqual(c.opStatus, { '1|root|1': 'tamam', '2|root|2': 'tamam' }, 'kolun OP20\'si rotanın 2. adımıdır');
    assert.deepEqual(Object.keys(c.opYer ?? {}).filter((k) => k.startsWith('2|')), ['2|root|3'], 'kolun OP30\'u rotanın 3. adımı');
  });

  test('4971: yeni kolun iş emri sırası ana emrin sırasından başlar; anahtarı yine rotadaki yeridir, kolun kolu da ona göre ayrılır', () => {
    const adim = (sira: number, durum: 'bekliyor' | 'calisiyor' = 'bekliyor') => ({
      sira, opNo: sira * 10, durum, saglamAdet: null, canliAdet: null, ad: 'A', operasyonTipiId: 1, istasyonId: 4, ayarSuresiDk: '5', birimSureDk: '2',
    });
    const emir = (id: number, ust: number | null, bolunmeSira: number | null, birlesmeOpNo: number | null, isEmirleri: EmirKaydi['isEmirleri']): EmirKaydi => ({
      malzemeNo: 1, adet: 2, baslangic: null, teslim: null, oncelik: 3, aciklama: null, kaynakRotaRevizyonId: 8, durum: 'planli', emirTuru: 'seri', acilma: '2030-01-01T00:00:00Z',
      bitis: null, birlestigiEmirId: null, surum: 0, id, emirNo: `E${String(id)}`, ustEmirId: ust, bolunmeSira, birlesmeOpNo, isEmirleri,
    });
    // Rota OP10-20-30-40. 2, 1'den OP20'de; 3, 2'den OP30'da ayrılır.
    const c = emirleriCevir([
      emir(1, null, null, null, [adim(1), adim(2), adim(3), adim(4)]), emir(2, 1, 2, 40, [adim(2, 'calisiyor'), adim(3)]), emir(3, 2, 3, null, [adim(3, 'calisiyor')]),
    ]);
    assert.deepEqual(c.orders.map((x) => x.kol), [null, { n: 1, m: 4 }, { n: 2, m: 4 }]);
    assert.deepEqual(c.opStatus, { '2|root|2': 'calisiyor', '3|root|3': 'calisiyor' });
    assert.deepEqual(Object.keys(c.opYer ?? {}).filter((k) => !k.startsWith('1|')), ['2|root|2', '2|root|3', '3|root|3']);
  });

  test('5006: iş emri sırası ana emirdekiyle süren parti kaymaz; yeri ana emirdeki op numarasından gelir', () => {
    const temel = {
      malzemeNo: 1, adet: 5, baslangic: null, teslim: null, oncelik: 3, aciklama: null, durum: 'planli' as const, emirTuru: 'seri', acilma: '2030-01-01T00:00:00Z',
      bitis: null, birlestigiEmirId: null, surum: 1, kaynakRotaRevizyonId: 8,
    };
    const adim = (sira: number, opNo: number, durum: 'bekliyor' | 'tamam', tur: 'rota' | 'rework' = 'rota') => ({
      sira, opNo, durum, saglamAdet: null, canliAdet: null, ad: 'A', operasyonTipiId: 1, istasyonId: 4, ayarSuresiDk: '5', birimSureDk: '2', tur,
    });
    const ana: EmirKaydi = { ...temel, id: 1, emirNo: 'A', ustEmirId: null, bolunmeSira: null, birlesmeOpNo: null,
      isEmirleri: [adim(1, 10, 'tamam'), adim(2, 20, 'bekliyor'), adim(3, 30, 'bekliyor'), adim(4, 40, 'bekliyor')] };
    const parti: EmirKaydi = { ...temel, id: 2, emirNo: 'A/1', ustEmirId: 1, bolunmeSira: 2, birlesmeOpNo: null,
      isEmirleri: [adim(2, 20, 'tamam'), adim(3, 30, 'bekliyor'), adim(4, 40, 'bekliyor')] };
    // Partiden 3. sıradan ayrılan parti ve partinin aynı yerden (bölünme sırası 2) ayrılan ama OP30'dan başlayan kardeşi; önde rework.
    const torun: EmirKaydi = { ...temel, id: 3, emirNo: 'A/1/1', ustEmirId: 2, bolunmeSira: 3, birlesmeOpNo: null, isEmirleri: [adim(3, 30, 'tamam'), adim(4, 40, 'bekliyor')] };
    const kardes: EmirKaydi = { ...temel, id: 4, emirNo: 'A/2', ustEmirId: 1, bolunmeSira: 2, birlesmeOpNo: 40, isEmirleri: [adim(3, 25, 'tamam', 'rework'), adim(4, 30, 'tamam')] };
    const c = emirleriCevir([kardes, torun, parti, ana]);
    assert.deepEqual(Object.fromEntries(c.orders.map((x) => [x.id, x.kol])), { 1: null, 2: { n: 1, m: 5 }, 3: { n: 2, m: 5 }, 4: { n: 2, m: 4 } });
    assert.deepEqual(c.opStatus, { '1|root|1': 'tamam', '2|root|2': 'tamam', '3|root|3': 'tamam', '4|root|3': 'tamam' });
    assert.deepEqual(emirleriCevir([parti]).opStatus, { '2|root|2': 'tamam' }, 'ana emri okunmayan parti kendi sırasında kalır');
    // Başka revizyondan açılan parti: op numaraları ana emirle aynı adımı göstermez, yer ayrılma adımından sayılır.
    const baskaRev = (isEmirleri: EmirKaydi['isEmirleri']) => emirleriCevir([ana, { ...parti, kaynakRotaRevizyonId: 9, isEmirleri }]).opStatus;
    assert.deepEqual(baskaRev([adim(1, 40, 'tamam'), adim(2, 50, 'bekliyor')]), { '1|root|1': 'tamam', '2|root|2': 'tamam' });
    // Ana emirde bulunmayan adım partinin başından sayılır.
    const eksik = emirleriCevir([ana, { ...parti, isEmirleri: [adim(1, 20, 'tamam'), adim(2, 35, 'tamam')] }]);
    assert.deepEqual(eksik.opStatus, { '1|root|1': 'tamam', '2|root|2': 'tamam', '2|root|3': 'tamam' });
  });

  test('EMR-7: rotasız emir (revizyonsuz) kendi iş emirlerini adım olarak taşır; rotalı emirde alan yoktur', () => {
    const temel = {
      malzemeNo: 1, adet: 5, baslangic: null, teslim: null, oncelik: 3, aciklama: null, durum: 'planli' as const, emirTuru: 'seri', acilma: '2030-01-01T00:00:00Z',
      bitis: null, ustEmirId: null, bolunmeSira: null, birlestigiEmirId: null, birlesmeOpNo: null, surum: 1,
    };
    const isEmri = { sira: 1, opNo: 10, durum: 'bekliyor' as const, saglamAdet: null, canliAdet: null, ad: 'Kesim', operasyonTipiId: 3, istasyonId: null, ayarSuresiDk: '5', birimSureDk: null };
    const [rotasiz, rotali] = emirleriCevir([
      { ...temel, id: 1, emirNo: 'R', kaynakRotaRevizyonId: null, isEmirleri: [isEmri] },
      { ...temel, id: 2, emirNo: 'T', kaynakRotaRevizyonId: 8, isEmirleri: [isEmri] },
    ]).orders;
    assert.equal(rotasiz?.rotasiz, true);
    assert.deepEqual(rotasiz?.adimlar, [{ seq: 1, opNo: 10, ad: 'Kesim', opId: '3', stationId: null, setup: 5, cycle: null, durum: 'bekliyor' }]);
    assert.equal(rotali !== undefined && 'rotasiz' in rotali, false);
  });
});
