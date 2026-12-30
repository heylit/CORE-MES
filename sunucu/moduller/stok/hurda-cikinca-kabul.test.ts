// 5571: "Hurda" gibi bırakmayan kararla kapanmış parça stoktan çıkınca, reddedilip yeniden kabul edilen sağlam parçalar kırmızı kalmaz; hurda da serbest
// kalmaz. Hurda ret dışında ayrılmış ya da reddedilmişken sayılmış olabilir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { EtkilenenSecim, EtkilenenSoru } from './etkilenen-cevap-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { BIRAK, type SoyIsi, soyOrtami } from './uygunsuzluk-soy-ortak.test.ts';

const IKI_AYAR = [true, false];
describe('hurda stoktan çıktıktan sonra lotun kabulü (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = soyOrtami('stok_hurda_cikinca_kabul');
  let no = 0;
  const kimlik = (): string => `hc-${String(no += 1)}`;
  const kirmizidan = (adet: number) => (s: EtkilenenSoru): EtkilenenSecim => {
    const x = s.satirlar.find((y) => y.hal === 'kirmizi' && y.parca.endsWith(' bitmiş') && Number(y.enCok) >= adet);
    assert.ok(x, JSON.stringify(s));
    return [{ anahtar: x.anahtar, miktar: String(adet) }];
  };
  // İşin OP 10'da sayılmış 8 parçası. Adımlar: H ayır ve "Hurda" ile kapat, I aynısı "İade" ile, S reddedilenden say ve "Hurda" ile kapat, A ayır, açık kalsın;
  // aH ve aK açığı "Hurda" ya da "Kullan" ile kapatır; B başka nedenle kırmızı; R ret, K kabul, C stoktan çıkış, G son çıkışı geri al.
  const is = async (lotlu: boolean) => {
    const x: SoyIsi = await t.kur(lotlu, { a: 8, sayilan: 8, b: 0 }), kisi = (await t.kisi('yonetici')).id, redler: string[] = [];
    const lotun = { uretimEmriId: x.a.id, isEmriId: await t.isEmriNo(x.a.id, 20), istasyonId: x.a.ist.id, kisiId: kisi };
    const kabuller: { serbest: string; uyari: string | null }[] = [], aciklar: { k: string; g: { lot: string; miktar: number }; surum: number }[] = [];
    const yer = { malzemeId: x.hm, konumId: x.a.ist.konum, partiId: x.ul.parti, statuId: t.statu.get(10)! };
    const kayit = async (n: number, mrb: string | null, kirmizi = false): Promise<void> => {
      const k = kimlik(), g = { lot: x.lt.no, miktar: n }, { surum } = await t.ac(k, g, { sec: kirmizi ? kirmizidan(n) : t.isli(n) });
      if (mrb === null) aciklar.push({ k, g, surum }); else await t.kapandi(k, g, surum, mrb);
    };
    const kapat = async (mrb: string): Promise<void> => { const a = aciklar.shift()!; await t.kapandi(a.k, a.g, a.surum, mrb); };
    const cik = (n: number) => t.istek('yonetici', 'POST', '/stok/cikis', { cikisNedeni: 'fire', aciklama: 'ORN', ...yer, kaliteDurumu: 'red', miktar: String(n) });
    const kabul = async (n: number) => { const c = await t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...lotun, adet: String(n), lotNo: 'ORN-YENI', redler })); kabuller.push(c); return c; };
    const adim = async (o: string): Promise<void> => {
      const n = Number(o.slice(1));
      if (o === 'aH') await kapat('Hurda'); else if (o === 'aK') await kapat(BIRAK);
      else if (o === 'G') {
        const h = (await t.o().vt.tek<{ id: number }>("SELECT max(h.id)::int AS id FROM stok_hareketi h WHERE h.tur = 'cikis' AND h.malzeme_id = $1 AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)", [x.hm]))!.id;
        await t.olur(t.istek('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {}));
      } else if (o[0] === 'H') await kayit(n, 'Hurda'); else if (o[0] === 'I') await kayit(n, 'İade'); else if (o[0] === 'S') await kayit(n, 'Hurda', true);
      else if (o[0] === 'A') await kayit(n, null); else if (o[0] === 'C') await t.olur(cik(n));
      else if (o[0] === 'B') await t.tx((db) => kaliteDegistir(db, kisi, { ...yer, kaynak: 'serbest', hedef: 'red', miktar: BigInt(n) * 1000n, uretimEmriId: null, aciklama: 'ORN' }));
      else if (o[0] === 'R') { redler.push(`ORN-R${String(redler.length)}`); await t.tx((db) => istasyonLotKarari(db, { ...lotun, adet: String(n), karar: 'ret', lotNo: redler.at(-1)! })); }
      else if (o[0] === 'K') await kabul(n); else assert.fail(o);
    };
    return { x, adim, kabul, kabuller, cik, islenen: async (): Promise<number[]> => (await t.stok(x)).islenen };
  };
  // Son hâl [serbest, şartlı, kırmızı].
  const dene = (ad: string, diziler: readonly (readonly [string, number, number])[]): void => {
    test(ad, async () => {
      for (const lotlu of IKI_AYAR) for (const [dizi, serbest, kirmizi] of diziler) {
        const i = await is(lotlu);
        for (const o of dizi.split(' ')) await i.adim(o);
        assert.deepEqual(await i.islenen(), [serbest, 0, kirmizi], `${String(lotlu)} ${dizi}: ${JSON.stringify(i.kabuller)}`);
      }
    });
  };
  dene('hurdalar çıkınca reddedilen sağlamların hepsi kabulle döner; ret, çıkış ve kapanış hangi sırada olursa', [
    ['H3 R5 C3 K5', 5, 0], ['H3 R5 K5 C3', 5, 0], ['H3 C3 R5 K5', 5, 0], ['R5 H3 C3 K5', 5, 0], ['A3 C3 aH R5 K5', 5, 0], ['A3 R5 C3 aH K5', 5, 0], ['I3 R5 C3 K5', 5, 0],
  ]);
  dene('yalnız çıkan kadar düşülür; hurdadan fazla çıkan reddedilendendir', [['H3 R5 C2 K5', 5, 1], ['H3 R5 C4 K5', 4, 0], ['H3 C2 R5 C1 K5', 5, 0], ['H2 H1 R5 C2 K5', 5, 1], ['H2 H1 R5 C3 K5', 5, 0]]);
  dene('geri alınan çıkışın hurdası kabulden önce de sonra da kırmızıdır', [['H3 R5 C3 G K5', 5, 3], ['H3 R5 C3 K5 G', 5, 3]]);
  dene('parça parça kabul ve yeniden ret aynı sonucu verir', [['H3 R5 C3 K2 K3', 5, 0], ['H3 R5 C3 K5 R5 K5', 5, 0], ['H3 R5 K5 C3 R5 K5', 5, 0]]);
  dene('ret dışında ayrılan ile reddedilmişken sayılan hurda aynı çıkıştan bir kez düşer; hurda serbest kalmaz', [
    ['R5 S2 H3 K5', 3, 5], ['R5 S2 H3 C2 K5', 3, 3], ['R5 S2 H3 C3 K5', 3, 2], ['R5 S2 H3 C5 K5', 3, 0], ['H2 R6 S3 C2 K6', 3, 3],
  ]);
  dene('başka nedenle kırmızı çıkışla azalmaz', [['H3 B2 R3 C4 K3', 2, 2], ['B3 R5 C3 K5', 2, 3], ['B2 A3 R6 aH K6', 3, 5]]);

  test('açık kaydın parçası çıksa da kabul lotu bırakmaz, açık uygunsuzluk söylenir', async () => {
    for (const lotlu of IKI_AYAR) {
      const i = await is(lotlu);
      for (const o of ['A3', 'R5', 'C3', 'K5']) await i.adim(o);
      assert.deepEqual([i.kabuller[0]!.serbest, /açık uygunsuzluk/.test(i.kabuller[0]!.uyari ?? '')], ['0', true], String(lotlu));
      assert.deepEqual(await i.islenen(), [0, 0, 5], String(lotlu));
    }
  });
  test('iki kayıt aynı 3 parçada "Hurda" ile kapanınca hurda bir kez sayılır', async () => {
    for (const lotlu of IKI_AYAR) for (const [cikan, kirmizi] of [[0, 3], [3, 0]] as const) {
      const i = await is(lotlu), k = kimlik(), l = kimlik(), g = { lot: i.x.lt.no, miktar: 3 };
      const a = await t.ac(k, g, { sec: t.isli(3) }), b = await t.ac(l, g, { sec: kirmizidan(3) });
      await t.kapandi(k, g, a.surum, 'Hurda');
      await t.kapandi(l, g, b.surum, 'Hurda');
      await i.adim('R5');
      if (cikan > 0) await i.adim(`C${String(cikan)}`);
      assert.deepEqual([(await i.kabul(5)).serbest, await i.islenen()], ['5', [5, 0, kirmizi]], `${String(lotlu)} ${String(cikan)}`);
    }
  });
  // Lot akışı açıkken ayrılan parça kendi lotuna geçer, reddi orada kararıyla kalkmaz (5573).
  test('hatalı parça kararıyla kabulde de hurdalar çıktıysa sağlam parça serbest kalır', async () => {
    for (const cikan of [0, 3]) {
      const i = await is(false), y = await t.kisi('yonetici');
      for (const o of ['H3', 'R5', ...(cikan > 0 ? ['C3'] : [])]) await i.adim(o);
      await t.adimaBasla(i.x.a, 20);
      const { kayitId } = await t.olur(t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(i.x.a.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 5, isEmriId: await t.isEmriNo(i.x.a.id, 20) }));
      assert.equal((await t.tx((db) => hataliKarariVer(db, y, kayitId, { karar: 'kabul', not: 'ORN not', ncrKimlik: null }))).uyari, null, String(cikan));
      assert.deepEqual(await i.islenen(), [5, 0, 3 - cikan], String(cikan));
    }
  });
  test('hurda çıkışı ile kabul aynı anda: hangisi önce yazılırsa yazılsın 5 serbest, kırmızı yok', async () => {
    for (const lotlu of IKI_AYAR) for (let n = 0; n < 3; n += 1) {
      const i = await is(lotlu);
      for (const o of ['H3', 'R5']) await i.adim(o);
      const [, k] = await Promise.all([t.olur(i.cik(3)), i.kabul(5)]);
      assert.deepEqual([k.serbest, await i.islenen()], ['5', [5, 0, 0]], String(lotlu));
    }
  });

  // Model parçaları tek tek tutar; ürünün hesabı kullanılmaz. Kırmızıdan çıkan önce hurdadır.
  test('rastgele sıra: iki tür hurda, ret, kabul, çıkış ve geri alma; serbest ve kırmızı adet modeldeki gibi', async () => {
    for (let tohum = 1; tohum <= 14; tohum += 1) for (const lotlu of IKI_AYAR) {
      let z = tohum * 7919 + 5571;
      const sec = (n: number): number => { z = (z * 48271) % 2147483647; return z % n; };
      const i = await is(lotlu), olaylar: string[] = [], cikislar: { retli: boolean; hurda: boolean }[][] = [];
      let parcalar = Array.from({ length: 8 }, () => ({ retli: false, hurda: false }));
      const serbest = (): typeof parcalar => parcalar.filter((p) => !p.retli && !p.hurda), hurda = (): typeof parcalar => parcalar.filter((p) => p.hurda), saglamRet = (): typeof parcalar => parcalar.filter((p) => p.retli && !p.hurda);
      for (let a = 0; a < 10; a += 1) {
        const olay = 'HSRKCKCG'[sec(8)]!, n = 1 + sec(4), s = serbest(), r = saglamRet(), kirmizi = [...hurda(), ...r];
        if ((olay === 'H' && s.length < n) || (olay === 'S' && (r.length < n || hurda().length > 0)) || (olay === 'R' && s.length === 0) || (olay === 'K' && !olaylar.some((o) => o.startsWith('R'))) || (olay === 'C' && kirmizi.length < n) || (olay === 'G' && cikislar.length === 0)) continue;
        olaylar.push(olay === 'G' ? 'G' : `${olay}${String(n)}`);
        await i.adim(olaylar.at(-1)!);
        if (olay === 'H') for (const p of s.slice(0, n)) p.hurda = true;
        else if (olay === 'S') for (const p of r.slice(0, n)) p.hurda = true;
        else if (olay === 'R') for (const p of s.slice(0, n)) p.retli = true;
        else if (olay === 'K') for (const p of r.slice(0, n)) p.retli = false;
        else if (olay === 'C') { const cikan = kirmizi.slice(0, n); cikislar.push(cikan); parcalar = parcalar.filter((p) => !cikan.includes(p)); }
        else parcalar.push(...cikislar.pop()!);
        assert.deepEqual(await i.islenen(), [serbest().length, 0, parcalar.length - serbest().length], `${String(tohum)} ${String(lotlu)}: ${olaylar.join(' ')}`);
      }
    }
  });
});
