import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AcikEmirlerCevabi, MalzemeSecenekleriCevabi, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepAc } from './TalepAc.tsx';
import { TEK_KATEGORI, kategoriGeldi } from './kategori-test-ortak.ts';

// 4439: Yeni talep formu tek çerçevede tek tablo gibi; kalem seçimi satırın hücresinde, "Adıyla yazın" arama listesinin altında,
// kalemin ikincil alanları satırın altındaki ayrıntıda.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const KARTLAR = { malzemeler: [{ no: 7, kod: 'ORN-MLZ-0007', ad: 'ORN rulman', birim: 'adet', kategori: null, katalogId: null }] } satisfies MalzemeSecenekleriCevabi;
const EMIRLER = { emirler: [] } satisfies AcikEmirlerCevabi;
const kalemKimligi = (n: number) => `00000000-0000-4000-8000-0000000000a${String(n)}`;
const TALEP = {
  id: '00000000-0000-4000-8000-000000000001', no: 'ORN-ST-001', baslik: 'ORN talep', durum: 'taslak', ihtiyacTarihi: null, olusturma: '2026-12-01T08:00:00Z',
  uretimEmriNo: null, kaynak: 'elle', surum: 1, duzenlenebilir: true,
  kalemler: [
    { id: kalemKimligi(1), ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, aciklama: '' },
    { id: kalemKimligi(2), ad: 'ORN kaplama', miktar: '5', birim: 'adet', kartBekliyor: false, uygulanan: { no: 9, kod: 'ORN-P-9', ad: 'ORN parça' }, fasonAdim: null, aciklama: '' },
  ],
} as unknown as Talebim;

let aramalar: string[] = [];

function kur(duzenlenen: Talebim | null = null) {
  aramalar = [];
  const gonderilen: { kalemler: Record<string, unknown>[] }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?')) { aramalar.push(yol); return json(200, KARTLAR); }
    if (yol === '/satin-alma-talepleri/kategori-secenekleri') return json(200, TEK_KATEGORI);
    if (yol === '/satin-alma-acik-emirler') return json(200, EMIRLER);
    if (yol.startsWith('/satin-alma-cizim') || yol.startsWith('/cizim')) return json(200, { cizimler: [] });
    if (yol === '/satin-alma-talepleri/hizli-ac') { gonderilen.push(JSON.parse(String(istek?.body))); return json(409, { kod: 'CAKISMA', mesaj: 'ORN reddedildi.' }); }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const { container } = render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><TalepAc duzenlenen={duzenlenen} /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  return { gonderilen, container };
}
const arama = () => screen.getAllByRole('combobox', { name: /^(Malzeme|Hizmet)$/ }).at(-1)!;
const kalem = (n: number) => screen.getByRole('listitem', { name: `Kalem ${String(n)}` });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4439 Yeni talep formu tek tablo', () => {
  it('tek çerçeve: numaralı bölüm ve ikinci başlık yok; üst bilgi, kalemler ve çizim aynı çerçevede', () => {
    const { container } = kur();
    expect(container.querySelectorAll('.sa-talep-belge')).toHaveLength(1);
    expect(container.querySelector('.tc-fbolum')).toBeNull();
    expect(screen.queryByText('Satın alma talebi')).toBeNull();
    const belge = container.querySelector('.sa-talep-belge')!;
    expect([...belge.children].map((b) => b.getAttribute('aria-label'))).toEqual(['Talep bilgisi', 'Kalemler', 'Çizim']);
  });

  it('kalem seçimi satırın hücresinde; "Adıyla yazın" ve "Yeni kart aç" yalnız arama listesi açıkken, listenin altında', () => {
    kur();
    expect(within(kalem(1)).getByRole('combobox', { name: 'Malzeme' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Adıyla yazın' })).toBeNull();
    expect(screen.queryByText(/Listede yok mu/)).toBeNull();
    fireEvent.focus(arama());
    const liste = screen.getByRole('listbox', { name: /malzeme kartları/ });
    const alt = screen.getByRole('button', { name: 'Adıyla yazın' }).closest('.sa-talep-liste-alt')!;
    expect(alt.parentElement).toBe(liste);
    expect(within(alt as HTMLElement).getByRole('link', { name: 'Yeni kart aç' }).getAttribute('target')).toBe('_blank');
  });

  it('adıyla yazılan kalem: ad ve birim kutusu, "kart bekliyor"; gövdede kart yok', async () => {
    const { gonderilen } = kur();
    fireEvent.focus(arama());
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    expect(within(kalem(1)).getByText('Kartsız kalem')).toBeTruthy();
    fireEvent.change(within(kalem(1)).getByLabelText('Kalem adı'), { target: { value: 'ORN özel parça' } });
    fireEvent.change(within(kalem(1)).getByLabelText('Birim'), { target: { value: 'adet' } });
    fireEvent.change(within(kalem(1)).getByLabelText(/^Miktar/), { target: { value: '2' } });
    await kategoriGeldi();
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.kalemler[0]).toMatchObject({ malzemeNo: null, ad: 'ORN özel parça', birim: 'adet', miktar: '2' });
  });

  it('adıyla yazılan kalemde yazdıkça arar; listeden seçilen kart gövdeye kartıyla gider', async () => {
    const { gonderilen } = kur();
    fireEvent.focus(arama());
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.change(within(kalem(1)).getByRole('combobox', { name: 'Kalem adı' }), { target: { value: 'ORN rul' } });
    await waitFor(() => expect(aramalar.at(-1)).toContain('ara=ORN+rul'));
    fireEvent.click(await screen.findByRole('option', { name: /ORN-MLZ-0007/ }));
    expect(within(kalem(1)).queryByText('Kart seçilmedi')).toBeNull();
    expect(within(kalem(1)).getByTitle('Kart seçildi')).toBeTruthy();
    expect(within(kalem(1)).getByText('ORN rulman')).toBeTruthy();
    expect(within(kalem(1)).getByRole('button', { name: 'Kalem 1: kartı değiştir' })).toBeTruthy();
    fireEvent.change(within(kalem(1)).getByLabelText(/^Miktar/), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.kalemler[0]).toMatchObject({ malzemeNo: 7, ad: '', birim: '', miktar: '4' });
  });

  it('4848: aranan metin "Adıyla yazın" ile kaybolmaz; Enter yazılan adı ilk karta çevirmez, okla seçilen kartı seçer', async () => {
    kur();
    fireEvent.change(arama(), { target: { value: 'ORN ru' } });
    await screen.findByRole('option', { name: /ORN-MLZ-0007/ });
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    const ad = () => within(kalem(1)).getByRole('combobox', { name: 'Kalem adı' });
    expect((ad() as HTMLInputElement).value).toBe('ORN ru');
    fireEvent.click(ad());
    await screen.findByRole('option', { name: /ORN-MLZ-0007/ });
    expect(ad().getAttribute('aria-activedescendant')).toBeNull();
    fireEvent.keyDown(ad(), { key: 'Enter' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(within(kalem(1)).getByText('Kartsız kalem')).toBeTruthy();
    fireEvent.click(ad());
    // Ok, liste yazılan ada yetişince satır işaretler.
    await waitFor(() => { fireEvent.keyDown(ad(), { key: 'ArrowDown' }); expect(ad().getAttribute('aria-activedescendant')).not.toBeNull(); });
    fireEvent.keyDown(ad(), { key: 'Enter' });
    expect(within(kalem(1)).getByText('ORN-MLZ-0007')).toBeTruthy();
  });

  it('4848: yazılıp seçilmeden bırakılan metin seçilmemiş görünür; "Bu adla yazın" metni kalemin adı yapar', () => {
    kur();
    fireEvent.change(arama(), { target: { value: 'ORN özel' } });
    expect(screen.queryByText('Kart seçilmedi')).toBeNull();
    fireEvent.blur(arama());
    expect(within(kalem(1)).getByText('Kart seçilmedi')).toBeTruthy();
    fireEvent.click(within(kalem(1)).getByRole('button', { name: 'Bu adla yazın' }));
    expect((within(kalem(1)).getByRole('combobox', { name: 'Kalem adı' }) as HTMLInputElement).value).toBe('ORN özel');
    expect(within(kalem(1)).getByText('Yazdığınız adla gider.')).toBeTruthy();
  });

  it('4848: uygulanacak parçada seçilmeden bırakılan metin talebe eklenmediğini söyler', async () => {
    kur();
    fireEvent.click((await screen.findByRole('button', { name: 'Hizmet' })));
    const parca = within(kalem(1)).getByRole('combobox', { name: 'Uygulanacak malzeme' });
    fireEvent.change(parca, { target: { value: 'ORN mil' } });
    fireEvent.blur(parca);
    expect(within(kalem(1)).getByText(/Yazdığınız talebe eklenmez/)).toBeTruthy();
  });

  it('5123: hizmette uygulanacak malzeme ayrıntı açılmadan kalem satırında; seçilen gövdeye girer, malzeme talebinde yok', async () => {
    const { container, gonderilen } = kur();
    fireEvent.click((await screen.findByRole('button', { name: 'Hizmet' })));
    expect(container.querySelector('.tc-kt-baslik')!.textContent).toMatch(/^#Hizmet koduHizmet adı \*Uygulanacak malzemeMiktar/);
    const parca = within(kalem(1)).getByRole('combobox', { name: 'Uygulanacak malzeme' });
    fireEvent.focus(parca);
    fireEvent.click(await screen.findByRole('option', { name: /ORN-MLZ-0007/ }));
    expect(within(kalem(1)).getByRole('button', { name: 'Kalem 1: uygulanacak malzemeyi değiştir' })).toBeTruthy();
    fireEvent.change(within(kalem(1)).getByRole('combobox', { name: 'Hizmet' }), { target: { value: 'ORN taşlama' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
    fireEvent.change(within(kalem(1)).getByLabelText('Birim'), { target: { value: 'adet' } });
    fireEvent.change(within(kalem(1)).getByLabelText(/^Miktar/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.kalemler[0]).toMatchObject({ ad: 'ORN taşlama', uygulananMalzemeNo: 7 });
    cleanup();
    kur();
    expect(screen.queryByRole('combobox', { name: 'Uygulanacak malzeme' })).toBeNull();
  });

  it('5123: kayıtlı hizmet talebine eklenen kalemde uygulanacak malzeme seçtirilmez, nereye yazılacağı söylenir', () => {
    kur({ ...TALEP, kalemler: [{ ...TALEP.kalemler[1]!, uygulanan: 'ORN parça' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Kalem ekle' }));
    expect(within(kalem(2)).getByText('Kalem açıklamasına yazın')).toBeTruthy();
    expect(within(kalem(2)).queryByRole('combobox', { name: 'Uygulanacak malzeme' })).toBeNull();
  });

  it('düzenlemede var olan kalemin kartı değişmez; bağlı kalemde miktar kilitli ve silinmez; yeni kalem silinir', () => {
    kur(TALEP);
    expect(screen.queryByRole('button', { name: /kartı değiştir/ })).toBeNull();
    expect((within(kalem(2)).getByLabelText(/^Miktar/) as HTMLInputElement).disabled).toBe(true);
    expect(within(kalem(2)).queryByRole('button', { name: 'Kalem 2 sil' })).toBeNull();
    expect(within(kalem(1)).getByRole('button', { name: 'Kalem 1 sil' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kalem ekle' }));
    expect(within(kalem(3)).getByRole('combobox', { name: 'Malzeme' })).toBeTruthy();
    expect(within(kalem(3)).getByRole('button', { name: 'Kalem 3 sil' })).toBeTruthy();
  });

  it('en çok 50 kalem: 49 kalemde Kalem ekle var, 50 kalemde yok', () => {
    kur();
    for (let i = 1; i < 49; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Kalem ekle' }));
    expect(screen.getAllByRole('listitem', { name: /^Kalem \d+$/ })).toHaveLength(49);
    fireEvent.click(screen.getByRole('button', { name: 'Kalem ekle' }));
    expect(screen.getAllByRole('listitem', { name: /^Kalem \d+$/ })).toHaveLength(50);
    expect(screen.queryByRole('button', { name: 'Kalem ekle' })).toBeNull();
  });
});
