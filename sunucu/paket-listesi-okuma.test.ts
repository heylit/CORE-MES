import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { yaz as kaliteKaydiYaz } from './moduller/kalite-merkezi/sorgular.ts';
import { planTestOrtami } from './moduller/plan/plan-ortak.test.ts';

// 5193: paket listesi rota harflerini, çalışmanın sahibini ve muayene ayarıyla lotlarını bütün işler için bir kez okur; her paket yine kendi
// işinin değerini taşır. Beklenen değerler elle yazılmıştır.
describe('CNC paket listesi: toplu okunan alanlar kendi işinin (gerçek PostgreSQL)', () => {
  const o = planTestOrtami();
  interface Paket { id: string; rotaRev?: string; tmi: { isEmriId?: number; aql?: { n?: number; siddet?: string; durduruldu?: boolean }; smartesCalisma?: { basladi: boolean }; uretimKaynagi?: string } }
  const paketler = async (): Promise<Map<number, Paket>> => {
    const c = await o.tamam<{ belgeler: { kimlik: string; govde: Paket }[] }>(o.c.yonetici, 'GET', '/arkon/belgeler/pkgs');
    return new Map(c.belgeler.flatMap(({ govde }) => (govde.tmi?.isEmriId === undefined ? [] : [[govde.tmi.isEmriId, govde] as const])));
  };
  const satir = (sql: string, d: unknown[] = []) => o.ortamAl().sahip.sorgu<Record<string, unknown>>(sql, d);
  const adim = (ek = {}) => o.yeniAdim({ bilesenler: [], ...ek });
  let muayeneci = 0;
  before(() => { muayeneci = o.durum().yoneticiId; });

  test('rota harfi: kök adımda ürünün, alt parça adımında alt parçanın revizyonu; rotasız işte boş', async () => {
    const alt = await o.kartAc('yarimamul');
    await o.yururlugeAlinmisRota(alt, [o.yeniAdim()]);
    await o.yururlugeAlinmisRota(alt, [o.yeniAdim()]);
    const urun = await o.mamulAc();
    const rev = await o.yururlugeAlinmisRota(urun, [adim({ bilesenler: [{ malzemeId: alt, miktar: 1, fireYuzde: 0 }] })]);
    const k = await o.tamam<{ isEmriIdleri: number[] }>(o.c.planlama, 'POST', `/rota/revizyonlar/${String(rev)}/emre-kopyala`, { projeId: o.durum().denemeProjeId, adet: 5, teslim: null, cokKatmanli: true });
    const [rotasiz] = await o.isEmirleriAc([o.yeniAdim()]);
    await satir('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = NULL WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1)', [rotasiz]);
    const nolar = await satir('SELECT id, op_no AS n FROM uretim_emirleri_is_emri WHERE id = ANY($1::int[])', [k.isEmriIdleri]);
    const p = await paketler();
    assert.deepEqual(nolar.map((x) => [Number(x['n']) >= 1000 ? 'alt' : 'kök', p.get(Number(x['id']))?.rotaRev]).sort(), [['alt', 'B'], ['kök', 'A']]);
    assert.equal(p.get(rotasiz!)?.rotaRev, '');
  });

  test('çalışmanın sahibi: yalnız SmartES başlattığı ve bitişi geri alınan iş SmartES görünür', async () => {
    const { makineA, istasyonA } = o.durum();
    await satir("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('smartes.sayim-aktarimi', 'true', $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [muayeneci]);
    await satir("UPDATE makine SET uretim_kaynagi = 'ikisi', uretim_kaynagi_gecerlilik = now() WHERE id = $1", [makineA]);
    const is = async () => (await o.isEmirleriAc([o.yeniAdim()]))[0]!;
    const kayit = async (id: number, olay: 'baslat' | 'bitir', kaynak: string | null, dk: number) => Number((await satir(
      `INSERT INTO uretim_kaydi (emir_id, kisi_id, istasyon_id, olay, saglam_adet, zaman, is_emri_id, baslatan_kaynak)
       SELECT uretim_emri_id, $2, $3, $4::text, CASE WHEN $4::text = 'bitir' THEN 1 END, now() - make_interval(mins => $6), id, $5 FROM uretim_emirleri_is_emri WHERE id = $1 RETURNING id`,
      [id, muayeneci, istasyonA, olay, kaynak, dk]))[0]!['id']);
    const isler = { terminal: await is(), smartes: await is(), elle: await is(), baslamamis: await is(), bitmis: await is(), geriAlinmis: await is() };
    for (const ad of ['terminal', 'smartes', 'elle'] as const) await kayit(isler[ad], 'baslat', ad, 60);
    for (const ad of ['bitmis', 'geriAlinmis'] as const) await kayit(isler[ad], 'baslat', 'smartes', 60);
    await kayit(isler.bitmis, 'bitir', null, 30);
    const bitir = await kayit(isler.geriAlinmis, 'bitir', null, 30);
    await satir(
      'INSERT INTO uretim_emirleri_bitis_geri_alma (is_emri_id, bitir_kaydi_id, kisi_id, zaman, eski_bitis, eski_saglam_adet) VALUES ($1, $2, $3, now(), now(), 1)', [isler.geriAlinmis, bitir, muayeneci]);
    const p = await paketler();
    assert.deepEqual(Object.fromEntries(Object.entries(isler).map(([ad, id]) => [ad, p.get(id)?.tmi.smartesCalisma?.basladi ?? false])),
      { terminal: false, smartes: true, elle: false, baslamamis: false, bitmis: false, geriAlinmis: true });
    assert.deepEqual([p.get(isler.smartes)?.tmi.uretimKaynagi, p.get(isler.terminal)?.tmi.uretimKaynagi], ['smartes', undefined]);
  });

  test('muayene planı: aynı listede her parça kendi sıkılığını ve adedini alır; kayıtlı paket aynı planı taşır', async () => {
    const urunler: Record<string, { no: number; revizyon: number }> = {};
    for (const ad of ['normal', 'siki', 'durmus']) {
      const no = await o.mamulAc();
      urunler[ad] = { no, revizyon: await o.yururlugeAlinmisRota(no, [o.yeniAdim(), adim({ operasyonTipiId: o.tip('BM') })]) };
    }
    const kaliteIsi = async (ad: string, adet: number) => (await o.tamam<{ isEmriIdleri: number[] }>(
      o.c.planlama, 'POST', `/rota/revizyonlar/${String(urunler[ad]!.revizyon)}/emre-kopyala`, { projeId: o.durum().denemeProjeId, adet, teslim: null })).isEmriIdleri[1]!;
    const isler = { normal: await kaliteIsi('normal', 500), normalKucuk: await kaliteIsi('normal', 80), siki: await kaliteIsi('siki', 500), durmus: await kaliteIsi('durmus', 500) };
    for (const [ad, ret] of [['siki', 2], ['durmus', 7]] as const) {
      const parca = String((await satir('SELECT parca_no AS p FROM uretim_emri WHERE malzeme_no = $1 LIMIT 1', [urunler[ad]!.no]))[0]!['p']);
      for (let i = 1; i <= ret; i += 1) {
        await o.vt().tx((db) => kaliteKaydiYaz(db, 'lot', `orn-${ad}-${String(i)}`, { anahtar: `${parca}|IC`, no: `ORN-${String(i)}`, tarih: '2026-01-01', karar: 'Ret' }, muayeneci));
      }
    }
    const planlar = async () => {
      const p = await paketler();
      return Object.fromEntries(Object.entries(isler).map(([ad, id]) => { const a = p.get(id)?.tmi.aql; return [ad, a?.durduruldu === true ? 'durduruldu' : [a?.siddet, a?.n]]; }));
    };
    // Seviye II, majör 1,0, minör 2,5: 500 parça H harfi (50), sıkıda majör J'ye iner (80); 80 parça E harfi, minör F'ye iner (20).
    const beklenen = { normal: ['Normal', 50], normalKucuk: ['Normal', 20], siki: ['Sıkılaştırılmış', 80], durmus: 'durduruldu' };
    assert.deepEqual(await planlar(), beklenen);
    const kimlik = `tmi-ie-${String(isler.siki)}`;
    await satir('INSERT INTO arkon_belge (depo, kimlik, govde, surum, degistiren_id) VALUES ($1, $2, $3::jsonb, 1, $4)', ['pkgs', kimlik, JSON.stringify({ id: kimlik, tmi: { isEmriId: isler.siki } }), muayeneci]);
    assert.deepEqual(await planlar(), beklenen, 'biri kayıtlı, ötekiler taslak');
  });
});
