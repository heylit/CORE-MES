import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { RefakatPartisi } from '#paylasilan/sozlesme/stok.ts';
import type { Emir, EmirAyrintiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { EmirAyrintisi } from './EmirAyrintisi.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

const EMIR = {
  id: 12, emirNo: 'UE-000012', durum: 'planli', parcaNo: 'DNM-001', parcaAd: 'Deneme mil', adet: 10, istasyon: { id: 3, ad: 'Deneme Tezgah' },
  acan: { id: 7, ad: 'Deneme Planlamaci' }, acilma: '2026-10-06T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null, malzemeNo: 901,
} satisfies Emir;
const kart = (id: number, sira: number, ek: Partial<RefakatPartisi> = {}): RefakatPartisi => ({
  id, qr: `RP:${id}`, etiket: `UE-000012-P${sira}`, uretimEmriId: 12, emirNo: 'UE-000012', sira,
  malzemeId: 501, malzemeKod: 'DNM-HM', malzemeAd: 'Deneme çubuk', birim: 'kg',
  partiId: 40 + id, lotNo: `LT-0000${id}`, tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, lotaBaglanmaZamani: null,
  verilen: '2.5', adet: null, durum: 'acik', surum: 1, kayitZamani: '2026-10-25T08:00:00+00:00', ust: null, birlestigi: null, birlesmeZamani: null, ...ek,
});
const KARTLAR = [
  kart(1, 1, { dokumNo: 'D-77', adet: 24 }),
  kart(2, 2, { partiId: null, lotNo: null, verilen: '0' }),
  kart(3, 3, { durum: 'iptal' }),
  kart(4, 4, { birlestigi: { id: 1, etiket: 'UE-000012-P1' } }),
];
const STOKCU: Kullanici = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.transfer'] };

function Adres() {
  const l = useLocation();
  return <p>{l.pathname + l.search}</p>;
}
const ekran = [{ yol: '/uretim-emirleri/:id', ekran: EmirAyrintisi }, { yol: '/etiket-merkezi', ekran: Adres }, { yol: '/stok/refakat-kartlari', ekran: Adres }];
const adim = (opNo: number, durum: 'gecti' | 'simdi' | 'sirada') => ({ isEmriId: opNo, opNo, durum, baslama: null, bitis: null, hurdaAdet: 0, plan: null, taban: null });
const yer = (id: number, durum: 'yolda' | 'uretimde', opNo: number | null) => ({
  id, konum: { durum, isEmriId: null, opNo, yer: null, beri: '2026-10-25T09:00:00+00:00' }, rota: [adim(10, 'gecti'), adim(20, 'simdi'), adim(30, 'sirada')], sonAn: null, lead: { dk: null, acik: true },
});
const yollar = (emir: Emir = EMIR) => ({
  'GET /uretim-emirleri/12': () => json(200, { emir, kayitlar: [], adimlar: [] } satisfies EmirAyrintiCevabi),
  'GET /stok/uretim-emirleri/12/refakat-partileri': () => json(200, { partiler: KARTLAR }),
});
const satir = async (etiket: string) => (await screen.findByTitle(etiket)).closest('tr')!;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Refakat kartları (Soru 586)', () => {
  it('stok okuması olana emrin depoda açılmış kartları malzeme, lot kimliği, verilen ve durumla listelenir; eski emir kartı düğmesi yok', async () => {
    sunucuKur(STOKCU, yollar());
    ac(ekran, '/uretim-emirleri/12?sekme=malzeme');
    const ilk = await satir('UE-000012-P1');
    expect(within(ilk).getByText('LT-00001')).toBeTruthy();
    expect(within(ilk).getByText('DNM-HM')).toBeTruthy();
    expect(within(ilk).getByText('Deneme çubuk')).toBeTruthy();
    expect(within(ilk).getByText(/^2,5 kg$/)).toBeTruthy();
    expect(within(ilk).getByText('24 parça')).toBeTruthy();
    expect(within(ilk).getByText('Döküm D-77')).toBeTruthy();
    expect(within(ilk).queryByText(/Sertifika/)).toBeNull();
    // Lotu bağlanmamış kartta sunucunun 0'ı verilmiş miktar gibi yazılmaz.
    expect(within(await satir('UE-000012-P2')).queryByText(/kg/)).toBeNull();
    expect(within(ilk).getByText('Açık')).toBeTruthy();
    expect(within(await satir('UE-000012-P2')).getByText('Lot bekliyor')).toBeTruthy();
    expect(within(await satir('UE-000012-P3')).getByText('İptal')).toBeTruthy();
    expect(within(await satir('UE-000012-P4')).getByText('P1 kartına birleşti')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Refakat kartı bas' })).toBeNull();
  });

  it('birleşmiş kartın miktarı soluktur: parçalar öteki karttadır', async () => {
    sunucuKur(STOKCU, { ...yollar(), 'GET /stok/uretim-emirleri/12/refakat-partileri': () => json(200, { partiler: [kart(1, 1), kart(4, 4, { birlestigi: { id: 1, etiket: 'UE-000012-P1' } })] }) });
    ac(ekran, '/uretim-emirleri/12?sekme=malzeme');
    expect((await satir('UE-000012-P4')).querySelector('.tc-refakat-verilen')?.hasAttribute('data-gecti')).toBe(true);
    expect((await satir('UE-000012-P1')).querySelector('.tc-refakat-verilen')?.hasAttribute('data-gecti')).toBe(false);
  });

  it('üretim lotunda ve kol kartında emrin toplamı kartın miktarı gibi yazılmaz, yalnız parça adedi; mal kabul kartında teslim yoksa 0 yazar', async () => {
    const ana = { id: 11, etiket: 'UL-2600001' };
    sunucuKur(STOKCU, { ...yollar(), 'GET /stok/uretim-emirleri/12/refakat-partileri': () => json(200, { partiler: [
      kart(11, 1, { etiket: 'UL-2600001', partiId: 41, verilen: '30', adet: 4 }),
      kart(12, 2, { etiket: 'UL-2600001-A', partiId: 41, verilen: '30', adet: 2, ust: ana }),
      kart(13, 3, { verilen: '0', adet: 6, ust: { id: 5, etiket: 'UE-000009-P1' } }),
      kart(14, 4, { verilen: '0' }),
      kart(15, 5, { verilen: '0', ust: { id: 5, etiket: 'UE-000009-P1' } }),
      kart(16, 6, { emirNo: null, etiket: 'Emir #12-P6', verilen: '7' }),
    ] }) });
    ac(ekran, '/uretim-emirleri/12?sekme=malzeme');
    for (const [etiket, adet] of [['UL-2600001', '4 parça'], ['UL-2600001-A', '2 parça'], ['UE-000012-P3', '6 parça']] as const) {
      const s = within(await satir(etiket));
      expect(s.getByText(adet)).toBeTruthy();
      expect(s.queryByText(/kg/)).toBeNull();
    }
    expect(within(await satir('UE-000012-P4')).getByText('0 kg')).toBeTruthy();
    expect(within(await satir('UE-000012-P5')).getByText('—')).toBeTruthy();
    expect(within(await satir('UE-000012-P3')).getByText('Kol kartı, üstü')).toBeTruthy();
    expect(within(await satir('UE-000012-P3')).getByText('UE-000009-P1')).toBeTruthy();
    // Emir numarası okunamayan kart tam adıyla ve kendi miktarıyla görünür.
    const nosuz = within(await satir('Emir #12-P6'));
    expect(nosuz.getByText('Emir #12-P6')).toBeTruthy();
    expect(nosuz.getByText('7 kg')).toBeTruthy();
  });

  it('stok okuması olmayana bölüm çizilmez ve stok ucu çağrılmaz; ürün kartı olmayan emirde de çizilmez', async () => {
    for (const [kullanici, emir] of [[OKUYUCU, EMIR], [STOKCU, { ...EMIR, malzemeNo: null }]] as const) {
      const istekler = sunucuKur(kullanici, yollar(emir));
      ac(ekran, '/uretim-emirleri/12?sekme=malzeme');
      expect(await screen.findByText('UE-000012')).toBeTruthy();
      expect(screen.queryByRole('heading', { name: 'Malzeme refakat kartları' })).toBeNull();
      expect(istekler.some((i) => i.yol.includes('/refakat-partileri'))).toBe(false);
      // Stokçunun emrin fişlerini okuması ayrı bölümdür; stok okuması olmayan hiçbir stok ucunu çağırmaz.
      if (kullanici === OKUYUCU) expect(istekler.some((i) => i.yol.startsWith('/stok/'))).toBe(false);
      cleanup();
    }
  });

  it('Etiket Merkezi sayfası olana yalnız açık, lotlu ve birleşmemiş kartta düğme çıkar ve kartı lotlu refakat kartı olarak açar', async () => {
    sunucuKur({ ...STOKCU, islemler: [...STOKCU.islemler, 'sayfa.etiket-merkezi'] }, yollar());
    ac(ekran, '/uretim-emirleri/12?sekme=malzeme');
    for (const e of ['UE-000012-P2', 'UE-000012-P3', 'UE-000012-P4']) {
      expect(within(await satir(e)).queryByRole('button', { name: /Etiket Merkezi'nde bas/ })).toBeNull();
    }
    expect(screen.queryByRole('button', { name: 'Yazdır' })).toBeNull();
    fireEvent.click(within(await satir('UE-000012-P1')).getByRole('button', { name: /Etiket Merkezi'nde bas/ }));
    expect(await screen.findByText('/etiket-merkezi?tur=refakat-partisi&id=1')).toBeTruthy();
  });

  it('Etiket Merkezi sayfası olmayana basım düğmesi görünmez; liste yine görünür', async () => {
    sunucuKur(STOKCU, yollar());
    ac(ekran, '/uretim-emirleri/12?sekme=malzeme');
    expect(within(await satir('UE-000012-P1')).queryByRole('button', { name: /Etiket Merkezi'nde bas/ })).toBeNull();
  });

  it('karta açılmamış emirde bölüm tek satırdır: depoya yönlendiren not, başlık ve tablo yok (2907 Atölye)', async () => {
    sunucuKur(STOKCU, { ...yollar(), 'GET /stok/uretim-emirleri/12/refakat-partileri': () => json(200, { partiler: [] }) });
    ac(ekran, '/uretim-emirleri/12?sekme=malzeme');
    const bolum = await screen.findByRole('region', { name: 'Malzeme refakat kartları' });
    expect(await within(bolum).findByText('Malzeme refakat kartı yok · lot emre ayrılınca depoda açılır.')).toBeTruthy();
    expect(within(bolum).queryByRole('heading')).toBeNull();
    expect(within(bolum).queryByRole('table')).toBeNull();
  });

  it('2907: akış okuyana açık kartın yeri görünür (yalnız açık, lotlu kartlar sorulur); stok sayfası olana satır kartı kart sayfasında açar', async () => {
    const istekler = sunucuKur({ ...STOKCU, islemler: [...STOKCU.islemler, 'sayfa.stok', 'akis.kart-oku'] }, {
      ...yollar(),
      'GET /akis/refakat-kartlari': () => json(200, { kartlar: [{ ...yer(1, 'uretimde', 20), konum: { ...yer(1, 'uretimde', 20).konum, yer: 'Deneme Freze' }, sonAn: { zaman: '2026-10-25T09:00:00+00:00', tur: 'baslat', isEmriId: 20, opNo: 20, yer: null, miktar: null, kim: 'Deneme Operatör', neden: null } }] }),
    });
    ac(ekran, '/uretim-emirleri/12?sekme=malzeme');
    const ilk = await satir('UE-000012-P1');
    expect(await within(ilk).findByText('OP20 · Operasyonda')).toBeTruthy();
    expect(within(ilk).getByText(/^Deneme Freze · 25 Eki 2026 \d\d:00$/)).toBeTruthy();
    expect(within(ilk).getByText('Deneme Operatör')).toBeTruthy();
    expect(within(ilk).getByText('1 / 3 adım')).toBeTruthy();
    expect(within(ilk).getByText('Sırada OP30')).toBeTruthy();
    expect(within(await satir('UE-000012-P2')).getByText('Lot bekliyor')).toBeTruthy();
    expect(istekler.filter((i) => i.yol.startsWith('/akis/')).map((i) => i.yol)).toEqual(['/akis/refakat-kartlari?idler=1']);
    fireEvent.click(ilk);
    expect(await screen.findByText('/stok/refakat-kartlari?kart=1')).toBeTruthy();
  });

  it('2907: akış okuması yoksa yer sorulmaz, durum görünür; stok sayfası yoksa satır bir yere götürmez', async () => {
    const istekler = sunucuKur(STOKCU, yollar());
    ac(ekran, '/uretim-emirleri/12?sekme=malzeme');
    const ilk = await satir('UE-000012-P1');
    expect(within(ilk).getByText('Açık')).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('/akis/'))).toBe(false);
    expect(screen.queryByRole('columnheader', { name: /Rota/ })).toBeNull();
    fireEvent.click(ilk);
    expect(screen.queryByText(/^\/stok\/refakat-kartlari/)).toBeNull();
  });
});
