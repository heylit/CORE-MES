import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { acikEmirKimlikleri } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';
import { emirMalzemeAdimlari } from './servis/emir-isleri.ts';
import { kartKalanlari } from './servis/kart-payi.ts';
import * as sorgular from './sorgular.ts';

// 5028 D2: depo işlerinde ve refakat kartında "verilecek kalan", istasyondan çekilmiş malzemeyi yeniden istemez; gerçek eksiği gizlemez.
// 9 adet x 5 kg. K numaraları kabul maddeleri, T numaraları bakışın test satırlarıdır. Veriler uydurmadır.
describe('5028 depo işinde ve kartta verilen (gerçek PostgreSQL)', () => {
  const t = ellePayiOrtami('depo_isi_verilen');
  const { kur, say, basla, sayimYaz, bitir, dagit, kolAyir, verildi, istek, o, tx, yonetici } = t;
  let sayac = 0;
  const lotlar = new Map<number, number>();
  const lotu = async (ham: number): Promise<number> => {
    const id = lotlar.get(ham) ?? (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3) RETURNING id', [ham, yonetici(), `ORN-DIV-${String(ham)}`]))!.id;
    lotlar.set(ham, id);
    return id;
  };
  const kartAc = async (k: Dizi, id: number): Promise<void> => {
    await o().sahip.sorgu('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id) VALUES ($1, 1, $2, $3, $4)', [id, k.ham, await lotu(k.ham), yonetici()]);
  };
  // Depodan istasyona, emrin kartıyla teslim alınmış malzeme.
  const teslimEt = async (k: Dizi, id: number, miktar: string): Promise<void> => {
    sayac += 1;
    const yer = async (tur: string): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE tur = $1 ORDER BY id LIMIT 1', [tur]))!.id;
    const hareket = (await o().sahip.tek<{ id: number }>('SELECT max(id) AS id FROM stok_hareketi'))!.id;
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, uretim_emri_id, gonderen_kisi_id, durum, alinan, hareket_id, kapatan_kisi_id, kapanis)
       VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8, 'teslim', $3, $9, $8, now())`,
      [`TS-DIV-${String(sayac)}`, k.ham, miktar, await lotu(k.ham), await yer('kabul'), await yer('istasyon'), id, yonetici(), hareket]);
  };
  // Emir başına [ihtiyaç, ekrandaki verilen, depodan verilecek kalan, kartın kalanı]. Malzeme istemeyen ya da üretmeyen iş: null.
  type Olcu = [number, number, number, number] | null;
  const olc = async (k: Dizi, idler: readonly number[]): Promise<Olcu[]> => {
    const adimlar = await tx(async (db) => emirMalzemeAdimlari(db, (await Promise.all(idler.map((id) => acikEmirKimlikleri(db, id)))).flat()));
    const kartlar = await tx((db) => sorgular.emirlerinRefakatPartileri(db, idler));
    const kalanlar = await tx((db) => kartKalanlari(db, kartlar));
    return idler.map((id) => {
      const m = adimlar.find((a) => a.girdi.emirId === id)?.girdi.malzemeler.find((x) => x.malzemeId === k.ham);
      if (m === undefined) return null;
      const kart = kalanlar.get(kartlar.find((r) => r.uretimEmriId === id)?.id ?? 0)?.kalan;
      const kalan = m.ihtiyac > m.verilen ? m.ihtiyac - m.verilen : 0n;
      return [Number(m.ihtiyac), Number(m.verilen - (m.kapanan ?? 0n)), Number(kalan), Number(kart ?? -1000n)].map((x) => x / 1000) as Olcu;
    });
  };
  const yarim = async (id: number): Promise<void> => { await basla(id); await sayimYaz(id, 3); };
  const kartli = async (g: Parameters<typeof kur>[0] = {}): Promise<Dizi> => { const k = await kur(g); await kartAc(k, k.id); return k; };
  const bol = async (k: Dizi, adetler: number[]): Promise<number[]> => { const p = await dagit(k.id, adetler); for (const id of p) await kartAc(k, id); return p; };

  test('K13 (T16): istasyondan çekilen verilmiştir; ilk adım bitince depo yeniden vermez', async () => {
    const k = await kartli();
    assert.deepEqual(await olc(k, [k.id]), [[45, 0, 45, 45]], 'başlamadı');
    await yarim(k.id);
    assert.deepEqual(await olc(k, [k.id]), [[45, 20, 25, 25]], '4/9');
    const e = await kartli();
    await say(e.id, 9);
    assert.deepEqual(await olc(e, [e.id]), [[45, 45, 0, 0]], '9/9');
    const c = await istek('yonetici', 'POST', `/stok/uretim-emirleri/${String(e.id)}/malzeme-hazirla`, { kaynakKimligi: 'div-1' });
    assert.equal(c.durum, 409, 'Malzeme hazırla yeni istek açmaz');
    const kol = await kolAyir(e.id, 2, 3);
    assert.deepEqual(await olc(e, [e.id, kol]), [[45, 45, 0, 0], null], 'ikinci adımdan ayrılan kol ham malzeme istemez');
  });

  test('K14 (T16): teslim edilen ile çekilen toplanmaz', async () => {
    const k = await kartli();
    await teslimEt(k, k.id, '45');
    await yarim(k.id);
    assert.deepEqual(await olc(k, [k.id]), [[45, 45, 0, 0]]);
  });

  test('T16 (Risk 3): ana işe teslim edilen partilere bir kez dağıtılır; partinin çektiği payından düşülür', async () => {
    for (const [miktar, ikinci] of [['45', [15, 15, 0, 0]], ['30', [15, 0, 15, 15]]] as const) {
      const k = await kartli();
      await teslimEt(k, k.id, miktar);
      const [a, b] = await bol(k, [6, 3]) as [number, number];
      const once = await olc(k, [a, b]);
      assert.deepEqual(once.map((x) => x?.slice(0, 3)), [[30, 30, 0], ikinci.slice(0, 3)], `${miktar} teslim`);
      await yarim(a);
      const sonra = await olc(k, [a, b]);
      assert.deepEqual(sonra.map((x) => x?.slice(0, 3)), [[30, 30, 0], ikinci.slice(0, 3)], `${miktar} teslim, 6'lık parti 4 saydı`);
      // Kart, ağacın kalanını aşmaz: 45 verildiyse iki kartta da kalan yoktur.
      for (const l of [once, sonra]) assert.ok(l.every((x) => x![3] <= 45 - Number(miktar)), JSON.stringify(l));
    }
  });

  test('5689: mamul türündeki alt parçada da çekilen ve teslim edilen verilmiştir, partilere bir kez dağıtılır', async () => {
    const mamul = () => kartli({ hamTuru: 'mamul' });
    const c = await mamul();
    await yarim(c.id);
    assert.deepEqual((await olc(c, [c.id]))[0]?.slice(0, 3), [45, 20, 25], 'istasyondan çekilen');
    const v = await mamul();
    await verildi(v, '10');
    assert.deepEqual((await olc(v, [v.id]))[0]?.slice(0, 3), [45, 10, 35], 'elle verilen');
    const k = await mamul();
    await teslimEt(k, k.id, '30');
    assert.deepEqual((await olc(k, await bol(k, [6, 3]))).map((x) => x?.slice(0, 3)), [[30, 30, 0], [15, 0, 15]], 'bölünen');
  });

  test('K15 (T16): gerçek eksik gizlenmez; ana işin bölünmeden önce kullandığı partilerin ihtiyacını karşılamaz', async () => {
    const k = await kartli();
    await yarim(k.id);
    const p = await bol(k, [2, 3]);
    assert.deepEqual(await olc(k, [k.id, ...p]), [[20, 20, 0, 0], [10, 0, 10, 10], [15, 0, 15, 15]], 'teslimsiz');
    const e = await kartli();
    await teslimEt(e, e.id, '30');
    await yarim(e.id);
    const q = await bol(e, [2, 3]);
    assert.deepEqual((await olc(e, [e.id, ...q])).map((x) => x!.slice(0, 3)), [[20, 20, 0], [10, 10, 0], [15, 0, 15]], '30 teslim, 20 kullanıldı: 10 kaldı');
    assert.deepEqual((await olc(e, q)).map((x) => x![3]), [10, 15], 'ana işin kullandığı 20 partilerin kart kalanını kapatmaz');
    const v = await kartli();
    await verildi(v, '10');
    assert.deepEqual(await olc(v, [v.id]), [[45, 10, 35, 35]], 'elle 10 verildi');
  });

  test('K15: ilk adımı bitmiş ana iş bütünüyle dağıtılınca kullandığı malzeme, partilerin sonraki adımda istediği aynı malzemeyi karşılamaz', async () => {
    const k = await kartli();
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 2 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [k.id, k.ham]);
    await teslimEt(k, k.id, '50');
    await say(k.id, 9);
    const p = await bol(k, [6, 3]);
    assert.deepEqual(await olc(k, p), [[12, 5, 7, 12], [6, 0, 6, 6]], '50 teslim, 45 kullanıldı: 5 kaldı');
  });

  test('T17 (Risk 4): kısa biten adımın eksiği istenmez ama verilen diye yazılmaz; bitiş geri alınınca döner', async () => {
    const k = await kartli();
    await basla(k.id);
    await sayimYaz(k.id, 6);
    await bitir(k.id);
    assert.deepEqual(await olc(k, [k.id]), [[45, 35, 0, 0]]);
    const l = await istek<UretimEmriIsleriCevabi>('yonetici', 'GET', '/stok/uretim-emri-isleri');
    assert.equal(l.durum, 200, JSON.stringify(l.govde));
    const kalem = l.govde.satirlar.find((x) => x.emirId === k.id)?.malzeme?.kalemler[0];
    assert.deepEqual([Number(kalem?.ihtiyac), Number(kalem?.verilen)], [45, 35], 'Üretim emri işleri');
    const op10 = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [k.id]))!.id;
    const g = await istek('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/is-emirleri/${String(op10)}/bitisi-geri-al`);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual(await olc(k, [k.id]), [[45, 35, 10, 10]], 'yeniden açıldı');
  });

  test('kısa biten adımın kapanan eksiği, aynı malzemeyi isteyen sonraki adımda düşülmez', async () => {
    const k = await kartli();
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 2 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [k.id, k.ham]);
    await basla(k.id);
    await sayimYaz(k.id, 6);
    await bitir(k.id);
    const adimlar = await tx(async (db) => emirMalzemeAdimlari(db, await acikEmirKimlikleri(db, k.id)));
    assert.deepEqual(adimlar.map((a) => { const m = a.girdi.malzemeler[0]!; return [a.girdi.opNo, Number(m.verilen) / 1000, Number(m.kapanan) / 1000]; }), [[10, 45, 10], [20, 0, 0]]);
  });

  test('ana işte açık istek varken partinin istasyondan çektiği, ana işte istenenden düşülmez', async () => {
    const k = await kartli();
    const c = await istek('yonetici', 'POST', `/stok/uretim-emirleri/${String(k.id)}/malzeme-hazirla`, { kaynakKimligi: 'div-2' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const p = await bol(k, [6, 3]);
    const ustte = async (): Promise<number[]> => {
      const adimlar = await tx(async (db) => emirMalzemeAdimlari(db, (await Promise.all(p.map((id) => acikEmirKimlikleri(db, id)))).flat()));
      return p.map((id) => Number(adimlar.find((a) => a.girdi.emirId === id)!.girdi.malzemeler[0]!.ustteIstenen) / 1000);
    };
    assert.deepEqual(await ustte(), [30, 15]);
    await yarim(p[0]!);
    assert.deepEqual(await ustte(), [30, 15]);
  });
});
