import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useOynatma } from './oynatma.ts';
import type { Seslendirici } from './ses.ts';
import type { Beklenti, GosterimTanimi } from './tipler.ts';

const SESSIZ = { okuyor: () => false, cumle: () => undefined, akis: () => undefined } as unknown as Seslendirici;
const GEC_MS = 2000;

beforeEach(() => {
  vi.useFakeTimers();
  Element.prototype.getBoundingClientRect = () => new DOMRect(10, 10, 100, 40);
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => document.querySelector('.tc-bildirim b') ?? document.querySelector('#canli');
});
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

// Dokununca bildirim hemen, beklenen hâl GEC_MS sonra gelir.
function oynat(sonuc: readonly [Beklenti, ...Beklenti[]]) {
  document.body.innerHTML = '<button id="canli">Canlıya al</button><p id="hal">Bekliyor</p>';
  document.querySelector('#canli')!.addEventListener('click', () => {
    document.body.insertAdjacentHTML('beforeend', '<div class="tc-bildirim"><b>Plan canlıda</b><button class="tc-bildirim-kapat">x</button></div>');
    document.querySelector('.tc-bildirim-kapat')!.addEventListener('click', () => { document.querySelector('.tc-bildirim')!.remove(); });
    setTimeout(() => { document.querySelector('#hal')!.textContent = 'Sürüm 8'; }, GEC_MS);
  }, { once: true });
  const tanim: GosterimTanimi = {
    ad: 'ornek', yol: '/', islemler: [], baslik: 'Örnek', bitis: 'Bitti.', gercekUyari: [], hazir: [{ secici: '#hal', icerir: 'Bekliyor' }],
    bolumler: [{ baslik: 'Bölüm', adimlar: [{ metin: 'Canlıya al’a dokunun.', hedef: { dugme: 'Canlıya al' }, eylem: 'dokun', sonuc }], son: [{ secici: '#hal', icerir: 'Sürüm 8' }] }],
  };
  let tur = 0;
  const cerceve = { current: { dataset: { get tur() { return String(tur); } }, contentDocument: document } as unknown as HTMLIFrameElement };
  const h = renderHook(() => { const o = useOynatma(tanim, 0, cerceve, SESSIZ); tur = o.tur; return o; });
  const sar = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  const dokunulana = async () => { for (let n = 0; n < 400 && h.result.current.imlec.dokunus === 0; n += 1) await sar(50); await sar(400); };
  return { h, sar, dokunulana };
}

it('beklenen hâl geç gelirken dokunuşun bildirimi hedefin üstünde bırakılmaz', async () => {
  const { h, sar, dokunulana } = oynat([{ secici: '#hal', icerir: 'Sürüm 8' }]);
  await dokunulana();
  expect(document.querySelector('#hal')!.textContent).toBe('Bekliyor');
  expect(document.querySelector('.tc-bildirim')).toBeNull();
  await sar(GEC_MS + 3000);
  expect(h.result.current.hal).toBe('bitti');
});

it('beklenen şey bildirimin kendisiyse öteki hâl gelene kadar kapatılmaz', async () => {
  const { h, sar, dokunulana } = oynat([{ secici: '.tc-bildirim', icerir: 'Plan canlıda' }, { secici: '#hal', icerir: 'Sürüm 8' }]);
  await dokunulana();
  expect(document.querySelector('.tc-bildirim')).not.toBeNull();
  await sar(GEC_MS + 3000);
  expect(h.result.current.hal).toBe('bitti');
});
