// 5511 S25, S30: rastgele üretilmiş sabit diziler. Aynı olaylar iki düzende uygulanır; her olaydan sonra ham maddenin, operasyonların ve ürünün hâlleri ile ileti
// aynıdır. Ayrıca her olayda girdi önce sağlamdan, sonra bekleyenden, en son kırmızıdan alınır ve harcanan ham madde sayılan adet kadardır. Olayların yazılışı
// bas-operasyon-ortak.test.ts'tedir; hâller [serbest, bekleyen, red].
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { alisSirasiOrtami } from './alis-sirasi-ortak.test.ts';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';

const UC_OPERASYON = [
  '10?5 10+9 20h1 10ret 10+6 20h1 20?3 20+2 30+1 20h1 10?5 20onay 20h1',
  '10?5 10h1 10+5 10+6 10+9 20?3 20+2 30h1 30+4 20+4 30+4 20+5 30+5',
  '10?3 10+9 10+9 20+8 30+5 20?3 20+9 20+1 20-1 30+5 30+3 10+6 30+4',
  '10?4 10+7 10-1 20?3 20+2 30+5 20onay 10h1 30-1 30+1 10+9 20+8 20?1',
  '10h1 10?3 10+9 20+4 20?4 10+3 20ret 20?2 20h1 30+1 20+2 10ret 20+1',
  '10?3 20+1 10ret 10+1 10-1 10+8 20?5 20+5 30h1 10+9 30+4 10+4 30+4',
];
const IKI_OPERASYON = [
  '10?4 20+1 20-1 10+3 10+9 10+5 20h1 20+1 20+4 20+4 20+3',
  '10?2 10+6 10+5 20+2 10-1 20+7 20+2 10+7 20h1 20+4 10-1',
  '10?4 10+3 20+4 10+5 20+1 20+3 20+3 20h1 10+3 10+7 10+9',
  '10?4 10ret 10+5 20+5 20-1 10h1 20+2 10+3 20+1 20+1 10?3',
];
// Ham maddesi OP 20'de olan iş; sayımı azaltılıp yeniden girilenler sondadır.
const HAMMADDESI_IKINCIDE = [
  '10?4 20?1 20+2 10+4 10+8 20+1 30+3 20+6 20ret 20+2 30+2 10+4 20+5',
  '10?4 10+1 20+3 30+1 30+2 10+5 20+2 10+6 30+2 20?2 20h1 20+6 30+7',
  '10?4 20?1 30h1 10+9 20ret 10+1 20?1 20+1 10+3 30h1 20+1 30+1 10onay',
  '10?3 10+8 20h1 20h1 10+8 20+4 20?2 30+6 20h1 10ret 20onay 20?3 30h1',
  '10?4 20+4 10ret 20-4 10?3 20+7 30+3 10onay 20-3 20+3 30+4',
  '10?4 10+16 20+20 10ret 20-20 20+20 30+18 30-18 20-2 20+2 30+20',
];

describe('5511 girdinin sırası, rastgele diziler (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = alisSirasiOrtami('stok_alis_sirasi_rastgele');
  const toplam = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0);
  // İstasyonda hiçbir işe verilmemiş, reddedilmiş on parçalık başka lot durur: sayımın harcadığı ham maddeyi bozmaz, işin kendi ham maddesi varken alınmaz.
  const uygula = async (is: BasIsi, hamOpu: number, dizi: string): Promise<unknown[]> => {
    await t.ayarla('stok.uretim-lotu-akisi', null);
    const e = await t.ac(is), iz: unknown[] = [];
    await t.kirmiziLot(10);
    const baska = await t.ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [t.yer.hm]);
    const lotta = async (parti: number): Promise<number> => (await t.o().vt.tek<{ m: number }>('SELECT coalesce(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE parti_id = $1 AND statu_id IS NULL', [parti]))!.m;
    const hal = async (): Promise<number[][]> => Promise.all([null, 10, 20].map(async (op) => (await t.halde(op)).slice(0, 3)));
    let onceki = await hal(), hamdan = toplam(onceki[0]!);
    for (const olay of dizi.split(' ')) {
      const ileti = await t.yurut(e, olay), simdi = await hal(), m = /^(\d+)([+?h-])(\d+)$/.exec(olay);
      if (m !== null) {
        const op = Number(m[1]), adet = m[2] === '-' ? -Number(m[3]) : Number(m[3]);
        if (op === hamOpu) hamdan -= adet;
        else if (adet > 0) {
          let kalan = adet;
          const beklenen = onceki[op / 10 - 1]!.map((n) => { const alinan = Math.min(n, kalan); kalan -= alinan; return n - alinan; });
          if (op > hamOpu) assert.deepEqual(simdi[op / 10 - 1], beklenen, `${dizi} | ${olay}: sıra`);
        }
      }
      assert.equal(toplam(simdi[0]!), hamdan, `${dizi} | ${olay}: harcanan ham madde`);
      if (await lotta(e.parti) > 0) assert.equal(await lotta(baska), 10, `${dizi} | ${olay}: başka lotun kırmızısı`);
      iz.push([olay, simdi, await t.urun(e), ileti]);
      onceki = simdi;
    }
    return iz;
  };
  const ikiDuzende = async (diziler: readonly string[], hamOpu: number, a: BasIsi, b: BasIsi): Promise<void> => {
    for (const d of diziler) assert.deepEqual(await uygula(b, hamOpu, d), await uygula(a, hamOpu, d), d);
  };

  test('S25: üç operasyonlu iş; lot akışı kapalı ve aynı istasyon ile lot akışı açık ve ayrı istasyon', () =>
    ikiDuzende(UC_OPERASYON, 10, { es: true }, { es: true, lotlu: true, ayri: true }));
  test('S25: iki operasyonlu iş; lot akışı kapalı ve ayrı istasyon ile lot akışı açık ve aynı istasyon', () =>
    ikiDuzende(IKI_OPERASYON, 10, { es: true, adimlar: 2, ayri: true }, { es: true, adimlar: 2, lotlu: true }));
  test('S25, S30: ham maddesi OP 20\'de olan iş; lot akışı kapalı ile açık', () => ikiDuzende(HAMMADDESI_IKINCIDE, 20, {}, { lotlu: true }));
  test('S27: defter ve parça geçişi tutar', () => t.tutarli(false));
});
