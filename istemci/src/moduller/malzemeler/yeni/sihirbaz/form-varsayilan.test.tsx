import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { YAZAN, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const UYARI = /Ölçüler formun varsayılanı/;
const dugme = (bas: string) => screen.getAllByRole('button').find((x) => x.textContent?.trim().startsWith(bas))!;
const cubukSec = async () => {
  yeniEkranAc('/malzemeler/yeni');
  await screen.findByRole('heading', { name: 'Tür ve aile' });
  fireEvent.click(document.querySelector('[data-aile="metal"]')!);
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Kalite ve standart/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^Islah, otomat/ }));
  fireEvent.click(dugme('C45'));
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Adımlar' })).getByRole('button', { name: /Form, ölçü, tolerans/ }));
  fireEvent.click(dugme('Yuvarlak çubuk'));
};
const cap = () => screen.getAllByRole('textbox', { name: /^Çap/ }).concat(screen.queryAllByRole('spinbutton', { name: /^Çap/ }))[0] as HTMLInputElement;

describe('Form adımında varsayılan ölçü uyarısı (4281)', () => {
  test('form seçilince gelen ölçü değişmeden durursa uyarı görünür; ölçü değişince kalkar', async () => {
    sunucuKur(YAZAN);
    await cubukSec();
    expect(screen.getByText(UYARI)).toBeTruthy();
    const ilk = cap().value;
    fireEvent.change(cap(), { target: { value: String(Number(ilk) + 5) } });
    expect(screen.queryByText(UYARI)).toBeNull();
  });

  test('"Bu ölçü doğru" uyarıyı kapatır; ölçü değişip yine varsayılana dönünce uyarı yeniden çıkar', async () => {
    sunucuKur(YAZAN);
    await cubukSec();
    const ilk = cap().value;
    fireEvent.click(screen.getByRole('button', { name: 'Bu ölçü doğru' }));
    expect(screen.queryByText(UYARI)).toBeNull();
    fireEvent.change(cap(), { target: { value: String(Number(ilk) + 5) } });
    fireEvent.change(cap(), { target: { value: ilk } });
    expect(screen.getByText(UYARI)).toBeTruthy();
  });

  test('"Bu ölçü doğru" yalnız onaylandığı form içindir; form değişince yeni formun varsayılanında uyarı yeniden çıkar', async () => {
    sunucuKur(YAZAN);
    await cubukSec();
    fireEvent.click(screen.getByRole('button', { name: 'Bu ölçü doğru' }));
    expect(screen.queryByText(UYARI)).toBeNull();
    fireEvent.click(dugme('Levha / sac'));
    expect(screen.getByText(UYARI)).toBeTruthy();
  });
});
