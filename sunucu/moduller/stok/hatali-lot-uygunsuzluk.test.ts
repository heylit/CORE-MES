import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KmKarantinaPartileriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { hataliLotOrtami, type Karar, type Lot } from './hatali-lot-ortak.test.ts';

// 5398 U23, U42-U44: 10 parçanın 1'i hatalı ayrılır, lotu ya da işi uygunsuzluktadır. Sıra ne olursa olsun son hâl uygunsuzluksuz işinkidir.
describe('hatalı lot ile uygunsuzluk birlikte', () => {
  const { basla, defterTutar, hatali, istek, karar, kur, o, stok, tamam } = hataliLotOrtami('stok_hatali_uygunsuzluk');
  let sira = 0;
  const ac = async (alanlar: { lot: string; emir: string }): Promise<{ kimlik: string; govde: Record<string, unknown>; surum: number }> => {
    const kimlik = `ORN-HU-${sira += 1}`, govde = { no: kimlik, durum: 'Açık', ...alanlar };
    const { surum } = await tamam(istek<{ surum: number }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: null }));
    return { kimlik, govde, surum };
  };
  // Sorulan lotların hepsi bırakılır; dönen: sorulan adetler.
  const kapat = async ({ kimlik, govde, surum }: Awaited<ReturnType<typeof ac>>): Promise<{ sorulan: Record<string, string>; uyari: string }> => {
    const { partiler } = await tamam(istek<KmKarantinaPartileriCevabi>('yonetici', 'GET', `/kalite-merkezi/ncr/${kimlik}/karantina-partileri`));
    const { uyari } = await tamam(istek<{ uyari?: string }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, {
      govde: { ...govde, durum: 'Kapalı', mrb: 'Olduğu gibi kullan (müşteri onaylı)', mrbGerekce: 'ORN-HU' }, surum, serbestMiktarlar: partiler.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })),
    }));
    return { sorulan: Object.fromEntries(partiler.map((p) => [p.lotNo, p.redMiktar])), uyari: uyari ?? '' };
  };
  const SON: Record<Karar, string> = {
    kabul: 'A/hm1/-/serbest=9 A/hm1/10/serbest=1', sartli_kabul: 'A/hm1/-/serbest=9 A/hm1/10/sartli=1', hurda: 'A/hm1/-/serbest=9', rework: 'A/hm1/-/serbest=10', red: 'A/hm1/-/red=1 A/hm1/-/serbest=9',
  };
  type Adim = 'lotla aç' | 'emirle aç' | 'hatalı' | 'karar' | 'kapat';
  // Hatalı lotu ayrılmadan açılan uygunsuzluk kapanınca, karardan önceyse hatalı parçayı sormaz: dönen parça kırmızıdır, yeni uygunsuzlukla çıkar.
  // Lotun ilk numarasıyla ya da işle açılan kayıt ayrılmış lotu da kapsar; kararla dönen parça ona katılır (5504).
  const donenle = (k: Karar): number => (k === 'hurda' || k === 'red' ? 9 : 10);
  const SIRALAR: { adimlar: Adim[]; sorulan: (k: Karar) => number; sonradan?: boolean }[] = [
    { adimlar: ['lotla aç', 'hatalı', 'karar', 'kapat'], sorulan: donenle },
    { adimlar: ['lotla aç', 'hatalı', 'kapat', 'karar'], sorulan: () => 9, sonradan: true },
    { adimlar: ['hatalı', 'lotla aç', 'karar', 'kapat'], sorulan: donenle },
    { adimlar: ['hatalı', 'emirle aç', 'karar', 'kapat'], sorulan: donenle },
    { adimlar: ['hatalı', 'emirle aç', 'kapat', 'karar'], sorulan: () => 9 },
  ];
  for (const { adimlar, sorulan, sonradan } of SIRALAR) {
    for (const k of Object.keys(SON) as Karar[]) test(`${adimlar.join(', ')}: ${k}`, async () => {
      const x = await kur({ adet: 10, statulu: true });
      await basla(x.e, x.lot.id);
      let kayit = 0, hLot: Lot | null = null, ncr: Awaited<ReturnType<typeof ac>> | null = null, sonuc: Awaited<ReturnType<typeof kapat>> | null = null;
      for (const a of adimlar) {
        if (a === 'lotla aç') ncr = await ac({ lot: x.lot.lotNo, emir: '' });
        if (a === 'emirle aç') ncr = await ac({ lot: '', emir: (await o().vt.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [x.e]))!.no });
        if (a === 'hatalı') ({ kayit, hLot } = await hatali(x.e, 1, x.lot));
        if (a === 'karar') await karar(kayit, k);
        if (a === 'kapat') sonuc = await kapat(ncr!);
      }
      assert.equal(Object.values(sonuc!.sorulan).reduce((t, m) => t + Number(m), 0), sorulan(k));
      assert.equal(sonuc!.sorulan[hLot!.lotNo], undefined, 'hatalı lotu sorulmaz');
      if (sonradan === true && k !== 'red') {
        assert.notEqual(await stok(x), SON[k]);
        assert.deepEqual(Object.values((await kapat(await ac({ lot: `${x.lot.lotNo}-A`, emir: '' }))).sorulan), ['9']);
      }
      assert.equal(await stok(x), SON[k]);
      await defterTutar(x);
    });
  }
  test('ilk uygunsuzluk açıkken numarası değişen lota açılan ikincisi kapanınca parça bırakılmaz; ilki kapanınca bırakılır', async () => {
    const x = await kur({ adet: 10, statulu: true });
    await basla(x.e, x.lot.id);
    const ilk = await ac({ lot: x.lot.lotNo, emir: '' });
    const { kayit } = await hatali(x.e, 1, x.lot);
    await karar(kayit, 'sartli_kabul');
    const ikinci = await kapat(await ac({ lot: `${x.lot.lotNo}-A`, emir: '' }));
    assert.deepEqual([ikinci, await stok(x)], [{ sorulan: {}, uyari: `Lot ${x.lot.lotNo}-A: 10 adet ${ilk.kimlik} açık olduğu için kırmızı kaldı; o kapanırken sorulur.` }, 'A/hm1/-/red=9 A/hm1/10/red=1']);
    assert.deepEqual((await kapat(ilk)).sorulan, { [`${x.lot.lotNo}-A`]: '10' });
    assert.equal(await stok(x), SON.sartli_kabul);
  });
  for (const mrb of ['Hurda', 'Yeniden işle', null]) {
    test(`ikinci uygunsuzluğun saydığı parçanın lot numarası değişse de sayan unutulmaz: ikincisi ${mrb === null ? 'açık' : `"${mrb}"`} (5385)`, async () => {
      const x = await kur({ adet: 10, statulu: true });
      await basla(x.e, x.lot.id);
      const ilk = await ac({ lot: x.lot.lotNo, emir: '' }), ikinci = await ac({ lot: x.lot.lotNo, emir: '' });
      const { kayit } = await hatali(x.e, 1, x.lot);
      await karar(kayit, 'sartli_kabul');
      const yeniLot = `${x.lot.lotNo}-A`, KIRMIZI = 'A/hm1/-/red=9 A/hm1/10/red=1';
      if (mrb !== null) await tamam(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${ikinci.kimlik}/onayla`, { govde: { ...ikinci.govde, durum: 'Kapalı', mrb, mrbGerekce: 'ORN-HU' }, surum: ikinci.surum, serbestMiktarlar: [] }));
      const soru = async (k: string) => (await tamam(istek<KmKarantinaPartileriCevabi>('yonetici', 'GET', `/kalite-merkezi/ncr/${k}/karantina-partileri`))).partiler.map((p) => [p.lotNo, p.redMiktar, p.onerilen, p.notlar?.at(-1)]);
      // Sayan söylenir, adet hazır yazmaz.
      const sorulur = [[yeniLot, '10', '', `10 adet ${ikinci.kimlik} (${mrb ?? ''}) kaydında da sayılı; kontrolü geçtiyse yazın.`]];
      const kirmiziKalir = async (k: Awaited<ReturnType<typeof ac>>): Promise<void> => {
        const { sorulan: sorulanlar, uyari } = await kapat(k);
        assert.deepEqual([sorulanlar, await stok(x)], [{}, KIRMIZI]);
        assert.match(uyari, new RegExp(mrb === null ? `10 adet ${ikinci.kimlik} açık olduğu için kırmızı kaldı` : `10 adet ${ikinci.kimlik} \\(Hurda\\) kaydında da sayılı, kırmızı kaldı`));
      };
      if (mrb === 'Yeniden işle') {
        assert.deepEqual(await soru(ilk.kimlik), sorulur);
        await kapat(ilk);
      } else {
        await kirmiziKalir(ilk);
        const ucuncu = await ac({ lot: yeniLot, emir: '' });
        if (mrb === null) await kirmiziKalir(ucuncu); else assert.deepEqual(await soru(ucuncu.kimlik), sorulur);
        assert.deepEqual((await kapat(mrb === null ? ikinci : ucuncu)).sorulan, { [yeniLot]: '10' });
      }
      assert.equal(await stok(x), SON.sartli_kabul);
    });
  }
});
