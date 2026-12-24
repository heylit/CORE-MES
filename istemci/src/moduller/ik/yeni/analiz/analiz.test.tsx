import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { IkGecmis } from '#paylasilan/sozlesme/ik.ts';
import { IK_OKUYAN, IK_YONETICI, ikAc, ornekVeri } from '../test-ortak.tsx';
import type { Personel } from '../tipler.ts';
import { gunlukSuzgeciniSifirla } from './Gunluk.tsx';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

// Motor kararı (211 a) gelene kadar motor yoktur; parçanın ekranı sahte motor ve sabitlerle sınanır.
const durum = vi.hoisted(() => ({ motorVar: true, eksik: [] as string[] }));
vi.mock('../motor.ts', async (asil) => {
  const m = await asil<object>();
  const yaka = (p: Personel) => (p.departmanId === 'dept_u' ? 'Mavi yaka' : 'Beyaz yaka');
  const sabitler = { COLLARS: ['Beyaz yaka', 'Mavi yaka'], LEVELS: ['Uzman'], collarOf: yaka, levelOf: () => 'Uzman' };
  const islevler: Record<string, (...a: never[]) => unknown> = {
    isActive: (p: Personel) => !p.cikisTarihi, leaveBalance: () => ({ kalan: 5, nextDays: 14 }), missingDocs: () => durum.eksik, curBrut: (p: Personel) => p.brutMaas ?? 0,
    employedInMonth: (p: Personel) => !p.cikisTarihi, periods: () => [{ baslangic: '2026-01-01' }], S: () => ({}),
  };
  return {
    ...m,
    motorKur: () => (durum.motorVar ? islevler : null),
    ikSabitleri: () => (durum.motorVar ? sabitler : null),
  };
});

// Rota IkYeni'yi, IkYeni de parçayı tembel yükler; ilk testin findBy beklemesi (1 sn) soğuk dönüşümü de ödemesin diye
// modüller testlerden önce yüklenir.
beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx')]); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); durum.motorVar = true; durum.eksik = []; gunlukSuzgeciniSifirla(); });

const dugme = (ad: string) => screen.queryByRole('button', { name: ad });

const satir = (metin: RegExp) => screen.getByText(metin).closest('li') as HTMLElement;
const satirDugmesi = (metin: RegExp, ad: string) => within(satir(metin)).queryByRole('button', { name: ad });

describe('Bugün ekranı', () => {
  it('izin, mesai ve kadro onayı listede biter; her düğme kendi kaydını yazar', async () => {
    const { yazmalar } = ikAc('/ik');
    expect(await screen.findByText('Aktif çalışan')).toBeTruthy();
    for (const [i, metin, yol, govde] of [
      [1, /Yıllık izin talebi/, '/ik/izinler/leave_1/karar', { durum: 'Onaylandı', surum: 3, basamak: 1 }],
      [2, /Fazla mesai, 2 saat/, '/ik/devam/att_1/kaydet', { govde: { onay: 'Onaylandı' }, surum: 2 }],
      [3, /kadro talebi/, '/ik/pozisyonlar/job_1/kaydet', { govde: { durum: 'Açık' }, surum: 4 }],
    ] as const) {
      await waitFor(() => { expect((satirDugmesi(metin, 'Onayla') as HTMLButtonElement).disabled).toBe(false); });
      fireEvent.click(satirDugmesi(metin, 'Onayla') as HTMLElement);
      await waitFor(() => { expect(yazmalar).toHaveLength(i); });
      expect(yazmalar[i - 1]?.yol).toBe(yol);
      expect(yazmalar[i - 1]?.govde).toMatchObject(govde);
    }
  });

  it('"Bildirge verildi" ayrılış adımını günün tarihiyle işaretler; personel yazamayan kişi düğmeyi ve belge düğmelerini görmez', async () => {
    durum.eksik = ['Örnek belge'];
    const { yazmalar } = ikAc('/ik');
    const ayrilis = /Can Sınama: SGK işten ayrılış bildirgesi/;
    expect(await screen.findByText(ayrilis)).toBeTruthy();
    fireEvent.click(satirDugmesi(ayrilis, 'Bildirge verildi') as HTMLElement);
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]).toMatchObject({ yol: '/ik/personel/emp_c/kaydet', govde: { govde: { cikisListesi: { sgk: '2026-03-04' } } } });
    cleanup();
    ikAc('/ik', { kullanici: IK_OKUYAN });
    expect(await screen.findByText(ayrilis)).toBeTruthy();
    expect(satirDugmesi(ayrilis, 'Bildirge verildi')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Eksik belge/ }));
    expect(satir(/^Mehmet Deneme$/)).toBeTruthy();
    expect(satirDugmesi(/^Mehmet Deneme$/, 'Örnek belge')).toBeNull();
  });

  it('izin yazan ama onaylamayan kişi karar düğmesi görmez: sunucu kararda onay yetkisi ister', async () => {
    ikAc('/ik', { kullanici: { ...IK_YONETICI, islemler: IK_YONETICI.islemler.filter((i) => i !== 'ik.izin-onay') } });
    expect(await screen.findByText(/Yıllık izin talebi/)).toBeTruthy();
    expect(satirDugmesi(/Yıllık izin talebi/, 'Onayla')).toBeNull();
    expect(satirDugmesi(/Fazla mesai, 2 saat/, 'Onayla')).toBeTruthy();
  });

  it('kişinin kendi izin talebinde karar düğmesi yoktur', async () => {
    ikAc('/ik', { veri: ornekVeri({ personelKimlik: 'emp_b' }) });
    expect(await screen.findByText(/Yıllık izin talebi/)).toBeTruthy();
    expect(satirDugmesi(/Yıllık izin talebi/, 'Onayla')).toBeNull();
    expect(satirDugmesi(/Fazla mesai, 2 saat/, 'Onayla')).toBeNull();
    expect(satirDugmesi(/kadro talebi/, 'Onayla')).toBeTruthy();
  });

  it('salt okuyan karar, ekleme ve erteleme düğmesi görmez; işleri görür', async () => {
    ikAc('/ik', { kullanici: IK_OKUYAN });
    expect(await screen.findByText(/Yıllık izin talebi/)).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: 'Onayla' })).toHaveLength(0);
    expect(dugme('Personel ekle')).toBeNull();
    expect(dugme('İzin gir')).toBeNull();
    expect(screen.queryByRole('button', { name: /diğer işlemler/ })).toBeNull();
  });

  it('eksik belgeler kişi başına değil tek kapalı satırdır; açılınca belge tek dokunuşla işaretlenir', async () => {
    durum.eksik = ['Örnek belge', 'İkinci belge'];
    const { yazmalar } = ikAc('/ik');
    const bolum = await screen.findByText('Eksik özlük belgeleri');
    expect((bolum.closest('details') as HTMLDetailsElement).open).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Eksik belge (2 kişi)' }));
    expect((screen.getByText('Eksik özlük belgeleri').closest('details') as HTMLDetailsElement).open).toBe(true);
    expect(screen.queryByText('Onay bekleyenler')).toBeNull();
    fireEvent.click(satirDugmesi(/^Mehmet Deneme$/, 'Örnek belge') as HTMLElement);
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]).toMatchObject({ yol: '/ik/personel/emp_b/kaydet', govde: { govde: { belgeler: { 'Örnek belge': { ok: true } } } } });
  });

  it('ertele ayarlara yazar; ertelenen iş kendi bölümünden geri alınır', async () => {
    const { yazmalar } = ikAc('/ik');
    expect(await screen.findByText(/Yıllık izin talebi/)).toBeTruthy();
    fireEvent.click(within(satir(/Yıllık izin talebi/)).getByRole('button', { name: /diğer işlemler/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '1 hafta ertele' }));
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]?.yol).toBe('/ik/ayarlar/kaydet');
    expect(yazmalar[0]?.govde).toMatchObject({ surum: 7 });
    expect(JSON.stringify(yazmalar[0]?.govde)).toContain('"leave:leave_1":{"ertele":"2026-03-11"}');
    cleanup();
    const v = ornekVeri();
    const ertelenmis = { ...v, ayarlar: { ...v.ayarlar, govde: { ...v.ayarlar.govde, gorevler: { 'leave:leave_1': { ertele: '2026-03-11' } } } } };
    const ikinci = ikAc('/ik', { veri: ertelenmis });
    fireEvent.click(await screen.findByRole('button', { name: 'Ertelenen (1)' }));
    expect(satir(/Yıllık izin talebi/).textContent).toContain('11.03.2026 tarihine ertelendi');
    fireEvent.click(dugme('Listeye geri al') as HTMLElement);
    await waitFor(() => { expect(ikinci.yazmalar).toHaveLength(1); });
    expect(JSON.stringify(ikinci.yazmalar[0]?.govde)).not.toContain('leave:leave_1');
  });

  it('motor yokken hesap yeri "hazırlanıyor" der, sıfır uydurmaz', async () => {
    durum.motorVar = false;
    ikAc('/ik');
    expect(await screen.findByText('Hesap motoru hazırlanıyor')).toBeTruthy();
    expect(screen.queryByText('Aktif çalışan')).toBeNull();
  });
});

describe('P5 Raporlar', () => {
  it('dağılımlar ve 12 aylık giriş çıkış tablosu çizilir', async () => {
    ikAc('/ik/raporlar');
    expect(await screen.findByText('Son 12 ay işe giriş ve çıkış')).toBeTruthy();
    expect(screen.getByText('Departmana göre çalışan')).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });
});

describe('P5 Değişiklik günlüğü', () => {
  const satir = (ek: Partial<IkGecmis>): IkGecmis => ({
    id: 'gecmis_1', kind: 'log', t: new Date().toISOString(), by: { id: 1, name: 'Deneme Yonetici', role: '' }, op: 'guncelle', rk: 'emp', rid: 'emp_b',
    label: 'Mehmet Deneme', changes: [{ f: 'pozisyon', from: 'Usta', to: null }], snap: null, ...ek,
  });
  const veri = () => ({ ...ornekVeri(), gecmis: [satir({}), satir({ id: 'gecmis_2', op: 'sil', rk: 'emp', rid: 'emp_z', label: 'Silinen Kişi', changes: [], snap: { id: 'emp_z', kind: 'emp', ad: 'Silinen' } })] });

  it('güncelleme geri alınır, silinen kayıt geri getirilir', async () => {
    const { yazmalar } = ikAc('/ik/gunluk', { veri: veri() });
    expect(await screen.findByText('Mehmet Deneme')).toBeTruthy();
    fireEvent.click(dugme('Bu değişikliği geri al') as HTMLElement);
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]).toMatchObject({ yol: '/ik/personel/emp_b/kaydet', govde: { govde: { id: 'emp_b', pozisyon: 'Usta' }, surum: 1 } });
    fireEvent.click(dugme('Silinen kaydı geri getir') as HTMLElement);
    await waitFor(() => { expect(yazmalar).toHaveLength(2); });
    expect(yazmalar[1]).toMatchObject({ yol: '/ik/personel/emp_z/kaydet', govde: { govde: { id: 'emp_z', ad: 'Silinen' } } });
  });

  it('yazma yetkisi olmayan geri alma düğmesi görmez; süzgeç boş sonuç söyler', async () => {
    ikAc('/ik/gunluk', { kullanici: IK_OKUYAN, veri: veri() });
    expect(await screen.findByText('Mehmet Deneme')).toBeTruthy();
    expect(dugme('Bu değişikliği geri al')).toBeNull();
    expect(dugme('Silinen kaydı geri getir')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Günlükte ara' }), { target: { value: 'olmayan şey' } });
    expect(screen.getByText(/Bu ölçütlerde değişiklik yok/)).toBeTruthy();
  });

  it('süzgeç görünümden çıkıp dönünce kalır (bugünkü gibi oturum boyunca)', async () => {
    ikAc('/ik/gunluk', { veri: veri() });
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Günlükte ara' }), { target: { value: 'Silinen' } });
    cleanup();
    ikAc('/ik/gunluk', { veri: veri() });
    expect((await screen.findByRole('searchbox', { name: 'Günlükte ara' }) as HTMLInputElement).value).toBe('Silinen');
  });

  it('alan sonradan yeniden değiştiyse geri alma onay sorar', async () => {
    const { yazmalar } = ikAc('/ik/gunluk', { veri: { ...ornekVeri(), gecmis: [satir({ changes: [{ f: 'pozisyon', from: 'Usta', to: 'Şef' }] })] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Bu değişikliği geri al' }));
    expect(await screen.findByText('Kayıt sonradan yeniden değişmiş')).toBeTruthy();
    expect(yazmalar).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
  });
});
