import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { IkKayit, IkVeriCevabi } from '#paylasilan/sozlesme/ik.ts';
import { IK_YONETICI, ikAc, ornekVeri } from '../test-ortak.tsx';

beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx'), import('../isealim/index.tsx'), import('../analiz/Bugun.tsx')]); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const kayit = (tur: IkKayit['tur'], kimlik: string, govde: Record<string, unknown>): IkKayit => ({ kimlik, tur, surum: 1, govde: { id: kimlik, kind: tur, ...govde } });
type Islemler = typeof IK_YONETICI.islemler;
const HESAPLI: Islemler = [...IK_YONETICI.islemler, 'ik.hesap-ac'];
const MERKEZ = { kisiler: [], isMerkezleri: [{ id: 1, kod: 'M1', ad: 'Merkez' }] };
const ROLLER = { roller: [{ id: 5, kod: 'kalite', ad: 'Kalite' }, { id: 7, kod: 'operator', ad: 'Operatör' }] };
interface Giden { yol: string; govde: Record<string, unknown>; tam: Record<string, unknown> }
const json = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });

// Kaydı tutan sunucu: aynı kimlik ikinci kez yazılmaz. `kaybet`: yazar ama cevabı döndürmez.
function kur(adres: string, { islemler = HESAPLI, veri = ornekVeri({ secenekler: MERKEZ }), kaybet = 0 }: { islemler?: Islemler; veri?: IkVeriCevabi; kaybet?: number } = {}) {
  const giden: Giden[] = [], durum = { kaybet, veri };
  ikAc(adres, { kullanici: { ...IK_YONETICI, islemler }, veri, okumalar: { '/ik/hesap-rolleri': () => ROLLER } });
  const onceki = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (a: string, istek?: RequestInit) => {
    const yol = new URL(a, 'http://yerel').pathname.replace(/^\/api/, '');
    if (yol === '/ik/veri') return json(durum.veri);
    const m = /^\/ik\/personel\/([^/]+)\/(ise-al|kaydet)$/.exec(yol);
    if (istek?.method !== 'POST' || m === null) return onceki(a, istek);
    const tam = JSON.parse(String(istek.body)) as Record<string, unknown> & { govde: Record<string, unknown> };
    giden.push({ yol, govde: tam.govde, tam });
    if (durum.veri.kayitlar.some((k) => k.kimlik === m[1])) return json(m[2] === 'ise-al' ? { kod: 'CAKISMA', mesaj: 'Bu personel kaydı zaten var; giriş hesabı Personel\'de açılır.' } : { kod: 'CAKISMA', mesaj: 'ORN eski sürüm', ayrinti: { neden: 'eski-surum' } }, 409);
    const yeni = kayit('emp', m[1]!, { ...tam.govde, kisiId: 77 });
    durum.veri = { ...durum.veri, kayitlar: [...durum.veri.kayitlar, yeni] };
    if (durum.kaybet > 0) { durum.kaybet -= 1; return json({ kod: 'SUNUCU', mesaj: 'ORN cevap kayboldu' }, 503); }
    return json({ kayit: yeni, gecmis: [], ...(m[2] === 'ise-al' ? { hesap: { kisiId: 77, kullaniciAdi: 'yeni.deneme', pin: '480913' }, kart: null } : {}) });
  }));
  return { giden, durum };
}
const pencere = () => screen.findByRole('dialog', { name: 'Yeni personel' });
const yaz = (p: HTMLElement, etiket: RegExp, deger: string) => { fireEvent.change(within(p).getByLabelText(etiket), { target: { value: deger } }); };
const zorunlular = (p: HTMLElement) => { yaz(p, /^Ad( \*)?$/, 'Yeni'); yaz(p, /^Soyad/, 'Deneme'); yaz(p, /^Pozisyon/, 'Ayarcı'); yaz(p, /^İşe giriş tarihi/, '2026-11-02'); };
// Liste yenilenip ekran yeniden çizilene kadar bekler.
const otur = () => act(async () => { await new Promise((coz) => { setTimeout(coz, 100); }); });
const kaydet = (p: HTMLElement) => { fireEvent.click(within(p).getByRole('button', { name: /^Kaydet/ })); };

describe("5742: Yeni personelin geçici PIN'i, ekran değişse de Tamam'a basılana kadar durur", () => {
  it('ilk personel Bugün ekranından eklenince geçici PIN görünür', async () => {
    const veri = ornekVeri({ secenekler: MERKEZ });
    kur('/ik', { veri: { ...veri, kayitlar: [], izinOnaylari: [] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Personel ekle' }));
    const p = await pencere(); zorunlular(p);
    await waitFor(() => { expect((within(p).getByLabelText(/^Rol( \*)?$/) as HTMLSelectElement).value).toBe('7'); });
    kaydet(p);
    expect(await screen.findByText('480913')).toBeTruthy();
    await otur();
    expect(screen.getByText('480913')).toBeTruthy();
    // Liste dolduğu için ekran değişti; form ve PIN penceresi yerinde, üst üste iki pencere yok.
    expect(screen.queryByText('Personel dosyalarınız burada toplanacak')).toBeNull();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  const adaydan = async (islemler: Islemler) => {
    const veri = ornekVeri({ secenekler: MERKEZ });
    kur('/ik/aday/cand_x', { islemler, veri: { ...veri, kayitlar: [...veri.kayitlar, kayit('cand', 'cand_x', { ad: 'Örnek', soyad: 'Aday', jobId: 'job_1', asama: 'Teklif', kvkk: true })] } });
    fireEvent.click(await screen.findByRole('button', { name: 'İşe al' }));
    const p = await pencere(); zorunlular(p);
    await waitFor(() => { expect((within(p).getByLabelText(/^Rol( \*)?$/) as HTMLSelectElement).value).toBe('7'); });
    kaydet(p);
    expect(await screen.findByText('480913')).toBeTruthy();
  };

  it('adaydan işe alınan kişinin geçici PIN\'i görünür, aday sonra işe alındı olur', async () => {
    await adaydan(HESAPLI);
    fireEvent.click(screen.getByRole('button', { name: 'Tamam' }));
    expect(await screen.findByText('Aday personele dönüştürüldü.')).toBeTruthy();
    expect(await screen.findByRole('tab', { name: 'Bilgiler' })).toBeTruthy();
  });

  it('PIN penceresinden yetkinlik sayfasına giden kişi orada kalır, aday yine işe alındı olur', async () => {
    await adaydan([...HESAPLI, 'istasyonlar.yetkinlik-yaz']);
    fireEvent.click(screen.getByRole('button', { name: 'Yetkinlik ekle' }));
    expect(await screen.findByText('Aday personele dönüştürüldü.')).toBeTruthy();
    await otur();
    expect(screen.getByTestId('arama').textContent).toBe('?kisi=77');
    expect(screen.queryByRole('tab', { name: 'Bilgiler' })).toBeNull();
  });
});
