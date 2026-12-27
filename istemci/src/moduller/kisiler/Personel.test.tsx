import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { KisiOzeti, PersonelCevabi, RollerCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ULASILAMADI_ILETISI } from '../../ortak/veri/api.ts';
import { Personel } from './Personel.tsx';

const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['kisiler.oku', 'kisiler.rol-yonet', 'sayfa.personel'] };
const YAZAR: Kullanici = { id: 3, ad: 'Deneme Yazar', islemler: ['kisiler.oku', 'kisiler.yaz', 'sayfa.personel'] };
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['kisiler.oku', 'sayfa.personel'] };

const ROLLER = {
  roller: [
    { id: 1, ad: 'Depo', yonetici: false },
    { id: 2, ad: 'Operatör', yonetici: false },
    { id: 3, ad: 'Yönetici', yonetici: true },
  ],
} satisfies RollerCevabi;

const AYSE: KisiOzeti = { id: 10, ad: 'Ayşe Deneme', aktif: true, girisVar: true, kullaniciAdi: 'ayse.deneme', pinVar: false, sicilNo: null, gorev: null, surum: 1, ozlukIk: false, ozlukCikisTarihi: null, korumali: false, roller: [{ id: 2, ad: 'Operatör', yonetici: false }] };
const MEHMET: KisiOzeti = { id: 11, ad: 'Mehmet Deneme', aktif: false, girisVar: false, kullaniciAdi: null, pinVar: false, sicilNo: null, gorev: null, surum: 1, ozlukIk: false, ozlukCikisTarihi: null, korumali: false, roller: [] };

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Kurulum {
  kullanici: Kullanici | (() => Kullanici);
  kisiler?: KisiOzeti[];
  // Atama ve alma isteklerine verilecek cevap.
  yazma?: (yol: string, govde: { rolId: number }) => Response;
}

function sunucuKur({ kullanici, kisiler = [AYSE, MEHMET], yazma }: Kurulum) {
  const istekler: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: { body?: string }) => {
    const yol = adres.replace('/api', '');
    const govde = secenek?.body === undefined ? undefined : JSON.parse(secenek.body);
    istekler.push({ yol, govde });
    if (yol === '/oturum') return json(200, { kullanici: typeof kullanici === 'function' ? kullanici() : kullanici } satisfies OturumCevabi);
    if (yol === '/kisiler') return json(200, { kisiler } satisfies PersonelCevabi);
    if (yol === '/roller') return json(200, ROLLER);
    if (yazma && /^\/kisiler\/\d+\/rol-(ata|al)$/.test(yol)) return yazma(yol, govde);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

// Pencere açıkken genel aramadan öteki kişiye geçmenin yerine.
function Gecis({ yol }: { yol: string }) {
  const git = useNavigate();
  return <button type="button" onClick={() => { void git(yol); }}>öteki kişi</button>;
}

// Sistem Ayarları'nın yetki yeri: adres bölümü ve konuyu birlikte söylemeli.
function YetkiYeri() {
  const [sorgu] = useSearchParams();
  return <p>{sorgu.get('bolum') === 'yetki' && sorgu.get('konu') === 'roller' ? 'Yetkiler sayfası' : 'başka ayar'}</p>;
}

function ac(adres = '/personel', oteki?: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <MemoryRouter initialEntries={[adres]}>
        <BildirimSaglayici>
          {oteki === undefined ? null : <Gecis yol={oteki} />}
          <Routes>
            <Route path="/personel" element={<Personel />} />
            <Route path="/ayarlar" element={<YetkiYeri />} />
          </Routes>
        </BildirimSaglayici>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Personel', () => {
  it('kişi listesini gösterir: ad, durum, giriş, roller; rolü olmayana "yok" yazar', async () => {
    sunucuKur({ kullanici: OKUYUCU });
    ac();
    await screen.findByText('Ayşe Deneme');
    const satirlar = screen.getAllByRole('row');
    const ayse = within(satirlar.find((s) => s.textContent?.includes('Ayşe Deneme'))!);
    expect(ayse.getByText('Aktif')).toBeTruthy();
    expect(ayse.getByText('Parola')).toBeTruthy();
    expect(ayse.getByText('ayse.deneme')).toBeTruthy();
    expect(ayse.getByText('Operatör')).toBeTruthy();
    const mehmet = within(satirlar.find((s) => s.textContent?.includes('Mehmet Deneme'))!);
    expect(mehmet.getByText('Pasif')).toBeTruthy();
    expect(mehmet.getByText('Yok', { selector: 'td' })).toBeTruthy();
  });

  it('5047: kişiyi açanı ve son düzenleyeni İşlem\'den önceki sütunda yazar; izi olmayanda çizgi kalır', async () => {
    const iz = { acan: { ad: 'Deneme Açan', zaman: '2026-12-01T09:00:00+03:00' }, duzenleyen: { ad: 'Deneme Düzenleyen', zaman: '2026-12-02T10:30:00+03:00' } };
    sunucuKur({ kullanici: OKUYUCU, kisiler: [{ ...AYSE, iz }, { ...MEHMET, iz: { acan: { ad: null, zaman: null }, duzenleyen: null } }] });
    ac();
    const satir = (await screen.findByText('Ayşe Deneme')).closest('tr')!;
    expect(screen.getAllByRole('columnheader').map((b) => b.textContent).slice(-2)).toEqual(['Açan / düzenleyen', 'İşlem']);
    expect(within(satir).getByTitle('Açan: Deneme Açan, 01.12.2026 09:00')).toBeTruthy();
    expect(within(satir).getByTitle('Düzenleyen: Deneme Düzenleyen, 02.12.2026 10:30')).toBeTruthy();
    expect(within(screen.getByText('Mehmet Deneme').closest('tr')!).getAllByRole('cell').at(-2)!.textContent).toBe('—');
  });

  it('kisiler.rol-yonet yoksa düğme görünmez (liste geldikten ve oturum çözüldükten sonra bakılır)', async () => {
    const istekler = sunucuKur({ kullanici: OKUYUCU });
    ac();
    await screen.findByText('Ayşe Deneme');
    await waitFor(() => expect(istekler.map((i) => i.yol)).toContain('/oturum'));
    await new Promise((coz) => setTimeout(coz, 20));
    expect(screen.queryByRole('button', { name: /rollerini düzenle/ })).toBeNull();
    expect(istekler.map((i) => i.yol)).not.toContain('/roller');
  });

  it('kisiler.rol-yonet varsa her kişi için düğme görünür', async () => {
    sunucuKur({ kullanici: YONETICI });
    ac();
    await screen.findByText('Ayşe Deneme');
    expect(await screen.findByRole('button', { name: 'Ayşe Deneme rollerini düzenle' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mehmet Deneme rollerini düzenle' })).toBeTruthy();
  });

  it('İK\'ya bağlı kişide ad, sicil no ve görev salt okunur; çıkış tarihi ipucunda (1302 a, 1315)', async () => {
    const IKLI: KisiOzeti = { ...AYSE, sicilNo: 'S-1', gorev: 'Ayarcı', ozlukIk: true, ozlukCikisTarihi: '2026-11-30' };
    sunucuKur({ kullanici: YAZAR, kisiler: [IKLI, MEHMET] });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Ayşe Deneme düzenle' }));
    const pencere = within(await screen.findByRole('dialog'));
    for (const etiket of ['Ad', 'Sicil no', 'Görev']) expect((pencere.getByLabelText(etiket, { exact: false }) as HTMLInputElement).readOnly).toBe(true);
    expect(pencere.getByText(/İK personel kartından gelir.*Çıkış: 2026-11-30/)).toBeTruthy();
  });

  it('1878 a: hesabı olup İK kartına bağlı olmayan aktif kişi işaretlenir; İK\'ya bağlı ve hesapsız kişi işaretlenmez', async () => {
    sunucuKur({ kullanici: OKUYUCU, kisiler: [AYSE, { ...MEHMET, aktif: true }, { ...AYSE, id: 12, ad: 'Veli Deneme', ozlukIk: true }] });
    ac();
    await screen.findByText('Veli Deneme');
    const satir = (ad: string) => screen.getByText(ad).closest('tr') as HTMLElement;
    expect(within(satir('Ayşe Deneme')).getByText('İK kartı yok')).toBeTruthy();
    expect(within(satir('Mehmet Deneme')).queryByText('İK kartı yok')).toBeNull();
    expect(within(satir('Veli Deneme')).queryByText('İK kartı yok')).toBeNull();
  });

  it('İK\'ya bağlı olmayan kişide alanlar düzenlenir', async () => {
    sunucuKur({ kullanici: YAZAR });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Ayşe Deneme düzenle' }));
    const pencere = within(await screen.findByRole('dialog'));
    for (const etiket of ['Ad', 'Sicil no', 'Görev']) expect((pencere.getByLabelText(etiket, { exact: false }) as HTMLInputElement).readOnly).toBe(false);
    expect(pencere.queryByText(/İK personel kartından gelir/)).toBeNull();
  });

  it('KIS-3: korumalı satırda düzenle, pasife al ve aktif yap düğmesi yok; ötekinde var', async () => {
    const KORUMALI: KisiOzeti = { ...AYSE, id: 12, ad: 'Veli Deneme', korumali: true, roller: [{ id: 3, ad: 'Yönetici', yonetici: null }] };
    const KORUMALI_PASIF: KisiOzeti = { ...MEHMET, id: 13, ad: 'Zeki Deneme', korumali: true };
    sunucuKur({ kullanici: YAZAR, kisiler: [AYSE, KORUMALI, KORUMALI_PASIF, MEHMET] });
    ac();
    expect(await screen.findByRole('button', { name: 'Ayşe Deneme düzenle' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ayşe Deneme pasife al' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mehmet Deneme yeniden aktif yap' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Veli Deneme düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Veli Deneme pasife al' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zeki Deneme düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zeki Deneme yeniden aktif yap' })).toBeNull();
  });

  it('KIS-7: arama ve durum süzgeci listeyi daraltır; sonuç yoksa boş iletisi', async () => {
    sunucuKur({ kullanici: OKUYUCU });
    ac();
    await screen.findByText('Ayşe Deneme');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: 'AYSE' } });
    expect(screen.queryByText('Mehmet Deneme')).toBeNull();
    expect(screen.getByText('Ayşe Deneme')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Pasif/ }));
    expect(screen.queryByText('Ayşe Deneme')).toBeNull();
    expect(screen.getByText('Mehmet Deneme')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: 'yok böyle' } });
    expect(screen.getByText('Bu aramada kişi yok')).toBeTruthy();
  });

  it('KIS-7: aynı adla ikinci kişi eklenirken uyarılır, kayıt engellenmez', async () => {
    sunucuKur({ kullanici: YAZAR });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Kişi ekle' }));
    const pencere = within(await screen.findByRole('dialog'));
    fireEvent.change(pencere.getByLabelText('Ad', { exact: false }), { target: { value: '  ayşe  deneme ' } });
    expect(pencere.getByText(/Bu adla kayıtlı kişi var: Ayşe Deneme/)).toBeTruthy();
    expect((pencere.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('atama: seçilen rol sunucuya gider, liste yeni rolle güncellenir, seçeneklerden düşer', async () => {
    const istekler = sunucuKur({
      kullanici: YONETICI,
      yazma: () => json(200, { ...AYSE, roller: [...AYSE.roller, { id: 1, ad: 'Depo', yonetici: false }] } satisfies KisiOzeti),
    });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Ayşe Deneme rollerini düzenle' }));
    const pencere = within(await screen.findByRole('dialog'));
    const secim = await pencere.findByLabelText('Atanacak rol');
    expect((pencere.getByRole('button', { name: 'Ata' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(secim).queryByRole('option', { name: 'Operatör' })).toBeNull();

    fireEvent.change(secim, { target: { value: '1' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Ata' }));

    await pencere.findByRole('button', { name: 'Depo rolünü al' });
    expect(istekler.find((i) => i.yol === '/kisiler/10/rol-ata')?.govde).toEqual({ rolId: 1, surum: 1 });
    expect(within(secim).queryByRole('option', { name: 'Depo' })).toBeNull();
    expect(await screen.findByText('Rol atandı.')).toBeTruthy();
  });

  it('alma: rol sunucuya gider ve satırdan kalkar', async () => {
    const istekler = sunucuKur({
      kullanici: YONETICI,
      yazma: () => json(200, { ...AYSE, roller: [] } satisfies KisiOzeti),
    });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Ayşe Deneme rollerini düzenle' }));
    const pencere = within(await screen.findByRole('dialog'));
    fireEvent.click(await pencere.findByRole('button', { name: 'Operatör rolünü al' }));

    await waitFor(() => expect(pencere.queryByRole('button', { name: 'Operatör rolünü al' })).toBeNull());
    expect(istekler.find((i) => i.yol === '/kisiler/10/rol-al')?.govde).toEqual({ rolId: 2, surum: 1 });
    expect(await pencere.findByText('Bu kişinin rolü yok.')).toBeTruthy();
    expect(await screen.findByText('Rol alındı.')).toBeTruthy();
  });

  it('sunucu reddederse sunucunun iletisi gösterilir ve rol yerinde kalır', async () => {
    const red = { kod: 'GECERSIZ', mesaj: 'Girişi olan kişinin en az bir rolü olmalı.' } satisfies HataGovdesi;
    sunucuKur({ kullanici: YONETICI, yazma: () => json(422, red) });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Ayşe Deneme rollerini düzenle' }));
    const pencere = within(await screen.findByRole('dialog'));
    fireEvent.click(await pencere.findByRole('button', { name: 'Operatör rolünü al' }));

    expect((await screen.findByRole('alert')).textContent).toBe(red.mesaj);
    expect(pencere.getByRole('button', { name: 'Operatör rolünü al' })).toBeTruthy();
  });

  const BEN: KisiOzeti = {
    id: YONETICI.id, ad: 'Deneme Yönetici', aktif: true, girisVar: true, kullaniciAdi: 'deneme.yonetici', pinVar: false, sicilNo: null, gorev: null, surum: 1, ozlukIk: false, ozlukCikisTarihi: null, korumali: false,
    roller: [{ id: 2, ad: 'Operatör', yonetici: false }, { id: 4, ad: 'Rol Yönetimi', yonetici: false }],
  };
  const sayac = (istekler: { yol: string }[], yol: string) => istekler.filter((i) => i.yol === yol).length;

  it('kendi rolü değişen kullanıcıda oturum yeniden okunur; düğmeler yeni işlemlere göre çizilir', async () => {
    let rolAlindi = false;
    const istekler = sunucuKur({
      kullanici: () => (rolAlindi ? OKUYUCU : YONETICI),
      kisiler: [BEN, AYSE],
      yazma: () => {
        rolAlindi = true;
        return json(200, { ...BEN, roller: [BEN.roller[0]!] } satisfies KisiOzeti);
      },
    });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Deneme Yönetici rollerini düzenle' }));
    const pencere = within(await screen.findByRole('dialog'));
    await waitFor(() => expect(sayac(istekler, '/oturum')).toBe(1));
    fireEvent.click(await pencere.findByRole('button', { name: 'Rol Yönetimi rolünü al' }));

    await waitFor(() => expect(sayac(istekler, '/oturum')).toBe(2));
    await waitFor(() => expect(screen.queryByRole('button', { name: /rollerini düzenle/ })).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('başkasının rolü değişince oturum yeniden okunmaz; düğmeler yerinde kalır', async () => {
    const istekler = sunucuKur({
      kullanici: YONETICI,
      kisiler: [BEN, AYSE],
      yazma: () => json(200, { ...AYSE, roller: [] } satisfies KisiOzeti),
    });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Ayşe Deneme rollerini düzenle' }));
    const pencere = within(await screen.findByRole('dialog'));
    fireEvent.click(await pencere.findByRole('button', { name: 'Operatör rolünü al' }));
    await pencere.findByText('Bu kişinin rolü yok.');
    await new Promise((coz) => setTimeout(coz, 30));

    expect(sayac(istekler, '/oturum')).toBe(1);
    expect(screen.getByRole('button', { name: 'Deneme Yönetici rollerini düzenle' })).toBeTruthy();
  });

  describe('bayraklı rol alma onayı', () => {
    const MUDUR: KisiOzeti = {
      id: 12, ad: 'Veli Deneme', aktif: true, girisVar: true, kullaniciAdi: 'veli.deneme', pinVar: false, sicilNo: null, gorev: null, surum: 1, ozlukIk: false, ozlukCikisTarihi: null, korumali: false,
      roller: [{ id: 3, ad: 'Yönetici', yonetici: true }, { id: 2, ad: 'Operatör', yonetici: false }],
    };
    const ONAY = 'Rol alınsın mı?';
    const alinan = (istekler: { yol: string }[]) => istekler.filter((i) => i.yol.endsWith('/rol-al'));

    async function bayrakliyiAl(istekler: { yol: string }[]) {
      fireEvent.click(await screen.findByRole('button', { name: 'Veli Deneme rollerini düzenle' }));
      const pencere = within(await screen.findByRole('dialog'));
      fireEvent.click(await pencere.findByRole('button', { name: 'Yönetici rolünü al' }));
      const onay = within(await screen.findByRole('dialog', { name: ONAY }));
      expect(alinan(istekler)).toHaveLength(0);
      return { pencere, onay };
    }

    it('bayraklı rolde onay penceresi çıkar; vazgeçilirse istek gitmez, rol kalır', async () => {
      const istekler = sunucuKur({ kullanici: YONETICI, kisiler: [MUDUR], yazma: () => json(200, MUDUR) });
      ac();
      const { pencere, onay } = await bayrakliyiAl(istekler);
      expect(onay.getByText('Bu rol bütün yetkileri verir. Veli Deneme kişisinden alınsın mı?')).toBeTruthy();

      fireEvent.click(onay.getByRole('button', { name: 'Vazgeç' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: ONAY })).toBeNull());
      expect(alinan(istekler)).toHaveLength(0);
      expect(pencere.getByRole('button', { name: 'Yönetici rolünü al' })).toBeTruthy();
    });

    it('onaylanınca istek gider ve rol alınır', async () => {
      const istekler = sunucuKur({
        kullanici: YONETICI,
        kisiler: [MUDUR],
        yazma: () => json(200, { ...MUDUR, roller: [MUDUR.roller[1]!] } satisfies KisiOzeti),
      });
      ac();
      const { pencere, onay } = await bayrakliyiAl(istekler);
      fireEvent.click(onay.getByRole('button', { name: 'Rolü al' }));

      await waitFor(() => expect(alinan(istekler)).toHaveLength(1));
      expect(alinan(istekler)[0]).toMatchObject({ yol: '/kisiler/12/rol-al', govde: { rolId: 3, surum: 1 } });
      await waitFor(() => expect(pencere.queryByRole('button', { name: 'Yönetici rolünü al' })).toBeNull());
      await waitFor(() => expect(screen.queryByRole('dialog', { name: ONAY })).toBeNull());
    });

    it('bayraksız rolde pencere çıkmaz, tek dokunuşla alınır', async () => {
      const istekler = sunucuKur({
        kullanici: YONETICI,
        kisiler: [MUDUR],
        yazma: () => json(200, { ...MUDUR, roller: [MUDUR.roller[0]!] } satisfies KisiOzeti),
      });
      ac();
      fireEvent.click(await screen.findByRole('button', { name: 'Veli Deneme rollerini düzenle' }));
      const pencere = within(await screen.findByRole('dialog'));
      fireEvent.click(await pencere.findByRole('button', { name: 'Operatör rolünü al' }));

      await waitFor(() => expect(alinan(istekler)).toHaveLength(1));
      expect(screen.queryByRole('dialog', { name: ONAY })).toBeNull();
    });
  });

  it('sunucuya ulaşılamazsa nedeni ve yeniden denemeyi yazar', async () => {
    sunucuKur({ kullanici: YONETICI, yazma: () => { throw new TypeError('Failed to fetch'); } });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Ayşe Deneme rollerini düzenle' }));
    const pencere = within(await screen.findByRole('dialog'));
    fireEvent.click(await pencere.findByRole('button', { name: 'Operatör rolünü al' }));
    expect((await screen.findByRole('alert')).textContent).toBe(ULASILAMADI_ILETISI);
  });

  describe('Ctrl K isteği (kart #1236)', () => {
    // Zorunlu alanın etiketi yıldızla biter; ad baştan eşlenir.
    const etiketli = (ad: string) => new RegExp(`^${ad}`);
    const YAZAR: Kullanici = { id: 3, ad: 'Deneme Yazar', islemler: ['kisiler.oku', 'kisiler.yaz', 'sayfa.personel'] };

    it('?kisi=<id> yazabilene o kişinin düzenleme formunu dolu açar', async () => {
      sunucuKur({ kullanici: YAZAR, kisiler: [{ ...AYSE, sicilNo: 'S-1', gorev: 'Tornacı' }, MEHMET] });
      ac('/personel?kisi=10');
      const pencere = within(await screen.findByRole('dialog', { name: 'Düzenle: Ayşe Deneme' }));
      expect((pencere.getByLabelText(etiketli('Ad')) as HTMLInputElement).value).toBe('Ayşe Deneme');
      expect((pencere.getByLabelText(etiketli('Sicil no')) as HTMLInputElement).value).toBe('S-1');
      expect((pencere.getByLabelText(etiketli('Görev')) as HTMLInputElement).value).toBe('Tornacı');
    });

    it('5295: form açıkken öteki kişiye geçince onun alanları gelir, ilk kişininki ona kaydedilmez', async () => {
      const istekler = sunucuKur({ kullanici: YAZAR, kisiler: [{ ...AYSE, sicilNo: 'S-1', gorev: 'Tornacı' }, { ...MEHMET, sicilNo: 'S-2' }] });
      ac('/personel?kisi=10', '/personel?kisi=11');
      await screen.findByRole('dialog', { name: 'Düzenle: Ayşe Deneme' });
      fireEvent.click(screen.getByText('öteki kişi'));
      const pencere = within(await screen.findByRole('dialog', { name: 'Düzenle: Mehmet Deneme' }));
      fireEvent.click(pencere.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => { expect(istekler.filter((i) => i.govde !== undefined)).toEqual([{ yol: '/kisiler/11/duzenle', govde: { ad: 'Mehmet Deneme', sicilNo: 'S-2', gorev: '', surum: 1 } }]); });
    });

    it('5295: hesap penceresi açıkken öteki kişiye geçince kullanıcı adı önerisi ve seçilen rol yenilenir', async () => {
      const veli = { ...MEHMET, id: 12, ad: 'Veli Deneme' };
      sunucuKur({ kullanici: YONETICI, kisiler: [MEHMET, veli] });
      ac('/personel?kisi=11&hesap=1', '/personel?kisi=12&hesap=1');
      const pencere = async (ad: string) => within(await screen.findByRole('dialog', { name: new RegExp(ad) }));
      const ilk = await pencere('Mehmet Deneme');
      await ilk.findByRole('option', { name: 'Depo' });
      fireEvent.change(ilk.getByLabelText(etiketli('Rol')), { target: { value: '1' } });
      expect((ilk.getByLabelText(etiketli('Kullanıcı adı')) as HTMLInputElement).value).toBe('mehmet.deneme');
      fireEvent.click(screen.getByText('öteki kişi'));
      const oteki = await pencere('Veli Deneme');
      expect((oteki.getByLabelText(etiketli('Kullanıcı adı')) as HTMLInputElement).value).toBe('veli.deneme');
      expect((oteki.getByLabelText(etiketli('Rol')) as HTMLSelectElement).value).toBe('');
    });

    it('?yeni=1 boş kişi formunu açar', async () => {
      sunucuKur({ kullanici: YAZAR });
      ac('/personel?yeni=1');
      const pencere = within(await screen.findByRole('dialog', { name: 'Kişi ekle' }));
      expect((pencere.getByLabelText(etiketli('Ad')) as HTMLInputElement).value).toBe('');
    });

    it('reddedilen: yazamayana pencere açılmaz, liste görünür', async () => {
      sunucuKur({ kullanici: OKUYUCU });
      ac('/personel?kisi=10');
      await screen.findByText('Ayşe Deneme');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      cleanup();
      sunucuKur({ kullanici: OKUYUCU });
      ac('/personel?yeni=1');
      await screen.findByText('Ayşe Deneme');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    // 1878 a: İK'da açılan kişinin "Giriş hesabı aç" bağlantısı.
    it('?kisi=<id>&hesap=1 rol yönetene girişsiz kişinin hesap penceresini açar', async () => {
      sunucuKur({ kullanici: YONETICI, kisiler: [AYSE, { ...MEHMET, aktif: true, ozlukIk: true }] });
      ac('/personel?kisi=11&hesap=1');
      expect(await screen.findByRole('dialog', { name: 'Hesap aç: Mehmet Deneme' })).toBeTruthy();
    });

    it('reddedilen: rol yönetmeyene ve hesabı olan kişide hesap penceresi açılmaz', async () => {
      sunucuKur({ kullanici: OKUYUCU });
      ac('/personel?kisi=11&hesap=1');
      await screen.findByText('Mehmet Deneme');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      cleanup();
      sunucuKur({ kullanici: YONETICI });
      ac('/personel?kisi=10&hesap=1');
      await screen.findByText('Ayşe Deneme');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('bilinmeyen kişide pencere açılmaz', async () => {
      sunucuKur({ kullanici: YAZAR });
      ac('/personel?kisi=999');
      await screen.findByText('Ayşe Deneme');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('KIS-8: eski ?gorunum=matris bağlantısı rol yöneteni Ayarlar > Yetki ve güvenlik bölümüne götürür; ötekinde liste kalır', async () => {
      sunucuKur({ kullanici: YONETICI });
      ac('/personel?gorunum=matris');
      expect(await screen.findByText('Yetkiler sayfası')).toBeTruthy();
      cleanup();
      vi.unstubAllGlobals();

      sunucuKur({ kullanici: OKUYUCU });
      ac('/personel?gorunum=matris');
      await screen.findByText('Ayşe Deneme');
      expect(screen.queryByText('Yetkiler sayfası')).toBeNull();
    });

    it('KIS-8: Personel\'de yetki matrisi sekmesi yok; rol yönetene Yetkiler bağlantısı var, ötekine yok', async () => {
      sunucuKur({ kullanici: YONETICI });
      ac();
      await screen.findByText('Ayşe Deneme');
      expect(screen.queryByRole('tab', { name: /Yetki matrisi/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Yetkiler' }));
      expect(await screen.findByText('Yetkiler sayfası')).toBeTruthy();
      cleanup();
      vi.unstubAllGlobals();

      sunucuKur({ kullanici: OKUYUCU });
      ac();
      await screen.findByText('Ayşe Deneme');
      expect(screen.queryByRole('button', { name: 'Yetkiler' })).toBeNull();
    });
  });
});
