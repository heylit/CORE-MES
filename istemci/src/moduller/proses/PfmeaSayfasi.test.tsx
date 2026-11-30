import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { PfmeaCevabi, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { PfmeaSayfasi } from './PfmeaSayfasi.tsx';
import { adimDurumu } from './pfmea.ts';

const islemler = vi.hoisted(() => ({ liste: ['proses.oku'] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

// Biçim sunucunun cevabından (pfmea.test.ts PF-7); örnek veri uydurmadır.
const op = (opNo: number, ad: string) => ({
  opNo, ad, fason: false, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null, karakteristik: null, talimat: false, numunePlani: false, olusan: 0, kontrolEdilen: 0,
});
const parca = {
  malzeme: { no: 7, kod: 'ORN-PRC-1042', ad: 'Gövde flanşı' }, parcaRevizyonu: 'C', rota: { revizyon: 'B', acikTaslak: false }, halkalar: [],
  operasyonlar: [op(10, 'Torna'), op(20, 'Freze')], revizyonlar: [], seciliRevizyon: null, ncProgramlari: [],
} as unknown as ProsesParcaCevabi;

const zincir = {
  sira: 1, opNo: 10, islev: null, hataTuru: 'Çap büyük', etki: null, siddet: 9, neden: 'Uç aşınmış', olasilik: 5, onleme: null, tespit: null, tespitPuani: 5,
  balonNo: null, nedenIsOgesiSira: 1, aksiyonlar: [] as never[], sonraSiddet: null, sonraOlasilik: null, sonraTespit: null, oncelik: 'yuksek', sonraOncelik: null,
} as const;
const dolu: PfmeaCevabi = {
  pfmea: {
    surum: 4, guncelleme: '2026-11-28T08:00:00.000Z', guncelleyen: 'ORN Proses', satirlar: [zincir],
    kapsam: 'ORN kapsam', baslangic: '2026-12-01', hedefTarih: '2026-12-20', ekip: [{ ad: 'ORN Proses', gorev: 'Lider' }],
    isOgeleri: [{ sira: 1, opNo: 10, tur: 'makine', ad: 'ORN-T01' }, { sira: 2, opNo: 10, tur: 'insan', ad: 'Operatör' }, { sira: 3, opNo: 20, tur: 'makine', ad: 'ORN-F02' }],
    islevler: [{ sira: 1, opNo: 10, isOgesiSira: null, metin: 'Çapı işle', balonNo: 1 }, { sira: 2, opNo: 10, isOgesiSira: 1, metin: 'Devri sağla', balonNo: null }],
  },
  apKurallari: [{ siddet: [9, 10], olasilik: [1, 10], tespit: [1, 10], oncelik: 'yuksek' }, { siddet: [1, 10], olasilik: [1, 10], tespit: [1, 10], oncelik: 'dusuk' }],
  apVarsayilan: true,
  balonlar: [{ no: 1, nominal: 'Ø42 H7', sinif: null, kritik: false }],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(cevap: PfmeaCevabi) {
  const yollar: string[] = [];
  const govdeler: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (istek?.method === 'POST') { govdeler.push(JSON.parse(String(istek.body))); return json(200, { surum: 5 }); }
    if (yol.startsWith('/proses/parca?')) return json(200, parca);
    if (yol.startsWith('/proses/pfmea?')) return json(200, cevap);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return Object.assign(yollar, { govdeler });
}

const cizdir = (adres = '/proses/pfmea?malzemeNo=7') => {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter initialEntries={[adres]}><QueryClientProvider client={istemci}><BildirimSaglayici><PfmeaSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
};

beforeEach(() => { islemler.liste = ['proses.oku', 'proses.pfmea-yaz']; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('PFMEA adım durumu (3923-2, saf)', () => {
  it('ilk eksik adım sıradadır; Yüksek açık optimizasyonu bitirmez; sonuç hiç bitmez', () => {
    expect(adimDurumu(null)).toEqual({ sira: 0, bilgi: ['Başlatılmadı', null, null, null, null, null, null] });
    const d = adimDurumu(dolu.pfmea);
    expect(d.sira).toBe(5);
    expect(d.bilgi).toEqual(['Ekip 1', '3 öğe', '2 işlev', '1 zincir', 'Öncelik 1/1', '1 Yüksek açık', 'Sonraki sürümde']);
    expect(adimDurumu({ ...dolu.pfmea!, satirlar: [{ ...zincir, aksiyonlar: [{ tur: 'onleme', metin: 'ORN', sorumlu: null, sonGun: null, durum: 'tamam', tamamlanma: null, kanit: null }] }] }).sira).toBe(6);
    expect(adimDurumu({ ...dolu.pfmea!, kapsam: null }).sira).toBe(0);
  });
});

describe('PFMEA sayfası (3923-2)', () => {
  it('parçasız açılış seçim ister; başlatılmamış parçada planlama formu PFMEA\'yı sürümsüz başlatır', async () => {
    sunucuKur({ ...dolu, pfmea: null });
    cizdir('/proses/pfmea');
    expect(await screen.findByText("PFMEA'sını görmek için parça seçin.")).toBeTruthy();
    cleanup();
    const yollar = sunucuKur({ ...dolu, pfmea: null });
    cizdir();
    const serit = await screen.findByRole('list', { name: 'PFMEA adımları' });
    expect(within(serit).getAllByRole('listitem').map((l) => l.querySelector('.tc-asama-ad')?.textContent))
      .toEqual(['Planlama', 'Yapı', 'İşlev', 'Hata', 'Risk', 'Optimizasyon', 'Sonuç']);
    fireEvent.click(screen.getByRole('button', { name: 'PFMEA başlat' }));
    const p = await screen.findByRole('dialog', { name: 'PFMEA başlat · Planlama' });
    fireEvent.change(within(p).getByLabelText(/Kapsam/), { target: { value: 'ORN kapsam' } });
    fireEvent.change(within(p).getByLabelText('Başlangıç'), { target: { value: '2026-12-10' } });
    fireEvent.change(within(p).getByLabelText('Hedef tarih'), { target: { value: '2026-12-01' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Üye ekle' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    expect(await within(p).findByText('Hedef tarih başlangıçtan önce olamaz.')).toBeTruthy();
    expect(within(p).getByText('Ad yazılmalı.')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText('Hedef tarih'), { target: { value: '2026-12-20' } });
    fireEvent.change(within(p).getByLabelText('Ad'), { target: { value: 'ORN Kalite' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/planlama'); });
    expect(yollar.govdeler[0]).toEqual({ surum: null, kapsam: 'ORN kapsam', baslangic: '2026-12-10', hedefTarih: '2026-12-20', ekip: [{ ad: 'ORN Kalite', gorev: null }] });
  });

  it('yapı ağacı operasyon, 4M öğesi ve işlevle; operasyon formu öbür operasyonları olduğu gibi gönderir; zincir nedeni olan öğe silinemez', async () => {
    const yollar = sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('tab', { name: /Yapı ve işlev/ }));
    const agac = screen.getByRole('list', { name: 'Yapı ağacı' });
    expect(within(agac).getByText('OP 10 · Torna')).toBeTruthy();
    expect(within(agac).getByText('Devri sağla')).toBeTruthy();
    expect(within(agac).getByText(/karakteristik 1 Ø42 H7/)).toBeTruthy();
    fireEvent.click(within(agac).getByRole('button', { name: 'OP 10 yapısını düzenle' }));
    const p = await screen.findByRole('dialog', { name: /Yapı ve işlev · OP 10/ });
    expect((within(p).getByRole('button', { name: 'ORN-T01 sil' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(p).getByRole('button', { name: 'Operatör sil' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Öğe ekle' }));
    const oge = within(p).getAllByLabelText('Öğe');
    fireEvent.change(oge[oge.length - 1]!, { target: { value: 'Kesme sıvısı' } });
    const tur = within(p).getAllByLabelText('Tür');
    fireEvent.change(tur[tur.length - 1]!, { target: { value: 'ortam' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/yapi'); });
    const g = yollar.govdeler[0] as { surum: number; isOgeleri: { sira: number; opNo: number; tur: string; ad: string }[]; islevler: unknown[] };
    expect(g.surum).toBe(4);
    expect(g.isOgeleri).toEqual([
      { sira: 3, opNo: 20, tur: 'makine', ad: 'ORN-F02' }, { sira: 1, opNo: 10, tur: 'makine', ad: 'ORN-T01' }, { sira: 4, opNo: 10, tur: 'ortam', ad: 'Kesme sıvısı' },
    ]);
    expect(g.islevler).toEqual([
      { sira: 1, opNo: 10, isOgesiSira: null, metin: 'Çapı işle', balonNo: 1 }, { sira: 2, opNo: 10, isOgesiSira: 1, metin: 'Devri sağla', balonNo: null },
    ]);
  });

  it('hata zinciri formu nedenin iş öğesini yalnız zincirin operasyonundan sunar; düzenleme bağı korur; okuyan rol yapıyı düzenleyemez', async () => {
    const yollar = sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Çap büyük düzenle' }));
    const p = await screen.findByRole('dialog', { name: /Hata zinciri · Çap büyük/ });
    const neden = within(p).getByLabelText('Nedenin iş öğesi (4M)') as HTMLSelectElement;
    expect(neden.value).toBe('1');
    expect([...neden.options].map((o) => o.textContent)).toEqual(['Seçilmedi', 'Makine · ORN-T01', 'İnsan · Operatör']);
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/kaydet'); });
    expect((yollar.govdeler[0] as { satirlar: { nedenIsOgesiSira: number | null }[] }).satirlar[0]?.nedenIsOgesiSira).toBe(1);
    cleanup();
    islemler.liste = ['proses.oku'];
    sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('tab', { name: /Yapı ve işlev/ }));
    expect(screen.getByText('OP 10 · Torna')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /yapısını düzenle/ })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Planlama/ }));
    expect(screen.getByText('ORN Proses (Lider)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Planlamayı düzenle' })).toBeNull();
  });
});
