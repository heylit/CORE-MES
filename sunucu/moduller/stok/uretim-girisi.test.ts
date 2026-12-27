import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { UretimGirisiCevabi, UretimGirisiKayitlariCevabi, UretimGirisiOperasyonu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { yazilamayanAdedi } from '#paylasilan/sozlesme/uretim-kaynagi-sabitleri.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimGirisiTablosu } from './servis.ts';

// 4770 D1: Üretim girişi tablosunun okuması. Sayımlar doğrudan yazılır, tablo onları elle girişin kullandığı hesapla okur. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
type AdimEki = { fason?: boolean; bagimlilik?: 'bagimsiz' | 'bekleyen'; kontrolDisi?: boolean; smartesId?: number };

describe('4770 D1 stok: üretim girişi tablosu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const say = { emir: 0, smartes: 0 };
  let [kisi, ist, makine, tip, firma, kart, neden] = [0, 0, 0, 0, 0, 0, 0];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;

  async function istek<T>(kim: string, yol: string): Promise<{ durum: number; govde: T; ham: string }> {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerezler.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T, ham: c.body };
  }
  const tablo = async (sorgu = 'suzgec=hepsi&sayfaBoyu=200'): Promise<UretimGirisiCevabi> => {
    const c = await istek<UretimGirisiCevabi>('planlama_proje', `/stok/uretim-girisi-tablosu?${sorgu}`);
    assert.equal(c.durum, 200, c.ham);
    return c.govde;
  };
  const oplar = async (emirId: number): Promise<UretimGirisiOperasyonu[]> => {
    const e = (await tablo()).satirlar.find((x) => x.emirId === emirId);
    assert.ok(e, 'emir tabloda');
    return e.operasyonlar;
  };
  const sayilar = (l: UretimGirisiOperasyonu[]) => l.map((x) => [x.gelen, x.giden, x.saglam, x.hurda, x.ayrilan, x.kalan]);

  async function emir(adimlar: readonly AdimEki[], adet = 100, smartes = false): Promise<{ id: number; adimlar: number[] }> {
    say.emir += 1;
    const no = String(say.emir);
    return o().sahip.tx(async (db) => {
      // SmartES emri yalnız senkronun işaretiyle açılır.
      if (smartes) await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', 'evet', true)");
      const id = (await db.tek<{ id: number }>(
        `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, acilis_kaynagi, smartes_no, malzeme_no)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [`ORN-G${no}`, `ORN Çelik parça ${no}`, adet, ist, kisi, smartes ? 'smartes' : null, smartes ? `ORN-SM-${no}` : null, kart]))!.id;
      const idler: number[] = [];
      for (const [i, a] of adimlar.entries()) {
        const yer = a.fason || a.kontrolDisi ? null : ist;
        idler.push((await db.tek<{ id: number }>(
          `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, ad, istasyon_id, makine_id, fason_firma_id, operasyon_tipi_id, bagimlilik, kontrol_disi, smartes_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
          [id, i + 1, 10 * (i + 1), `ORN adım ${String(i + 1)}`, yer, yer === null ? null : makine, a.fason ? firma : null, tip, a.bagimlilik ?? 'bekleyen', a.kontrolDisi ?? false, a.smartesId ?? null]))!.id);
      }
      return { id, adimlar: idler };
    });
  }
  const sayim = (e: { id: number }, adim: number, tur: 'saglam' | 'hurda' | 'karar_bekliyor' | 'red', adet: number, zaman = '2026-12-01T08:00:00Z') => o().sahip.sorgu(
    `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, is_emri_id, kaynak, zaman) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'terminal', $9)`,
    [e.id, kisi, ist, tur, adet, tur === 'hurda' ? neden : null, adet < 0, adim, zaman]);
  const hatali = (e: { id: number }, adim: number, kalite: number, adet: number) => ekle(
    `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, kisi_id)
     VALUES ($1, $2, $1, $3, $4, $5, $6) RETURNING id`, [e.id, adim, kalite, neden, adet, kisi]);
  const fason = (adim: number, yon: 'gidis' | 'donus', adet: number, hurda = 0) => o().sahip.sorgu(
    'INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id) VALUES ($1, $2, $3, $4, $5)', [adim, yon, adet, yon === 'donus' ? hurda : null, kisi]);
  // CORE'da açılmış, SmartES'e gönderilmiş adımın okunup yazılmamış sayımı. adim null ise CORE adımı bilinmez.
  const takil = async (adim: number | null, ek: { adet?: number; hata?: string; dogrudan?: boolean; bekleme?: string; kod?: string; ad?: string }): Promise<number> => {
    say.smartes += 1;
    const [sid, no] = [880_000 + say.smartes, adim === null ? 'ORN-YOK' : `ORN-TK-${String(adim)}`];
    if (adim !== null) await o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, $2, 'gonderildi', now()) ON CONFLICT DO NOTHING", [adim, no]);
    await o().sahip.sorgu("INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, saglam, red, baslangic, ham, ilk_okuma, son_okuma) VALUES ($1, $2, 5, 0, now(), '{}', now(), now())", [sid, no]);
    return ekle(
      `INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma, dogrudan, durum, hata, bekleme, smartes_kullanici, smartes_kullanici_adi)
       VALUES ($1, 'saglam', $2, false, now(), $3, $4, $5, $6, $7, $8) RETURNING id::int AS id`,
      [sid, ek.adet ?? 5, ek.dogrudan ?? true, ek.hata === undefined ? 'bekliyor' : 'hata', ek.hata ?? null, ek.bekleme ?? null, ek.kod ?? null, ek.ad ?? null]);
  };
  const bitir = (adim: number, saglam: number) => o().sahip.sorgu(
    "UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = $2 WHERE id = $1", [adim, saglam]);

  before(async () => {
    ortam = await testVeritabaniKur('stok_uretim_girisi');
    const { vt, sahip } = ortam;
    app = await uygulamaKur({ vt, ayar: ortam.ayar, kimlik: kimlikCozucu(vt) });
    kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    for (const rol of ['planlama_proje', 'depo', 'operator', 'sevkiyat']) {
      await vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `ORN ${rol}`, kullaniciAdi: rol, parola: PAROLA });
        const rolId = async (kod: string) => (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
        await rolAta(db, kisi, k, await rolId(rol));
        await rolAl(db, kisi, k, await rolId('yonetici'));
      });
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: rol, parola: PAROLA } });
      cerezler.set(rol, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    const merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNUG', 'ORN merkez') RETURNING id");
    ist = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORNUG1', 'ORN Freze', $1) RETURNING id", [merkez]);
    makine = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('ORNUG1', 'ORN Tezgâh Işık', $1) RETURNING id", [ist]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNUG', 'ORN tip', 'TAL') RETURNING id");
    firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN Fasoncu', 'tedarikci', $1, true) RETURNING id", [kisi]);
    neden = await ekle("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORNUG', 'ORN ölçü', 970) RETURNING id");
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORNUG-', 0)");
    kart = await ekle(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ornug-1', 'mamul', 'ORNUG-', 1, 'aktif', $1, $2, $2) RETURNING no AS id`, [JSON.stringify({ id: 'ornug-1', com: { ad: 'ORN kart' } }), kisi]);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('K1, K2, K11 (T2): sayılar elle girişin gelen ve girilen hesabıyla aynı; sayımı olmayan operasyonda null', async () => {
    const e = await emir([{}, {}, {}, { bagimlilik: 'bagimsiz' }]);
    const [a, b, , d] = e.adimlar as [number, number, number, number];
    await sayim(e, a, 'saglam', 90);
    await sayim(e, a, 'saglam', -5);
    await sayim(e, a, 'hurda', 2);
    await sayim(e, a, 'red', 1);
    await sayim(e, a, 'karar_bekliyor', 3);
    await hatali(e, a, d, 4);
    await sayim(e, b, 'saglam', 30);
    const l = await oplar(e.id);
    assert.deepEqual(sayilar(l), [
      [100, null, 85, l[0]!.hurda, l[0]!.ayrilan, l[0]!.kalan], [85, null, 30, 0, 0, 55], [30, null, null, null, null, 30], [null, null, null, null, null, null],
    ]);
    assert.equal(l[0]!.hurda! + l[0]!.ayrilan!, 10, 'hurda, red, karar bekleyen ve emirde kalan hatalı işlenene girer');
    assert.equal(l[0]!.kalan, 5);
    assert.equal(l[3]!.denetlenmedi, 'öncekini beklemeyen operasyon');
    const elle = await istek<ElleHareketSecenekleri>('planlama_proje', '/adimli-emirler/elle-hareket/secenekler');
    assert.equal(elle.durum, 200, elle.ham);
    const adimlari = elle.govde.emirler.find((x) => x.id === e.id)!.adimlar;
    // Reddedilen parça elle girişin hesabında yoktur (yerine yenisi girilebilir); tabloda işlenmiştir.
    const reddedilen = (op: UretimGirisiOperasyonu) => (op.isEmriId === a ? 1 : 0);
    for (const op of l.slice(0, 3)) {
      const x = adimlari.find((y) => y.id === op.isEmriId)!;
      assert.deepEqual([x.giren, x.girilen], [op.gelen, op.gelen! - op.kalan! - reddedilen(op)], `OP ${String(op.opNo)}`);
    }
    assert.deepEqual([l[0]!.yer, l[0]!.makine, l[0]!.fason], ['ORN Freze', 'ORN Tezgâh Işık', false]);
  });

  test('T29: bitmiş operasyonun sağlamı ve sonrakinin geleni kapanış adedidir, sayımdan farklı olsa da', async () => {
    const e = await emir([{}, {}]);
    await sayim(e, e.adimlar[0]!, 'saglam', 70);
    await bitir(e.adimlar[0]!, 74);
    const l = await oplar(e.id);
    assert.deepEqual([l[0]!.saglam, l[1]!.gelen, l[0]!.kalan], [74, 74, 26]);
    assert.deepEqual(l.map((x) => x.denetlenmedi), [null, null]);
    assert.deepEqual([l[0]!.sorun?.tur, l[0]!.sorun?.bilgi], ['eksik-bitmis', true]);
  });

  test('fasonda giden, dönen ve hasarlı dönen; dönen sağlam fason bitmeden sonrakine gelir; yeri firmadır', async () => {
    const e = await emir([{}, { fason: true }, {}]);
    await sayim(e, e.adimlar[0]!, 'saglam', 60);
    await fason(e.adimlar[1]!, 'gidis', 50);
    await fason(e.adimlar[1]!, 'donus', 30, 2);
    const l = await oplar(e.id);
    assert.deepEqual(sayilar(l), [[100, null, 60, 0, 0, 40], [60, 50, 30, 2, null, 10], [30, null, null, null, null, 30]]);
    assert.deepEqual([l[1]!.fason, l[1]!.yer, l[1]!.makine], [true, 'ORN Fasoncu', null]);
  });

  test('hareketi olmayan fasonda giden, dönen ve hurda boştur; bitmiş fasondan sonrakine kapanış adedi girer (T29)', async () => {
    const bos = await emir([{}, { fason: true }]);
    await sayim(bos, bos.adimlar[0]!, 'saglam', 60);
    assert.deepEqual(sayilar(await oplar(bos.id))[1], [60, null, null, null, null, 60]);
    const e = await emir([{}, { fason: true }, {}]);
    await sayim(e, e.adimlar[0]!, 'saglam', 10);
    await fason(e.adimlar[1]!, 'gidis', 10);
    await fason(e.adimlar[1]!, 'donus', 10);
    await bitir(e.adimlar[1]!, 8);
    const l = await oplar(e.id);
    assert.deepEqual([l[1]!.saglam, l[2]!.gelen], [10, 8]);
  });

  test('K1 kapsam: açık ve kapanış bekleyen emir gelir; kapanışı onaylı, iptal, taslak ve arşiv emir, üst kayıt ve iptal operasyon gelmez', async () => {
    const [acik, bekleyen, onayli, iptal, taslak, ust, arsiv] = [await emir([{}, {}]), await emir([{}]), await emir([{}]), await emir([{}]), await emir([{}]), await emir([{}]), await emir([{}])];
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [acik.adimlar[0]]);
    for (const e of [bekleyen, onayli]) await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 5 WHERE id = $1", [e.id]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum) VALUES ($1, 'acik')", [bekleyen.id]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())", [onayli.id]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [iptal.id]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [taslak.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_kayit = true WHERE id = $1', [ust.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET arsiv = true, malzeme_no = NULL WHERE id = $1', [arsiv.id]);
    const l = (await tablo()).satirlar;
    const var_ = (e: { id: number }) => l.find((x) => x.emirId === e.id);
    assert.deepEqual([acik, bekleyen, onayli, iptal, taslak, ust, arsiv].map((e) => var_(e) !== undefined), [true, true, false, false, false, false, false]);
    assert.deepEqual([var_(acik)!.kapanista, var_(bekleyen)!.kapanista], [false, true]);
    assert.deepEqual(var_(acik)!.operasyonlar.map((x) => [x.opNo, x.denetlenmedi]), [[20, 'önceki operasyon iptal']]);
  });

  test('SmartES emri ve operasyonu işaretli; elle eklenen operasyon SmartES değildir', async () => {
    say.smartes += 1;
    const e = await emir([{ smartesId: 990_000 + say.smartes }, {}], 100, true);
    const c = (await tablo()).satirlar.find((x) => x.emirId === e.id)!;
    assert.deepEqual([c.smartes, c.operasyonlar.map((x) => x.smartes)], [true, [true, false]]);
    assert.ok((await tablo('suzgec=smartes&sayfaBoyu=200')).satirlar.every((x) => x.smartes));
  });

  test('K9, T27: kontrol operasyonu denetlenmez; kola adet ayrılan operasyon da, öncekine eksik yazdırmaz', async () => {
    const e = await emir([{}, { kontrolDisi: true }, {}]);
    await sayim(e, e.adimlar[0]!, 'saglam', 10);
    const l = await oplar(e.id);
    assert.deepEqual(l.map((x) => [x.denetlenmedi, x.sorun?.tur ?? null]), [[null, null], ['kontrol operasyonu', null], [null, null]]);
    // Ana emrin 50 sağlamından 30'u ikinci operasyonda kola gider; ana emirde 60 sayılsa da birinciye eksik yazılmaz. Birinciyi kolun 30'u da
    // ana emirde geçer: adedi 70'e inen emrin ilk operasyonuna 100 girer.
    const [ana, kol] = [await emir([{}, {}]), await emir([{}], 30)];
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = 2 WHERE id = $2', [ana.id, kol.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 70 WHERE id = $1', [ana.id]);
    await sayim(ana, ana.adimlar[0]!, 'saglam', 50);
    await sayim(ana, ana.adimlar[1]!, 'saglam', 60);
    const k = await oplar(ana.id);
    assert.deepEqual(k.map((x) => [x.gelen, x.sorun?.tur ?? null, x.denetlenmedi !== null]), [[100, null, false], [20, null, true]]);
  });

  test('K10 (T3): Sorunlu bütün emirleri tarar, sayılar sayfaya ve süzgece göre değişmez; ön değer sorunludur', async () => {
    const e = await emir([{}, {}, {}]);
    await sayim(e, e.adimlar[0]!, 'saglam', 10);
    await sayim(e, e.adimlar[1]!, 'saglam', 10);
    await sayim(e, e.adimlar[2]!, 'saglam', 50);
    for (let i = 0; i < 3; i += 1) await emir([{}]);
    const hepsi = await tablo('suzgec=hepsi&sayfaBoyu=1');
    assert.equal(hepsi.satirlar.length, 1);
    assert.notEqual(hepsi.satirlar[0]!.emirId, e.id, 'sorunlu emir ilk sayfada değil');
    const sorunlu = await tablo('sayfaBoyu=1');
    const satir = (await tablo('suzgec=sorunlu&sayfaBoyu=200')).satirlar.find((x) => x.emirId === e.id)!;
    assert.deepEqual(satir.operasyonlar.map((x) => x.sorun?.tur ?? null), ['eksik-girilmis', 'eksik-girilmis', null]);
    assert.equal(satir.sorunSayisi, 2);
    assert.deepEqual(sorunlu.satirlar.map((x) => x.sorunSayisi > 0), [true], 'ilk sorunlu emir ilk sayfadadır');
    assert.equal(sorunlu.toplam, sorunlu.sayilar.sorunlu);
    assert.deepEqual(sorunlu.sayilar, hepsi.sayilar);
    assert.deepEqual([sorunlu.sorun, sorunlu.denetlenmeyen], [hepsi.sorun, hepsi.denetlenmeyen]);
    assert.equal(hepsi.toplam, hepsi.sayilar.hepsi);
  });

  test('K10 arama: emir no, parça, makine, istasyon ve firma; Türkçe harf ve büyük-küçük fark etmez; joker harf aranır', async () => {
    const e = await emir([{}, { fason: true }]);
    const bul = async (ara: string) => { const c = await tablo(`suzgec=hepsi&sayfaBoyu=200&ara=${encodeURIComponent(ara)}`); return { var: c.satirlar.some((x) => x.emirId === e.id), c }; };
    const no = (await tablo()).satirlar.find((x) => x.emirId === e.id)!.emirNo;
    for (const q of [no, `orn celik parca ${String(say.emir)}`, 'TEZGAH IŞIK', 'orn freze', 'FASONCU']) assert.equal((await bul(q)).var, true, q);
    assert.equal((await bul('%')).c.toplam, 0);
    const c = (await bul(no)).c;
    assert.equal(c.sayilar.hepsi, c.toplam, 'sayılar aramaya uyan emirler üzerindendir');
  });

  test('K12: kayıtlar yalnız o operasyonundur, en yeni üstte; düzeltme, hatalı ve fason hareketi dahil; olmayan operasyon 404', async () => {
    const e = await emir([{}, { fason: true }, {}]);
    const [a, f, son] = e.adimlar as [number, number, number];
    await sayim(e, a, 'saglam', 9, '2026-12-01T08:00:00Z');
    await sayim(e, a, 'saglam', -2, '2026-12-02T08:00:00Z');
    await hatali(e, a, f, 1);
    const iptalli = await hatali(e, a, son, 6);
    await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = now(), iptal_kisi_id = $2 WHERE id = $1', [iptalli, kisi]);
    await fason(f, 'gidis', 5);
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id, ters_hareket_id, gerekce)
       SELECT is_emri_id, 'gidis', -1, kisi_id, id, 'ORN geri alma' FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1`, [f]);
    await fason(f, 'donus', 3, 1);
    const kayit = async (id: number) => (await istek<UretimGirisiKayitlariCevabi>('planlama_proje', `/stok/uretim-girisi-tablosu/${String(id)}/kayitlar`));
    const ilk = await kayit(a);
    assert.equal(ilk.durum, 200, ilk.ham);
    assert.deepEqual(ilk.govde.kayitlar.map((x) => [x.tur, x.adet, x.duzeltme, x.kaynak, x.kisi]), [
      ['hatali', 1, false, null, 'ORN Yönetici'], ['saglam', -2, true, 'terminal', 'ORN Yönetici'], ['saglam', 9, false, 'terminal', 'ORN Yönetici'],
    ]);
    assert.deepEqual((await kayit(f)).govde.kayitlar.map((x) => [x.tur, x.adet, x.duzeltme]).sort(), [['donen', 3, false], ['donen-hurda', 1, false], ['giden', -1, true], ['giden', 5, false]]);
    assert.equal((await kayit(999_999)).durum, 404);
  });

  test('K3 (T4): üretim emrini okuyan görür, stok okuması gerekmez; yetkisiz 403 alır', async () => {
    const id = (await emir([{}])).adimlar[0]!;
    const yollar = ['/stok/uretim-girisi-tablosu', `/stok/uretim-girisi-tablosu/${String(id)}/kayitlar`];
    for (const [kim, durum] of [['planlama_proje', 200], ['depo', 200], ['operator', 403], ['sevkiyat', 403], ['yok', 401]] as const) {
      for (const yol of yollar) assert.equal((await istek(kim, yol)).durum, durum, `${kim} ${yol}`);
    }
  });

  test('K5a ve Risk notu: salt okunur işlemde çalışır; cevapta fiyat, müşteri ve sipariş yoktur', async () => {
    const c = await o().vt.okumaTx((db) => uretimGirisiTablosu(db, { sayfa: 1, sayfaBoyu: 50, suzgec: 'hepsi' }));
    assert.ok(c.satirlar.length > 0);
    assert.doesNotMatch(JSON.stringify(c), /"[^"]*(fiyat|tutar|musteri|siparis)[^"]*":/i);
  });

  test('T49, T52, T55: yazılamayan sayım tabloda, "Sorunlu"da ve "SmartES"te; adet ve neden Açık emirler sütunuyla aynı; yazılınca kalkar', async () => {
    const e = await emir([{}, {}]);
    await sayim(e, e.adimlar[0]!, 'saglam', 10);
    await sayim(e, e.adimlar[1]!, 'saglam', 40);
    assert.equal((await oplar(e.id))[0]!.sorun?.tur, 'eksik-girilmis');
    const idler = [
      await takil(e.adimlar[0]!, { adet: 25, hata: 'Parça (ORN-1) yetmiyor; 25 eksik. Teslim ettirin.' }),
      await takil(e.adimlar[0]!, { adet: 5, bekleme: 'kisi-eslenmedi', kod: 'ORN-OP9', ad: 'ORN Gizli Kişi' }),
    ];
    const [op] = await oplar(e.id);
    const sutun = (await istek<SmartesEmirDurumlariCevabi>('planlama_proje', `/smartes/emir-durumlari?emir=${String(e.id)}`)).govde.emirler[0]!.adimlar[0]!.yazilamayan!;
    assert.deepEqual(op!.sorun, {
      tur: 'smartes-yazilamadi', metin: `${yazilamayanAdedi(sutun)} · ${sutun.nedenler.map((n) => n.kisa).join(', ')}`,
      ayrinti: `${yazilamayanAdedi(sutun)} · ${sutun.nedenler.map((n) => n.metin).join(' ')}`, bilgi: false, oneri: null,
    });
    assert.match(op!.sorun!.metin, /^30 adet · Parça yetmiyor, SmartES kullanıcısı eşlenmemiş: ORN-OP9$/);
    assert.deepEqual([op!.saglam, op!.kalan], [10, 90], 'takılı adet sayılara girmez');
    const icinde = async (suzgec: string) => { const c = await tablo(`suzgec=${suzgec}&sayfaBoyu=200`); return [c.satirlar.some((x) => x.emirId === e.id), JSON.stringify(c).includes('Gizli')]; };
    assert.deepEqual([await icinde('sorunlu'), await icinde('smartes')], [[true, false], [true, false]]);
    await o().sahip.sorgu("UPDATE smartes_adet_onayi SET durum = 'yazildi', hata = NULL, bekleme = NULL, karar_veren_kisi_id = $2, karar_zamani = now(), kaynak_ani = now() WHERE id = ANY($1::int[])", [idler, kisi]);
    await sayim(e, e.adimlar[0]!, 'saglam', 30);
    assert.equal((await oplar(e.id))[0]!.sorun, null);
    assert.deepEqual([(await icinde('sorunlu'))[0], (await icinde('smartes'))[0]], [false, false]);
  });

  test('T51: onay, fire eşlemesi ve sayaç düşüşü bekleyen sayım ile okunmakta olan geçmiş "Eksik girilmiş" yazdırmaz; kapanan emrin geçmişi beklenmez', async () => {
    const bekleyen = async (ek: Parameters<typeof takil>[1]) => {
      const e = await emir([{}, {}]);
      await sayim(e, e.adimlar[1]!, 'saglam', 5);
      await takil(e.adimlar[0]!, ek);
      return (await oplar(e.id))[0]!.sorun;
    };
    assert.deepEqual(await bekleyen({ dogrudan: false }), { tur: 'smartes-bekliyor', metin: '5 adet · Onay bekliyor', ayrinti: null, bilgi: false, oneri: null });
    assert.match((await bekleyen({ bekleme: 'fire-eslenmedi' }))!.metin, /Fire adı eşlenmedi/);
    assert.match((await bekleyen({ adet: -3, bekleme: 'eksi-fark' }))!.metin, /-3 adet · SmartES sayacı düştü\. Yazılsa da OP 20 için 8 adet eksik kalır$/);
    const g = await emir([{}, {}]);
    await sayim(g, g.adimlar[1]!, 'saglam', 5);
    const sid = 770_001;
    await o().sahip.sorgu(
      `INSERT INTO smartes_is_emri (smartes_id, smartes_no, stok, operasyon, adet, uretilen, taban_uretilen, taban_yazilan, pasif, bitti, ham, durum, adim_id, ilk_okuma, son_okuma)
       VALUES ($1, 'ORN-GCM', 'ORN', '10', 100, 5, 0, 0, false, false, '{}', 'alindi', $2, now(), now())`, [sid, g.adimlar[0]]);
    assert.deepEqual((await oplar(g.id))[0]!.sorun, { tur: 'smartes-gecmis', metin: 'Geçmiş sayım okunuyor', ayrinti: null, bilgi: true, oneri: null });
    // Okuma hata verdiyse kendiliğinden düzeleceği söylenmez; okuma bitince geçmiş beklenmez, olağan kurallar işler.
    await o().sahip.sorgu("UPDATE smartes_is_emri SET gecmis_sayim_hata = 'ORN okunamadı' WHERE smartes_id = $1", [sid]);
    assert.deepEqual((await oplar(g.id))[0]!.sorun, { tur: 'smartes-gecmis', metin: 'ORN okunamadı', ayrinti: null, bilgi: false, oneri: null });
    await o().sahip.sorgu('UPDATE smartes_is_emri SET gecmis_sayim_hata = NULL, gecmis_sayim_imlec = now(), gecmis_sayim_bitti = now() WHERE smartes_id = $1', [sid]);
    assert.equal((await oplar(g.id))[0]!.sorun?.tur, 'eksik-girilmis');
    await o().sahip.sorgu('UPDATE smartes_is_emri SET gecmis_sayim_imlec = NULL, gecmis_sayim_bitti = NULL WHERE smartes_id = $1', [sid]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 5 WHERE id = $1", [g.id]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum) VALUES ($1, 'acik')", [g.id]);
    assert.equal((await oplar(g.id))[0]!.sorun?.tur, 'eksik-girilmis');
  });

  test('T57: iptal operasyonun, başka emrin ve CORE adımı bilinmeyen takılı satır görünmez', async () => {
    const e = await emir([{}, {}]);
    const baska = await emir([{}]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [e.adimlar[0]]);
    for (const adim of [e.adimlar[0]!, baska.adimlar[0]!, null]) await takil(adim, { hata: 'ORN neden' });
    assert.deepEqual((await oplar(e.id)).map((x) => [x.opNo, x.sorun]), [[20, null]]);
    assert.equal((await oplar(baska.id))[0]!.sorun?.tur, 'smartes-yazilamadi');
    const s = (await tablo('suzgec=sorunlu&sayfaBoyu=200')).satirlar.find((x) => x.emirId === baska.id);
    assert.equal(s?.sorunSayisi, 1, 'tek sorunu takılı sayım olan emir de sorunludur');
  });

  test('operasyonu olmayan emir satır açar ve denetlenmeyen sayılır', async () => {
    const once = (await tablo()).denetlenmeyen;
    const e = await emir([]);
    assert.deepEqual(await oplar(e.id), []);
    assert.equal((await tablo()).denetlenmeyen, once + 1);
  });
});
