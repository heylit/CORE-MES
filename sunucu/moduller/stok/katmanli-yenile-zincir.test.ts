import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KomutCevabi, RevizyonAyrintisi } from '#paylasilan/sozlesme/rota.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5693 kabul 9 ve 10: rotası uygulanan çok katmanlı emir başlatılır, sayılır, biter; malzeme yeni revizyona göre düşer. Lot akışı açık (canlıdaki gibi) ve kapalı.
for (const lotlu of [true, false]) describe(`rotası yenilenen çok katmanlı emir, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = ellePayiOrtami(`stok_kat_yenile_${lotlu ? 'a' : 'k'}`, { lotlu });
  const sahip = () => t.o().sahip;
  let n = 0;
  const kart = async (tur: string): Promise<number> => (await sahip().tek<{ no: number }>(
    `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, $2, 'EP-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`, [`ky-${String(++n)}`, tur, 7000 + n, JSON.stringify({ id: `ky-${String(n)}`, com: { ad: `ORN ${String(n)}`, birim: 'adet' } }), t.yonetici()]))!.no;
  const tamam = async <C>(kisi: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<C> => {
    const c = await t.istek<C>(kisi, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde;
  };
  type Girdi = readonly (readonly [number, number])[];
  const rota = async (urun: number, makine: number, adimlar: readonly { ad: string; girdi?: Girdi }[], eski?: number): Promise<number> => {
    const { id } = await tamam<KomutCevabi>('planlama', 'POST', `/rota/urunler/${String(urun)}/taslak-ac`, { kaynak: eski === undefined ? { tur: 'bos' } : { tur: 'revizyon', revizyonId: eski } });
    const a = await tamam<RevizyonAyrintisi>('planlama', 'GET', `/rota/revizyonlar/${String(id)}`);
    const tip = (await sahip().tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'EP-T'"))!.id;
    const k = await tamam<KomutCevabi>('planlama', 'POST', `/rota/revizyonlar/${String(id)}/kaydet`, { surum: a.revizyon.surum, aciklama: null, adimlar: adimlar.map((x) => ({
      opNo: a.adimlar.find((y) => y.ad === x.ad)?.opNo ?? null, operasyonTipiId: tip, ad: x.ad, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 10, birimSureDk: 1, bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0,
      makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true, adaylar: [], bilesenler: (x.girdi ?? []).map(([malzemeId, miktar]) => ({ malzemeId, miktar, fireYuzde: 0 })), yanUrunler: [],
    })) });
    const g = await tamam<KomutCevabi>('planlama', 'POST', `/rota/revizyonlar/${String(id)}/onaya-gonder`, { surum: k.surum });
    await tamam('yonetici', 'POST', `/rota/revizyonlar/${String(id)}/onayla`, { surum: g.surum, yururlugeAl: true });
    return id;
  };

  test('bütün adımlar sayılır; hammadde yeni miktarla düşer, alt parça montajda biter, eksi yok; bölme ve birleştirme hâlâ kapalı', async () => {
    await t.kur({ stok: '0' }); // istasyon ve konum açar
    const ist = t.istasyon(), [h1, h2, alt, urun] = [await kart('hammadde'), await kart('hammadde'), await kart('yarimamul'), await kart('mamul')];
    const makine = (await sahip().tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('KY1', 'Tezgah', $1) RETURNING id", [ist]))!.id;
    const altRev = await rota(alt, makine, [{ ad: 'Alt 10', girdi: [[h1, 1]] }, { ad: 'Alt 20' }]);
    const rev = await rota(urun, makine, [{ ad: 'Montaj', girdi: [[alt, 2], [h2, 1]] }, { ad: 'Son' }]);
    const projeId = (await sahip().tek<{ id: number }>("SELECT id FROM projeler_proje WHERE kod = 'EP.PROJE'"))!.id;
    const { uretimEmriId: e } = await tamam<{ uretimEmriId: number }>('planlama', 'POST', `/rota/revizyonlar/${String(rev)}/emre-kopyala`, { projeId, adet: 5, teslim: null, cokKatmanli: true });
    await rota(alt, makine, [{ ad: 'Alt 10', girdi: [[h1, 2]] }, { ad: 'Yeni' }, { ad: 'Alt 20' }], altRev);
    const { degisenler } = await tamam<{ degisenler: string[] }>('planlama', 'POST', `/rota/emirler/${String(e)}/yururlukteki-rotayi-uygula`, {});
    assert.ok(degisenler.length > 0);

    const bol = await t.istek<{ mesaj: string }>('planlama', 'POST', `/adimli-emirler/${String(e)}/bol`, { adimSira: 1, adet: 2, birlesmeOpNo: 20, surum: (await sahip().tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [e]))!.s });
    assert.deepEqual([bol.durum, bol.govde.mesaj], [409, 'Çok katmanlı emir bölünmez ve birleştirilmez.']);

    for (const [m, q] of [[h1, 20], [h2, 5]] as const) {
      if (lotlu) await t.lotluVer(e, m, String(q));
      else await sahip().sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) SELECT $1, id, 'serbest', $2, now() FROM stok_konum WHERE istasyon_id = $3", [m, q, ist]);
    }
    const adimlar = await sahip().sorgu<{ op: number; ad: string; carpan: number }>("SELECT op_no AS op, ad, birim_carpani::float8 AS carpan FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira", [e]);
    assert.deepEqual(adimlar.map((x) => [x.ad, x.carpan]), [['Alt 10', 2], ['Yeni', 2], ['Alt 20', 2], ['Montaj', 1], ['Son', 1]]);
    for (const x of adimlar) await t.say(e, 5 * x.carpan, 0, x.op);
    const kalan = async (m: number) => (await sahip().tek<{ m: number }>('SELECT coalesce(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1', [m]))!.m;
    assert.deepEqual([await kalan(h1), await kalan(h2), await kalan(alt), await kalan(urun)], [0, 0, 0, 5]);
    assert.equal((await sahip().tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE miktar < 0 AND malzeme_id = ANY($1::int[])', [[h1, h2, alt, urun]]))!.n, 0);
  });
});
