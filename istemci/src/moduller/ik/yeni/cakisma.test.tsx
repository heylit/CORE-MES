import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IkKayit, IkVeriCevabi } from '#paylasilan/sozlesme/ik.ts';
import { CAKISMA_YOLLARI, baskasiYazarkenKaydet, cakismaSunucusu } from '../../../ortak/veri/cakisma-test-ortak.ts';
import { CALISAN, IK_YONETICI, ikAc, ornekVeri } from './test-ortak.tsx';
import { ESKI_SURUM_ILETISI } from './veri.ts';

// İK formu açıkken kaydı başkası değiştirir: onun yazdığı uyarısız silinmez. Kayıtlar tek depodan okunur ve gövdenin tamamı yazılır;
// bu yüzden eski kopyanın yeni sürümle gitmesi başka alanları da eski haline döndürürdü.
beforeAll(async () => {
  await Promise.all([import('./IkYeni.tsx'), import('./personel/index.tsx'), import('./izin-devam/index.tsx'), import('./isealim/index.tsx'), import('./islemlerim/index.tsx')]);
});
// Devam ekranı içinde bulunulan ayı açar; örnek kayıt Ekim 2026'dadır.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-20T09:00:00')); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const ek = (tur: IkKayit['tur'], kimlik: string, govde: Record<string, unknown>): IkKayit => ({ kimlik, tur, surum: 1, govde: { id: kimlik, kind: tur, ...govde } });
const veri = (): IkVeriCevabi => {
  const v = ornekVeri();
  return { ...v, kayitlar: [
    ...v.kayitlar,
    ek('title', 'title_1', { ad: 'Ayarcı', departmanId: 'dept_u' }),
    ek('job', 'job_2', { baslik: 'Kalite teknisyeni', durum: 'Açık', ilanKodu: 'IK-2026-002', acilis: '2026-10-01', isMerkeziId: 1, ozelMetin: 'Eski ilan metni' }),
    ek('cand', 'cand_a', { ad: 'Deniz', soyad: 'Aday', jobId: 'job_2', asama: 'Mülakat', basvuruTarihi: '2026-10-10', kvkk: true }),
  ] };
};
const satir = async (ad: string) => { fireEvent.click((await screen.findAllByText(ad)).find((x) => x.closest('tr'))!); };
const yazFormu = async (etiket: RegExp, deger: string) => {
  fireEvent.change(within(await screen.findByRole('dialog')).getByLabelText(etiket), { target: { value: deger } });
};
const basla = (ad: string | RegExp) => () => { fireEvent.click(screen.getByRole('button', { name: ad })); };

interface Form { ad: string; kimlik: string; adres: string; kisi?: Kullanici; baskasi: Record<string, unknown>; ac: () => Promise<void>; kaydet: () => void; yaz?: RegExp }
const FORMLAR: Form[] = [
  {
    ad: 'izin', kimlik: 'leave_1', adres: '/ik/izinler', baskasi: { aciklama: 'Başkasının notu' }, kaydet: basla('Kaydet'),
    ac: async () => { await satir('Mehmet Deneme'); await yazFormu(/^Yerine bakacak/, 'emp_a'); },
  },
  {
    ad: 'devam', kimlik: 'att_1', adres: '/ik/devam', baskasi: { aciklama: 'Başkasının notu' }, kaydet: basla('Kaydet'),
    ac: async () => { await satir('Mehmet Deneme'); await yazFormu(/^Süre/, '3'); },
  },
  {
    ad: 'departman', kimlik: 'dept_u', adres: '/ik/organizasyon', baskasi: { kod: 'BSK' }, kaydet: basla('Kaydet'),
    ac: async () => { fireEvent.click(within(await screen.findByRole('table', { name: 'Departmanlar' })).getByText('Üretim')); await yazFormu(/^Departman adı/, 'Üretim 2'); },
  },
  {
    ad: 'pozisyon tanımı', kimlik: 'title_1', adres: '/ik/organizasyon', baskasi: { kademe: 'Uzman' }, kaydet: basla('Kaydet'),
    ac: async () => { fireEvent.click(within(await screen.findByRole('table', { name: 'Pozisyonlar' })).getByText('Ayarcı')); await yazFormu(/^Pozisyon adı/, 'Ayarcı 2'); },
  },
  {
    ad: 'personel bölümü', kimlik: 'emp_b', adres: '/ik/calisan/emp_b', baskasi: { soyad: 'Başkası' }, kaydet: basla('Kaydet'),
    ac: async () => {
      fireEvent.click(await screen.findByRole('tab', { name: 'Bilgiler' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Kimlik bilgilerini düzenle' }));
      await yazFormu(/^Ad/, 'Mehmet Ali');
    },
  },
  {
    ad: 'kendi iletişim bilgisi', kimlik: 'emp_b', adres: '/ik-islemlerim', kisi: CALISAN, baskasi: { eposta: 'baska@ornek.invalid' }, kaydet: basla('Kaydet'), yaz: /iletisim$/,
    ac: async () => { fireEvent.click(await screen.findByRole('button', { name: 'Güncelle' })); await yazFormu(/^Telefon/, '0000 000 00 00'); },
  },
  {
    ad: 'aday reddi', kimlik: 'cand_a', adres: '/ik/aday/cand_a', baskasi: { telefon: '0000' }, kaydet: basla('Adayı reddet'),
    ac: async () => { fireEvent.click(await screen.findByRole('button', { name: 'Reddet' })); await screen.findByRole('button', { name: 'Adayı reddet' }); },
  },
  {
    ad: 'ilan yayını', kimlik: 'job_2', adres: '/ik/pozisyon/job_2', baskasi: { adet: 3 }, kaydet: basla('Yayında olarak kaydet'),
    ac: async () => {
      fireEvent.click(await screen.findByRole('tab', { name: 'Yayın kanalları' }));
      fireEvent.click(within((await screen.findByText('İç ilan')).closest('.tc-ika-kanal') as HTMLElement).getByRole('button', { name: 'Yayında olarak işaretle' }));
      await screen.findByRole('button', { name: 'Yayında olarak kaydet' });
    },
  },
  {
    ad: 'ilan metni', kimlik: 'job_2', adres: '/ik/pozisyon/job_2', baskasi: { ozelMetin: 'Başkasının metni' }, kaydet: basla('Bu metni kaydet'),
    ac: async () => {
      fireEvent.click(await screen.findByRole('tab', { name: 'İlan metni' }));
      fireEvent.change(await screen.findByRole('textbox', { name: 'İlan metni' }), { target: { value: 'Benim metnim' } });
    },
  },
];

const formuAc = async (f: Form) => {
  const v = f.kisi === CALISAN ? { ...veri(), ben: ornekVeri({ rol: 'calisan', personelKimlik: 'emp_b' }).ben } : veri();
  const eski = v.kayitlar.find((k) => k.kimlik === f.kimlik)!;
  const yeni: IkKayit = { ...eski, surum: eski.surum + 1, govde: { ...eski.govde, ...f.baskasi } };
  ikAc(f.adres, { kullanici: f.kisi ?? IK_YONETICI, veri: v });
  const d = cakismaSunucusu({
    oku: (y) => y === '/ik/veri', yeni: { ...v, kayitlar: v.kayitlar.map((k) => (k === eski ? yeni : k)) }, yaz: f.yaz ?? new RegExp(`/${f.kimlik}/(kaydet|talep)$`), yeniSurum: yeni.surum,
    cevap: () => ({ kayit: { ...yeni, surum: yeni.surum + 1 }, gecmis: [], izinOnaylari: [] }),
  });
  await f.ac();
  return d;
};

describe('İK formu açıkken kaydı başkası değiştirir', () => {
  it.each(FORMLAR.flatMap((f) => CAKISMA_YOLLARI.map((yol) => ({ f, yol, ad: f.ad }))))('$ad, $yol: onun yazdığı silinmez', async ({ f, yol }) => {
    const d = await formuAc(f);
    expect(new Set(await baskasiYazarkenKaydet(yol, d, f.kaydet))).toEqual(new Set([409]));
  });

  it.each(FORMLAR.filter((f) => !['ilan yayını', 'ilan metni'].includes(f.ad)))('$ad: "Kaydı yenile" onun yazdığını forma alır; sonra kaydedilen kayıtta ikisi de durur', async (f) => {
    const d = await formuAc(f);
    await baskasiYazarkenKaydet('arkada yenilendi', d, f.kaydet);
    const yenile = await screen.findByRole('button', { name: 'Kaydı yenile' });
    // Uyarı yalnız formdadır; ayrı bildirim telefonda düğmeyi örterdi.
    expect(screen.queryByText(ESKI_SURUM_ILETISI)).toBeNull();
    fireEvent.click(yenile);
    expect(screen.queryByRole('button', { name: 'Kaydı yenile' })).toBeNull();
    f.kaydet();
    await waitFor(() => { expect(d.istekler.at(-1)?.durum).toBe(200); });
    const g = d.istekler.at(-1)?.govde as { govde?: object; alanlar?: object };
    expect(g.govde ?? g.alanlar).toMatchObject(f.baskasi);
  });

  it('ilan metni: başka alanın değişmesi metni kaydetmeyi engellemez, o alan da korunur', async () => {
    const f = { ...FORMLAR.find((x) => x.ad === 'ilan metni')!, baskasi: { adet: 3 } };
    const d = await formuAc(f);
    expect(await baskasiYazarkenKaydet('arkada yenilendi', d, f.kaydet)).toEqual([200]);
    expect(d.istekler[0]?.govde).toMatchObject({ govde: { ozelMetin: 'Benim metnim', adet: 3 } });
  });
});
