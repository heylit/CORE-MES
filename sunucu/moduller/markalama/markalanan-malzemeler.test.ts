import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { birimlerCevabi, markalananMalzemelerCevabi, type MarkalananMalzemelerCevabi } from '#paylasilan/sozlesme/markalama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { markalamaEmirLotCozucusu } from './disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';

// 4527: markalanan malzemeler listesi; birimler doğrudan tabloya yazılır (markalama akışı markalama.test.ts'te ölçülür).
const PAROLA = 'dogru-parola-1';

describe('markalanan malzemeler (4527, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let tipId = 0;
  let projeId = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;

  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function liste(ad: string, sorgu = ''): Promise<{ durum: number; govde: MarkalananMalzemelerCevabi | null }> {
    const c = await app.inject({ method: 'GET', url: `/api/markalama/markalanan-malzemeler${sorgu}`, headers: { cookie: cerezler.get(ad) ?? '' } });
    return { durum: c.statusCode, govde: c.statusCode === 200 ? markalananMalzemelerCevabi.parse(c.json()) : null };
  }
  async function kisi(kullaniciAdi: string, rol: { kod: string } | { islemler: readonly string[] }): Promise<void> {
    const rolId = 'kod' in rol
      ? (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol.kod]))!.id
      : await tek('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi}`]);
    if (!('kod' in rol)) for (const islem of rol.islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rolId, islem]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, id, rolId);
      await rolAl(db, yoneticiId, id, yoneticiRolu?.id ?? 0);
    });
    await giris(kullaniciAdi);
  }
  async function malzemeAc(): Promise<number> {
    sayac += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('MK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'MK-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`mk-mm-${sayac}`, sayac, JSON.stringify({ id: `mk-mm-${sayac}`, com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
  }
  async function emirAc(malzemeNo: number): Promise<number> {
    sayac += 1;
    const revizyonId = await tek(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', $3, 'iptal', $2, $2, now()) RETURNING id",
      [malzemeNo, yoneticiId, `Z${String.fromCharCode(65 + (sayac % 26))}`]);
    const im = await tek('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`MMM${sayac}`, 'Deneme Merkezi']);
    const ist = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, 'markalama') RETURNING id", [`MMI${sayac}`, `Deneme İstasyonu ${sayac}`, im]);
    const makineId = await tek('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`MMK${sayac}`, 'Lazer', ist]);
    return o().vt.tx(async (db) => {
      const k = await kullaniciYukle(db, yoneticiId);
      if (k === null) throw new Error('yönetici yüklenemedi');
      const e = await uretimEmriAc(db, k, {
        malzemeNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonId, projeId,
        isEmirleri: [{
          sira: 1, opNo: 40, ad: 'Markalama', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId }, ayarSuresiDk: '5',
          birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
        }],
      });
      return e.uretimEmriId;
    });
  }
  async function tanim(malzemeNo: number): Promise<number> {
    return tek("INSERT INTO markalama_tanimi (malzeme_id, op_no, seri_sablonu, degistiren_kisi_id) VALUES ($1, 40, 'DNM-{SEQ:5}', $2) RETURNING id", [malzemeNo, yoneticiId]);
  }
  // Birimler verilen sıralarla; `once` gün kadar geçmişe yazılır (dönem süzgeci).
  async function birimler(t: number, m: number, emir: number, onek: string, siralar: readonly number[], g: { once?: number; durum?: Record<number, string> } = {}): Promise<void> {
    for (const s of siralar) {
      await o().sahip.sorgu(
        `INSERT INTO markalama_birimi (seri_no, tanim_id, malzeme_id, uretim_emri_id, sira, durum, kisi_id, zaman)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now() - make_interval(days => $8::int))`,
        [`${onek}-${String(s).padStart(5, '0')}`, t, m, emir, s, g.durum?.[s] ?? 'saglam', yoneticiId, g.once ?? 0]);
    }
  }
  async function sevk(emir: number, adet: number, iptal = false): Promise<number> {
    sayac += 1;
    const firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`Deneme Alıcı ${sayac}`, yoneticiId]);
    const nokta = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'musteri', 40, 29, $2) RETURNING id", [`Deneme Nokta ${sayac}`, firmaId]);
    const isId = await tek(
      `INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, iptal_edildi)
       VALUES (current_date, current_date, 'teslimat', $1, 10, 1, CASE WHEN $2::boolean THEN now() END) RETURNING id`, [nokta, iptal]);
    const kok = await o().sahip.tek<{ id: number }>("SELECT id FROM sevkiyat_bekleyen WHERE kaynak = 'urun' AND uretim_emri_id = $1 AND ust_bekleyen_id IS NULL", [emir]);
    await o().sahip.sorgu(
      "INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, is_id, ust_bekleyen_id) VALUES ('urun', 'gidis', $1, $2, $3, $4)",
      [emir, adet, isId, kok?.id ?? null]);
    return isId;
  }

  before(async () => {
    ortam = await testVeritabaniKur('markalanan_malzemeler');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    tipId = await tek("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('MM-T', 'Deneme markalama', 'MRK') RETURNING id");
    projeId = await tek("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('MMM.1', 'Deneme proje', $1) RETURNING id", [yoneticiId]);
    await kisi('gorevli', { kod: 'markalama_gorevlisi' });
    await kisi('kalite', { kod: 'kalite' });
    await kisi('yetkisiz', { islemler: [] });
  });
  after(async () => { await ortam?.kaldir(); });

  test('4527 yetki: Kalite ve Markalama Görevlisi okur, sayfası olmayan 403; müşteri adı yalnız sevkiyat.oku ile (Kalite görür, görevli görmez)', async () => {
    const m = await malzemeAc();
    const e = await emirAc(m);
    await birimler(await tanim(m), m, e, 'YTK', [1, 2, 3]);
    await sevk(e, 3);
    assert.equal((await liste('yetkisiz')).durum, 403);
    const satir = async (ad: string) => (await liste(ad, '?donem=hepsi')).govde?.satirlar.find((s) => s.uretimEmriId === e);
    assert.match((await satir('kalite'))?.sevkler[0]?.firmaAdi ?? '', /^Deneme Alıcı/);
    const gorevli = await satir('gorevli');
    assert.equal(gorevli?.sevkler.length, 1);
    assert.equal(gorevli?.sevkler[0]?.firmaAdi, null);
    assert.equal(gorevli?.sevkler[0]?.adet, '3');
  });

  test('4527 satır: emir ve tanım başına aralık, sayılar, kesintisiz; lot yoksa boş liste (uydurulmaz); sevk yoksa boş', async () => {
    const m = await malzemeAc();
    const e = await emirAc(m);
    await birimler(await tanim(m), m, e, 'SAT', [1, 2, 3, 4, 5], { durum: { 2: 'hurda', 4: 'red' } });
    const s = (await liste('yonetici', '?donem=hepsi')).govde?.satirlar.find((x) => x.uretimEmriId === e);
    assert.ok(s);
    assert.deepEqual([s.ilkSeri, s.sonSeri, s.kesintili], ['SAT-00001', 'SAT-00005', false]);
    assert.deepEqual(s.sayilar, { saglam: 3, red: 1, rework: 0, hurda: 1 });
    assert.ok(s.emirNo);
    assert.deepEqual([s.lotlar, s.sevkler], [[], []]);
  });

  test('4961 takip alanları: emrin revizyonu, sonraki numara, yapanlar ve açıklamalar; bilinmeyen boş; seri satırında da görünür', async () => {
    const m = await malzemeAc();
    const [e, eski] = [await emirAc(m), await emirAc(m)];
    const t = await tanim(m);
    await birimler(t, m, e, 'DNM', [101, 102, 103]);
    await birimler(t, m, eski, 'ESKİ-SABLON', [104]);
    const ikinci = await tek("SELECT id FROM kisi WHERE kullanici_adi = 'kalite'");
    await o().sahip.sorgu("UPDATE markalama_birimi SET kisi_id = $2 WHERE uretim_emri_id = $1 AND sira = 103", [e, ikinci]);
    await o().sahip.sorgu(
      `INSERT INTO markalama_birim_olayi (birim_id, olay, kisi_id, aciklama) SELECT id, 'red', kisi_id, CASE WHEN sira = 102 THEN 'Deneme not B' ELSE 'Deneme not A' END
         FROM markalama_birimi WHERE uretim_emri_id = $1 AND sira > 100 ORDER BY sira`, [e]);
    // Çizimin kendisi Belge Merkezi'nindir; burada yalnız kod gerekir.
    await o().sahip.sorgu('ALTER TABLE uretim_emri DROP CONSTRAINT uretim_emri_parca_revizyon_kaynakli');
    await o().sahip.sorgu("UPDATE uretim_emri SET parca_revizyon_kodu = 'Rev C' WHERE id = $1", [e]);
    const l = (await liste('yonetici', '?donem=hepsi')).govde?.satirlar ?? [];
    const s = l.find((x) => x.uretimEmriId === e);
    assert.equal(s?.revizyon, 'C');
    assert.deepEqual([s?.sonrakiSeri, s?.yapanlar, s?.aciklamalar], ['DNM-00104', ['Deneme Yönetici', 'Deneme kalite'], ['Deneme not A', 'Deneme not B']]);
    const x = l.find((y) => y.uretimEmriId === eski);
    assert.deepEqual([x?.sonrakiSeri, x?.revizyon, x?.uretimLotlari, x?.aciklamalar], [null, null, [], []]);
    const c = await app.inject({ method: 'GET', url: `/api/markalama/birimler?emirId=${String(e)}`, headers: { cookie: cerezler.get('yonetici') ?? '' } });
    const b = birimlerCevabi.parse(c.json()).birimler;
    assert.equal(b[0]?.revizyon, 'C');
    assert.deepEqual(b.map((y) => [y.seriNo, y.markalayan, y.aciklama]), [['DNM-00103', 'Deneme kalite', 'Deneme not A'], ['DNM-00102', 'Deneme Yönetici', 'Deneme not B'], ['DNM-00101', 'Deneme Yönetici', 'Deneme not A']]);
  });

  test('4527 lot: çözücünün verdiği iki lot emrin satırında hammadde koduyla gelir; başka emre lot düşmez', async () => {
    const m = await malzemeAc();
    const ham = await malzemeAc();
    const [e, diger] = [await emirAc(m), await emirAc(m)];
    const t = await tanim(m);
    await birimler(t, m, e, 'LOT', [1, 2]);
    await birimler(t, m, diger, 'LOD', [1]);
    const onceki = markalamaEmirLotCozucusu(async () => new Map([[e, { uretim: ['UL-DNM-1'], hammadde: [
      { malzemeId: ham, lotNo: 'LT-DNM-1', tedarikciPartiNo: 'TP-DNM-1', dokumNo: 'D-DNM-1', miktar: '6' },
      { malzemeId: ham, lotNo: 'LT-DNM-2', tedarikciPartiNo: null, dokumNo: null, miktar: '4' },
    ] }]]));
    try {
      const l = (await liste('yonetici', '?donem=hepsi')).govde?.satirlar ?? [];
      const s = l.find((x) => x.uretimEmriId === e);
      assert.equal(s?.lotlar.length, 2);
      assert.deepEqual(s?.uretimLotlari, ['UL-DNM-1']);
      assert.deepEqual(s?.lotlar.map((x) => [x.lotNo, x.dokumNo, x.miktar]), [['LT-DNM-1', 'D-DNM-1', '6'], ['LT-DNM-2', null, '4']]);
      assert.match(s?.lotlar[0]?.malzemeKod ?? '', /^MK-DNM-/);
      assert.notEqual(s?.lotlar[0]?.malzemeKod, s?.malzemeKod);
      assert.deepEqual(l.find((x) => x.uretimEmriId === diger)?.lotlar, []);
    } finally {
      markalamaEmirLotCozucusu(onceki);
    }
  });

  test('4527 kesintili: iki emir aynı sayaçtan iç içe numara aldıysa aralık kesintilidir', async () => {
    const m = await malzemeAc();
    const t = await tanim(m);
    const [a, b] = [await emirAc(m), await emirAc(m)];
    await birimler(t, m, a, 'KES', [1, 3, 5]);
    await birimler(t, m, b, 'KES', [2, 4]);
    const l = (await liste('yonetici', '?donem=hepsi')).govde?.satirlar ?? [];
    assert.equal(l.find((x) => x.uretimEmriId === a)?.kesintili, true);
    assert.equal(l.find((x) => x.uretimEmriId === b)?.kesintili, true);
  });

  test('4527 sevk: bölünmüş sevk iki satır; iptal edilen sevk sayılmaz; süzgeç edildi / edilmedi', async () => {
    const m = await malzemeAc();
    const t = await tanim(m);
    const [bolunen, iptalli] = [await emirAc(m), await emirAc(m)];
    await birimler(t, m, bolunen, 'SVK', [1, 2, 3, 4]);
    await birimler(t, m, iptalli, 'SVK', [5, 6]);
    await sevk(bolunen, 3);
    await sevk(bolunen, 1);
    await sevk(iptalli, 2, true);
    const edildi = (await liste('yonetici', '?donem=hepsi&sevk=edildi')).govde?.satirlar ?? [];
    assert.deepEqual(edildi.find((x) => x.uretimEmriId === bolunen)?.sevkler.map((s) => s.adet), ['3', '1']);
    assert.equal(edildi.some((x) => x.uretimEmriId === iptalli), false);
    const edilmedi = (await liste('yonetici', '?donem=hepsi&sevk=edilmedi')).govde?.satirlar ?? [];
    assert.equal(edilmedi.some((x) => x.uretimEmriId === iptalli), true);
    assert.equal(edilmedi.some((x) => x.uretimEmriId === bolunen), false);
  });

  test('4527 arama ve dönem: seri parçası ve emir no ile bulunur; dönem dışı (40 gün önce) 30 günde yok, hepsi de var', async () => {
    const m = await malzemeAc();
    const t = await tanim(m);
    const [yeni, eski] = [await emirAc(m), await emirAc(m)];
    await birimler(t, m, yeni, 'ARA', [1, 2]);
    await birimler(t, m, eski, 'ESK', [1], { once: 40 });
    const ids = async (q: string) => ((await liste('yonetici', q)).govde?.satirlar ?? []).map((x) => x.uretimEmriId);
    assert.deepEqual(await ids('?metin=ARA-00002'), [yeni]);
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [yeni]))!.no;
    assert.deepEqual(await ids(`?donem=hepsi&metin=${encodeURIComponent(no)}`), [yeni]);
    assert.equal((await ids('?donem=30')).includes(eski), false);
    assert.equal((await ids('?donem=hepsi')).includes(eski), true);
    assert.deepEqual(await ids('?metin=YOK-HIC'), []);
  });

  test('4814 sıra: emir no, ilk seri ve sağlam adet bütün listede iki yönde dizilir; sıra istenmezse son markalanan üstte', async () => {
    const m = await malzemeAc();
    const t = await tanim(m);
    const [a, b, d] = [await emirAc(m), await emirAc(m), await emirAc(m)];
    await birimler(t, m, a, 'SIR-10', [1, 2], { once: 3 });
    await birimler(t, m, b, 'SIR-2', [11, 12, 13], { once: 1, durum: { 11: 'hurda', 12: 'red' } });
    await birimler(t, m, d, 'SIR-30', [21, 22, 23], { once: 2 });
    const sira = async (s = '') => (await liste('yonetici', `?donem=hepsi&metin=SIR-${s}`)).govde?.satirlar.map((x) => x.uretimEmriId);
    assert.deepEqual(await sira(), [b, d, a]);
    assert.deepEqual(await sira('&sirala=emir'), [a, b, d]);
    assert.deepEqual(await sira('&sirala=emir&yon=azalan'), [d, b, a]);
    assert.deepEqual(await sira('&sirala=seri'), [b, a, d], 'SIR-2, SIR-10, SIR-30');
    assert.deepEqual(await sira('&sirala=adet'), [b, a, d], 'sağlam 1, 2, 3');
    assert.deepEqual([...(await sira('&sirala=adet&sayfaBoyu=2')) ?? [], ...(await sira('&sirala=adet&sayfaBoyu=2&sayfa=2')) ?? []], [b, a, d]);
    assert.equal((await liste('yonetici', '?sirala=lot')).durum, 400);
  });

  test('4527 sayfa: sayfa boyu ve toplam; taşan sayfa son sayfaya çekilir', async () => {
    const c = (await liste('yonetici', '?donem=hepsi&sayfaBoyu=2&sayfa=999')).govde;
    assert.ok(c);
    assert.equal(c.sayfaBoyu, 2);
    assert.equal(c.sayfa, Math.max(1, Math.ceil((c.toplam ?? 0) / 2)));
    assert.equal(c.satirlar.length <= 2, true);
  });
});
