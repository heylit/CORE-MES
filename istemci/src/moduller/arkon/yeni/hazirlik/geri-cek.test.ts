import { describe, expect, it, vi } from 'vitest';
import type { Pkg, Result } from '../../../../../../arkon/shared/model.ts';
import type { ArkonDeposu } from '../veri/depo.ts';
import { geriCekMetni, paketleriGeriCek } from './geri-cek.ts';

// 4714: geri çekme yazması. Karar, pencere açılırken okunan listeye değil yazmadan hemen önce okunan kayda bakar.
const paket = (id: string, ek: Partial<Pkg> = {}) => ({ id, status: 'published', ...ek }) as Pkg;
const sonuc = (id: string, state: string) => ({ id, state }) as Result;
function kur(pkgs: Pkg[], results: Result[] = [], yazilamayan: string[] = []) {
  const put = vi.fn((_d: string, g: Pkg) => (yazilamayan.includes(g.id) ? Promise.reject(new Error('çakışma')) : Promise.resolve()));
  const send = vi.fn();
  const get = (d: string, id: string) => Promise.resolve((d === 'pkgs' ? pkgs : results).find((x) => x.id === id));
  return { depo: { DB: { get, put }, Bus: { send } } as unknown as ArkonDeposu, put, send };
}
const yazilan = (put: ReturnType<typeof kur>['put']) => put.mock.calls.map(([, g]) => [g.id, g.status]);

describe('paketleriGeriCek', () => {
  it('yalnız başlamamış: bu arada başlayan, biten ve taslağa dönen atlanır; terminale yalnız çekilen bildirilir', async () => {
    const liste = ['a', 'b', 'c', 'd'].map((id) => paket(id));
    const { depo, put, send } = kur([paket('a'), paket('b'), paket('c'), paket('d', { status: 'draft' })], [sonuc('b', 'running'), sonuc('c', 'done')]);
    const s = await paketleriGeriCek(depo, liste, true);
    expect([s.cekilen.map((x) => x.id), s.atlanan, s.hata]).toEqual([['a'], 3, 0]);
    expect(yazilan(put)).toEqual([['a', 'draft']]);
    expect(send.mock.calls).toEqual([[{ type: 'pkg-removed', id: 'a' }]]);
  });
  it('tek tek çekmede başlamış iş de çekilir', async () => {
    const { depo, put } = kur([paket('b')], [sonuc('b', 'running')]);
    await paketleriGeriCek(depo, [paket('b')], false);
    expect(yazilan(put)).toEqual([['b', 'draft']]);
  });
  it('ekranda düzenlenen kopya varsa sunucudaki yerine o yazılır', async () => {
    const { depo, put } = kur([paket('a', { note: 'eski' })]);
    await paketleriGeriCek(depo, [paket('a')], true, (id) => (id === 'a' ? paket('a', { note: 'yeni' }) : null));
    expect(put.mock.calls[0]![1]).toMatchObject({ id: 'a', note: 'yeni', status: 'draft', dirty: true });
  });
  it('yazılamayan sayılır, terminale bildirilmez ve sıradaki iş yine çekilir', async () => {
    const { depo, send } = kur([paket('a'), paket('b')], [], ['a']);
    const s = await paketleriGeriCek(depo, [paket('a'), paket('b')], true);
    expect([s.cekilen.map((x) => x.id), s.hata]).toEqual([['b'], 1]);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('geriCekMetni', () => {
  it('tek iş, atlanan ve yazılamayan ayrı yazılır', () => {
    const s = (n: number, atlanan = 0, hata = 0) => ({ cekilen: Array.from({ length: n }, (_, i) => paket(String(i))), atlanan, hata });
    expect(geriCekMetni(1, s(1))).toBe('Operatörden geri çekildi');
    expect(geriCekMetni(2, s(1, 1))).toBe('1 iş geri çekildi · 1 iş bu arada başladığı için atlandı');
    expect(geriCekMetni(1, s(0, 0, 1))).toBe('0 iş geri çekildi · 1 iş çekilemedi, sayfayı yenileyip tekrar dene');
  });
});
