import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ISTEK_KIMLIGI_BASLIGI, istekKimligiMi } from '#paylasilan/istek-kimligi.ts';
import type { LogoAynaListesiCevabi, LogoOtomatikAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { LogoSeciciAramaCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { BildirimSaglayici, malzemeLogoParcalariniKur } from '../../../ortak/arayuz/index.ts';
import { MALZEME_LOGO_PARCALARI } from '../../malzemeler/disari.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

// 4540 (1, karar a): senkron öncesi Logo talepleri tam tablo (talep tarihi, talep eden, kalemler); kalemleri okunmamış geçmiş fiş görünen sayfada
// bir kez Logo'dan okunur; kartı CORE'da olmayan kalemde "CORE'a al" ve "Eşleştir" çıkar. Sunucu cevapları sahte (ORN-).
const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });
type Satir = LogoAynaListesiCevabi['satirlar'][number];
const GECMIS: Satir = {
  logoKayitNo: 993, logoNo: 'ORN-LT-993', tarih: '2026-10-05', cariKodu: null, firmaAdi: null, durum: 'salt', nedenler: ['ORN geçmiş'],
  sonDeneme: '2026-12-12T09:00:00Z', net: null, paraBirimi: null, satirlar: [], gecmis: true, icerikVar: false, talepEden: 'ORN.KULLANICI', projeKodu: null,
};
const EKSIK = (eksik: string | null): Satir => ({
  logoKayitNo: 502, logoNo: 'ORN-LT-502', tarih: '2026-12-01', cariKodu: null, firmaAdi: null, durum: 'salt', nedenler: ['Malzeme ORN-YOK-1 CORE\'da yok.'],
  sonDeneme: '2026-12-12T09:00:00Z', net: null, paraBirimi: null, gecmis: false, icerikVar: true, talepEden: null, projeKodu: 'ORN-PRJ',
  satirlar: [
    { kod: 'ORN-YOK-1', ad: 'ORN rulman', miktar: '3', birim: 'adet', birimFiyat: null, tutar: null, eksik },
    { kod: 'ORN-VAR-1', ad: 'ORN mil', miktar: '1', birim: 'adet', birimFiyat: null, tutar: null, eksik: null },
  ],
});
const SERIT: LogoOtomatikAlmaCevabi = {
  durum: 'calisiyor', sonTur: '2026-12-12T09:00:00.000+03:00', acanKisi: 'ORN Kişi', durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 2,
  alinamayanlar: [], sonAlinanlar: [],
};
const LOGO: LogoSeciciAramaCevabi = {
  durum: 'tamam', ileti: null,
  kartlar: [{ logoKayitNo: 61, kod: 'ORN-YOK-1', ad: 'ORN rulman', birimSeti: 'ADET', kartTuru: '10', kartTuruAdi: 'Hammadde', aktif: true, durum: 'yeni', koduUyar: false, tmi: null }],
};

function ciz(islemler: readonly string[]) {
  const istenen: { yol: string; yontem: string; govde: unknown; kimlik: string | null }[] = [];
  let eslendi = false;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
    const yontem = s?.method ?? 'GET';
    const kimlik = new Headers(s?.headers).get(ISTEK_KIMLIGI_BASLIGI);
    istenen.push({ yol: adres, yontem, govde: typeof s?.body === 'string' ? JSON.parse(s.body) as unknown : null, kimlik });
    const yol = adres.replace('/api', '');
    if (yol.startsWith('/satin-alma-taleplerim?')) return json({ talepler: [], toplam: 0 });
    if (yol.startsWith('/logo/ayna/liste?tur=satin-alma-talebi')) return json({ satirlar: [GECMIS, EKSIK(eslendi ? null : 'CORE\'da yok')], toplam: 2, sayfa: 1, sayfaBoyu: 25 });
    if (yol === '/logo/ayna/satin-alma-talebi/bekleyenler') return json({ belgeler: [], senkronOncesi: 2, eksikler: [] });
    if (yol === '/logo/ayna?tur=satin-alma-talebi') return json(SERIT);
    if (yol === '/logo/ayna/satin-alma-talebi/icerik-oku') return json({ okunan: 1, okunamayan: 0 });
    if (yol === '/satin-alma-on-talepleri') return json({ onTalepler: [], yoksayilanlar: [] });
    if (yol.startsWith('/malzeme-secici-logo?')) return json(LOGO);
    // Uç tekrar korumalıdır: sunucu gibi kimliksiz isteği reddeder (4554).
    if (yol === '/logo-gecisi/malzeme-ekle') return istekKimligiMi(kimlik) ? json({ eklenen: 1 }) : json({ kod: 'GECERSIZ', mesaj: 'Bu komut istek kimliği ister.' }, 400);
    if (yol === '/malzeme-logo-durumu') return json({ kartlar: [], karsiliklar: [], kartTuruSecenekleri: [], karsilikYazabilir: false });
    if (yol === '/malzeme-birimleri') return json({ birimler: [{ kod: 'adet', aktif: true }] });
    if (yol === '/malzeme-logo-kartlari/61/al') return json({ id: 'k61', stok_kodu: 'ORN-YOK-1', eslendi: false });
    if (yol.startsWith('/malzemeler/secim-ara')) return json({ sonuclar: [{ id: 7, kod: 'ORN-HM-0007', ad: 'ORN rulman eski', aktif: true, ust: null }], dahaVar: false });
    if (yol === '/malzeme-logo-kartlari/61/eslestir') { eslendi = true; return json({ id: 'k7', stok_kodu: 'ORN-HM-0007', logo_kodu: 'ORN-YOK-1', surum: 2 }); }
    return json({ acik: false });
  }));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'ORN Kişi', islemler });
  render(<MemoryRouter initialEntries={['/satin-alma/talepler']}><QueryClientProvider client={q}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return istenen;
}
const icerikOkumalari = (l: readonly { yol: string; govde: unknown }[]) => l.filter((i) => i.yol === '/api/logo/ayna/satin-alma-talebi/icerik-oku');
beforeAll(() => { malzemeLogoParcalariniKur(MALZEME_LOGO_PARCALARI); });
afterAll(() => { malzemeLogoParcalariniKur(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// Açılan kalem tablosundaki satır (aynı kod fiş satırının Malzeme hücresinde de yazar).
const kalemSatiri = (tablo: HTMLElement, kod: string): HTMLElement =>
  within(tablo).getAllByText(kod).find((e) => e.closest('td')?.dataset['baslik'] === 'Logo kodu')!.closest('tr')!;
async function tabloyuAc() {
  fireEvent.click(await screen.findByRole('button', { name: 'Senkron öncesi 2' }, { timeout: 5000 }));
  return screen.findByRole('table', { name: 'Senkron öncesi Logo talepleri' });
}

describe('4540 (1) Senkron öncesi Logo talepleri tam tablo', () => {
  it('sütunlar talep tarihi, talep eden, proje ve kalemler; okunmamış geçmiş fiş bir kez Logo\'dan okunur', async () => {
    const istenen = ciz(['satin-alma.oku']);
    const tablo = await tabloyuAc();
    const basliklar = within(tablo).getAllByRole('columnheader').map((b) => b.textContent);
    // 4605: Logo no ve talep tarihi ayrı sütun; talepte cari sütunu yok.
    expect(basliklar).toEqual(expect.arrayContaining(['Logo no', 'Talep tarihi', 'Talep eden', 'Proje', 'Kalemler', 'Durum', 'Neden']));
    expect(basliklar.some((b) => b?.includes('kodu') === true)).toBe(false);
    expect(await within(tablo).findByText('ORN.KULLANICI')).toBeTruthy();
    expect(within(tablo).getByText('2 kalem')).toBeTruthy();
    expect(within(tablo).getByText('1 eksik')).toBeTruthy();
    // 4605 d2: fiş satırında ilk malzeme kod ve adıyla Malzeme sütununda; kalan kalem sayısı altında.
    expect(basliklar).toContain('Malzeme');
    const malzeme = within(tablo).getByText('ORN-YOK-1').closest('td')!;
    expect(malzeme.dataset['baslik']).toBe('Malzeme');
    expect(within(malzeme).getByText('+1 kalem')).toBeTruthy();
    expect(malzeme.querySelector('[title]')?.getAttribute('title')).toMatch(/^ORN-YOK-1 ORN rulman; ORN-VAR-1/);
    expect(within(malzeme).getByText('ORN rulman')).toBeTruthy();
    // 4552: kalemler fiş satırının altında açılan kalem tablosunda; kod, ad ve miktar ayrı hücrelerde.
    fireEvent.click(within(tablo).getByRole('button', { name: /^Aç: ORN-LT-502/ }));
    const kalem = kalemSatiri(tablo, 'ORN-YOK-1');
    expect(within(kalem).getByText('ORN-YOK-1').closest('td')?.dataset['baslik']).toBe('Logo kodu');
    expect(within(kalem).getByText('ORN rulman')).toBeTruthy();
    expect(within(kalem).getByText('3 adet')).toBeTruthy();
    expect(within(kalem).getByText('CORE\'da yok')).toBeTruthy();
    await waitFor(() => expect(icerikOkumalari(istenen)).toHaveLength(1));
    expect(icerikOkumalari(istenen)[0]?.govde).toEqual({ logoKayitNolari: [993] });
    // Liste tazelense de aynı fiş yeniden istenmez.
    await new Promise((r) => { setTimeout(r, 50); });
    expect(icerikOkumalari(istenen)).toHaveLength(1);
  });

  it('4605 d2: Malzeme sütun süzgeci fişin bütün kalemlerinde arar (ikinci kalemin koduyla fiş kalır)', async () => {
    ciz(['satin-alma.oku']);
    const tablo = await tabloyuAc();
    await within(tablo).findByText('ORN-LT-993');
    fireEvent.click(within(tablo).getByRole('button', { name: 'Malzeme sütunu' }));
    const suzgec = await screen.findByRole('searchbox', { name: 'Malzeme süzgeci' });
    fireEvent.change(suzgec, { target: { value: 'ORN-VAR-1' } });
    fireEvent.keyDown(suzgec, { key: 'Enter' });
    await waitFor(() => expect(within(tablo).queryByText('ORN-LT-993')).toBeNull());
    expect(within(tablo).getByText('ORN-LT-502')).toBeTruthy();
  });

  it('kart yazamayan kalemde eylem görmez', async () => {
    ciz(['satin-alma.oku']);
    const tablo = await tabloyuAc();
    fireEvent.click(await within(tablo).findByText('ORN-LT-502'));
    const yan = await screen.findByRole('dialog', { name: 'Logo · ORN-LT-502' });
    expect(within(yan).getByText('CORE\'da yok')).toBeTruthy();
    expect(within(yan).getByText('ORN-PRJ')).toBeTruthy();
    expect(within(yan).queryByRole('button', { name: /eşleştir/ })).toBeNull();
  });

  it('4552: kalem satırında CORE\'a al ve Eşleştir tabloda; yan pencere açılmadan eşlenir', async () => {
    const istenen = ciz(['satin-alma.oku', 'malzemeler.yaz']);
    const tablo = await tabloyuAc();
    fireEvent.click(await within(tablo).findByRole('button', { name: /^Aç: ORN-LT-502/ }));
    const kalem = kalemSatiri(tablo, 'ORN-YOK-1');
    expect(await within(kalem).findByRole('button', { name: "ORN-YOK-1 CORE'a al" }, { timeout: 3000 })).toBeTruthy();
    expect(kalemSatiri(tablo, 'ORN-VAR-1').querySelector('button')).toBeNull();
    fireEvent.click(within(kalem).getByRole('button', { name: 'ORN-YOK-1 eşleştir' }));
    expect(await screen.findByRole('dialog', { name: 'Logo kartını eşleştir' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Logo · ORN-LT-502' })).toBeNull();
    expect(istenen.some((i) => i.yol === '/api/logo-gecisi/malzeme-ekle')).toBe(true);
  });

  it('kalemde Eşleştir: Logo kartı bulunur, CORE kartı seçilir, uyarıyla eşlenir; kalem eksiği düşer', async () => {
    const istenen = ciz(['satin-alma.oku', 'malzemeler.yaz']);
    const tablo = await tabloyuAc();
    fireEvent.click(await within(tablo).findByText('ORN-LT-502'));
    const yan = await screen.findByRole('dialog', { name: 'Logo · ORN-LT-502' });
    expect(await within(yan).findByRole('button', { name: "ORN-YOK-1 CORE'a al" }, { timeout: 3000 })).toBeTruthy();
    fireEvent.click(within(yan).getByRole('button', { name: 'ORN-YOK-1 eşleştir' }));
    const pencere = await screen.findByRole('dialog', { name: 'Logo kartını eşleştir' });
    expect(within(pencere).getByText('Hammadde')).toBeTruthy();
    expect(within(pencere).getByText('Bu eşleşme geri alınmaz')).toBeTruthy();
    expect(istenen.some((i) => i.yol === '/api/logo-gecisi/malzeme-ekle' && i.yontem === 'POST')).toBe(true);
    const dugme = within(pencere).getByRole('button', { name: 'Eşleştir' });
    expect((dugme as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'CORE kartı' }));
    fireEvent.click(await screen.findByRole('option', { name: /ORN-HM-0007/ }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Eşleştir' }));
    await waitFor(() => expect(istenen.find((i) => i.yol === '/api/malzeme-logo-kartlari/61/eslestir')?.govde).toEqual({ stokKodu: 'ORN-HM-0007' }));
    expect(await screen.findByText('ORN-YOK-1 artık ORN-HM-0007 kartı sayılır.')).toBeTruthy();
    // Bitince satırın kalem eksikleri yeniden hesaplatılır; yan pencere listenin taze satırını gösterir.
    await waitFor(() => expect(icerikOkumalari(istenen).some((i) => JSON.stringify(i.govde) === '{"logoKayitNolari":[502]}')).toBe(true));
    await waitFor(() => expect(within(yan).queryByText('CORE\'da yok')).toBeNull());
  });

  it('4554 kalemde CORE\'a al: Logo kartı istek kimliğiyle kopyaya yazılır, pencere açılır, taslak kart alınır', async () => {
    const istenen = ciz(['satin-alma.oku', 'malzemeler.yaz']);
    const tablo = await tabloyuAc();
    fireEvent.click(await within(tablo).findByText('ORN-LT-502'));
    const yan = await screen.findByRole('dialog', { name: 'Logo · ORN-LT-502' });
    fireEvent.click(await within(yan).findByRole('button', { name: "ORN-YOK-1 CORE'a al" }, { timeout: 3000 }));
    const pencere = await screen.findByRole('dialog', { name: "Logo'dan al" });
    expect(screen.queryByText(/istek kimliği/)).toBeNull();
    const ekle = istenen.filter((i) => i.yol === '/api/logo-gecisi/malzeme-ekle');
    expect(ekle).toHaveLength(1);
    expect(ekle[0]?.govde).toEqual({ kartlar: [61] });
    expect(istekKimligiMi(ekle[0]?.kimlik)).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/^CORE türü/), { target: { value: 'sarf' } });
    await screen.findByRole('option', { name: /adet/ });
    fireEvent.change(within(pencere).getByLabelText(/^Birim/), { target: { value: 'adet' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(istenen.some((i) => i.yontem === 'POST' && i.yol === '/api/malzeme-logo-kartlari/61/al')).toBe(true));
  });
});
