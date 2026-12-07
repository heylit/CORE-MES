import { afterEach, describe, expect, it } from 'vitest';
import { dikeyGorunumeGetir } from './dikey-gorunum.ts';

// jsdom yerleşim yapmaz: kapların ölçüsü ve kutuları sahtelenir. Kap 100-300 arası görünür; satır 20 px yüksekliğindedir.
function kur(satirUst: number, kaydirilabilir = true): { kab: HTMLElement; satir: HTMLElement } {
  const kab = document.createElement('div'), ic = document.createElement('div'), satir = document.createElement('div');
  kab.style.overflowY = kaydirilabilir ? 'auto' : 'visible';
  ic.append(satir); kab.append(ic); document.body.append(kab);
  Object.defineProperty(kab, 'scrollHeight', { value: 2000 });
  Object.defineProperty(kab, 'clientHeight', { value: 200 });
  kab.getBoundingClientRect = () => new DOMRect(0, 100, 400, 200);
  satir.getBoundingClientRect = () => new DOMRect(-500, satirUst - kab.scrollTop, 3000, 20);
  kab.scrollTop = 0; kab.scrollLeft = 50;
  return { kab, satir };
}

describe('dikeyGorunumeGetir (4246)', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('görünen satırda kaydırmaz; yatay kaydırmaya hiç dokunmaz', () => {
    const { kab, satir } = kur(150);
    dikeyGorunumeGetir(satir);
    expect([kab.scrollTop, kab.scrollLeft]).toEqual([0, 50]);
  });

  it('alttaki satırı alt kenara, üstteki satırı üst kenara getirir', () => {
    const alt = kur(400);
    dikeyGorunumeGetir(alt.satir);
    expect([alt.kab.scrollTop, alt.kab.scrollLeft]).toEqual([120, 50]);
    document.body.replaceChildren();
    const ust = kur(400);
    ust.kab.scrollTop = 350;
    dikeyGorunumeGetir(ust.satir);
    expect([ust.kab.scrollTop, ust.kab.scrollLeft]).toEqual([300, 50]);
  });

  it('kaydırılamayan ata atlanır', () => {
    const { kab, satir } = kur(400, false);
    dikeyGorunumeGetir(satir);
    expect(kab.scrollTop).toBe(0);
  });
});
