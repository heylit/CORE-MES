import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdimMatrisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { AdimPenceresi } from './AdimPenceresi.tsx';
import { kalemKur } from './adim-matrisi.ts';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 3738, 5655: listede adıma basınca açılan pencere; durum, son durum ve hazırlık maddeleri.
type Emir = AdimMatrisiCevabi['emirler'][number];
type Adim = Emir['adimlar'][number];
type Madde = Adim['maddeler'][number];
const madde = (m: Madde['madde'], hal: Madde['hal'], ham: Madde['ham'] = hal, elle: Madde['elle'] = null): Madde => ({ madde: m, hal, ham, elle });
const ZAMAN = '2026-11-23T08:00:00.000Z';
// CNC ve çizim durduran, malzeme uyaran; rota gerekmez, takım ömrü elle onaylı.
const ADIM: Adim = {
  isEmriId: 12, opNo: 20, ad: 'Tornalama', durum: 'bekliyor', hedef: 40, yapilan: 0, yuzde: 0, sistemStatusu: 'onceki', sablondanFark: 0,
  elle: { statu: 'malzeme', not: 'Gelmedi', kisiAdi: 'ORN-Kişi', zaman: ZAMAN },
  maddeler: [madde('cnc', 'eksik'), madde('cizim', 'tamam'), madde('rota', 'gerekmez'), madde('malzeme', 'eksik'),
    madde('takim-omru', 'muaf', 'eksik', { tur: 'hazir', gerekce: 'Takım ölçüldü', kisiAdi: 'ORN-Kişi', zaman: ZAMAN })],
};
const emir = (adim: Adim, durum: Emir['durum'] = 'basladi'): Emir => ({ emirId: 1, emirNo: 'UE-1', urun: { kod: 'ORN-1', ad: 'Deneme ürün' }, durum, teslim: '2026-12-05', adimlar: [adim] });
const KOK = '/adimli-emirler/1/is-emirleri/12/';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function kur({ adim = ADIM, durum, yazabilir = true }: { adim?: Adim; durum?: Emir['durum']; yazabilir?: boolean } = {}) {
  const yenile = vi.fn(async () => undefined);
  const yollar = ['hazirlik-onayla', 'hazirlik-elle-eksik', 'hazirlik-onay-kaldir', 'statu-yaz', 'statu-kaldir'].map((x) => [`POST ${KOK}${x}`, () => json(200, {})]);
  const istekler = sunucuKur(OKUYUCU, Object.fromEntries(yollar) as Record<string, () => Response>);
  const e = emir(adim, durum);
  ac([{ yol: '/', ekran: () => <AdimPenceresi kalem={kalemKur(e, adim)} yazabilir={yazabilir} liste="?ara=UE" kapat={() => undefined} yenile={yenile} /> }], '/');
  const pencere = within(await screen.findByRole('dialog', { name: /^UE-1 · OP 20 Tornalama/ }));
  return { pencere, yenile, posts: () => istekler.filter((i) => i.yontem === 'POST') };
}

describe('Adım penceresi', () => {
  it('elle durum yazanıyla, sistemin durumu yanında durur; "Emri aç" emrin sayfasına gider', async () => {
    const { pencere } = await kur();
    expect(pencere.getByRole('button', { name: /durum Malzeme bekliyor, elle, değiştir/ }).textContent).toContain('ORN-Kişi');
    expect(pencere.getByText('Önceki adımı bekliyor', { selector: 'dd' })).toBeTruthy();
    expect(pencere.getByRole('link', { name: 'Emri aç' }).getAttribute('href')).toBe('/uretim-emirleri/1');
  });

  it('hazırlık maddeleri: durduran işareti, kaynak, elle değer; gerekmeyen katlı ayrı listede ve işlemsiz', async () => {
    const { pencere } = await kur();
    const liste = pencere.getByRole('region', { name: 'Hazırlık maddeleri' });
    const satirlar = within(liste).getAllByRole('listitem');
    expect(satirlar.map((x) => x.querySelector('b')?.textContent)).toEqual(['NC program', 'Çizim revizyonu', 'Malzeme (girdi stoğu)', 'Takım ömrü', 'Rota yürürlükte']);
    expect(within(liste).getByText('Hazırlık maddeleri · 4 gerekli')).toBeTruthy();
    expect(within(liste).getByText('Gerekmeyen 1 madde').closest('details')?.open).toBe(false);
    expect([0, 2].map((i) => within(satirlar[i]!).queryByText('durduran') !== null)).toEqual([true, false]);
    expect(within(satirlar[0]!).getByText('Sistem: eksik')).toBeTruthy();
    expect(within(satirlar[3]!).getByText(/Elle hazır: ORN-Kişi .* Takım ölçüldü/)).toBeTruthy();
    const kapali = (i: number) => ['onayla', 'eksik işaretle', 'elle değeri geri al'].map((x) => (within(satirlar[i]!).getByRole('button', { name: new RegExp(`: ${x}$`) }) as HTMLButtonElement).disabled);
    expect([kapali(4), kapali(1), kapali(3)]).toEqual([[true, true, true], [true, false, true], [true, false, false]]);
  });

  it.each([['yazma yetkisi yok', { yazabilir: false }, 'Yazma yetkiniz yok.'], ['emir bitti', { durum: 'bitti' as const }, 'Emir bitti; elle durum ve hazırlık yazılmaz.']])(
    '%s: maddelerin düğmeleri kapalı, nedeni yazar', async (_, secenek, neden) => {
      const { pencere } = await kur(secenek);
      const dugmeler = pencere.getAllByRole('button', { name: /: (onayla|eksik işaretle|elle değeri geri al)$/ }) as HTMLButtonElement[];
      expect(dugmeler.filter((d) => !d.disabled)).toEqual([]);
      expect(pencere.getByText(neden)).toBeTruthy();
      expect(pencere.queryByRole('button', { name: /durum .*değiştir$/ })).toBeNull();
    });

  it('durduran madde gerekçeyle onaylanır; istek gördüğü hâli ve kimliği taşır; liste yenilenir', async () => {
    const { pencere, posts, yenile } = await kur();
    fireEvent.click(pencere.getByRole('button', { name: 'NC program: onayla' }));
    const kutu = within(await pencere.findByRole('group', { name: 'NC program: gerekçe' }));
    const kaydet = kutu.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    fireEvent.change(kutu.getByLabelText('Gerekçe'), { target: { value: 'dört' } });
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(kutu.getByLabelText('Gerekçe'), { target: { value: 'Program elde denendi' } });
    expect(posts()).toHaveLength(0);
    fireEvent.click(kaydet);
    await waitFor(() => { expect(yenile).toHaveBeenCalled(); });
    expect(posts()[0]).toMatchObject({ yol: `${KOK}hazirlik-onayla`, govde: { madde: 'cnc', gerekce: 'Program elde denendi', sistemHali: 'eksik' } });
    expect(posts()[0]?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('uyaran madde tek dokunuşla yazılır; hazır durduranı eksik işaretlemek gerekçe ister, Vazgeç yazmaz', async () => {
    const { pencere, posts } = await kur();
    fireEvent.click(pencere.getByRole('button', { name: 'Malzeme (girdi stoğu): onayla' }));
    await waitFor(() => { expect(posts()).toHaveLength(1); });
    expect(posts()[0]?.govde).toEqual({ madde: 'malzeme', gerekce: null, sistemHali: 'eksik' });
    await waitFor(() => { expect((pencere.getByRole('button', { name: 'Çizim revizyonu: eksik işaretle' }) as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(pencere.getByRole('button', { name: 'Çizim revizyonu: eksik işaretle' }));
    expect(await pencere.findByRole('group', { name: 'Çizim revizyonu: gerekçe' })).toBeTruthy();
    fireEvent.click(pencere.getByRole('button', { name: 'Vazgeç' }));
    expect(pencere.queryByRole('group', { name: 'Çizim revizyonu: gerekçe' })).toBeNull();
    expect(posts()).toHaveLength(1);
  });

  it('elle değeri geri al onayı kaldırır; bildirimdeki Geri al onayı gerekçesiyle yeniden yazar', async () => {
    const { pencere, posts } = await kur();
    fireEvent.click(pencere.getByRole('button', { name: 'Takım ömrü: elle değeri geri al' }));
    await waitFor(() => { expect(posts()).toHaveLength(1); });
    expect(posts()[0]).toMatchObject({ yol: `${KOK}hazirlik-onay-kaldir`, govde: { madde: 'takim-omru' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(posts()).toHaveLength(2); });
    expect(posts()[1]?.govde).toEqual({ madde: 'takim-omru', gerekce: 'Takım ölçüldü', sistemHali: 'eksik' });
  });
});
