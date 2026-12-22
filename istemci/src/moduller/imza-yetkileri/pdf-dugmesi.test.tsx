import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ImzaHucresi, ImzaIsi, ImzaRevizyonu } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ImzaYetkileri } from './ImzaYetkileri.tsx';
import type { ImzaPdfi } from './cikti.ts';

// Çizim `pdf-ciz.test.ts`'te ölçülür; burada düğmenin çizime ne verdiği.
const cizilen: ImzaPdfi[] = [];
let bozuk = false;
vi.mock('./pdf-ciz.ts', () => ({ imzaPdfiCiz: async (m: ImzaPdfi) => { if (bozuk) throw new Error('x'); cizilen.push(m); return new Uint8Array([1]); } }));

const h = (rol: ImzaHucresi['rol'], ek: Partial<ImzaHucresi> = {}): ImzaHucresi => ({
  rol, eylem: 'onaylar', ustSinir: null, vekil: null, vekilSiniri: null, metin: null, altMetin: null, birlikte: false, ...ek,
});
const is = (id: number, ad: string, hucreler: ImzaHucresi[]): ImzaIsi => ({
  id, bolum: 'ORN', ad, aciklama: null, gorus: null, aramaSozcukleri: null, olcu: 'tl', tur: 'standart', ciftImzaEsigi: '6000.00', oncekiIsId: null, hucreler,
});
const R: ImzaRevizyonu = {
  id: 1, no: 3, belgeNo: null, belgeAdi: null, belgeSahibi: null, durum: 'yayinda', kurulKararNo: 'ORN-KRR-7', yururluk: '2026-02-01', degisiklikNotu: null, yayimZamani: null, surum: 1, kurallar: [],
  isler: [is(1, 'ORN bir', [h('birim-muduru', { ustSinir: '9000.00', vekil: 'birim-sefi' }), h('genel-mudur')]), is(2, 'ORN iki', [h('genel-mudur')])],
};
async function ac(yol: string, bekleyen = false) {
  cizilen.length = 0;
  bozuk = false;
  const indirilen: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => new Response(JSON.stringify(adres.endsWith('/revizyonlar') ? { revizyonlar: [] } : bekleyen ? { yururlukte: null, duzenleme: { taslak: null, bekleyen: R } } : { yururlukte: R }), { status: 200 })));
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:orn', revokeObjectURL: () => undefined }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function tikla(this: HTMLAnchorElement) { indirilen.push(this.download); });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter initialEntries={[yol]}><ImzaYetkileri /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  await screen.findByRole('group', { name: 'Görünüm' });
  return indirilen;
}
const indir = async (ad: string) => { fireEvent.click(screen.getByRole('button', { name: ad })); await waitFor(() => { expect(cizilen.length).toBe(1); }); return cizilen[0]!; };

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('PDF düğmeleri (4674 T18, T27, T28)', () => {
  it('T18: imza yolu PDF\'i ekranda o an yazan cevabın aynısıdır; tutar yazılmadan düğme çıkmaz', async () => {
    const indirilen = await ac('/?is=1');
    expect(screen.queryByRole('button', { name: 'Bu cevabı PDF indir' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Tutarı ne kadar?'), { target: { value: '7 bin' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Birim Müdürü yerinde değil' }));
    const m = await indir('Bu cevabı PDF indir');
    if (m.tur !== 'yol') throw new Error('tür');
    const ekran = within(screen.getByRole('list', { name: 'İmza sırası' })).getAllByRole('listitem').map((l) => l.textContent.replace(/Yerinde değil$/, ''));
    expect(m.adimlar.map((a) => `${a.baslik}${a.kim}${a.alt}`)).toEqual(ekran);
    expect(m.adimlar.filter((a) => a.tur === 'imza').map((a) => a.kim)).toEqual(['Genel Müdür', 'Finans Müdürü']);
    for (const n of [m.altYazi, ...m.notlar]) expect(screen.getByText(n)).toBeTruthy();
    expect(m.notlar).toHaveLength(2);
    await waitFor(() => { expect(indirilen).toEqual(['İmza yolu ORN bir rev 3.pdf']); });
  });

  it('T27: yetki kartı ve bütün tablo aramaya uymaz, revizyonun bütün işlerini basar', async () => {
    await ac('/?gorunum=rol');
    fireEvent.change(screen.getByLabelText('Göreviniz'), { target: { value: 'genel-mudur' } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'İş ara' }), { target: { value: 'iki' } });
    const rol = await indir('Yetki kartını PDF indir');
    expect(rol.tur === 'rol' && rol.gruplar.map((g) => [g.baslik, g.satirlar.map((s) => s.is)])).toEqual([['Onaylar', ['ORN bir', 'ORN iki']]]);
    cleanup();
    await ac('/?gorunum=tablo');
    const matris = await indir('Bütün tabloyu PDF indir');
    expect(matris.tur === 'matris' && matris.bolumler.map((b) => b.satirlar.map((s) => s.ad))).toEqual([['ORN bir', 'ORN iki']]);
  });

  it('T28: yürürlükte olmayan revizyonun çıktısı böyle işaretlenir; çizim başarısızsa dosya inmez, hata yazar', async () => {
    const indirilen = await ac('/?revizyon=bekleyen&gorunum=tablo', true);
    expect((await indir('Bütün tabloyu PDF indir')).kunye.yururlukte).toBe(false);
    await waitFor(() => { expect(indirilen).toEqual(['İmza yetkileri rev 3 yürürlükte değil.pdf']); });
    bozuk = true;
    fireEvent.click(screen.getByRole('button', { name: 'Bütün tabloyu PDF indir' }));
    expect(await screen.findByText('PDF oluşturulamadı.')).toBeTruthy();
    expect(indirilen).toHaveLength(1);
  });
});
