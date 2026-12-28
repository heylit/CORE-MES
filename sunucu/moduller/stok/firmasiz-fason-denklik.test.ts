import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { UretimGirisiCevabi } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5382: firması boş geçilen fasonun stoğu, firması baştan belli olanınkiyle aynıdır. Aynı kayıt sırası iki işte koşar: biri firmalı başlar,
// ötekinin firması sıranın rastgele bir yerinde seçilir. Her adımdan sonra firmadaki, istasyondaki, karantinadaki ve elle verilen aynı olmalıdır.
// Aynı kartın başka işe ait parçası hep aynı konumdadır ve hiç kıpırdamaz. Veriler uydurmadır.
type Olay = { tur: 'gidis' | 'donus' | 'azalt'; adet: number } | { tur: 'karar' };
interface Kurulum { elle: string | null; bicim: 'adet-hasar' | 'karantina' | 'dalli' }
describe('stok: firması boş geçilen fason ile firmalı fason aynı stoğu verir (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_firmasiz_denk');
  t.kanaliAyarla('terminal');
  let firmasizKonum = 0;
  before(async () => {
    await t.karantinaAc();
    firmasizKonum = (await t.o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur, firmasiz_fason) SELECT id, 'FSN-SECILMEDI', 'Fasonda, firma seçilmedi', 'fason', true FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!.id;
  });

  const FASON = { 'adet-hasar': 20, karantina: 20, dalli: 40 } as const;
  const bosalt = (x: FasonIsi) => t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, fason_firmasiz = true WHERE id = $1', [x.isEmriId]);
  async function isAc({ elle, bicim }: Kurulum, firmasiz: boolean): Promise<FasonIsi> {
    const x = await t.isKur({
      kontrol: 'karantina', fasonOp: FASON[bicim], ...(bicim === 'karantina' ? {} : { fasonEk: { donusKontrolu: 'adet_hasar' } }),
      ...(bicim !== 'dalli' ? {} : { adimlar: [
        { op: 10, dal: 'A', oncul: [], ham: '2' }, { op: 20, dal: 'B', oncul: [], ham: '3' }, { op: 30, oncul: [10, 20] }, { op: 40, oncul: [30] }, { op: 50, oncul: [40] },
      ] }),
    });
    if (elle !== null) await t.verildi(x.k, elle);
    if (bicim === 'dalli') for (const op of [10, 20, 30]) await t.say(x.k.id, 9, 0, op);
    else await t.say(x.k.id, 9);
    if (firmasiz) await bosalt(x);
    return x;
  }
  // Başka işin, aynı kart ve hâldeki bir parçası: firmalı işte firmanın, firmasız işte firmasız konumunda.
  async function yabanci(x: FasonIsi, diger: FasonIsi, firmasiz: boolean): Promise<{ parti: number }> {
    const statu = x.k.statuler[(await adimi(x)).opNo / 10 - 2]!;
    const parti = await t.partiAc(x, { emir: diger.k.id });
    const konum = firmasiz ? firmasizKonum : (await t.o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, $1, 'fason', $2 FROM stok_depo ORDER BY id LIMIT 1 RETURNING id", [`ORN-FSN-${String(x.firma)}`, x.firma]))!.id;
    await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', 5, now())", [x.k.ham, konum, parti, statu]);
    return { parti };
  }

  const satir = async (x: FasonIsi) => {
    const c = await t.istek<UretimGirisiCevabi>('yonetici', 'GET', '/stok/uretim-girisi-tablosu?suzgec=hepsi&sayfaBoyu=200');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.satirlar.find((s) => s.emirId === x.k.id)?.operasyonlar ?? [];
  };
  const adimi = async (x: FasonIsi) => (await satir(x)).find((o) => o.isEmriId === x.isEmriId)!;
  const firmasizMi = async (x: FasonIsi) => (await t.o().sahip.tek<{ b: boolean }>('SELECT fason_firmasiz AS b FROM uretim_emirleri_is_emri WHERE id = $1', [x.isEmriId]))!.b;
  // Kayıt ya yazılır ya reddedilir; iki işte de aynı olmalıdır.
  async function uygula(x: FasonIsi, o: Olay): Promise<string> {
    if (o.tur === 'karar') {
      const bekleyen = (await t.o().sahip.tek<{ n: number }>(
        "SELECT (COALESCE(sum(f.adet) FILTER (WHERE f.yon = 'donus'), 0) - COALESCE(i.gkk_kabul_adet, 0))::int AS n FROM uretim_emirleri_is_emri i LEFT JOIN uretim_emirleri_fason_hareketi f ON f.is_emri_id = i.id WHERE i.id = $1 GROUP BY i.id", [x.isEmriId]))!.n;
      if (bekleyen <= 0) return 'karar yok';
      return String((await t.istek('yonetici', 'POST', `/kalite-merkezi/giris/fason/${String(x.isEmriId)}/karar`, { serbest: bekleyen })).durum);
    }
    const a = await adimi(x);
    const degisen = o.tur === 'donus' ? { saglam: { eski: a.saglam, yeni: (a.saglam ?? 0) + o.adet } } : { giden: { eski: a.giden, yeni: Math.max(0, (a.giden ?? 0) + (o.tur === 'gidis' ? o.adet : -o.adet)) } };
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', {
      operasyonlar: [{ isEmriId: x.isEmriId, ...degisen, ...(o.tur !== 'azalt' && await firmasizMi(x) ? { firmasiz: true } : {}) }],
      operatorId: null, tarih: null, neden: 'ORN deneme', hurdaNedeniId: null, onaylanan: [],
    });
    return c.durum === 200 ? 'yazıldı' : `${String(c.durum)} ${c.govde.mesaj ?? ''}`;
  }
  const firmaSec = async (x: FasonIsi): Promise<void> => {
    const { surum, opNo } = (await t.o().sahip.tek<{ surum: number; opNo: number }>('SELECT e.surum, i.op_no AS "opNo" FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [x.isEmriId]))!;
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/uretim-yeri`, { opNo, yer: 'fason', firmaId: x.firma, terminGun: 5, surum });
    assert.ok(c.durum < 300, JSON.stringify(c.govde));
  };
  // Yolda ve fason konumu birlikte "firma"dır: firmasız giden parçanın yolu yoktur.
  const hal = async (x: FasonIsi) => ({
    stok: await t.o().sahip.sorgu(
      `SELECT CASE WHEN k.firma_yeri THEN 'firma' WHEN k.id = $2 THEN 'istasyon' ELSE k.kod END AS yer, split_part(s.kaynak_adim, '-o', 2) AS op, b.kalite_durumu AS kalite, sum(b.miktar)::float8 AS miktar
         FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN recete_rota_statu s ON s.id = b.statu_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [x.k.ham, x.k.konum]),
    elle: await t.elleKalan(x),
    satir: (await satir(x)).map((o) => [o.gelen, o.giden, o.saglam, o.hurda, o.durum]),
  });
  const firmasizdaki = async (x: FasonIsi) => (await t.o().sahip.sorgu<{ p: number; m: number }>('SELECT parti_id::int AS p, miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0', [x.k.ham, firmasizKonum])).map((b) => [b.p, b.m]);

  async function karsilastir(k: Kurulum, olaylar: readonly Olay[], secim: number): Promise<string[]> {
    const [firmali, firmasiz] = [await isAc(k, false), await isAc(k, true)];
    await yabanci(firmali, firmasiz, false);
    const { parti } = await yabanci(firmasiz, firmali, true);
    const sonuclar: string[] = [];
    for (const [i, o] of olaylar.entries()) {
      if (i === secim) { await firmaSec(firmasiz); assert.deepEqual(await firmasizdaki(firmasiz), [[parti, 5]], 'yalnız bu işin parçası geçer'); }
      const [a, b] = [await uygula(firmali, o), await uygula(firmasiz, o)];
      assert.equal(b, a, `${String(i)}. kayıt: ${JSON.stringify(o)}`);
      assert.deepEqual(await hal(firmasiz), await hal(firmali), `${String(i)}. kayıttan sonra: ${JSON.stringify(o)} (${a})`);
      sonuclar.push(a);
    }
    if (secim >= olaylar.length) await firmaSec(firmasiz);
    assert.deepEqual([await hal(firmasiz), await firmasizdaki(firmasiz)], [await hal(firmali), [[parti, 5]]]);
    return sonuclar;
  }

  // Gidişin stoktan taşınamayan bir parçası (firma seçilmeden önce yazılmış) sonraki dönüşte elle verilenden bir kez tamamlanır.
  for (const firmasiz of [false, true]) test(`Ş3, R1: 5 gitti, stoktan 4 taşındı, 2 döndü, ${firmasiz ? 'firma seçildi, ' : ''}3 döndü: elle verilenden yalnız 1 parça girer`, async () => {
    const x = await isAc({ elle: '10', bicim: 'adet-hasar' }, firmasiz);
    assert.equal(await uygula(x, { tur: 'gidis', adet: 4 }), 'yazıldı');
    // Tablo eksik gidişi yazmaz; eski kayıt gibi, stoktan taşınmamış bir adetlik gidiş.
    await t.o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id, zaman, firmasiz) VALUES ($1, 'gidis', 1, $2, now(), $3)", [x.isEmriId, t.yonetici(), firmasiz]);
    assert.equal(await uygula(x, { tur: 'donus', adet: 2 }), 'yazıldı');
    if (firmasiz) await firmaSec(x);
    assert.equal(await uygula(x, { tur: 'donus', adet: 3 }), 'yazıldı');
    assert.deepEqual([(await hal(x)).stok.filter((s) => (s as { yer: string }).yer === 'firma'), await t.elleKalan(x)], [[], 5]);
  });

  // Tekrarlanabilir üreteç: düşen tohum tek başına yeniden koşar.
  const uretec = (tohum: number) => { let s = tohum * 2654435761 >>> 0; return (n: number): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor(s / 4294967296 * n); }; };
  const [ilk, adet] = [Number(process.env['TMIV2_DENEME_TOHUM'] ?? 1), Number(process.env['TMIV2_DENEME_SAYISI'] ?? 12)];
  let yazilan = 0;
  for (let tohum = ilk; tohum < ilk + adet; tohum += 1) test(`tohum ${String(tohum)}`, async () => {
    const r = uretec(tohum);
    const k: Kurulum = { elle: [null, '45', '10', '7'][r(4)]!, bicim: (['adet-hasar', 'karantina', 'dalli'] as const)[tohum % 3]! };
    const olaylar: Olay[] = [{ tur: 'gidis', adet: 3 + r(4) }];
    for (let i = 0; i < 6; i += 1) {
      const z = r(10);
      olaylar.push(z < 3 ? { tur: 'gidis', adet: 1 + r(4) } : z < 7 ? { tur: 'donus', adet: 1 + r(4) } : z < 9 || k.bicim !== 'karantina' ? { tur: 'azalt', adet: 1 + r(3) } : { tur: 'karar' });
    }
    if (k.bicim === 'karantina') olaylar.push({ tur: 'karar' });
    yazilan += (await karsilastir(k, olaylar, 1 + r(olaylar.length))).filter((s) => s === 'yazıldı').length;
  });
  test('üreteç boşa koşmaz: tohum başına ortalama en az üç kayıt yazılır', () => { assert.ok(yazilan >= adet * 3, String(yazilan)); });
});
