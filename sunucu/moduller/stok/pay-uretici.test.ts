import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { payTemizliginiDurdur } from '#cekirdek/test-pay.ts';
import { binde } from './kurallar.ts';
import { payKiyasla } from './pay-acilis-kurallar.ts';
import { payAilesi } from './servis/pay.ts';
import { ekrandakiPaylar, malzemeyiAc } from './servis/pay-acilis.ts';
import * as paySorgulari from './sorgular/pay/sorgular.ts';
import { durumUreticiOrtami, elleSenaryo, senaryoUret, type Senaryo } from './durum-uretici-ortak.test.ts';

// 5247 T1, T4: parçanın sahibi kaydı açıkken, her işlemden sonra yeniden açılırken ve kapalıyken aynı sıra aynı satırları bırakır (K1); her işlemden sonra kayıt
// ekranla aynıdır, fark varsa nedeni bilinir (K3, K4). Uzun arama elle koşulur: TMIV2_STOK_URETICI_TOHUM ilk tohum, _ADET tohum sayısı.
const ilk = Number(process.env['TMIV2_STOK_URETICI_TOHUM'] ?? '0'), tohumSayisi = Number(process.env['TMIV2_STOK_URETICI_ADET'] ?? '10');
const KAPALI = ['kesir', 'dalKolu', 'darFazla'];
const NOBET: Senaryo[] = [
  ...[5, 10, 27, 51, 67].map((t) => senaryoUret(t, { kapali: KAPALI })),
  elleSenaryo({ adet: 4 }, ['kol 0 1', 'kolIptal 0 0', 'say 0 0', 'kol 0 0', 'say 0 0']),
  elleSenaryo({ adet: 4 }, ['hatali 0 1', 'karar 0 2', 'say 1 0', 'bitir 0 0', 'hepsiHatali 1 0', 'karar 0 4']),
  elleSenaryo({ adet: 4, fason: true }, ['say 0 0', 'bitir 0 0', 'gidis 0 0', 'gidisDuzelt 0 0', 'donus 0 0']),
  elleSenaryo({ adet: 4, komsu: true }, ['say 0 0', 'bitir 0 0', 'kol 0 1', 'kolIptal 0 0'], 3),
];

describe('5247 parçanın sahibi: üretilen sıralar (gerçek PostgreSQL)', () => {
  const farklar: string[] = [];
  const siniflar = new Map<string, number>();
  let satir = 0, ayni = 0, geriAlinan = 0;
  const gozcu = (ortam: () => ReturnType<typeof durumUreticiOrtami>, yenidenAc: boolean) => async ({ islem }: { islem: string }): Promise<void> => {
    const { vt } = ortam().ortam.o();
    await vt.tx(async (db) => {
      for (const m of await paySorgulari.acikMalzemeler(db)) {
        const ekran = await ekrandakiPaylar(db, m), kayit = (await paySorgulari.malzemeninButunPaylari(db, m)).map((p) => ({ ...p, miktar: binde(p.miktar) }));
        const k = payKiyasla(ekran, kayit, await payAilesi(db, [...ekran, ...kayit].map((p) => p.emirId)));
        satir += k.satir;
        ayni += k.ayni;
        for (const f of k.farklar) siniflar.set(f.sinif, (siniflar.get(f.sinif) ?? 0) + 1);
        for (const f of k.farklar) if (f.sinif === 'farkli') farklar.push(`${islem}: ${JSON.stringify(f, (_a, v: unknown) => (typeof v === 'bigint' ? Number(v) / 1000 : v))}`);
        if (!yenidenAc) continue;
        await paySorgulari.payKapat(db, m, 'kilit');
        await malzemeyiAc(db, m);
      }
      // Açılıştan önceki hareketin geri alınması kaydı kapatır; açılmazsa sıranın kalanı ölçülmez.
      if (yenidenAc) for (const { m } of await db.sorgu<{ m: number }>("SELECT malzeme_id AS m FROM stok_pay_acilis WHERE malzeme_id IS NOT NULL GROUP BY 1 HAVING bool_and(kapanis IS NOT NULL) AND bool_or(kapanis_nedeni = 'eski-geri-alma')")) {
        geriAlinan += 1;
        await malzemeyiAc(db, m);
      }
    });
  };
  const acik = durumUreticiOrtami('stok_pay_uretici_a', gozcu(() => acik, false));
  const yeniden = durumUreticiOrtami('stok_pay_uretici_y', gozcu(() => yeniden, true));
  const kapali = durumUreticiOrtami('stok_pay_uretici_k');
  before(() => payTemizliginiDurdur(yeniden.ortam.o().sahip));
  // Kimlikler de aynıdır: üç veritabanında aynı sıra koşar. Yalnız saat, rastgele kimlik ve veritabanının işlem numarası karşılaştırılmaz.
  const satirlar = async (u: typeof acik): Promise<string[]> => {
    const { sahip } = u.ortam.o();
    const tablolar = await sahip.sorgu<{ t: string; dis: string[] }>(
      `SELECT c.table_name AS t, COALESCE(array_agg(c.column_name::text) FILTER (WHERE c.data_type LIKE 'timestamp%' OR c.data_type = 'uuid' OR c.column_name = 'islem_kimligi'), '{}') AS dis
         FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
        WHERE c.table_schema = current_schema() AND (c.table_name LIKE 'stok\\_%' OR c.table_name LIKE 'logo\\_%' OR c.table_name = 'uretim_sayimi') AND c.table_name NOT LIKE 'stok\\_pay%' GROUP BY 1 ORDER BY 1`);
    const l: string[] = [];
    for (const { t, dis } of tablolar) l.push(...(await sahip.sorgu<{ s: string }>(`SELECT (to_jsonb(x) - $1::text[])::text AS s FROM ${t} x ORDER BY 1`, [dis])).map((x) => `${t} ${x.s}`));
    return l;
  };
  for (const [i, s] of (ilk > 0 ? Array.from({ length: tohumSayisi }, (_, n) => senaryoUret(ilk + n, { kapali: KAPALI })) : NOBET).entries()) test(`sıra ${String(i + 1)}, tohum ${String(s.tohum)}`, async () => {
    farklar.splice(0);
    await kapali.ortam.o().sahip.sorgu('SELECT stok_pay_durum(false)');
    // Sırayla: açılıştaki kontrol modeli süreçte tektir, aynı anda açılan işler birbirininkini değiştirir.
    const a = await acik.kos(s), y = await yeniden.kos(s), k = await kapali.kos(s);
    const ek = `tohum ${String(s.tohum)} ${JSON.stringify(s.kurulum)}\n${a.iz.join('\n')}`;
    assert.deepEqual([a.bulgu, y.bulgu, k.bulgu], [null, null, null], ek);
    assert.deepEqual(farklar, [], ek);
    const beklenen = await satirlar(kapali);
    for (const u of [acik, yeniden]) {
      const olan = await satirlar(u);
      assert.deepEqual([olan.filter((x) => !beklenen.includes(x)), beklenen.filter((x) => !olan.includes(x))], [[], []], ek);
    }
  });
  test('karşılaştırılan satırların en az onda dokuzu ekranla aynıdır; ötekilerin nedeni bilinir', (c) => {
    c.diagnostic(`${String(satir)} satır, ${String(ayni)} aynı; ${String(geriAlinan)} kez geri almadan sonra açıldı; ${[...siniflar].map(([ad, n]) => `${ad} ${String(n)}`).join(', ')}`);
    assert.ok(ayni * 10 >= satir * 9, `${String(ayni)} / ${String(satir)}`);
  });
});
