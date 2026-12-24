import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { PfmeaCevabi, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { PfmeaSayfasi } from './PfmeaSayfasi.tsx';
import { hucreYaz, rotaAdimlari } from './pfmea.ts';

const islemler = vi.hoisted(() => ({ liste: ['proses.oku'] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

// Biçim sunucunun cevabından (pfmea.test.ts); örnek veri uydurmadır.
const parca = {
  malzeme: { no: 7, kod: 'ORN-PRC-1042', ad: 'Gövde flanşı' },
  operasyonlar: [
    { operasyonId: 1, opNo: 10, ad: 'Torna', fason: false, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null, karakteristik: null, talimat: false, numunePlani: false, olusan: 0, kontrolEdilen: 0 },
    { operasyonId: 2, opNo: 20, ad: 'Freze', fason: false, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null, karakteristik: null, talimat: false, numunePlani: false, olusan: 0, kontrolEdilen: 0 },
    { operasyonId: 3, opNo: 30, ad: 'Isıl işlem', fason: true, tezgah: null, ayarSuresiDk: null, birimSureDk: null, gercek: null, karakteristik: null, talimat: false, numunePlani: false, olusan: 0, kontrolEdilen: 0 },
    { operasyonId: 4, opNo: 40, ad: 'Son kontrol', fason: false, tezgah: 'ORN-KK', ayarSuresiDk: null, birimSureDk: null, gercek: null, karakteristik: null, talimat: false, numunePlani: false, olusan: 0, kontrolEdilen: 0 },
  ],
} as unknown as ProsesParcaCevabi;

const bos = {
  operasyonId: 1, opNo: 10, islev: null, etki: null, siddet: null, neden: null, olasilik: null, onleme: null, tespit: null, tespitPuani: null, balonNo: null, nedenIsOgesiSira: null,
  aksiyonlar: [] as never[], sonraSiddet: null, sonraOlasilik: null, sonraTespit: null, gerekce: null, oncelik: null, sonraOncelik: null,
} as const;
const dolu: PfmeaCevabi = {
  pfmea: {
    surum: 3, guncelleme: '2026-11-28T08:00:00.000Z', guncelleyen: 'ORN Proses', kapsam: null, baslangic: null, hedefTarih: null, ekip: [], isOgeleri: [], islevler: [], yayinlar: [], bosOperasyonlar: [], rotadanKalkanlar: [],
    satirlar: [
      { ...bos, sira: 1, zincirNo: 1, hataTuru: 'Çapak', siddet: 4, olasilik: 3, tespitPuani: 3, oncelik: 'dusuk' },
      { ...bos, sira: 2, zincirNo: 2, operasyonId: 2, opNo: 20, hataTuru: 'Çap büyük', etki: 'Montaj olmaz', siddet: 9, olasilik: 5, tespitPuani: 5, balonNo: 1, oncelik: 'yuksek' },
      { ...bos, sira: 3, zincirNo: 4, hataTuru: 'Yüzey', siddet: 7, olasilik: 3, tespitPuani: 4, balonNo: 2, oncelik: 'orta',
        aksiyonlar: [{ tur: 'onleme', metin: 'Takım ömrü', sorumlu: 'ORN Kalite', sorumluKisiId: null, gorevId: null, gorevDurumu: null, sonGun: '2026-12-15', durum: 'acik', tamamlanma: null, kanit: null }] },
      { ...bos, sira: 4, zincirNo: 5, operasyonId: 3, opNo: 30, hataTuru: 'Sertlik düşük', siddet: 8, olasilik: 3, tespitPuani: 4, onleme: 'Parti sertifikası', oncelik: 'dusuk' },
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
    if (yol.startsWith('/proses/parca?')) return json(200, parca);
    if (yol.startsWith('/proses/pfmea?')) return json(200, cevap);
    if (yol.startsWith('/proses/pfmea/kisi-ara')) return json(200, { sonuclar: [{ id: 9, kod: '', ad: 'ORN Proses', aktif: true, ust: null }], dahaVar: false });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return Object.assign(yollar, { govdeler });
}

const cizdir = () => {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter initialEntries={['/proses/pfmea?malzemeNo=7']}><QueryClientProvider client={istemci}><BildirimSaglayici><PfmeaSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
};

beforeEach(() => { islemler.liste = ['proses.oku']; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('PFMEA tek matris (4053, saf)', () => {
  it('rota adımları fason dahil ve rotadan kalkmış verili operasyonla sıralı; hücre değeri sınırlarla yazılır', () => {
    const p = { ...dolu.pfmea!, satirlar: [...dolu.pfmea!.satirlar, { ...dolu.pfmea!.satirlar[0]!, sira: 9, operasyonId: 25, opNo: 25 }] };
    expect(rotaAdimlari(parca.operasyonlar, p).map((a) => [a.opNo, a.fason, a.durum])).toEqual([[10, false, 'rotada'], [20, false, 'rotada'], [30, true, 'rotada'], [40, false, 'rotada'], [25, false, 'kalkan']]);
    const s = dolu.pfmea!.satirlar[0]!;
    expect(hucreYaz(s, 'etki', '  Montaj zor  ')).toMatchObject({ etki: 'Montaj zor', hataTuru: 'Çapak', zincirNo: 1 });
    expect(hucreYaz(s, 'etki', ' ')).toMatchObject({ etki: null });
    expect(hucreYaz(s, 'hataTuru', '')).toBe('Hata türü boş bırakılamaz.');
    expect(hucreYaz(s, 'siddet', '8')).toMatchObject({ siddet: 8 });
    expect(hucreYaz(s, 'siddet', '')).toMatchObject({ siddet: null });
    expect(hucreYaz(s, 'olasilik', '11')).toBe('Puan 1-10 arasında olmalı.');
    expect(hucreYaz(s, 'neden', 'x'.repeat(201))).toBe('En çok 200 karakter yazılır.');
  });
});

describe('PFMEA tek matris (3848-2, 4053)', () => {
  it('başlatılmamış: zorunlu olmadığı söylenir; okuyan rol başlatamaz, öncelik tablosu yalnız yöneticide', async () => {
    sunucuKur({ pfmea: null, apKurallari: [], apVarsayilan: false, balonlar: [] });
    cizdir();
    expect(await screen.findByText(/PFMEA zorunlu değildir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'PFMEA başlat' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Öncelik tablosu' })).toBeNull();
  });

  it('tek tablo: bütün rota adımları fason dahil grup satırı, zincirsiz adım uyarır; grup içinde Yüksek önce; süzgeç; okuyanda düzenleme yok', async () => {
    sunucuKur(dolu);
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'PFMEA matrisi' });
    const metin = tablo.textContent ?? '';
    expect(metin.indexOf('OP 10 · Torna')).toBeLessThan(metin.indexOf('OP 20 · Freze'));
    expect(metin.indexOf('OP 20 · Freze')).toBeLessThan(metin.indexOf('OP 30 · Isıl işlem'));
    expect(metin.indexOf('Yüzey')).toBeLessThan(metin.indexOf('Çapak'));
    const fason = within(tablo).getByText('OP 30 · Isıl işlem').closest('tr')!;
    expect(within(fason).getByText('Fason')).toBeTruthy();
    expect(within(fason).getByText(/tedarikçi şartı/)).toBeTruthy();
    expect(within(tablo).getByText('Sertlik düşük')).toBeTruthy();
    expect(within(within(tablo).getByText('OP 40 · Son kontrol').closest('tr')!).getByText('Zincir yok')).toBeTruthy();
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent).slice(0, 5)).toEqual(['2-3Yapı ve işlev', '4Hata zinciri', '5Risk', '6Aksiyon', 'Aksiyon sonrası']);
    expect(within(tablo).getByText('SC')).toBeTruthy();
    expect(within(tablo).getByText('Takım ömrü')).toBeTruthy();
    const rota = screen.getByRole('list', { name: 'Rota adımları' });
    expect(within(rota).getAllByRole('listitem')).toHaveLength(4);
    expect(within(rota).getByText('Fason')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Zincir ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /diğer işlemler/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /düzenle$/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Yüksek · 1' }));
    expect(within(tablo).queryByText('Yüzey')).toBeNull();
    expect(within(tablo).queryByText('OP 40 · Son kontrol'), 'süzgeçte zincirsiz adım yok').toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Fason zinciri · 1' }));
    expect(within(tablo).getByText('Sertlik düşük')).toBeTruthy();
    expect(within(tablo).queryByText('Çap büyük')).toBeNull();
  });

  it('hücrede yazma: Enter yalnız o alanı yazıp bütün listeyi gönderir; Esc ve değişmeyen değer göndermez; boş hata türü reddedilir; puan seçimle', async () => {
    islemler.liste = ['proses.oku', 'proses.pfmea-yaz'];
    const yollar = sunucuKur(dolu);
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'PFMEA matrisi' });
    fireEvent.click(within(tablo).getByRole('button', { name: 'Hata etkisi: Montaj olmaz · düzenle' }));
    const girdi = within(tablo).getByRole('textbox', { name: 'Hata etkisi · Çap büyük' });
    fireEvent.change(girdi, { target: { value: 'ORN montaj olmaz' } });
    fireEvent.keyDown(girdi, { key: 'Escape' });
    expect(within(tablo).queryByRole('textbox')).toBeNull();
    fireEvent.click(within(tablo).getByRole('button', { name: 'Hata etkisi: Montaj olmaz · düzenle' }));
    fireEvent.keyDown(within(tablo).getByRole('textbox'), { key: 'Enter' });
    expect(yollar.govdeler, 'değişmeyen değer gitmez').toHaveLength(0);
    fireEvent.click(within(tablo).getByRole('button', { name: 'Hata türü: Çapak · düzenle' }));
    fireEvent.change(within(tablo).getByRole('textbox'), { target: { value: ' ' } });
    fireEvent.keyDown(within(tablo).getByRole('textbox'), { key: 'Enter' });
    expect(await screen.findByText('Hata türü boş bırakılamaz.')).toBeTruthy();
    fireEvent.keyDown(within(tablo).getByRole('textbox'), { key: 'Escape' });
    fireEvent.click(within(tablo).getByRole('button', { name: 'Hata etkisi: Montaj olmaz · düzenle' }));
    fireEvent.change(within(tablo).getByRole('textbox'), { target: { value: ' ORN montaj olmaz ' } });
    fireEvent.keyDown(within(tablo).getByRole('textbox'), { key: 'Enter' });
    await vi.waitFor(() => { expect(yollar.govdeler).toHaveLength(1); });
    expect(yollar.at(-1)).toBe('/proses/pfmea/7/kaydet');
    const g = yollar.govdeler[0] as { surum: number; satirlar: { zincirNo: number; etki: string | null; siddet: number | null }[] };
    expect(g.surum).toBe(3);
    expect(g.satirlar.map((x) => [x.zincirNo, x.etki])).toEqual([[1, null], [2, 'ORN montaj olmaz'], [4, null], [5, null]]);
    expect(await screen.findByText('Hata etkisi kaydedildi.')).toBeTruthy();
    fireEvent.click(within(tablo).getByRole('button', { name: 'Şiddet: 4 · düzenle' }));
    const secim = within(tablo).getByRole('combobox', { name: 'Şiddet · Çapak' });
    fireEvent.change(secim, { target: { value: '6' } });
    fireEvent.blur(secim);
    await vi.waitFor(() => { expect(yollar.govdeler).toHaveLength(2); });
    expect((yollar.govdeler[1] as typeof g).satirlar[0]).toMatchObject({ zincirNo: 1, siddet: 6 });
  });

  it('yazan rol: operasyon grubundan yeni zincir o operasyonla açılır, fason adım seçilebilir; S/O/D düğmeyle; aksiyon tamamlanınca sonraki puan açılır; yeni zincir numarasız gider', async () => {
    islemler.liste = ['proses.oku', 'proses.pfmea-yaz'];
    const yollar = sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'OP 20 için zincir ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Hata zinciri ekle' });
    const opSecimi = within(pencere).getByLabelText('Operasyon') as HTMLSelectElement;
    expect(opSecimi.value).toBe('k2');
    expect([...opSecimi.options].map((o) => o.textContent)).toContain('OP 30 · Isıl işlem · fason');
    fireEvent.change(within(pencere).getByLabelText(/Hata türü/), { target: { value: 'Delik kaymış' } });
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
    expect(g.satirlar.map((x) => [x.hataTuru, x.zincirNo])).toEqual([['Çapak', 1], ['Çap büyük', 2], ['Yüzey', 4], ['Sertlik düşük', 5], ['Delik kaymış', null]]);
    expect(g.satirlar[4]).toMatchObject({
      operasyonId: 2, opNo: 20, siddet: 9, sonraSiddet: 5, sonraOlasilik: 2, sonraTespit: 3,
      aksiyonlar: [{ tur: 'tespit', metin: 'Delik ölçüm fikstürü', sorumlu: null, sonGun: null, durum: 'tamam', tamamlanma: '2026-12-05', kanit: null }],
    });
    expect(g.satirlar[2]).toMatchObject({ aksiyonlar: [{ metin: 'Takım ömrü', sorumlu: 'ORN Kalite', sonGun: '2026-12-15', durum: 'acik' }] });
  });

  it('aksiyon sorumlusu listeden seçilir; ipucu görevin ne zaman düşeceğini söyler; açık görevin durumu matriste görünür (4967)', async () => {
    islemler.liste = ['proses.oku', 'proses.pfmea-yaz'];
    const gorevli = { ...dolu.pfmea!.satirlar[2]!.aksiyonlar[0]!, sorumluKisiId: 5, gorevId: 40, gorevDurumu: 'geri-cevrildi' as const };
    const yollar = sunucuKur({ ...dolu, pfmea: { ...dolu.pfmea!, satirlar: [{ ...dolu.pfmea!.satirlar[2]!, aksiyonlar: [gorevli, { ...dolu.pfmea!.satirlar[2]!.aksiyonlar[0]!, metin: 'Eski aksiyon' }] }] } });
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'PFMEA matrisi' });
    expect(within(tablo).getByText(/Sorumlu geri çevirdi, başka kişi seçin/)).toBeTruthy();
    fireEvent.click(within(tablo).getByRole('button', { name: 'Aksiyon · Yüzey · tam formda düzenle' }));
    const p = await screen.findByRole('dialog', { name: 'Hata zinciri · Yüzey' });
    const a1 = within(p).getByRole('group', { name: 'Aksiyon 1' });
    expect(within(a1).getByText('Sorumlu geri çevirdi, başka kişi seçin.')).toBeTruthy();
    fireEvent.click(within(a1).getByRole('button', { name: 'Aksiyon 1 sorumlusu: ORN Kalite' }));
    fireEvent.click(await screen.findByRole('option', { name: 'ORN Proses' }));
    expect(within(a1).getByText('Kaydedince kişiye görev düşer.')).toBeTruthy();
    const a2 = within(p).getByRole('group', { name: 'Aksiyon 2' });
    expect(within(a2).getByText('Listeden seçilmemiş; görev düşmesi için kişiyi seçin.')).toBeTruthy();
    fireEvent.click(within(a2).getByRole('button', { name: 'Aksiyon 2 sorumlusu: ORN Kalite' }));
    fireEvent.click(await screen.findByRole('option', { name: 'ORN Proses' }));
    expect(within(a2).getByText('Kaydedince kişiye görev düşer.')).toBeTruthy();
    fireEvent.change(within(a2).getByLabelText('Son gün'), { target: { value: '' } });
    expect(within(a2).getByText('Son gün yazılınca kişiye görev düşer.')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea/7/kaydet'); });
    const g = yollar.govdeler[0] as { satirlar: { aksiyonlar: Record<string, unknown>[] }[] };
    expect(g.satirlar[0]!.aksiyonlar.map((a) => [a['sorumlu'], a['sorumluKisiId'], a['gorevId'], 'gorevDurumu' in a])).toEqual([['ORN Proses', 9, 40, false], ['ORN Proses', 9, null, false]]);
  });

  it('tam form: aksiyon hücresinden pencerede açılır, uyarı gösterir; gerekçe gider, seçili puana yeniden basmak boşaltır (3923-4)', async () => {
    islemler.liste = ['proses.oku', 'proses.pfmea-yaz'];
    const yollar = sunucuKur(dolu);
    cizdir();
    fireEvent.click(within(await screen.findByRole('table', { name: 'PFMEA matrisi' })).getByRole('button', { name: 'Aksiyon · Çap büyük · tam formda düzenle' }));
    const p = await screen.findByRole('dialog', { name: 'Hata zinciri · Çap büyük' });
    expect(within(p).getByText('Öncelik Yüksek ama aksiyon ya da aksiyonsuz bırakma gerekçesi yazılmadı.')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText(/Aksiyonsuz bırakma gerekçesi/), { target: { value: ' ORN mevcut kontrol yeterli ' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Olasılık (1-10): 5' }));
    expect(within(p).getByRole('button', { name: 'Olasılık (1-10): 5' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(within(p).getByRole('button', { name: 'Olasılık (1-10): 5' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar.govdeler).toHaveLength(1); });
    const g = yollar.govdeler[0] as { satirlar: { gerekce: string | null; zincirNo: number | null; olasilik: number | null }[] };
    expect(g.satirlar.map((x) => x.gerekce)).toEqual([null, 'ORN mevcut kontrol yeterli', null, null]);
    expect(g.satirlar[1]).toMatchObject({ zincirNo: 2, olasilik: 5 });
    expect(await screen.findByText('Hata zinciri kaydedildi.')).toBeTruthy();
  });

  it('silme onayla bütün listeyi satırsız yazar; öncelik tablosu yalnız yöneticide ve kuralları sırayla gönderir', async () => {
    islemler.liste = ['proses.oku', 'proses.pfmea-yaz', 'proses.pfmea-ap-ayar'];
    const yollar = sunucuKur(dolu);
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: 'Çapak için diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Zinciri sil/ }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Hata zinciri silinsin mi?' })).getByRole('button', { name: 'Sil' }));
    await vi.waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Hata zinciri silinsin mi?' })).toBeNull(); });
    expect((yollar.govdeler[0] as { satirlar: { hataTuru: string }[] }).satirlar.map((x) => x.hataTuru)).toEqual(['Çap büyük', 'Yüzey', 'Sertlik düşük']);
    fireEvent.click(screen.getByRole('button', { name: 'Öncelik tablosu' }));
    const p = await screen.findByRole('dialog', { name: 'Eylem önceliği tablosu' });
    fireEvent.click(within(p).getByRole('button', { name: 'Kural 2 yukarı' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/pfmea-ap/kaydet'); });
    expect((yollar.govdeler[1] as { kurallar: { oncelik: string }[] }).kurallar.map((k) => k.oncelik)).toEqual(['dusuk', 'yuksek']);
  });

  it('telefon kartında da geciken aksiyon "Gecikti" ve son günüyle yazar; gelmemiş gün "Açık" kalır', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const aks = (metin: string, sonGun: string) => ({ tur: 'onleme' as const, metin, sorumlu: 'ORN Kalite', sorumluKisiId: null, gorevId: null, gorevDurumu: null, sonGun, durum: 'acik' as const, tamamlanma: null, kanit: null });
    sunucuKur({ ...dolu, pfmea: { ...dolu.pfmea!, satirlar: [{ ...bos, sira: 1, zincirNo: 1, hataTuru: 'Çapak', aksiyonlar: [aks('ORN Eski iş', '2020-01-15'), aks('ORN İleri iş', '2999-01-15')] }] } });
    cizdir();
    const kart = (await screen.findByText('ORN Eski iş')).closest('article')!;
    const [eski, ileri] = within(kart).getAllByRole('listitem');
    expect(eski!.textContent).toContain('Gecikti · 15.01.2020');
    expect(ileri!.textContent).toContain('Açık · 15.01.2999');
  });
});
