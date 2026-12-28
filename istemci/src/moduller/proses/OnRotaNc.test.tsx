import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { NcKutuphaneCevabi, NcProgramCevabi } from '#paylasilan/sozlesme/proses.ts';
import type { OnRotaCevabi, OnRotaListeCevabi, OnRotaOzeti } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { NcSayfasi } from './NcSayfasi.tsx';
import { ProgramDuzenle } from './OnRotaNc.tsx';
import { acikFormSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';

const islemler = vi.hoisted(() => ({ liste: ['proses.oku'] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

// Biçim sunucunun cevabından (nc-on-rota.test.ts, on-rota.test.ts); örnek veri uydurmadır.
const OZET: OnRotaOzeti = {
  operasyon: 3, torna: 1, freze: 1, besEksen: 0, dis: { sayi: 1, islemler: ['Islah'] }, isilIslem: ['Islah'], yuzeyKaplama: [],
  yeniAparat: 0, yeniTakim: 0, yeniNc: null, olcumAleti: 0, bilinmiyor: 0, ayarDk: null, birimDk: null, sureEksik: 3, makineler: [], standartlar: [],
};
type Dugum = OnRotaListeCevabi['onRotalar'][number];
const dugum = (id: number, tanim: string, ek: Partial<Dugum> = {}): Dugum => ({
  id, tanim, malzeme: null, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, seviye: 0, balonNo: null, miktar: null,
  teminTipi: 'uretim', sertifikalar: [], notlar: null, durum: 'taslak', surum: 2, guncelleme: '2026-12-01T08:00:00.000Z', guncelleyen: 'Örnek Mühendis',
  onay: null, onaylayan: null, ozet: OZET, ...ek,
});
const LISTE: OnRotaListeCevabi = {
  onRotalar: [dugum(10, 'ORN montaj'), dugum(11, 'ORN mil', { ustId: 10, seviye: 1, balonNo: 1, miktar: '2.000', malzeme: { id: 7, kod: 'ORN-PRC-1002', ad: null } })],
};
type Op = OnRotaCevabi['onRota']['operasyonlar'][number];
const op = (opNo: number, sinif: Op['sinif'], ek: Partial<Op> = {}): Op => ({
  opNo, sinif, operasyonTipi: null, tanim: null, disIslem: null, disTur: null, standart: null, istasyon: null, makineler: [], aparat: null, takim: null,
  takimNotu: null, olcumAleti: null, ayarDk: null, birimDk: null, ncGerekir: sinif !== 'dis', onayliNc: null, onerilenAyarDk: null, onerilenBirimDk: null, ...ek,
});
// İki tornalama, araya ısıl işlem, frezeleme: dizi serbesttir (4077).
const MIL: OnRotaCevabi = {
  onRota: { ...LISTE.onRotalar[1]!, operasyonlar: [op(10, 'torna'), op(20, 'torna', { tanim: '2. bağlama' }), op(30, 'dis', { disIslem: 'Islah', disTur: 'isil-islem' }), op(40, 'freze')] },
};
type Satir = NcKutuphaneCevabi['programlar'][number];
const satir = (id: number, kimlik: string, ek: Partial<Satir> = {}): Satir => ({
  id, programKimligi: kimlik, malzeme: { no: 7, kod: 'ORN-PRC-1002', ad: null }, opNo: null, operasyonDurumu: null, onRota: null, revizyonKodu: null, ad: kimlik, kontrol: 'heidenhain',
  makine: { id: 3, kod: 'ORN-CNC-01' }, durum: 'taslak', guncelleme: '2026-12-01T08:00:00.000Z', onay: null, onaylayan: null, ...ek,
});
const KUTUPHANE: NcKutuphaneCevabi = {
  programlar: [
    satir(1, 'O4130', { onRota: { id: 11, tanim: 'ORN mil', opNo: 10 } }),
    satir(2, 'O4131'),
    satir(3, 'O4132', { malzeme: null, onRota: null, ad: 'ORN_KARTSIZ.H' }),
    satir(4, 'O4133', { malzeme: { no: 8, kod: 'ORN-PRC-2000', ad: null } }),
    satir(5, 'O4134', { durum: 'eski' }),
    satir(6, 'O4135', { opNo: 20, operasyonDurumu: 'rotada' }),
  ],
};
const PROGRAM2: NcProgramCevabi = {
  program: {
    id: 2, operasyonId: null, opNo: null, operasyonDurumu: null, malzemeNo: 7, onRota: null, programKimligi: 'O4131', revizyonKodu: null, ad: 'O4131', kontrol: 'heidenhain', makine: { id: 3, kod: 'ORN-CNC-01' },
    camYazilimi: null, camDosyasi: null, sifirNoktasi: null, cevrimSuresiDk: null, durum: 'taslak', aciklama: null, surum: 6, guncelleme: '2026-12-01T08:00:00.000Z',
    onay: null, onaylayan: null, takimlar: [], aparatlar: [],
  },
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(ayrinti: OnRotaCevabi = MIL, liste: OnRotaListeCevabi = LISTE) {
  const govdeler: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (istek?.method === 'POST') { govdeler.push({ yol, govde: JSON.parse(String(istek.body)) }); return json(200, { id: 2, surum: 7 }); }
    if (yol === '/proses/on-rotalar') return json(200, liste);
    if (yol === '/proses/on-rotalar/11') return json(200, ayrinti);
    if (yol === '/proses/nc-programlari') return json(200, KUTUPHANE);
    if (yol === '/proses/nc-programlari/2') return json(200, PROGRAM2);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return govdeler;
}

function cizdir(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}><BildirimSaglayici>
        <Routes><Route path="/proses/nc" element={<NcSayfasi />} /></Routes>
      </BildirimSaglayici></QueryClientProvider>
    </MemoryRouter>,
  );
}

const opBolumu = async (ad: RegExp) => screen.findByRole('listitem', { name: ad });

describe('NC/CAM eBOM görünümü (4077 a)', () => {
  beforeEach(() => { islemler.liste = ['proses.oku']; });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('serbest dizi: iki tornalama, ısıl işlem, frezeleme; dış operasyonda program gerekmez; ön rotaya bağlı program operasyonunda görünür', async () => {
    sunucuKur();
    cizdir('/proses/nc?onRota=11');
    expect(within(await opBolumu(/OP 10/)).getByText('O4130')).toBeTruthy();
    expect(within(await opBolumu(/OP 20 2\. bağlama/)).getByText('Program yok')).toBeTruthy();
    const dis = await opBolumu(/OP 30 Islah/);
    expect(within(dis).getByText('Program gerekmez')).toBeTruthy();
    expect(within(await opBolumu(/OP 40/)).getByText('Program yok')).toBeTruthy();
    // Okuma yetkisinde seçim ve ekleme yok.
    expect(screen.queryByRole('button', { name: 'Yeni program' })).toBeNull();
  });

  it('yazma yetkisiyle: kütüphaneden yalnız bu parçanın ya da kartsız, bağsız ve eski olmayan programı seçilir; seçim güncel sürümle bağlar', async () => {
    islemler.liste = ['proses.oku', 'proses.nc-yaz'];
    const govdeler = sunucuKur();
    cizdir('/proses/nc?onRota=11');
    const freze = await opBolumu(/OP 40/);
    const secim = within(freze).getByRole('combobox', { name: /OP 40 için kütüphaneden seç/ });
    const secenekler = within(secim).getAllByRole('option').map((o) => o.textContent ?? '');
    expect(secenekler.filter((x) => x.startsWith('O'))).toEqual([expect.stringMatching(/^O4131 /), expect.stringMatching(/^O4132 /)]);
    expect(within(await opBolumu(/OP 30 Islah/)).queryByRole('combobox')).toBeNull();
    expect(within(await opBolumu(/OP 30 Islah/)).queryByRole('button', { name: 'Yeni program' })).toBeNull();
    fireEvent.change(secim, { target: { value: '2' } });
    await vi.waitFor(() => { expect(govdeler.map((g) => g.yol)).toContain('/proses/nc-programlari/2/on-rota-bagla'); });
    expect(govdeler[0]?.govde).toEqual({ surum: 6, onRota: { onRotaId: 11, opNo: 40 } });
  });

  it('NC yalnız talaşlıda (4183): kaynak ve kalite gibi iç operasyonda program gerekmez, seçim ve yeni program yok', async () => {
    islemler.liste = ['proses.oku', 'proses.nc-yaz'];
    const kaynakli: OnRotaCevabi = { onRota: { ...MIL.onRota, operasyonlar: [
      op(10, 'torna'),
      op(20, 'diger', { operasyonTipi: { id: 5, kod: 'TIG', ad: 'Kaynak (TIG)' }, ncGerekir: false }),
      op(30, 'olcum', { operasyonTipi: { id: 6, kod: 'SKK', ad: 'Son kalite kontrol' }, ncGerekir: false }),
    ] } };
    sunucuKur(kaynakli);
    cizdir('/proses/nc?onRota=11');
    expect(within(await opBolumu(/OP 10/)).getByRole('button', { name: 'Yeni program' })).toBeTruthy();
    for (const ad of [/OP 20 Kaynak/, /OP 30 Son kalite/]) {
      const b = await opBolumu(ad);
      expect(within(b).getByText('Program gerekmez')).toBeTruthy();
      expect(within(b).queryByRole('button', { name: 'Yeni program' })).toBeNull();
    }
  });

  it('yeni program ön rota operasyonuna eklenir: kimlik zorunlu, ad boşsa kimlik gider', async () => {
    islemler.liste = ['proses.oku', 'proses.nc-yaz'];
    const govdeler = sunucuKur();
    cizdir('/proses/nc?onRota=11');
    fireEvent.click(within(await opBolumu(/OP 40/)).getByRole('button', { name: 'Yeni program' }));
    const pencere = await screen.findByRole('dialog', { name: /Yeni NC programı/ });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await within(pencere).findByText('Program kimliği boş olamaz.')).toBeTruthy();
    expect(govdeler).toEqual([]);
    fireEvent.change(within(pencere).getByLabelText(/Program kimliği/), { target: { value: 'O4140' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(govdeler.map((g) => g.yol)).toEqual(['/proses/nc-programlari/ekle']); });
    expect(govdeler[0]?.govde).toMatchObject({ programKimligi: 'O4140', ad: 'O4140', malzemeNo: null, operasyonId: null, onRota: { onRotaId: 11, opNo: 40 } });
  });

  it('aktarılmış ön rota donar: seçim ve yeni program yok', async () => {
    islemler.liste = ['proses.oku', 'proses.nc-yaz'];
    const aktarilmis = { onRotalar: LISTE.onRotalar.map((d) => (d.id === 11 ? { ...d, durum: 'aktarildi' as const } : d)) };
    sunucuKur({ onRota: { ...MIL.onRota, durum: 'aktarildi' } }, aktarilmis);
    cizdir('/proses/nc?onRota=11');
    expect(await screen.findByText(/rotaya aktarıldı ve dondu/)).toBeTruthy();
    expect(within(await opBolumu(/OP 40/)).queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni program' })).toBeNull();
  });

  it('kütüphane: kimlik sütunu, kartsız programın ön rota parçası, operasyonu seçilmemiş program; yeni program parça ister', async () => {
    islemler.liste = ['proses.oku', 'proses.nc-yaz'];
    const kutuphane: NcKutuphaneCevabi = { programlar: KUTUPHANE.programlar.map((p) => ({ ...p, durum: 'dogrulandi' as const })) };
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (adres.endsWith('/proses/nc-programlari') ? json(200, kutuphane) : json(404, {}))));
    cizdir('/proses/nc');
    const tablo = await screen.findByRole('table', { name: 'NC program kütüphanesi' });
    const satiri = (k: string) => within(tablo).getByText(k).closest('tr')!;
    expect(within(satiri('O4130')).getByText('Ön rota OP 10')).toBeTruthy();
    expect(within(satiri('O4131')).getByText('Seçilmedi')).toBeTruthy();
    expect(within(satiri('O4132')).getByText('kart yok · ön rota')).toBeTruthy();
    expect(within(satiri('O4135')).getByText('OP 20')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni program' }));
    const pencere = await screen.findByRole('dialog', { name: /Yeni NC programı/ });
    fireEvent.change(within(pencere).getByLabelText(/Program kimliği/), { target: { value: 'O9000' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await within(pencere).findByText('Parça seçin.')).toBeTruthy();
  });
});

describe('NC programı formu', () => {
  beforeEach(() => { islemler.liste = ['proses.oku', 'proses.nc-yaz']; });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  acikFormSinavi('NC programı', {
    ac: async () => {
      sunucuKur();
      const d = cakismaSunucusu({
        oku: (y) => y === '/proses/nc-programlari/2', yeni: { program: { ...PROGRAM2.program, surum: 7, sifirNoktasi: 'ORN başkasının sıfırı' } }, yaz: /nc-programlari\/2\/kaydet$/, yeniSurum: 7, cevap: () => ({ id: 2, surum: 8 }),
      });
      const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici>
          <ProgramDuzenle id={2} hedef={{ malzemeNo: 7, operasyonId: null, onRota: null, baslik: 'ORN mil' }} kapat={vi.fn()} />
        </BildirimSaglayici></QueryClientProvider></MemoryRouter>,
      );
      await screen.findByRole('dialog', { name: 'O4131 düzenle' });
      return d;
    },
    yaz: () => { fireEvent.change(screen.getByLabelText(/^CAM yazılımı/), { target: { value: 'ORN-CAM' } }); },
    kaydet: () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kaydet' })); },
    gorur: () => { expect(screen.getByLabelText<HTMLInputElement>(/^Sıfır noktası/).value).toBe('ORN başkasının sıfırı'); },
  });
});
