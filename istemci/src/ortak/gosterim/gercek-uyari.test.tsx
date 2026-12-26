import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useGercekUyari } from './gercek-uyari.ts';

beforeEach(() => { vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 10, 10)); });
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; });
const SECICILER = [{ secici: '.bant[data-durum="durdu"]', yazi: '.hal' }];
function Gozcu() { return <output>{useGercekUyari(SECICILER, '.oynatici') ?? 'yok'}</output>; }
const ekle = async (html: string) => { await act(async () => { document.body.insertAdjacentHTML('beforeend', html); await Promise.resolve(); }); };
const yazi = () => screen.getByRole('status').textContent;

it('açılışta duran uyarı ve oynatıcının kendi uyarısı sayılmaz; yeni uyarı sayılır', async () => {
  document.body.innerHTML = '<p role="alert">Eski uyarı</p>';
  render(<Gozcu />);
  await ekle('<div class="oynatici"><p role="alert">Oynatıcınınki</p></div>');
  // Ekran aynı uyarıyı yeniden çizerse yeni değildir.
  await ekle('<p role="alert">Eski uyarı</p>');
  expect(yazi()).toBe('yok');
  await ekle('<p role="alert">Bağlantı koptu</p>');
  expect(yazi()).toBe('Bağlantı koptu');
});

describe('sayfanın kendi uyarı yeri', () => {
  const BANT = '<section class="bant" data-durum="calisiyor" aria-label="Aktif iş emri"><div class="hal"><b>Duruş</b><small><span>00:01:12</span> · Makine Arızası</small></div></section>';
  const durum = async (deger: string) => { await act(async () => { document.querySelector('.bant')?.setAttribute('data-durum', deger); await Promise.resolve(); }); };

  it('hâli ve nedeni yazar, akan süreyi yazmaz; uyarı geçince yazı kalkar', async () => {
    document.body.innerHTML = BANT;
    render(<Gozcu />);
    expect(yazi()).toBe('yok');
    await durum('durdu');
    expect(yazi()).toBe('Duruş · Makine Arızası');
    await durum('calisiyor');
    expect(yazi()).toBe('yok');
  });

  it('gösterim duruşta açıldıysa o duruş sayılmaz, iş sürüp aynı nedenle yeniden durursa sayılır', async () => {
    document.body.innerHTML = BANT.replace('calisiyor', 'durdu');
    render(<Gozcu />);
    await ekle('<p>başka değişiklik</p>');
    expect(yazi()).toBe('yok');
    await durum('calisiyor');
    await durum('durdu');
    expect(yazi()).toBe('Duruş · Makine Arızası');
  });
});
