import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { tabloTercihleriniSifirla } from '../../../../ortak/veri/tablo-tercihi.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { OKUYAN, json, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

type Kayit = Record<string, unknown>;
const kart = (no: number, tur: string, ek: Kayit = {}) => ({
  kimlik: `m${String(no)}`, no, surum: 1, kayit: { ...ornekKayit(`m${String(no)}`, `ORN-${String(no)}`, `Örnek ${tur} ${String(no)}`, tur), ...ek },
});
const PLASTIK = { fam: 'plastik', cls: 'muhendislik', grade: 'POM-C' };
const KARTLAR = [
  kart(1, 'hammadde'), kart(2, 'hammadde', PLASTIK), kart(3, 'hammadde', { ...PLASTIK, onay: { durum: 'onayda' } }), kart(4, 'mamul'),
  kart(5, 'yarimamul', { g: { ad: 'Örnek mil', tip: 'Mil' } }), kart(6, 'sarf', { g: { ad: 'Örnek sarf', kat: 'kesici' } }),
];
const ekran = (genis: boolean) => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: genis && q.includes('min-width'), addEventListener: () => undefined, removeEventListener: () => undefined }));
};
const ac = async () => {
  sunucuKur(OKUYAN, { 'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: KARTLAR, toplam: KARTLAR.length }) });
  yeniEkranAc('/malzemeler');
  await screen.findByRole('table', { name: 'Malzeme kataloğu' });
};
const dugme = () => screen.getByRole('button', { name: 'Ağaç' });
const agac = () => screen.queryByRole('navigation', { name: 'Malzeme ağacı' });
const dallar = () => [...agac()!.querySelectorAll('.tc-mk-dal')].map((d) => d.textContent);
const dal = (ad: RegExp) => within(agac()!).getAllByRole('button', { name: ad }).find((d) => d.className === 'tc-mk-dal')!;
const secili = () => agac()!.querySelector('.tc-mk-dal[aria-current="true"]')?.textContent;
const nolar = () => KARTLAR.map((k) => (k.kayit['com'] as { kod: string }).kod).filter((kod) => screen.queryByText(kod) !== null);
const sekme = (ad: RegExp) => screen.getByRole('tab', { name: ad });

beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('4715 Katalog: istenince açılan ağaç', () => {
  test('kapalı başlar; açık bırakılırsa ekran yeniden açılınca açık gelir', async () => {
    ekran(true);
    await ac();
    expect(agac()).toBeNull();
    expect(dugme().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(dugme());
    expect(dallar()).toEqual(['Bütün malzemeler6', 'Hammadde3', 'Yarı mamul1', 'Mamul1', 'Sarf malzemesi1']);
    cleanup();
    await ac();
    expect(agac()).not.toBeNull();
    fireEvent.click(dugme());
    cleanup();
    await ac();
    expect(agac()).toBeNull();
  });

  test('dal seçilince liste o dala iner ve sayı listedeki kart sayısıdır; tür sekmesi aynı seçimi gösterir', async () => {
    ekran(true);
    await ac();
    fireEvent.click(dugme());
    fireEvent.click(dal(/^Hammadde/));
    expect(sekme(/^Hammadde/).getAttribute('aria-selected')).toBe('true');
    expect(dallar()).toContain('Plastik2');
    fireEvent.click(dal(/^Plastik/));
    expect(secili()).toBe('Plastik2');
    expect(sekme(/^Hammadde/).getAttribute('aria-selected')).toBe('true');
    expect(nolar()).toEqual(['ORN-2', 'ORN-3']);
    const sinif = dallar()[dallar().indexOf('Plastik2') + 1]!;
    fireEvent.click(dal(new RegExp(`^${sinif.replace(/2$/, '').slice(0, 6)}`)));
    expect(secili()).toBe(sinif);
    expect(nolar()).toEqual(['ORN-2', 'ORN-3']);
    fireEvent.click(dal(/^Bütün/));
    expect(nolar()).toHaveLength(6);
    expect(sekme(/^Tümü/).getAttribute('aria-selected')).toBe('true');
  });

  test('sekmeden seçilen tür ağaçta seçili ve açık gelir; kategori adı türü yinelemez', async () => {
    ekran(true);
    await ac();
    fireEvent.click(dugme());
    fireEvent.click(sekme(/^Yarı mamul/));
    expect(secili()).toBe('Yarı mamul1');
    expect(dallar()).toContain('Mil1');
    fireEvent.click(sekme(/^Sarf/));
    expect(dallar()).not.toContain('Mil1');
    expect(dallar().some((d) => d?.includes('·'))).toBe(false);
    fireEvent.click(dal(/^Bütün/));
    expect(secili()).toBe('Bütün malzemeler6');
  });

  test('sayılar arama ve öteki süzgeçlerle birlikte değişir; boş dal çizilmez', async () => {
    ekran(true);
    await ac();
    fireEvent.click(dugme());
    fireEvent.click(screen.getByRole('button', { name: /^Onay bekleyen/ }));
    expect(dallar()).toEqual(['Bütün malzemeler1', 'Hammadde1']);
    fireEvent.click(dal(/^Hammadde/));
    expect(dallar()).toContain('Plastik1');
    expect(nolar()).toEqual(['ORN-3']);
  });

  test('klavye: aşağı ve yukarı ok dallar arasında gezer, sağ ok açar, sol ok kapatır', async () => {
    ekran(true);
    await ac();
    fireEvent.click(dugme());
    dal(/^Bütün/).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(dal(/^Hammadde/));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(dallar()).toContain('Plastik2');
    expect(nolar()).toHaveLength(6);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(dallar()).not.toContain('Plastik2');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(dal(/^Bütün/));
  });

  test('dar ekranda ağaç listenin üstüne açılır, Esc kapatır; masaüstündeki açık tercihi darda kendiliğinden açılmaz', async () => {
    localStorage.setItem('tmi-malzemeler-katalog-agac', 'true');
    ekran(false);
    await ac();
    expect(agac()).toBeNull();
    fireEvent.click(dugme());
    const panel = screen.getByRole('dialog', { name: 'Malzeme ağacı' });
    expect(within(panel).getByRole('navigation', { name: 'Malzeme ağacı' })).toBeTruthy();
    fireEvent.click(dal(/^Mamul/));
    expect(nolar()).toEqual(['ORN-4']);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(agac()).toBeNull();
  });
});
