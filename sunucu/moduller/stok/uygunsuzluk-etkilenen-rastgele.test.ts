import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { EtkilenenSecim, EtkilenenSoru } from './etkilenen-cevap-ortak.test.ts';
import { uygunsuzlukAyirmalari } from './disari.ts';
import { etkilenenOrtami } from './uygunsuzluk-etkilenen-ortak.test.ts';

// 5385 G18: sayım, ilk parça kararı, azaltma, hurda çıkışı ile parça seçerek açılan, artırılan, kapanan ve silinen uygunsuzluklar rastgele sırayla.
// Pencerede hazır yazan adet, kontrolü beklenenin yarısı bırakılır. Tohumların çoğu, kodlarken bir hatayı bulan ya da bir bozmayı yakalayan sıradır.
describe('Etkilenen parça seçimi rastgele sırayla (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { baslayan, bekler, cikis, dene, denge, dus, ilkParca, kapanisSorusu, kapat, lotNo, o, say, sil, tx, yeniFreze } = etkilenenOrtami('stok_etkilenen_rastgele');
  const LOT = 40, EN_COK = 24;
  type Hal = 'acik' | 'hurda' | 'tamir' | 'yeniden' | 'silindi';
  const topla = (l: readonly number[]): number => l.reduce((t, m) => t + m, 0);

  const yurut = async (tohum: number): Promise<void> => {
    let x = tohum * 7919;
    const zar = (n: number): number => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return Math.floor((x / 2147483648) * n); };
    await yeniFreze();
    const e = await baslayan(), lot = await lotNo(e.parti), yapilan: string[] = [];
    const kayitlar = new Map<string, { hal: Hal; miktar: number }>();
    let saglam = 4, bekleyen = 0, ret = 0, cikan = 0, siradaki = '';
    await say(e.id, saglam);

    const bakiye = (): Promise<{ konumId: number; statuId: number | null; kalite: string; miktar: number }[]> => o().vt.sorgu(
      `SELECT konum_id AS "konumId", statu_id AS "statuId", kalite_durumu AS kalite, miktar::float AS miktar FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0 ORDER BY id`, [e.parti]);
    const sec = (s: EtkilenenSoru): EtkilenenSecim => {
      let kalan = Number(s.miktar);
      const l = s.satirlar.filter((y) => !['yolda', 'kendi', 'hatali'].includes(y.hal)), bas = zar(l.length);
      return [...l.slice(bas), ...l.slice(0, bas)].flatMap(({ anahtar, enCok }) => {
        const m = Math.min(kalan, zar(3) === 0 ? zar(Number(enCok) + 1) : Number(enCok));
        kalan -= m;
        return m > 0 ? [{ anahtar, miktar: String(m) }] : [];
      });
    };
    const kaydet = async (kimlik: string, miktar: number, alanlar: Record<string, unknown>): Promise<void> => {
      let c = await dene(kimlik, { ...alanlar, miktar });
      if (c.soru !== null) c = await dene(kimlik, { ...alanlar, miktar }, sec(c.soru));
      assert.equal(c.durum, 200, c.mesaj);
      kayitlar.set(kimlik, { hal: 'acik', miktar });
    };
    const acik = (): string[] => [...kayitlar].filter(([, k]) => k.hal === 'acik').map(([k]) => k);
    const birAcik = (): string | undefined => acik()[zar(acik().length)];
    // Kontrolü beklenen adet hazır yazmaz: çıkışı ayırt edilemeyen düşülür, kalanın yarısı geçmiş sayılır.
    const hazir = (p: { redMiktar: string; onerilen?: string; notlar?: string[] }): string => {
      if (p.onerilen !== '') return p.onerilen ?? p.redMiktar;
      const belirsiz = Number(/^Lottan çıkan (\d+)/.exec((p.notlar ?? []).find((n) => n.startsWith('Lottan çıkan')) ?? '')?.[1] ?? 0);
      return String(Math.floor(Math.max(0, Number(p.redMiktar) - belirsiz) / 2));
    };
    const kapa = (hal: Hal, mrb: string) => async (): Promise<string | null> => {
      const k = birAcik();
      if (k === undefined) return null;
      const sorular = hal === 'hurda' ? [] : await kapanisSorusu(k, mrb);
      if (hal === 'hurda' || sorular.length > 0) await kapat(k, mrb, sorular.map((p) => ({ partiId: p.partiId, miktar: hazir(p) })));
      kayitlar.get(k)!.hal = hal;
      return `${mrb} ${k}`;
    };
    const olaylar: Record<string, () => Promise<string | null>> = {
      say: async () => { const n = 1 + zar(4); if (saglam + bekleyen + ret + n > EN_COK) return null; await say(e.id, n); saglam += n; return `say ${n}`; },
      bekler: async () => { const n = 1 + zar(4); if (saglam + bekleyen + ret + n > EN_COK) return null; await bekler(e, n); bekleyen += n; return `bekler ${n}`; },
      azalt: async () => { if (cikan > 0 || saglam < 2) return null; const n = 1 + zar(saglam - 1); await dus(e.id, n); saglam -= n; return `azalt ${n}`; },
      karar: async () => { if (bekleyen === 0) return null; const k = zar(2) === 0 ? 'onay' : 'ret'; await ilkParca(e, k); if (k === 'ret') ret += bekleyen; else saglam += bekleyen; bekleyen = 0; return k; },
      ac: async () => { if (acik().length > 2) return null; const k = `orn-${tohum}-${kayitlar.size}`, n = 1 + zar(8); await kaydet(k, n, { lot }); return `aç ${k} ${n}`; },
      artir: async () => { const k = birAcik(); if (k === undefined) return null; const n = kayitlar.get(k)!.miktar + 1 + zar(4); await kaydet(k, n, {}); return `artır ${k} ${n}`; },
      sil: async () => { const k = birAcik(); if (k === undefined) return null; await sil(k); kayitlar.get(k)!.hal = 'silindi'; return `sil ${k}`; },
      hurdaCikis: async () => {
        const l = (await bakiye()).filter((b) => b.kalite === 'red');
        if (l.length === 0 || cikan >= 8) return null;
        const b = l[zar(l.length)]!, n = 1 + zar(Math.min(b.miktar, 4));
        await cikis(e.parti, b.konumId, n, 'red', b.statuId);
        cikan += n;
        return `hurda çıkışı ${n}`;
      },
      tamir: kapa('tamir', 'Tamir (müşteri onaylı)'), hurda: kapa('hurda', 'Hurda'), yeniden: kapa('yeniden', 'Yeniden işle'),
    };
    const denetle = async (): Promise<void> => {
      const b = await bakiye(), red = topla(b.filter((y) => y.kalite === 'red').map((y) => y.miktar));
      assert.equal(topla(b.map((y) => y.miktar)), LOT - cikan, 'lotun toplamı');
      const defter = await o().vt.sorgu<{ kimlik: string; id: number }>('SELECT ncr_kimlik AS kimlik, stok_hareketi_id::int AS id FROM kalite_merkezi_karantina WHERE ncr_kimlik = ANY($1::text[])', [[...kayitlar.keys()]]);
      const govdeler = await o().vt.sorgu<{ kimlik: string; sayilan: { sahip: string | null; miktar: string }[] | null }>("SELECT kimlik, govde->'kirmiziSayilan' AS sayilan FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = ANY($1::text[])", [[...kayitlar.keys()]]);
      const hurdalar = new Set([...kayitlar].filter(([, k]) => k.hal === 'hurda').map(([k]) => k));
      let hurdaAyrilan = 0, hurdaSayilan = 0;
      for (const [kimlik, k] of kayitlar) {
        const ayrilan = topla((await tx((db) => uygunsuzlukAyirmalari(db, defter.filter((d) => d.kimlik === kimlik).map((d) => d.id)))).map((a) => Number(a.miktar) / 1000));
        const sayilan = govdeler.find((g) => g.kimlik === kimlik)?.sayilan ?? [];
        assert.ok(ayrilan + topla(sayilan.map((s) => Number(s.miktar))) <= k.miktar, `${kimlik} miktarından çok parçayı kırmızı tutuyor`);
        if (k.hal !== 'hurda') continue;
        hurdaAyrilan += ayrilan;
        hurdaSayilan = Math.max(hurdaSayilan, topla(sayilan.filter((s) => s.sahip === null || !hurdalar.has(s.sahip)).map((s) => Number(s.miktar))));
      }
      assert.ok(red + cikan >= hurdaAyrilan + hurdaSayilan, `hurda denen ${hurdaAyrilan} + ${hurdaSayilan} parçadan serbest kalan var: kırmızı ${red}, çıkan ${cikan}`);
      await denge();
    };
    try {
      const adlar = ['say', 'say', 'bekler', 'azalt', 'karar', 'ac', 'ac', 'ac', 'ac', 'artir', 'sil', 'hurdaCikis', 'tamir', 'tamir', 'tamir', 'hurda', 'hurda', 'yeniden'];
      for (let kalan = 12 + zar(6), deneme = 0; kalan > 0 && deneme < 200; deneme += 1) {
        siradaki = adlar[zar(adlar.length)]!;
        const y = await olaylar[siradaki]!();
        if (y === null) continue;
        yapilan.push(y);
        await denetle();
        kalan -= 1;
      }
    } catch (h) {
      throw new Error(`tohum ${tohum}: ${yapilan.join(', ')} (${siradaki}): ${h instanceof Error ? h.message : String(h)}`, { cause: h });
    }
  };

  // Kaydın ayırdığı ya da saydığı düşülmezse 12 ve 16, "Hurda" ile kapanmış kaydın saydığı okunmazsa 10 düşer.
  for (const tohum of [1, 10, 12, 16, 21]) test(`G18 sıra ${tohum}: hurda denen parça serbest kalmaz, kayıt miktarından çok parça tutmaz`, () => yurut(tohum));
});
