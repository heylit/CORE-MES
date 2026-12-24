import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { GECIKME_NEDENI_ADLARI } from '#paylasilan/sozlesme/gecikme-nedenleri.ts';
import type { HaftalikRaporCevabi } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { haftalikHedef } from '../../arkon/disari.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { aralikAdetleri } from '../disari.ts';
import { planZamaniCozucusuKaydet } from '../servis.ts';
import { haftalikHedefCozucusuKaydet } from './hedef.ts';
import { haftalikRapor } from './rapor.ts';

// 4318: haftalık rapor ucu. Yetki yönetici ya da planlama; hafta adresle, verilmezse geçen hafta. Veriler uydurmadır.
describe('haftalık rapor (4318, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const rol = new Map<string, number>();
  let sayac = 0;
  const PAROLA = 'dogru-parola-1';
  const vt = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function kisi(rolKodu: string, ...ekIslemler: string[]): Promise<string> {
    const ad = `hr-${String((sayac += 1))}`;
    const rolId = rol.get(rolKodu) ?? 0;
    for (const i of ekIslemler) await vt().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [rolId, i]);
    await vt().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rolId);
      await rolAl(db, yoneticiId, yeni, rol.get('yonetici') ?? 0);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  const oku = (cerez: string, sorgu = '') => app.inject({ method: 'GET', url: `/api/uretim-emirleri/haftalik-rapor${sorgu}`, headers: { cookie: cerez } });

  const okuyan = (...islemler: Islem[]): Kullanici => ({ id: yoneticiId, ad: 'Deneme', islemler });

  before(async () => {
    ortam = await testVeritabaniKur('haftalik_rapor');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const r of await ortam.vt.sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')) rol.set(r.kod, r.id);
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('uç yetkisi: Arkon yöneticisi ve planlama okur, ikisi de olmayan 403', async () => {
    assert.equal((await oku(await kisi('depo', 'arkon.yonetici'), '?hafta=2026-W49')).statusCode, 200);
    assert.equal((await oku(await kisi('kalite', 'uretim-emirleri.plana-al'), '?hafta=2026-W49')).statusCode, 200);
    assert.equal((await oku(await kisi('operator'), '?hafta=2026-W49')).statusCode, 403);
  });

  test('hafta: adresteki hafta aralığı döner; yılda olmayan hafta 400, bozuk biçim 400', async () => {
    const cerez = await kisi('depo', 'arkon.yonetici');
    const r = await oku(cerez, '?hafta=2026-W49');
    const g = r.json<HaftalikRaporCevabi>();
    assert.deepEqual([g.hafta, g.baslangic, g.bitis, g.onceki], ['2026-W49', '2026-11-30', '2026-12-06', '2026-W48']);
    assert.deepEqual([g.ozet.tamamlanan, g.ozet.zamaninda, g.tamamlananlar.length], [0, null, 0], 'boş hafta sıfır değil null oran');
    assert.equal((await oku(cerez, '?hafta=2027-W53')).statusCode, 400);
    assert.equal((await oku(cerez, '?hafta=2026-49')).statusCode, 400);
  });

  test('hafta verilmezse geçen hafta; bu hafta açılır, gelecek hafta açılmaz (an dışarıdan)', async () => {
    const an = new Date(tesisGunBasi('2026-12-09') + 10 * 3_600_000);
    const g = await vt().vt.tx((db) => haftalikRapor(db, {}, an));
    assert.deepEqual([g.hafta, g.sonraki, g.suruyor], ['2026-W49', '2026-W50', false]);
    const bu = await vt().vt.tx((db) => haftalikRapor(db, { hafta: '2026-W50' }, an, okuyan('arkon.yonetici')));
    assert.deepEqual([bu.sonraki, bu.suruyor, bu.oncekiOzet], [null, true, null], 'yarım hafta tam haftayla kıyaslanmaz');
    assert.deepEqual(bu.hedef?.gunler.map((x) => x.hal), ['kayit-yok', 'kayit-yok', 'kayit-yok', 'gelecek', 'gelecek', 'gelecek', 'gelecek']);
    const h = await vt().vt.tx((db) => haftalikRapor(db, { hafta: '2026-W48' }, an));
    assert.equal(h.sonraki, '2026-W49');
  });

  test('üretim hedefi yalnız Günlük hedef\'i okuyabilene gelir; planlama tek başına bölümü görmez', async () => {
    const yonetici = (await oku(await kisi('depo', 'arkon.yonetici'), '?hafta=2026-W49')).json<HaftalikRaporCevabi>();
    assert.deepEqual([yonetici.hedef?.hedef, yonetici.hedef?.ilkKayit, yonetici.hedef?.gunler.length], [null, null, 7], 'kaydı olmayan hafta sıfır değil null');
    assert.equal(yonetici.oncekiOzet?.hafta, '2026-W48');
    const planlama = (await oku(await kisi('sevkiyat', 'uretim-emirleri.plana-al'), '?hafta=2026-W49')).json<HaftalikRaporCevabi>();
    assert.equal(planlama.hedef, null);
    // Önceki haftada hedef varken de: fark satırı yetkiyi dolanmaz.
    const an = new Date(tesisGunBasi('2026-12-09'));
    haftalikHedefCozucusuKaydet(() => Promise.resolve({ ilkKayit: null, hedef: 200, yapilan: 190, hedefsiz: 0, devreden: 0, gunler: [], kaynaklar: [], eksikler: [] }));
    try {
      const gorulen = async (k: Kullanici) => { const r = await vt().vt.tx((db) => haftalikRapor(db, {}, an, k)); return [r.hedef?.hedef ?? null, r.oncekiOzet?.hedef, r.oncekiOzet?.yapilan]; };
      assert.deepEqual(await gorulen(okuyan('arkon.yonetici')), [200, 200, 190]);
      assert.deepEqual(await gorulen(okuyan('uretim-emirleri.plana-al')), [null, null, null]);
    } finally {
      haftalikHedefCozucusuKaydet(haftalikHedef);
    }
    assert.equal((await vt().vt.tx((db) => haftalikRapor(db, {}, an))).hedef, null, 'okuyan yoksa bölüm yok');
  });

  // 2030-W02: Pazartesi 2030-01-07 ... Pazar 2030-01-13 (tesis saati). Gelecek hafta 2030-01-14 ... 2030-01-20.
  test('sayım: tamamlanan, zamanında, termini yok, sağlam ve hurda; hafta sınırı tesis saatiyle; iptal, açık, deneme emri ve üst kayıt yok (4391)', async () => {
    const sahip = vt().sahip;
    const t = (gun: string, saat: number, dakika = 0) => new Date(tesisGunBasi(gun) + saat * 3_600_000 + dakika * 60_000);
    const im = (await sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('HR-IM', 'Deneme merkezi') RETURNING id"))!.id;
    const ist = (await sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('HR-IST', 'ORN-Torna 1', $1, true) RETURNING id", [im]))!.id;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HR-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('hr-1', 'mamul', 'HR-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'hr-1', com: { ad: 'ORN-Mamul' } }), yoneticiId]))!.no;
    const tip = (await sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('HRT', 'Torna', 'TAL') RETURNING id"))!.id;
    interface Emir { no: string; durum?: string; teslim?: string | null; bitis?: Date | null; saglam?: number | null; ust?: number | null; ustKayit?: boolean; adet?: number }
    const emir = async (e: Emir): Promise<number> => {
      const durum = e.durum ?? 'bitti';
      const bitti = durum === 'bitti';
      return (await sahip.tek<{ id: number }>(
        `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, istasyon_id, durum, teslim, baslama, bitis, iptal, saglam_adet, ust_emir_id,
                                  bolunme_sira, ust_kayit)
         VALUES ($1, 'ORN-P', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
        [e.no, `ORN-Parça ${e.no}`, e.adet ?? 10, yoneticiId, kart, ist, durum, e.teslim ?? null, durum === 'bitti' || durum === 'basladi' ? t('2030-01-02', 8) : null,
          bitti ? e.bitis ?? null : null, durum === 'iptal' ? t('2030-01-08', 9) : null, bitti ? e.saglam ?? 10 : null, e.ust ?? null, e.ust ? 1 : null, e.ustKayit ?? false]))!.id;
    };
    const neden = (await sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('HR-H', 'Deneme hurdası', 950) RETURNING id"))!.id;
    const hurda = (emirId: number, adet: number, an = t('2030-01-08', 10)) => sahip.sorgu(
      "INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, zaman) VALUES ($1, $2, $3, 'hurda', $4, $5, $6, $7)",
      [emirId, yoneticiId, ist, adet, neden, adet < 0, an]);
    const adim = (emirId: number, sira: number, bitis: Date | null, istasyonId: number | null = ist) => sahip.sorgu(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, durum, baslama, bitis, saglam_adet)
       VALUES ($1, $2, $3, $4, 'Adım', $5, $6, $7, $8, $9)`,
      [emirId, sira, sira * 10, tip, istasyonId, bitis === null ? 'bekliyor' : 'tamam', bitis === null ? null : t('2030-01-02', 8), bitis, bitis === null ? null : 10]);

    const e1 = await emir({ no: 'HR-1', teslim: '2030-01-09', bitis: t('2030-01-09', 10), saglam: 9 });
    await hurda(e1, 2);
    await hurda(e1, -1);
    await adim(e1, 1, t('2030-01-08', 15));
    await adim(e1, 2, t('2030-01-09', 10));
    await adim(e1, 3, t('2030-01-09', 11), null);
    await emir({ no: 'HR-2', teslim: '2030-01-08', bitis: t('2030-01-09', 1), saglam: 5 });
    await emir({ no: 'HR-3', teslim: null, bitis: t('2030-01-13', 23, 30), saglam: 7 });
    await emir({ no: 'HR-4', teslim: '2030-01-13', bitis: t('2030-01-14', 0, 30) });
    // İptal emrin pencerede biten adımı biten adıma ve istasyona girmez.
    await adim(await emir({ no: 'HR-5', durum: 'iptal', teslim: '2030-01-09' }), 1, t('2030-01-09', 9));
    await emir({ no: 'HR-6', durum: 'planli', teslim: '2030-01-09' });
    // 4391: dağıtım kaydı (üst kayıt) satır olmaz, kapanışta sağlamı 0'dır; partisi rapor köküdür.
    const ana = await emir({ no: 'HR-7', teslim: '2030-01-12', bitis: t('2030-01-12', 9), saglam: 0, ustKayit: true, adet: 0 });
    // Dağıtımdan önce üst kayıtta sayılan hurda satırsız, bir kez haftanın hurdasına (Risk 4391 k2).
    await hurda(ana, 2);
    const parti = await emir({ no: 'HR-7/1', teslim: '2030-01-12', bitis: t('2030-01-11', 9), saglam: 20, ust: ana });
    await hurda(parti, 3);
    await adim(parti, 1, t('2030-01-11', 9));
    // Partinin partisi (üst kayıt olmadan yeniden bölünmüş): hurdası partinin satırına (Risk D2 n1).
    await hurda(await emir({ no: 'HR-7/1/1', teslim: '2030-01-12', bitis: t('2030-01-11', 10), saglam: 5, ust: parti }), 1);
    // Deneme işaretli üst kaydın partisi de raporda yok (ata zinciri).
    const denemeUst = await emir({ no: 'HR-12', teslim: '2030-01-10', bitis: t('2030-01-10', 9), saglam: 0, ustKayit: true, adet: 0 });
    await sahip.sorgu("INSERT INTO ayarlar_deneme_isareti (tur, kimlik, isaretleyen_id) VALUES ('uretim_emri', $1, $2)", [String(denemeUst), yoneticiId]);
    await emir({ no: 'HR-12/1', teslim: '2030-01-10', bitis: t('2030-01-10', 9), ust: denemeUst });
    const deneme = await emir({ no: 'HR-8', teslim: '2030-01-09', bitis: t('2030-01-09', 12) });
    await sahip.sorgu("INSERT INTO ayarlar_deneme_isareti (tur, kimlik, isaretleyen_id) VALUES ('uretim_emri', $1, $2)", [String(deneme), yoneticiId]);
    // Deneme kök emrin partisinin adımı da sayılmaz (Risk D2 n2).
    await adim(await emir({ no: 'HR-8/1', teslim: '2030-01-09', bitis: t('2030-01-09', 12), ust: deneme }), 1, t('2030-01-09', 12));
    await adim(e1, 4, t('2030-01-14', 9));
    // Gelecek hafta: açık emir (biri bitmiş iki adım), taslak gelmez, termini bu hafta olan gelmez.
    const g1 = await emir({ no: 'HR-9', durum: 'planli', teslim: '2030-01-15' });
    await adim(g1, 1, t('2030-01-10', 9));
    await adim(g1, 2, null);
    await adim(g1, 3, null);
    const g1p = await emir({ no: 'HR-9/1', durum: 'planli', teslim: '2030-01-15', ust: g1 });
    await adim(await emir({ no: 'HR-9/1/1', durum: 'planli', teslim: '2030-01-15', ust: g1p }), 1, null);
    await emir({ no: 'HR-10', durum: 'taslak', teslim: '2030-01-15' });
    // 4391: açık üst kaydın bekleyen adımı gelecek listesine girmez; partisi kendi satırıdır.
    const g2 = await emir({ no: 'HR-11', durum: 'planli', teslim: '2030-01-16', ustKayit: true, adet: 0 });
    await adim(g2, 1, null);
    await adim(g2, 2, null);
    await adim(await emir({ no: 'HR-11/1', durum: 'planli', teslim: '2030-01-16', ust: g2 }), 1, null);

    const r = await vt().vt.tx((db) => haftalikRapor(db, { hafta: '2030-W02' }, t('2030-01-20', 9)));
    assert.deepEqual(r.tamamlananlar.map((e) => [e.emirNo, e.bitis, e.sapma]), [
      ['HR-2', '2030-01-09', 1], ['HR-1', '2030-01-09', 0], ['HR-7/1', '2030-01-11', -1], ['HR-3', '2030-01-13', null],
    ], 'üst kayıt yerine partisi; partinin partisi ayrı sayılmaz; Pazar 23:30 bu hafta, Pazartesi 00:30 sonraki hafta; termin+1 01:00 geç');
    assert.deepEqual(r.tamamlananlar.map((e) => [e.saglam, e.hurda]), [[5, 0], [9, 1], [20, 4], [7, 0]], 'partinin partisinin hurdası partinin satırına');
    assert.deepEqual(r.ozet, { tamamlanan: 4, zamaninda: 2 / 3, terminiYok: 1, saglam: 41, hurda: { hurda: 7, sayilan: 7, oran: 1 }, bitenAdim: 5, geciken: null, nedensiz: null });
    const w3 = await vt().vt.tx((db) => haftalikRapor(db, { hafta: '2030-W03' }, t('2030-01-28', 9), okuyan('arkon.yonetici')));
    assert.deepEqual(w3.oncekiOzet, { hafta: '2030-W02', tamamlanan: 4, zamaninda: 2 / 3, saglam: 41, hurda: { hurda: 7, sayilan: 7, oran: 1 }, geciken: 0, hedef: null, yapilan: null }, 'önceki hafta aynı sayılarla');
    assert.deepEqual(r.istasyonlar, [{ ad: 'ORN-Torna 1', adim: 4 }, { ad: 'İstasyonsuz adım', adim: 1 }]);
    assert.deepEqual(r.gelecek.map((e) => [e.emirNo, e.termin, e.kalanAdim, e.planBitis, e.risk]), [['HR-9', '2030-01-15', 3, null, false], ['HR-11/1', '2030-01-16', 1, null, false]]);

    // 4924: plan bitişi listedeki canlı plandan; kök, partisiyle birlikte en geç biten adımla ölçülür, bitmiş adım sorulmaz.
    const partiAdimi = (await sahip.tek<{ id: number }>("SELECT i.id FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE e.emir_no = 'HR-9/1/1'"))!.id;
    const biten = (await sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'tamam'", [g1]))!.id;
    const sorulan: number[] = [];
    planZamaniCozucusuKaydet(async (_db, idler) => {
      sorulan.push(...idler);
      return idler.map((isEmriId) => ({ isEmriId, baslangic: t('2030-01-14', 8).toISOString(), bitis: t(isEmriId === partiAdimi ? '2030-01-16' : '2030-01-15', 1).toISOString() }));
    });
    try {
      const p = await vt().vt.tx((db) => haftalikRapor(db, { hafta: '2030-W02' }, t('2030-01-20', 9)));
      assert.deepEqual(p.gelecek.map((e) => [e.emirNo, e.planBitis, e.risk]), [['HR-9', '2030-01-16', true], ['HR-11/1', '2030-01-15', false]]);
      assert.equal(sorulan.includes(biten), false);
    } finally {
      planZamaniCozucusuKaydet(null);
    }
  });
  // 2030-W10: Pazartesi 2030-03-04 ... Pazar 2030-03-10. Karar 24.12: oran o hafta sayılan bütün hurdadan.
  test('4924 hurda oranı: süren, iptal ve önce biten emir, üst kayıt ve fason dönüşü girer; hafta sayımın anıyla; deneme, geçmiş aktarımı ve komşu hafta girmez', async () => {
    const sahip = vt().sahip;
    const t = (gun: string, saat = 10, dakika = 0) => new Date(tesisGunBasi(gun) + saat * 3_600_000 + dakika * 60_000);
    const im = (await sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('HO-IM', 'Deneme merkezi 2') RETURNING id"))!.id;
    const ist = (await sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('HO-IST', 'ORN-Freze 1', $1, true) RETURNING id", [im]))!.id;
    const neden = (await sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('HO-H', 'Deneme hurdası 2', 951) RETURNING id"))!.id;
    const tip = (await sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('HOT', 'Freze', 'TAL') RETURNING id"))!.id;
    const firma = (await sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (kod, ad, tur, olusturan_id) VALUES ('ORN-HO', 'ORN-Fasoncu', 'tedarikci', $1) RETURNING id", [yoneticiId]))!.id;
    const kart = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ho-1', 'mamul', 'HR-', 2, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'ho-1', com: { ad: 'ORN-Mamul 2' } }), yoneticiId]))!.no;
    const emir = async (no: string, durum: 'basladi' | 'bitti' | 'iptal', e: { ust?: number; ustKayit?: boolean; bitis?: Date } = {}): Promise<number> =>
      (await sahip.tek<{ id: number }>(
        `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, istasyon_id, durum, baslama, bitis, iptal, saglam_adet, ust_emir_id, bolunme_sira, ust_kayit, malzeme_no)
         VALUES ($1, 'ORN-P', 'ORN-Parça', 100, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
        [no, yoneticiId, ist, durum, t('2030-02-20'), durum === 'bitti' ? e.bitis ?? t('2030-02-27') : null, durum === 'iptal' ? t('2030-03-06') : null,
          durum === 'bitti' ? 10 : null, e.ust ?? null, e.ust === undefined ? null : 1, e.ustKayit ?? false, kart]))!.id;
    const say = (emirId: number, tur: 'saglam' | 'hurda' | 'red', adet: number, an: Date, kaynak: string | null = null) => sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, zaman, kaynak) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [emirId, yoneticiId, ist, tur, adet, tur === 'hurda' ? neden : null, adet < 0, an, kaynak]);
    const oran = async (hafta: string) => (await vt().vt.tx((db) => haftalikRapor(db, { hafta }, t('2030-04-20')))).ozet.hurda;

    assert.deepEqual(await oran('2030-W10'), { hurda: 0, sayilan: 0, oran: null }, 'sayım yoksa %0 değil boş');
    const suren = await emir('HO-1', 'basladi');
    await say(suren, 'saglam', 12, t('2030-03-04', 0, 0));
    await say(suren, 'hurda', 3, t('2030-03-10', 23, 59));
    assert.deepEqual(await oran('2030-W10'), { hurda: 3, sayilan: 15, oran: 0.2 }, 'süren emir; Pazartesi 00:00 ve Pazar 23:59 bu haftanın');
    await say(suren, 'hurda', 50, t('2030-03-03', 23, 59));
    await say(suren, 'hurda', 60, t('2030-03-11', 0, 0));
    await say(suren, 'red', 7, t('2030-03-06'));
    await say(suren, 'hurda', 70, t('2030-03-06'), 'gecmis');
    const deneme = await emir('HO-2', 'basladi', { ustKayit: true });
    await sahip.sorgu("INSERT INTO ayarlar_deneme_isareti (tur, kimlik, isaretleyen_id) VALUES ('uretim_emri', $1, $2)", [String(deneme), yoneticiId]);
    await say(await emir('HO-2/1', 'basladi', { ust: deneme }), 'hurda', 80, t('2030-03-06'));
    assert.deepEqual(await oran('2030-W10'), { hurda: 3, sayilan: 15, oran: 0.2 }, 'komşu hafta, kalite reddi, geçmiş aktarımı ve denemenin partisi girmez');
    const sonraki = await vt().vt.tx((db) => haftalikRapor(db, { hafta: '2030-W11' }, t('2030-04-20'), okuyan('arkon.yonetici')));
    assert.deepEqual(sonraki.oncekiOzet?.hurda, { hurda: 3, sayilan: 15, oran: 0.2 }, 'ertesi haftanın geçen hafta satırı aynı hesaptır');

    await say(await emir('HO-3', 'iptal'), 'hurda', 1, t('2030-03-06'));
    await say(await emir('HO-4', 'bitti'), 'hurda', 1, t('2030-03-06'));
    const ustKayit = await emir('HO-5', 'basladi', { ustKayit: true });
    await say(ustKayit, 'hurda', 1, t('2030-03-06'));
    await say(await emir('HO-5/1', 'basladi', { ust: ustKayit }), 'hurda', 1, t('2030-03-06'));
    assert.deepEqual(await oran('2030-W10'), { hurda: 7, sayilan: 19, oran: 7 / 19 }, 'iptal, geçen hafta biten, üst kayıt ve partisi birer kez');

    const fason = (await sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, durum, baslama) VALUES ($1, 1, 10, $2, 'Fason', 'calisiyor', $3) RETURNING id`,
      [suren, tip, t('2030-03-01')]))!.id;
    const fasonHareketi = (yon: 'gidis' | 'donus', adet: number, hurda: number | null, an: Date) => sahip.sorgu(
      'INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman) VALUES ($1, $2, $3, $4, $5, $6)', [fason, yon, adet, hurda, yoneticiId, an]);
    await fasonHareketi('gidis', 40, null, t('2030-03-05'));
    await fasonHareketi('donus', 8, 2, t('2030-03-07'));
    await fasonHareketi('donus', 9, 9, t('2030-03-12'));
    await sahip.sorgu('INSERT INTO uretim_emirleri_fason_aktarimi (is_emri_id, hedef_firma_id, saglam_adet, hurda_adet, kisi_id, zaman) VALUES ($1, $2, 10, 1, $3, $4)',
      [fason, firma, yoneticiId, t('2030-03-08')]);
    assert.deepEqual(await oran('2030-W10'), { hurda: 10, sayilan: 40, oran: 0.25 }, 'fasondan dönen ve firmadan firmaya aktarılan; gidiş sayım değildir');

    // W12: Pano fason adımını saymaz (kendi sayımı yoktur), haftalık rapor sayar.
    await say(suren, 'saglam', 10, t('2030-03-19'));
    await fasonHareketi('donus', 0, 2, t('2030-03-20'));
    assert.deepEqual(await oran('2030-W12'), { hurda: 2, sayilan: 12, oran: 2 / 12 });
    const pano = await vt().vt.tx((db) => aralikAdetleri(db, 'istasyon', [ist], t('2030-03-18').toISOString(), t('2030-03-25').toISOString()));
    assert.deepEqual(pano.get(ist), { saglam: 10, hurda: 0 });

    // W14: yalnız geçmiş haftanın düzeltmesi var.
    await say(suren, 'hurda', -3, t('2030-04-03'));
    assert.deepEqual(await oran('2030-W14'), { hurda: -3, sayilan: -3, oran: null }, 'eksi yüzde gösterilmez');
  });

  // 2030-W05: Pazartesi 2030-01-28 ... Pazar 2030-02-03. Gecikme satırları 4319 tablosundan; okuyanın kaynak yetkisiyle süzülür (Risk 4318 n1).
  test('gecikenler: hafta sonunda açık olanlar, yalnız okuyanın kaynağından; gecikme günü yalnız geçen haftanın raporunda', async () => {
    const sahip = vt().sahip;
    const t = (gun: string, saat = 10) => new Date(tesisGunBasi(gun) + saat * 3_600_000);
    const gecikme = (kaynak: string, k: string, sonGun: string, acildi: Date, kokNeden: string | null = null, kapandi: Date | null = null) => sahip.sorgu(
      `INSERT INTO bildirim_gecikme (kaynak, kayit, no, baslik, son_gun, kok_neden, acildi, kapandi, kapanis_nedeni) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [kaynak, k, `ORN-${k}`, `ORN-İş ${k}`, sonGun, kokNeden, acildi, kapandi, kapandi === null ? null : 'is-bitti']);
    await gecikme('kalibrasyon.vade', 'k1', '2030-01-20', t('2030-01-29'), 'kalite');
    await sahip.sorgu(
      "INSERT INTO bildirim_kademe_takip (kaynak, kayit, no, baslik, yol, son_gun, kademe, gecikme_gun) VALUES ('kalibrasyon.vade', 'k1', 'ORN-k1', 'ORN-İş k1', '/kalibrasyon', '2030-01-20', 3, 4)");
    await gecikme('kalibrasyon.vade', 'k2', '2030-01-21', t('2030-01-30'), null, t('2030-02-01'));
    await gecikme('kalibrasyon.vade', 'k3', '2030-01-25', t('2030-02-02'));
    await gecikme('kalibrasyon.vade', 'k4', '2030-01-26', t('2030-02-04'));
    await gecikme('satin-alma.talep-onay', 's1', '2030-01-19', t('2030-01-29'));
    for (const kod of ['hr_kal', 'hr_bos']) {
      rol.set(kod, (await sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [kod, `Deneme ${kod}`]))!.id);
    }

    const kal = (await oku(await kisi('hr_kal', 'arkon.yonetici', 'kalibrasyon.oku'), '?hafta=2030-W05')).json<HaftalikRaporCevabi>();
    assert.deepEqual([kal.ozet.geciken, kal.ozet.nedensiz], [2, 1], 'kapanmış, sonraki hafta açılmış ve okunamayan kaynak sayılmaz');
    assert.deepEqual(kal.gecikenGruplari, [{ ad: 'Kalibrasyon', sayi: 2 }]);
    assert.deepEqual(kal.gecikenler.map((g) => [g.no, g.kaynakAdi, g.yol, g.gecikmeGun, g.neden]), [
      ['ORN-k1', 'Kalibrasyon vadesi', '/kalibrasyon', null, GECIKME_NEDENI_ADLARI.kalite],
      ['ORN-k3', 'Kalibrasyon vadesi', '/bildirim-merkezi/acik-takipler', null, null],
    ], 'takibi düşmüş satır Açık takipler\'e gider; geçen hafta olmayan raporda gecikme günü yok');

    const bos = (await oku(await kisi('hr_bos', 'arkon.yonetici'), '?hafta=2030-W05')).json<HaftalikRaporCevabi>();
    assert.deepEqual([bos.ozet.geciken, bos.ozet.nedensiz, bos.gecikenGruplari, bos.gecikenler], [0, 0, [], []], 'kaynağı okuyamayana sayı da satır da yok');

    const kalOkuyan = okuyan('kalibrasyon.oku');
    const gecen = await vt().vt.tx((db) => haftalikRapor(db, {}, t('2030-02-05'), kalOkuyan));
    assert.equal(gecen.hafta, '2030-W05');
    assert.deepEqual(gecen.gecikenler.map((g) => g.gecikmeGun), [4, null], 'geçen haftanın raporunda bugünkü gecikme günü takipten');
    const eski = await vt().vt.tx((db) => haftalikRapor(db, { hafta: '2030-W05' }, t('2030-02-12'), kalOkuyan));
    assert.deepEqual(eski.gecikenler.map((g) => g.gecikmeGun), [null, null], 'daha eski haftada bugünkü değer gösterilmez');
    const bildirim = await vt().vt.tx((db) => haftalikRapor(db, {}, t('2030-02-05')));
    assert.deepEqual([bildirim.ozet.geciken, bildirim.gecikenler], [null, []], 'okuyan yoksa (bildirim metni) gecikme bölümü boş');
  });
});
