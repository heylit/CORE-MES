import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, test } from 'node:test';
import { kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5298: önceki adımın parçası (5 kg) son adımın istasyonuna gönderilmiş, teslim alınmadan sayılıyor. Sıra yazımı: harf partidir (bölünmemiş işte A).
// Yer: "AG2" partinin adıyla iki parça, "AG*" ayrılanının hepsini (elle verilen partilere tam bölünmüyorsa kesirlidir) yollar, "AD2" onları depoya götürür; "L" bekleyen teslimlerin hepsini, "L1" yalnız birincisinden bir parçayı
// alır (kalanı yeniden yollanır), "X" hepsini iptal eder. "S" eski istasyondan bir parçayı stoktan siler, "AS" ayrılanıyla birlikte (gelmişse öteki dalınkini de); "F" depoya sahipsiz
// bir parça, "E" başka işe ayrılı bir parça koyar. "?" o andaki yeri okur: parça eski istasyonda, yenisinde ve depoda kaç adettir (ara).
// Sayım: "Ab" adımı başlatıp bir sağlam sayar, "A!" bunun, "A!2" iki sağlamın reddini bekler, "Ao" ilk parçayı onaylar; "+1", "-1" sağlam, "+1h" hurda sayımı, "h" hatalı ayırma,
// "H", "K", "R" ona hurda, kabul, rework kararı (rework kolu da sayılır), "|" bitiş, "<" bitişi geri alma, "=2" son adımı (OP 40) iki sağlamla bitirir. "~" ile bağlı işler
// aynı anda yapılır. "A20:3" OP 20'yi üç sağlamla açıp bitirir, "A/1" A'dan OP 40'ta katılacak bir adetlik kol ayırır (sıradaki harf olur), "Y" ayarı
// Durdur'a çevirir, "N" yeni istasyondan bir parçayı başka işin eksisi olarak düşer. "Ads", "Adh" biten işin son sağlam ya da hurda sayımını düzeltmeyle siler, "AI" partiyi iptal eder, "C" yeni istasyondaki hammaddeyi
// bir parça eksik sayar (fark onay bekler), "V" farkı onaylar, "P" o hammaddenin bir parçasını başka işe ayırır.
const ROTALAR = {
  dallı: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [20, 25] }],
  öncüllü: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }],
  düz: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }],
} satisfies Record<string, readonly DalAdimi[]>;
export type YoldaRotasi = keyof typeof ROTALAR;
const AYAR_AC = 'INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2, $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger';
const MALZEME_YOK = 'uretim-emirleri.terminal-malzeme-yok';
type Yer = readonly [eski: number, yeni: number, depo: number];
// eksik: sonda yeni istasyonda açık kalan eksi (adet). dort: rotada OP 40 da vardır. kol: B, OP 30'da ayrılıp OP 40'ta katılan koldur; adedi budur.
// ilk: iş OP 20'den önce bölünür. ayri: her partinin yeni istasyonu ayrıdır; yer, istasyonların toplamıdır. lotlu: her partinin parçası kendi
// lotundadır. karsilikli: toplamı sıfır olan artı ile eksi ayrı istasyonda ya da ayrı lotta kalır. birim: parçanın ağırlığı (verilmezse 5 kg).
// elle: işe elle verilen hammadde (kg); o kadar parça stokta hiç görünmez. ham: yeni istasyonda baştan duran serbest hammadde (parça); hamAra ve hamSon onun
// "?" anlarındaki ve sondaki değişimidir (5309); hamLotlu: her parçası ayrı lottadır, sonda her lot baştaki kadardır. kalan: sonda kapalı işin ayrılanında duran parça. hamAyrili: düzeltmenin
// döndürdüğü hammadde kapalı işe ayrılı kalabilir (düz rotada kalır), bakılmaz.
export interface YoldaSirasi { ad: string; partiler: number[]; dort?: true; kol?: number; ilk?: true; ayri?: true; lotlu?: true; karsilikli?: true; birim?: string; elle?: string; ham?: number; hamLotlu?: true; hamAra?: readonly number[]; hamSon?: number; kalan?: number; hamAyrili?: true; sira: string; ara?: readonly Yer[]; son?: Yer; eksik?: number; uyari?: RegExp; yazilmaz?: 'makine' | 'durdur' }

const IKI = { partiler: [2, 2] };
const TEK = { partiler: [3] };
export const PARTI_SIRALARI: readonly YoldaSirasi[] = [
  { ...IKI, ad: 'iki parti de yoldaki parçayı sayar', sira: 'AG2 BG2 Ab A+1 A| ? Bb B+1 B| ? L', ara: [[4, -2, 0], [4, -4, 0]] },
  { ...IKI, ad: 'biri hurda sayımıdır', sira: 'AG2 BG2 Ab A+1h A| ? Bb B+1 B| L', ara: [[4, -2, 0]] },
  { ...IKI, ad: 'hatalıya hurda kararı', sira: 'AG2 BG2 Ab Ah AH A| ? Bb B+1 B| L', ara: [[4, -2, 0]] },
  { ...IKI, ad: 'hatalıya kabul kararı', sira: 'AG2 BG2 Ab Ah AK A| ? Bb B+1 B| L', ara: [[4, -2, 0]] },
  { ...IKI, ad: 'bir partide hurda, ötekinde kabul kararı', sira: 'AG2 BG2 Ab Ah AH A| Bb Bh BK B| ? L', ara: [[4, -4, 0]] },
  { ...IKI, ad: 'karar teslimden sonra', sira: 'AG2 BG2 Ab Ah A| Bb B+1 B| L AH' },
  { ...IKI, ad: 'yalnız bir partinin parçası yolda', sira: 'AG2 Ab A+1 A| ? Bb B+1 B| ? L', ara: [[2, 0, 0], [2, -2, 0]] },
  { ...IKI, ad: 'parçanın biri gelmiş, biri yolda', sira: 'AG1 L AG1 BG2 Ab A+1 A| ? L Bb B+1 B|', ara: [[3, -1, 0]] },
  { ...IKI, ad: 'teslim iki kerede alınır', sira: 'AG2 BG2 Ab A+1 A| L1 ? Bb B+1 B| L', ara: [[3, -1, 0]] },
  { ...IKI, ad: 'sayım azaltılır, teslimden sonra yeniden sayılır', sira: 'AG2 BG2 Ab A+1 A-1 ? L ? A+1 A| Bb B+1 B|', ara: [[4, -1, 0], [0, 3, 0]] },
  { ...IKI, ad: 'parça depoya alınmış, sonra istasyona gelir', sira: 'AD2 BG2 Ab A+1 A| ? Bb B+1 B| L AG2 L', ara: [[2, -2, 2]] },
  { ...IKI, ad: 'teslim iptal edilip yeniden gönderilir', sira: 'AG2 BG2 Ab A+1 A| X ? AG2 BG2 Bb B+1 B| L', ara: [[4, -2, 0]] },
  { ...IKI, ad: 'makineden gelen sayım yazılmaz, teslimden sonra sayılır', sira: 'AG2 BG2 A! ? L A+1 Ao A+1 A| Bb B+1 B|', ara: [[4, 0, 0]], yazilmaz: 'makine' },
  { ...IKI, ad: 'ayar Durdur ise sayım yazılmaz', sira: 'AG2 BG2 A! ? L A+1 Ao A+1 A| Bb B+1 B|', ara: [[4, 0, 0]], yazilmaz: 'durdur' },
  { ...IKI, ad: 'iki partinin sayımı aynı anda', sira: 'AG2 BG2 Ab Bb A+1~B+1 A| B| ? L', ara: [[4, -4, 0]] },
  { ...IKI, ad: 'sayım ile teslim aynı anda', sira: 'AG2 BG2 Ab Bb A+1~L B+1 A| B|' },
  { ...IKI, dort: true, ad: 'iki parti iki adımı da teslimden önce sayar', sira: 'AG2 BG2 Ab A+1 A| Bb B+1 B| ? A=2 B=2 L', ara: [[4, -4, 0]] },
];
export const TEK_IS_SIRALARI: readonly YoldaSirasi[] = [
  { ...TEK, ad: 'hatalıya hurda kararı', sira: 'AG3 Ab Ah AH A+1 A| ? L', ara: [[3, -3, 0]] },
  { ...TEK, ad: 'hatalıya kabul kararı', sira: 'AG3 Ab Ah AK A+1 A| ? L', ara: [[3, -3, 0]] },
  { ...TEK, ad: "hatalının rework'ü yeni istasyonda sayılır", sira: 'AG3 Ab Ah AR A+1 A| ? L', ara: [[3, -3, 0]] },
  { ...TEK, ad: 'karar ile teslim aynı anda', sira: 'AG3 Ab Ah A+1 A| AH~L' },
  { partiler: [4], dort: true, kol: 2, ad: "OP 30'da ayrılan kol sayıp OP 40'ta katılır", sira: 'AG2 BG2 Bb B+1 B| ? Ab A+1 A| ? L A=4', ara: [[4, -2, 0], [4, -4, 0]] },
];
// Stoktan silinmiş parça bugünkü gibi kabul edilir: sayım durmaz, eksiye yazılmaz, uyarı yalnız onun içindir.
export const DUSULMEDI = /^OP 20 parçasının 5 kg kadarı .* stokta bulunamadı; düşülmedi\.$/;
export const SILINMIS_SIRALARI: readonly YoldaSirasi[] = [
  { ...IKI, ad: 'bir parça silinmiş, biri yolda', sira: 'BG2 AG1 S Ab A+1 A| ? Bb B+1 B| L', ara: [[3, -1, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'kendi parçası silinmiş, kardeşinki yolda', sira: 'BG2 AS Ab A+1 A| ? Bb B+1 B| L', ara: [[2, 0, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'kendi parçası silinmiş, depoda sahipsiz parça var', sira: 'BG2 AS F Ab A+1 A| ? Bb B+1 B| L', ara: [[2, 0, 1]], son: [0, 0, 1], uyari: DUSULMEDI },
  { partiler: [3, 2], dort: true, ad: 'kolu katılmış partide sayım geri alınır', sira: 'AG2 BG2 AS L A/1 Cb C| Ab A+1 ? A-1 ? A+1 A| Bb B+1 B| A=3 B=2', ara: [[0, 2, 0], [0, 3, 0]], uyari: DUSULMEDI },
  { partiler: [3, 2], dort: true, ad: 'hurda kararı verilmiş partide sayım geri alınır', sira: 'AG2 BG2 AS L Ab Ah AH A+1 ? A-1 ? A+1 A| Bb B+1 B| A=2 B=2', ara: [[0, 2, 0], [0, 3, 0]], uyari: DUSULMEDI },
  { partiler: [3, 1], ad: 'biri silinmiş, ikisi yolda, depoda sahipsiz parça var', sira: 'BG1 AG2 AS F Ab A+2 A| ? Bb B| L', ara: [[3, -2, 1]], son: [0, 0, 1], uyari: DUSULMEDI },
];

// describe içinde bir kez çağrılır; her dosya kendi veritabanıyla koşar. ikinciGelir: dallı rotada öteki dalın parçası da yeni istasyona teslim edilmiştir;
// yoksa eski istasyonda durur ve oradan düşer.
export function yoldakiParcaDenemeleri(ad: string, rota: YoldaRotasi, siralar: readonly YoldaSirasi[], ikinciGelir = false): void {
  const t = hataliElleOrtami(ad);
  before(() => t.kanalSec('terminal'));
  const istasyonAc = async (): Promise<{ istasyon: number; konum: number }> => {
    const s = t.o().sahip, kod = `YP-${randomUUID().slice(0, 8).toUpperCase()}`;
    const merkez = (await s.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $1) RETURNING id', [kod]))!.id;
    const istasyon = (await s.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $1, $2, 'talasli') RETURNING id", [kod, merkez]))!.id;
    const konum = (await s.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT min(id), $1, 'istasyon', $2 FROM stok_depo RETURNING id", [kod, istasyon]))!.id;
    await s.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [istasyon]);
    return { istasyon, konum };
  };
  // Depoya geleni gönderen değil karşı taraf alır.
  const gonderildi = async (yol: string, govde: unknown, kim: 'yonetici' | 'operator' = 'yonetici'): Promise<{ id: number; surum: number }> => {
    const c = await t.istek<{ teslim: { id: number; surum: number } }>(kim, 'POST', yol, govde);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.teslim;
  };
  const kos = async ({ partiler, dort, kol, ilk, ayri, lotlu, sira, yazilmaz, birim = '5', elle, ham = 0, hamLotlu }: YoldaSirasi) => {
    // Kesirli ağırlıkta bindelik yuvarlama adet sayılmaz.
    const agirlik = (n: number): string => (Number(birim) * n).toFixed(3), hane = birim === '5' ? 3 : 2;
    const adet = partiler.reduce((a, b) => a + b, 0);
    const adimlar: DalAdimi[] = [...ROTALAR[rota], ...(dort === true ? [{ op: 40, ...(rota === 'düz' ? {} : { oncul: [30] }) }] : [])];
    const k = await t.kur({ adimlar: adimlar.map((a) => ('ham' in a ? { ...a, ham: birim } : { ...a })), adet, stok: agirlik(adet) });
    if (elle !== undefined) await t.verildi(k, elle);
    await t.say(k.id, adet, 0, 10);
    if (ilk !== true) await t.say(k.id, adet, 0, 20);
    if (rota === 'dallı') await t.say(k.id, adet, 0, 25);
    const statu = (await t.o().sahip.tek<{ s: number }>('SELECT max(statu_id) AS s FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [k.ham]))!.s;
    const isler = partiler.length > 1 ? await t.dagit(k.id, partiler)
      : [k.id, ...(kol === undefined ? [] : [await t.kolAyir(k.id, ROTALAR[rota].length, kol, 40)])];
    const yeniler = [await istasyonAc()], yeriNo = new Map<number, number>();
    const yeniYer = (e: number): { istasyon: number; konum: number } => yeniler[yeriNo.get(e) ?? 0]!;
    const depo = (await t.o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), $1, 'depo_zemini' FROM stok_depo RETURNING id", [`YP-R-${String(k.id)}`]))!.id;
    // Her işin makinesi ayrıdır: aynı istasyonda birlikte açık durabilirler.
    const yerlestir = async (e: number): Promise<void> => {
      const { istasyon } = yeniYer(e);
      const makine = (await t.o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [`YP-M-${String(e)}`, istasyon]))!.id;
      await t.o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [e, makine, istasyon]);
      await t.o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [e, istasyon]);
    };
    for (const [i, e] of isler.entries()) {
      if (ayri === true && i > 0) { yeniler.push(await istasyonAc()); yeriNo.set(e, i); }
      await yerlestir(e);
    }
    const lotu = new Map<number, number>();
    if (lotlu === true) {
      await t.o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2', [k.ham, statu]);
      for (const [i, e] of isler.entries()) {
        lotu.set(e, (await t.o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, 'ORN-LOT-' || $3::int) RETURNING id", [k.ham, t.yonetici(), e]))!.id);
        await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', $5, now())", [k.ham, k.konum, lotu.get(e), statu, agirlik(partiler[i]!)]);
      }
    }
    for (let i = 0; i < (hamLotlu === true ? ham : Math.min(ham, 1)); i += 1) {
      const lot = hamLotlu !== true ? null : (await t.o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, 'ORN-HAM-' || $3::text) RETURNING id", [k.ham, t.yonetici(), `${String(k.id)}-${String(i)}`]))!.id;
      await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, NULL, 'serbest', $4, now())", [k.ham, yeniler[0]!.konum, lot, agirlik(hamLotlu === true ? 1 : ham)]);
    }
    const hamAra: number[] = [];
    const hamFarki = async (): Promise<number> => (await t.o().sahip.tek<{ m: number }>('SELECT round(COALESCE(sum(miktar), 0) / $2::numeric - $3::int, $4::int)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL', [k.ham, birim, ham, hane]))!.m;
    const yolda: { id: number; surum: number; emir: number; adet: number; miktar: string }[] = [], hatalilar = new Map<number, Ayrilan>(), depoda = new Set<number>(), ara: Yer[] = [];
    const yolla = async (emir: number, n: number, kaynak: number, hedef: { konumId: number } | { istasyonId: number }, kim?: 'operator') => {
      // Kesirli ağırlıkta yuvarlaması işlerin ayrılanında durur: ayrılanın hepsi gider.
      const miktar = birim === '5' ? agirlik(n) : (await t.o().sahip.tek<{ m: string }>('SELECT miktar AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id = $2 AND uretim_emri_id = $3', [k.ham, statu, emir]))!.m;
      return { ...await gonderildi('/stok/teslimler/gonder', {
        malzemeId: k.ham, miktar, statuId: statu, partiId: lotu.get(emir) ?? null, kaynak: { konumId: kaynak }, hedef, uretimEmriId: emir, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
      }, kim), emir, adet: n, miktar };
    };
    const al = async (g: (typeof yolda)[number], n = g.adet): Promise<void> => {
      await gonderildi(`/stok/teslimler/${String(g.id)}/teslim-al`, { surum: g.surum, alinan: n < g.adet ? agirlik(n) : g.miktar, ...(n < g.adet ? { neden: 'ORN eksik geldi' } : {}) });
    };
    // Sıfırlanan satır durmaz.
    const eksilt = async (tablo: 'stok_bakiye' | 'stok_rezerve', id: number, miktar = Number(birim)): Promise<void> => {
      const silinen = await t.o().sahip.sorgu(`DELETE FROM ${tablo} WHERE id = $1 AND miktar = $2 RETURNING id`, [id, miktar]);
      if (silinen.length === 0) await t.o().sahip.sorgu(`UPDATE ${tablo} SET miktar = miktar - $2 WHERE id = $1`, [id, miktar]);
    };
    const sil = async (): Promise<void> => eksilt('stok_bakiye', (await t.o().sahip.tek<{ id: number }>(
      'SELECT max(id) AS id FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND konum_id = $3 AND miktar > 0', [k.ham, statu, k.konum]))!.id);
    const reddedilir = async (e: number, n: number): Promise<void> => {
      if (yazilmaz === 'makine') t.kanalSec('ret'); else await t.o().sahip.sorgu(AYAR_AC, [MALZEME_YOK, '"durdur"', t.yonetici()]);
      try { await assert.rejects(n > 0 ? t.sayimYaz(e, n) : t.basla(e, 30), /^UygulamaHatasi: Önceki adımın parçası .* bu istasyonda (yetmiyor|başka emre ayrılı \(\d+\)); 5 eksik\./); }
      finally { t.kanalSec('terminal'); await t.o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [MALZEME_YOK]); }
    };
    const yer = async (): Promise<Yer> => {
      const s = new Map((await t.o().sahip.sorgu<{ k: number; m: number }>('SELECT konum_id AS k, round(sum(miktar) / $3::numeric, $4::int)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 GROUP BY 1', [k.ham, statu, birim, hane])).map((x) => [x.k, x.m]));
      return [s.get(k.konum) ?? 0, yeniler.reduce((n, y) => n + (s.get(y.konum) ?? 0), 0), s.get(depo) ?? 0];
    };
    const ikinciler = !ikinciGelir || rota !== 'dallı' ? []
      : await t.o().sahip.sorgu<{ emir: number; statu: number; miktar: string }>('SELECT uretim_emri_id AS emir, statu_id AS statu, miktar FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 0', [k.ikinci]);
    for (const { emir, statu: hal, miktar } of ikinciler) {
      const g = await gonderildi('/stok/teslimler/gonder', {
        malzemeId: k.ikinci, miktar, statuId: hal, partiId: null, kaynak: { konumId: k.konum }, hedef: { istasyonId: yeniYer(emir).istasyon }, uretimEmriId: emir, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
      });
      await gonderildi(`/stok/teslimler/${String(g.id)}/teslim-al`, { surum: g.surum, alinan: miktar });
    }
    const yap = async (adim: string): Promise<void> => {
      if (adim === '?') { ara.push(await yer()); hamAra.push(await hamFarki()); return; }
      if (adim === 'L') { for (const g of yolda.splice(0)) await al(g); return; }
      if (adim === 'L1') { const g = yolda.shift()!; await al(g, 1); if (g.adet > 1) yolda.push(await yolla(g.emir, g.adet - 1, k.konum, { istasyonId: yeniYer(g.emir).istasyon })); return; }
      if (adim === 'X') { for (const g of yolda.splice(0)) await gonderildi(`/stok/teslimler/${String(g.id)}/iptal-et`, { surum: g.surum }); return; }
      if (adim === 'S') { await sil(); return; }
      if (adim === 'F' || adim === 'E') {
        await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', $4, now())", [k.ham, depo, statu, birim]);
        if (adim === 'E') await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)', [k.ham, statu, (await t.kur({ adimlar: ROTALAR.düz.map((a) => ({ ...a })), adet: 1, stok: '5' })).id, birim]);
        return;
      }
      if (adim === 'N') {
        const satir = await t.o().sahip.tek<{ id: number }>('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND konum_id = $3 AND parti_id IS NULL', [k.ham, statu, yeniler[0]!.konum]);
        if (satir !== null) await eksilt('stok_bakiye', satir.id);
        else await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', $4, now())", [k.ham, yeniler[0]!.konum, statu, -Number(birim)]);
        return;
      }
      if (adim === 'P') {
        await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, $3)', [k.ham, (await t.kur({ adimlar: ROTALAR.düz.map((a) => ({ ...a })), adet: 1, stok: '5' })).id, birim]);
        return;
      }
      if (adim === 'C') {
        const satirlar = (await t.o().sahip.sorgu<{ partiId: number | null; statuId: number | null; m: number }>("SELECT parti_id AS \"partiId\", statu_id AS \"statuId\", miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2", [k.ham, yeniler[0]!.konum]))
          .map(({ m, ...x }) => ({ ...x, malzemeId: k.ham, kaliteDurumu: 'serbest', beklenenMiktar: m.toFixed(3), sayilanMiktar: (x.statuId === null ? m - Number(birim) : m).toFixed(3) }));
        const c = await t.istek<{ onayaGiden: number }>('yonetici', 'POST', '/stok/sayim', { konumId: yeniler[0]!.konum, satirlar });
        assert.deepEqual([c.durum, c.govde.onayaGiden], [200, 1], JSON.stringify(c.govde));
        return;
      }
      if (adim === 'V') {
        // Sayan onaylayamaz.
        const f = (await t.o().sahip.tek<{ id: number; surum: number }>("UPDATE stok_sayim_farki SET sayan_kisi_id = (SELECT min(id) FROM kisi WHERE id <> $1) WHERE durum = 'bekliyor' RETURNING id, surum", [t.yonetici()]))!;
        assert.equal((await t.istek('yonetici', 'POST', `/stok/sayim-farklari/${String(f.id)}/onayla`, { surum: f.surum })).durum, 200);
        return;
      }
      if (adim === 'Y') { await t.o().sahip.sorgu(AYAR_AC, [MALZEME_YOK, '"durdur"', t.yonetici()]); return; }
      const e = isler['ABC'.indexOf(adim[0]!)]!, is = adim.slice(1), [op, n] = is.split(':');
      if (n !== undefined) await t.say(e, Number(n), 0, Number(op));
      else if (is.startsWith('/')) { const yeniKol = await t.kolAyir(e, ROTALAR[rota].length, Number(is.slice(1)), 40); isler.push(yeniKol); await yerlestir(yeniKol); }
      else if (is === 'b') await t.basla(e, 30);
      else if (is.startsWith('!')) await reddedilir(e, Number(is.slice(1)));
      else if (is === 'o') await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay'));
      else if (is === 'S') {
        await sil();
        await eksilt('stok_rezerve', (await t.o().sahip.tek<{ id: number }>('SELECT id FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id = $2 AND uretim_emri_id = $3', [k.ham, statu, e]))!.id);
        if (ikinciler.length === 0) return;
        await eksilt('stok_bakiye', (await t.o().sahip.tek<{ id: number }>('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND konum_id = $2', [k.ikinci, yeniYer(e).konum]))!.id, 2);
        await eksilt('stok_rezerve', (await t.o().sahip.tek<{ id: number }>('SELECT id FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND uretim_emri_id = $2', [k.ikinci, e]))!.id, 2);
      }
      else if (is === '|') await t.bitir(e);
      else if (is === 'dh' || is === 'ds') {
        const sayim = (await t.o().sahip.tek<{ id: number }>('SELECT max(id) AS id FROM uretim_sayimi WHERE emir_id = $1 AND tur::text = $2 AND adet = 1', [e, is === 'dh' ? 'hurda' : 'saglam']))!.id;
        const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(e)}/elle-duzeltme`, { sayimId: sayim, adet: 0, hurdaNedeniId: null, neden: 'ORN düzeltme' });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      }
      else if (is === 'I') {
        const { surum } = (await t.o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e]))!;
        const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(e)}/iptal`, { surum });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      }
      else if (is === '<') {
        const ie = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [e]))!.id;
        const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(e)}/is-emirleri/${String(ie)}/bitisi-geri-al`);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      }
      else if (is.startsWith('=')) await t.say(e, Number(is.slice(1)), 0, 40);
      else if (is === 'G*') {
        const pay = (await t.o().sahip.tek<{ m: number }>('SELECT miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id = $2 AND uretim_emri_id = $3', [k.ham, statu, e]))!.m;
        yolda.push(await yolla(e, pay / Number(birim), k.konum, { istasyonId: yeniYer(e).istasyon }));
      }
      else if (is.startsWith('G')) { yolda.push(await yolla(e, Number(is.slice(1)), depoda.delete(e) ? depo : k.konum, { istasyonId: yeniYer(e).istasyon })); }
      else if (is.startsWith('D')) { await al(await yolla(e, Number(is.slice(1)), k.konum, { konumId: depo }, 'operator')); depoda.add(e); }
      else if (is === 'h') hatalilar.set(e, await t.hatali(e, 1));
      else if (/^[HKR]$/.test(is)) {
        const h = hatalilar.get(e)!;
        await t.karar(h, is === 'H' ? 'hurda' : is === 'K' ? 'kabul' : 'rework');
        if (is === 'R') { await t.makineVer(h.kol); await yerlestir(h.kol); await t.kalaniSay(h.kol, 1); }
      } else await t.sayimYaz(e, Number.parseInt(is, 10), is.endsWith('h') ? 'hurda' : 'saglam');
    };
    t.uyarilar.splice(0);
    for (const adim of sira.split(' ')) await Promise.all(adim.split('~').map(yap));
    await t.o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [MALZEME_YOK]);
    // Dallı rotada öteki dalın parçası gelmiştir: her sırada kendi parçasından düşer.
    const ikinci = await t.o().sahip.sorgu<{ m: number }>('SELECT miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar <> 0', [k.ikinci]);
    const ayrilan = (await t.o().sahip.tek<{ m: number }>('SELECT round(COALESCE(sum(miktar), 0) / $4::numeric, $5::int)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id = $2 AND uretim_emri_id = ANY($3::int[])', [k.ham, statu, isler, birim, hane]))!.m;
    const sonraki = await t.o().sahip.sorgu('SELECT statu_id, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id <> $2 AND miktar <> 0', [k.ham, statu]);
    const yonler = await t.o().sahip.sorgu('SELECT DISTINCT sign(miktar) AS yon FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2', [k.ham, statu]);
    const kapaliyaHam = await t.o().sahip.sorgu('SELECT uretim_emri_id AS emir, miktar FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL AND uretim_emri_id = ANY($2::int[]) AND miktar <> 0', [k.ham, [k.id, ...isler]]);
    const hamLotlari = await t.o().sahip.sorgu<{ m: number }>('SELECT (miktar / $2::numeric)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar <> 0', [k.ham, birim]);
    return { hamLotlari: hamLotlari.map((x) => x.m), hamAra, hamSon: await hamFarki(), kapaliyaHam, ara, son: await yer(), ayrilan, ikinci, sonraki, karsilikli: yonler.length > 1, kabulUyarilari: [...new Set(t.uyarilar.splice(0).flatMap((u) => u.split(/(?<=\.) (?=OP |Önceki )/)).filter((u) => u.includes('düşülmedi')))] };
  };
  for (const s of siralar) test(`${rota}: ${s.ad}`, async () => {
    const { hamLotlari, hamAra, hamSon, kapaliyaHam, ara, son, ayrilan, ikinci, sonraki, karsilikli, kabulUyarilari } = await kos(s);
    if (s.ara !== undefined) assert.deepEqual(ara, s.ara, 'arada parçanın yeri (eski istasyon, yeni istasyon, depo)');
    const eksik = s.eksik ?? 0;
    assert.deepEqual(son, s.son ?? [0, eksik === 0 ? 0 : -eksik, 0], 'sonunda parça kalmaz; eksi yalnız olmayan parça içindir');
    assert.equal(karsilikli, s.karsilikli === true, 'artı ve eksi satır yan yana durmaz');
    if (s.hamAra !== undefined) assert.deepEqual(hamAra, s.hamAra, 'arada hammaddenin değişimi');
    assert.equal(hamSon, s.hamSon ?? 0, 'sonunda hammaddenin değişimi');
    if (s.hamLotlu === true) assert.deepEqual(hamLotlari, Array.from({ length: s.ham! }, () => 1), 'dönen hammadde çıktığı lota döner');
    if (s.ham !== undefined && s.hamAyrili !== true) assert.deepEqual(kapaliyaHam, [], 'dönen hammadde kapalı işe ayrılı kalmaz');
    assert.equal(ayrilan, s.kalan ?? 0, 'işe ayrılı parça kalmaz');
    const ikinciler = ikinci.map((x) => x.m);
    if (s.karsilikli === true) assert.equal(ikinciler.reduce((a, b) => a + b, 0), 0, 'öteki dalın parçası toplamda kalmaz');
    else assert.deepEqual(ikinciler, rota === 'dallı' && eksik > 0 ? [-2 * eksik] : [], 'öteki dalın parçası kalmaz');
    assert.deepEqual(sonraki, [], 'öteki hâllerde parça ve eksi kalmaz');
    if (s.uyari === undefined) assert.deepEqual(kabulUyarilari, [], 'duran parça için "düşülmedi" denmez');
    else {
      // Öteki dalın parçası da istasyonda beklenir: eksiği kendi uyarısıyla gelir.
      const [oteki, kendi] = [kabulUyarilari.filter((u) => u.startsWith('OP 25 ')), kabulUyarilari.filter((u) => !u.startsWith('OP 25 '))];
      assert.deepEqual([kendi.length, oteki.length], [1, rota === 'dallı' && ikinciGelir ? 1 : 0], JSON.stringify(kabulUyarilari));
      assert.match(kendi[0]!, s.uyari);
    }
  });
}
