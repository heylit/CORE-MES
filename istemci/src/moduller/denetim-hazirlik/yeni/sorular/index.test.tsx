import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Soru, SoruListeleriCevabi, SoruListesiCevabi } from '#paylasilan/sozlesme/denetim-sorulari.ts';
import { baglamlaAc, sahteSunucu, YONETICI } from '../test-ortak.tsx';
import { SoruListeleri } from './index.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const YOL = '/denetim-hazirlik/soru-listeleri';
const S1: Soru = { metin: 'Örnek birinci soru', maddeler: [{ belge: 'iso9001', madde: '8.4' }] };
const YAYINDA: SoruListesiCevabi = {
  id: 7, ad: 'Örnek liste', departman: { no: 3, ad: 'Örnek Satın Alma' }, aktif: true, surum: 4,
  yayinda: { no: 1, soruSayisi: 1, yayim: '2030-01-10T09:00:00+03:00' }, taslak: null, yayindakiSorular: [S1], taslakSorular: [],
};

// Uçların bellekteki karşılığı: sürüm denetimi gerçek sunucudaki gibidir.
function sunucu(ilk: SoruListesiCevabi[] = [YAYINDA], yazabilir = true) {
  let listeler = ilk;
  const gidenler: { yol: string; govde: unknown }[] = [];
  const yaz = (l: SoruListesiCevabi) => { listeler = listeler.some((x) => x.id === l.id) ? listeler.map((x) => (x.id === l.id ? l : x)) : [...listeler, l]; return { durum: 200, govde: l }; };
  sahteSunucu({ yazabilir, kullanici: yazabilir ? YONETICI : { ...YONETICI, islemler: ['sayfa.denetim-hazirlik', 'denetim-hazirlik.oku'] }, ek: (yontem, yol, govde) => {
    if (!yol.startsWith(YOL)) return null;
    if (yontem === 'GET' && yol === YOL) return { durum: 200, govde: { listeler, departmanlar: [{ no: 3, ad: 'Örnek Satın Alma' }] } satisfies SoruListeleriCevabi };
    const [, id, komut] = yol.slice(YOL.length).split('/');
    const l = listeler.find((x) => String(x.id) === id);
    if (yontem === 'GET') return { durum: 200, govde: l };
    gidenler.push({ yol: yol.slice(YOL.length), govde });
    const g = govde as { surum: number; sorular: Soru[]; ad: string };
    if (!l) return yaz({ ...YAYINDA, id: 8, ad: g.ad, departman: null, surum: 1, yayinda: null, yayindakiSorular: [], taslak: { no: 1, soruSayisi: 0, yayim: null } });
    if (g.surum !== l.surum) return { durum: 409, govde: { kod: 'CAKISMA', mesaj: 'Bu kayıt siz açtıktan sonra değişti.', ayrinti: { neden: 'eski-surum' } } };
    if (komut === 'taslak') return yaz({ ...l, surum: l.surum + 1, taslak: { no: (l.yayinda?.no ?? 0) + 1, soruSayisi: g.sorular.length, yayim: null }, taslakSorular: g.sorular });
    return yaz({ ...l, surum: l.surum + 1, yayinda: { no: l.taslak!.no, soruSayisi: l.taslakSorular.length, yayim: '2030-01-15T09:00:00+03:00' }, yayindakiSorular: l.taslakSorular, taslak: null, taslakSorular: [] });
  } });
  return { gidenler, disaridan: (f: (l: SoruListesiCevabi) => SoruListesiCevabi) => { listeler = listeler.map(f); } };
}
const bas = (ad: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name: ad })); };
const listeyiAc = async () => { await baglamlaAc(<SoruListeleri />, 'soru'); fireEvent.click(await screen.findByRole('button', { name: /Örnek liste/ })); await screen.findByRole('list', { name: 'Yayındaki sorular' }); };
const yazilan = (n: number, metin: string) => { fireEvent.change(screen.getByLabelText(`Soru ${String(n)} metni`), { target: { value: metin } }); };

describe('Soru listeleri', () => {
  it('yeni sürüm yayındaki sorulardan başlar; kaydedilen taslak yayımlanır', async () => {
    const s = sunucu();
    await listeyiAc();
    bas('Yeni sürüm hazırla');
    expect((screen.getByLabelText<HTMLTextAreaElement>('Soru 1 metni')).value).toBe(S1.metin);
    bas('Soru ekle');
    yazilan(2, 'Örnek ikinci soru');
    bas('Soru ekle');
    bas('Taslağı kaydet');
    const taslak = await screen.findByRole('list', { name: 'Taslaktaki sorular' });
    expect(within(taslak).getAllByRole('listitem')).toHaveLength(2);
    expect(s.gidenler[0]).toEqual({ yol: '/7/taslak', govde: { surum: 4, sorular: [S1, { metin: 'Örnek ikinci soru', maddeler: [] }] } });
    bas('Yayımla');
    const pencere = await screen.findByRole('dialog', { name: 'Sürümü yayımla' });
    expect(pencere.textContent).toContain('2 soru yayımlanacak');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yayımla' }));
    await waitFor(() => { expect(screen.queryByRole('list', { name: 'Taslaktaki sorular' })).toBeNull(); });
    expect(screen.getByText(/Yayında, sürüm 2/)).toBeTruthy();
    expect(s.gidenler[1]).toEqual({ yol: '/7/yayimla', govde: { surum: 5 } });
  });

  it('madde ve sıra ayrıntıda değişir; Excel satırları taslağa eklenir', async () => {
    const s = sunucu();
    await listeyiAc();
    bas('Yeni sürüm hazırla');
    bas(/Excel'den yapıştır/);
    fireEvent.change(await screen.findByLabelText('Sorular'), { target: { value: 'Soru\tISO 9001\tAS9100\nExcel sorusu\t\t8.1.4\n\t9' } });
    expect(screen.getByText('İlk sütunu boş 1 satır eklenmeyecek.')).toBeTruthy();
    expect(screen.getByText('Başlık satırı eklenmeyecek.')).toBeTruthy();
    bas('1 soru ekle');
    // Madde numarası ayrıntı açılmadan görünür.
    expect(screen.getByText('AS9100 8.1.4')).toBeTruthy();
    bas(/^Soru 2 ayrıntı/);
    bas('Soru 2 yukarı taşı');
    fireEvent.change(screen.getByLabelText('EYDEP maddesi'), { target: { value: 'Altyapı' } });
    bas('Taslağı kaydet');
    await screen.findByRole('list', { name: 'Taslaktaki sorular' });
    expect(s.gidenler[0]?.govde).toEqual({ surum: 4, sorular: [{ metin: 'Excel sorusu', maddeler: [{ belge: 'as9100', madde: '8.1.4' }, { belge: 'eydep', madde: 'Altyapı' }] }, S1] });
  });

  it('başkası önce kaydettiyse yazılan soru ekranda kalır, üstüne yazılmaz', async () => {
    const s = sunucu();
    await listeyiAc();
    bas('Yeni sürüm hazırla');
    yazilan(1, 'Benim yazdığım');
    s.disaridan((l) => ({ ...l, surum: 9, taslak: { no: 2, soruSayisi: 1, yayim: null }, taslakSorular: [{ metin: 'Başkasının sorusu', maddeler: [] }] }));
    bas('Taslağı kaydet');
    expect(await screen.findByRole('button', { name: /yenile/i })).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>('Soru 1 metni').value).toBe('Benim yazdığım');
    expect(s.gidenler).toHaveLength(1);
    bas(/yenile/i);
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>('Soru 1 metni').value).toBe('Başkasının sorusu'); });
    yazilan(1, 'Birleşik soru');
    bas('Taslağı kaydet');
    await screen.findByRole('list', { name: 'Taslaktaki sorular' });
    expect(s.gidenler[1]?.govde).toEqual({ surum: 9, sorular: [{ metin: 'Birleşik soru', maddeler: [] }] });
  });

  it('silinen soru gider, ötekiler kalır', async () => {
    const s = sunucu([{ ...YAYINDA, taslak: { no: 2, soruSayisi: 3, yayim: null }, taslakSorular: ['A', 'B', 'C'].map((metin) => ({ metin, maddeler: [] })) }]);
    await listeyiAc();
    bas('Taslağı düzenle');
    fireEvent.click(screen.getAllByRole('button', { name: /sil$/i })[1]!);
    bas('Taslağı kaydet');
    await waitFor(() => { expect(s.gidenler).toHaveLength(1); });
    expect((s.gidenler[0]?.govde as { sorular: Soru[] }).sorular.map((x) => x.metin)).toEqual(['A', 'C']);
  });

  it('listeyi düzenle: kapanmış bölüm seçili kalır, kullanım kapatılır; çakışınca yenilenen sürümle gönderilir', async () => {
    const s = sunucu([{ ...YAYINDA, departman: { no: 9, ad: 'Kapanmış departman' } }]);
    await listeyiAc();
    bas('Listeyi düzenle');
    expect(screen.getByLabelText<HTMLSelectElement>(/Bölüm/).value).toBe('9');
    fireEvent.click(screen.getByLabelText('Yeni denetimlerde kullanılsın'));
    s.disaridan((l) => ({ ...l, surum: 9 }));
    bas('Kaydet');
    fireEvent.click(await screen.findByRole('button', { name: /yenile/i }));
    await waitFor(() => { expect(screen.queryByRole('button', { name: /yenile/i })).toBeNull(); });
    fireEvent.click(screen.getByLabelText('Yeni denetimlerde kullanılsın'));
    bas('Kaydet');
    await waitFor(() => { expect(s.gidenler).toHaveLength(2); });
    expect(s.gidenler[1]).toEqual({ yol: '/7/duzenle', govde: { ad: 'Örnek liste', departmanNo: 9, aktif: false, surum: 9 } });
  });

  it('kaydedilmemiş taslak kapatılırken sorulur', async () => {
    sunucu();
    await listeyiAc();
    bas('Yeni sürüm hazırla');
    yazilan(1, 'Değişti');
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    bas('Vazgeç');
    expect(screen.getByLabelText('Soru 1 metni')).toBeTruthy();
    expect(screen.getAllByRole('dialog').length).toBeGreaterThan(1);
  });

  it('yeni liste açılır ve ayrıntısı gelir; adsız liste gönderilmez', async () => {
    const s = sunucu([]);
    await baglamlaAc(<SoruListeleri />, 'soru');
    await screen.findByText('Soru listesi yok.');
    bas('Yeni liste');
    bas('Kaydet');
    expect(await screen.findByText('Ad boş olamaz.')).toBeTruthy();
    expect(s.gidenler).toEqual([]);
    fireEvent.change(screen.getByLabelText(/Liste adı/), { target: { value: 'Yeni örnek' } });
    bas('Kaydet');
    expect(await screen.findByRole('heading', { name: 'Yeni örnek' })).toBeTruthy();
    expect(s.gidenler).toEqual([{ yol: '', govde: { ad: 'Yeni örnek', departmanNo: null } }]);
    expect(screen.queryByRole('button', { name: 'Yayımla' })).toBeNull();
  });

  it('A11: okuyan kişi soruları görür, yazma düğmesi görmez', async () => {
    sunucu([{ ...YAYINDA, taslak: { no: 2, soruSayisi: 1, yayim: null }, taslakSorular: [S1] }], false);
    await baglamlaAc(<SoruListeleri />, 'soru');
    fireEvent.click(await screen.findByRole('button', { name: /Örnek liste/ }));
    await screen.findByRole('list', { name: 'Taslaktaki sorular' });
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Listelere dön']);
  });
});
