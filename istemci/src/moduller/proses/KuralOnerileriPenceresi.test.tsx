import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { OperasyonOnerileriCevabi, OperasyonOnerisi } from '#paylasilan/sozlesme/proses-kural.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { KuralOnerileriPenceresi, type OneriGirdisi } from './KuralOnerileriPenceresi.tsx';
import { bosOp, type OpSatiri } from './on-rota-taslak.ts';

// Biçim sunucunun cevabından (oneri.test.ts); örnek veri uydurmadır.
const oneri = (kuralId: number, kod: string, tipId: number, neden: string): OperasyonOnerisi => ({
  kuralId, sira: kuralId * 10, tanim: `ORN ${kod}`, neden, operasyonTipi: { id: tipId, kod, ad: `ORN ${kod}`, grup: 'TAL', varsayilanIstasyonId: null },
});
const TAM: OperasyonOnerileriCevabi = {
  sekil: 'tamam', kuralSayisi: 4, degerlendirilmeyen: 0, bakilmayanlar: [],
  oneriler: [oneri(1, 'TRN', 13, 'Parça tipi dönel'), oneri(2, 'DLM', 18, 'Kör delik Ø6, derinlik 48,6: L/D 8,1 ≥ 5'), oneri(3, 'KLV', 19, 'Diş adayı delik: M8 (4 adet)')],
};
const GIRDI: OneriGirdisi = { malzemeNo: 7, hamMalzeme: '', sartnameNotu: 'ORN ısıl işlem', notlar: '', sertifikalar: ['fai'] };
const satir = (opNo: number, tipId: string): OpSatiri => ({ ...bosOp(opNo), operasyonTipiId: tipId });

function ac(cevap: OperasyonOnerileriCevabi, mevcut: OpSatiri[] = [], girdi: OneriGirdisi = GIRDI) {
  const adresler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    adresler.push(adres.replace('/api', ''));
    return new Response(JSON.stringify(cevap), { status: 200 });
  }));
  const ekle = vi.fn<(s: OperasyonOnerisi[]) => void>();
  const kapat = vi.fn();
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici><KuralOnerileriPenceresi baslik="ORN-PRC-7" girdi={girdi} mevcut={mevcut} ekle={ekle} kapat={kapat} /></BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { adresler, ekle, kapat };
}
const pencere = () => screen.findByRole('dialog', { name: 'Önerilen operasyonlar · ORN-PRC-7' });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4406 (CAPP K2) D5: kurallardan öneri penceresi. Seçilenler ekle ile döner; pencere hiçbir şey yazmaz.
describe('Kurallardan öner penceresi (4406 D5)', () => {
  it('sorgu formdaki kaydedilmemiş metin ve sertifikalarla gider; nedenler görünür; hepsi seçili gelir ve ekle listeyi döner', async () => {
    const { adresler, ekle, kapat } = ac(TAM);
    const p = within(await pencere());
    expect(await p.findByText('Kör delik Ø6, derinlik 48,6: L/D 8,1 ≥ 5')).toBeTruthy();
    expect(adresler).toEqual([`/proses/operasyon-onerileri?malzemeNo=7&sartnameNotu=ORN+${encodeURIComponent('ısıl').replace(/%20/g, '+')}+${encodeURIComponent('işlem')}&sertifika=fai`]);
    fireEvent.click(p.getByRole('button', { name: '3 operasyonu ekle' }));
    expect(ekle).toHaveBeenCalledWith(TAM.oneriler);
    expect(kapat).toHaveBeenCalled();
  });

  it('zaten var (Test 6): formda aynı tip varsa (kaydedilmemiş satır dahil) işaretli ve seçili değil; seçilirse yine eklenir', async () => {
    const { ekle } = ac(TAM, [satir(10, '13'), satir(20, '19')]);
    const p = within(await pencere());
    await p.findByText('Parça tipi dönel');
    expect(p.getAllByText('Zaten var')).toHaveLength(2);
    expect((p.getByRole('checkbox', { name: 'TRN · ORN TRN ekle' }) as HTMLInputElement).checked).toBe(false);
    expect((p.getByRole('checkbox', { name: 'DLM · ORN DLM ekle' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(p.getByRole('checkbox', { name: 'KLV · ORN KLV ekle' }));
    fireEvent.click(p.getByRole('button', { name: '2 operasyonu ekle' }));
    expect(ekle.mock.calls[0]?.[0].map((o) => o.operasyonTipi.kod)).toEqual(['DLM', 'KLV']);
  });

  it('kural hiç yoksa "Henüz kural yok" ve sayfaya bağlantı, Ekle pasif; uyan yoksa boş iletisi', async () => {
    ac({ sekil: 'tamam', kuralSayisi: 0, degerlendirilmeyen: 0, bakilmayanlar: [], oneriler: [] });
    const p = within(await pencere());
    expect(await p.findByText(/Henüz operasyon kuralı yok/)).toBeTruthy();
    expect(p.getByRole('link', { name: 'Operasyon kurallarına git' }).getAttribute('href')).toBe('/proses/operasyon-kurallari');
    expect((p.getByRole('button', { name: 'Seçilenleri ekle' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    ac({ sekil: 'tamam', kuralSayisi: 3, degerlendirilmeyen: 0, bakilmayanlar: [], oneriler: [] });
    expect(await within(await pencere()).findByText('Bu parçaya uyan kural yok.')).toBeTruthy();
  });

  it('şekil verisi yoksa nedenle uyarı ve değerlendirilmeyen kural sayısı; kartsız parçada malzemeNo gitmez', async () => {
    const { adresler } = ac({ sekil: 'kartsiz', kuralSayisi: 3, degerlendirilmeyen: 2, bakilmayanlar: [{ neden: 'sekil', sayi: 2 }], oneriler: [oneri(4, 'ISL', 31, 'Şartname notunda "ısıl işlem"')] },
      [], { ...GIRDI, malzemeNo: null, sartnameNotu: '', sertifikalar: [] });
    const p = within(await pencere());
    expect(await p.findByText('Parça kartı seçilmedi: 2 şekil kuralı değerlendirilmedi. Yalnız metin ve sertifika kuralları bakıldı.')).toBeTruthy();
    expect(adresler).toEqual(['/proses/operasyon-onerileri']);
    cleanup();
    ac({ sekil: 'ozellik-yok', kuralSayisi: 3, degerlendirilmeyen: 1, bakilmayanlar: [{ neden: 'sekil', sayi: 1 }], oneriler: [] });
    expect(await within(await pencere()).findByText(/^Modelin şekilleri tanınamadı: 1 şekil kuralı/)).toBeTruthy();
  });

  it('4408: model okundu ama bir kısım kurala bakılamadıysa her neden sayısıyla ayrı yazılır; tanınmayan şekiller altta durur', async () => {
    ac({
      ...TAM, kuralSayisi: 7, degerlendirilmeyen: 4, bakilmayanlar: [{ neden: 'yeniden-okunuyor', sayi: 2 }, { neden: 'iges', sayi: 1 }, { neden: 'duz-yuz-yok', sayi: 1 }],
    });
    const p = within(await pencere());
    expect(await p.findByText('Model cep ve kanal için yeniden okunuyor: 2 kurala bakılamadı. Eski modeller sırayla okunur, birkaç saat sürebilir; daha sonra yeniden açın.')).toBeTruthy();
    expect(p.getByText('IGES dosyasında serbest yüzey payı bilinmez: 1 kurala bakılamadı.')).toBeTruthy();
    expect(p.getByText('Modelde düz yüz tanınmadı; cep ve kanal aranamadı: 1 kurala bakılamadı.')).toBeTruthy();
    expect(p.getByText(/tabanı pahlı cep, T kanal, diş, tolerans ve yüzey pürüzlülüğü tanınmaz/)).toBeTruthy();
    cleanup();
    ac({ ...TAM, degerlendirilmeyen: 2, bakilmayanlar: [{ neden: 'okunamadi', sayi: 1 }, { neden: 'olcu', sayi: 1 }] });
    const q = within(await pencere());
    expect(await q.findByText('Bu modelde cep ve kanal okunamadı: 1 kurala bakılamadı.')).toBeTruthy();
    expect(q.getByText('Cebin ölçüsü okunamadı: 1 kurala bakılamadı.')).toBeTruthy();
    cleanup();
    ac(TAM);
    await within(await pencere()).findByText('Parça tipi dönel');
    expect(screen.queryByText(/bakılamadı/)).toBeNull();
  });

  it('Risk k3: 59 operasyonlu ön rotada 3 öneriden 1 sığar; pencere sığmayanı söyler, düğme sığanı sayar', async () => {
    const dolu = Array.from({ length: 59 }, (_, i) => satir((i + 1) * 10, '99'));
    const { ekle } = ac(TAM, dolu);
    const p = within(await pencere());
    await p.findByText('Parça tipi dönel');
    expect(p.getByText(/^2 öneri sığmadı: ön rota en çok 60 operasyon/)).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: '1 operasyonu ekle' }));
    expect(ekle).toHaveBeenCalledTimes(1);
  });
});
