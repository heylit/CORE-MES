import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import { type Ayrilan, hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5753: OP 20'de duran 9 parça reddedilir, iş 5 + 4 bölünür, bölünen işin n parçası yeniden kabul edilir (3'ü kırmızı 1'i serbest gibi). Sonra parçalar hatalı
// ayrılır: kesirli kiloda da ayrılan her parça bekler, kalan parçanın kalitesi değişmez. Bölünürken aşağı yuvarlanan lot birkaç gram eksik olabilir.
// Veriler uydurmadır (ORN-).
describe('5753: bölünmüş işin kesirli kilolu parçası hatalı ayrılır', { timeout: 280_000 }, () => {
  const t = hataliElleOrtami('stok_bolunmus_karma_kesir', { lotlu: true });
  interface Is { id: number; kol: number; ham: number; ist: number; ret: string }
  const kabulEt = async (x: Is, emir: number, adet: number, lotNo: string): Promise<void> => {
    const op = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [emir]))!.id;
    await t.tx((db) => yenidenSunulanLotuKabulEt(db, { istasyonId: x.ist, kisiId: t.yonetici(), uretimEmriId: emir, isEmriId: op, adet: String(adet), lotNo, redler: [x.ret] }));
  };
  const kur = async (birim: string, kabul: number): Promise<Is> => {
    t.kanalSec('ret');
    const x = await t.kur({ birAdet: birim, adet: 9, stok: (Math.ceil(Number(birim) * 9000 - 1e-6) / 1000).toFixed(3) });
    await t.basla(x.id);
    await t.sayimYaz(x.id, 8);
    await t.bitir(x.id);
    const a = (await t.o().sahip.tek<{ id: number; sira: number; surum: number; ist: number }>(
      `SELECT a.id, a.sira, e.surum, k.istasyon_id AS ist FROM uretim_emri e JOIN uretim_emirleri_is_emri a ON a.uretim_emri_id = e.id AND a.op_no = 20, stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
        WHERE e.id = $1 AND b.malzeme_id = $2 AND b.miktar > 0`, [x.id, x.ham]))!;
    const ret = `ORN-RET-${String(x.id)}`, ortak = { istasyonId: a.ist, kisiId: t.yonetici() };
    await t.tx((db) => istasyonLotKarari(db, { ...ortak, uretimEmriId: x.id, isEmriId: a.id, adet: '9', karar: 'ret', lotNo: ret, redler: [] }));
    const c = await t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/bol`, { adimSira: a.sira, adet: 4, surum: a.surum, birlesmeOpNo: 30 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const sonuc = { id: x.id, kol: c.govde.altEmirId, ham: x.ham, ist: a.ist, ret };
    if (kabul > 0) await kabulEt(sonuc, sonuc.kol, kabul, `ORN-K-${String(x.id)}`);
    t.uyarilar.splice(0);
    return sonuc;
  };
  const kalan = async (ham: number): Promise<Record<string, number>> => Object.fromEntries((await t.o().sahip.sorgu<{ k: string; m: number }>(
    'SELECT kalite_durumu AS k, round(sum(miktar) * 1000)::int AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1', [ham])).map((r) => [r.k, r.m]));
  const ayir = async (emir: number, adet: number): Promise<string> => {
    const c = await t.istek<{ uyari: string | null }>('operator', 'POST', `/uretim-emirleri/${String(emir)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return [c.govde.uyari ?? '', ...t.uyarilar.splice(0)].map((u) => u.replace(/Sağlam parçaların lotu[^;]*;[^.]*\./, '').trim()).filter((u) => u !== '').join(' ');
  };
  // Kalite başına beklenen adet; her ayırma kendi payını yuvarladığı için adedin kilosundan birkaç gram oynar.
  const denetle = (birim: string, son: Record<string, number>, beklenen: Record<string, number>): void => {
    for (const [k, adet] of Object.entries(beklenen)) assert.ok(Math.abs((son[k] ?? 0) - adet * Number(birim) * 1000) <= 3, `${k} ${String(adet)} olmalı: ${JSON.stringify(son)}`);
  };
  for (const birim of ['1.3333', '0.0143', '0.0175', '2.1234']) for (const n of [1, 3, 4]) {
    test(`${birim} kg, 4 parçanın ${String(n)}'i kabul: hepsi ayrılır`, async () => {
      const x = await kur(birim, n);
      await t.hataliylaKolsuz(x.kol, 4);
      await t.hataliylaKolsuz(x.id, 5);
      const son = await kalan(x.ham);
      denetle(birim, son, { karar_bekliyor: 9 });
      assert.deepEqual([son['serbest'], son['red']], [undefined, undefined], JSON.stringify(son));
    });
    for (const bol of [[3], [1, 2]]) test(`${birim} kg, 4 parçanın ${String(n)}'i kabul: ${bol.join(' + ')} ayrılır, öteki işten 4`, async () => {
      const x = await kur(birim, n);
      for (const e of [x.kol, x.id]) await t.basla(e);
      const uyari: string[] = [];
      for (const m of bol) uyari.push(await ayir(x.kol, m));
      uyari.push(await ayir(x.id, 4));
      assert.deepEqual(uyari.filter((u) => u !== ''), []);
      denetle(birim, await kalan(x.ham), { karar_bekliyor: 7, red: 1, serbest: 1 });
    });
  }
  // Dört parçanın payı 5,334; ilk parça sayılmıştır.
  for (const [gram, bekleyen] of [[3, 5331], [4, 0]] as const) test(`kırmızıdan ${String(gram)} gram fire düşülmüş: ${bekleyen > 0 ? 'eksik yuvarlama sınırındadır, kalan ayrılır' : 'eksik gerçektir, pay ayrılmaz ve söylenir'}`, async () => {
    const x = await kur('1.3333', 4);
    const s = (await t.o().sahip.tek<{ p: number; k: number; h: number }>("SELECT parti_id::int AS p, konum_id::int AS k, statu_id::int AS h FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [x.ham]))!;
    const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ham, konumId: s.k, partiId: s.p, statuId: s.h, kaliteDurumu: 'red', miktar: (gram / 1000).toFixed(3), cikisNedeni: 'fire', aciklama: 'ORN', uretimEmriId: x.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.basla(x.id);
    const once = await kalan(x.ham), uyari = await ayir(x.id, 4), son = await kalan(x.ham);
    assert.equal(son['karar_bekliyor'] ?? 0, bekleyen, JSON.stringify(son));
    assert.deepEqual([son['serbest'], (son['red'] ?? 0) + bekleyen], [once['serbest'], once['red']]);
    assert.equal(uyari.includes('stoksuz doğdu'), bekleyen === 0, uyari);
  });
  // 5770: art arda ayırma, karar ve kabul lotta birkaç gram artık bırakır; artık ne ayrı bir lot diye sorulur ne de sıradaki parçanın payını eksik bırakır.
  // a üst iş (5 parça), b bölünen (4). aH3 üç parça ayrılır, k/s/h/r/w son ayrılanın kararı, aK2 iki parça yeniden kabul, aB başlar.
  // Beklenen: serbest, karar bekleyen, kırmızı, şartlı; 5 kg'da artık yoktur, sonuç aynıdır.
  const KARARLAR = { k: 'kabul', s: 'sartli_kabul', h: 'hurda', r: 'red', w: 'rework' } as const;
  const DIZILER: readonly (readonly [number, string, readonly number[]])[] = [
    [2, 'aK2 aH3 k bH2 aH1', [6, 3, 0, 0]],
    [2, 'bH3 h aH3 k bH1 h aH1 w aH1', [4, 1, 0, 0]],
    [4, 'aB aH2 aH1 aK3 bH1', [4, 4, 1, 0]],
    [4, 'aB bH1 w bH1 h bH2 h aH1 h aH1', [1, 1, 3, 0]],
    [2, 'aK2 aH3 r bH3 s bK1 bH1', [2, 1, 3, 3]],
    [4, 'aB bB aH3 w aK2 aH1', [7, 1, 1, 0]],
    [0, 'aH2 w aK1 aK3 aK1 bH3 w bH1 r', [8, 0, 1, 0]],
    [0, 'aH2 k aK1 aH3 r bK2 bK1 bH1 s', [5, 0, 3, 1]],
    [1, 'aH3 r bH4 h aH2', [0, 2, 3, 0]],
  ];
  for (const birim of ['5', '1.3333', '0.0143']) for (const [n, dizi, beklenen] of DIZILER) test(`${birim} kg, 4 parçanın ${String(n)}'i kabul, sonra ${dizi}`, async () => {
    const x = await kur(birim, n), uyari: string[] = [], baslayan = new Set<number>();
    let son: Ayrilan | null = null;
    for (const [i, olay] of dizi.split(' ').entries()) {
      const e = olay.startsWith('a') ? x.id : x.kol, adet = Number(olay.slice(2));
      if (olay in KARARLAR) await t.karar(son!, KARARLAR[olay as keyof typeof KARARLAR]);
      else if (olay[1] === 'K') await kabulEt(x, e, adet, `ORN-K${String(i)}-${String(x.id)}`);
      else {
        if (olay[1] === 'B') await t.basla(e);
        else son = await (baslayan.has(e) ? t.hatali(e, adet) : t.hataliylaKolsuz(e, adet));
        baslayan.add(e);
      }
      uyari.push(...t.uyarilar.splice(0).filter((u) => /eksik|yetmiyor|boşta|stoksuz|birden çok/.test(u)));
    }
    const kalanlar = await kalan(x.ham);
    assert.deepEqual([['serbest', 'karar_bekliyor', 'red', 'sartli'].map((k) => Math.round((kalanlar[k] ?? 0) / (Number(birim) * 1000))), uyari], [beklenen, []], JSON.stringify(kalanlar));
  });
});
