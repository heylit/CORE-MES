import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { BelgeDenetimiEkleGovdesi, BelgeDenetimiSatiri, BelgeDenetimleriCevabi } from '#paylasilan/sozlesme/belge-denetimleri.ts';
import { baglamlaAc, sahteSunucu } from '../test-ortak.tsx';
import { BelgeDenetimleri } from './index.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const YOL = '/denetim-hazirlik/belge-denetimleri';
const satir = (alan: Partial<BelgeDenetimiSatiri> = {}): BelgeDenetimiSatiri => ({
  id: 1, belge: 'iso9001', tur: '1. gözetim', sonGun: false, ustId: null, baslangic: '2030-01-10', bitis: '2030-01-11', durum: 'planli',
  kurulus: 'ORN Kuruluş', aciklama: null, sonuc: null, iptalNedeni: null, surum: 1, ...alan,
});

// Uçların bellekteki karşılığı; sürüm denetimi gerçek sunucudaki gibidir.
function sunucu(ilk: BelgeDenetimiSatiri[] = [], s: { yazabilir?: boolean; eski?: BelgeDenetimleriCevabi['eski'] } = {}) {
  let denetimler = ilk;
  let eski = s.eski === undefined ? { bekleyen: [], sorunlar: [] } : s.eski;
  const gidenler: { yol: string; govde: unknown }[] = [];
  const liste = (): BelgeDenetimleriCevabi => ({ bugun: '2030-01-15', denetimler, eski });
  sahteSunucu({ yazabilir: s.yazabilir ?? true, ek: (yontem, yol, g) => {
    if (!yol.startsWith(YOL)) return null;
    if (yontem === 'GET') return { durum: 200, govde: liste() };
    gidenler.push({ yol: yol.slice(YOL.length), govde: g });
    if (yol === YOL) {
      const { sonGunler, ...a } = g as BelgeDenetimiEkleGovdesi;
      denetimler = [...denetimler, satir({ ...a, id: 50 }), ...sonGunler.map((x, i) => satir({ id: 60 + i, belge: a.belge, tur: x.tur, sonGun: true, ustId: 50, baslangic: x.tarih, bitis: x.tarih }))];
      return { durum: 200, govde: liste() };
    }
    if (yol.endsWith('/aktar')) {
      const n = eski?.bekleyen.length ?? 0;
      denetimler = [satir()];
      eski = { bekleyen: [], sorunlar: eski?.sorunlar ?? [] };
      return { durum: 200, govde: { aktarilan: n, liste: liste() } };
    }
    const id = Number(yol.split('/').at(-2));
    const { surum, neden, ...alan } = g as { surum: number; neden?: string };
    if (denetimler.find((d) => d.id === id)?.surum !== surum) return { durum: 409, govde: { kod: 'CAKISMA', mesaj: 'Bu kayıt siz açtıktan sonra değişti.', ayrinti: { neden: 'eski-surum' } } };
    denetimler = denetimler.map((d) => (d.id === id ? { ...d, ...alan, ...(neden === undefined ? {} : { iptalNedeni: neden }), surum: surum + 1 } : d));
    return { durum: 200, govde: liste() };
  } });
  return { gidenler, disaridan: (f: (d: BelgeDenetimiSatiri) => BelgeDenetimiSatiri) => { denetimler = denetimler.map(f); } };
}
const ac = async () => { await baglamlaAc(<BelgeDenetimleri />, 'belge'); await screen.findByRole('heading', { name: 'Sıradaki denetimler ve son günler' }); };
const pencere = (ad: string | RegExp) => screen.findByRole('dialog', { name: ad });
const bas = (kok: HTMLElement, ad: string | RegExp) => { fireEvent.click(within(kok).getByRole('button', { name: ad })); };
const yaz = (kok: HTMLElement, etiket: string | RegExp, value: string) => { fireEvent.change(within(kok).getByLabelText(etiket), { target: { value } }); };
const satiriAc = (ad: RegExp) => { fireEvent.click(screen.getByRole('button', { name: ad })); };

describe('belge denetimleri ekranı', () => {
  it('EYDEP eklenince belge teslim günü tarihi izler; elle değiştirilen gün izlemez; ikisi tek istekte gider', async () => {
    const s = sunucu();
    await ac();
    expect(screen.getByText('Planlı denetim ya da son gün yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Takvim dosyası indir' })).toBeNull();
    satiriAc(/^Denetim ekle$/);
    const p = await pencere('Belge denetimi ekle');
    bas(p, 'Kaydet');
    expect(await within(p).findByText('Belge seçin.')).toBeTruthy();
    expect(s.gidenler).toHaveLength(0);
    fireEvent.change(within(p).getByLabelText(/^Belge/, { selector: 'select' }), { target: { value: 'eydep' } });
    yaz(p, /^Denetim/, 'EYDEP saha değerlendirmesi');
    yaz(p, /^Başlangıç/, '2030-06-20');
    expect(within(p).getByLabelText(/Belgelerin son teslim günü/)).toHaveProperty('value', '2030-06-05');
    yaz(p, /^Başlangıç/, '2030-06-25');
    expect(within(p).getByLabelText(/Belgelerin son teslim günü/)).toHaveProperty('value', '2030-06-10');
    yaz(p, /Belgelerin son teslim günü/, '2030-06-01');
    yaz(p, /^Başlangıç/, '2030-06-26');
    expect(within(p).getByLabelText(/Belgelerin son teslim günü/)).toHaveProperty('value', '2030-06-01');
    bas(p, 'Kaydet');
    const liste = await screen.findByRole('list', { name: 'Sıradaki denetimler ve son günler' });
    expect(within(liste).getAllByRole('button').map((b) => b.textContent)).toEqual([expect.stringContaining('Belgelerin son teslim günü'), expect.stringContaining('EYDEP saha değerlendirmesi')]);
    expect(s.gidenler).toEqual([{ yol: '', govde: {
      belge: 'eydep', sonGun: false, ustId: null, tur: 'EYDEP saha değerlendirmesi', baslangic: '2030-06-26', bitis: '2030-06-26', kurulus: null, aciklama: null,
      sonGunler: [{ tur: 'Belgelerin son teslim günü', tarih: '2030-06-01' }],
    } }]);
  });

  it('biten denetim: sonuç yazılır, sonraki denetim önerisi dolu formla açılır, işaret geri alınır', async () => {
    const s = sunucu([satir()]);
    await ac();
    expect(screen.getByText('Sonuç girilmedi')).toBeTruthy();
    satiriAc(/1\. gözetim/);
    bas(await pencere('ISO 9001 · 1. gözetim'), 'Yapıldı');
    const y = await pencere('ISO 9001 · 1. gözetim yapıldı');
    yaz(y, /^Sonuç/, '2 minör');
    bas(y, 'Kaydet');
    const a = await pencere('ISO 9001 · 1. gözetim');
    expect(within(a).getByText('2 minör')).toBeTruthy();
    expect(within(a).queryByRole('button', { name: 'İptal et' })).toBeNull();
    bas(a, 'Sonrakini planla');
    const n = await pencere('Belge denetimi ekle');
    expect(within(n).getByLabelText(/^Denetim(?!le)/)).toHaveProperty('value', '2. gözetim');
    expect(within(n).getByLabelText(/^Başlangıç/)).toHaveProperty('value', '2031-01-11');
    bas(n, 'Kaydet');
    await waitFor(() => { expect(s.gidenler).toHaveLength(2); });
    const b = await pencere('ISO 9001 · 1. gözetim');
    expect(within(b).queryByRole('button', { name: 'Sonrakini planla' })).toBeNull();
    bas(b, 'Yapıldı işaretini geri al');
    await waitFor(() => { expect(s.gidenler.at(-1)).toEqual({ yol: '/1/durum', govde: { durum: 'planli', surum: 2 } }); });
  });

  it('günü gelmemiş denetimde "Yapıldı" yoktur, son günde vardır; bağlı son gün denetimin kimliğiyle gider', async () => {
    const s = sunucu([satir({ baslangic: '2030-03-01', bitis: '2030-03-01' })]);
    await ac();
    satiriAc(/1\. gözetim/);
    const a = await pencere('ISO 9001 · 1. gözetim');
    expect(within(a).queryByRole('button', { name: 'Yapıldı' })).toBeNull();
    bas(a, 'Son gün ekle');
    const e = await pencere('Son gün ekle');
    yaz(e, /Teslim edilecek iş/, 'Başvurunun son günü');
    fireEvent.change(within(e).getByLabelText(/^Son gün/, { selector: 'input' }), { target: { value: '2030-02-01' } });
    bas(e, 'Kaydet');
    await waitFor(() => { expect(s.gidenler[0]?.govde).toMatchObject({ belge: 'iso9001', sonGun: true, ustId: 1, tur: 'Başvurunun son günü', baslangic: '2030-02-01', bitis: '2030-02-01' }); });
    fireEvent.click(within(await pencere('ISO 9001 · 1. gözetim')).getAllByRole('button', { name: /kapat/i })[0]!);
    satiriAc(/Başvurunun son günü/);
    expect(within(await pencere(/Başvurunun son günü/)).getByRole('button', { name: 'Yapıldı' })).toBeTruthy();
  });

  it('iptal neden ister ve bağlı son gün sayısını söyler; iptal edilen kayıtta işlem kalmaz', async () => {
    const s = sunucu([satir({ baslangic: '2030-03-01', bitis: '2030-03-01' }), satir({ id: 2, tur: 'ORN teslim', sonGun: true, ustId: 1, baslangic: '2030-02-01', bitis: '2030-02-01' })]);
    await ac();
    satiriAc(/^ISO 9001 · 1\. gözetim/);
    bas(await pencere('ISO 9001 · 1. gözetim'), 'İptal et');
    const p = await pencere('ISO 9001 · 1. gözetim iptal edilsin mi?');
    expect(p.textContent).toContain('01.03.2030');
    expect(p.textContent).toContain('Bağlı 1 son gün de iptal edilir.');
    bas(p, 'İptal et');
    expect(await within(p).findByText('İptal nedenini yazın.')).toBeTruthy();
    yaz(p, /İptal nedeni/, 'Kuruluş değişti');
    bas(p, 'İptal et');
    const a = await pencere('ISO 9001 · 1. gözetim');
    expect(within(a).getByText('Kuruluş değişti')).toBeTruthy();
    expect(within(a).queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(s.gidenler).toHaveLength(1);
  });

  it('araya başka düzenleme girerse üstüne yazılmaz; "Kaydı yenile" son hâli forma getirir ve onunla kaydeder', async () => {
    const s = sunucu([satir()]);
    await ac();
    satiriAc(/1\. gözetim/);
    bas(await pencere('ISO 9001 · 1. gözetim'), 'Düzenle');
    const p = await pencere('Kaydı düzenle');
    s.disaridan((d) => ({ ...d, kurulus: 'ORN Başka', surum: 2 }));
    yaz(p, /Açıklama/, 'benim');
    bas(p, 'Kaydet');
    expect(await within(p).findByText(/siz açtıktan sonra değişti/)).toBeTruthy();
    bas(p, 'Kaydı yenile');
    await waitFor(() => { expect(within(p).getByLabelText(/Denetleyen kuruluş/)).toHaveProperty('value', 'ORN Başka'); });
    yaz(p, /Açıklama/, 'benim');
    bas(p, 'Kaydet');
    await waitFor(() => { expect(s.gidenler.at(-1)?.govde).toMatchObject({ kurulus: 'ORN Başka', aciklama: 'benim', surum: 2 }); });
  });

  it('eski tarihler düğmeyle kopyalanır; kopyalanamayan nedeniyle yazar', async () => {
    const s = sunucu([], { eski: { bekleyen: ['ISO 9001 1. gözetim 01.02.2030', 'ORN İkinci', 'ORN Üçüncü'], sorunlar: [{ ad: 'AS9100 1. gözetim', neden: 'tarihi okunamadı' }] } });
    await ac();
    expect(screen.getByText(/Eski kayıttaki 3 tarih bu listede yok/)).toBeTruthy();
    expect(screen.getByText('ISO 9001 1. gözetim 01.02.2030')).toBeTruthy();
    satiriAc(/Tarihleri kopyala/);
    expect(await screen.findByText('3 tarih kopyalandı')).toBeTruthy();
    expect(screen.queryByText(/Eski kayıttaki 3 tarih/)).toBeNull();
    expect(screen.getByText('tarihi okunamadı')).toBeTruthy();
    expect(s.gidenler.map((g) => g.yol)).toEqual(['/aktar']);
  });

  it('okuyan kişi yazma düğmesi görmez; eski kayıt okunamadıysa söylenir', async () => {
    sunucu([satir()], { yazabilir: false, eski: null });
    await ac();
    expect(screen.getByText(/Eski denetim kaydı okunamadı/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Denetim ekle' })).toBeNull();
    satiriAc(/1\. gözetim/);
    const a = await pencere('ISO 9001 · 1. gözetim');
    for (const ad of ['Yapıldı', 'Düzenle', 'İptal et', 'Son gün ekle']) expect(within(a).queryByRole('button', { name: ad }), ad).toBeNull();
  });
});
