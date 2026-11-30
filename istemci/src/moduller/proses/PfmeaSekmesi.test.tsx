import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { PfmeaCevabi, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { PfmeaSekmesi } from './PfmeaSekmesi.tsx';

const islemler = vi.hoisted(() => ({ liste: ['proses.oku'] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

// Biçim sunucunun cevabından (pfmea.test.ts); örnek veri uydurmadır.
const parca = {
  malzeme: { no: 7, kod: 'ORN-PRC-1042', ad: 'Gövde flanşı' },
  operasyonlar: [
    { opNo: 10, ad: 'Torna', fason: false, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null, karakteristik: null, talimat: false, numunePlani: false, olusan: 0, kontrolEdilen: 0 },
    { opNo: 20, ad: 'Freze', fason: false, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null, karakteristik: null, talimat: false, numunePlani: false, olusan: 0, kontrolEdilen: 0 },
  ],
} as unknown as ProsesParcaCevabi;

const bos = {
  opNo: 10, islev: null, etki: null, siddet: null, neden: null, olasilik: null, onleme: null, tespit: null, tespitPuani: null, balonNo: null, nedenIsOgesiSira: null,
  aksiyonlar: [] as never[], sonraSiddet: null, sonraOlasilik: null, sonraTespit: null, gerekce: null, oncelik: null, sonraOncelik: null,
} as const;
const dolu: PfmeaCevabi = {
  pfmea: {
    surum: 3, guncelleme: '2026-11-28T08:00:00.000Z', guncelleyen: 'ORN Proses', kapsam: null, baslangic: null, hedefTarih: null, ekip: [], isOgeleri: [], islevler: [], yayinlar: [],
    satirlar: [
      { ...bos, sira: 1, zincirNo: 1, hataTuru: 'Çapak', siddet: 4, olasilik: 3, tespitPuani: 3, oncelik: 'dusuk' },
      { ...bos, sira: 2, zincirNo: 2, opNo: 20, hataTuru: 'Çap büyük', etki: 'Montaj olmaz', siddet: 9, olasilik: 5, tespitPuani: 5, balonNo: 1, oncelik: 'yuksek' },
      { ...bos, sira: 3, zincirNo: 4, hataTuru: 'Yüzey', siddet: 7, olasilik: 3, tespitPuani: 4, balonNo: 2, oncelik: 'orta',
        aksiyonlar: [{ tur: 'onleme', metin: 'Takım ömrü', sorumlu: 'ORN Kalite', sonGun: '2026-12-15', durum: 'acik', tamamlanma: null, kanit: null }] },
    ],
  },
  apKurallari: [
    { siddet: [9, 10], olasilik: [1, 10], tespit: [1, 10], oncelik: 'yuksek' },
    { siddet: [1, 10], olasilik: [1, 10], tespit: [1, 10], oncelik: 'dusuk' },
  ],
  apVarsayilan: false,
  balonlar: [{ no: 1, nominal: 'Ø42 H7', sinif: null, kritik: false }, { no: 2, nominal: 'Ra 0,8', sinif: 'SC', kritik: false }],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(cevap: PfmeaCevabi) {
  const yollar: string[] = [];
  const govdeler: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (istek?.method === 'POST') { govdeler.push(JSON.parse(String(istek.body))); return json(200, yol.includes('pfmea-ap') ? { kurallar: [] } : { surum: 4 }); }
    if (yol.startsWith('/proses/pfmea?')) return json(200, cevap);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return Object.assign(yollar, { govdeler });
}

const cizdir = () => {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici><PfmeaSekmesi parca={parca} /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
};

beforeEach(() => { islemler.liste = ['proses.oku']; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('PFMEA sekmesi (3848-2)', () => {
  it('başlatılmamış: zorunlu olmadığı söylenir; okuyan rol başlatamaz, yazan rol bos listeyle başlatır', async () => {
    sunucuKur({ pfmea: null, apKurallari: [], apVarsayilan: false, balonlar: [] });
    cizdir();
    expect(await screen.findByText(/PFMEA zorunlu değildir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'PFMEA başlat' })).toBeNull();
    cleanup();
    islemler.liste = ['proses.oku', 'proses.pfmea-yaz'];
    const yollar = sunucuKur({ pfmea: null, apKurallari: [], apVarsayilan: false, balonlar: [] });
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'PFMEA başlat' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/kaydet'); });
    expect(yollar.govdeler[0]).toEqual({ surum: null, satirlar: [] });
    expect(screen.queryByRole('button', { name: 'Öncelik tablosu' })).toBeNull();
  });

  it('tek matris: operasyon grubunda, grup başlığında sayılar, grup içinde Yüksek önce; süzgeç; satır paneli uyarıyla açar; okuyanda düzenleme yok', async () => {
    sunucuKur(dolu);
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'PFMEA matrisi' });
    const metin = tablo.textContent ?? '';
    expect(metin.indexOf('OP 10 · Torna')).toBeLessThan(metin.indexOf('OP 20 · Freze'));
    expect(metin.indexOf('Yüzey')).toBeLessThan(metin.indexOf('Çapak'));
    expect(within(tablo).getByText(/OP 20 · Freze · 1 zincir · 1 Yüksek · en yüksek S 9/)).toBeTruthy();
    expect(within(tablo).getByText(/OP 10 · Torna · 2 zincir · en yüksek S 7 · 1 açık aksiyon/)).toBeTruthy();
    expect(within(tablo).getByText('SC')).toBeTruthy();
    expect(within(tablo).getByText('Açık: Takım ömrü')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hata zinciri ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /diğer işlemler/ })).toBeNull();
    fireEvent.click(within(tablo).getByText('Çap büyük'));
    expect(screen.queryByRole('region', { name: 'Çap büyük formu' }), 'okuyan rolde form paneli yok').toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Yalnız Yüksek (1)' }));
    expect(within(tablo).queryByText('Yüzey')).toBeNull();
  });

  it('yazan rol: yeni zincir pencerede; S/O/D düğmeyle, öncelik anında; aksiyon tamamlanınca sonraki puan açılır; yeni zincir numarasız, var olanlar numarasıyla gider', async () => {
    islemler.liste = ['proses.oku', 'proses.pfmea-yaz'];
    const yollar = sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Hata zinciri ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Hata zinciri ekle' });
    fireEvent.change(within(pencere).getByLabelText(/Hata türü/), { target: { value: 'Delik kaymış' } });
    fireEvent.change(within(pencere).getByLabelText('Operasyon'), { target: { value: '20' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Şiddet (1-10): 9' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Olasılık (1-10): 2' }));
    expect(within(pencere).getByText(/girilince hesaplanır/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tespit puanı (1-10): 6' }));
    expect(within(pencere).getByRole('button', { name: 'Şiddet (1-10): 9' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(pencere).getByText('Yüksek')).toBeTruthy();
    expect(within(pencere).getByRole('button', { name: 'Sonra şiddet: 5' }).matches(':disabled'), 'aksiyon tamamlanmadan yeniden puan yok').toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Aksiyon ekle' }));
    const a1 = within(pencere).getByRole('group', { name: 'Aksiyon 1' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await within(a1).findByText('Aksiyon yazılmalı.')).toBeTruthy();
    fireEvent.change(within(a1).getByLabelText('Aksiyon'), { target: { value: 'Delik ölçüm fikstürü' } });
    fireEvent.change(within(a1).getByLabelText('Tür'), { target: { value: 'tespit' } });
    fireEvent.change(within(a1).getByLabelText('Durum'), { target: { value: 'tamam' } });
    fireEvent.change(within(a1).getByLabelText('Tamamlanma'), { target: { value: '2026-12-05' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sonra şiddet: 5' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sonra olasılık: 2' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sonra tespit: 3' }));
    expect(within(pencere).getByText('Sonraki öncelik').parentElement?.textContent).toContain('Düşük');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/kaydet'); });
    const g = yollar.govdeler[0] as { surum: number; satirlar: { hataTuru: string; zincirNo: number | null }[] };
    expect(g.surum).toBe(3);
    expect(g.satirlar.map((x) => [x.hataTuru, x.zincirNo])).toEqual([['Çapak', 1], ['Çap büyük', 2], ['Yüzey', 4], ['Delik kaymış', null]]);
    expect(g.satirlar[3]).toMatchObject({
      opNo: 20, siddet: 9, sonraSiddet: 5, sonraOlasilik: 2, sonraTespit: 3,
      aksiyonlar: [{ tur: 'tespit', metin: 'Delik ölçüm fikstürü', sorumlu: null, sonGun: null, durum: 'tamam', tamamlanma: '2026-12-05', kanit: null }],
    });
    expect(g.satirlar[2]).toMatchObject({ aksiyonlar: [{ metin: 'Takım ömrü', sorumlu: 'ORN Kalite', sonGun: '2026-12-15', durum: 'acik' }] });
  });

  it('panelde düzenleme: gerekçe gider, seçili puana yeniden basmak boşaltır; kaydedilmemiş değişiklikle başka zincire geçmek sorar (3923-4, 3966)', async () => {
    islemler.liste = ['proses.oku', 'proses.pfmea-yaz'];
    const yollar = sunucuKur(dolu);
    cizdir();
    fireEvent.click(within(await screen.findByRole('table', { name: 'PFMEA matrisi' })).getByText('Çap büyük'));
    const p = await screen.findByRole('region', { name: 'Çap büyük formu' });
    expect(within(p).getByText(/OP 20 · Freze · zincir 3\/3/)).toBeTruthy();
    expect(within(p).getByText('Öncelik Yüksek ama aksiyon ya da aksiyonsuz bırakma gerekçesi yazılmadı.')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText(/Aksiyonsuz bırakma gerekçesi/), { target: { value: ' ORN mevcut kontrol yeterli ' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Önceki zincir' }));
    const soru = await screen.findByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' });
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByRole('region', { name: 'Çap büyük formu' })).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Olasılık (1-10): 5' }));
    expect(within(p).getByRole('button', { name: 'Olasılık (1-10): 5' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(within(p).getByRole('button', { name: 'Olasılık (1-10): 5' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar.govdeler).toHaveLength(1); });
    const g = yollar.govdeler[0] as { satirlar: { gerekce: string | null; zincirNo: number | null; olasilik: number | null }[] };
    expect(g.satirlar.map((x) => x.gerekce)).toEqual([null, 'ORN mevcut kontrol yeterli', null]);
    expect(g.satirlar[1]).toMatchObject({ zincirNo: 2, olasilik: 5 });
    expect(await screen.findByText('Hata zinciri kaydedildi.')).toBeTruthy();
    expect(p.isConnected, 'panel kayıttan sonra açık kalır').toBe(true);
    fireEvent.click(within(p).getByRole('button', { name: 'Aksiyon ekle' }));
    expect(within(p).queryByLabelText(/Aksiyonsuz bırakma gerekçesi/)).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Önceki zincir' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' })).getByRole('button', { name: 'Kaydetmeden geç' }));
    expect(await screen.findByRole('region', { name: 'Çapak formu' })).toBeTruthy();
  });

  it('silme onayla bütün listeyi satırsız yazar; öncelik tablosu yalnız yöneticide ve kuralları sırayla gönderir', async () => {
    islemler.liste = ['proses.oku', 'proses.pfmea-yaz', 'proses.pfmea-ap-ayar'];
    const yollar = sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Çapak için diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Zinciri sil/ }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Hata zinciri silinsin mi?' })).getByRole('button', { name: 'Sil' }));
    await vi.waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Hata zinciri silinsin mi?' })).toBeNull(); });
    expect((yollar.govdeler[0] as { satirlar: { hataTuru: string }[] }).satirlar.map((x) => x.hataTuru)).toEqual(['Çap büyük', 'Yüzey']);
    fireEvent.click(screen.getByRole('button', { name: 'Öncelik tablosu' }));
    const p = await screen.findByRole('dialog', { name: 'Eylem önceliği tablosu' });
    fireEvent.click(within(p).getByRole('button', { name: 'Kural 2 yukarı' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea-ap/kaydet'); });
    expect((yollar.govdeler[1] as { kurallar: { oncelik: string }[] }).kurallar.map((k) => k.oncelik)).toEqual(['dusuk', 'yuksek']);
  });
});
