// 5573: reddedilen lottan hatalı parça ayrılınca lot numarası değişir; ret yeni numarada da kalkar. Sonuç, lot numarasının değişmediği ayardakiyle aynıdır:
// kabul edilen sağlam parça kırmızı kalmaz, hurdaya ya da başka nedenle ayrılan serbest kalmaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { EtkilenenSecim, EtkilenenSoru } from './etkilenen-cevap-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { BIRAK, type SoyIsi, soyOrtami } from './uygunsuzluk-soy-ortak.test.ts';

const KARARLAR = { K: 'kabul', S: 'sartli_kabul', W: 'rework', R: 'red' } as const;
interface Adim { o: string; oldu: boolean; once: number; sonra: number; acik: number }
type Izleyici = (a: Adim) => void;
interface Sonuc { serbest: number; sartli: number; red: number; uyarilar: string[]; kabuller: number[]; lotlar: string; stoksuz: boolean }

describe('ayıklanan lotun reddi (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = soyOrtami('stok_ayiklanan_lot_reddi');
  let no = 0;
  const kirmizidan = (adet: number) => (s: EtkilenenSoru): EtkilenenSecim => {
    let kalan = adet;
    const secim = s.satirlar.filter((y) => y.hal === 'kirmizi' && y.parca.endsWith(' bitmiş')).flatMap((x) => {
      const m = Math.min(kalan, Number(x.enCok));
      kalan -= m;
      return m > 0 ? [{ anahtar: x.anahtar, miktar: String(m) }] : [];
    });
    assert.equal(kalan, 0, JSON.stringify(s));
    return secim;
  };
  // İşin OP 10'da sayılmış 8 parçası. Adımlar: R4 ret; K4 kabul, K4:1 yalnız ikinci reddin kabulü; H3 hatalı ayır, dK3 sıradaki hatalının kararı (K kabul,
  // S şartlı, W rework, R red); N2 ayır ve "Hurda" ile kapat, S2 reddedilenden say ve "Hurda" ile kapat, A2 açık kayıt (AR2 reddedilenden), aK "Kullan" ile
  // kapat; B2 başka nedenle kırmızı; C2 kırmızıdan stok çıkışı, E3 hatalı lotundan; L3 lottan elle lot ayır.
  const kos = async (lotlu: boolean, dizi: string, izle?: Izleyici): Promise<Sonuc> => {
    const x: SoyIsi = await t.kur(lotlu, { a: 8, sayilan: 8, b: 0 }), y = await t.kisi('yonetici'), isEmriId = await t.isEmriNo(x.a.id, 20), redler: string[] = [], hatalilar: number[] = [];
    const lotun = { uretimEmriId: x.a.id, isEmriId, istasyonId: x.a.ist.id, kisiId: y.id }, statuId = t.statu.get(10)!;
    const aciklar: { k: string; g: { lot: string; miktar: number }; surum: number }[] = [], uyarilar: string[] = [], kabuller: number[] = [];
    const satirlar = () => t.o().vt.sorgu<{ parti: number; lot: string; k: string; m: number }>(
      `SELECT b.parti_id::int AS parti, p.lot_no AS lot, b.kalite_durumu AS k, b.miktar::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.malzeme_id = $1 AND b.statu_id IS NOT NULL AND b.miktar > 0 ORDER BY 1, 3, b.statu_id`, [x.hm]);
    const buyuk = async (kalite: string, hatalinin?: boolean): Promise<number> => (await satirlar()).filter((s) => s.k === kalite && (hatalinin === undefined || /-H\d*$/.test(s.lot) === hatalinin)).sort((a, b) => b.m - a.m)[0]!.parti;
    const kayit = async (n: number, sec: (s: EtkilenenSoru) => EtkilenenSecim, mrb: string | null): Promise<void> => {
      const k = `ay-${String(no += 1)}`, g = { lot: x.lt.no, miktar: n }, { surum } = await t.ac(k, g, { sec });
      if (mrb === null) aciklar.push({ k, g, surum }); else await t.kapandi(k, g, surum, mrb);
    };
    // Payı tek satıra sığmayan hatalı parça stoksuz doğar; kararı stoğa dokunmaz.
    let basladi = false, stoksuz = false;
    const adet = async (k: string): Promise<number> => (await satirlar()).filter((s) => s.k === k).reduce((a, s) => a + s.m, 0);
    const bosta = async (): Promise<number> => await adet('serbest') + await adet('sartli');
    const adim = async (o: string): Promise<void> => {
      const n = Number(/^[a-zA-Z]+(\d*)/.exec(o)![1]);
      if (o === 'aK') { const a = aciklar.shift()!; await t.kapandi(a.k, a.g, a.surum, BIRAK); }
      else if (o.startsWith('d')) {
        const s = await t.tx((db) => hataliKarariVer(db, y, hatalilar.shift()!, { karar: KARARLAR[o[1] as keyof typeof KARARLAR], not: 'ORN not', ncrKimlik: null }));
        if (s.uyari !== null) uyarilar.push(s.uyari);
      } else if (o.startsWith('AR')) await kayit(n, kirmizidan(n), null);
      else if (o.startsWith('A')) await kayit(n, t.isli(n), null);
      else if (o.startsWith('N')) await kayit(n, t.isli(n), 'Hurda');
      else if (o.startsWith('S')) await kayit(n, kirmizidan(n), 'Hurda');
      else if (o.startsWith('R')) { redler.push(`ORN-R${String(redler.length)}`); await t.tx((db) => istasyonLotKarari(db, { ...lotun, adet: String(n), karar: 'ret', lotNo: redler.at(-1)! })); }
      else if (o.startsWith('K')) {
        const sira = o.split(':')[1], c = await t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...lotun, adet: String(n), lotNo: 'ORN-YENI', redler: sira === undefined ? redler : [redler[Number(sira)]!] }));
        kabuller.push(Number(c.serbest));
        if (c.uyari !== null) uyarilar.push(c.uyari);
      } else if (o.startsWith('H')) {
        if (!basladi) await t.adimaBasla(x.a, 20);
        basladi = true;
        const once = await adet('karar_bekliyor');
        hatalilar.push((await t.olur(t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(x.a.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: n, isEmriId }))).kayitId);
        stoksuz ||= lotlu && await adet('karar_bekliyor') - once !== n;
      } else if (o.startsWith('B')) {
        const partiId = await buyuk('serbest');
        await t.tx((db) => kaliteDegistir(db, y.id, { malzemeId: x.hm, konumId: x.a.ist.konum, partiId, statuId, kaynak: 'serbest', hedef: 'red', miktar: BigInt(n) * 1000n, uretimEmriId: null, aciklama: 'ORN' }));
      } else if (o.startsWith('C') || o.startsWith('E')) {
        await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { cikisNedeni: 'fire', aciklama: 'ORN', malzemeId: x.hm, konumId: x.a.ist.konum, partiId: await buyuk('red', o.startsWith('E') && lotlu ? true : undefined), statuId, kaliteDurumu: 'red', miktar: String(n) }));
      } else if (o.startsWith('L')) await t.lotuBol(await t.lot((await satirlar()).sort((a, b) => b.m - a.m)[0]!.parti), n);
      else assert.fail(o);
    };
    for (const o of dizi.split(' ')) {
      if (izle === undefined) { await Promise.all(o.split('|').map(adim)); continue; }
      const once = await bosta(), acik = aciklar.length, karar = hatalilar[0];
      if (o.startsWith('d') && karar === undefined) continue;
      const oldu = await adim(o).then(() => true, (e: unknown) => { if (e instanceof assert.AssertionError || e instanceof TypeError || (e as { durum?: number }).durum !== undefined) return false; throw e; });
      izle({ o, oldu, once, sonra: await bosta(), acik });
    }
    if (izle !== undefined) while (hatalilar.length > 0) { await adim('dK'); }
    if (izle !== undefined) await adim('K8');
    const son = await satirlar(), topla = (k: string): number => son.filter((s) => s.k === k).reduce((a, s) => a + s.m, 0);
    return { serbest: topla('serbest'), sartli: topla('sartli'), red: topla('red') + topla('karar_bekliyor'), uyarilar, kabuller, stoksuz, lotlar: son.map((s) => `${s.lot} ${s.k} ${String(s.m)}`).join(', ') };
  };
  const rastgele = async (adimlar: readonly string[], yalin: boolean, tohum: number): Promise<void> => {
    const iz: Adim[] = [], hatalilar: number[] = [], sayi = new Map<string, number>();
    const r = await kos(true, adimlar.join(' '), (a) => {
      iz.push(a);
      if (!a.oldu) return;
      const ad = /^[a-zA-Z]+/.exec(a.o)![0], n = Number(/\d*$/.exec(a.o)![0]);
      if (ad === 'H') hatalilar.push(n);
      const kac = ad.startsWith('d') ? hatalilar.shift()! : n;
      sayi.set(ad, (sayi.get(ad) ?? 0) + kac);
      if (ad.startsWith('d') || ad === 'K') assert.ok(a.sonra - a.once <= (ad === 'K' && a.acik > 0 ? 0 : ad === 'dR' ? 0 : kac), `tohum ${String(tohum)}: ${JSON.stringify(iz)}`);
    });
    const say = (ad: string): number => sayi.get(ad) ?? 0, bosta = r.serbest + r.sartli, ad = `tohum ${String(tohum)} ${iz.filter((a) => a.oldu).map((a) => a.o).join(' ')}: ${r.lotlar}`;
    if (r.stoksuz) return;
    if (yalin) assert.equal(bosta, 8 - say('dR'), ad);
    else assert.ok(bosta <= 8 - say('N') - say('B') - (say('N') + say('B') === 0 ? say('S') : 0), ad);
  };
  // Beklenen: serbest/şartlı/kırmızı, kabullerin bıraktığı; uyarı varsa parçası. Kapalı ayarın eski kusuru olan dizide yalnız açık ayar denenir.
  const olcul = async (lotlu: boolean, [dizi, beklenen, uyari]: readonly [string, string, RegExp?]): Promise<void> => {
    const r = await kos(lotlu, dizi), ad = `${lotlu ? 'açık' : 'kapalı'} ${dizi}: ${r.lotlar} ${r.uyarilar.join(' ')}`;
    assert.equal(`${[r.serbest, r.sartli, r.red].join('/')} ${r.kabuller.join(',')}`.trim(), beklenen, ad);
    const kirmizili = r.uyarilar.filter((u) => /red/.test(u)).join(' ');
    if (uyari === undefined) assert.equal(kirmizili, '', ad); else assert.match(kirmizili, uyari, ad);
  };
  const HURDA = /serbest bırakmayan bir kararla kapanmış/, ACIK = /açık uygunsuzluk/, BASKA = /başka nedenle red/;
  const IKISINDE: Record<string, readonly (readonly [string, string, RegExp?])[]> = {
    'ayıklanan lotun sağlamı kabulle, hatalısı kararıyla kalkar': [
      ['R8 H3 dK3 K5', '8/0/0 5'], ['R8 H3 K5 dK3', '8/0/0 5'], ['R8 H3 dW3 K5', '8/0/0 5'], ['R8 H3 K5 dW3', '8/0/0 5'], ['R8 H3 dR3 K5', '5/0/3 5'], ['R8 H3 K5 dR3', '5/0/3 5'],
      ['R8 H3 H2 dK3 dK2 K3', '8/0/0 3'], ['R8 H8 dK8', '8/0/0'], ['R8 H3 dS3 K5', '5/3/0 5'], ['R8 H3 K8', '5/0/3 5'], ['R8 H3 K3 dK3 K5', '8/0/0 3,2'], ['R8 H3 dK3 K5 K8', '8/0/0 5,0'],
    ],
    'ret ayıklamadan önce, sonra ya da ikisinde de': [
      ['H3 R5 dK3 K5', '8/0/0 5'], ['H3 dK3 R5 K5', '8/0/0 5'], ['R8 H3 dS3 R5 K8', '5/3/0 5'], ['R4 H2 R6 dK2 K6', '8/0/0 6'],
    ],
    'hurdaya ayrılan ve sayılan kırmızı kalır, çıkışı bir kez düşer': [
      ['R8 S3 H2 K6 dK2', '5/0/3 3', HURDA], ['R8 S3 H2 C3 K6 dK2', '5/0/0 3'], ['N2 R6 H2 K4 dK2', '6/0/2 4'], ['R8 H3 dR3 E3 K5', '5/0/0 5'],
    ],
    'açık uygunsuzluğun tuttuğu ve başka nedenle kırmızı parça kalkmaz': [
      ['A2 R8 H2 K6 dK2', '0/0/8 0', ACIK], ['R8 AR2 H2 K6 dK2 aK', '0/0/8 0', ACIK], ['R8 AR2 H2 K6 aK dK2', '2/0/6 0', ACIK], ['A2 R8 H2 aK dK2 K6', '8/0/0 6'],
      ['B2 R6 H2 K6 dK2', '6/0/2 4', BASKA], ['B2 R6 H2 dK2 K6', '6/0/2 4', BASKA],
    ],
  };
  for (const [ad, diziler] of Object.entries(IKISINDE)) for (const lotlu of [true, false]) test(`${ad} (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of diziler) await olcul(lotlu, d);
  });
  // Yalnız açık ayar: kapalıda uyuşmazlık yaratan eski kusur (R4 H3 R5 K5 dK3) bu işin dışındadır. Kurulamayan adım atlanır.
  test('rastgele dizilerde kabul ve karar istenenden çok parça bırakmaz, sonunda yalnız sağlam parça serbesttir', async () => {
    for (let tohum = 1; tohum <= 12; tohum += 1) {
      let x = tohum * 7919;
      const rast = (n: number): number => { x = (x * 48271) % 2147483647; return x % n; };
      const yalin = tohum % 2 === 1, adlar = yalin ? ['R', 'H', 'd', 'K', 'R', 'H', 'd'] : ['R', 'H', 'd', 'K', 'S', 'A', 'AR', 'N', 'B', 'C', 'aK'];
      const adimlar = [`R${String(4 + rast(5))}`, ...Array.from({ length: 7 }, () => { const a = adlar[rast(adlar.length)]!; return a === 'd' ? `d${'KSWR'[rast(4)]!}` : a === 'aK' ? a : `${a}${String(1 + rast(a === 'R' || a === 'K' ? 8 : 3))}`; })];
      await rastgele(adimlar, yalin, tohum);
    }
  });
  test('bölünmüş lotta birden çok ret: yalnız sunulanın adedi kalkar, torun lotta da izlenir', async () => {
    for (const d of [
      ['R4 R4 H3 K4:1', '4/0/4 4'], ['R4 R4 H3 K4:1 dK3', '7/0/1 4'], ['R4 R4 H3 K8:1 dK3', '7/0/1 4', BASKA], ['R4 R4 H2 K4:1 K4:0 dK2', '8/0/0 4,2'], ['R4 R4 H2 K4:0 K4:1 dK2', '8/0/0 4,2'],
      ['R8 H4 H2 dK4 dK2 K2', '8/0/0 2'], ['R8 H4 H2 K2 dK4 dK2', '8/0/0 2'], ['R4 H3 dK3', '4/0/4'], ['R4 H3 R5 K5 dK3', '8/0/0 5'], ['R8 H4 dK4 H2 dK2 K8', '8/0/0 2'],
      ['R8 L3 K8', '8/0/0 8'], ['L3 R8 K8', '8/0/0 8'], ['L3 R8 H2 K6 dK2', '8/0/0 6'], ['L3 R5 H2 dK2 K3', '8/0/0 3'],
      ['A2 R8 H2 K6 aK dK2', '4/0/4 0', ACIK], ['B8 H2 dK2', '0/0/8', /lot reddi dışında/], ['B8 H2 dW2', '0/0/8', /lot reddi dışında/],
    ] as const) await olcul(true, d);
    // Kırmızının nedeni lotundadır: kalkan, başka nedenle kırmızı duran öteki lottan alınmaz. İlk satırlar bölünen lotun, sonuncusu yeni lotundur.
    for (const [dizi, beklenen] of [['L3 B5 R3 K3', ['red 5', 'serbest 3']], ['L3 B3 R5 K5', ['red 3', 'serbest 2', 'serbest 3']]] as const) {
      const { lotlar } = await kos(true, dizi), satirlar = lotlar.split(', ').map((s) => s.split(' '));
      assert.deepEqual(satirlar.map(([, kalite, adet]) => `${kalite!} ${adet!}`), beklenen, `${dizi}: ${lotlar}`);
      assert.deepEqual([new Set(satirlar.slice(0, -1).map(([lot]) => lot)).size, new Set(satirlar.map(([lot]) => lot)).size], [1, 2], lotlar);
    }
  });
  test('aynı lotta aynı anda karar ve kabul: kilitlenmez, toplam aynıdır', async () => {
    for (let i = 0; i < 6; i += 1) {
      const r = await kos(true, i % 2 === 0 ? 'R8 H3 dK3|K5' : 'R8 H3 K5|dK3');
      assert.deepEqual([r.serbest, r.sartli, r.red, r.uyarilar.length], [8, 0, 0, 0], r.lotlar);
    }
  });
});
