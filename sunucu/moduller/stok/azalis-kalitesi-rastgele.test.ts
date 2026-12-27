// 5345: sayım, azaltma, karar, gönderim, teslim alma ve geri çekme rastgele sırada. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';

const SIRA = 16;
describe('sayı azaltmada parçanın kalitesi, rastgele sıra (5345; gerçek PostgreSQL)', () => {
  const { alindi, basla, denge, dus, ekle, emirAc, gonder, istek, kisi, makineEkle, o, olur, statu, tx, yeniFreze, yer } = ayrilanParcaOrtami('ak_rastgele');
  type Hal = Record<'bekleyen' | 'red' | 'serbest', number>;
  for (let tohum = 1; tohum <= SIRA; tohum += 1) test(`sıra ${String(tohum)}: azaltma reddedilmiş parçayı azaltmaz; her kalitede sayılan ile stoktaki aynı kalır`, async () => {
    let s = tohum * 7919;
    const r = (n: number): number => { s = (s * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((s / 2_147_483_648) * n); };
    const birim = ['1', '0.5', '0.3333', '2.5'][tohum % 4]!, b = Number(birim), pay = birim === '0.3333' ? 0.05 : 0.0001;
    const iz: string[] = [birim];
    await yeniFreze();
    const e = await emirAc(60, { birim });
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: '60', konumId: e.ist.konum }] }));
    const lot2 = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
    const komsu = await emirAc(60, { birim, ist: { ...e.ist, makine: await makineEkle(e.ist.id) }, parti: e.parti });
    await basla(e.id);
    await basla(komsu.id);
    const [op, yonetici] = [await kisi('operator'), await kisi('yonetici')];
    const kartlar = [undefined, (await olur(istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e.id, partiId: lot2 }))).refakat.id];
    const bekleyenSay = (id: number, adet: number, refakatPartisiId?: number) => tx((db) => emirSayim(db, op, id, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId }), { kararBekliyor: true }));
    const stok = async (): Promise<Hal> => (await o().vt.tek<Hal>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE kalite_durumu = 'karar_bekliyor'), 0)::float AS bekleyen, COALESCE(sum(miktar) FILTER (WHERE kalite_durumu = 'red'), 0)::float AS red,
              COALESCE(sum(miktar) FILTER (WHERE kalite_durumu = 'serbest'), 0)::float AS serbest FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2`, [yer.hm, statu.get(10)]))!;
    const sayilan = async (): Promise<Hal> => (await o().vt.tek<Hal>(
      `SELECT COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor'), 0)::int AS bekleyen, COALESCE(sum(adet) FILTER (WHERE tur = 'red'), 0)::int AS red,
              COALESCE(sum(adet) FILTER (WHERE tur = 'saglam'), 0)::int AS serbest FROM uretim_sayimi WHERE emir_id = ANY($1)`, [[e.id, komsu.id]]))!;
    const yolda: { t: Awaited<ReturnType<typeof gonder>>; adet: number }[] = [];
    await bekleyenSay(komsu.id, 1 + r(3));
    await bekleyenSay(e.id, 2 + r(4));
    await tx((db) => kararliSayimiSonuclandir(db, yonetici.id, e.id, 'ret'));
    // Yapılamayacak hamle seçilmez: azaltma sayılanı, gönderim istasyonda duranı aşmaz.
    const kendi = async () => (await o().vt.tek<Record<'b' | 's', number>>(
      `SELECT COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor'), 0)::int AS b, COALESCE(sum(adet) FILTER (WHERE tur = 'saglam'), 0)::int AS s FROM uretim_sayimi WHERE emir_id = $1`, [e.id]))!;
    const duranlar = () => o().vt.sorgu<{ parti: number; kalite: 'karar_bekliyor' | 'serbest'; adet: number }>(
      `SELECT * FROM (SELECT b.parti_id::int AS parti, b.kalite_durumu AS kalite, floor((b.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id
          AND t.parti_id = b.parti_id AND t.statu_id = b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0)) / $4::numeric + 0.01)::int AS adet
         FROM stok_bakiye b WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.konum_id = $3 AND b.kalite_durumu <> 'red' AND b.miktar > 0) x WHERE adet > 0 ORDER BY 1, 2`, [yer.hm, statu.get(10), e.ist.konum, birim]);
    for (let i = 0; i < 14; i += 1) {
      const once = await stok(), sayi = await kendi(), l = await duranlar(), kart = kartlar[r(2)], secilen = r(12), n = 1 + r(3);
      const z = (secilen >= 3 && secilen < 6 && sayi.b === 0) || (secilen >= 6 && secilen < 8 && sayi.s === 0) || (secilen >= 8 && secilen < 10 && l.length === 0) || (secilen === 10 && yolda.length === 0) ? 0 : secilen;
      const [nb, ns, satir] = [1 + r(Math.max(sayi.b, 1)), 1 + r(Math.max(sayi.s, 1)), l[r(Math.max(l.length, 1))]];
      const hamle: { ad: string; yap: () => Promise<unknown>; azaltma?: true } =
        z < 3 ? { ad: `+${String(n)}`, yap: () => bekleyenSay(e.id, n, kart) }
          : z < 6 ? { ad: `-${String(nb)}b`, yap: () => bekleyenSay(e.id, -nb, r(3) === 0 ? kart : undefined), azaltma: true }
            : z < 8 ? { ad: `-${String(ns)}s`, yap: () => dus(e.id, ns), azaltma: true }
              : z < 10 ? { ad: `gonder${String(satir!.kalite)}`, yap: async () => {
                const adet = 1 + r(satir!.adet);
                yolda.push({ t: await gonder({ ...e, parti: satir!.parti }, Number((adet * b).toFixed(3)), { kaliteDurumu: satir!.kalite }), adet });
              } }
                : z < 11 ? { ad: 'teslim', yap: async () => {
                  const y = yolda.pop();
                  if (y === undefined) return;
                  if (r(3) === 0) await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(y.t.id)}/iptal-et`, { surum: y.t.surum }));
                  else await alindi(y.t, ((r(3) === 0 ? 1 : y.adet) * b).toFixed(3));
                } }
                  : { ad: 'karar', yap: () => tx((db) => kararliSayimiSonuclandir(db, yonetici.id, e.id, r(2) === 0 ? 'onay' : 'ret')) };
      const uyari = await hamle.yap().then((c) => (c as { uyari?: string | null } | undefined)?.uyari ?? null, (x: Error) => { iz.push(`(x ${x.message.slice(0, 60)})`); return null; });
      iz.push(hamle.ad);
      const simdi = await stok(), adet = await sayilan(), m = iz.join(' ');
      if (hamle.azaltma === true) assert.ok(simdi.red >= once.red - 0.0001, `red azaldı: ${m}`);
      // Karar yoldaki teslimi bölmez, çeviremediğini söyler; o andan sonra stok sayımı izlemez.
      if (uyari !== null) break;
      for (const k of ['bekleyen', 'red', 'serbest'] as const) assert.ok(Math.abs(simdi[k] - adet[k] * b) <= pay, `${k} stokta ${String(simdi[k])}, sayılan ${String(adet[k] * b)}: ${m}`);
    }
    await denge();
  });
});
