import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IkKayit, IkVeriCevabi } from '#paylasilan/sozlesme/ik.ts';
import { CAKISMA_YOLLARI, acikFormSinavi, baskasiYazarkenKaydet, cakismaSunucusu } from '../../../ortak/veri/cakisma-test-ortak.ts';
import { CALISAN, IK_YONETICI, ikAc, ornekVeri } from './test-ortak.tsx';
import { ESKI_SURUM_ILETISI, SILERKEN_DEGISTI } from './veri.ts';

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

  it.each(FORMLAR.filter((f) => f.ad !== 'ilan metni'))('$ad: "Kaydı yenile" onun yazdığını forma alır; sonra kaydedilen kayıtta ikisi de durur', async (f) => {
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

const ucretSatiri = (tarih: string, brut: number) => ({ tarih, brut, neden: 'Terfi' });
const zamlanmis = (v: IkVeriCevabi, kimlik: string, brut: number, tarih: string): IkVeriCevabi => ({
  ...v, kayitlar: v.kayitlar.map((k) => (k.kimlik === kimlik ? { ...k, surum: k.surum + 1, govde: { ...k.govde, ucretGecmisi: [ucretSatiri('2023-03-01', 40000), ucretSatiri(tarih, brut)] } } : k)),
});
const pencere = () => screen.getByRole('dialog');

acikFormSinavi('Ücret penceresi', {
  ac: async () => {
    const v = veri();
    ikAc('/ik/calisan/emp_b', { veri: v });
    // Başkası bugünden geçerli zam yazar: pencerenin "Mevcut" tutarı da yüzdenin tabanı da değişir.
    const yeni = zamlanmis(v, 'emp_b', 50000, '2026-10-01');
    const d = cakismaSunucusu({
      oku: (y) => y === '/ik/veri', yeni, yaz: /\/emp_b\/kaydet$/, yeniSurum: 2,
      cevap: () => ({ kayit: { ...yeni.kayitlar.find((k) => k.kimlik === 'emp_b')!, surum: 3 }, gecmis: [], izinOnaylari: [] }),
    });
    fireEvent.click(await screen.findByRole('tab', { name: 'Bilgiler' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ücret değişikliği' }));
    return d;
  },
  yaz: () => { fireEvent.change(within(pencere()).getByLabelText('Yöntem'), { target: { value: 'yuzde' } }); },
  kaydet: () => { fireEvent.click(within(pencere()).getByRole('button', { name: 'Kaydet' })); },
  gorur: () => { expect(within(pencere()).getByText('Mevcut').nextElementSibling?.textContent).toMatch(/50\.000/); },
});

describe('Toplu zam açıkken ücreti başkası değiştirir', () => {
  type Toplu = { kayitlar: { kimlik: string; surum: number; govde: { ucretGecmisi: { brut: number }[] } }[] };
  const ac = async (yeni: (v: IkVeriCevabi) => IkVeriCevabi, yeniSurumlu: string) => {
    const v = veri();
    ikAc('/ik/bordro/2026-10', { veri: v });
    const d = cakismaSunucusu<Toplu>({
      oku: (y) => y === '/ik/veri', yeni: yeni(v), yaz: /\/personel\/toplu-kaydet$/, yeniSurum: 2,
      surumu: (g) => g.kayitlar.find((k) => k.kimlik === yeniSurumlu)?.surum, cevap: () => ({ kayitlar: [], gecmis: [], izinOnaylari: [] }),
    });
    fireEvent.click(await screen.findByRole('button', { name: /diğer işlemler/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Toplu ücret güncelle' }));
    await screen.findByRole('table', { name: 'Ücret önizlemesi' });
    return d;
  };
  const uygula = () => { fireEvent.click(screen.getByRole('button', { name: 'Uygula' })); };
  const satirlar = () => within(screen.getByRole('table', { name: 'Ücret önizlemesi' })).getAllByRole('row').slice(1).map((r) => r.textContent ?? '');

  it.each(CAKISMA_YOLLARI)('%s: yüzde, başkasının yazdığı zammın üstüne binmez', async (yol) => {
    const d = await ac((v) => zamlanmis(v, 'emp_b', 50000, '2026-11-01'), 'emp_b');
    expect(new Set(await baskasiYazarkenKaydet(yol, d, uygula))).toEqual(new Set([409]));
    expect(satirlar().find((s) => s.includes('Mehmet'))).toMatch(/40\.000.*44\.000/);
  });

  it('"Kaydı yenile" yeni ücreti listeye alır; sonra uygulanır', async () => {
    const d = await ac((v) => zamlanmis(v, 'emp_b', 50000, '2026-11-01'), 'emp_b');
    await baskasiYazarkenKaydet('uyarıdan sonra yeniden Kaydet', d, uygula);
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
    expect(satirlar().find((s) => s.includes('Mehmet'))).toMatch(/50\.000.*55\.000/);
    uygula();
    await waitFor(() => { expect(d.istekler.at(-1)?.durum).toBe(200); });
  });

  it('listenin bir parçası yazılmışsa yenileyince o çalışanlara ikinci kez zam yapılmaz', async () => {
    // emp_a'nın yeni ücreti (50.000 + %10) ilk parçayla yazılmış, emp_b'yi ise başkası değiştirmiştir.
    const d = await ac((v) => zamlanmis(zamlanmis(v, 'emp_b', 50000, '2026-11-01'), 'emp_a', 55000, '2026-11-01'), 'emp_b');
    await baskasiYazarkenKaydet('uyarıdan sonra yeniden Kaydet', d, uygula);
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
    expect(satirlar()).toHaveLength(1);
    expect(screen.getByText('1 çalışanın yeni ücreti yazıldı; listede yok.')).toBeTruthy();
    uygula();
    await waitFor(() => { expect(d.istekler.at(-1)?.durum).toBe(200); });
    expect((d.istekler.at(-1)?.govde as unknown as Toplu).kayitlar.map((k) => k.kimlik)).toEqual(['emp_b']);
  });

  it('listenin bir parçası yazılmışken yenilemeden önce oran değişirse de o çalışanlara ikinci kez zam yapılmaz', async () => {
    const d = await ac((v) => zamlanmis(zamlanmis(v, 'emp_b', 50000, '2026-11-01'), 'emp_a', 55000, '2026-11-01'), 'emp_b');
    await baskasiYazarkenKaydet('uyarıdan sonra yeniden Kaydet', d, uygula);
    fireEvent.change(within(pencere()).getByDisplayValue('10'), { target: { value: '12' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
    expect(satirlar()).toHaveLength(1);
  });

  it('listenin bir parçası yazılmışken yenilemeden önce tarih öne alınırsa da o çalışanlar listeye dönmez', async () => {
    const d = await ac((v) => zamlanmis(zamlanmis(v, 'emp_b', 50000, '2026-11-01'), 'emp_a', 55000, '2026-11-01'), 'emp_b');
    await baskasiYazarkenKaydet('uyarıdan sonra yeniden Kaydet', d, uygula);
    fireEvent.change(within(pencere()).getByLabelText('Yürürlük tarihi'), { target: { value: '2026-10-01' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
    expect(satirlar()).toHaveLength(1);
  });
});

describe('Silme onayı açıkken kayıt değişir', () => {
  it.each([
    {
      ad: 'personel', adres: '/ik/calisan/emp_b', dugme: 'Personeli sil', kimlik: 'leave_1',
      silmeyiAc: async () => { fireEvent.click(await screen.findByRole('button', { name: /diğer işlemler/i })); fireEvent.click(await screen.findByRole('menuitem', { name: 'Sil' })); },
    },
    { ad: 'aday', adres: '/ik/aday/cand_a', dugme: 'Adayı sil', kimlik: 'cand_a', silmeyiAc: async () => { fireEvent.click(await screen.findByRole('button', { name: 'Sil' })); } },
  ])('$ad silinmez, kullanıcıya söylenir', async ({ adres, dugme, kimlik, silmeyiAc }) => {
    const v = veri();
    const { yazmalar } = ikAc(adres, { veri: v });
    const d = cakismaSunucusu({ oku: (y) => y === '/ik/veri', yeni: { ...v, kayitlar: v.kayitlar.map((k) => (k.kimlik === kimlik ? { ...k, surum: k.surum + 1 } : k)) }, yaz: /iptal$/, yeniSurum: 0 });
    await silmeyiAc();
    await screen.findByRole('button', { name: dugme });
    d.baskasiYazar();
    act(() => { onlineManager.setOnline(false); });
    act(() => { onlineManager.setOnline(true); });
    await waitFor(() => { expect(d.okunan).toBeGreaterThan(0); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 60); }); });
    fireEvent.click(screen.getByRole('button', { name: dugme }));
    expect(await screen.findByText(SILERKEN_DEGISTI)).toBeTruthy();
    expect(d.istekler).toHaveLength(0);
    expect(yazmalar).toHaveLength(0);
  });

  // Bağlı kayıtlar tek tek silinir; ilki giderken başkası personel kaydını yazar ve ekran yenilenir.
  it('silme sürerken değişen personel kaydı, sorudan önce okunan sürümle gider; sunucu reddeder', async () => {
    const v = veri();
    ikAc('/ik/calisan/emp_b', { veri: v });
    const yeniSurum = v.kayitlar.find((k) => k.kimlik === 'emp_b')!.surum + 1;
    const d = cakismaSunucusu({ oku: (y) => y === '/ik/veri', yeni: { ...v, kayitlar: v.kayitlar.map((k) => (k.kimlik === 'emp_b' ? { ...k, surum: yeniSurum } : k)) }, yaz: /\/emp_b\/iptal$/, yeniSurum });
    const asil = globalThis.fetch;
    let ilk = true;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (ilk && adres.endsWith('/iptal')) {
        ilk = false;
        d.baskasiYazar();
        act(() => { onlineManager.setOnline(false); onlineManager.setOnline(true); });
        await waitFor(() => { expect(d.okunan).toBeGreaterThan(0); });
        await act(async () => { await new Promise((r) => { setTimeout(r, 60); }); });
      }
      return asil(adres, ayar);
    }));
    fireEvent.click(await screen.findByRole('button', { name: /diğer işlemler/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sil' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Personeli sil' }));
    await waitFor(() => { expect(d.istekler.map((x) => x.durum)).toEqual([409]); });
  });
});
