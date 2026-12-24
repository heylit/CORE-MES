import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ImzaHucresi, ImzaIsi, ImzaRevizyonu, ImzaYetkileriCevabi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ImzaYetkileri } from './ImzaYetkileri.tsx';
import { formaCevir, govdeyeCevir, isYazimi } from './is-formu.ts';

// İşler ve tutarlar uydurmadır.
const h = (rol: ImzaHucresi['rol'], ek: Partial<ImzaHucresi> = {}): ImzaHucresi => ({
  rol, eylem: 'onaylar', ustSinir: null, vekil: null, vekilSiniri: null, metin: null, altMetin: null, birlikte: false, ...ek,
});
const is = (id: number, ad: string, hucreler: ImzaHucresi[], ek: Partial<ImzaIsi> = {}): ImzaIsi => ({
  id, bolum: 'ORN Bölüm A', ad, aciklama: null, gorus: null, aramaSozcukleri: null, olcu: 'tl', tur: 'standart', ciftImzaEsigi: null, oncekiIsId: null, hucreler, ...ek,
});
const TUTARLI = is(11, 'ORN tutarlı iş', [
  h('birim-sefi', { eylem: 'hazirlar' }), h('birim-muduru', { ustSinir: '3000.50', vekil: 'birim-sefi', vekilSiniri: '1000.00' }), h('genel-mudur', { vekil: 'yok' }),
], { ciftImzaEsigi: '6000.00', gorus: 'ORN Danışman', oncekiIsId: 1 });
const EKSIK = is(12, 'ORN limitsiz iş', [h('birim-muduru', { vekil: 'diger-mudur' }), h('genel-mudur', { vekil: 'yok' })], { oncekiIsId: 2 });
const SIRKULER = is(13, 'ORN sirküler işi', [h('genel-mudur', { eylem: 'metin', metin: 'ORN tek başına', altMetin: 'ORN noter', birlikte: true })], { olcu: 'yok', tur: 'metin', oncekiIsId: 3 });
const KISIYE_GORE = is(14, 'ORN kişiye göre', [h('birim-muduru', { altMetin: 'ORN çalışan', vekil: 'diger-mudur' })], { olcu: 'yok', tur: 'kisiye-gore', oncekiIsId: 4 });
const BANKA = is(15, 'ORN banka işi', [h('finans-muduru', { eylem: 'birinci-imza', vekil: 'muhasebe-muduru' }), h('genel-mudur', { vekil: 'yok' })], { tur: 'cift-sabit', oncekiIsId: 5 });
const taslakKur = (isler: ImzaIsi[], ek: Partial<ImzaRevizyonu> = {}): ImzaRevizyonu => ({
  id: 7, no: 4, belgeNo: null, belgeAdi: null, belgeSahibi: null, durum: 'taslak', kurulKararNo: null, yururluk: null, degisiklikNotu: null, yayimZamani: null, surum: 5, kurallar: ['ORN kural bir'], isler, ...ek,
});

type Yazma = { yol: string; govde: Record<string, unknown> };
// Taslağın sürümünü sunucu gibi ilerletir; `red` verilen yazma 409 döner ve taslak o sırada başkasınca değişmiş olur.
function kur(taslak: ImzaRevizyonu | null, { yol = '/?revizyon=taslak', duzenler = true, red }: { yol?: string; duzenler?: boolean; red?: (y: Yazma) => boolean } = {}) {
  const yazmalar: Yazma[] = [];
  let simdi = taslak;
  let sonrakiId = 90;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const cevap = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
    if (secenek?.method !== 'POST') {
      const govde: ImzaYetkileriCevabi = { yururlukte: null, ...(duzenler ? { duzenleme: { taslak: simdi, bekleyen: null } } : {}) };
      return adres === '/api/imza-yetkileri' ? cevap(200, govde) : cevap(200, { revizyonlar: [] });
    }
    const y: Yazma = { yol: adres.replace('/api/imza-yetkileri', ''), govde: secenek.body ? JSON.parse(String(secenek.body)) as Record<string, unknown> : {} };
    yazmalar.push(y);
    if (y.yol === '/taslak') simdi = taslakKur([EKSIK]);
    if (simdi === null) return cevap(404, { kod: 'YOK', mesaj: 'yok' });
    simdi = { ...simdi, surum: simdi.surum + 1 };
    if (red?.(y)) return cevap(409, { kod: 'CAKISMA', mesaj: 'ORN başkası değiştirdi' });
    if (y.yol.endsWith('/sil')) simdi = { ...simdi, isler: simdi.isler.filter((i) => !y.yol.includes(`/${String(i.id)}/`)) };
    if (y.yol === '/taslak/isler') { sonrakiId += 1; simdi = { ...simdi, isler: [...simdi.isler, { ...(y.govde.is as ImzaIsi), id: sonrakiId, oncekiIsId: null }] }; }
    if (y.yol.endsWith('/yayimla') || y.yol.endsWith('/birak')) simdi = null;
    return cevap(200, { taslakId: 7, surum: simdi?.surum ?? 0, isId: sonrakiId, birakildi: true });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter initialEntries={[yol]}><ImzaYetkileri /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  return yazmalar;
}
const dugme = (ad: string) => screen.getByRole<HTMLButtonElement>('button', { name: ad });
const alan = (ad: string | RegExp) => screen.getByLabelText<HTMLInputElement>(ad);
const yazAlan = (ad: string | RegExp, deger: string) => { fireEvent.change(alan(ad), { target: { value: deger } }); };
const isAc = async (ad: string) => { fireEvent.click(await screen.findByText(ad)); await screen.findByRole('dialog', { name: 'İşi düzenle' }); };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('İş formu (4674 D3)', () => {
  it('işi forma çevirip geri çevirmek hiçbir türde hiçbir alanı değiştirmez', () => {
    for (const i of [TUTARLI, EKSIK, SIRKULER, KISIYE_GORE, BANKA]) expect(govdeyeCevir(formaCevir(i)), i.ad).toEqual({ is: isYazimi(i), okunmayan: new Set() });
  });

  it('T16: okunamayan tutar limitsiz sayılmaz; hangi alan olduğu döner', () => {
    const f = formaCevir(TUTARLI);
    const c = govdeyeCevir({ ...f, esik: 'çok', hucreler: { ...f.hucreler, 'birim-muduru': { ...f.hucreler['birim-muduru'], sinir: 'on iki', vekilSiniri: '-5' } } });
    expect([...c.okunmayan].sort()).toEqual(['birim-muduru.sinir', 'birim-muduru.vekilSiniri', 'esik']);
  });
});

describe('Taslak ekranı (4674 D3)', () => {
  it('T8: hiç revizyon yokken düzenleyen taslak oluşturur ve taslağa geçer; düzenlemeyen düğmeyi görmez', async () => {
    const yazmalar = kur(null, { yol: '/' });
    fireEvent.click(await screen.findByRole('button', { name: 'Taslak oluştur' }));
    expect(await screen.findByRole('button', { name: 'İş ekle' })).toBeTruthy();
    expect(yazmalar.map((y) => y.yol)).toEqual(['/taslak']);
    cleanup();
    kur(null, { yol: '/?revizyon=taslak', duzenler: false });
    expect(await screen.findByText('Yürürlükte imza yetkileri yok')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('limiti eksik iş sayılır ve süzülür; eksik iş varken yayımlanamaz', async () => {
    kur(taslakKur([TUTARLI, EKSIK, SIRKULER]));
    fireEvent.click(await screen.findByRole('button', { name: 'Eksik (1)' }));
    expect(screen.getByText('ORN limitsiz iş')).toBeTruthy();
    expect(screen.queryByText('ORN tutarlı iş')).toBeNull();
    fireEvent.click(dugme('İncele ve yayımla'));
    expect(screen.getByText('1 iş tamamlanmadı')).toBeTruthy();
    expect(dugme('Revizyon 4 olarak yayımla').disabled).toBe(true);
  });

  it('T22: yanlış limit yazılırken neden kaydetme düğmesinin yanında çıkar ve kayıt kapanır; düzelince açılır ve tutar kuruşuyla gider', async () => {
    const yazmalar = kur(taslakKur([TUTARLI]));
    await isAc('ORN tutarlı iş');
    yazAlan('Genel Müdür limiti', '2 bin');
    expect(within(screen.getByRole('dialog')).getByRole('status').textContent).toBe("Genel Müdür limiti Birim Müdürü limitinden (3.000,50 TL) büyük olmalı. (1 eksik daha var)");
    expect(dugme('Taslağa kaydet').disabled).toBe(true);
    yazAlan('Genel Müdür limiti', '');
    yazAlan('Birim Müdürü limiti', 'dört bin');
    expect(screen.getAllByText('Anlaşılmadı. Örnek: 750 bin, 1,5 milyon ya da 750.000').length).toBe(2);
    expect(dugme('Taslağa kaydet').disabled).toBe(true);
    yazAlan('Birim Müdürü limiti', '4 bin');
    fireEvent.click(dugme('Taslağa kaydet'));
    await screen.findByText('Taslağa kaydedildi.');
    expect(yazmalar).toEqual([{ yol: '/taslak/isler/11/guncelle', govde: { taslakId: 7, surum: 5, is: { ...isYazimi(TUTARLI), hucreler: TUTARLI.hucreler.map((x) => (x.rol === 'birim-muduru' ? { ...x, ustSinir: '4000.00' } : x)) } } }]);
  });

  it('ölçü değişince eski birimdeki limitler ve eşik taşınmaz', async () => {
    kur(taslakKur([TUTARLI]));
    await isAc('ORN tutarlı iş');
    yazAlan('Limit neye göre?', 'yuzde');
    expect([alan('Birim Müdürü limiti').value, alan('Birim Müdürü vekilinin limiti').value, alan('Çift imza hangi oranın üstünde?').value]).toEqual(['', '', '']);
  });

  it('T21: pencere açıkken taslak başkasınca değişirse kayıt reddedilir, ikinci basış da üstüne yazmaz', async () => {
    const yazmalar = kur(taslakKur([TUTARLI]), { red: () => true });
    await isAc('ORN tutarlı iş');
    yazAlan(/^İş\s*\*/, 'ORN yeni ad');
    fireEvent.click(dugme('Taslağa kaydet'));
    expect(await screen.findByText('ORN başkası değiştirdi')).toBeTruthy();
    await waitFor(() => { expect(dugme('Taslağa kaydet').disabled).toBe(false); });
    fireEvent.click(dugme('Taslağa kaydet'));
    await waitFor(() => { expect(yazmalar.length).toBe(2); });
    expect(yazmalar.map((y) => y.govde.surum)).toEqual([5, 5]);
  });

  it('geri al: eklenen iş çıkar, çıkarılan iş eski haliyle ve eski kaynağıyla döner, önceki adım dönen işin yeni kimliğine gider', async () => {
    const yazmalar = kur(taslakKur([TUTARLI, SIRKULER]));
    await isAc('ORN tutarlı iş');
    expect(dugme('Geri al').disabled).toBe(true);
    yazAlan('Açıklama', 'ORN açıklama');
    fireEvent.click(dugme('Taslağa kaydet'));
    await screen.findByText('Taslağa kaydedildi.');
    await isAc('ORN tutarlı iş');
    fireEvent.click(dugme('İşi çıkar'));
    fireEvent.click(dugme('Çıkar'));
    await waitFor(() => { expect(screen.queryByText('ORN tutarlı iş')).toBeNull(); });
    const geriAl = async (kac: number) => { fireEvent.click(dugme('Geri al')); await waitFor(() => { expect(yazmalar.length).toBe(kac); }); };
    await waitFor(() => { expect(dugme('Geri al').disabled).toBe(false); });
    await geriAl(3);
    await screen.findByText('ORN tutarlı iş');
    await waitFor(() => { expect(dugme('Geri al').disabled).toBe(false); });
    await geriAl(4);
    await waitFor(() => { expect(dugme('Geri al').disabled).toBe(true); });
    expect(yazmalar.slice(1)).toEqual([
      { yol: '/taslak/isler/11/sil', govde: { taslakId: 7, surum: 6 } },
      { yol: '/taslak/isler', govde: { taslakId: 7, surum: 7, is: isYazimi(TUTARLI), oncekiIsId: 1 } },
      { yol: '/taslak/isler/91/guncelle', govde: { taslakId: 7, surum: 8, is: isYazimi(TUTARLI) } },
    ]);
  });

  it('T26: yayımlama penceresi eklenen, değişen ve çıkarılan işi ayrı yazar; karar no tarih ister, değişiklik notu zorunludur', async () => {
    const yazmalar = kur(taslakKur([TUTARLI], { kurallar: [] }));
    fireEvent.click(await screen.findByRole('button', { name: 'İncele ve yayımla' }));
    expect(screen.getByText('Yeni iş eklendi')).toBeTruthy();
    yazAlan('Yönetim Kurulu karar no', 'ORN-KRR-1');
    fireEvent.click(dugme('Revizyon 4 olarak yayımla'));
    expect(await screen.findByText('Karar no varsa yürürlük tarihi de yazılmalı.')).toBeTruthy();
    expect(screen.getByText('Ne değiştiğini bir cümleyle yazın.')).toBeTruthy();
    expect(yazmalar).toEqual([]);
    yazAlan('Yürürlük tarihi', '2026-03-01');
    yazAlan(/^Ne değişti\?/, 'ORN not');
    fireEvent.click(dugme('Revizyon 4 olarak yayımla'));
    expect(await screen.findByText('Revizyon 4 yayımlandı.')).toBeTruthy();
    expect(yazmalar).toEqual([{ yol: '/taslak/yayimla', govde: { taslakId: 7, surum: 5, kurulKararNo: 'ORN-KRR-1', yururluk: '2026-03-01', degisiklikNotu: 'ORN not' } }]);
  });

  it('T24: taslak bırakma önce sorar, ne silineceğini söyler', async () => {
    const yazmalar = kur(taslakKur([TUTARLI], { kurallar: [] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Taslağı bırak' }));
    expect(screen.getByText('1 değişiklik silinir. Yayımlanmış revizyon yok; sayfa boş kalır.')).toBeTruthy();
    expect(yazmalar).toEqual([]);
    fireEvent.click(dugme('Bırak ve sil'));
    expect(await screen.findByText('Yürürlükte imza yetkileri yok')).toBeTruthy();
    expect(yazmalar).toEqual([{ yol: '/taslak/birak', govde: { taslakId: 7, surum: 5 } }]);
  });

  it('kural metni boşaltılınca çıkar, belge bilgisi boşsa null gider', async () => {
    const yazmalar = kur(taslakKur([TUTARLI], { kurallar: ['ORN bir', 'ORN iki'] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Belge ve kurallar' }));
    yazAlan('Kural 1', '  ');
    yazAlan('Belge no', 'ORN-BLG-2');
    fireEvent.click(dugme('Taslağa kaydet'));
    await screen.findByText('Taslağa kaydedildi.');
    expect(yazmalar).toEqual([{ yol: '/taslak/belge', govde: { taslakId: 7, surum: 5, belgeNo: 'ORN-BLG-2', belgeAdi: null, belgeSahibi: null, kurallar: ['ORN iki'] } }]);
  });
});

describe('taslağa götüren düğme (4974)', () => {
  it('eksik iş varsa sayıyı söyler, yoksa "Taslağı aç" der', async () => {
    kur(taslakKur([EKSIK, TUTARLI]), { yol: '/' });
    fireEvent.click(await screen.findByRole('button', { name: 'Taslakta 1 iş eksik, tamamla' }));
    expect(await screen.findByText('ORN limitsiz iş')).toBeTruthy();
    cleanup();
    kur(taslakKur([TUTARLI]), { yol: '/' });
    expect(await screen.findByRole('button', { name: 'Taslağı aç' })).toBeTruthy();
  });
});
