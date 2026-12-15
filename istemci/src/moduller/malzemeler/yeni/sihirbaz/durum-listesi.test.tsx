import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { YAZAN, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';
import { KISA_LISTE, kisaListe } from './kisa-liste.ts';

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const sira = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe('kısa liste kuralı (4281)', () => {
  test('en çok 10 seçenek kısalmaz; 11 seçenekte ilk 8 görünür', () => {
    expect(KISA_LISTE).toBe(8);
    expect(kisaListe(sira(10), () => false)).toEqual(sira(10));
    expect(kisaListe(sira(11), () => false)).toEqual(sira(8));
  });

  test('ilk 8 dışındaki seçili ya da yaygın seçenek görünür kalır', () => {
    expect(kisaListe(sira(14), (x) => x === 9 || x === 13)).toEqual([...sira(8), 9, 13]);
  });
});

const kondisyon = async () => {
  yeniEkranAc('/malzemeler/yeni?kopya=mornek1');
  await screen.findAllByRole('heading', { name: /Form, ölçü, tolerans|Özet ve kayıt/ });
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Kondisyon, üretim, yüzey/ }));
  await screen.findByRole('heading', { name: 'Standartlar', level: 4 });
};
const isil = () => screen.getByRole('radiogroup', { name: 'Isıl işlem / temper durumu' });
const secenekSayisi = () => within(isil()).getAllByRole('radio').length;
// Düğme listenin kendi grubunda durur; başka uzun listelerin (standartlar) düğmesi sayılmaz.
const tumu = () => within(isil().closest<HTMLElement>('.tc-my-sgrup')!).queryAllByRole('button', { name: /^Tümünü göster \(\d+ daha\)$/ });

describe('Kondisyon adımında uzun liste (4281)', () => {
  test('uzun liste kısa gelir; "Tümünü göster" tam listeyi açar ve sayısı gizlenenlere eşittir', async () => {
    sunucuKur(YAZAN);
    await kondisyon();
    const kisa = secenekSayisi();
    const d = tumu()[0]!;
    const gizli = Number(/\((\d+) daha\)/.exec(d.textContent ?? '')![1]);
    expect(gizli).toBeGreaterThan(0);
    fireEvent.click(d);
    expect(secenekSayisi()).toBe(kisa + gizli);
  });

  test('seçilen ve ilk 8 dışında kalan seçenek liste kısaldığında da görünür', async () => {
    sunucuKur(YAZAN);
    await kondisyon();
    fireEvent.click(tumu()[0]!);
    const son = within(isil()).getAllByRole('radio').at(-1)!;
    const ad = son.textContent!;
    fireEvent.click(son);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Teknik özellikler/ }));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Kondisyon, üretim, yüzey/ }));
    await screen.findByRole('heading', { name: 'Standartlar', level: 4 });
    expect(within(isil()).getByRole('radio', { name: ad }).getAttribute('aria-checked')).toBe('true');
    expect(tumu().length).toBeGreaterThan(0);
  });

  test('arama ve "uyumsuz seçenekleri göster" listeyi kısaltmaz', async () => {
    sunucuKur(YAZAN);
    await kondisyon();
    const kisa = secenekSayisi();
    const gizli = Number(/\((\d+) daha\)/.exec(tumu()[0]!.textContent ?? '')![1]);
    fireEvent.click(screen.getByRole('button', { name: /Uyumsuz seçenekleri göster/ }));
    expect(secenekSayisi()).toBeGreaterThanOrEqual(kisa + gizli);
    expect(tumu()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Uyumsuz seçenekleri gizle' }));
    expect(tumu().length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Durum ve işlemde ara' }), { target: { value: 'a' } });
    expect(tumu()).toHaveLength(0);
  });
});
