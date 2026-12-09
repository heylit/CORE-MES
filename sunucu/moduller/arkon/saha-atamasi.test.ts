import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirDevam, emirDuraklat, emirDurdur, payIlerlemeleri, sahaAtamasiCozucusu, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { sahaAtamasiHedefi } from './disari.ts';

const PAROLA = `ORN-test-${randomUUID()}`;

interface Cevap<T = unknown> { durum: number; govde: T }

// 3784 (karar B): Üretim Hazırlık işi planı ezerek aynı istasyonda başka makineye verir; atama bağlayıcıdır (Risk R1), çalışan iş aynı
// işlemde duraklatılır ve seçimsiz devam atanan makinede sürer; duruştaki iş verilmez; "Plana dön" atamayı kaldırır. Veriler uydurmadır.
describe('arkon saha ataması (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  let yonetici = '';
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const sahip = (): TestVeritabani['sahip'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    return ortam.sahip;
  };

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  async function istek<T = unknown>(cerez: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const cevap = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { ...(cerez ? { cookie: cerez } : {}), ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: cevap.statusCode, govde: (cevap.body ? cevap.json() : undefined) as T };
  }

  async function kisiKur(kullaniciAdi: string, islemler: string[]): Promise<{ cerez: string; id: number }> {
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const gecici = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${kullaniciAdi}`, kullaniciAdi]);
    if (!yoneticiRolu || !gecici) throw new Error('rol kurulamadı');
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [gecici.id, islem]);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, gecici.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return yeni;
    });
    return { cerez: await girisCerezi(kullaniciAdi), id };
  }

  async function istasyonKur(makineSayisi: number): Promise<{ merkezId: number; istasyonId: number; makineler: { id: number; kod: string }[] }> {
    const merkez = await istek<{ id: number }>(yonetici, 'POST', '/is-merkezleri', { kod: `MA${(sayac += 1)}`, ad: 'Saha merkezi' });
    const ist = await istek<{ id: number }>(yonetici, 'POST', '/istasyonlar', { kod: `MI${(sayac += 1)}`, ad: 'Saha istasyonu', isMerkeziId: merkez.govde.id, tip: 'talasli' });
    assert.equal(ist.durum, 200, JSON.stringify(ist.govde));
    const makineler: { id: number; kod: string }[] = [];
    for (let i = 0; i < makineSayisi; i += 1) {
      const kod = `MK${(sayac += 1)}`;
      makineler.push({ id: (await sahip().tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [kod, 'Tezgah', ist.govde.id]))!.id, kod });
    }
    await sahip().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [yoneticiId, ist.govde.id]);
    return { merkezId: merkez.govde.id, istasyonId: ist.govde.id, makineler };
  }

  // Rotalı emir; her adım verilen makinede ve canlı planda şimdiden `bas`-`bit` dakika sonrasına yerleşmiş.
  async function emirKur(adimlar: { makineId: number; bas: number; bit: number }[]): Promise<{ emirId: number; emirNo: string }> {
    sayac += 1;
    const tip = (await sahip().tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id', [`MT${sayac}`, 'Deneme tipi', 'TAL']))!.id;
    await sahip().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SAH-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'SAH-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`sah-${sayac}`, sayac, JSON.stringify({ id: `sah-${sayac}`, com: { ad: `Saha ${sayac}` } }), yoneticiId],
    ))!.no;
    await sahip().sorgu("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2)", [kart, yoneticiId]);
    const revizyon = (await sahip().tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [kart]))!.id;
    const { uretimEmriId } = await vt().tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId: denemeProjeId, malzemeNo: kart, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon,
      isEmirleri: adimlar.map((a, n) => ({
        sira: n + 1, opNo: (n + 1) * 10, ad: `Adım ${n + 1}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: a.makineId }, ayarSuresiDk: '0', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      })),
    }));
    const isEmirleri = await sahip().sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [uretimEmriId]);
    for (const [n, a] of adimlar.entries()) {
      await sahip().sorgu(
        `INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id)
         VALUES ($1, $2, NULL, now() + make_interval(mins => $3), now() + make_interval(mins => $4), $5)`,
        [isEmirleri[n]!.id, a.makineId, a.bas, a.bit, yoneticiId],
      );
    }
    const emirNo = (await sahip().tek<{ emir_no: string }>('SELECT emir_no FROM uretim_emri WHERE id = $1', [uretimEmriId]))!.emir_no;
    return { emirId: uretimEmriId, emirNo };
  }

  const ilkAdim = async (emirId: number): Promise<number> =>
    (await sahip().tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1', [emirId]))!.id;
  const komut = (is: (db: Parameters<Parameters<TestVeritabani['vt']['tx']>[0]>[0], k: NonNullable<Awaited<ReturnType<typeof kullaniciYukle>>>) => Promise<unknown>, kisiId = yoneticiId): Promise<number> =>
    vt().tx(async (db) => {
      try {
        await is(db, (await kullaniciYukle(db, kisiId))!);
        return 200;
      } catch (hata) {
        if ((hata as { kod?: string }).kod === 'CAKISMA') return 409;
        if ((hata as { kod?: string }).kod === 'YETKI_YOK') return 403;
        throw hata;
      }
    });
  const acikMakine = async (emirId: number): Promise<number | null> =>
    (await sahip().tek<{ makine_id: number | null }>('SELECT makine_id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL', [emirId]))?.makine_id ?? null;
  const ver = (cerez: string, isEmriId: number, hedef: string, ek: Record<string, unknown> = {}) =>
    istek<{ duraklatildi?: boolean; hata?: { kod: string } }>(cerez, 'POST', '/arkon/saha-atamasi/ver', { isEmriId, tur: 'makine', hedef, neden: 'ariza', kaynak: 'test', ...ek });

  before(async () => {
    ortam = await testVeritabaniKur('arkonsaha');
    // 4271/4273: alışmanın yedi satırı varsayılan Uyarır; bu dosya engellerin durdurduğunu sınar.
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme ayar sahibi') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-' || a, '"durdur"'::jsonb, id
        FROM k, unnest(ARRAY['kapsam-disi', 'yetkinlik', 'makine-yetkinligi', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti']) a`);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4213-2: B3/B4/B5 varsayılanı Direkt geç; bu dosya Durdur davranışını sınar.
    await ortam.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT a, to_jsonb('durdur'::text), $1
       FROM unnest(ARRAY['uretim-emirleri.terminal-makine-ayrimi', 'uretim-emirleri.terminal-atama-disi']) a`, [yoneticiId]);
    // 4273 (G1): CNC'nin etkisi hazırlık maddesi tablosundadır.
    await ortam.sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET etki = 'durdur' WHERE kod = 'cnc'");
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ARKON.SA', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    yonetici = await girisCerezi('yonetici');
    sahaAtamasiCozucusu(sahaAtamasiHedefi);
  });

  after(async () => {
    sahaAtamasiCozucusu(null);
    await ortam?.kaldir();
  });

  test('işlemi olmayan veremez; makine işi kişiye, onaysız başka istasyondaki makineye ve kendi yerine verilmez; Diğer açıklama ister', async () => {
    const o = await istasyonKur(2);
    const baska = await istasyonKur(1);
    const { emirId } = await emirKur([{ makineId: o.makineler[0]!.id, bas: 30, bit: 90 }]);
    const ie = await ilkAdim(emirId);
    const yetkisiz = await kisiKur(`saop${(sayac += 1)}`, ['arkon.operator', 'arkon.kuyruk-sirala']);
    assert.equal((await ver(yetkisiz.cerez, ie, o.makineler[1]!.kod)).durum, 403);
    assert.equal((await ver(yonetici, ie, String(yoneticiId), { tur: 'kisi' })).durum, 400);
    assert.equal((await ver(yonetici, ie, baska.makineler[0]!.kod)).durum, 409);
    assert.equal((await ver(yonetici, ie, o.makineler[0]!.kod)).durum, 400);
    assert.equal((await ver(yonetici, ie, o.makineler[1]!.kod, { neden: 'diger' })).durum, 400);
    const satir = await sahip().tek<{ n: number }>('SELECT count(*)::int AS n FROM arkon_saha_atamasi WHERE is_emri_id = $1', [ie]);
    assert.equal(satir!.n, 0);
  });

  test('atama bağlayıcıdır: plandaki makinede başlatma reddedilir, seçimsiz başlatma atanan makinede açılır', async () => {
    const o = await istasyonKur(2);
    const [plan, hedef] = o.makineler;
    const { emirId } = await emirKur([{ makineId: plan!.id, bas: 30, bit: 90 }]);
    const ie = await ilkAdim(emirId);
    const r = await ver(yonetici, ie, hedef!.kod, { neden: 'diger', aciklama: 'Tezgah bakımda' });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(r.govde.duraklatildi, false);
    assert.equal(await komut((db, k) => emirBaslat(db, k, emirId, [plan!.id])), 409);
    assert.equal(await komut((db, k) => emirBaslat(db, k, emirId)), 200);
    assert.equal(await acikMakine(emirId), hedef!.id);
  });

  test('çalışan iş verilince duraklatılır, seçimsiz devam atanan makinede sürer; Plana dön atamayı kaldırır', async () => {
    const o = await istasyonKur(3);
    const [plan, ikinci, ucuncu] = o.makineler;
    const { emirId } = await emirKur([{ makineId: plan!.id, bas: 30, bit: 90 }]);
    const ie = await ilkAdim(emirId);
    assert.equal(await komut((db, k) => emirBaslat(db, k, emirId)), 200);
    assert.equal(await acikMakine(emirId), plan!.id);
    const r = await ver(yonetici, ie, ikinci!.kod, { neden: 'operator-yok' });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(r.govde.duraklatildi, true);
    assert.equal(await acikMakine(emirId), null);
    assert.equal(await komut((db, k) => emirDevam(db, k, emirId, [ucuncu!.id])), 409);
    assert.equal(await komut((db, k) => emirDevam(db, k, emirId)), 200);
    assert.equal(await acikMakine(emirId), ikinci!.id);
    const don = await istek<{ duraklatildi: boolean }>(yonetici, 'POST', '/arkon/saha-atamasi/plana-don', { isEmriId: ie, kaynak: 'test' });
    assert.equal(don.durum, 200, JSON.stringify(don.govde));
    assert.equal(don.govde.duraklatildi, true);
    assert.equal((await istek(yonetici, 'POST', '/arkon/saha-atamasi/plana-don', { isEmriId: ie, kaynak: 'test' })).durum, 409);
    // Risk D2: Plana dönen adımda seçimsiz devam son durduğu (atanan) makinede değil planın makinesinde sürer.
    assert.equal(await komut((db, k) => emirDevam(db, k, emirId)), 200);
    assert.equal(await acikMakine(emirId), plan!.id);
  });

  test('Risk D1: emri tutan başlatma bitmeden gelen atama bekler, başlatma işleyince işi duraklatır; iş eski makinede açık kalmaz', async () => {
    const o = await istasyonKur(2);
    const [plan, hedef] = o.makineler;
    const { emirId } = await emirKur([{ makineId: plan!.id, bas: 30, bit: 90 }]);
    const ie = await ilkAdim(emirId);
    let birak = (): void => {};
    const tutulan = new Promise<void>((r) => { birak = r; });
    let basladi = (): void => {};
    const kilitte = new Promise<void>((r) => { basladi = r; });
    const baslatma = vt().tx(async (db) => {
      await emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, emirId);
      basladi();
      await tutulan;
    });
    await kilitte;
    const atama = ver(yonetici, ie, hedef!.kod);
    await new Promise((r) => { setTimeout(r, 300); });
    birak();
    await baslatma;
    const r = await atama;
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(r.govde.duraklatildi, true);
    assert.equal(await acikMakine(emirId), null);
  });

  test('başka istasyondaki makineye onayla verilir; komutlar o istasyonda yürür, adımın planlı istasyonu değişmez', async () => {
    const o = await istasyonKur(1);
    const baska = await istasyonKur(1);
    const hedef = baska.makineler[0]!;
    const { emirId } = await emirKur([{ makineId: o.makineler[0]!.id, bas: 30, bit: 90 }]);
    const ie = await ilkAdim(emirId);
    const r = await ver(yonetici, ie, hedef.kod, { onay: true });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(await komut((db, k) => emirBaslat(db, k, emirId)), 200);
    assert.equal(await acikMakine(emirId), hedef.id);
    const kayit = await sahip().tek<{ istasyon_id: number }>("SELECT istasyon_id FROM uretim_kaydi WHERE emir_id = $1 AND olay = 'baslat'", [emirId]);
    assert.equal(kayit?.istasyon_id, o.istasyonId, 'kayıt adımın istasyonunda (Risk D3: stok, hazırlık, kurulum)');
    assert.equal(await komut((db, k) => emirDuraklat(db, k, emirId, undefined, ie)), 200);
    assert.equal(await komut((db, k) => emirDevam(db, k, emirId)), 200);
    assert.equal(await acikMakine(emirId), hedef.id);
    assert.equal(await komut((db, k) => emirBitir(db, k, emirId)), 200);
    const adim = await sahip().tek<{ istasyon_id: number }>('SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE id = $1', [ie]);
    assert.equal(adim?.istasyon_id, o.istasyonId);
  });

  test('başka istasyon kişinin kapsamında değilse verilmez', async () => {
    const o = await istasyonKur(1);
    const baska = await istasyonKur(1);
    const { emirId } = await emirKur([{ makineId: o.makineler[0]!.id, bas: 30, bit: 90 }]);
    const ie = await ilkAdim(emirId);
    const k = await kisiKur(`sakap${(sayac += 1)}`, ['arkon.kuyruk-ata']);
    await sahip().sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [k.id, o.merkezId]);
    assert.equal((await ver(k.cerez, ie, baska.makineler[0]!.kod, { onay: true })).durum, 403);
  });

  test('bölünmüş işte parça verilir: bütün iş ve başka parçanın yeri reddedilir; parçanın makinesi kapanır, iş öteki parçada sürer', async () => {
    const o = await istasyonKur(3);
    const baska = await istasyonKur(1);
    const [m1, m2, m3] = o.makineler;
    const { emirId } = await emirKur([{ makineId: m1!.id, bas: 30, bit: 90 }]);
    const ie = await ilkAdim(emirId);
    await sahip().sorgu(
      `INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis)
       VALUES ($1, 1, 5, $2, now() + interval '30 minutes', now() + interval '60 minutes'), ($1, 2, 5, $3, now() + interval '30 minutes', now() + interval '60 minutes')`,
      [ie, m1!.id, m2!.id],
    );
    assert.equal((await ver(yonetici, ie, m3!.kod)).durum, 409);
    assert.equal((await ver(yonetici, ie, m1!.kod, { parcaNo: 2 })).durum, 409, 'hedefte başka parça var');
    assert.equal((await ver(yonetici, ie, baska.makineler[0]!.kod, { parcaNo: 2, onay: true })).durum, 409, 'parça başka istasyona verilmez');
    assert.equal((await ver(yonetici, ie, m3!.kod, { parcaNo: 3 })).durum, 409, 'planda olmayan parça');
    assert.equal(await komut((db, k) => emirBaslat(db, k, emirId, [m1!.id, m2!.id])), 200);
    const r = await ver(yonetici, ie, m3!.kod, { parcaNo: 2 });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(r.govde.duraklatildi, false);
    const acik = await sahip().sorgu<{ makine_id: number }>('SELECT makine_id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL ORDER BY makine_id', [emirId]);
    assert.deepEqual(acik.map((x) => x.makine_id), [m1!.id]);
    const ekle = (makineId: number) => istek(yonetici, 'POST', `/adimli-emirler/${emirId}/is-emirleri/${ie}/makine-ekle`, { makineId });
    assert.equal((await ekle(m2!.id)).durum, 409, 'payı verilen makine işe eklenmez');
    assert.equal((await ekle(m3!.id)).durum, 200);
    const paylar = await istek<{ paylar: { no: number; makine: { id: number } | null }[] }>(yonetici, 'GET', `/adimli-emirler/${emirId}/is-emirleri/${ie}/paylar`);
    assert.deepEqual(paylar.govde.paylar.map((x) => [x.no, x.makine?.id]), [[1, m1!.id], [2, m3!.id]]);
    const ilerleme = (await vt().tx((db) => payIlerlemeleri(db, [ie]))).get(ie) ?? [];
    assert.deepEqual(ilerleme.map((x) => x.makineId).sort(), [m1!.id, m2!.id].sort(), 'plana giden ilerleme planın makinesiyle');
    assert.equal((await ver(yonetici, ie, m3!.kod, { parcaNo: 1 })).durum, 409, 'hedef başka parçanın bugünkü (atanmış) yeri');
    const don = await istek(yonetici, 'POST', '/arkon/saha-atamasi/plana-don', { isEmriId: ie, parcaNo: 2, kaynak: 'test' });
    assert.equal(don.durum, 200, JSON.stringify(don.govde));
    const sonra = await sahip().sorgu<{ makine_id: number }>('SELECT makine_id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL ORDER BY makine_id', [emirId]);
    assert.deepEqual(sonra.map((x) => x.makine_id), [m1!.id]);
  });

  // Test2 T1: başka istasyona verilen işte kişinin kapsamı ve yetkinliği hedef istasyondandır (Risk D3 yetki yarısı).
  test('başka istasyona verilen işi yalnız hedef istasyonun kişisi başlatır ve sürdürür; yalnız plan istasyonunun kişisi başlatamaz', async () => {
    const o = await istasyonKur(1);
    const baska = await istasyonKur(1);
    const hedef = baska.makineler[0]!;
    const { emirId } = await emirKur([{ makineId: o.makineler[0]!.id, bas: 30, bit: 90 }]);
    const ie = await ilkAdim(emirId);
    assert.equal((await ver(yonetici, ie, hedef.kod, { onay: true })).durum, 200);
    const kisi = async (merkezId: number, istasyonId: number) => {
      const k = await kisiKur(`sauret${(sayac += 1)}`, ['terminal.uret']);
      await sahip().sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [k.id, merkezId]);
      await sahip().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [k.id, istasyonId]);
      return k.id;
    };
    const planci = await kisi(o.merkezId, o.istasyonId);
    const hedefci = await kisi(baska.merkezId, baska.istasyonId);
    assert.equal(await komut((db, k) => emirBaslat(db, k, emirId), planci), 403);
    assert.equal(await komut((db, k) => emirBaslat(db, k, emirId), hedefci), 200);
    assert.equal(await acikMakine(emirId), hedef.id);
    assert.equal(await komut((db, k) => emirDuraklat(db, k, emirId, undefined, ie), hedefci), 200);
    assert.equal(await komut((db, k) => emirDevam(db, k, emirId, [hedef.id]), hedefci), 200);
    assert.equal(await acikMakine(emirId), hedef.id);
  });

  // Test2 T2, T3: parça başka parçanın planındaki makineye verilmez; verilen payın plan makinesi devamda seçilemez.
  test('parça başka parçanın plan makinesine verilmez; payı verilen makine devamda seçilemez', async () => {
    const o = await istasyonKur(3);
    const [m1, m2, m3] = o.makineler;
    const { emirId } = await emirKur([{ makineId: m1!.id, bas: 30, bit: 90 }]);
    const ie = await ilkAdim(emirId);
    await sahip().sorgu(
      `INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis)
       VALUES ($1, 1, 5, $2, now() + interval '30 minutes', now() + interval '60 minutes'), ($1, 2, 5, $3, now() + interval '30 minutes', now() + interval '60 minutes')`,
      [ie, m1!.id, m2!.id],
    );
    assert.equal((await ver(yonetici, ie, m3!.kod, { parcaNo: 1 })).durum, 200);
    assert.equal((await ver(yonetici, ie, m1!.kod, { parcaNo: 2 })).durum, 409, 'parça 1\'in plan makinesi');
    assert.equal(await komut((db, k) => emirBaslat(db, k, emirId, [m3!.id, m2!.id])), 200);
    assert.equal((await ver(yonetici, ie, m1!.kod, { parcaNo: 1 })).durum, 200, 'parça kendi plan makinesine geri verilir');
    const son = await ver(yonetici, ie, m3!.kod, { parcaNo: 2 });
    assert.equal(son.durum, 200, JSON.stringify(son.govde));
    assert.equal(son.govde.duraklatildi, true, 'açık başka makine kalmadı: adım duraklar');
    assert.equal(await komut((db, k) => emirDevam(db, k, emirId, [m2!.id])), 409);
    assert.equal(await komut((db, k) => emirDevam(db, k, emirId, [m3!.id])), 200);
  });

  test('duruştaki iş verilmez', async () => {
    const o = await istasyonKur(2);
    const { emirId } = await emirKur([{ makineId: o.makineler[0]!.id, bas: 30, bit: 90 }]);
    const ie = await ilkAdim(emirId);
    assert.equal(await komut((db, k) => emirBaslat(db, k, emirId)), 200);
    const neden = (await sahip().tek<{ id: number }>("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('SA-D', 'Deneme duruşu', 'plansiz', 901) RETURNING id"))!.id;
    assert.equal(await komut((db, k) => emirDurdur(db, k, emirId, neden)), 200);
    assert.equal((await ver(yonetici, ie, o.makineler[1]!.kod)).durum, 409);
  });
});
