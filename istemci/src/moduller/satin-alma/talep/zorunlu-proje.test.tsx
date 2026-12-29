import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcikEmirlerCevabi, HizliAcGovdesi, ProjeSecenekleriCevabi, TalepKategorileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { DOP, GENEL_PROJE, TKM, URT, kategoriCevabi } from './kategori-test-ortak.ts';
import { TalepAc } from './TalepAc.tsx';

// Talepte proje zorunludur. Emirli talebin projesi emirden, sarf, takım ve kalite talebinin projesi yılın genel projesinden gelir.
const PROJE = { id: 5, kod: '26-ORN-005', ad: 'ORN gövde' };
const YENI = { id: 6, kod: '26-ORN-006', ad: 'ORN yeni proje' };
const emir = (id: number, proje: { id: number; kod: string; ad: string } | null): AcikEmirlerCevabi['emirler'][number] =>
  ({ id, emirNo: `ORN-UE-${String(id)}`, parcaNo: 'ORN-P', parcaAd: 'ORN parça', durum: 'uretimde', proje, musteriTermini: null }) as AcikEmirlerCevabi['emirler'][number];

function kur({ kategoriler = kategoriCevabi(URT, TKM), islemler = [] as string[], liste = [PROJE], projeOkunur }: { kategoriler?: TalepKategorileriCevabi; islemler?: string[]; liste?: ProjeSecenekleriCevabi['projeler']; projeOkunur?: Promise<void> } = {}) {
  const gonderilen: HizliAcGovdesi[] = [];
  const projeler: ProjeSecenekleriCevabi = { projeler: liste };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = new URL(adres, 'http://ornek').pathname;
    const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
    if (yol.endsWith('/oturum')) return json({ kullanici: { id: 1, ad: 'ORN kişi', kullaniciAdi: 'orn', islemler, parolaDegismeli: false, istasyonId: null } });
    if (yol.endsWith('/kategori-secenekleri')) return json(kategoriler);
    if (yol.endsWith('/proje-secenekleri')) { await projeOkunur; return json(projeler); }
    if (yol.endsWith('/satin-alma-acik-emirler')) return json({ emirler: [emir(31, PROJE), emir(32, null)] } satisfies AcikEmirlerCevabi);
    if (yol.endsWith('/satin-alma-malzeme-secenekleri')) return json({ malzemeler: [] });
    if (yol.endsWith('/hizli-ac')) { gonderilen.push(JSON.parse(String(istek?.body)) as HizliAcGovdesi); return json({ id: 't1', no: 'ORN-1', durum: 'acik' }); }
    return json({ kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }, 404);
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><TalepAc /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  return { gonderilen, projeler };
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const bas = async (name: string) => { fireEvent.click(await screen.findByRole('button', { name })); };
const gonder = () => { fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ })); };
const proje = () => screen.getByRole('button', { name: 'Proje' });
const sec = async (kutu: HTMLElement, ad: RegExp) => { fireEvent.click(kutu); fireEvent.click(await screen.findByRole('option', { name: ad })); };
const kalemYaz = () => {
  fireEvent.focus(screen.getAllByRole('combobox', { name: /^(Malzeme|Hizmet)$/ }).at(-1)!);
  fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
  fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: 'ORN mil' } });
  fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
  fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '2' } });
};

describe('5450 talepte zorunlu proje', () => {
  it('hiç aktif proje yoksa kutu bunu söyler ve açılmaz', async () => {
    kur({ liste: [] });
    await bas('URT · Üretim');
    await waitFor(() => { expect(proje().textContent).toBe('Aktif proje yok'); });
    expect((proje() as HTMLButtonElement).disabled).toBe(true);
    gonder();
    expect(document.getElementById('talep-proje')?.textContent).toContain('Proje seçin.');
  });

  it('projeler okunurken kutu "Aktif proje yok" demez', async () => {
    let birak = (): void => { /* istek bekler */ };
    kur({ liste: [], projeOkunur: new Promise((coz) => { birak = coz; }) });
    await bas('URT · Üretim');
    expect(proje().textContent).toBe('Proje seçin');
    birak();
    await waitFor(() => { expect(proje().textContent).toBe('Aktif proje yok'); });
  });

  it('Üretim talebi proje seçilmeden gönderilmez, nedeni alanda yazar; seçilince seçilen proje gider', async () => {
    const { gonderilen } = kur();
    await bas('URT · Üretim');
    kalemYaz();
    expect(proje().textContent).toBe('Proje seçin');
    expect(screen.queryByRole('alert')).toBeNull();
    gonder();
    expect(document.getElementById('talep-proje')?.textContent).toContain('Proje seçin.');
    expect(document.getElementById('talep-proje')?.dataset['hatali']).toBe('true');
    // Düğme uzun formun altındadır: imleç ilk eksik alana gider.
    expect(document.activeElement).toBe(proje());
    expect(gonderilen).toEqual([]);
    await sec(proje(), /26-ORN-005/);
    expect(document.getElementById('talep-proje')?.dataset['hatali']).toBeUndefined();
    gonder();
    await waitFor(() => { expect(gonderilen.map((g) => g.projeId)).toEqual([5]); });
  });

  it('Takımhane talebinde yılın genel projesi seçili gelir ve kimliğini sunucu yazar; başka proje seçilip geri dönülebilir', async () => {
    const { gonderilen } = kur({ kategoriler: kategoriCevabi(URT, { ...TKM, genelProje: { ...GENEL_PROJE, id: 901 } }) });
    await bas('TKM · Takımhane');
    expect(proje().textContent).toBe('26-URT-GEN · Üretim ve fabrika genel');
    expect(screen.getByText(/Yılın genel projesi hazır gelir/)).toBeTruthy();
    await sec(proje(), /26-ORN-005/);
    expect(proje().textContent).toContain('26-ORN-005');
    await sec(proje(), /26-URT-GEN/);
    // Hazır gelen proje kategoriyle birlikte gider: Üretim'de yeniden seçim istenir.
    await bas('URT · Üretim');
    expect(proje().textContent).toBe('Proje seçin');
    await bas('TKM · Takımhane');
    kalemYaz();
    gonder();
    await waitFor(() => { expect(gonderilen.map((g) => g.projeId)).toEqual([null]); });
  });

  it('genel proje daha açılmamışsa kodu görünür; seçilip bırakılan proje gönderilmez', async () => {
    const { gonderilen } = kur({ kategoriler: kategoriCevabi(TKM) });
    await screen.findByRole('button', { name: 'TKM · Takımhane', pressed: true });
    expect(proje().textContent).toBe('26-URT-GEN · Üretim ve fabrika genel');
    await sec(proje(), /26-ORN-005/);
    await sec(proje(), /26-URT-GEN/);
    kalemYaz();
    gonder();
    await waitFor(() => { expect(gonderilen.map((g) => g.projeId)).toEqual([null]); });
  });

  it('emirli talepte proje emirden gelir; emrin projesi yoksa söylenir ama talep gider', async () => {
    const { gonderilen } = kur({ kategoriler: kategoriCevabi(DOP) });
    await screen.findByRole('button', { name: 'DOP · Hizmet', pressed: true });
    const emirKutusu = () => screen.getAllByRole('button', { name: 'Üretim emri' })[0]!;
    await sec(emirKutusu(), /ORN-UE-31/);
    expect((screen.getByRole('textbox', { name: /^Proje/ }) as HTMLInputElement).value).toBe('26-ORN-005 · ORN gövde');
    await sec(emirKutusu(), /ORN-UE-32/);
    expect((screen.getByRole('textbox', { name: /^Proje/ }) as HTMLInputElement).value).toBe('Emrin projesi yok');
    expect(screen.getByText('Talep projesiz gider; emre projeyi Planlama bağlar.')).toBeTruthy();
    kalemYaz();
    gonder();
    await waitFor(() => { expect(gonderilen.map((g) => [g.uretimEmriId, g.projeId])).toEqual([[32, null]]); });
  });

  it('proje açabilen yeni sekmeye gider, dönünce açtığı proje listededir; açamayana kimin açacağı yazılır', async () => {
    const { projeler } = kur({ islemler: ['projeler.yaz'] });
    await bas('URT · Üretim');
    const bag = await screen.findByRole('link', { name: 'Yeni proje aç, yeni sekmede' });
    expect([bag.getAttribute('href'), bag.getAttribute('target')]).toEqual(['/projeler?yeni=1', '_blank']);
    expect(screen.queryByText(/Proje yoksa Planlama açar/)).toBeNull();
    projeler.projeler.push(YENI);
    fireEvent(window, new Event('visibilitychange'));
    fireEvent.click(proje());
    expect(await screen.findByRole('option', { name: /26-ORN-006/ })).toBeTruthy();
    cleanup();
    kur();
    await bas('URT · Üretim');
    expect(await screen.findByText(/Proje yoksa Planlama açar/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Yeni proje aç/ })).toBeNull();
  });
});
