import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import type { KararNeti } from './kurallar.ts';
import { KARAR_ICIN_ALINDI, KARARINI_BEKLER, KARARLA_KALKTI, kirmizidanEksileniDus, type KararYeri, redPaylari, type RedHareketi, type RedUcu, RET_KALKINCA_VERILDI, SARTLI_KABUL_EDILDI } from './red-paylari-kurallar.ts';

// 5383: kırmızı parçanın kaynağı (saf). Hareketler işlem işlem verilir; kimlik sıradan gelir.
const LOT = 1, OTEKI_LOT = 2, YER = 10, KARANTINA = 11, FIRMA = 12, EMIR = 100, OTEKI_EMIR = 200;
type Satir = Omit<RedHareketi, 'id' | 'islem'>;
const uc = (kalite: KaliteDurumu, o: Partial<RedUcu> = {}): RedUcu => ({ partiId: LOT, konumId: YER, statuId: null, kalite, ...o });
const bos: Satir = { tur: 'transfer', miktar: 0n, kaynak: null, hedef: null, uretimEmriId: null, aciklama: null, uretimGirisi: false, geriCevirme: false, geriAlinanId: null, donenCikisId: null, sahip: null };
const cevir = (kaynak: KaliteDurumu, hedef: KaliteDurumu, miktar: bigint, o: Partial<Satir> = {}): Satir => ({ ...bos, kaynak: uc(kaynak), hedef: uc(hedef), miktar, ...o });
const ac = (sahip: string, miktar: bigint, kaynak: KaliteDurumu = 'serbest', uretimEmriId: number | null = null): Satir =>
  cevir(kaynak, 'red', miktar, { sahip, uretimEmriId, aciklama: `Uygunsuzluk ${sahip} karantinası` });
const birak = (sahip: string, miktar: bigint, hedef: KaliteDurumu = 'serbest', uretimEmriId: number | null = null): Satir =>
  cevir('red', hedef, miktar, { sahip, uretimEmriId, aciklama: `Uygunsuzluk ${sahip} MRB kararı: Tamir` });
const ret = (miktar: bigint, aciklama = 'Kalite kararı: ret · emir ORN-1'): Satir => cevir('karar_bekliyor', 'red', miktar, { aciklama, uretimEmriId: EMIR });
const cikis = (miktar: bigint, tur = 'cikis', kaynak = uc('red')): Satir => ({ ...bos, tur, kaynak, miktar });
const giris = (miktar: bigint, o: Partial<Satir> = {}): Satir => ({ ...bos, tur: 'giris', hedef: uc('red'), miktar, ...o });
const geriAl = (geriAlinanId: number, miktar: bigint, o: Partial<Satir> = {}): Satir => ({ ...bos, tur: 'geri_alma', miktar, geriAlinanId, ...o });

// Bakiye verilmezse hareketlerin toplamıdır.
function oku(islemler: readonly (readonly Satir[])[], bakiye?: readonly [number, bigint, number?][], birakmayan: readonly string[] = []) {
  let id = 0;
  const hareketler = islemler.flatMap((l, i) => l.map((h): RedHareketi => ({ ...h, id: ++id, islem: `x${i}` })));
  const toplam = new Map<string, { konumId: number; statuId: number | null; miktar: bigint }>();
  const yaz = (y: RedUcu | null, m: bigint): void => {
    if (y === null || y.partiId !== LOT || y.kalite !== 'red') return;
    const k = `${y.konumId}:${y.statuId}`;
    toplam.set(k, { konumId: y.konumId, statuId: y.statuId, miktar: (toplam.get(k)?.miktar ?? 0n) + m });
  };
  for (const h of hareketler) { yaz(h.hedef, h.miktar); yaz(h.kaynak, -h.miktar); }
  const bakiyeler = bakiye?.map(([konumId, miktar, statuId]) => ({ konumId, statuId: statuId ?? null, miktar })) ?? [...toplam.values()].filter((b) => b.miktar > 0n);
  const { paylar, belirsiz } = redPaylari(LOT, hareketler, bakiyeler, new Set(birakmayan));
  for (const b of bakiyeler) {
    assert.equal(paylar.filter((p) => p.konumId === b.konumId && p.statuId === b.statuId).reduce((t, p) => t + p.miktar, 0n), b.miktar, 'payların toplamı bakiyedir');
  }
  assert.ok(paylar.every((p) => p.miktar > 0n));
  return {
    paylar: paylar.map((p) => [
      p.tur === 'uygunsuzluk' ? `${p.sahip} ${p.onceki}` : p.neden ?? p.tur, String(p.miktar), ...(p.konumId === YER ? [] : [`yer ${p.konumId}`]), ...(p.uretimEmriId === null ? [] : [`emir ${p.uretimEmriId}`]),
    ].join(' ')),
    belirsiz: Number(belirsiz),
  };
}
const pay = (islemler: readonly (readonly Satir[])[], bakiye?: readonly [number, bigint, number?][]): string[] => oku(islemler, bakiye).paylar;

describe('5383: kırmızı parçanın payları (saf)', () => {
  test('kırmızısı olmayan lotta pay yoktur; hareketi bilinmeyen kırmızı kimsenin değildir', () => {
    assert.deepEqual(oku([]), { paylar: [], belirsiz: 0 });
    assert.deepEqual(pay([], [[YER, 3n]]), ['diger 3']);
  });

  test('uygunsuzluğun aldığı parça önceki hâlini, işini ve sahibini taşır; başka kararın parçası nedenini', () => {
    assert.deepEqual(pay([[ac('A', 5n), ac('A', 2n, 'karar_bekliyor', EMIR), ac('A', 1n, 'sartli')]]), ['A serbest 5', `A karar_bekliyor 2 emir ${EMIR}`, 'A sartli 1']);
    for (const [aciklama, neden] of [
      ['Kalite kararı: ret · emir ORN-1', 'ilk_parca'], ['Sınır dışı ölçüm (balon 4): kalite reddetti · emir ORN-1', 'olcum'], ['Lot reddi IK-26-1 · emir ORN-1', 'lot_reddi'],
      ['Numune reddi · teslim T-1 · emir ORN-1', 'numune'], ['Giriş kontrolü: MK-1', 'giris_kontrolu'], ['Fason GKK kararı · emir ORN-1 · OP 20', 'giris_kontrolu'], ['Başka bir neden', 'diger'],
    ] as const) assert.deepEqual(pay([[ret(4n, aciklama)]]), [`${neden} 4`], aciklama);
  });

  test('ret uygunsuzluktan önce de sonra da gelse aynı paylar çıkar', () => {
    const once = pay([[ret(2n)], [ac('A', 5n)]]);
    const sonra = pay([[ac('A', 5n), ac('A', 2n, 'karar_bekliyor', EMIR)], [birak('A', 2n, 'karar_bekliyor', EMIR), ret(2n)]]);
    assert.deepEqual([once.sort(), sonra.sort()], [['A serbest 5', 'ilk_parca 2'], ['A serbest 5', 'ilk_parca 2']]);
  });

  test('uygunsuzluk sürerken onaylanan parça aynı uygunsuzluğundur; kırmızı işlem içinde sıfıra inse de sahibini kaybetmez', () => {
    const acilis = [ac('A', 3n, 'karar_bekliyor', EMIR)];
    const onay = [birak('A', 3n, 'karar_bekliyor', EMIR), ac('A', 3n, 'serbest', EMIR)];
    assert.deepEqual(pay([acilis, onay]), [`A serbest 3 emir ${EMIR}`]);
  });

  test('açıklaması karara benzeyen ama uygunsuzluğun yazmadığı hareket uygunsuzluğun sayılmaz', () => {
    assert.deepEqual(pay([[cevir('serbest', 'red', 2n, { aciklama: 'Kalite kararı: onay · uygunsuzluk sürüyor · emir ORN-1' })]]), ['diger 2']);
  });

  test('kapanış kendi payını, hedefteki hâlden bırakır; öteki uygunsuzluğun ve başka kararın parçası kalır', () => {
    const acilis = [ac('A', 5n), ac('A', 2n, 'karar_bekliyor', EMIR), ac('B', 4n), ret(3n)];
    assert.deepEqual(pay([acilis, [birak('A', 1n, 'karar_bekliyor', EMIR), birak('A', 3n)]]), ['A serbest 2', `A karar_bekliyor 1 emir ${EMIR}`, 'B serbest 4', 'ilk_parca 3']);
    assert.deepEqual(pay([acilis, [birak('A', 7n)]]), ['B serbest 4', 'ilk_parca 3']);
  });

  test('deftere yazılmamış eski kapanış açıklamasından tanınır, uygunsuzluğun payından düşer', () => {
    assert.deepEqual(pay([[ret(2n), ac('A', 5n)], [cevir('red', 'serbest', 5n, { aciklama: 'Uygunsuzluk NCR-1 MRB kararı: Tamir (1 parça sayımda bulundu)' })]]), ['ilk_parca 2']);
  });

  test('ölçümle ayrılmış parçanın reddi karardır: kaydı kapanınca parça yeniden karar beklemez', () => {
    assert.deepEqual(pay([[cevir('karar_bekliyor', 'red', 2n, { sahip: 'ncr-ayirma-7-1', uretimEmriId: EMIR, aciklama: 'Sınır dışı ölçüm (balon 4): kalite reddetti · emir ORN-1' })]]),
      [`ncr-ayirma-7-1 serbest 2 emir ${EMIR}`]);
  });

  test('fire: önce kararı verilmiş parçadan düşer ve o adet belirsizdir; geri alınınca pay yerine döner', () => {
    const acilis = [[ret(2n)], [ac('A', 5n)]];
    assert.deepEqual(oku([...acilis, [cikis(2n)]]), { paylar: ['A serbest 5'], belirsiz: 2 });
    assert.deepEqual(oku([...acilis, [cikis(3n)]]), { paylar: ['A serbest 4'], belirsiz: 2 });
    assert.deepEqual(oku([...acilis, [cikis(2n)], [geriAl(3, 2n, { hedef: uc('red') })]]), { paylar: ['ilk_parca 2', 'A serbest 5'], belirsiz: 0 });
    assert.deepEqual(oku([[ac('A', 5n)], [cikis(2n)]]), { paylar: ['A serbest 3'], belirsiz: 0 }, 'başka karar yoksa belirsizlik yoktur');
  });

  test('fire: "Hurda" ile kapanmış ya da silinmiş uygunsuzluğun parçası da kararı verilmiştir; hangisi önce alınmış olursa olsun önce o düşer', () => {
    for (const acilis of [[ac('H', 3n), ac('A', 5n)], [ac('A', 5n), ac('H', 3n)]]) {
      const islemler = [...acilis.map((h) => [h]), [cikis(3n)]];
      assert.deepEqual(oku(islemler, undefined, ['H']), { paylar: ['A serbest 5'], belirsiz: 3 });
      assert.deepEqual(oku([...islemler, [cikis(3n)]], undefined, ['H']), { paylar: ['A serbest 2'], belirsiz: 2 }, 'belirsizlik kalan bırakılabilir payı geçmez');
    }
  });

  test('belirsizlik kapanışla azalır, sonradan açılan uygunsuzluğa geçmez', () => {
    const ortak = [[ret(9n)], [ac('A', 1n)], [cikis(8n)]];
    assert.deepEqual(oku(ortak), { paylar: ['ilk_parca 1', 'A serbest 1'], belirsiz: 1 });
    assert.deepEqual(oku([...ortak, [birak('A', 1n)], [ac('B', 5n)]]), { paylar: ['ilk_parca 1', 'B serbest 5'], belirsiz: 0 });
  });

  test('sayım düzeltmesi: geri alınan girişin kalanı uygunsuzlukta kalır, eksilen uygunsuzluğun payından düşer', () => {
    const duzelt = (geriAlinan: number, eski: bigint, kalan: bigint): Satir[] => [
      ...(kalan > 0n ? [giris(kalan, { uretimGirisi: true, uretimEmriId: EMIR })] : []), geriAl(geriAlinan, eski, { kaynak: uc('red'), uretimEmriId: EMIR })];
    // Açılıştan önceki giriş serbest yazılmıştır, kırmızı hareketler arasında yoktur (99).
    assert.deepEqual(oku([[ac('A', 5n, 'serbest', EMIR)], duzelt(99, 5n, 3n)]), { paylar: [`A serbest 3 emir ${EMIR}`], belirsiz: 0 });
    assert.deepEqual(pay([[ac('A', 3n, 'karar_bekliyor', EMIR)], duzelt(99, 3n, 1n)]), [`A karar_bekliyor 1 emir ${EMIR}`]);
    assert.deepEqual(pay([[ac('A', 5n, 'serbest', EMIR)], duzelt(99, 5n, 3n), duzelt(2, 3n, 2n)]), [`A serbest 2 emir ${EMIR}`], 'yeniden yazılan giriş ikinci kez düzeltilir');
    assert.deepEqual(pay([[ret(2n)], [ac('A', 5n, 'serbest', EMIR)], duzelt(99, 7n, 6n)]), ['ilk_parca 2', `A serbest 4 emir ${EMIR}`], 'reddedilene dokunmaz');
    assert.deepEqual(pay([[ac('A', 2n, 'serbest', OTEKI_EMIR), ac('A', 3n, 'serbest', EMIR)], duzelt(99, 3n, 2n)]), [`A serbest 2 emir ${OTEKI_EMIR}`, `A serbest 2 emir ${EMIR}`], 'önce düzeltilen işin payı');
  });

  test('kırmızı girdiyle kırmızı üretilen parça uygunsuzluğun değildir; kendi girişi düzeltilince ondan düşer', () => {
    const uretim = giris(4n, { uretimGirisi: true, uretimEmriId: EMIR });
    assert.deepEqual(pay([[uretim], [ac('A', 5n, 'serbest', EMIR)]]), ['diger 4', `A serbest 5 emir ${EMIR}`]);
    assert.deepEqual(pay([[uretim], [ac('A', 5n, 'serbest', EMIR)], [giris(1n, { uretimGirisi: true, uretimEmriId: EMIR }), geriAl(1, 4n, { kaynak: uc('red'), uretimEmriId: EMIR })]]),
      ['diger 1', `A serbest 5 emir ${EMIR}`]);
  });

  test('kırmızı parça yer ya da hâl değiştirince payı onunla gider', () => {
    const karantinaya = (sahip: string | null, miktar: bigint): Satir => cevir('red', 'red', miktar, { hedef: uc('red', { konumId: KARANTINA }), sahip });
    assert.deepEqual(pay([[ac('A', 5n)], [karantinaya(null, 2n)]]), ['A serbest 3', `A serbest 2 yer ${KARANTINA}`]);
    assert.deepEqual(pay([[ret(2n)], [ac('A', 5n)], [karantinaya(null, 3n)]]), ['A serbest 4', `ilk_parca 2 yer ${KARANTINA}`, `A serbest 1 yer ${KARANTINA}`]);
    assert.deepEqual(pay([[ret(2n)], [ac('A', 5n)], [karantinaya('A', 3n)]]), ['ilk_parca 2', 'A serbest 2', `A serbest 3 yer ${KARANTINA}`], 'uygunsuzluğun taşıdığı kendi payıdır');
    const isle = cevir('red', 'red', 5n, { kaynak: uc('red', { statuId: 7 }), hedef: uc('red', { statuId: 8 }) });
    const { paylar } = redPaylari(LOT, [{ ...ac('A', 5n), kaynak: uc('serbest', { statuId: 7 }), hedef: uc('red', { statuId: 7 }), id: 1, islem: 'a' }, { ...isle, id: 2, islem: 'b' }],
      [{ konumId: YER, statuId: 8, miktar: 5n }]);
    assert.deepEqual(paylar.map((p) => [p.sahip, p.statuId, Number(p.miktar)]), [['A', 8, 5]]);
  });

  test('ara adımın sayımı azaltılınca reddedilen yerinde kalır; önce o işin, sonra öteki işin uygunsuzluktaki parçası döner', () => {
    const [ham, adimda] = [uc('red'), uc('red', { statuId: 7 })];
    const acik = (sahip: string, miktar: bigint, onceki: KaliteDurumu = 'serbest', uretimEmriId: number | null = null): Satir =>
      ({ ...ac(sahip, miktar, onceki, uretimEmriId), kaynak: uc(onceki, { statuId: 7 }), hedef: adimda });
    const donen = (miktar: bigint, geriCevirme = true): Satir => cevir('red', 'red', miktar, { kaynak: adimda, hedef: ham, uretimEmriId: EMIR, geriCevirme });
    const kalan = (...islemler: Satir[][]): { ham: string[]; adimda: string[] } => {
      const hareketler = islemler.flatMap((l, i) => l.map((h): RedHareketi => ({ ...h, id: 0, islem: `x${i}` }))).map((h, i) => ({ ...h, id: i + 1 }));
      const net = (statuId: number | null): bigint => hareketler.reduce((t, h) => t + (h.hedef?.kalite === 'red' && h.hedef.statuId === statuId ? h.miktar : 0n) - (h.kaynak?.kalite === 'red' && h.kaynak.statuId === statuId ? h.miktar : 0n), 0n);
      const { paylar } = redPaylari(LOT, hareketler, [null, 7].map((statuId) => ({ konumId: YER, statuId, miktar: net(statuId) })).filter((b) => b.miktar > 0n));
      const yaz = (statuId: number | null): string[] => paylar.filter((p) => p.statuId === statuId).map((p) => `${p.neden ?? `${p.sahip} ${p.onceki} ${p.uretimEmriId}`} ${p.miktar}`).sort();
      return { ham: yaz(null), adimda: yaz(7) };
    };
    const reddedilen: Satir = { ...ret(3n), kaynak: uc('karar_bekliyor', { statuId: 7 }), hedef: adimda };
    for (const sira of [[reddedilen, acik('A', 5n)], [acik('A', 5n), reddedilen]]) {
      assert.deepEqual(kalan(...sira.map((h) => [h]), [donen(3n)]), { ham: ['A serbest null 3'], adimda: ['A serbest null 2', 'ilk_parca 3'] });
    }
    assert.deepEqual(kalan([reddedilen], [acik('A', 5n)], [donen(6n)]), { ham: ['A serbest null 5', 'ilk_parca 1'], adimda: ['ilk_parca 2'] }, 'uygunsuzluğun payı yetmezse kalanı ondandır');
    assert.deepEqual(kalan([acik('A', 2n, 'serbest', OTEKI_EMIR)], [acik('A', 3n, 'serbest', EMIR)], [donen(4n)]),
      { ham: [`A serbest ${EMIR} 3`, `A serbest ${OTEKI_EMIR} 1`], adimda: [`A serbest ${OTEKI_EMIR} 1`] }, 'önce sayımı azaltılan iş');
    assert.deepEqual(kalan([acik('A', 2n, 'karar_bekliyor', EMIR), acik('A', 3n, 'serbest', EMIR)], [donen(4n)]),
      { ham: [`A serbest ${EMIR} 4`], adimda: [`A karar_bekliyor ${EMIR} 1`] }, 'önce sayılmış sağlam parça; malzemeye dönen artık karar beklemez');
    assert.deepEqual(kalan([reddedilen], [acik('A', 5n)], [donen(3n, false)]), { ham: ['ilk_parca 3'], adimda: ['A serbest null 5'] }, 'geri çevirme değilse hangisinin geçtiği bilinmez');
  });

  test('uygunsuzluktaki malzemeden sayılan parça da uygunsuzluğundur; kararı bekleniyorsa sayan işin bekleyenidir', () => {
    const say = (aciklama: string | null, miktar: bigint): Satir => cevir('red', 'red', miktar, { hedef: uc('red', { statuId: 7 }), uretimEmriId: EMIR, aciklama });
    const adimda = (...islemler: Satir[][]): string[] => {
      const hareketler = islemler.flatMap((l, i) => l.map((h): RedHareketi => ({ ...h, id: 0, islem: `x${i}` }))).map((h, i) => ({ ...h, id: i + 1 }));
      const { paylar } = redPaylari(LOT, hareketler, [{ konumId: YER, statuId: null, miktar: 2n }, { konumId: YER, statuId: 7, miktar: 3n }]);
      return paylar.filter((p) => p.statuId === 7).map((p) => `${p.neden ?? p.sahip} ${p.onceki} ${p.uretimEmriId} ${p.miktar}`);
    };
    const bekler = `Üretim sayımı · emir ORN-1 · OP 10${KARARINI_BEKLER}`;
    assert.deepEqual(adimda([ac('A', 5n)], [say(bekler, 3n)]), [`A karar_bekliyor ${EMIR} 3`]);
    assert.deepEqual(adimda([ac('A', 5n, 'sartli', OTEKI_EMIR)], [say(bekler, 3n)]), [`A karar_bekliyor ${EMIR} 3`], 'kararı sayan işindir');
    assert.deepEqual(adimda([ac('A', 5n, 'sartli')], [say('Üretim sayımı · emir ORN-1 · OP 10', 3n)]), ['A sartli null 3'], 'karar beklemeyen sayımda önceki hâl değişmez');
    assert.deepEqual(adimda([ret(5n)], [say(bekler, 3n)]), ['ilk_parca null null 3'], 'kararı verilmiş parça yeniden karar beklemez');
    // 5574: şartlı kabul notu
    const sartli = `Üretim sayımı · emir ORN-1 · OP 10${SARTLI_KABUL_EDILDI}`;
    assert.deepEqual(adimda([ac('A', 5n)], [say(sartli, 3n)]), ['A sartli null 3']);
    assert.deepEqual(adimda([ac('A', 5n)], [say(`${sartli} · düzeltildi`, 3n)]), ['A serbest null 3'], 'not yalnız sonda okunur');
    assert.deepEqual(adimda([ac('A', 5n)], [{ ...say(sartli, 3n), geriCevirme: true }]), ['A serbest null 3'], 'geri çevirme notu taşımaz');
    assert.deepEqual(adimda([ac('A', 5n, 'karar_bekliyor')], [say(sartli, 3n)]), [`A karar_bekliyor ${EMIR} 3`], 'bekleyen parça beklemeye devam eder');
    assert.deepEqual(adimda([ret(5n)], [say(sartli, 3n)]), ['ilk_parca null null 3'], 'reddedilen parça şartlı olmaz');
  });

  test('işi yazılmadan alınmış bekleyen, onu sonraki adımda sayan ya da sayısını azaltan işin olur; taşınınca olmaz', () => {
    const hal = (statuId: number | null, konumId = YER): RedUcu => uc('red', { statuId, konumId });
    const kalan = (statuId: number, uretimEmriId: number | null, hedef: RedUcu, geriCevirme = false): string[] => pay([
      [{ ...ac('A', 3n, 'karar_bekliyor', uretimEmriId), kaynak: uc('karar_bekliyor', { statuId }), hedef: hal(statuId) }],
      [cevir('red', 'red', 3n, { kaynak: hal(statuId), hedef, uretimEmriId: EMIR, geriCevirme })],
    ]);
    assert.deepEqual(kalan(7, null, hal(8)), [`A karar_bekliyor 3 emir ${EMIR}`], 'sonraki adımda sayıldı');
    assert.deepEqual(kalan(8, null, hal(7), true), [`A karar_bekliyor 3 emir ${EMIR}`], 'sonraki adımın sayısı azaltıldı');
    assert.deepEqual(kalan(7, OTEKI_EMIR, hal(8)), [`A karar_bekliyor 3 emir ${OTEKI_EMIR}`], 'işin adıyla alınmış parça o işin kalır');
    assert.deepEqual(kalan(7, null, hal(7, KARANTINA)), [`A karar_bekliyor 3 yer ${KARANTINA}`], 'yer değişti, adım değişmedi');
    assert.deepEqual(kalan(7, null, hal(null), true), ['A serbest 3'], 'malzemeye döndü');
  });

  test('başka lota giden kırmızı lottan çıkmıştır, başka lottan gelenin kaynağı bilinmez', () => {
    const oteki = uc('red', { partiId: OTEKI_LOT });
    assert.deepEqual(oku([[ret(1n)], [ac('A', 5n)], [cevir('red', 'red', 2n, { hedef: oteki })]]), { paylar: ['A serbest 4'], belirsiz: 1 });
    assert.deepEqual(pay([[ac('A', 5n)], [cevir('red', 'red', 2n, { kaynak: oteki })]]), ['A serbest 5', 'diger 2']);
    assert.deepEqual(pay([[ac('A', 5n, 'serbest', EMIR)], [cevir('red', 'red', 2n, { kaynak: oteki }), geriAl(99, 2n, { kaynak: uc('red') })]]), [`A serbest 5 emir ${EMIR}`],
      'eski numaraya dönüp geri alınan parça uygunsuzluğun payını eksiltmez');
  });

  test('fasondan kırmızı dönen parça lottan çıkmamıştır; yalnız dönmeyeni çıkar', () => {
    const firmada = uc('red', { konumId: FIRMA });
    const acilis = [[{ ...ret(1n), kaynak: uc('karar_bekliyor', { konumId: FIRMA }), hedef: firmada }], [{ ...ac('A', 4n), kaynak: uc('serbest', { konumId: FIRMA }), hedef: firmada }]];
    const donus = (miktar: bigint): Satir[] => [giris(miktar, { hedef: uc('red', { konumId: KARANTINA }), donenCikisId: 4 }), cikis(5n, 'cikis', firmada)];
    assert.deepEqual(oku([...acilis, donus(5n)]), { paylar: [`ilk_parca 1 yer ${KARANTINA}`, `A serbest 4 yer ${KARANTINA}`], belirsiz: 0 });
    assert.deepEqual(oku([...acilis, donus(3n)]).paylar.reduce((t, p) => t + Number(/ (\d+) yer/.exec(p)![1]), 0), 3);
    const firmadaKalan = [[{ ...ac('A', 9n), kaynak: uc('serbest', { konumId: FIRMA }), hedef: firmada }], [{ ...donus(5n)[0]!, donenCikisId: 3 }, donus(5n)[1]!]];
    assert.deepEqual(pay(firmadaKalan).sort(), [`A serbest 4 yer ${FIRMA}`, `A serbest 5 yer ${KARANTINA}`], 'dönen parça, firmada kalan öteki parçanın payını eksiltmez');
    const baskaLottan = giris(3n, { donenCikisId: 1 });
    assert.deepEqual(pay([[cikis(3n, 'cikis', uc('red', { partiId: OTEKI_LOT, konumId: FIRMA })), baskaLottan]]), ['diger 3']);
  });

  test('sayımda bulunan ayrı durur: kapanış onu kendi payından sonra bırakır, sayım eksiği önce ondan düşer', () => {
    const ortak = [[ac('A', 5n)], [giris(2n, { tur: 'sayim_fazla' })]];
    assert.deepEqual(pay(ortak), ['A serbest 5', 'sayim 2']);
    assert.deepEqual(pay([...ortak, [birak('A', 6n)]]), ['sayim 1']);
    assert.deepEqual(oku([...ortak, [cikis(1n, 'sayim_eksik')]]), { paylar: ['A serbest 5', 'sayim 1'], belirsiz: 0 });
    assert.deepEqual(oku([[ret(2n)], ...ortak, [cikis(1n, 'sayim_eksik')]]), { paylar: ['ilk_parca 2', 'A serbest 5', 'sayim 1'], belirsiz: 0 }, 'reddedilmiş parçadan da önce');
  });

  test('yeniden sunulan lotun kabulü önce lot reddini kaldırır; bilinen dönüş belirsizlik yazmaz', () => {
    const kalkti = cevir('red', 'serbest', 4n, { aciklama: 'Lot reddi kalktı · IK-26-2 · emir ORN-1' });
    assert.deepEqual(oku([[ret(3n)], [ret(4n, 'Lot reddi IK-26-1 · emir ORN-1')], [ac('A', 5n)], [kalkti]]), { paylar: ['ilk_parca 3', 'A serbest 5'], belirsiz: 0 });
  });

  test('5597: lot reddi hatalı parçanın kararıyla kalkıp uygunsuzluğuna dönen parçayı aynı kararın sayımı götürür', () => {
    const LOT_REDDI = 'Lot reddi IK-1 · emir ORN-1', sonra = uc('red', { statuId: 20 }), karar = `${KARARLA_KALKTI} · emir ORN-1`;
    const reddedilen = [[ac('A', 3n)], [cevir('serbest', 'red', 5n, { aciklama: LOT_REDDI })], [cevir('red', 'serbest', 3n, { sahip: 'A', aciklama: `${KARAR_ICIN_ALINDI} · ${LOT_REDDI}` }), cevir('serbest', 'red', 3n, { aciklama: LOT_REDDI })]];
    const kalkan = [cevir('red', 'serbest', 2n, { aciklama: karar }), cevir('serbest', 'red', 2n, { sahip: 'A', aciklama: `${RET_KALKINCA_VERILDI} · ${karar}` })];
    const sayim: Satir = { ...bos, kaynak: uc('red'), hedef: sonra, miktar: 2n, uretimEmriId: EMIR, aciklama: 'Üretim sayımı · emir ORN-1' };
    const kapanis: Satir = { ...birak('A', 2n), kaynak: sonra, hedef: uc('serbest', { statuId: 20 }) };
    assert.deepEqual(pay([...reddedilen, [...kalkan, sayim], [kapanis]]), ['lot_reddi 6']);
    assert.deepEqual(pay([...reddedilen, kalkan]).sort(), ['A serbest 2', 'lot_reddi 6'], 'sayılmadıysa yerinde uygunsuzluktadır');
    assert.deepEqual(pay([...reddedilen, kalkan, [sayim]]).sort(), ['A serbest 2', 'lot_reddi 2', 'lot_reddi 4'], 'ayrı sayım hangi parçayı aldığını bilmez');
  });

  test('5653: sayımın azaltılması aynı işte bırakmayan kararla kapanmış uygunsuzluğun parçasını açık olanınkinden sonra götürür', () => {
    const op20 = { statuId: 20 };
    const azalt = (miktar: bigint): Satir => ({ ...bos, kaynak: uc('red', op20), hedef: uc('red'), miktar, uretimEmriId: EMIR, geriCevirme: true });
    const acik = (sahip: string, miktar: bigint, emir: number | null): Satir => ({ ...ac(sahip, miktar, 'serbest', emir), kaynak: uc('serbest', op20), hedef: uc('red', op20) });
    const kalan = (miktar: bigint, emir: number | null = EMIR): string[] => {
      const { paylar } = redPaylari(LOT, [[acik('H', 1n, EMIR)], [acik('B', 2n, emir)], [azalt(miktar)]].flatMap((l, i) => l.map((h) => ({ ...h, id: i + 1, islem: `x${String(i)}` }))),
        [{ konumId: YER, statuId: 20, miktar: 3n - miktar }, { konumId: YER, statuId: null, miktar }].filter((x) => x.miktar > 0n), new Set(['H']));
      return paylar.map((p) => `${p.sahip ?? ''} ${String(p.statuId)} ${String(p.miktar)}`).sort();
    };
    assert.deepEqual(kalan(1n), ['B 20 1', 'B null 1', 'H 20 1']);
    assert.deepEqual(kalan(2n, OTEKI_EMIR), ['B 20 1', 'B null 1', 'H null 1'], 'işin kendi hurdası başka işin açık parçasından önce gelir');
    assert.deepEqual(kalan(3n), ['B null 2', 'H null 1']);
    const { paylar } = redPaylari(LOT, [[acik('H', 1n, OTEKI_EMIR)], [acik('B', 2n, OTEKI_EMIR)], [azalt(1n)]].flatMap((l, i) => l.map((h) => ({ ...h, id: i + 1, islem: `x${String(i)}` }))),
      [{ konumId: YER, statuId: 20, miktar: 2n }, { konumId: YER, statuId: null, miktar: 1n }], new Set(['H']));
    assert.ok(paylar.some((p) => p.sahip === 'H' && p.statuId === 20), 'başka işlerin uygunsuzlukları arasında da açık olan önce eksilir');
  });

  test('yeri tutmayan pay aynı hâldeki yere yazılır; açıklanamayan fark kimsenin değildir', () => {
    assert.deepEqual(pay([[ac('A', 5n)]], [[KARANTINA, 5n]]), [`A serbest 5 yer ${KARANTINA}`]);
    assert.deepEqual(pay([[ac('A', 5n)]], [[YER, 5n, 8]]), ['diger 5'], 'başka hâldeki parça uygunsuzluğun aldığı parça değildir');
    assert.deepEqual(pay([[ac('A', 5n)]], [[YER, 7n]]), ['A serbest 5', 'diger 2']);
    assert.deepEqual(pay([[ret(2n), ac('A', 5n)]], [[YER, 4n]]), ['A serbest 4']);
  });

  test('kırmızı bütünüyle boşalınca eski paylar unutulur', () => {
    assert.deepEqual(oku([[ret(2n)], [ac('A', 5n)], [cikis(7n)], [ac('B', 3n)]]), { paylar: ['B serbest 3'], belirsiz: 0 });
    assert.deepEqual(oku([[ac('A', 5n)], [cikis(5n, 'cikis', uc('red', { konumId: KARANTINA }))], [ret(3n)]], [[YER, 3n]]), { paylar: ['ilk_parca 3'], belirsiz: 0 }, 'başka yerden çıkmış olsa da');
  });

  test('uygunsuzluğun geri alınan hareketi hiç yazılmamış sayılır', () => {
    assert.deepEqual(pay([[ac('A', 5n)], [birak('A', 5n)], [geriAl(2, 5n, { kaynak: uc('serbest'), hedef: uc('red') })]]), ['A serbest 5']);
  });
});

describe('5398: kırmızıdan eksilenin bekleyen nete etkisi', () => {
  const [IS, OTEKI] = [1, 2];
  const net = (uretimEmriId: number, miktar: number, g: Partial<KararNeti> = {}): KararNeti => ({ konumId: 10, partiId: 5, uretimEmriId, net: String(miktar), yurutulen: '0', yolda: '0', yerinde: true, ...g });
  const yer = (miktar: number, g: Partial<KararYeri> = {}): KararYeri => ({ konumId: 10, partiId: 5, partiEmriId: IS, miktar: String(miktar), serbest: String(miktar), bekleyen: 0n, ...g });
  const dus = (satirlar: KararYeri[], netler: KararNeti[], kirmizi: KararNeti[]): number[] => kirmizidanEksileniDus({ satirlar, netler }, kirmizi).map((n) => Number(n.net));

  test('bekleyen yerindeyse eksilen serbestti; eksikse net eksilen kadar düşer, fazlası değil', () => {
    assert.deepEqual(dus([yer(4)], [net(IS, 4)], [net(IS, -2)]), [4]);
    assert.deepEqual(dus([yer(2)], [net(IS, 4)], [net(IS, -2)]), [2]);
    assert.deepEqual(dus([yer(3)], [net(IS, 4)], [net(IS, -2)]), [3], 'eksilen ikinin biri bekleyendi');
    assert.deepEqual(dus([], [net(IS, 4)], [net(IS, -3)]), [1], 'gerisi başka yere taşınmış olabilir');
    assert.deepEqual(dus([yer(2)], [net(IS, 4)], [net(IS, 2)]), [4], 'kırmızı neti artıda olan eksiltmemiştir');
  });

  test('yolda giden yerde durmaz; başka yerin ve başka işin neti değişmez', () => {
    assert.deepEqual(dus([yer(4)], [net(IS, 3, { yolda: '1' })], [net(IS, -1)]), [3]);
    assert.deepEqual(dus([yer(2), yer(1, { partiId: 6 })], [net(IS, 4), net(IS, 3, { partiId: 6 }), net(OTEKI, 1)], [net(IS, -5)]), [1, 3, 1], 'yerde duran, ikisinin neti kadar olmalıdır');
  });
});
