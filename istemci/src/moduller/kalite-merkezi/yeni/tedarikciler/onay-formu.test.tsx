import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ESKI_SURUM_ILETISI, ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import type { KmKategoriDugumu, KmKategoriOnayi, KmTedarikciOnayi } from '#paylasilan/sozlesme/kalite-merkezi-kategori-onayi.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { OnayFormu } from './OnayFormu.tsx';

// 5502 D16: onay ekleme ve değiştirme formu. Kabul satırları 12-20 (Test'in plan bakışı). Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const dugum = (kod: string, aktif = true): KmKategoriDugumu => ({ tur: 'hizmet', kod, ad: `ORN ${kod}`, ustAd: 'Hizmet', aktif });
const AGAC = [dugum('isil'), dugum('boya'), dugum('taslama'), dugum('eski', false)];
const ONAY: KmTedarikciOnayi = {
  id: 4, tur: 'musteri', musteriFirmaId: 9, musteriAd: 'ORN Müşteri', ad: null, kapsamTumu: false, kapsam: [{ kategoriTuru: 'hizmet', kategoriKodu: 'isil' }], durum: 'onayli', aciklama: null,
  bitis: null, belgeKimligi: null, kisiAd: 'ORN Kalite', tarih: '2026-10-28T09:00:00+03:00', surum: 3,
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
type Govde = Record<string, unknown>;

function ac(onay: KmTedarikciOnayi | null, cevap: (g: Govde) => Response | Promise<Response> = () => json(200, { id: 5, surum: 1 }), ek: Partial<Parameters<typeof OnayFormu>[0]> = {}) {
  const gidenler: Govde[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_: string, i?: RequestInit) => { const g = JSON.parse(String(i?.body)) as Govde; gidenler.push(g); return cevap(g); }));
  const kapat = vi.fn(), istemci = new QueryClient();
  const ekran = (o: KmTedarikciOnayi | null) => (
    <QueryClientProvider client={istemci}><BildirimSaglayici>
      <OnayFormu firmaId={7} agac={AGAC} kararlar={[] as KmKategoriOnayi[]} belgeler={[{ kimlik: 'b1', ad: 'ORN yazı' }]} musteriler={[{ id: 9, ad: 'ORN Müşteri' }]} onay={o} kapat={kapat} {...ek} />
    </BildirimSaglayici></QueryClientProvider>
  );
  const { rerender } = render(ekran(onay));
  const p = within(screen.getByRole('dialog', { name: onay === null ? 'Onay ekle' : 'Onayı değiştir' }));
  return {
    p, gidenler, kapat, yenidenCiz: (o: KmTedarikciOnayi) => { rerender(ekran(o)); }, kaydet: () => { fireEvent.click(p.getByRole('button', { name: /^Kaydet/ })); },
    yaz: (ad: RegExp, value: string) => { fireEvent.change(p.getByLabelText(ad), { target: { value } }); }, isaretle: (ad: string) => { fireEvent.click(p.getByLabelText(ad)); },
    ozet: () => p.getByRole('complementary', { name: 'Özet' }).textContent ?? '',
  };
}

describe('Tedarikçi onayı formu (5502)', () => {
  it('eksikler birlikte işaretlenir ve istek gitmez; yalnız boşluk olan şart eksiktir', () => {
    const { p, gidenler, kaydet, yaz } = ac(null);
    yaz(/^Onay türü/, 'diger');
    yaz(/^Durum/, 'sartli');
    yaz(/^Şart/, '   ');
    fireEvent.click(p.getByRole('button', { name: 'Kaydet (3 eksik)' }));
    kaydet();
    for (const ileti of ['Onayın adını yazın.', 'En az bir kategori seçin ya da bütün kategoriler deyin.', 'Şartlı onayda şart yazılmalıdır.']) expect(p.getByText(ileti)).toBeTruthy();
    expect(document.activeElement).toBe(p.getByLabelText(/^Onayın adı/));
    expect(gidenler).toEqual([]);
  });

  it('12: "Diğer"de yazılan ad tür müşteri olunca gitmez', async () => {
    const { gidenler, kaydet, yaz, isaretle } = ac(null);
    yaz(/^Onay türü/, 'diger');
    yaz(/^Onayın adı/, 'ORN gizli ad');
    yaz(/^Onay türü/, 'musteri');
    yaz(/^Müşteri/, '9');
    isaretle('Hizmet › ORN isil');
    kaydet();
    await waitFor(() => { expect(gidenler).toHaveLength(1); });
    expect(gidenler[0]).toMatchObject({ tur: 'musteri', musteriFirmaId: 9, ad: null });
  });

  it('12: adıyla kayıtlı müşteri onayı değiştirilince adı silinmez', async () => {
    const { gidenler, kaydet } = ac({ ...ONAY, ad: 'ORN eski ad' });
    kaydet();
    await waitFor(() => { expect(gidenler).toHaveLength(1); });
    expect(gidenler[0]).toMatchObject({ id: 4, ad: 'ORN eski ad', surum: 3 });
  });

  it('13: şirket onayı yarıda kalırsa yazılan ve kalan söylenir; yeniden basış yalnız kalanı gönderir', async () => {
    let dussun = true;
    const { p, gidenler, kapat, kaydet, isaretle, ozet } = ac(null, (g) => (dussun && g['kategoriKodu'] === 'boya' ? json(409, { kod: 'CAKISMA', mesaj: 'ORN karar var.' }) : json(200, { surum: 1 })));
    for (const k of ['isil', 'boya', 'taslama']) isaretle(`Hizmet › ORN ${k}`);
    expect(ozet()).toContain('3 kategori');
    kaydet();
    expect(await p.findByText('Yazıldı: ORN isil. Yazılmadı: ORN boya, ORN taslama. ORN boya: ORN karar var.')).toBeTruthy();
    expect(ozet()).toContain('2 kategori');
    dussun = false;
    kaydet();
    await waitFor(() => { expect(kapat).toHaveBeenCalledTimes(1); });
    expect(gidenler.map((g) => g['kategoriKodu'])).toEqual(['isil', 'boya', 'boya', 'taslama']);
  });

  it('14: cevap gelmezse yazılmış olabileceği söylenir, yazılanlar durur', async () => {
    const { p, kapat, kaydet, yaz, isaretle } = ac(null, () => json(504, { kod: 'HATA', mesaj: 'ORN' }));
    yaz(/^Onay türü/, 'diger');
    yaz(/^Onayın adı/, 'ORN ad');
    isaretle('Bütün kategoriler');
    kaydet();
    expect(await p.findByText(/^Cevap gelmedi, onay yazılmış olabilir\. Onay listesine bakın/)).toBeTruthy();
    expect(p.getByLabelText<HTMLInputElement>(/^Onayın adı/).value).toBe('ORN ad');
    expect(kapat).not.toHaveBeenCalled();
  });

  it('15: aynı anda gelen iki basış tek onay yazar', async () => {
    const { p, gidenler, kapat } = ac(ONAY);
    const form = p.getByRole('button', { name: 'Kaydet' }).closest('form')!;
    act(() => { for (let i = 0; i < 2; i += 1) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(gidenler).toHaveLength(1);
  });

  it('16: bütün kategoriler açıkken kapsam boş gider; kapanınca görünen seçim gider', async () => {
    const { gidenler, kaydet, isaretle, ozet, kapat } = ac(ONAY);
    isaretle('Bütün kategoriler');
    expect(ozet()).toContain('bütün kategoriler');
    kaydet();
    await waitFor(() => { expect(kapat).toHaveBeenCalledTimes(1); });
    isaretle('Bütün kategoriler');
    isaretle('Hizmet › ORN boya');
    expect(ozet()).toContain('2 kategori');
    kaydet();
    await waitFor(() => { expect(gidenler).toHaveLength(2); });
    expect(gidenler.map((g) => [g['kapsamTumu'], (g['kapsam'] as Govde[]).map((k) => k['kategoriKodu'])])).toEqual([[true, []], [false, ['isil', 'boya']]]);
  });

  it('17: kararı olmayan kategori kalmamışsa kaydetme kapalıdır, nedeni kapsamda yazar, eksik sayılmaz; tür değişince açılır', () => {
    const { p, yaz } = ac(null, undefined, { agac: [dugum('eski', false)] });
    expect(p.getByRole<HTMLButtonElement>('button', { name: 'Kaydet' }).disabled).toBe(true);
    expect(within(p.getByRole('group', { name: /^Kapsam/ })).getByText(/var olan kararı tablodan değiştirin/)).toBeTruthy();
    yaz(/^Onay türü/, 'diger');
    expect(p.getByRole<HTMLButtonElement>('button', { name: 'Kaydet (2 eksik)' }).disabled).toBe(false);
  });

  it('18: listede kalmayan müşteri, belge ve kategori söylenir ve kimliği gitmez; pasif kategori korunur', async () => {
    const { p, gidenler, kaydet, yaz } = ac({ ...ONAY, musteriFirmaId: 33, musteriAd: 'ORN Pasif', belgeKimligi: 'silinmis', kapsam: [{ kategoriTuru: 'hizmet', kategoriKodu: 'eski' }, { kategoriTuru: 'sarf', kategoriKodu: 'yok' }] });
    expect(p.getByText('Kayıtlı müşteri (ORN Pasif) artık listede yok; yeniden seçin.')).toBeTruthy();
    expect(p.getByText('Kayıtlı belge artık yok; seçilmezse onay belgesiz kaydedilir.')).toBeTruthy();
    expect(p.getByText('Onayın kapsadığı 1 kategori artık listede yok; kaydedince kapsamdan çıkar.')).toBeTruthy();
    kaydet();
    expect(p.getByText('Müşteriyi seçin.')).toBeTruthy();
    expect(gidenler).toEqual([]);
    yaz(/^Müşteri/, '9');
    kaydet();
    await waitFor(() => { expect(gidenler).toHaveLength(1); });
    expect(gidenler[0]).toMatchObject({ musteriFirmaId: 9, belgeKimligi: null, kapsam: [{ kategoriTuru: 'hizmet', kategoriKodu: 'eski' }] });
  });

  it('19: şartlı ile onaylı arasında geçince yazılan durur, etiketi değişir', () => {
    const { p, yaz } = ac(ONAY);
    yaz(/^Not/, 'ORN metin');
    yaz(/^Durum/, 'sartli');
    expect(p.getByLabelText<HTMLTextAreaElement>(/^Şart/).value).toBe('ORN metin');
    yaz(/^Durum/, 'onayli');
    expect(p.getByLabelText<HTMLTextAreaElement>(/^Not/).value).toBe('ORN metin');
  });

  it('20: onayı başkası değiştirmişse yazılan durur; "Kaydı yenile" güncel kaydı ve sürümünü getirir', async () => {
    let red = true;
    const { p, gidenler, kaydet, yaz, yenidenCiz } = ac(ONAY, () => (red ? json(409, { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } }) : json(200, { id: 4, surum: 5 })));
    yaz(/^Not/, 'ORN benim');
    kaydet();
    await waitFor(() => { expect(p.getByRole('alert')).toBeTruthy(); });
    expect(p.getByLabelText<HTMLTextAreaElement>(/^Not/).value).toBe('ORN benim');
    yenidenCiz({ ...ONAY, aciklama: 'ORN başkası', surum: 4 });
    fireEvent.click(await p.findByRole('button', { name: 'Kaydı yenile' }));
    // Form yeni kayıtla baştan kurulur: pencere yeni öğedir.
    const yeni = within(await screen.findByRole('dialog', { name: 'Onayı değiştir' }));
    expect(yeni.getByLabelText<HTMLTextAreaElement>(/^Not/).value).toBe('ORN başkası');
    red = false;
    fireEvent.click(yeni.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(gidenler).toHaveLength(2); });
    expect(gidenler.map((g) => g['surum'])).toEqual([3, 4]);
  });
});
