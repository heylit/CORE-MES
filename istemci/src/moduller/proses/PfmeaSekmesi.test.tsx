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
      { ...bos, sira: 1, hataTuru: 'Çapak', siddet: 4, olasilik: 3, tespitPuani: 3, oncelik: 'dusuk' },
      { ...bos, sira: 2, opNo: 20, hataTuru: 'Çap büyük', etki: 'Montaj olmaz', siddet: 9, olasilik: 5, tespitPuani: 5, balonNo: 1, oncelik: 'yuksek' },
      { ...bos, sira: 3, hataTuru: 'Yüzey', siddet: 7, olasilik: 3, tespitPuani: 4, balonNo: 2, oncelik: 'orta',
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

  it('zincir kartları Yüksek önce; süzgeç; Yüksek+aksiyonsuz ve sınıfsız uyarısı Kalite Merkezi bağlantısıyla; okuyanda düzenleme yok', async () => {
    sunucuKur(dolu);
    cizdir();
    const kartlar = await screen.findAllByRole('article');
    expect(kartlar.map((k) => within(k).getByRole('heading').textContent)).toEqual(['Çap büyük', 'Yüzey', 'Çapak']);
    const ilk = kartlar[0]!;
    expect(within(ilk).getByText('Yüksek')).toBeTruthy();
    expect(within(ilk).getByText('OP 20 · Freze')).toBeTruthy();
    expect(within(ilk).getByText('Öncelik Yüksek ama aksiyon ya da aksiyonsuz bırakma gerekçesi yazılmadı.')).toBeTruthy();
    expect(within(ilk).getByRole('link', { name: "Kalite Merkezi'nde aç" }).getAttribute('href')).toBe('/kalite-merkezi/resimler?parca=7');
    expect(within(kartlar[1]!).getByText('SC')).toBeTruthy();
    expect(within(kartlar[1]!).getByText('ORN Kalite · son gün 15.12.2026')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /düzenle/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hata zinciri ekle' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Yalnız Yüksek (1)' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Aksiyon açık (1)' }));
    expect(within(screen.getByRole('article')).getByRole('heading').textContent).toBe('Yüzey');
  });

  it('yazan rol: zincir ekler, form öncelik tablosundan önizler; aksiyon ekler, tamamlanınca sonraki puan ve öncelik açılır; bütün liste sürümle gider', async () => {
    islemler.liste = ['proses.oku', 'proses.pfmea-yaz'];
    const yollar = sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Hata zinciri ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Hata zinciri ekle' });
    fireEvent.change(within(pencere).getByLabelText(/Hata türü/), { target: { value: 'Delik kaymış' } });
    fireEvent.change(within(pencere).getByLabelText('Operasyon'), { target: { value: '20' } });
    fireEvent.change(within(pencere).getByLabelText('Şiddet (1-10)'), { target: { value: '9' } });
    fireEvent.change(within(pencere).getByLabelText('Olasılık (1-10)'), { target: { value: '2' } });
    expect(within(pencere).getByText(/girilince hesaplanır/)).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText('Tespit puanı (1-10)'), { target: { value: '6' } });
    expect(within(pencere).getByText('Yüksek')).toBeTruthy();
    expect(within(pencere).getByLabelText('Sonra şiddet').matches(':disabled'), 'aksiyon tamamlanmadan yeniden puan yok').toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Aksiyon ekle' }));
    const a1 = within(pencere).getByRole('group', { name: 'Aksiyon 1' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await within(a1).findByText('Aksiyon yazılmalı.')).toBeTruthy();
    fireEvent.change(within(a1).getByLabelText('Aksiyon'), { target: { value: 'Delik ölçüm fikstürü' } });
    fireEvent.change(within(a1).getByLabelText('Tür'), { target: { value: 'tespit' } });
    fireEvent.change(within(a1).getByLabelText('Durum'), { target: { value: 'tamam' } });
    fireEvent.change(within(a1).getByLabelText('Tamamlanma'), { target: { value: '2026-12-05' } });
    fireEvent.change(within(pencere).getByLabelText('Sonra şiddet'), { target: { value: '5' } });
    fireEvent.change(within(pencere).getByLabelText('Sonra olasılık'), { target: { value: '2' } });
    fireEvent.change(within(pencere).getByLabelText('Sonra tespit'), { target: { value: '3' } });
    expect(within(pencere).getByText('Sonraki öncelik').parentElement?.textContent).toContain('Düşük');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/kaydet'); });
    const g = yollar.govdeler[0] as { surum: number; satirlar: { hataTuru: string; opNo: number | null; siddet: number | null }[] };
    expect(g.surum).toBe(3);
    expect(g.satirlar.map((x) => x.hataTuru)).toEqual(['Çapak', 'Çap büyük', 'Yüzey', 'Delik kaymış']);
    expect(g.satirlar[3]).toMatchObject({
      opNo: 20, siddet: 9, sonraSiddet: 5, sonraOlasilik: 2, sonraTespit: 3,
      aksiyonlar: [{ tur: 'tespit', metin: 'Delik ölçüm fikstürü', sorumlu: null, sonGun: null, durum: 'tamam', tamamlanma: '2026-12-05', kanit: null }],
    });
    expect(g.satirlar[2]).toMatchObject({ aksiyonlar: [{ metin: 'Takım ömrü', sorumlu: 'ORN Kalite', sonGun: '2026-12-15', durum: 'acik' }] });
  });

  it('Yüksek aksiyonsuz zincirde gerekçe alanı açılır ve gider; aksiyon yazılınca alan kalkar, gerekçe gönderilmez (3923-4)', async () => {
    islemler.liste = ['proses.oku', 'proses.pfmea-yaz'];
    const yollar = sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Çap büyük düzenle' }));
    const p = await screen.findByRole('dialog', { name: /Hata zinciri · Çap büyük/ });
    fireEvent.change(within(p).getByLabelText(/Aksiyonsuz bırakma gerekçesi/), { target: { value: ' ORN mevcut kontrol yeterli ' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar.govdeler).toHaveLength(1); });
    const g = yollar.govdeler[0] as { satirlar: { gerekce: string | null }[] };
    expect(g.satirlar.map((x) => x.gerekce)).toEqual([null, 'ORN mevcut kontrol yeterli', null]);
    cleanup();
    sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Çap büyük düzenle' }));
    const q = await screen.findByRole('dialog', { name: /Hata zinciri · Çap büyük/ });
    fireEvent.click(within(q).getByRole('button', { name: 'Aksiyon ekle' }));
    expect(within(q).queryByLabelText(/Aksiyonsuz bırakma gerekçesi/)).toBeNull();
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
