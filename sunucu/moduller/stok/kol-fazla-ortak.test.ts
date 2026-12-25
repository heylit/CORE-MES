import assert from 'node:assert/strict';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import type { Emir, Yer } from './karar-eksisi-ortak.test.ts';

// 5082: üst iş 8 üretir, 3 ve 2 adetlik iki kola bölünür (kendine 3 kalır); C ayrı iştir, 3 parçası vardır. Payından fazla sayan yalnız kendisi
// eksiye düşer. OP 20'nin giriş yeri seçilmemiştir; alınmadan sayılan parça önceki istasyondan düşer (4338). Veriler uydurmadır (ORN-).
// Düzeni kol-fazla-sayimi ve kol-fazla-bos-parca testleri paylaşır; her dosya kendi şemasında koşar.
export type Ad = 'ust' | 'kol' | 'kardes' | 'c' | 'a';

// Dönen tip çıkarımlıdır: yardımcılar ortamınkilerle birlikte açılır.
export function kolFazlaOrtami(ad: string) {
  const ortam = kapaliEmirOrtami(ad);
  const { yer, alindi, almadanSay, gecti, isAc, istek, istasyon, kolAyir, lotAc, o, olur, statu, yeniFreze, yolla } = ortam;
  const PAY: Record<Ad, number> = { ust: 3, kol: 3, kardes: 2, c: 3, a: 1 };
  const girissiz = async (e: Emir): Promise<Emir> => {
    await o().sahip.sorgu('DELETE FROM rota_is_emri_yeri WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [e.id]);
    return e;
  };
  // Emrin OP 20'ye aldığı, geri alınan düşülmüş: [lotlu, lotsuz (eksi)].
  const alinan = async (e: Emir): Promise<[number, number]> => {
    const r = (await o().vt.tek<{ l: number; s: number }>(`SELECT COALESCE(sum(m) FILTER (WHERE parti_id IS NOT NULL), 0)::float AS l, COALESCE(sum(m) FILTER (WHERE parti_id IS NULL), 0)::float AS s FROM (
        SELECT parti_id, CASE WHEN kaynak_statu_id = $3 THEN miktar ELSE -miktar END AS m FROM stok_hareketi
         WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND $3 IN (kaynak_statu_id, hedef_statu_id) AND kaynak_statu_id IS DISTINCT FROM hedef_statu_id AND kaynak_statu_id IS NOT NULL) x`, [e.id, yer.hm, statu.get(10)]))!;
    return [r.l, r.s];
  };
  const kur = async (g: { baskaEksi?: true; girisli?: true; kolAdimi?: true } = {}): Promise<{ e: Record<Ad, Emir>; ist: Yer; l: number }> => {
    await yeniFreze();
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 20);
    const ac = async (adet: number, uretilen = adet): Promise<Emir> => { const e = await isAc(adet, ist, l, [uretilen], g.kolAdimi ? 4 : undefined); return g.girisli ? e : girissiz(e); };
    const [a, ust, c] = [await ac(3, 1), await ac(8), await ac(3)];
    const kol = { ...ust, id: await kolAyir(ust.id, 3, g.kolAdimi ? 40 : 30) };
    const kardes = { ...ust, id: await kolAyir(ust.id, 2) };
    if (!g.girisli) for (const k of [kol, kardes]) await girissiz(k);
    if (g.baskaEksi) await almadanSay(a, 3);
    return { e: { a, ust, kol, kardes, c }, ist, l };
  };
  // Lotlu alınan pay kadar, eksi yalnız fazlası kadardır.
  const denetle = async (e: Record<Ad, Emir>, fazla: Partial<Record<Ad, number>>, not: string): Promise<void> => {
    const adlar = ['ust', 'kol', 'kardes', 'c'] as const;
    assert.deepEqual(await Promise.all(adlar.map((n) => alinan(e[n]))), adlar.map((n) => [PAY[n], fazla[n] ?? 0]), not);
  };
  const hepsiSay = async (e: Record<Ad, Emir>, sira: readonly Ad[], fazla: Partial<Record<Ad, number>>): Promise<void> => {
    for (const n of sira) await almadanSay(e[n], PAY[n] + (fazla[n] ?? 0));
  };
  // Giriş yeri seçili adımda getirilmeden sayılan eksidir; getirilen ayrılandan, öteki emirlerin payını kesmeden sayılır.
  const getir = async (e: Emir, n: number, ist: Yer, l: number): Promise<void> => { await alindi(await gecti(yolla(e.id, n, l, { istasyonId: ist.id })), n); };
  const ayrilaniKaldir = (e: Emir, miktar: string): Promise<unknown> => olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.id, miktar, neden: 'Deneme' }));
  // Üstün getirdiği kolun eksisini kapatmış olabilir; her emir gönderebildiği kadarını getirir.
  const getirebildigi = async (e: Emir, n: number, ist: Yer, l: number): Promise<void> => {
    for (let m = n; m > 0; m--) {
      const c = await yolla(e.id, m, l, { istasyonId: ist.id });
      if (c.durum === 200) { await alindi(c.govde.teslim, m); return; }
    }
  };
  return { ...ortam, alinan, girissiz, kur, denetle, hepsiSay, getir, ayrilaniKaldir, getirebildigi, PAY };
}
