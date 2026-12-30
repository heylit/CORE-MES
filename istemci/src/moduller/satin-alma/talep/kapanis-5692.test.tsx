import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Talebim, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { kalemNerede, talepTermini, type Kalem } from './nerede.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';
import { kalemOzeti } from './TalepListesi.tsx';

// 5692: siparişinin kalanı kapatılan talep, talep edenin ekranlarında "Teslim alındı", "Geldi" ya da "Bekleniyor" yazmaz. Kişi fiyat görmez.
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
const kimlik = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const kalem = (ek: Partial<Kalem> = {}): Kalem => ({ id: kimlik(90), ad: 'ORN mil', miktar: '10', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, siparisTermini: '2026-12-01', ...ek });
const talep = (n: number, ek: Partial<Talebim>): Talebim => ({ id: kimlik(n), no: `ST-ORN-${String(n)}`, baslik: `ORN talep ${String(n)}`, durum: 'teslim_alindi', ihtiyacTarihi: '2026-11-20', olusturma: '2026-10-09T08:00:00Z',
  uretimEmriNo: null, kaynak: 'elle', kalemler: [kalem()], ...ek });
const GELMEDI = talep(1, { statu: 'gelmeden_kapatildi', kalemler: [kalem({ kapanis: 'gelmeden' })], siparisler: [{ no: 'SP-ORN-1', teslimDurumu: 'bekleniyor', kapanis: 'gelmeden' }] });
const KISMI = talep(2, { statu: 'kalani_kapatildi', kalemler: [kalem({ kapanis: 'kalani', gelenMiktar: '5' })], siparisler: [{ no: 'SP-ORN-2', teslimDurumu: 'kismi', kapanis: 'kalani' }],
  guncellemeGrubu: [{ id: kimlik(2), no: 'ST-ORN-2', durum: 'teslim_alindi', kok: true }, { id: kimlik(1), no: 'ST-ORN-1', durum: 'teslim_alindi', kok: false, kapanis: 'gelmeden' }] });
const GELDI = talep(3, { statu: 'karsilandi', kalemler: [kalem({ gelenMiktar: '10' })], siparisler: [{ no: 'SP-ORN-3', teslimDurumu: 'tamam' }] });
// İki siparişten biri kapatıldı, öteki açık: talep açık görünür.
const YARIM = talep(4, { durum: 'siparis_verildi', statu: 'sipariste', kalemler: [kalem({ kapanis: 'gelmeden', siparisTermini: '2026-12-30' }), kalem({ id: kimlik(91), ad: 'ORN pim' })],
  siparisler: [{ no: 'SP-ORN-4', teslimDurumu: 'bekleniyor', kapanis: 'gelmeden' }, { no: 'SP-ORN-5', teslimDurumu: 'bekleniyor' }] });
const satir = (kalemAdi: string, miktar: string, gelen: string | null, kapanis: 'gelmeden' | 'kalani' | null = null) => ({ kalem: kalemAdi, miktar, birim: 'adet', gelen, termin: null, kapanis });
const SUREC: Record<string, TalepSureci['siparisler']> = {
  [GELMEDI.id]: [{ no: 'SP-ORN-1', teslimDurumu: 'bekleniyor', kapanis: 'gelmeden', siparisTarihi: null, termin: '2026-12-01', tedarikci: null, tutar: null, paraBirimi: null, satirlar: [satir('ORN mil', '10', null, 'gelmeden')] }],
  [KISMI.id]: [{ no: 'SP-ORN-2', teslimDurumu: 'kismi', kapanis: 'kalani', siparisTarihi: null, termin: '2026-12-01', tedarikci: null, tutar: null, paraBirimi: null, satirlar: [satir('ORN mil', '10', '5', 'kalani'), satir('ORN pim', '2', '2'), satir('ORN conta', '3', null, 'gelmeden'), satir('ORN iade', '4', '0', 'kalani')] }],
  // Birleştirilmiş talep: sipariş eksik kapandı, bu kaynağın tek satırı tam geldi.
  [GELDI.id]: [{ no: 'SP-ORN-3', teslimDurumu: 'kismi', kapanis: 'kalani', siparisTarihi: null, termin: '2026-12-01', tedarikci: null, tutar: null, paraBirimi: null, satirlar: [satir('ORN mil', '10', '10')] }],
};
function sayfa() {
  const liste = [GELMEDI, KISMI, GELDI, YARIM];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol.startsWith('/satin-alma-taleplerim?')) return json({ talepler: liste, toplam: liste.length } satisfies TaleplerimCevabi);
    const s = /^\/satin-alma-taleplerim\/([^/]+)\/surec$/.exec(yol);
    if (s) return json({ talepId: s[1]!, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, siparisler: SUREC[s[1]!] ?? [], gecmis: [] } satisfies TalepSureci);
    return new Response('{}', { status: 404 });
  }));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'ORN Kişi', islemler: ['sayfa.taleplerim'] });
  render(<MemoryRouter initialEntries={['/satin-alma/talepler']}><QueryClientProvider client={q}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
}
const durumlar = () => within(screen.getByRole('group', { name: 'Durum' }));
const nolar = () => [...screen.getByRole('table', { name: 'Talepler' }).querySelectorAll('tbody tr')].flatMap((r) => /ST-ORN-\d/.exec(r.textContent ?? '')?.[0] ?? []);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('5692 talep edenin gördüğü', () => {
  it('kalemin yeri: kapanış adı; beklenen gün ve gecikme yok; iptal talep iptal kalır', () => {
    expect(kalemNerede(GELMEDI, GELMEDI.kalemler[0]!)).toEqual({ sira: null, metin: 'Gelmeden kapatıldı', grup: 'kapandi', beklenen: null, gecGun: null, pay: 0 });
    expect(kalemNerede(KISMI, KISMI.kalemler[0]!).metin).toBe('Kalanı kapatıldı');
    expect(kalemNerede(GELDI, GELDI.kalemler[0]!).metin).toBe('Geldi');
    expect(kalemNerede({ ...GELMEDI, durum: 'iptal' }, GELMEDI.kalemler[0]!).grup).toBe('iptal');
    expect(kalemOzeti(YARIM)).toBe('2 kalem · 1 siparişte · 1 kapatıldı');
  });
  it('talebin termini kapatılan kalemi saymaz: yalnız açık siparişin günü ve gecikmesi', () => {
    expect(talepTermini(GELMEDI)).toBeNull();
    expect(talepTermini(YARIM)).toMatchObject({ gun: '2026-12-01', gecGun: 11, gecKalem: 1, siparisli: 1, kalem: 1, geldi: false });
  });
  it('liste: statü ve süzgeç; yarısı kapatılan talep Açık ve Siparişte, kapatılan Geldi altında değil', async () => {
    sayfa();
    await screen.findByText('ST-ORN-4');
    expect(nolar()).toEqual(['ST-ORN-4']);
    expect(durumlar().getAllByRole('button').map((b) => b.textContent)).toEqual(expect.arrayContaining(['Açık 1', 'Siparişte 1', 'Geldi 1', 'Kapatıldı 2']));
    fireEvent.click(durumlar().getByRole('button', { name: /^Kapatıldı/ }));
    expect(nolar().sort()).toEqual(['ST-ORN-1', 'ST-ORN-2']);
    const metin = screen.getByRole('table', { name: 'Talepler' }).textContent ?? '';
    expect(metin).toContain('Gelmeden kapatıldı');
    expect(metin).toContain('Kalanı kapatıldı');
    expect(metin).not.toContain('Kısmi geldi');
    expect(metin).not.toMatch(/Teslim alındı|Karşılandı|Bekleniyor|gün geç/);
    fireEvent.click(durumlar().getByRole('button', { name: /^Geldi/ }));
    expect(nolar()).toEqual(['ST-ORN-3']);
  });
  it('sayfa: başlık, adım şeridi ve Siparişler sekmesi satır satır; tamamı gelen satır "Geldi" kalır; öteki talep kapanışıyla yazar', async () => {
    sayfa();
    await screen.findByText('ST-ORN-4');
    fireEvent.click(durumlar().getByRole('button', { name: /^Kapatıldı/ }));
    fireEvent.click(screen.getByText('ST-ORN-2'));
    const serit = await screen.findByRole('list', { name: 'ST-ORN-2 adımları' });
    expect(within(serit).getAllByRole('listitem').at(-1)!.textContent).toBe('TeslimKalanı kapatıldı');
    expect(screen.getByText('Kısmi geldi, kalanı kapatıldı')).toBeTruthy();
    expect(screen.getByText(/ST-ORN-1 gelmeden kapatıldı/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Siparişler/ }));
    const t = await screen.findByRole('table', { name: 'ST-ORN-2 siparişleri' });
    expect([...t.querySelectorAll('td[data-baslik="Teslim"]')].map((x) => x.textContent)).toEqual(['Kalanı kapatıldı', 'Geldi', 'Gelmeden kapatıldı', 'Kalanı kapatıldı']);
    expect([...t.querySelectorAll('td[data-baslik="Kalan"]')].map((x) => x.textContent)).toEqual(['5 adet, kapatıldı', '0 adet', '3 adet, kapatıldı', '4 adet, kapatıldı']);
    expect(document.body.textContent).not.toMatch(/Teslim alındı|Bekleniyor|₺|TRY/);
  });
  it('birleştirilmiş talepte tamamı gelen kalem, siparişin kalanı kapatılsa da "Geldi" yazar', async () => {
    sayfa();
    await screen.findByText('ST-ORN-4');
    fireEvent.click(durumlar().getByRole('button', { name: /^Geldi/ }));
    fireEvent.click(screen.getByText('ST-ORN-3'));
    fireEvent.click(await screen.findByRole('tab', { name: /Siparişler/ }));
    const t = await screen.findByRole('table', { name: 'ST-ORN-3 siparişleri' });
    expect(['Teslim', 'Kalan'].map((b) => t.querySelector(`td[data-baslik="${b}"]`)?.textContent)).toEqual(['Geldi', '0 adet']);
  });
  it('hiç gelmeden kapatılan talebin süreci Teslim adımında durur, bitmiş çizilmez', async () => {
    sayfa();
    await screen.findByText('ST-ORN-4');
    fireEvent.click(durumlar().getByRole('button', { name: /^Kapatıldı/ }));
    fireEvent.click(screen.getByText('ST-ORN-1'));
    const teslim = within(await screen.findByRole('list', { name: 'ST-ORN-1 adımları' })).getAllByRole('listitem').at(-1)!;
    expect([teslim.textContent, teslim.classList.contains('tc-asama-durdu')]).toEqual(['TeslimGelmeden kapatıldı', true]);
  });
});
