import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami, type Karar } from './fason-ilk-adim-ortak.test.ts';

// 5464 kural 7k: ilk iki operasyonu fason iş. Malzeme firmadan firmaya aktarımda ya da doğrudan sevkte de sorulur, hurda dahil; sonraki firmaya
// ilk operasyonun parçası geçer.
describe('ilk operasyonu fason iş: firmadan firmaya', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_aktarim');
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  const ikiFason = async ({ elle, ...g }: NonNullable<Parameters<typeof t.isKur>[0]> & { elle?: string }): Promise<{ x: Is; x2: Is }> => {
    await t.karantinaAc();
    const sonFason = await t.fasonFirmasi();
    const x = await t.isKur({ ...g, fasonOp: 10, sonFason });
    if (elle !== undefined) await t.verildi(x.k, elle);
    await t.o().sahip.sorgu(
      'UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 5 WHERE uretim_emri_id = $1 AND op_no = 20', [x.k.id, sonFason]);
    return { x, x2: { ...x, firma: sonFason, isEmriId: await t.adimi(x.k.id, 20) } };
  };
  const kaynakta = { kontrol: 'eski', fasonEk: { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 } } as const;
  const aktar = async (x: Is, saglamAdet: number, hurdaAdet: number, karar?: Karar): Promise<string[]> => {
    const g = { isEmriId: x.isEmriId, saglamAdet, hurdaAdet };
    type C = { mesaj?: string; uyarilar?: string[]; ayrinti?: { fasonMalzemesi: { malzemeler: Parameters<typeof t.cevapla>[0] }[] } };
    let c = await t.istek<C>('yonetici', 'POST', '/stok/fason-aktarimi', g);
    if (karar !== undefined) {
      assert.equal(c.durum, 409, JSON.stringify(c.govde));
      c = await t.istek<C>('yonetici', 'POST', '/stok/fason-aktarimi', { ...g, malzemeler: t.cevapla(c.govde.ayrinti!.fasonMalzemesi[0]!.malzemeler, karar) });
    }
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.uyarilar ?? [];
  };
  // Muayene onaylanınca parça ikinci firmaya gönderilmiş sayılır ve dönüşü girer.
  const ikinciDonus = async (x: Is, x2: Is, adet: number, red: number): Promise<void> => {
    await t.muayeneOnayla(x, adet, red);
    await t.gidis(x2, adet);
    await t.don(x2, adet);
  };
  const firmada = async (x: Is) => (await t.stokOzeti(x)).filter((s) => s[0] === `YLD-${String(x.firma)}`);

  test('aktarım 8 sağlam 1 hurda: 45 kg sorulur ve bir kez düşer, ikinci firmanın dönüşü girer', async () => {
    const { x, x2 } = await ikiFason({ ...kaynakta, stok: '100' });
    await t.gidis(x, 9);
    assert.deepEqual(await aktar(x, 8, 1, 'dussun'), []);
    assert.deepEqual((await firmada(x2)).map((s) => s.slice(1)), [[10, 'serbest', 40]]);
    assert.deepEqual(await firmada(x), []);
    assert.equal(await t.toplam(x.k.ham), 95);
    await ikinciDonus(x, x2, 8, 1);
    assert.equal(await t.toplam(x.k.ham), 95);
    assert.equal(await t.dusulmemis(x), 0);
  });
  test('5459: aktarım başka müşterinin malını işe geçirirse söylenir; işin müşterisininkinde söylenmez', async () => {
    const { sahip } = t.o();
    for (const kimin of ['başka', 'kendi'] as const) {
      const { x } = await ikiFason({ ...kaynakta, stok: '100' });
      const firma = async (ad: string): Promise<number> => (await sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN ${ad} ${kimin}`, t.yonetici()]))!.id;
      const [a, b] = [await firma('Müşteri A'), await firma('Müşteri B')];
      const p = (await sahip.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.FA${String(x.k.id)}`, kimin === 'başka' ? b : a, t.yonetici()]))!.id;
      await sahip.sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = $1', [x.k.id, p]);
      await t.gidis(x, 9);
      // Kart, malzeme firmadayken müşterinin olur: gönderim o malı reddederdi.
      await sahip.sorgu(`UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || '{"tedarik": ["Müşteri malzemesi"]}'::jsonb) WHERE no = $1`, [x.k.ham, a]);
      const uyarilar = (await aktar(x, 9, 0, 'dussun')).filter((u) => /müşterinin/.test(u));
      assert.equal(uyarilar.length, kimin === 'başka' ? 1 : 0, uyarilar.join(' | '));
      if (kimin === 'başka') assert.ok(!uyarilar[0]!.includes('ORN Müşteri'));
    }
  });
  test('aktarımda "zaten düşüldü": stok değişmez, "düşülmedi" denmez', async () => {
    const { x, x2 } = await ikiFason({ ...kaynakta, stok: '100' });
    await t.gidis(x, 9);
    assert.deepEqual(await aktar(x, 9, 0, 'dusuldu'), []);
    assert.equal(await t.dusulmemis(x), 45);
    assert.deepEqual((await firmada(x2)).map((s) => s.slice(1)), [[10, 'serbest', 45]]);
    await ikinciDonus(x, x2, 9, 0);
  });
  test('elle verilmiş malzemeyle aktarım sormaz; küsuratlı birimde iki aktarımda artık kalmaz', async () => {
    const { x, x2 } = await ikiFason({ ...kaynakta, birAdet: '0.333', stok: '2.997', elle: '2.997' });
    await t.gidis(x, 9);
    for (const n of [4, 5]) await aktar(x, n, 0);
    assert.deepEqual(await firmada(x), []);
    assert.deepEqual((await firmada(x2)).map((s) => s.slice(1)), [[10, 'serbest', 2.997]]);
  });
  test('doğrudan sevk: malzeme sorulur, parça ikinci firmaya geçer', async () => {
    const { x, x2 } = await ikiFason({ stok: '45' });
    await t.gidis(x, 9);
    const ek = { fasonIsi: { isEmriId: x.isEmriId, dogrudanSevk: true } };
    const c = await t.donus(x, 9, ek) as Awaited<ReturnType<typeof t.donusDene>>;
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    const malzemeler = t.cevapla(c.govde.ayrinti!.fasonMalzemesi![0]!.malzemeler, 'dussun');
    const d = await t.donus(x, 9, { fasonIsi: { ...ek.fasonIsi, malzemeler } });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual((await firmada(x2)).map((s) => s.slice(1)), [[10, 'serbest', 45]]);
    await t.don(x2, 9);
    await t.tamamla(x); await t.tamamla(x2);
    assert.equal(await t.toplam(x.k.ham), 45);
  });
});
