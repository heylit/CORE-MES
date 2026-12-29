import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KAPANIS_KILITLI } from '../uretim-emirleri/disari.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// 5401: birden çok karar, iş ve sayım aynı parçalarda. İzlenen rota; adetler [serbest, bekleyen, red].
describe('5401 kararların sırası, izlenen rota (gerçek PostgreSQL)', () => {
  const {
    ac, adimaBasla, adimaSay, alindi, ayarla, bitir, denge, ekle, elleDus, emirAc, gecir, gonder, hurdaSay, isEmriNo, istasyon, istek, karisik, kararVer, kolAyir, lotun, o, olur, ortakLot, statu, tamir, urunu, uygunsuzlukAc, yeniFreze, yer,
  } = gecenKararOrtami('stok_gecen_sira');
  const halleri = async (e: Pick<Emir, 'parti'>): Promise<number[][]> => [await lotun(e.parti), await lotun(e.parti, 20)];
  const bekleyenGecir = async (e: Emir, adet: number, op20Bekler: boolean): Promise<void> => { await gecir(e, adet, 'karar_bekliyor'); await adimaSay(e, 20, adet, op20Bekler); };
  // "İlk parça kararı beklerken bitirme" ayarı "Uyarıyla geç" iken adım, kararı verilmemiş parçayla biter.
  const kararsizBitir = async (e: Emir, ...opler: number[]): Promise<void> => {
    await ayarla('uretim-emirleri.terminal-ilk-parca-bitirme', 'gec');
    try { for (const op of opler) await bitir(e.id, await isEmriNo(e.id, op)); } finally { await ayarla('uretim-emirleri.terminal-ilk-parca-bitirme', null); }
  };
  // OP 20'de onaylanmış 5 parça; ardından OP 10'da 4 parça karar bekler.
  const besOnayli = async (): Promise<Emir> => {
    const e = await ac();
    await adimaSay(e, 10, 5);
    await gecir(e, 5);
    await adimaSay(e, 20, 5, true);
    await kararVer(e, 20, 'onay');
    await adimaSay(e, 10, 4, true);
    return e;
  };

  test('G12: sonraki adımın kendi kararını bekleyen parçası, OP 10 da elle düşülmüş parçanın yerine kırmızıya alınmaz', async () => {
    const e = await ac();
    await adimaSay(e, 10, 2);
    await adimaSay(e, 10, 4, true);
    await gecir(e, 2);
    await adimaSay(e, 20, 2, true);
    await bekleyenGecir(e, 1, false);
    await elleDus(e, 2, 'karar_bekliyor');
    assert.deepEqual(await halleri(e), [[0, 1, 0], [0, 3, 0]]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await halleri(e), [[0, 0, 1], [0, 2, 1]]);
    await kararVer(e, 20, 'onay');
    assert.deepEqual(await halleri(e), [[0, 0, 1], [2, 0, 1]]);
    await denge();
  });
  test('G22, G23: iki adım da reddederse yalnız kararı beklenen parça kırmızıdır, onaylanmış parçaya dokunulmaz; ret sırası sonucu değiştirmez', async () => {
    for (const sira of [[20, 10], [10, 20]]) {
      const e = await besOnayli();
      await bekleyenGecir(e, 3, true);
      const uyarilar = [];
      for (const op of sira) uyarilar.push(await kararVer(e, op, 'ret'));
      assert.deepEqual(await halleri(e), [[0, 0, 1], [5, 0, 3]], String(sira));
      assert.ok(!uyarilar.join(' ').includes('bulunamadı'), uyarilar.join(' '));
    }
    await denge();
  });
  test('G24: sonraki adımda hurdaya giden bekleyen parça aranmaz, onaylı parça onun yerine kırmızıya alınmaz', async () => {
    const e = await besOnayli();
    await gecir(e, 3, 'karar_bekliyor');
    await adimaSay(e, 20, 2);
    await hurdaSay(e, 20, 1);
    const uyari = await kararVer(e, 10, 'ret');
    assert.deepEqual(await halleri(e), [[0, 0, 1], [5, 0, 2]]);
    assert.ok(!uyari.includes('bulunamadı'), uyari);
    await denge();
  });
  test('G25: sonraki adımda uygunsuzluğa alınmış bekleyen parça bulunmuş sayılır; onaylı parça serbest kalır', async () => {
    const e = await besOnayli();
    await bekleyenGecir(e, 3, false);
    await uygunsuzlukAc('orn-g25', e.parti);
    // Uygunsuzluk lotun hepsini alır: onaylı 5 parça da kırmızıdadır, ret yalnız kararı beklenen 3'ü tutar.
    await kararVer(e, 10, 'ret');
    await tamir('orn-g25');
    assert.deepEqual(await halleri(e), [[0, 0, 1], [5, 0, 3]]);
    await denge();
  });
  test('G28: üç adımda OP 20 onayı OP 30 a geçmiş parçayı serbest bırakmaz, OP 10 kararı onu üründe bulur', async () => {
    const op30 = await istasyon('talasli'), e = await ac({ op30, opler: [10, 20, 30] });
    await adimaSay(e, 10, 3);
    await adimaSay(e, 10, 4, true);
    await gecir(e, 3);
    await gecir(e, 2, 'karar_bekliyor');
    await adimaSay(e, 20, 5, true);
    await alindi(await gonder({ ...e, ist: yer.freze }, 2, { statuId: statu.get(20)!, hedef: { istasyonId: op30.id }, kaliteDurumu: 'karar_bekliyor' }), 2);
    await adimaSay(e, 30, 2);
    assert.deepEqual([await lotun(e.parti, 20), await urunu(e)], [[0, 3, 0], [0, 2, 0]]);
    await kararVer(e, 20, 'onay');
    assert.deepEqual([await lotun(e.parti, 20), await urunu(e)], [[3, 0, 0], [0, 2, 0]]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20), await urunu(e)], [[0, 0, 2], [3, 0, 0], [0, 0, 2]]);
    await denge();
  });
  test('G29: aynı adımın ikinci kararı yalnız sonradan sayılan parçayı çözer; reddedilen parça bekleyen varken ilerlemez', async () => {
    // Giriş yeri seçilmemiştir: OP 20 parçayı önceki istasyondan alır; orada yeni bekleyen, daha eski kırmızıdan önce gider.
    const e = await ac({ oncekiIstasyondan: true });
    await adimaSay(e, 10, 4, true);
    await adimaSay(e, 20, 3);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await halleri(e), [[0, 0, 1], [0, 0, 3]]);
    await adimaSay(e, 10, 5, true);
    await adimaSay(e, 20, 4);
    assert.deepEqual(await halleri(e), [[0, 1, 1], [0, 4, 3]]);
    await kararVer(e, 10, 'onay');
    assert.deepEqual(await halleri(e), [[1, 0, 1], [4, 0, 3]]);
    await denge();
  });
  test('G37: onaylı parça yerinde kalıp bekleyen teslim edilmişse OP 10 kararı ilerideki parçayı bulur', async () => {
    const e = await ac();
    await adimaSay(e, 10, 5);
    await adimaSay(e, 10, 4, true);
    await gecir(e, 4, 'karar_bekliyor');
    await adimaSay(e, 20, 3, true);
    assert.equal(await kararVer(e, 20, 'onay'), '3 adet başka adımın kararını da bekliyor (OP 10); o karar verilince serbest olur.');
    assert.deepEqual(await halleri(e), [[5, 1, 0], [0, 3, 0]]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await halleri(e), [[5, 0, 1], [0, 0, 3]]);
    await denge();
  });
  test('G13: sonraki adımda sayılıp yola çıkmış parça yoldayken kırmızıya döner, teslim alınınca kırmızıdır', async () => {
    const op30 = await istasyon('talasli'), e = await ac({ op30 });
    await adimaSay(e, 10, 4, true);
    await bekleyenGecir(e, 3, false);
    const t = await gonder({ ...e, ist: yer.freze }, 3, { statuId: statu.get(20)!, hedef: { istasyonId: op30.id }, kaliteDurumu: 'karar_bekliyor' });
    await kararVer(e, 10, 'ret');
    const { surum, kalite } = (await o().vt.tek<{ surum: number; kalite: string }>('SELECT surum, kalite_durumu AS kalite FROM stok_teslim WHERE id = $1', [t.id]))!;
    assert.equal(kalite, 'red');
    await alindi({ id: t.id, surum }, 3);
    assert.deepEqual(await halleri(e), [[0, 0, 1], [0, 0, 3]]);
    await denge();
  });
  test('G13b: iki kararı bekleyen parça yoldayken: birinin reddi kırmızı yapar, ötekinin onayı serbest bırakmaz; onay ötekini bekletir', async () => {
    const kalitesi = async (t: { id: number }): Promise<string> => (await o().vt.tek<{ k: string }>('SELECT kalite_durumu AS k FROM stok_teslim WHERE id = $1', [t.id]))!.k;
    for (const [ne, sonra, sonunda] of [['ret', 'red', 'red'], ['onay', 'karar_bekliyor', 'serbest']] as const) {
      const op30 = await istasyon('talasli'), e = await ac({ op30 });
      await adimaSay(e, 10, 4, true);
      await bekleyenGecir(e, 3, true);
      const t = await gonder({ ...e, ist: yer.freze }, 2, { statuId: statu.get(20)!, hedef: { istasyonId: op30.id }, kaliteDurumu: 'karar_bekliyor' });
      await kararVer(e, 10, ne);
      assert.equal(await kalitesi(t), sonra);
      await kararVer(e, 20, 'onay');
      assert.equal(await kalitesi(t), sonunda);
    }
    await denge();
  });
  test('G15c: iki onayla kapanmış işte karar yazılmaz, kapanış geri açılınca ilerideki ürüne işler', async () => {
    const e = await karisik();
    await adimaSay(e, 20, 5);
    await kararsizBitir(e, 10, 20);
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())
       ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()`, [e.id]);
    const cevap = await istek('yonetici', 'POST', `/kalite-merkezi/ilk-parca/${String(e.id)}/karar`, { karar: 'ret', gerekce: 'ORN gerekçe', isEmriId: await isEmriNo(e.id, 10) });
    assert.deepEqual([cevap.durum, cevap.govde.mesaj], [409, KAPANIS_KILITLI]);
    assert.deepEqual([await lotun(e.parti), await urunu(e)], [[0, 2, 0], [3, 2, 0]]);
    const surum = await ekle('SELECT surum AS id FROM uretim_emirleri_kapanis WHERE uretim_emri_id = $1', [e.id]);
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/kapanis/geri-ac`, { gerekce: 'ORN: ilk parça kararı verilecek', surum }));
    await kararVer(e, 10, 'ret');
    assert.deepEqual([await lotun(e.parti), await urunu(e)], [[0, 0, 2], [3, 0, 2]]);
    await denge();
  });
  test('G16: aynı alış lotundan iki işin kararı yalnız kendi parçasını bulur', async () => {
    for (const [kA, kB] of [['ret', 'onay'], ['onay', 'ret']] as const) {
      const { a, b } = await ortakLot();
      for (const [e, adet, gecen] of [[a, 4, 3], [b, 5, 2]] as const) { await adimaSay(e, 10, adet, true); await bekleyenGecir(e, gecen, false); }
      const payi = (k: 'ret' | 'onay', n: number): number[] => (k === 'ret' ? [0, 0, n] : [n, 0, 0]), topla = (x: number[], y: number[]) => x.map((m, i) => m + y[i]!);
      await kararVer(a, 10, kA);
      assert.deepEqual(await halleri(a), [topla(payi(kA, 1), [0, 3, 0]), topla(payi(kA, 3), [0, 2, 0])], `A ${kA}`);
      await kararVer(b, 10, kB);
      assert.deepEqual(await halleri(a), [topla(payi(kA, 1), payi(kB, 3)), topla(payi(kA, 3), payi(kB, 2))], `B ${kB}`);
    }
    await denge();
  });
  test('G17: kola ayrılan sağlam parça ana işin kararından etkilenmez', async () => {
    await yeniFreze();
    const e = await emirAc(10);
    await adimaBasla(e, 10);
    await adimaSay(e, 10, 6);
    await adimaSay(e, 10, 4, true);
    // Kol, ana işin önceki adımı bitmeden başlamaz.
    await kararsizBitir(e, 10);
    const kol = { ...e, id: await kolAyir(e.id, 5) };
    await gecir(kol, 5);
    await gecir(e, 3, 'karar_bekliyor');
    await adimaBasla(kol, 20);
    await adimaSay(kol, 20, 5);
    await adimaBasla(e, 20);
    await adimaSay(e, 20, 3);
    assert.deepEqual(await halleri(e), [[1, 1, 0], [5, 3, 0]]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await halleri(e), [[1, 0, 1], [5, 0, 3]]);
    await denge();
  });
});
