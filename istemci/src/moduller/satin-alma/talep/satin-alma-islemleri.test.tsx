import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { AcilisCevabi, Talebim, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, UNDO, flushUndo, undoLast } from '../merkez/store.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TaleplerSayfasi } from '../SatinAlma.tsx';
import { anahtarlar } from './ortak.ts';

// 4681: satın almanın ayrı talep sayfası yoktur; işlemleri (düzenle, iptal, geri al, sil, ayır, onay formu), önceki alımlar ve öğrenilenler
// herkesin gördüğü talep sayfasındadır. Merkez gerçektir (gömülü); sunucu sahtedir, veriler uydurmadır (ORN-).
const OKUYAN = ['sayfa.satin-alma', 'satin-alma.talep-ac', 'satin-alma.oku', 'satin-alma.fiyat-oku'];
const YAZAN = [...OKUYAN, 'satin-alma.yaz'];
const TALEP_ACAN = ['satin-alma.talep-ac', 'sayfa.taleplerim'];
const kimlik = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const K1 = kimlik(901), Q1 = kimlik(801);

const DURUM = { taslak: 'taslak', iptal: 'iptal', siparis_verildi: 'siparis_verildi', teklif_isteniyor: 'teklif_isteniyor', onayda: 'onayda', teslim_alindi: 'teslim_alindi' } as const;
type Hal = keyof typeof DURUM;
const kayit = (n: number, durum: Hal, ek: Partial<Talep> = {}): Talep => ({
  id: kimlik(n), no: `ORN-ST-${String(n)}`, baslik: `ORN talep ${String(n)}`, birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN Kişi', teslimYontemi: null, uretimEmriId: null,
  uretimEmriNo: null, acanKisiId: 5, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum, iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: K1, katalogId: null, ad: 'ORN kalem', ozellik: '', miktar: '3', birim: 'adet', kategori: '' }],
  teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z', ...ek,
});
const satir = (t: Talep, ek: Partial<Talebim> = {}): Talebim => ({
  id: t.id, no: t.no, baslik: t.baslik, durum: t.durum, ihtiyacTarihi: null, olusturma: t.olusturma, uretimEmriNo: null, kaynak: 'elle', benim: false, talepEdenAdi: 'ORN Kişi',
  kalemler: [{ id: K1, ad: 'ORN kalem', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
} as Talebim);
const VERILMIS: Partial<Talep> = {
  teklifler: [{ id: Q1, firmaId: 41, firmaAdi: 'ORN Tedarik', tarih: '2026-10-13', gecerlilik: null, paraBirimi: 'TRY', fiyatlar: [{ kalemId: K1, birimFiyat: '10' }] } as never],
  karar: { mod: 'tek', teklifId: Q1, bolunme: [], gerekce: '', kararVerenKisiId: 7, kararVerenAdi: 'ORN Alıcı', kararTarihi: '2026-10-14', ogrenilenler: 'ORN eski not', sabitKurlar: [], siparisler: [], kurKilidi: null } as never,
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
interface Cagri { yol: string; yontem: string; govde: unknown }
let kayitlar: Talep[] = [];
let satirlar: Talebim[] = [];
let sorgular: QueryClient;
function sunucu(): Cagri[] {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = String(adres).replace('/api', '');
    const yontem = istek?.method ?? 'GET';
    const govde = istek?.body ? JSON.parse(String(istek.body)) as Partial<Talep> : null;
    cagrilar.push({ yol, yontem, govde });
    if (yol === '/satin-alma-acilis') {
      return json(200, { kullanici: { id: 7, ad: 'ORN Alıcı' }, talepler: kayitlar, tedarikciler: [], katalog: [], firmaKartlari: [], ayarlar: {
        sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
        kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1 } } as AcilisCevabi);
    }
    if (yol.startsWith('/satin-alma-taleplerim?')) return json(200, { talepler: satirlar, toplam: satirlar.length });
    if (yol.endsWith('/surec')) return json(200, { talepId: satirlar[0]!.id, satinAlmaGorur: true, fiyatGorur: true, teklifler: null, siparisler: [], gecmis: [] });
    if (yol.includes('/cizimler')) return json(200, { cizimler: [], kaldirilanlar: [] });
    if (yol.endsWith('/incele')) return json(200, { islendi: false });
    const yaz = /^\/satin-alma-talepleri\/([0-9a-f-]+)/.exec(yol);
    if (yaz && yontem !== 'GET') {
      const id = yaz[1]!;
      if (yontem === 'DELETE' || yol.endsWith('/sil')) { kayitlar = kayitlar.filter((x) => x.id !== id); satirlar = satirlar.filter((x) => x.id !== id); return json(200, {}); }
      kayitlar = kayitlar.map((x) => (x.id === id ? { ...x, ...govde, surum: x.surum + 1 } : x));
      satirlar = satirlar.map((x) => (x.id === id && govde?.durum ? { ...x, durum: govde.durum } : x));
      return json(200, kayitlar.find((x) => x.id === id));
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}
const Konum = () => { const k = useLocation(); return <output aria-label="Konum">{k.pathname + k.search}</output>; };
async function ac(t: Talep, islemler: readonly string[], ek: Partial<Talebim> = {}) {
  kayitlar = [t]; satirlar = [satir(t, ek)];
  const cagrilar = sunucu();
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 7, ad: 'ORN Alıcı', islemler });
  sorgular = q;
  render(<MemoryRouter initialEntries={[`/satin-alma/talepler?talep=${t.id}`]}><QueryClientProvider client={q}><BildirimSaglayici><Konum /><TaleplerSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  await screen.findByText(`${t.no} · ${t.baslik}`);
  return cagrilar;
}
const menuAc = async (t: Talep) => {
  fireEvent.click(await screen.findByRole('button', { name: `${t.no} · ${t.baslik}: diğer işlemler` }));
  await screen.findAllByRole('menuitem');
  return screen.getAllByRole('menuitem').map((x) => x.textContent?.trim());
};
const pencere = () => document.querySelector<HTMLElement>('#modal-root')!;

afterEach(() => { cleanup(); if (UNDO.pending) { clearTimeout(UNDO.pending.timer); UNDO.pending = null; } vi.unstubAllGlobals(); S.requests = {}; });

describe('4681 talep sayfasında satın alma işlemleri', () => {
  it('yazan taslakta düzenler, iptal eder, siler; tehlikeli işlemler en sonda. Kendi talebinde ikinci düzenleme yok', async () => {
    const t = kayit(1, 'taslak');
    await ac(t, YAZAN);
    expect(await menuAc(t)).toEqual(['Talebi düzenle', 'Talebi iptal et', 'Talebi sil']);
    cleanup();
    await ac(t, YAZAN, { benim: true, duzenlenebilir: true, surum: 1 });
    expect(await menuAc(t)).toEqual(['Talebi iptal et', 'Talebi sil']);
    expect(screen.getByRole('button', { name: 'Düzenle' })).toBeTruthy();
  });

  it('teklif aşamasında silinmez; yalnız okuyan işlem görmez; talep eden için merkez verisi hiç istenmez', async () => {
    const t = kayit(2, 'teklif_isteniyor');
    await ac(t, YAZAN);
    expect(await menuAc(t)).toEqual(['Talebi düzenle', 'Talebi iptal et']);
    cleanup();
    await ac(t, OKUYAN);
    await waitFor(() => expect(S.requests[t.id]).toBeTruthy());
    expect(screen.getByRole('tab', { name: /Önceki alımlar/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /diğer işlemler/ })).toBeNull();
    cleanup();
    const cagrilar = await ac(t, TALEP_ACAN);
    expect(screen.queryByRole('tab', { name: /Önceki alımlar/ })).toBeNull();
    expect(cagrilar.some((c) => c.yol === '/satin-alma-acilis')).toBe(false);
  });

  it('teslim alınmış talep iptal edilmez; sipariş verilmişte iptal durur', async () => {
    const verilen = kayit(13, 'siparis_verildi', VERILMIS);
    await ac(verilen, YAZAN);
    expect(await menuAc(verilen)).toEqual(['Talebi düzenle', 'Onay formunu göster', 'Talebi iptal et']);
    cleanup();
    const biten = kayit(14, 'teslim_alindi', VERILMIS);
    await ac(biten, YAZAN);
    expect(await menuAc(biten)).toEqual(['Talebi düzenle', 'Onay formunu göster']);
  });

  it('talep sayfanın kendi formuyla değişince merkezin kaydı yeniden okunur; sonraki işlem yeni sürümle yazılır', async () => {
    const t = kayit(15, 'taslak');
    const cagrilar = await ac(t, YAZAN);
    await waitFor(() => expect(S.requests[t.id]).toBeTruthy());
    // Açılıştaki okumalar bitsin: kaydı yenileyen onlar değil, değişen talep olmalı.
    await waitFor(() => expect(cagrilar.some((c) => c.yol.startsWith('/satin-alma-onayli-liste'))).toBe(true));
    kayitlar = [{ ...t, baslik: 'ORN yeni başlık', surum: 2 }]; satirlar = [satir(kayitlar[0]!)];
    await sorgular.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi });
    await screen.findByText(`${t.no} · ORN yeni başlık`);
    await waitFor(() => expect(S.requests[t.id]!.title).toBe('ORN yeni başlık'));
    await menuAc(kayitlar[0]!);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Talebi iptal et' }));
    fireEvent.change(pencere().querySelector('#cx-reason')!, { target: { value: 'ORN neden' } });
    fireEvent.click(within(pencere()).getByRole('button', { name: 'İptal et' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yontem !== 'GET' && !c.yol.endsWith('/incele'))?.govde).toMatchObject({ durum: 'iptal', surum: 2 }));
  });

  it('kararı olup siparişi verilmemiş talepte öğrenilenler alanı yok; riskli olmayan iptalde İptali geri al menüde yinelenmez', async () => {
    const kararli = kayit(16, 'onayda', VERILMIS);
    await ac(kararli, YAZAN);
    fireEvent.click(await screen.findByRole('tab', { name: /Önceki alımlar/ }));
    await screen.findByRole('table', { name: `${kararli.no} kalemlerinin önceki alımları` });
    expect(screen.queryByLabelText('Bu alımdan öğrenilenler')).toBeNull();
    cleanup();
    const iptal = kayit(17, 'iptal', { iptalNedeni: 'ORN neden' });
    await ac(iptal, YAZAN);
    await screen.findByRole('button', { name: 'İptali geri al' });
    expect(await menuAc(iptal)).toEqual(['Talebi düzenle']);
  });

  it('iptal bu sayfada verilir: pencere burada açılır, nedenle yazılır, sayfa yeni durumla tazelenir', async () => {
    const t = kayit(3, 'taslak');
    const cagrilar = await ac(t, YAZAN);
    await menuAc(t);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Talebi iptal et' }));
    fireEvent.change(pencere().querySelector('#cx-reason')!, { target: { value: 'ORN stoktan karşılandı' } });
    fireEvent.click(within(pencere()).getByRole('button', { name: 'İptal et' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yontem !== 'GET' && !c.yol.endsWith('/incele'))?.govde).toMatchObject({ durum: 'iptal', iptalNedeni: 'ORN stoktan karşılandı' }));
    expect(await screen.findByText(/Neden: ORN stoktan karşılandı/)).toBeTruthy();
    // Adım şeridi sunucudan okunan durumla kalkar.
    await waitFor(() => expect(screen.queryByRole('list', { name: `${t.no} adımları` })).toBeNull());
    expect(screen.getByRole('status', { name: 'Konum' }).textContent).toBe('/satin-alma/talepler');
  });

  it('iptal talepte İptali geri al öne çıkar; gruptaki öteki talep sipariş edildiyse uyarıyla menüye iner', async () => {
    const t = kayit(4, 'iptal', { iptalNedeni: 'ORN neden' });
    await ac(t, YAZAN);
    fireEvent.click(await screen.findByRole('button', { name: 'İptali geri al' }));
    expect(pencere().querySelector('#ucx-reason')).not.toBeNull();
    cleanup();
    const riskli = kayit(5, 'iptal', { guncellemeGrubu: [{ id: kimlik(5), no: 'ORN-ST-5', durum: 'iptal', kok: true }, { id: kimlik(6), no: 'ORN-ST-6', durum: 'siparis_verildi', kok: false }] });
    await ac(riskli, YAZAN);
    expect(await screen.findByText(/ikinci alım olabilir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'İptali geri al' })).toBeNull();
    expect(await menuAc(riskli)).toEqual(['Talebi düzenle', 'İptali geri al']);
  });

  it('silinen talep listeden hemen kalkar, geri alınınca döner; süre dolunca silinir', async () => {
    const t = kayit(7, 'taslak');
    const cagrilar = await ac(t, YAZAN);
    const sil = async () => {
      await menuAc(t);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Talebi sil' }));
      fireEvent.click(pencere().querySelector<HTMLElement>('.btn.bad')!);
      await screen.findByRole('button', { name: 'Yeni talep' }).catch(() => null);
      await waitFor(() => expect(screen.queryByText(t.no)).toBeNull());
    };
    const yazmalar = () => cagrilar.filter((c) => c.yontem !== 'GET' && !c.yol.endsWith('/incele'));
    await sil();
    expect(yazmalar()).toEqual([]);
    undoLast();
    fireEvent.click(await screen.findByText(t.no));
    await screen.findByText(`${t.no} · ${t.baslik}`);
    await sil();
    flushUndo();
    await waitFor(() => expect(yazmalar()).toHaveLength(1));
    await waitFor(() => expect(satirlar).toEqual([]));
    expect(screen.queryByText(t.no)).toBeNull();
  });

  it('başkasının talebinde kalem notu, işlenen malzeme ve talep notu merkezin kaydından görünür; talep eden görmez', async () => {
    const t = kayit(8, 'teklif_isteniyor', {
      notlar: 'ORN talep notu', kalemler: [{ id: K1, katalogId: null, ad: 'ORN kalem', ozellik: 'ORN kalem notu', miktar: '3', birim: 'adet', kategori: '' }],
      kalemBaglari: [{ kalemId: K1, uygulanan: { no: 9, kod: 'ORN-9', ad: 'ORN flanş' }, fason: { emirNo: 'ORN-UE-1', opNo: 30, adim: 'Kaplama', firmaAdi: null } }] as never,
    });
    await ac(t, OKUYAN);
    for (const m of ['ORN talep notu', 'ORN kalem notu', 'ORN flanş', 'ORN-UE-1 · Op 30 · Kaplama']) expect(await screen.findByText(m)).toBeTruthy();
    // 5123: üst bilgide de tek adla yazar.
    expect(screen.getByText('ORN flanş · ORN-9').closest('.tc-bilgi-satir')?.textContent).toBe('Uygulanacak malzemeORN flanş · ORN-9');
    cleanup();
    await ac(t, TALEP_ACAN);
    for (const m of ['ORN talep notu', 'ORN kalem notu', 'ORN flanş', 'Uygulanacak malzeme', 'Belirtilmedi']) expect(screen.queryByText(m)).toBeNull();
  });

  it('5123: malzemesi seçilmemiş hizmet kaleminde satın alma "Belirtilmedi" görür; bağı göremeyen talep açana yazılmaz', async () => {
    const t = kayit(11, 'teklif_isteniyor', {
      kalemler: [{ id: K1, katalogId: null, ad: 'ORN kalem', ozellik: '', miktar: '3', birim: 'adet', kategori: '' }],
      kalemBaglari: [{ kalemId: K1, uygulanan: null, fason: { emirNo: 'ORN-UE-1', opNo: 30, adim: 'Kaplama', firmaAdi: null } }] as never,
    });
    await ac(t, OKUYAN);
    expect(await screen.findByText('Belirtilmedi')).toBeTruthy();
    cleanup();
    await ac(t, TALEP_ACAN);
    expect(screen.queryByText('Belirtilmedi')).toBeNull();
  });

  it('sipariş verilmiş talepte Siparişi aç başlıkta; öğrenilenleri yazan kaydeder, okuyan yalnız görür; açık talepte alan yok', async () => {
    const t = kayit(9, 'siparis_verildi', VERILMIS);
    const cagrilar = await ac(t, YAZAN, { siparisler: [{ no: 'ORN-SP-1', teslimDurumu: 'bekleniyor' }] });
    expect(await screen.findByRole('button', { name: 'Siparişi aç' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Önceki alımlar/ }));
    const alan = await screen.findByLabelText('Bu alımdan öğrenilenler') as HTMLTextAreaElement;
    expect(alan.value).toBe('ORN eski not');
    expect((screen.getByRole('button', { name: 'Öğrenilenleri kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(alan, { target: { value: 'ORN yeni not' } });
    fireEvent.click(screen.getByRole('button', { name: 'Öğrenilenleri kaydet' }));
    await waitFor(() => expect(JSON.stringify(cagrilar.filter((c) => c.yontem !== 'GET').map((c) => c.govde))).toContain('ORN yeni not'));
    cleanup();
    await ac(t, OKUYAN, { siparisler: [{ no: 'ORN-SP-1', teslimDurumu: 'bekleniyor' }] });
    fireEvent.click(screen.getByRole('tab', { name: /Önceki alımlar/ }));
    expect(await screen.findByText('ORN eski not')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Öğrenilenleri kaydet' })).toBeNull();
    cleanup();
    await ac(kayit(10, 'taslak'), YAZAN);
    fireEvent.click(screen.getByRole('tab', { name: /Önceki alımlar/ }));
    await screen.findByRole('table', { name: 'ORN-ST-10 kalemlerinin önceki alımları' });
    expect(screen.queryByLabelText('Bu alımdan öğrenilenler')).toBeNull();
  });

  it('fiyat görmeyen satın alma okuyucusunda önceki alımların fiyat sütunları yok', async () => {
    const t = kayit(11, 'taslak');
    const basliklar = async (islemler: readonly string[]) => {
      await ac(t, islemler);
      fireEvent.click(screen.getByRole('tab', { name: /Önceki alımlar/ }));
      const tablo = await screen.findByRole('table', { name: `${t.no} kalemlerinin önceki alımları` });
      const l = within(tablo).getAllByRole('columnheader').map((x) => x.textContent);
      cleanup();
      return l;
    };
    const FIYAT = ['Son alış (birim)', '12 ay ort. teklif', 'Tahmini tutar'];
    expect((await basliklar(OKUYAN)).filter((x) => FIYAT.includes(x ?? ''))).toEqual(FIYAT);
    expect((await basliklar(['sayfa.satin-alma', 'satin-alma.talep-ac', 'satin-alma.oku'])).filter((x) => FIYAT.includes(x ?? ''))).toEqual([]);
  });

  it('listede olmayan talebin bağlantısı sessiz kalmaz: liste açılır ve bulunamadığı söylenir', async () => {
    kayitlar = []; satirlar = [satir(kayit(12, 'taslak'))];
    sunucu();
    const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    q.setQueryData(['oturum'], { id: 7, ad: 'ORN Alıcı', islemler: YAZAN });
    render(<MemoryRouter initialEntries={[`/satin-alma/talepler?talep=${kimlik(999)}`]}><QueryClientProvider client={q}><BildirimSaglayici><TaleplerSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
    expect(await screen.findByText(/Talep listede bulunamadı/)).toBeTruthy();
    expect(await screen.findByText('ORN-ST-12')).toBeTruthy();
  });
});
