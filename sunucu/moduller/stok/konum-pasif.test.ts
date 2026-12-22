import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { HARITA_ALAN_TURLERI } from '#paylasilan/sozlesme/stok-harita-sabitleri.ts';
import { KONUM_TURLERI, konumAyrintiCevabi, type KonumAyrintiCevabi, type KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { SON_KARANTINA_UYARISI, konumKapatmaRetNedeni, konumPasifEngeli } from './kurallar.ts';
import { konumPasif } from './servis/depo.ts';
import { konumAcikKilitle, teslimYaz } from './servis/ortak.ts';

// 4684: haritaya bağlı olmayan konum ekrandan pasife alınır; stok ya da açık iş kapatmayı durdurur, son açık karantina uyarır.
const PAROLA = 'dogru-parola-1';
const BOS = { satirSayisi: 0, yoldaTeslim: false, sayimFarki: false, toplamaHedefi: false };

describe('konumu pasife alma (kural)', () => {
  const k = (o: Partial<Parameters<typeof konumKapatmaRetNedeni>[0]> = {}) => ({ kod: 'ALAN-8', tur: 'karantina' as KonumTuru, haritaGozId: null, haritaAlanId: null, aktif: true, ...o });

  test('haritasız her harita alanı türü kapanır; öteki türler, sabit, haritaya bağlı ve pasif konum kapanmaz', () => {
    const kapanan = KONUM_TURLERI.filter((tur) => konumKapatmaRetNedeni(k({ tur })) === null);
    assert.deepEqual([...kapanan].sort(), [...HARITA_ALAN_TURLERI].sort());
    assert.match(konumKapatmaRetNedeni(k({ kod: 'KABUL', tur: 'kabul' }))!, /Sabit konum/);
    assert.match(konumKapatmaRetNedeni(k({ kod: 'URETIM', tur: 'uretim_cikisi' }))!, /Sabit konum/);
    assert.match(konumKapatmaRetNedeni(k({ haritaAlanId: 14 }))!, /Fabrika Haritası'na bağlı/);
    assert.equal(konumKapatmaRetNedeni(k({ aktif: false })), 'Konum zaten pasif.');
  });

  test('stok ve üç açık iş ayrı ayrı durdurur; hiçbiri yoksa engel yok', () => {
    assert.equal(konumPasifEngeli(BOS), null);
    assert.equal(konumPasifEngeli({ ...BOS, satirSayisi: 1 }), 'Konumda stok var; önce taşıyın.');
    assert.match(konumPasifEngeli({ ...BOS, yoldaTeslim: true })!, /yolda teslim/);
    assert.match(konumPasifEngeli({ ...BOS, sayimFarki: true })!, /sayım farkı/);
    assert.match(konumPasifEngeli({ ...BOS, toplamaHedefi: true })!, /hazırlık listesi/);
  });
});

describe('konumu pasife alma (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani, app: FastifyInstance, cerez = '', kisi = 0, malzeme = 0, sira = 0;
  const o = () => ortam;
  before(async () => {
    ortam = await testVeritabaniKur('stok_konum_pasif');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    cerez = String(r.headers['set-cookie']).split(';')[0] ?? '';
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('MKP-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('mkp-dnm-1', 'sarf', 'MKP-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'mkp-dnm-1', com: { ad: 'Deneme sarf' } }), kisi]))!.no;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const ayrinti = async (id: number): Promise<KonumAyrintiCevabi> => {
    const r = await app.inject({ method: 'GET', url: `/api/stok/konumlar/${id}`, headers: { cookie: cerez } });
    assert.equal(r.statusCode, 200, r.body);
    return konumAyrintiCevabi.parse(r.json());
  };
  const pasifYap = async (id: number, ek: Record<string, unknown> = {}) => {
    const surum = (await o().vt.tek<{ surum: number }>('SELECT surum FROM stok_konum WHERE id = $1', [id]))!.surum;
    const r = await app.inject({ method: 'POST', url: `/api/stok/konumlar/${id}/pasif-yap`, headers: { cookie: cerez }, payload: { surum, ...ek } });
    return { durum: r.statusCode, govde: r.json() as { mesaj?: string } };
  };
  const satir = (id: number) => o().vt.tek<{ aktif: boolean; surum: number }>('SELECT aktif, surum FROM stok_konum WHERE id = $1', [id]);
  const konum = async (tur: KonumTuru): Promise<number> => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`ALAN-9${String((sira += 1))}`, tur]))!.id;
  const kabul = async () => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  // Ekran ile uç aynı metni söyler, reddedilen istek hiçbir şey yazmaz.
  const engelli = async (id: number, ileti: RegExp) => {
    const once = await satir(id);
    const engel = (await ayrinti(id)).pasif?.engel ?? '';
    assert.match(engel, ileti);
    const r = await pasifYap(id);
    assert.deepEqual([r.durum, r.govde.mesaj], [409, engel]);
    assert.deepEqual(await satir(id), once);
  };

  test('boş haritasız karantina kapanır ve seçim listesinden düşer; ikinci istek zaten pasif der', async () => {
    await konum('karantina');
    const id = await konum('karantina');
    assert.deepEqual((await ayrinti(id)).pasif, { engel: null, uyari: null });
    assert.equal((await pasifYap(id, { surum: (await satir(id))!.surum + 1 })).durum, 409);
    assert.equal((await satir(id))!.aktif, true);
    assert.equal((await pasifYap(id)).durum, 200);
    assert.equal((await satir(id))!.aktif, false);
    const l = await app.inject({ method: 'GET', url: '/api/stok/konumlar?tur=karantina&sayfaBoyu=200', headers: { cookie: cerez } });
    assert.equal((l.json() as { satirlar: { id: number }[] }).satirlar.some((x) => x.id === id), false);
    assert.equal((await ayrinti(id)).pasif, null);
    assert.equal((await pasifYap(id)).govde.mesaj, 'Konum zaten pasif.');
  });

  test('stok (artı ya da eksi) ve açık iş varken 409, yazma yok; iş kapanınca kapanır', async () => {
    const s = o().sahip;
    const stoklu = await konum('bolge');
    for (const miktar of ['3', '-3']) {
      await s.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, $3, now())', [malzeme, stoklu, miktar]);
      await engelli(stoklu, /^Konumda stok var; önce taşıyın\.$/);
      await s.sorgu('DELETE FROM stok_bakiye WHERE konum_id = $1', [stoklu]);
    }
    assert.equal((await pasifYap(stoklu)).durum, 200);

    const yolda = await konum('sevkiyat');
    await s.sorgu(`INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id)
      VALUES ('TS-DNM-1', 'deneme-4684', $1, 1, $2, $3, $4)`, [malzeme, await kabul(), yolda, kisi]);
    await engelli(yolda, /yolda teslim/);
    await s.sorgu("UPDATE stok_teslim SET durum = 'iptal', kapatan_kisi_id = $1, kapanis = now() WHERE no = 'TS-DNM-1'", [kisi]);
    assert.equal((await pasifYap(yolda)).durum, 200);

    const farkli = await konum('depo_zemini');
    const fark = await s.tek<{ id: string }>('INSERT INTO stok_sayim_farki (konum_id, malzeme_id, sistem_miktar, sayilan_miktar, sayan_kisi_id) VALUES ($1, $2, 0, 5, $3) RETURNING id', [farkli, malzeme, kisi]);
    await engelli(farkli, /sayım farkı/);
    const karar = (await s.tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('Deneme Onaycı') RETURNING id"))!.id;
    await s.sorgu("UPDATE stok_sayim_farki SET durum = 'reddedildi', karar_kisi_id = $2, karar_zamani = now(), karar_notu = 'Deneme' WHERE id = $1", [fark!.id, karar]);
    assert.equal((await pasifYap(farkli)).durum, 200);

    const hedef = await konum('ara_alan');
    const liste = await s.tek<{ id: number }>("INSERT INTO stok_toplama (no, ad, kisi_id) VALUES ('TL-DNM-1', 'Deneme', $1) RETURNING id", [kisi]);
    await s.sorgu('INSERT INTO stok_toplama_hedefi (toplama_id, konum_id) VALUES ($1, $2)', [liste!.id, hedef]);
    await engelli(hedef, /hazırlık listesi/);
    await s.sorgu("UPDATE stok_toplama SET durum = 'iptal', kapanis = now() WHERE id = $1", [liste!.id]);
    assert.equal((await pasifYap(hedef)).durum, 200);
  });

  test('haritaya bağlı ve sabit konumda ekrana düğme bilgisi gitmez, uç da kapatmaz; alan haritadan silinince kapanır', async () => {
    const salon = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, fabrika_x, fabrika_z, kaydeden_kisi_id) VALUES ('KP-1', 'Deneme bölüm', 20, 20, 4, 300, 300, $1) RETURNING id", [kisi]))!.id;
    const alan = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'karantina', 'Karantina', 2, 2, 0, 2, 2) RETURNING id", [salon]))!.id;
    const bagli = await konum('karantina');
    await o().sahip.sorgu('UPDATE stok_konum SET atolye_alan_id = $1 WHERE id = $2', [alan, bagli]);
    for (const id of [bagli, await kabul()]) {
      assert.equal((await ayrinti(id)).pasif, null);
      assert.equal((await pasifYap(id)).durum, 422);
      assert.equal((await satir(id))!.aktif, true);
    }
    await o().sahip.sorgu('DELETE FROM atolye_alan WHERE id = $1', [alan]);
    assert.equal((await pasifYap(bagli)).durum, 200);
  });

  test('son açık karantina: uyarı onaysız 409, onayla kapanır ve denetim kaydına iz düşer', async () => {
    await o().sahip.sorgu("UPDATE stok_konum SET aktif = false WHERE tur = 'karantina'");
    const son = await konum('karantina');
    assert.deepEqual((await ayrinti(son)).pasif, { engel: null, uyari: SON_KARANTINA_UYARISI });
    const onaysiz = await pasifYap(son);
    assert.equal(onaysiz.durum, 409);
    assert.ok(onaysiz.govde.mesaj?.startsWith(SON_KARANTINA_UYARISI));
    assert.equal((await satir(son))!.aktif, true);
    assert.equal((await pasifYap(son, { uyariOnay: true })).durum, 200);
    const iz = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM denetim_kaydi d WHERE d::text LIKE '%sonKarantinaOnayi%'");
    assert.equal(iz?.n, 1);
  });

  test('yarış: açık iki karantina aynı anda uyarısız kapatılamaz; ikincisi birinciyi bekler ve uyarıyı alır', async () => {
    await o().sahip.sorgu("UPDATE stok_konum SET aktif = false WHERE tur = 'karantina'");
    const ilk = await konum('karantina');
    const ikinci = await konum('karantina');
    const surum = (await satir(ilk))!.surum;
    let istek: ReturnType<typeof pasifYap> | undefined;
    await o().vt.tx(async (db) => {
      await konumPasif(db, ilk, { surum }, () => assert.fail('ilk kapatmada uyarı onayı aranmaz'));
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      istek = pasifYap(ikinci);
      for (let i = 0; ; i++) {
        if ((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n > 0) break;
        if (i >= 200) throw new Error('ikinci kapatma birinciyi beklemedi');
        await new Promise((t) => setTimeout(t, 25));
      }
    });
    const r = await istek!;
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.ok(r.govde.mesaj?.startsWith(SON_KARANTINA_UYARISI));
    assert.deepEqual([(await satir(ilk))!.aktif, (await satir(ikinci))!.aktif], [false, true]);
  });

  test('yarış: konuma iş bağlayan işlem kilidi tutarken pasife alma bekler ve işi görür; pasife alınmış konuma iş bağlanmaz', async () => {
    const id = await konum('bolge');
    let istek: ReturnType<typeof pasifYap> | undefined;
    await o().vt.tx(async (db) => {
      await konumAcikKilitle(db, id);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      istek = pasifYap(id);
      for (let i = 0; ; i++) {
        if ((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n > 0) break;
        if (i >= 400) throw new Error('pasife alma konum kilidini beklemedi');
        await new Promise((t) => setTimeout(t, 25));
      }
      await db.sorgu(`INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id)
        VALUES ('TS-DNM-2', 'deneme-4684-2', $1, 1, $2, $3, $4)`, [malzeme, await kabul(), id, kisi]);
    });
    const r = await istek!;
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.match(r.govde.mesaj ?? '', /yolda teslim/);
    const kapali = await konum('bolge');
    assert.equal((await pasifYap(kapali)).durum, 200);
    await assert.rejects(o().vt.tx((db) => konumAcikKilitle(db, kapali)), /Konum pasif/);
  });

  test('yarış: konum pasife alınırken başlayan teslim, sayım farkı ve hazırlık listesi bekler, sonra reddedilir', async () => {
    const id = await konum('bolge');
    const kaynak = await kabul();
    const gonder = async (url: string, payload: Record<string, unknown>) => {
      const r = await app.inject({ method: 'POST', url: `/api/stok/${url}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload });
      return r.statusCode === 200 ? 'yazıldı' : (r.json() as { mesaj: string }).mesaj;
    };
    const isler: (() => Promise<string>)[] = [
      () => o().vt.tx((db) => teslimYaz(db, {
        no: 'TS-DNM-3', kaynakKimligi: 'deneme-4684-3', malzemeId: malzeme, miktar: '1', partiId: null, statuId: null, kaliteDurumu: 'serbest', kaynakKonumId: kaynak, hedefKonumId: id,
        uretimEmriId: null, isEmriId: null, istekId: null, aciklama: null, gonderenKisiId: kisi,
      })).then(() => 'yazıldı', (e: Error) => e.message),
      () => gonder('sayim', { konumId: id, satirlar: [{ malzemeId: malzeme, partiId: null, sayilanMiktar: '5' }] }),
      () => gonder('toplamalar', { ad: 'Deneme', kalemler: [{ malzemeId: malzeme, miktar: '1' }], hedef: { konumId: id } }),
    ];
    let sonuclar: Promise<string[]> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [id]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      sonuclar = Promise.all(isler.map((x) => x()));
      for (let i = 0; ; i++) {
        // Aynı satırı bekleyenler sıraya girer; ikinci ve üçüncü bekleyeni öndeki bekleyen de tutuyor görünür.
        if ((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0 AND pid <> $1', [pid]))!.n >= isler.length) break;
        if (i >= 400) throw new Error('üç yazım konum kilidini beklemedi');
        await new Promise((t) => setTimeout(t, 25));
      }
    });
    assert.deepEqual(await sonuclar!, isler.map(() => 'Konum pasif; stok yazılamaz.'));
  });
});
