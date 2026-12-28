import { afterEach, describe, expect, it, vi } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S } from './store.ts';
import { transport } from './tasiyici.ts';
import { kararaOnayVer } from './ui.ts';
import { setOnaylayabilir } from './roles.ts';
import type { PurchaseRequest } from './tipler.ts';

afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; S.me = null; setOnaylayabilir(false); });

const kur = (onayIslemi: boolean) => {
  setOnaylayabilir(onayIslemi);
  document.body.innerHTML = '<div data-sa-merkez><div id="toast"></div><div id="undo"></div></div>';
  const r = { id: 't1', no: 'ST-2026-001', title: 'Deneme', status: 'approval', items: [], quotes: [], rfqs: [], log: [], award: { mode: 'single', quoteId: 'q1', approvals: [] } } as unknown as PurchaseRequest;
  S.requests[r.id] = r; S.me = { id: 'u7', email: 'm@x', name: 'Oturum Kişisi' };
  vi.spyOn(transport, 'canWrite').mockReturnValue(true);
  return { r, yaz: vi.spyOn(transport, 'write').mockImplementation(() => undefined) };
};

describe('Kararın onay kaydı', () => {
  it('ad oturumdan gelir: onay ve ret', () => {
    for (const [tur, not, hareket] of [['onay', 'tamam', 'Onaylandı: tamam'], ['ret', 'vade kısa', 'Reddedildi: vade kısa']] as const) {
      const { r, yaz } = kur(true);
      expect(kararaOnayVer(r, tur, not)).toBe(true);
      const yazilan = yaz.mock.calls[0]![2] as PurchaseRequest;
      expect(yazilan.award!.approvals![0]!.name).toBe('Oturum Kişisi');
      expect(yazilan.log.at(-1)!.t).toBe(hareket);
      vi.restoreAllMocks();
    }
  });
  it('nedensiz ret ve onay işlemi olmayanın kararı yazılmaz (TMI Ç5)', () => {
    const a = kur(true);
    expect(kararaOnayVer(a.r, 'ret', '  ')).toBe(false);
    const b = kur(false);
    expect([kararaOnayVer(b.r, 'onay', 'tamam'), kararaOnayVer(b.r, 'ret', 'tamam')]).toEqual([false, false]);
    expect(b.yaz).not.toHaveBeenCalled();
  });
});
