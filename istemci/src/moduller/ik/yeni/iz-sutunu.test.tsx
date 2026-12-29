import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { IkKayit } from '#paylasilan/sozlesme/ik.ts';
import { ikAc, ornekVeri } from './test-ortak.tsx';

beforeAll(async () => {
  await Promise.all([import('./IkYeni.tsx'), import('./izin-devam/index.tsx'), import('./personel/index.tsx'), import('./isealim/index.tsx')]);
});
const BUGUN = '2026-10-10';
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${BUGUN}T09:00:00.000Z`) }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const BASLIK = 'Açan / düzenleyen';
const iz = { acan: { ad: 'Örnek Açan', zaman: '2026-10-01T08:00:00.000Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2026-10-05T08:00:00.000Z' } };
const ek = (tur: IkKayit['tur'], kimlik: string, govde: Record<string, unknown>): IkKayit => ({ kimlik, tur, surum: 1, govde: { id: kimlik, kind: tur, ...govde } });
function izliVeri() {
  const v = ornekVeri();
  const kayitlar = [
    ...v.kayitlar,
    ek('title', 'title_1', { ad: 'Örnek unvan' }),
    ek('train', 'train_1', { ad: 'Örnek eğitim', tarih: '2026-10-02', durum: 'Planlandı', katilimcilar: ['emp_b'] }),
    ek('perf', 'perf_1', { empId: 'emp_b', donem: '2026/1', tarih: '2026-10-02', skorlar: {} }),
    ek('cand', 'cand_1', { ad: 'Örnek', soyad: 'Aday', jobId: 'job_1', asama: 'Mülakat', kvkk: true }),
    ek('intv', 'intv_1', { candId: 'cand_1', tarih: BUGUN, durum: 'Tamamlandı', tur: 'Teknik', gorusmeciler: ['emp_a'], skorlar: {} }),
  ];
  // Devam ekranı bugünün ayını açar.
  const buAy = kayitlar.map((k) => (k.tur === 'att' ? { ...k, govde: { ...k.govde, tarih: BUGUN } } : k));
  return { ...v, kayitlar: buAy.map((k) => (k.tur === 'pay' ? k : { ...k, iz })) };
}

// Başlıktan önceki sütun da sınanır: durum, izin solundadır ve dar ekranda önce o görünür (KURGU K5).
const LISTELER: [adres: string, sekme: string | null, tablo: string, onceki: string][] = [
  ['/ik/personel', null, 'Personel listesi', 'Durum'],
  ['/ik/izinler', null, 'İzin kayıtları', 'Durum'],
  ['/ik/devam', null, 'Devam ve mesai kayıtları', 'Onay'],
  ['/ik/organizasyon', null, 'Departmanlar', 'Yıllık bütçe'],
  ['/ik/organizasyon', null, 'Pozisyonlar', 'Çalışan'],
  ['/ik/performans', null, 'Performans değerlendirmeleri', 'Tarih'],
  ['/ik/egitim', null, 'Eğitimler', 'Durum'],
  ['/ik/ise-alim', 'Pozisyonlar', 'Pozisyonlar', 'Durum'],
  ['/ik/ise-alim', 'Görüşmeler', 'Son 30 günde tamamlanan görüşmeler', 'Öneri'],
  ['/ik/pozisyon/job_1', 'Adaylar', 'Adaylar', 'Başvuru'],
];

describe('5047: İK listelerinde açan ve düzenleyen', () => {
  it.each(LISTELER)('%s %s: %s', async (adres, sekme, tablo, onceki) => {
    ikAc(adres, { veri: izliVeri() });
    if (sekme) fireEvent.click(await screen.findByRole('tab', { name: new RegExp(`^${sekme}`) }));
    const t = await screen.findByRole('table', { name: tablo });
    const basliklar = within(t).getAllByRole('columnheader').map((h) => h.textContent ?? '');
    const yer = basliklar.indexOf(BASLIK);
    expect(basliklar[yer - 1]).toBe(onceki);
    expect(within(t).getAllByText('Örnek Açan').length).toBeGreaterThan(0);
    expect(within(t).getAllByText('Örnek Düzenleyen').length).toBeGreaterThan(0);
  });

  it('geniş ekranda tablo yana kayar; tablet ve telefonda kart kipi kalır', async () => {
    const kayar = async () => (await screen.findByRole('table', { name: 'İzin kayıtları' })).closest('.tc-tablo-kap')?.hasAttribute('data-kaydir');
    ikAc('/ik/izinler', { veri: izliVeri() });
    expect(await kayar()).toBe(true);
    cleanup();
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    ikAc('/ik/izinler', { veri: izliVeri() });
    expect(await kayar()).toBe(false);
  });

  // Okuma ucu eski izi vermeyi sürdürür: yeni ad yalnız kaydetme cevabından gelebilir.
  it('kaydettikten sonra son düzenleyen sayfa yenilenmeden değişir', async () => {
    const { yazmalar } = ikAc('/ik/izinler', { veri: izliVeri() });
    const t = await screen.findByRole('table', { name: 'İzin kayıtları' });
    const sunucu = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
      const cevap = await sunucu(adres, istek);
      if (istek?.method !== 'POST') return cevap;
      const govde = await cevap.json() as { kayit: IkKayit };
      return new Response(JSON.stringify({ ...govde, kayit: { ...govde.kayit, iz: { ...iz, duzenleyen: { ad: 'Örnek Yeni', zaman: '2026-10-10T09:00:00.000Z' } } } }));
    }));
    expect(within(t).queryByText('Örnek Yeni')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    expect(await within(t).findByText('Örnek Yeni')).toBeTruthy();
    expect(yazmalar).toHaveLength(1);
  });

  it("İK olmayan role sütun çizilmez; iz yazma gövdesine girmez", async () => {
    const { yazmalar } = ikAc('/ik/izinler', { veri: izliVeri() });
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(JSON.stringify(yazmalar[0]!.govde)).not.toContain('Örnek Açan');
    cleanup();
    const v = izliVeri();
    ikAc('/ik/izinler', { veri: { ...v, ben: { ...v.ben, rol: 'yonetici' } } });
    const t = await screen.findByRole('table', { name: 'İzin kayıtları' });
    expect(within(t).queryByText(BASLIK)).toBeNull();
  });

  it('izinlerde Onaylayan seçimden açılır: hücrede son onaylayan, basınca basamaklarıyla hepsi; kişi kartındaki listede ve İK olmayanda yok', async () => {
    const onaylar = [
      { ad: 'Örnek Üçüncü', zaman: '2026-10-08T08:00:00.000Z', vekaleten: null, ne: 'İnsan Kaynakları' },
      { ad: 'Örnek İkinci', zaman: '2026-10-07T08:00:00.000Z', vekaleten: 'Örnek Yardımcı', ne: 'Genel Müdür Yardımcısı' },
    ];
    const v = izliVeri();
    const veri = { ...v, kayitlar: v.kayitlar.map((k) => (k.tur === 'leave' ? { ...k, onaylar } : k)) };
    const kutu = () => screen.queryByRole('checkbox', { name: 'Onaylayan', hidden: true });
    ikAc('/ik/izinler', { veri });
    const t = await screen.findByRole('table', { name: 'İzin kayıtları' });
    expect(within(t).queryByText('Örnek Üçüncü')).toBeNull();
    fireEvent.click(kutu()!);
    expect(within(t).getAllByText('Örnek Üçüncü').length).toBeGreaterThan(0);
    expect(within(t).queryByText(/Örnek İkinci/)).toBeNull();
    fireEvent.click(within(t).getAllByRole('button', { name: /^Onaylayan: Örnek Üçüncü/ })[0]!);
    expect(await screen.findByText(/Örnek İkinci \(vekaleten Örnek Yardımcı adına\).*Genel Müdür Yardımcısı/)).toBeTruthy();
    cleanup();
    ikAc('/ik/izinler', { veri: { ...veri, ben: { ...veri.ben, rol: 'yonetici' } } });
    await screen.findByRole('table', { name: 'İzin kayıtları' });
    expect(kutu()).toBeNull();
    cleanup();
    // Kişi kartında sütun seçimi yoktur; verilse hep açık kalırdı.
    ikAc('/ik/calisan/emp_b?bolum=izin', { veri });
    const kart = await screen.findByRole('table', { name: 'İzin kayıtları' });
    expect(within(kart).getByRole('columnheader', { name: /Açan \/ düzenleyen/ })).toBeTruthy();
    expect(within(kart).queryByRole('columnheader', { name: /Onaylayan/ })).toBeNull();
    localStorage.clear();
  });
});
