import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { HaftalikRaporCevabi } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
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

  test('hafta verilmezse geçen hafta; sonraki hafta geçen haftadan ileri gitmez (an dışarıdan)', async () => {
    const an = new Date(tesisGunBasi('2026-12-09') + 10 * 3_600_000);
    const g = await vt().vt.tx((db) => haftalikRapor(db, {}, an));
    assert.deepEqual([g.hafta, g.sonraki], ['2026-W49', null]);
    const h = await vt().vt.tx((db) => haftalikRapor(db, { hafta: '2026-W48' }, an));
    assert.equal(h.sonraki, '2026-W49');
  });

  // 2030-W02: Pazartesi 2030-01-07 ... Pazar 2030-01-13 (tesis saati). Gelecek hafta 2030-01-14 ... 2030-01-20.
  test('sayım: tamamlanan, zamanında, termini yok, sağlam ve hurda; hafta sınırı tesis saatiyle; iptal, açık ve deneme emri yok', async () => {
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
    const hurda = (emirId: number, adet: number) => sahip.sorgu(
      "INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme) VALUES ($1, $2, $3, 'hurda', $4, $5, $6)",
      [emirId, yoneticiId, ist, adet, neden, adet < 0]);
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
    const ana = await emir({ no: 'HR-7', teslim: '2030-01-12', bitis: t('2030-01-12', 9), saglam: 20, ustKayit: true, adet: 0 });
    const parti = await emir({ no: 'HR-7/1', teslim: '2030-01-12', bitis: t('2030-01-11', 9), saglam: 20, ust: ana });
    await hurda(parti, 3);
    await adim(parti, 1, t('2030-01-11', 9));
    // Partinin partisi (yeniden bölünmüş): hurdası da kök emre (Risk D2 n1).
    await hurda(await emir({ no: 'HR-7/1/1', teslim: '2030-01-12', bitis: t('2030-01-11', 10), saglam: 5, ust: parti }), 1);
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

    const r = await vt().vt.tx((db) => haftalikRapor(db, { hafta: '2030-W02' }, t('2030-01-20', 9)));
    assert.deepEqual(r.tamamlananlar.map((e) => [e.emirNo, e.bitis, e.sapma]), [
      ['HR-2', '2030-01-09', 1], ['HR-1', '2030-01-09', 0], ['HR-7', '2030-01-12', 0], ['HR-3', '2030-01-13', null],
    ], 'partisi ayrı sayılmaz; Pazar 23:30 bu hafta, Pazartesi 00:30 sonraki hafta; termin+1 01:00 geç');
    assert.deepEqual(r.tamamlananlar.map((e) => [e.saglam, e.hurda]), [[5, 0], [9, 1], [20, 4], [7, 0]], 'partinin ve partisinin partisinin hurdası kök emre');
    assert.deepEqual(r.ozet, { tamamlanan: 4, zamaninda: 2 / 3, terminiYok: 1, saglam: 41, hurda: 5, bitenAdim: 5, geciken: null, nedensiz: null });
    assert.deepEqual(r.istasyonlar, [{ ad: 'ORN-Torna 1', adim: 4 }, { ad: 'İstasyonsuz adım', adim: 1 }]);
    assert.deepEqual(r.gelecek.map((e) => [e.emirNo, e.termin, e.kalanAdim, e.planBitis, e.risk]), [['HR-9', '2030-01-15', 3, null, false]]);
  });
});
