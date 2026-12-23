import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { DisOperasyon, DisOperasyonlarCevabi, FasonSureleriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { DisOperasyonlar, disOperasyonSuz } from './DisOperasyonlar.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
const satir = (ek: Partial<DisOperasyon>): DisOperasyon => ({
  isEmriId: 1, uretimEmriId: 11, emirNo: 'UE-2026-001', urun: 'Deneme flanş', opNo: 30, adim: 'Kaplama', firmaId: 3, firmaAdi: 'Deneme Kaplama', planlananGidis: '2026-10-05',
  gerceklesenGidis: '2026-10-05T08:00:00Z', termin: '2026-10-09', ilkDonus: null, sonDonus: null, gonderilen: 40, donen: null, hurda: null, gecikmeGun: 2, gecikmeSonDonus: 2,
  gecikmeAgirlikli: 2, siparisSatirId: null, fasonKonumId: null, sirada: true, dieId: null, dieNo: null, durum: null, ...ek,
});

// Kişi ve emirler uydurmadır.
function ac(liste: () => Response, islemler: string[] = ['satin-alma.oku']) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici: { id: 9, ad: 'Deneme Alıcı', islemler } });
    if (yol === '/satin-alma-dis-operasyonlar') return liste();
    if (yol.startsWith('/satin-alma-fason-sureleri')) return json(200, { sureler: [], terminUyumu: [] } satisfies FasonSureleriCevabi);
    return json(404, { kod: 'YOK', mesaj: yol });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/satin-alma/dis-operasyonlar']}>
        <BildirimSaglayici><DisOperasyonlar /></BildirimSaglayici>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const liste = (...operasyonlar: DisOperasyon[]) => () => json(200, { hazir: true, operasyonlar, partiOperasyonlari: [] } satisfies DisOperasyonlarCevabi);
const satirOf = (emirNo: string) => screen.getByText(emirNo).closest('tr') as HTMLElement;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Dış operasyonlar (#542)', () => {
  it('3708: fason satırında teslim yeri ve kaynağında muayene notu görünür', async () => {
    ac(liste(
      satir({ teslimYeri: 'Deneme İkinci Firma', kaynaktaMuayene: true }),
      satir({ isEmriId: 2, emirNo: 'UE-2026-002', teslimYeri: 'TMI', kaynaktaMuayene: false }),
    ));
    expect(await screen.findByText('UE-2026-001')).toBeTruthy();
    expect(within(satirOf('UE-2026-001')).getByText('Deneme İkinci Firma')).toBeTruthy();
    expect(within(satirOf('UE-2026-001')).getByText('kaynağında muayene yapılacak')).toBeTruthy();
    expect(within(satirOf('UE-2026-002')).getByText('TMI')).toBeTruthy();
  });

  it('üretim emirleri bağlı değilken liste yerine bağlantının olmadığını söyler', async () => {
    ac(() => json(200, { hazir: false, operasyonlar: [], partiOperasyonlari: [] } satisfies DisOperasyonlarCevabi));
    expect(await screen.findByText(/bağlantı henüz kurulmadı/)).toBeTruthy();
  });

  it('satırda emir, firma, termin ve gecikme görünür; firması olmayan "Seçilmedi", zamanında olan rozet taşır', async () => {
    ac(liste(satir({}), satir({ isEmriId: 2, emirNo: 'UE-2026-002', firmaId: null, firmaAdi: null, gecikmeGun: 0, gecikmeSonDonus: 0 })));
    expect(await screen.findByText('UE-2026-001')).toBeTruthy();
    expect(screen.getByText('Deneme Kaplama')).toBeTruthy();
    expect(screen.getAllByText('09.10.2026').length).toBe(2);
    expect(screen.getByText('2 gün')).toBeTruthy();
    expect(screen.getByText('Seçilmedi')).toBeTruthy();
    expect(screen.getByText('Zamanında')).toBeTruthy();
  });

  it('uç hata verirse yeniden dene düğmesiyle hata gösterir', async () => {
    ac(() => json(500, { kod: 'SUNUCU', mesaj: 'x' }));
    expect(await screen.findByText('Yeniden dene')).toBeTruthy();
  });
});

describe('4708: Dış operasyonlar salt okunur takip tablosudur', () => {
  const hucre = (emirNo: string, ad: string) => {
    const sira = [...screen.getByRole('table').querySelectorAll('thead th')].findIndex((h) => h.textContent?.trim().startsWith(ad));
    return satirOf(emirNo).querySelectorAll('td')[sira]?.textContent;
  };

  it('bütün yetkileri olan da satırda gönderme, kabul ve tamamlama görmez; yeri söylenir', async () => {
    ac(liste(satir({}), satir({ isEmriId: 2, emirNo: 'UE-2026-002', donen: 40 }), satir({ isEmriId: 3, emirNo: 'UE-2026-003', gonderilen: null, gerceklesenGidis: null })),
      ['satin-alma.oku', 'satin-alma.yaz', 'uretim-emirleri.fason', 'stok.giris', 'sayfa.stok']);
    await screen.findByText('UE-2026-001');
    for (const no of ['UE-2026-001', 'UE-2026-002', 'UE-2026-003']) expect(within(satirOf(no)).queryAllByRole('button')).toEqual([]);
    expect(screen.getByText("Takip içindir; gönderme ve kabul Stok Merkezi'nden yapılır.")).toBeTruthy();
  });

  it('durum dışarıda kalan adedi, Dönen hurdayı da yazar; Giden ve Dönen ayrı sütundur; gitmemiş işte sayı uydurulmaz', async () => {
    ac(liste(
      satir({ donen: 28, hurda: 2 }),
      satir({ isEmriId: 2, emirNo: 'UE-2026-002', donen: 38, hurda: 2 }),
      satir({ isEmriId: 3, emirNo: 'UE-2026-003', gonderilen: null, gerceklesenGidis: null }),
    ));
    await screen.findByText('UE-2026-001');
    const oku = (no: string) => ['Durum', 'Giden', 'Dönen'].map((b) => hucre(no, b));
    expect(oku('UE-2026-001')).toEqual(['Dışarıda10 adet', '40', '282 hurda']);
    expect(oku('UE-2026-002')).toEqual(['Döndü', '40', '382 hurda']);
    expect(oku('UE-2026-003')).toEqual(['Gidecek', '—', '—']);
  });

  it('satır siparişini ve Depo işleri satırını açar; siparişi olmayan ve hepsi dönmüş işte bağlantı yoktur', async () => {
    ac(liste(satir({ siparis: { id: 71, no: 'SP-2026-0105' } }), satir({ isEmriId: 2, emirNo: 'UE-2026-002', donen: 40, siparis: null })), ['satin-alma.oku', 'sayfa.stok']);
    await screen.findByText('UE-2026-001');
    const baglar = within(satirOf('UE-2026-001')).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);
    expect(baglar).toEqual([['SP-2026-0105', '/satin-alma/siparisler?siparis=71'], ['Aç', '/stok?tur=fason&emir=11']]);
    expect(within(satirOf('UE-2026-002')).queryAllByRole('link')).toEqual([]);
  });

  it('Stok Merkezi yetkisi olmayan Depo işi sütununu görmez', async () => {
    ac(liste(satir({ siparis: { id: 71, no: 'SP-2026-0105' } })));
    await screen.findByText('UE-2026-001');
    expect(within(satirOf('UE-2026-001')).getAllByRole('link')).toHaveLength(1);
    expect(screen.queryByRole('columnheader', { name: /Depo işi/ })).toBeNull();
  });
});

// 2424: arama, durum süzgeci ve sıra; varsayılan sırada geciken önde, sonra termini yakın olan.
describe('dış operasyonlar süzgeci ve sırası (2424)', () => {
  const l = [
    satir({ isEmriId: 1, emirNo: 'UE-1', gecikmeGun: 0, gecikmeSonDonus: 0, termin: '2026-10-20', firmaAdi: 'Deneme Kaplama' }),
    satir({ isEmriId: 2, emirNo: 'UE-2', gecikmeGun: 3, gecikmeSonDonus: 3, termin: '2026-10-25', firmaAdi: 'Deneme Taşlama' }),
    satir({ isEmriId: 3, emirNo: 'UE-3', gecikmeGun: 7, gecikmeSonDonus: 7, termin: '2026-10-30' }),
    satir({ isEmriId: 4, emirNo: 'UE-4', gecikmeGun: null, gecikmeSonDonus: null, termin: '2026-10-10', gonderilen: null }),
    satir({ isEmriId: 5, emirNo: 'UE-5', gecikmeGun: 0, gecikmeSonDonus: 0, termin: '2026-10-12', gonderilen: 10, donen: 10 }),
  ];
  const no = (x: { emirNo: string }[]) => x.map((y) => y.emirNo);
  it('varsayılan sıra: çok geciken önce, sonra termini yakın', () => {
    expect(no(disOperasyonSuz(l, '', 'hepsi', null))).toEqual(['UE-3', 'UE-2', 'UE-4', 'UE-5', 'UE-1']);
  });
  it('durum süzgeci ve arama', () => {
    expect(no(disOperasyonSuz(l, '', 'geciken', null))).toEqual(['UE-3', 'UE-2']);
    expect(no(disOperasyonSuz(l, '', 'gonderilecek', null))).toEqual(['UE-4']);
    expect(no(disOperasyonSuz(l, '', 'donen', null))).toEqual(['UE-5']);
    expect(no(disOperasyonSuz(l, '', 'disarida', null))).toEqual(['UE-3', 'UE-2', 'UE-1']);
    expect(no(disOperasyonSuz(l, 'TAŞLAMA', 'hepsi', null))).toEqual(['UE-2']);
    expect(no(disOperasyonSuz([...l, satir({ isEmriId: 6, emirNo: 'UE-6', siparis: { id: 71, no: 'SP-2026-0105' } })], '0105', 'hepsi', null))).toEqual(['UE-6']);
  });
  it('sütun sırası varsayılanı ezer', () => {
    expect(no(disOperasyonSuz(l, '', 'hepsi', { alan: 'termin', yon: 'artan' }))).toEqual(['UE-4', 'UE-5', 'UE-1', 'UE-2', 'UE-3']);
    expect(no(disOperasyonSuz(l, '', 'hepsi', { alan: 'emir', yon: 'azalan' }))).toEqual(['UE-5', 'UE-4', 'UE-3', 'UE-2', 'UE-1']);
  });
});

describe('2424-a c: iki gecikme ölçüsü', () => {
  it('gecikme son dönüşe göredir, altında adet ağırlıklı; ilk dönüş gecikmesi süzgeci ve sırayı belirlemez', async () => {
    ac(liste(satir({ gecikmeGun: 0, gecikmeSonDonus: 6, gecikmeAgirlikli: 2.5 }), satir({ isEmriId: 3, emirNo: 'UE-2026-003', gecikmeSonDonus: 4, gecikmeAgirlikli: 4 }), satir({ isEmriId: 2, emirNo: 'UE-2026-002', gecikmeGun: 4, gecikmeSonDonus: 0, gecikmeAgirlikli: 0 })));
    const tablo = await screen.findByRole('table');
    expect(within(tablo).getByText('6 gün')).toBeTruthy();
    expect(within(tablo).getByText('adet ağırlıklı 2,5 gün')).toBeTruthy();
    expect(within(tablo).queryAllByText(/adet ağırlıklı/)).toHaveLength(1);
    expect(disOperasyonSuz([satir({ gecikmeGun: 4, gecikmeSonDonus: 0 })], '', 'geciken', null)).toEqual([]);
  });
});
