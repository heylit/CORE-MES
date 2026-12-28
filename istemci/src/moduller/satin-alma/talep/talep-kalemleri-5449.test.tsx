import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { OnTalep, Talebim, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { ekranOlsun } from '../../../ortak/arayuz/kisa-kayit-test-ortak.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
type Kalem = Talebim['kalemler'][number];
const kalem = (ad: string, ek: Partial<Kalem> = {}): Kalem => ({ ad, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, ...ek });
const kod = (k: string) => ({ malzeme: { kalite: null, durum: null, islem: null, olcu: null, aciklama: null, ayrinti: [], kod: k } });
const talep = (n: number, ek: Partial<Talebim> = {}): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ST-ORN-${String(n)}`, baslik: `ORN konu ${String(n)}`, durum: 'siparis_verildi',
  ihtiyacTarihi: '2027-01-11', olusturma: `2026-10-${String(30 - n)}T08:00:00Z`, uretimEmriNo: null, kaynak: 'elle', kalemler: [kalem('ORN pul')], ...ek,
});
// 1: geç kalan kalem, en son gelecek kalem değildir. 2: iki kalemin biri siparişte ve geç. 3: siparişsiz. 4: iptal. 5: gelmiş, geç gelmişti. 6: zamanında.
const LISTE: Talebim[] = [
  talep(1, { kalemler: [
    kalem('ORN levha', { siparisTermini: '2027-01-08', ...kod('HM-ORN-21') }),
    kalem('ORN rulman 6204', { miktar: '40', siparisTermini: '2027-01-14', gelenMiktar: '15', uretimEmriNo: 'UE-ORN-3' }),
    kalem('ORN segman', { ihtiyacTarihi: '2027-01-18', siparisTermini: '2027-01-15', siparisPayAdedi: 2 }),
  ] }),
  talep(2, { durum: 'onayda', ihtiyacTarihi: '2027-01-06', kalemler: [kalem('ORN cıvata', { siparisTermini: '2027-01-12' }), kalem('ORN somun')] }),
  talep(3, { durum: 'degerlendirme' }),
  talep(4, { durum: 'iptal', kalemler: [kalem('ORN saplama', { siparisTermini: '2027-02-01' })] }),
  talep(5, { durum: 'teslim_alindi', kalemler: [kalem('ORN kama', { siparisTermini: '2027-01-13' })] }),
  talep(6, { kalemler: [kalem('ORN yay', { siparisTermini: '2027-01-11' })] }),
];
const PLAN: OnTalep = {
  kaynak: 'plan', malzeme: { no: 7, kod: 'HM-00007', ad: 'Deneme rulman' }, miktar: 6, birim: 'adet', gerekenTarih: '2026-11-10',
  emirler: ['UE-ORN-11'], stokBilinmiyor: false, hesap: { eksik: 6, siparis: 0, talep: 0, yoksayilan: 0 },
};
async function ac(liste: readonly Talebim[] = LISTE) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    if (adres.includes('/satin-alma-taleplerim?')) return json(200, { talepler: [...liste], toplam: liste.length } satisfies TaleplerimCevabi);
    if (adres.includes('/satin-alma-on-talepleri')) return json(200, { onTalepler: [PLAN], yoksayilanlar: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'Deneme Kişi', islemler: ['satin-alma.talep-ac', 'satin-alma.on-talep', 'sayfa.taleplerim'] });
  render(<MemoryRouter initialEntries={['/satin-alma/talepler?durum=hepsi']}><QueryClientProvider client={q}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  await within(await screen.findByRole('table', { name: 'Talepler' })).findAllByText(/ORN konu 1/);
  fireEvent.click(screen.getByRole('button', { name: /^Hepsi/ }));
  await screen.findAllByText(/ORN konu 4/);
}
const satirlar = () => [...document.querySelectorAll<HTMLElement>('table[aria-label="Talepler"] > tbody > tr')];
const kalemMi = (r: HTMLElement) => r.matches('[data-tur~="kalem"]');
const ust = (n: number) => satirlar().find((r) => !kalemMi(r) && r.textContent.includes(`ST-ORN-${String(n)}`))!;
const hucre = (r: HTMLElement, s: string) => r.querySelector(`td[data-sutun="${s}"]`)?.textContent ?? null;
const kalemler = () => satirlar().filter(kalemMi);
const ok = (r: HTMLElement) => r.querySelector<HTMLElement>('button[aria-expanded]')!;
const ara = (d: string) => { fireEvent.change(screen.getByLabelText('Ara'), { target: { value: d } }); };
const adlar = () => kalemler().map((r) => r.querySelector('td[data-sutun="talep"] .sa-tl-kalem > span')?.textContent);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('5449 Termin tarihi sütunu', () => {
  it('siparişteki kalemlerin en geç teslim günü yazar; rozet ihtiyaçtan kaç gün sonra olduğunu söyler', async () => {
    await ac();
    const termin = (n: number) => hucre(ust(n), 'termin');
    // Satırdaki iki tarihin farkı 4 gündür, geç kalan kalem 3 gün geçtir: rozet kalemin gecikmesini kendi sözüyle yazar.
    expect(termin(1)).toBe('15.01.20271 kalem 3 gün geç');
    expect(termin(2)).toBe('12.01.2027+6 gün1/2 siparişte');
    expect(termin(6), 'gününde gelen kalemde rozet yok').toBe('11.01.2027');
    expect([termin(3), termin(4)], 'siparişsiz ve iptal talepte termin uydurulmaz').toEqual(['—Girilmemiş', '—Girilmemiş']);
    expect(ust(2).querySelector('td[data-sutun="termin"] [title="İhtiyaçtan 6 gün sonra"]')).toBeTruthy();
  });

  it('siparişi verilmiş ama teslim günü yazılmamış kalem siparişsiz sayılmaz; termini olmadığı yazar, gelmişte yazmaz', async () => {
    const iki = [kalem('ORN mil', { siparisTermini: '2027-01-10' }), kalem('ORN burç')];
    await ac([talep(1, { kalemler: iki }), talep(2, { durum: 'teslim_alindi', kalemler: iki }), talep(3, { durum: 'onayda', kalemler: iki }), talep(4, { kalemler: [kalem('ORN burç')] })]);
    expect([1, 2, 3, 4].map((n) => hucre(ust(n), 'termin'))).toEqual(['10.01.20271 kalemin termini yok', '10.01.2027', '10.01.20271/2 siparişte', '—Girilmemiş']);
  });

  it('talebin termini beklenen kalemindir, gelen kalemin günü ve gecikmesi ona geçmez; hepsi gelmiş kalemde rozet soluktur', async () => {
    const gelen = kalem('ORN levha', { siparisTermini: '2027-01-14', gelenMiktar: '4' });
    await ac([talep(1, { kalemler: [gelen, kalem('ORN rulman', { siparisTermini: '2027-01-12' })] }), talep(2, { kalemler: [gelen, kalem('ORN rulman')] }),
      talep(3, { kalemler: [gelen] }), talep(4, { durum: 'onayda', kalemler: [gelen, kalem('ORN burç')] })]);
    expect([1, 2, 3, 4].map((n) => hucre(ust(n), 'termin'))).toEqual(['12.01.2027+1 gün', '14.01.20271 kalemin termini yok', '14.01.2027+3 gün', '14.01.20271/2 siparişte']);
    expect(ust(3).querySelector('td[data-sutun="termin"] .tc-rozet')?.className).toContain('tc-rozet-pasif');
  });

  it('gelmiş talebin gecikmesi kırmızı durmaz', async () => {
    await ac();
    const ton = (n: number) => ust(n).querySelector('td[data-sutun="termin"] .tc-rozet')?.className.match(/tc-rozet-(hata|pasif)/)?.[1];
    expect([ton(2), ton(5)]).toEqual(['hata', 'pasif']);
  });

  it('termine göre sıralanır, termini olmayan sonda kalır', async () => {
    await ac();
    fireEvent.click(screen.getByRole('button', { name: 'Termin tarihi sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Artan sırala' }));
    expect(satirlar().map((r) => hucre(r, 'no')).slice(0, 4)).toEqual(['ST-ORN-6', 'ST-ORN-2', 'ST-ORN-5', 'ST-ORN-1']);
  });
});

describe('5449 Talepler tablosunda açılır kalemler', () => {
  it('kalemler kapalı gelir; ok talebin kalemlerini kendi satırlarında açar ve kapatır, talebin sayfasına gitmez', async () => {
    await ac();
    expect(kalemler()).toEqual([]);
    fireEvent.click(ok(ust(1)));
    expect(adlar()).toEqual(['ORN levha', 'ORN rulman 6204', 'ORN segman']);
    const [levha, rulman, segman] = kalemler() as [HTMLElement, HTMLElement, HTMLElement];
    const oku = (r: HTMLElement) => ['no', 'talep', 'durum', 'ihtiyac', 'termin', 'kalem', 'sebep'].map((s) => hucre(r, s));
    expect(oku(levha)).toEqual(['1. kalem', 'ORN levha4 adet · HM-ORN-21', 'Siparişte', '11.01.2027', '08.01.2027', '', '']);
    expect(oku(rulman)).toEqual(['2. kalem', 'ORN rulman 620440 adet, 15 geldi', 'Siparişte', '11.01.2027', '14.01.2027+3 gün', '', 'UE-ORN-3']);
    expect(oku(segman), 'kalemin kendi ihtiyaç günü').toEqual(['3. kalem', 'ORN segman4 adet', 'Siparişte', '18.01.2027', '15.01.20272 firmada', '', '']);
    expect(hucre(rulman, 'eden'), 'talebe ait bilgi kalemde yinelenmez').toBe('');
    fireEvent.click(ok(ust(1)));
    expect(kalemler()).toEqual([]);
    expect(ust(1)).toBeTruthy();
  });

  it('ön talebin kalemi yoktur, oku da yoktur', async () => {
    await ac();
    const on = satirlar().find((r) => r.textContent.includes('Deneme rulman'))!;
    expect(on.querySelector('button[aria-expanded]')).toBeNull();
    expect(ust(1).querySelector('button[aria-expanded]')).toBeTruthy();
  });

  it('aranan yalnız kalemde yazıyorsa talep kendiliğinden açılır ve o kalem işaretlenir; başlıkta yazıyorsa açılmaz; elle kapatılan kapalı kalır', async () => {
    await ac();
    ara('rulman 6204');
    await waitFor(() => { expect(adlar()).toEqual(['ORN levha', 'ORN rulman 6204', 'ORN segman']); });
    expect(kalemler().filter((r) => r.matches('[data-tur~="eslesen"]')).map((r) => hucre(r, 'no'))).toEqual(['2. kalem']);
    fireEvent.click(ok(ust(1)));
    expect(kalemler()).toEqual([]);
    ara('konu 1');
    await waitFor(() => { expect(ust(2)).toBeUndefined(); });
    expect(kalemler()).toEqual([]);
    ara('rulman 6204');
    await waitFor(() => { expect(kalemler()).toHaveLength(3); });
  });

  it('üç noktadaki "Kalemleri aç" bütün taleplerin kalemlerini açar, "Kalemleri kapat" kapatır', async () => {
    await ac();
    const sec = (ad: string) => { fireEvent.click(screen.getByRole('button', { name: ad, hidden: true })); };
    sec('Kalemleri aç');
    expect(kalemler()).toHaveLength(LISTE.reduce((n, t) => n + t.kalemler.length, 0));
    sec('Kalemleri kapat');
    expect(kalemler()).toEqual([]);
  });

  it('çok talebin kalemi eşleşince hiçbiri kendiliğinden açılmaz; toplu açma da yüzden çok talepte uyarır', async () => {
    const cok = (n: number) => Array.from({ length: n }, (_, i) => talep(i + 1, { olusturma: '2026-10-01T08:00:00Z', kalemler: [kalem('ORN pul')] }));
    await ac(cok(20));
    ara('pul');
    await waitFor(() => { expect(kalemler()).toHaveLength(20); });
    cleanup();
    await ac(cok(21));
    ara('pul');
    await waitFor(() => { expect(satirlar()).toHaveLength(21); });
    expect(kalemler()).toEqual([]);
    fireEvent.click(ok(ust(21)));
    expect(kalemler()).toHaveLength(1);
    cleanup();
    await ac(cok(101));
    fireEvent.click(screen.getByRole('button', { name: 'Kalemleri aç', hidden: true }));
    expect(kalemler()).toEqual([]);
    expect(await screen.findByText(/En çok 100 talebin kalemleri/)).toBeTruthy();
    // Az talepte açılan kalemler, arama silinip liste uzayınca açık kalmaz.
    ara('ORN-5');
    await waitFor(() => { expect(satirlar()).toHaveLength(11); });
    fireEvent.click(screen.getByRole('button', { name: 'Kalemleri aç', hidden: true }));
    expect(kalemler()).toHaveLength(11);
    ara('');
    await waitFor(() => { expect(satirlar(), '101 talep ve ön talep').toHaveLength(102); });
    expect(kalemler()).toEqual([]);
  });

  it('aranan talep başka durumdaysa kaç tane olduğu yazar, düğmesi hepsinde gösterir', async () => {
    await ac();
    fireEvent.click(screen.getByRole('button', { name: /^İptal/ }));
    ara('rulman 6204');
    expect(await screen.findByText('Bu durumda yok; öteki durumlarda 1 tane var.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hepsinde göster' }));
    await waitFor(() => { expect(adlar()).toContain('ORN rulman 6204'); });
    ara('böyle bir şey yok');
    expect(await screen.findByText('Bu süzgeçle talep yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hepsinde göster' })).toBeNull();
  });

  it('telefonda arama talebi açmaz, bulduğu kalemi kısa kayda yazar; termin ve rozeti kapalı kayıtta görünür', async () => {
    ekranOlsun(true);
    await ac();
    const kisa = () => [...document.querySelectorAll('.tc-kisa')].map((k) => k.textContent);
    expect(kisa().find((m) => m.includes('ST-ORN-2'))).toContain('Termin 12.01.2027+6 gün');
    expect(kisa().join(' ')).not.toContain('ORN rulman 6204');
    ara('rulman 6204');
    await waitFor(() => { expect(kisa()).toHaveLength(1); });
    expect(kisa()[0]).toContain('ORN rulman 6204 · 40 adet');
    expect(kalemler()).toEqual([]);
  });
});
