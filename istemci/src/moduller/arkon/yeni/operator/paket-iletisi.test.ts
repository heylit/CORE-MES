import { describe, expect, it } from 'vitest';
import { bittiIsaretiniKaldir, eksikBittiMi, emirdeSeciliMakineler, kayitIletisiYenilemeIster, makineninIsiMi, paketIletisiYenilemeIster, paketleriBirlestir, tekTusDuzeni } from './kurallar.ts';

// 3777: başka istasyonun paket iletisinde terminal bütün paketleri yeniden çekmez; paket önceden bu istasyonunsa çeker.
describe('paket iletisinde liste yenileme', () => {
  const bilinen = { 'tmi-ie-1': { machine: 'ORN-M1' }, 'tmi-ie-2': { machine: 'ORN-M2' } };

  it('bu istasyonun paketi listeyi yeniler', () => {
    expect(paketIletisiYenilemeIster('ORN-M1', 'tmi-ie-9', 'ORN-M1', bilinen)).toBe(true);
  });

  it('başka istasyonun yeni paketi listeyi yenilemez', () => {
    expect(paketIletisiYenilemeIster('ORN-M2', 'tmi-ie-9', 'ORN-M1', bilinen)).toBe(false);
    expect(paketIletisiYenilemeIster('ORN-M3', 'tmi-ie-2', 'ORN-M1', bilinen)).toBe(false);
  });

  it('bu istasyondan başka makineye alınan paket listeyi yeniler (eski tablette asılı kalmaz)', () => {
    expect(paketIletisiYenilemeIster('ORN-M2', 'tmi-ie-1', 'ORN-M1', bilinen)).toBe(true);
  });

  it('makinesi olmayan ileti eskisi gibi listeyi yeniler', () => {
    expect(paketIletisiYenilemeIster(undefined, 'tmi-ie-9', 'ORN-M1', bilinen)).toBe(true);
  });
});

// 4695: CORE bitirmeyi reddetmişken sonuç "bitti" yazılmış iş.
describe('bitişi CORE\'a yazılmamış iş', () => {
  const pk = (hal?: string) => ({ id: 'tmi-ie-5', no: 'ORN-1', machine: 'ORN-IST', status: 'published', target: 10, tmi: { emirId: 1, isEmriId: 5, ...(hal ? { bitisYazilmadi: hal } : {}) } }) as unknown as Parameters<typeof paketleriBirlestir>[1][number];
  const sonuclar = (state: string) => ({ 'tmi-ie-5': { id: 'tmi-ie-5', state, good: 4 } }) as unknown as NonNullable<Parameters<typeof paketleriBirlestir>[2]>;
  const hal = (p: ReturnType<typeof pk>, state = 'done') => paketleriBirlestir([], [p], sonuclar(state), 'ORN-IST', null).map((x) => [x.state, x.good]);

  it('CORE\'daki hâliyle açılır, sayısı kalır', () => {
    expect(hal(pk('running'))).toEqual([['running', 4]]);
    expect(hal(pk('paused'))).toEqual([['paused', 4]]);
  });

  it('işaret yoksa bitmiş iş bitmiş, işaret varsa bitmemiş iş kendi hâlinde kalır', () => {
    expect(hal(pk())).toEqual([['done', 4]]);
    expect(hal(pk('running'), 'stopped')).toEqual([['stopped', 4]]);
  });
});

// 4214 D2a: sunucunun paket kaydı iletisi ($db pkgs) istasyonlarını taşır; terminal yalnız kendine değen iletide okur.
describe('paket kaydı iletisinde liste yenileme', () => {
  const bilinen = { 'tmi-ie-1': { machine: 'ORN-M1' } };
  const ileti = (ek: Record<string, unknown>) => ({ type: '$db', store: 'pkgs', id: 'tmi-ie-9', ...ek });

  it('istasyonları bu istasyonu içeren ileti okur, içermeyen okumaz', () => {
    expect(kayitIletisiYenilemeIster(ileti({ st: ['ORN-M1', 'ORN-M2'] }), 'ORN-M1', bilinen)).toBe(true);
    expect(kayitIletisiYenilemeIster(ileti({ st: ['ORN-M2'] }), 'ORN-M1', bilinen)).toBe(false);
  });
  it('istasyonu bilinmeyen ileti ve şu an burada olan paketin iletisi okur', () => {
    expect(kayitIletisiYenilemeIster(ileti({}), 'ORN-M1', bilinen)).toBe(true);
    expect(kayitIletisiYenilemeIster(ileti({ st: [] }), 'ORN-M1', bilinen)).toBe(true);
    expect(kayitIletisiYenilemeIster(ileti({ id: 'tmi-ie-1', st: ['ORN-M3'] }), 'ORN-M1', bilinen)).toBe(true);
  });
  it('başka depo ya da başka tür okumaz', () => {
    expect(kayitIletisiYenilemeIster({ type: '$db', store: 'results', id: 'x' }, 'ORN-M1', bilinen)).toBe(false);
    expect(kayitIletisiYenilemeIster({ type: 'pkg', store: 'pkgs', id: 'x' }, 'ORN-M1', bilinen)).toBe(false);
  });
});

describe('4214 D2c makinenin işi', () => {
  it('bağlı makine yoksa ya da işin makinesi boşsa görünür; başka makinenin işi görünmez; saha ataması planın makinesini ezer', () => {
    expect(makineninIsiMi({ mc: 'ORN-M1' }, null)).toBe(true);
    expect(makineninIsiMi({ mc: '' }, 'ORN-M2')).toBe(true);
    expect(makineninIsiMi({ mc: 'ORN-M2' }, 'ORN-M2')).toBe(true);
    expect(makineninIsiMi({ mc: 'ORN-M1' }, 'ORN-M2')).toBe(false);
    const saha = (hedef: string, tur: 'makine' | 'kisi' = 'makine') => ({ mc: 'ORN-M1', tmi: { isEmriId: 1, plan: { canli: true, sira: 1, eslesiyor: true, saha: { tur, id: 1, hedef, neden: 'ariza', aciklama: null, kisi: 'x', zaman: 'x' } } } });
    expect(makineninIsiMi(saha('ORN-M2'), 'ORN-M2')).toBe(true);
    expect(makineninIsiMi(saha('ORN-M2'), 'ORN-M1')).toBe(false);
    expect(makineninIsiMi(saha('ORN-K', 'kisi'), 'ORN-M1')).toBe(true);
    expect(makineninIsiMi(saha('ORN-K', 'kisi'), 'ORN-M2')).toBe(true);
  });

  it('4549 D3: aday makinede de görünür; aday olmayan makinede görünmez; saha ataması adayı ezer', () => {
    const aday = { mc: 'ORN-M1', tmi: { adayMakineleri: ['ORN-M2'] } };
    expect(makineninIsiMi(aday, 'ORN-M2')).toBe(true);
    expect(makineninIsiMi(aday, 'ORN-M1')).toBe(true);
    expect(makineninIsiMi(aday, 'ORN-M3')).toBe(false);
    const sahali = { ...aday, tmi: { ...aday.tmi, isEmriId: 1, plan: { canli: true, sira: 1, eslesiyor: true, saha: { tur: 'makine' as const, id: 1, hedef: 'ORN-M3', neden: 'ariza', aciklama: null, kisi: 'x', zaman: 'x' } } } };
    expect(makineninIsiMi(sahali, 'ORN-M2')).toBe(false);
    expect(makineninIsiMi(sahali, 'ORN-M3')).toBe(true);
  });

  it('4693 D2: emirde seçili makineler birincil ve adaylardır; makinesiz, sahada atanmış ve bölünmüş işte bilinmez', () => {
    const tmi = { isEmriId: 1, adayMakineleri: ['ORN-M2'] };
    expect(emirdeSeciliMakineler({ mc: 'ORN-M1', tmi })).toEqual(['ORN-M1', 'ORN-M2']);
    expect(emirdeSeciliMakineler({ mc: 'ORN-M1', tmi: { isEmriId: 1 } })).toEqual(['ORN-M1']);
    expect(emirdeSeciliMakineler({ mc: '', tmi })).toBeNull();
    expect(emirdeSeciliMakineler({ mc: 'ORN-M1', tmi: { ...tmi, parca: { no: 1 } } })).toBeNull();
    const saha = { tur: 'makine' as const, id: 1, hedef: 'ORN-M3', neden: 'ariza', aciklama: null, kisi: 'x', zaman: 'x' };
    expect(emirdeSeciliMakineler({ mc: 'ORN-M1', tmi: { ...tmi, plan: { canli: true, sira: 1, eslesiyor: true, saha } } })).toBeNull();
  });
});

describe('4214 D2c terminal listesi', () => {
  const pk = (id: string, mc: string) => ({ id, no: id, machine: 'ORN-IST', mc, status: 'published', version: 1, plan: [], steps: [], files: [] }) as unknown as Parameters<typeof paketleriBirlestir>[1][number];
  it('makineye bağlı cihazda başka makinenin sıradaki işi düşer, başlamış (duraklatılmış) işi kalır', () => {
    const sonuclar = { b: { id: 'b', state: 'paused', good: 0, scrap: 0 } } as unknown as Parameters<typeof paketleriBirlestir>[2];
    const liste = paketleriBirlestir([], [pk('a', 'ORN-M1'), pk('b', 'ORN-M1'), pk('c', 'ORN-M2')], sonuclar, 'ORN-IST', null, null, 'ORN-M2');
    expect(liste.map((x) => x.pkg?.id).sort()).toEqual(['b', 'c']);
    expect(paketleriBirlestir([], [pk('a', 'ORN-M1'), pk('c', 'ORN-M2')], {}, 'ORN-IST', null, null, null).map((x) => x.pkg?.id).sort()).toEqual(['a', 'c']);
  });
  it('Test 2: Planlama ön izlemesinde başka makinenin sıradaki işi de görünür (önizlenen paket süzülmez)', () => {
    expect(paketleriBirlestir([], [pk('a', 'ORN-M1'), pk('c', 'ORN-M2')], {}, 'ORN-IST', 'a', null, 'ORN-M2').map((x) => x.pkg?.id)).toEqual(['a']);
  });
});

describe('4558 sırasız işlerin terminal sırası', () => {
  type P = Parameters<typeof paketleriBirlestir>[1][number];
  const adim = (emirId: number, opNo: number, at: number, ek: object = {}) => ({
    id: `${String(emirId)}-${String(opNo)}`, no: `ORN-${String(emirId)}`, machine: 'ORN-IST', status: 'published', version: 1, publishedAt: at, plan: [], steps: [], files: [],
    tmi: { emirId, isEmriId: emirId * 100 + opNo, opNo, plan: { canli: false, sira: null, eslesiyor: false, zorunlu: false }, ...ek },
  }) as unknown as P;
  // Toplu gönderim: önce birinci emrin adımları, sonra ikincininki, operasyon sırasıyla yayınlanır.
  const toplu = [adim(11, 10, 1), adim(11, 20, 2), adim(11, 40, 3), adim(11, 50, 4), adim(12, 10, 5), adim(12, 20, 6), adim(12, 40, 7), adim(12, 50, 8)];
  const sira = ['11-10', '11-20', '11-40', '11-50', '12-10', '12-20', '12-40', '12-50'];

  it('aynı emrin adımları operasyon numarasıyla artan, emirler sırayla dizilir (yayın sırası tersine çevirmez)', () => {
    expect(paketleriBirlestir([], toplu, {}, 'ORN-IST', null).map((x) => x.pkg?.id)).toEqual(sira);
    expect(paketleriBirlestir([], [...toplu].reverse(), {}, 'ORN-IST', null).map((x) => x.pkg?.id)).toEqual(sira);
  });
  it('yenilemede sıra korunur; sonradan gelen adım kendi yerine girer', () => {
    const ilk = paketleriBirlestir([], toplu.filter((p) => p.id !== '11-20'), {}, 'ORN-IST', null);
    expect(paketleriBirlestir(ilk, toplu, {}, 'ORN-IST', null).map((x) => x.pkg?.id)).toEqual(sira);
  });
  it('seq\'siz CORE adımı, aynı istasyondaki CORE dışı paketin üstündedir (yayın sırası ne olursa olsun)', () => {
    const disari = { id: 'arkon', no: 'ORN-A', machine: 'ORN-IST', status: 'published', version: 1, publishedAt: 0, plan: [], steps: [], files: [] } as unknown as P;
    expect(paketleriBirlestir([], [disari, adim(11, 10, 1)], {}, 'ORN-IST', null).map((x) => x.pkg?.id)).toEqual(['11-10', 'arkon']);
    expect(paketleriBirlestir([], [adim(11, 10, 0), { ...disari, publishedAt: 1 } as P], {}, 'ORN-IST', null).map((x) => x.pkg?.id)).toEqual(['11-10', 'arkon']);
  });
  it('Üretim kuyruğu ve canlı plan sırası yedek sıranın önündedir', () => {
    const kuyrukta = adim(12, 50, 9, { kuyruk: { sira: 1, kisi: 'ORN-K', zaman: '2026-01-01T00:00:00Z' } });
    const planda = adim(12, 40, 9, { plan: { canli: true, sira: 3, eslesiyor: true, zorunlu: false, kaynak: { tur: 'makine', id: 1 } } });
    const l = paketleriBirlestir([], [...toplu.filter((p) => p.id !== '12-50' && p.id !== '12-40'), kuyrukta, planda], {}, 'ORN-IST', null);
    expect(l.map((x) => x.pkg?.id)).toEqual(['12-50', '12-40', '11-10', '11-20', '11-40', '11-50', '12-10', '12-20']);
  });
});

describe('4695 D2: bitişi CORE\'da geri alınan iş', () => {
  type Liste = Parameters<typeof paketleriBirlestir>[0];
  const pk = { id: 'a', no: 'ORN-1', machine: 'ORN-IST', status: 'published', version: 1, target: 10, opType: 'cnc', plan: [], steps: [], files: [], tmi: { isEmriId: 5 } } as unknown as Parameters<typeof paketleriBirlestir>[1][number];
  const birlestir = (once: Liste, sonuc: Record<string, unknown>) => paketleriBirlestir(once, [pk], { a: { id: 'a', good: 8, scrap: 0, ...sonuc } } as unknown as Parameters<typeof paketleriBirlestir>[2], 'ORN-IST', null)[0]!;
  const bitmis = [{ ...birlestir([], { state: 'done' }) }];

  it('ekranda biten iş yeni geri alma işaretiyle açılır; işaretsiz ya da görülmüş işaretli eski belge açmaz', () => {
    expect(bitmis[0]!.state).toBe('done');
    const acilan = birlestir(bitmis, { state: 'paused', geriAlma: 7 });
    expect([acilan.state, acilan.geriAlma]).toEqual(['paused', 7]);
    expect(birlestir(bitmis, { state: 'paused' }).state).toBe('done');
    expect(birlestir([{ ...acilan, state: 'done' }], { state: 'paused', geriAlma: 7 }).state).toBe('done');
    expect(birlestir([{ ...acilan, state: 'done' }], { state: 'paused', geriAlma: 9 }).state).toBe('paused');
  });

  it('D3 emri de biten iş: "bitti" işareti sürerken kapalı kalır, işaret kalkınca aynı geri alma işareti açar', () => {
    const bitti = { ...pk, tmi: { isEmriId: 5, bitti: true } } as unknown as typeof pk;
    const oku = (once: Liste, paket: typeof pk) => paketleriBirlestir(once, [paket], { a: { id: 'a', good: 8, scrap: 0, state: 'paused', geriAlma: 7 } } as unknown as Parameters<typeof paketleriBirlestir>[2], 'ORN-IST', null)[0]!;
    const eskiPaket = oku(bitmis, bitti);
    expect(eskiPaket.state).toBe('done');
    expect(oku([eskiPaket], bitti).state).toBe('done');
    expect(oku([eskiPaket], pk).state).toBe('paused');
    // Bu cihaz açtıysa: yeni okuma gelene kadar işaret kaldırılır; önceden yola çıkmış eski okuma kapatsa da sonraki açar.
    expect(bittiIsaretiniKaldir(bitti)).toEqual({ ...pk, tmi: { isEmriId: 5, bitti: false } });
    expect(bittiIsaretiniKaldir(pk)).toBe(pk);
    const acan = { ...bitmis[0]!, state: 'paused', geriAlma: 7 } as (typeof bitmis)[number];
    expect(oku([oku([acan], bitti)], pk).state).toBe('paused');
  });

  it('"Devam et" yalnız CORE adımı bağlı, eksik biten işte; son adımıyla biten emirde de', () => {
    const is = bitmis[0]!;
    expect(eksikBittiMi(is, 0)).toBe(true);
    expect(eksikBittiMi(is, 2), 'eksiği hatalı parça olan iş').toBe(false);
    expect(eksikBittiMi({ ...is, good: 10 }, 0)).toBe(false);
    expect(eksikBittiMi({ ...is, state: 'running' }, 0)).toBe(false);
    expect(eksikBittiMi({ ...is, pkg: { ...pk, tmi: { isEmriId: 5, bitti: true } } as unknown as typeof pk }, 0)).toBe(true);
    expect(eksikBittiMi({ ...is, pkg: { ...pk, tmi: undefined } as unknown as typeof pk }, 0)).toBe(false);
  });

  it('telefonda alt sırada durur, geniş tuş Sıradaki İş kalır; beklemede kapalıdır', () => {
    const s = { hedefDolu: false, hedefKipi: 'sor' as const, iyiVar: true, hurdaVar: true, smartesSayim: false };
    const alt = (g: Partial<Parameters<typeof tekTusDuzeni>[1]>) => { const d = tekTusDuzeni('done', { ...s, beklemede: false, ...g }); return [d.genis?.tur === 'durum' && d.genis.d.eylem, d.alt.map((x) => (x.tur === 'durum' ? [x.d.eylem, x.d.kapali ?? false] : x.tur))]; };
    expect(alt({ eksikBitti: true })).toEqual(['next', [['yeniden-ac', false]]]);
    expect(alt({ eksikBitti: true, beklemede: true })).toEqual(['next', [['yeniden-ac', true]]]);
    expect(alt({})).toEqual(['next', []]);
  });
});
