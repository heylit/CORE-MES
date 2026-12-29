import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { KodOkuyucu } from './KodOkuyucu.tsx';

// Tarayıcısız ortamda görüntü okunamaz; açık bütün kameraların bildirdiği kod doğrudan verilir.
const kameralar = vi.hoisted(() => new Map<object, (kod: string) => void>());
vi.mock('../veri/kamera.ts', async () => {
  const { useEffect, useRef } = await import('react');
  return {
    useKamera: (okundu: (kod: string) => void) => {
      const video = useRef(null);
      useEffect(() => { kameralar.set(video, okundu); return () => { kameralar.delete(video); }; });
      return { video, tuval: { current: null }, acik: true, hata: null, ac: () => Promise.resolve(), kapat: () => undefined, fotograftan: () => Promise.resolve() };
    },
  };
});
const kameraya = (kod: string) => { for (const oku of [...kameralar.values()]) oku(kod); };
const elle = (kod: string) => { for (const key of [...kod, 'Enter']) fireEvent.keyDown(document.body, { key }); };

describe.each([['kamera', kameraya], ['el okuyucu', elle]])('pencere açıkken okunan kod: %s', (ad, oku) => {
  const ciz = (altta: 'sayfada' | 'pencerede', ustte: 'yok' | 'okuyuculu' | 'okuyucusuz' | 'gizli') => {
    const [alt, ust] = [vi.fn(), vi.fn()];
    const okuyucu = <KodOkuyucu alansiz okundu={alt} />;
    render(<>
      {altta === 'sayfada' ? okuyucu : <div role="dialog">{okuyucu}</div>}
      {ustte !== 'yok' && <div role="dialog" hidden={ustte === 'gizli'}>{ustte === 'okuyuculu' && <KodOkuyucu alansiz okundu={ust} />}</div>}
    </>);
    oku('ORN-1');
    return [alt.mock.calls.length, ust.mock.calls.length];
  };
  it('üstte pencere yoksa ekranın ya da pencerenin okuyucusu okur', () => {
    expect(ciz('sayfada', 'yok')).toEqual([1, 0]);
  });
  it('pencere açıkken arkadaki ekran ve alttaki pencere okumaz', () => {
    expect(ciz('sayfada', 'okuyucusuz')).toEqual([0, 0]);
  });
  // El okuyucunun kodu altta pencere kaldıkça hiçbir okuyucuya gitmez (4675): açan ekran "önce açık pencereyi kapat" der.
  it('pencere üstünde pencere: kamerada yalnız üstteki okur, alttaki okumaz', () => {
    expect(ciz('pencerede', 'okuyuculu')).toEqual([0, ad === 'kamera' ? 1 : 0]);
  });
  it('kapalıyken sayfada gizli duran pencere okuyucuyu susturmaz', () => {
    expect(ciz('sayfada', 'gizli')).toEqual([1, 0]);
    expect(ciz('pencerede', 'gizli').at(0)).toBe(1);
  });
});
