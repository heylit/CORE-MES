import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { AcilisOturumu, AcilisSatiri } from '#paylasilan/sozlesme/stok.ts';
import { AcilisOkut } from './AcilisOkut.tsx';
import { DEPOCU, acEkran, json, sunucuKur, type Istek } from './test-ortak.tsx';

// 4617 a: Okut'ta açılış sayımı. Raf okutulur (sayım açılır), göz, malzeme, miktar, Kaydet ve bas. Veriler uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const OTURUM = { id: 3, yer: 'Raf ORNA · ORN-D', durum: 'acik' } as unknown as AcilisOturumu;
const satir = (ek: Partial<AcilisSatiri>) => ({ id: 11, konumId: 5, konumKod: 'ORNA1', lotNo: 'LT-000011', paletNo: 1, durum: 'yazildi', basildi: false, ...ek }) as AcilisSatiri;
const RAF = { tur: 'raf', id: 4, haritaRafi: true, kod: 'ORNA', ad: null, depoId: 1, depoKod: 'ORN-D', gozSayisi: 2, acikSayimId: null };
const KART = { id: 7, kod: 'ORN-0001', ad: 'ORN mil', birim: 'kg', tur: 'hammadde', onayBekliyor: false };

function kur({ kodlar = {}, baskiKipi = 'hemen', yaz = () => json(200, { oturum: OTURUM, satir: satir({}) }), kullanici = DEPOCU }: {
  kodlar?: Record<string, unknown>; baskiKipi?: 'hemen' | 'goz'; yaz?: (govde: unknown) => Response; kullanici?: typeof DEPOCU;
} = {}) {
  let gozSatirlari: AcilisSatiri[] = [];
  const istekler: Istek[] = sunucuKur(kullanici, {
    'GET /stok/acilis-yerleri': () => json(200, { yerler: [RAF] }),
    'POST /stok/acilis-sayimlari': () => json(200, { oturum: OTURUM, satirlar: [], baskiKipi }),
    'GET /stok/acilis-sayimlari/3': () => json(200, { oturum: OTURUM, satirlar: gozSatirlari, baskiKipi }),
    'GET /stok/acilis-sayimlari/3/konumlar': () => json(200, { sonuclar: [{ tur: 'konum', konumId: 5, kod: 'ORNA1', ad: null, satirSayisi: 0 }] }),
    'GET /stok/acilis-kartlari': () => json(200, { kartlar: [KART] }),
    'GET /stok/kod-coz': () => json(200, { tur: 'bilinmiyor', kod: '' }),
    ...Object.fromEntries(Object.entries(kodlar).map(([k, v]) => [`GET /stok/kod-coz?kod=${encodeURIComponent(k)}`, () => json(200, v)])),
    'POST /stok/acilis-sayimlari/3/satirlar': (g) => { const c = yaz(g); if (c.status === 200) gozSatirlari = [...gozSatirlari, satir({ id: 11 + gozSatirlari.length })]; return c; },
  });
  acEkran(<AcilisOkut />);
  return istekler;
}
const okut = (kod: string) => {
  const alan = screen.getAllByLabelText('Kod')[0]!;
  fireEvent.change(alan, { target: { value: kod } });
  fireEvent.submit(alan.closest('form')!);
};
const GOZ = { tur: 'konum', konum: { id: 5, kod: 'ORNA1' }, bakiyeler: [] };
const MALZEME = { tur: 'malzeme', ozet: { id: 7, kod: 'ORN-0001', ad: 'ORN mil', birim: 'kg' }, toplam: '0', bakiyeler: [], kesit: null };
const yazimlar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST' && i.yol === '/stok/acilis-sayimlari/3/satirlar').map((i) => i.govde as Record<string, unknown>);

async function gozeKadar() {
  await screen.findByRole('heading', { name: /Rafı ya da gözü okut/ });
  okut('ORNA');
  await screen.findByText(/Raf ORNA · ORN-D sayımı başladı\. Gözü okutun\./);
  okut('ORNA1');
  await screen.findByText(/Göz ORNA1\. Malzemeyi okutun/);
}

describe('Okut açılış sayımı (4617)', () => {
  it('raf, göz, malzeme, miktar: Kaydet ve bas paleti yazar; göz kalır, miktar boşalır, sayaç artar', async () => {
    const istekler = kur({ kodlar: { ORNA1: GOZ, 'ORN-0001': MALZEME } });
    await gozeKadar();
    expect(istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/acilis-sayimlari')?.govde).toEqual({ haritaRafId: 4 });
    okut('ORN-0001');
    expect(await screen.findByText('ORN mil')).toBeTruthy();
    const kaydet = screen.getByRole('button', { name: 'Kaydet ve bas' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Miktar (kg)'), { target: { value: '12,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tedarikçi lotu' }));
    fireEvent.change(screen.getByLabelText('Tedarikçi lotu'), { target: { value: ' ORN-L-1 ' } });
    fireEvent.click(kaydet);
    expect(await screen.findByText(/LT-000011 · palet 1 kaydedildi\. Bu cihazda yazıcı yok/)).toBeTruthy();
    expect(yazimlar(istekler)[0]).toMatchObject({ konumId: 5, malzemeId: 7, miktar: '12,5', tedarikciPartiNo: 'ORN-L-1' });
    expect((screen.getByLabelText('Miktar (kg)') as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: "Etiket Merkezi'nde bas" })).toBeTruthy();
    expect(await screen.findByText('Göz ORNA1 · 1 palet')).toBeTruthy();
  });

  it('hata sonrası yineleme aynı kaynak kimliğini taşır (ikinci palet açılmaz); başarıdan sonra yenisi', async () => {
    let n = 0;
    const istekler = kur({ kodlar: { ORNA1: GOZ, 'ORN-0001': MALZEME }, yaz: () => (++n === 1 ? json(400, { kod: 'DOGRULAMA', mesaj: 'Deneme hatası.' }) : json(200, { oturum: OTURUM, satir: satir({}) })) });
    await gozeKadar();
    okut('ORN-0001');
    await screen.findByText('ORN mil');
    const miktar = screen.getByLabelText('Miktar (kg)');
    fireEvent.change(miktar, { target: { value: '3' } });
    fireEvent.keyDown(miktar, { key: 'Enter' });
    await waitFor(() => expect(yazimlar(istekler)).toHaveLength(1));
    expect(await screen.findByText('Deneme hatası.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve bas' }));
    await screen.findByText(/kaydedildi/);
    fireEvent.change(miktar, { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve bas' }));
    await waitFor(() => expect(yazimlar(istekler)).toHaveLength(3));
    const [a, b, c] = yazimlar(istekler).map((g) => g['kaynakKimligi']);
    expect(a).toBe(b);
    expect(c).not.toBe(b);
  });

  it('etiketli lot okutulursa yazmaz: bitirde sıfırlanacağını söyler, malzemesini seçer; sayım dışındaki göz reddedilir', async () => {
    const istekler = kur({ kodlar: {
      ORNA1: GOZ, 'LT-000099': { tur: 'lot', parti: { id: 1, lotNo: 'LT-000099', etiket: 'LT-000099' }, ozet: MALZEME.ozet, toplam: '1', bakiyeler: [] },
      ORNB1: { tur: 'konum', konum: { id: 9, kod: 'ORNB1' }, bakiyeler: [] },
    } });
    await gozeKadar();
    okut('LT-000099');
    expect(await screen.findByText(/LT-000099 eski etiket\. Bu yerdeki eski stok sayım bitince sıfırlanır; paleti burada yeni etiketle sayın\./)).toBeTruthy();
    expect(screen.getByText('ORN mil')).toBeTruthy();
    istekler.length = 0;
    okut('ORNB1');
    // Sayımın göz araması yalnız kendi yerinin gözünü döndürür (4614); ORNB1 listede yok.
    expect(await screen.findByText(/ORNB1 gözü Raf ORNA · ORN-D sayımının dışında/)).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('baskı ayarı göz bitince ise palet hemen basılmaz; Gözü bitir basılmamışları toplar', async () => {
    kur({ kodlar: { ORNA1: GOZ, 'ORN-0001': MALZEME }, baskiKipi: 'goz' });
    await gozeKadar();
    okut('ORN-0001');
    await screen.findByText('ORN mil');
    fireEvent.change(screen.getByLabelText('Miktar (kg)'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve bas' }));
    expect(await screen.findByText(/kaydedildi\. Etiket göz bitince basılır\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Etiket Merkezi'nde bas" })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Gözü bitir: 1 etiket bas' })).toBeTruthy();
  });

  it('birden çok kart bulunursa seçtirir; sayım yetkisi yoksa mod çalışmaz', async () => {
    kur({ kodlar: { ORNA1: GOZ } });
    await gozeKadar();
    vi.mocked(fetch).mockImplementationOnce(async () => json(200, { kartlar: [KART, { ...KART, id: 8, kod: 'ORN-0002', ad: 'ORN mil 2' }] }));
    const ara = screen.getByLabelText('Malzeme ara');
    fireEvent.change(ara, { target: { value: 'mil' } });
    fireEvent.keyDown(ara, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-0002 · ORN mil 2' }));
    expect(await screen.findByText('ORN mil 2')).toBeTruthy();
    cleanup();
    kur({ kullanici: { ...DEPOCU, islemler: DEPOCU.islemler.filter((i) => i !== 'stok.sayim') } });
    expect(await screen.findByText('Açılış sayımı için stok sayım yetkisi gerekir.')).toBeTruthy();
  });
});
