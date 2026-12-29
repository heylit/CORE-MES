import { describe, expect, it } from 'vitest';
import { uzakHal } from './es-cihaz.ts';
import { bekleyenHaller, coreHali, hazirlikDurusNedeni, paketleriBirlestir } from './kurallar.ts';
import type { Is, Pkg, Result } from './tipler.ts';

// 4727: terminal açılışta işin CORE'daki hâlini gösterir; sonuç belgesi gecikmeli yazıldığından eski kalabilir. Kimlikler uydurmadır.

const paket = (hal?: unknown, ek: Record<string, unknown> = {}) =>
  ({ id: 'p1', no: 'ORN-1', machine: 'IST-1', status: 'published', version: 1, target: 20, cycle: 30, tmi: { ...(hal === undefined ? {} : { hal }), ...ek } }) as unknown as Pkg;
const sonuc = (state: string) => ({ id: 'p1', state, good: 3, scrap: 1 }) as unknown as Result;
const ac = (p: Pkg, r: Result | null, ek: { gitmemis?: Set<string>; onizleme?: string; once?: Is[] } = {}) =>
  paketleriBirlestir(ek.once ?? [], [p], r === null ? {} : { p1: r }, 'IST-1', ek.onizleme ?? null, null, ek.gitmemis)[0]!;

describe('4727 açılışta işin hâli', () => {
  it.each([['queued', 'running'], ['stopped', 'running'], ['running', 'stopped'], ['running', 'queued'], ['paused', 'stopped']])('belgede %s, CORE’da %s: CORE’daki gösterilir, sayı kalır', (belge, core) => {
    expect(ac(paket(core), sonuc(belge))).toMatchObject({ state: core, good: 3, scrap: 1 });
  });
  it('hiç sonuç yazılmamış ama CORE’da çalışan iş çalışıyor açılır', () => {
    expect(ac(paket('running'), null).state).toBe('running');
    expect(ac(paket('queued'), null)).toMatchObject({ state: 'queued', fresh: true });
  });
  it('gitmemiş kaydı olan, terminalde biten, hazırlıktaki ve kişinin ara verdiği iş belgedeki hâliyle açılır', () => {
    expect(ac(paket('queued'), sonuc('running'), { gitmemis: new Set(['p1']) }).state).toBe('running');
    expect(ac(paket('running'), sonuc('done')).state).toBe('done');
    for (const hal of ['queued', 'running']) expect(ac(paket(hal), sonuc('setup')).state).toBe('setup');
    expect(ac(paket('running'), sonuc('paused')).state).toBe('paused');
  });
  it('gönderilmeyi bekleyen son durum kaydı belgeden yeniyse iş o hâlle açılır (4754)', () => {
    const k = (state: string, at: number, ek: { pkgId?: string; durum?: string; tur?: string } = {}) => ({ tur: ek.tur ?? 'events', durum: ek.durum ?? 'bekliyor', satir: { pkgId: ek.pkgId ?? 'p1', state, at } });
    const hal = (kuyruk: ReturnType<typeof k>[], belge: Result | null = { ...sonuc('running'), at: 100 } as Result) =>
      paketleriBirlestir([], [paket('running')], belge === null ? {} : { p1: belge }, 'IST-1', null, null, new Set(['p1']), [], bekleyenHaller(kuyruk))[0]!.state;
    expect(hal([k('paused', 101), k('stopped', 102)])).toBe('stopped');
    expect(hal([k('stopped', 102, { durum: 'gonderiliyor' })])).toBe('stopped');
    expect(hal([k('stopped', 1)], null)).toBe('stopped');
    for (const x of [k('stopped', 100), k('stopped', 102, { pkgId: 'p2' }), k('stopped', 102, { durum: 'karar' }), k('stopped', 102, { tur: 'counts' }), k('x', 102)]) expect(hal([x])).toBe('running');
  });
  it('CORE hâl bildirmiyorsa ya da bilinmeyen hâl geldiyse belgedeki geçerlidir', () => {
    for (const hal of [undefined, null, 'done', 'x']) expect(ac(paket(hal), sonuc('stopped')).state).toBe('stopped');
    expect(coreHali(sonuc('stopped'), null)).toBeNull();
  });
  it('CORE’da süren hazırlık duruşu: iş hazırlıkta ve durmuş açılır; hazırlıktan çıkan ya da biten iş durmuş görünmez', () => {
    const duran = paket('queued', { hazirlikDurusu: { neden: 'D-01', at: 5 } });
    for (const belge of [null, 'queued', 'setup']) expect(ac(duran, belge === null ? null : sonuc(belge))).toMatchObject({ state: 'setup', hazirlikDurdu: true });
    expect(ac(paket('queued'), sonuc('setup'))).toMatchObject({ state: 'setup', hazirlikDurdu: false });
    expect(ac(duran, sonuc('done'))).toMatchObject({ state: 'done', hazirlikDurdu: false });
    expect(ac(duran, null, { onizleme: 'p1' }).state).toBe('queued');
  });
  it('gitmemiş hazırlık duruşu yenilemeden sonra durmuş açılır; gitmemiş devam kaydı CORE’daki eski duruşu ezer', () => {
    const hal = (satir: Record<string, unknown>, tmi: Record<string, unknown> = {}) => paketleriBirlestir([], [paket('queued', tmi)], { p1: { ...sonuc('setup'), at: 100 } as Result }, 'IST-1', null, null, new Set(['p1']), [],
      bekleyenHaller([{ tur: 'events', durum: 'bekliyor', satir: { pkgId: 'p1', at: 102, ...satir } }]))[0]!;
    expect(hal({ state: 'stopped', hazirlik: true })).toMatchObject({ state: 'setup', hazirlikDurdu: true });
    expect(hal({ state: 'stopped' })).toMatchObject({ state: 'stopped', hazirlikDurdu: false });
    expect(hal({ state: 'setup' }, { hazirlikDurusu: { neden: 'D-01', at: 5 } })).toMatchObject({ state: 'setup', hazirlikDurdu: false });
  });
  it('duran hazırlığın nedeni CORE’dan okunur; bu ekranda dönülüp yeniden durdurulduysa ekrandaki geçerlidir', () => {
    const core = paket('queued', { hazirlikDurusu: { neden: 'D-01', at: 5 } });
    const dur = (n: string, is = 'a') => ({ f: 0, t: 1, s: 'stopped', n, is }), don = { f: 0, t: 1, s: 'setup', is: 'a', hazirligaDonus: true };
    expect(hazirlikDurusNedeni([], 'a', core)).toBe('D-01');
    expect(hazirlikDurusNedeni([dur('D-02')], 'a', core)).toBe('D-01');
    expect(hazirlikDurusNedeni([dur('D-01'), don, dur('D-02')], 'a', core)).toBe('D-02');
    expect(hazirlikDurusNedeni([don], 'a', core)).toBe('D-01');
    expect(hazirlikDurusNedeni([dur('D-02')], 'a', paket('queued'))).toBe('D-02');
    expect(hazirlikDurusNedeni([dur('D-02', 'b')], 'a', paket('queued'))).toBeNull();
  });
  it('önizleme ve ekranda zaten açık iş değişmez', () => {
    expect(ac(paket('running'), null, { onizleme: 'p1' }).state).toBe('queued');
    const acik = { ...ac(paket('queued'), null), state: 'running' } as Is;
    expect(ac(paket('stopped'), sonuc('queued'), { once: [acik] }).state).toBe('running');
  });
  it('öteki cihazın bildiriminde de CORE’daki hâl esastır', () => {
    const is = { no: 'ORN-1', state: 'queued', good: 0, scrap: 0, pkg: { id: 'p1', tmi: {} } } as unknown as Is;
    expect(uzakHal(is, sonuc('stopped'), paket('running')).state).toBe('running');
    expect(uzakHal(is, null, paket('running')).state).toBe('running');
    expect(uzakHal(is, sonuc('done'), paket('running', { bitisYazilmadi: 'running' })).state).toBe('running');
    expect(uzakHal(is, sonuc('stopped'), paket('running', { bitti: true })).state).toBe('done');
  });
});
