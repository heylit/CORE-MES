// 5345: sayım, azaltma, karar, gönderim, teslim alma ve geri çekme rastgele sırada. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

const SIRA = 16;
describe('sayı azaltmada parçanın kalitesi, rastgele sıra (5345; gerçek PostgreSQL)', () => {
  const { alindi, basla, denge, dus, ekle, emirAc, gonder, istek, kisi, makineEkle, o, olur, say, statu, tx, yeniFreze, yer } = ayrilanParcaOrtami('ak_rastgele');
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
  // Kalite elle ve başka işin adıyla değişince kimin parçası olduğu bilinmez; yine de geçen azaltma eksik kalmaz.
  for (let tohum = 1; tohum <= SIRA; tohum += 1) test(`sıra ${String(tohum)}: kalitesi elle değişen ortak lotta geçen azaltma tam düşer`, async () => {
    let s = tohum * 6101;
    const r = (n: number): number => { s = (s * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((s / 2_147_483_648) * n); };
    const iz: string[] = [];
    await yeniFreze();
    const a = await emirAc(60);
    const c = await emirAc(60, { ist: { ...a.ist, makine: await makineEkle(a.ist.id) }, parti: a.parti });
    const y = await kisi('yonetici');
    for (const e of [a, c]) { await basla(e.id); await say(e.id, 3 + r(4)); }
    const toplam = async () => (await o().vt.tek<{ stok: number; sayilan: number }>(
      `SELECT (SELECT COALESCE(sum(miktar), 0)::float FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2) AS stok,
              (SELECT COALESCE(sum(adet), 0)::int FROM uretim_sayimi WHERE emir_id = ANY($3::int[])) AS sayilan`, [yer.hm, statu.get(10), [a.id, c.id]]))!;
    const duran = () => o().vt.sorgu<{ kalite: 'serbest' | 'red' | 'sartli'; adet: number }>(
      'SELECT kalite_durumu AS kalite, miktar::int AS adet FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND konum_id = $3 AND miktar > 0 ORDER BY 1', [yer.hm, statu.get(10), a.ist.konum]);
    for (let i = 0; i < 12; i += 1) {
      const e = r(2) === 0 ? a : c, ad = e === a ? 'a' : 'c', l = await duran(), satir = l[r(Math.max(l.length, 1))], z = r(10), adet = satir === undefined ? 0 : 1 + r(satir.adet);
      const sayi = (await o().vt.tek<{ n: number }>("SELECT COALESCE(sum(adet) FILTER (WHERE tur = 'saglam'), 0)::int AS n FROM uretim_sayimi WHERE emir_id = $1", [e.id]))!.n;
      if (z < 2 || satir === undefined) { iz.push(`${ad}+1`); await say(e.id, 1); } else if (z < 5) {
        const hedef = (['serbest', 'red', 'sartli'] as const).filter((k) => k !== satir.kalite)[r(2)]!, isim = [a.id, c.id, null][r(3)]!;
        iz.push(`${satir.kalite}>${hedef} ${String(adet)} ${isim === a.id ? 'a' : isim === c.id ? 'c' : 'adsız'}`);
        await tx((db) => kaliteDegistir(db, y.id, { malzemeId: yer.hm, konumId: a.ist.konum, partiId: a.parti, statuId: statu.get(10)!, kaynak: satir.kalite, hedef, miktar: BigInt(adet) * 1000n, uretimEmriId: isim, aciklama: 'ORN düzeltme' }));
      } else if (z < 6) {
        if (satir.kalite !== 'serbest') continue;
        const adsiz = r(3) === 0;
        iz.push(`${adsiz ? 'adsız' : ad} gönder ${String(adet)}`);
        const gonderilen = await gonder(e, adet, { ...(adsiz && { uretimEmriId: null }) }).catch((x: Error) => { iz.push(`(x ${x.message.slice(0, 50)})`); return null; });
        if (gonderilen !== null) await alindi(gonderilen, adet);
      } else if (sayi > 0) {
        const n = 1 + r(sayi);
        iz.push(`${ad}-${String(n)}`);
        await dus(e.id, n).catch((x: Error) => { assert.match(x.message, /OP 10: /u, iz.join(' ')); iz.push('(x)'); });
      }
      const t = await toplam();
      assert.equal(t.stok, t.sayilan, iz.join(' '));
    }
    await denge();
  });
});
