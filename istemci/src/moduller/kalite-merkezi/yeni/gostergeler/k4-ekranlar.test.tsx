import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmTedarikciHataliParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { TdListeCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { ayEkle, bugun } from '../kurallar.ts';
import { kayitYazmalari, kmAc, MUAYENECI, MUHENDIS, OKUYAN, YONETICI } from '../test-ortak.tsx';

// K4 ekranları: görünüm ve yetkiye göre gizleme (229 a, 260 a, 261 a). Veri uydurmadır.
// jsdom tuval çizmez; grafik kurulmaz, ekranın kendisi sınanır.
beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const BUGUN = bugun();
const TED = { _id: 's1', kod: 'TED-001', ad: 'Deneme Tedarik', kaliteSkor: 90, teslimatSkor: 80, onay: 'Onaylı' };
const CIHAZ = { _id: 'd1', kod: 'CHZ-001', ad: 'Deneme Kumpas', sonKal: ayEkle(BUGUN, -13), periyot: 12, gecmis: [{ tarih: ayEkle(BUGUN, -13), sonuc: 'Uygun', sertifika: 'S-1' }] };
const BELGE = { _id: 'b1', ad: 'sertifika.pdf', tur: 'Malzeme sertifikası', mime: 'application/pdf', assetId: 'fabc', tarih: BUGUN, bagli: { col: 'sup', id: 's1', no: 'TED-001' } };

describe('Ölçü aletleri: kaydı görmeyen kişi', () => {
  it('salt okunur: düzenleme yok; satır ve düğme geçmişi açar', async () => {
    kmAc('cihazlar', YONETICI, { dev: [CIHAZ] });
    expect(await screen.findByText('CHZ-001')).toBeTruthy();
    expect(screen.getAllByText('Süresi doldu').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Düzenle|Sil|Cihaz ekle/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Geçmiş/ }));
    const p = await screen.findByRole('dialog');
    expect(within(p).getByText('S-1')).toBeTruthy();
    fireEvent.click(within(p).getAllByRole('button').at(0)!);
    fireEvent.click(screen.getByText('CHZ-001'));
    expect(within(await screen.findByRole('dialog')).getByText('S-1')).toBeTruthy();
  });
});

describe('Tedarikçi karnesi', () => {
  it('satır herkese pencereyi açar; düzenleme ve silme pencerededir, silme onay ister', async () => {
    const { yazmalar } = kmAc('tedarikciler', YONETICI, { sup: [TED] });
    expect(screen.queryByRole('button', { name: /^(Düzenle|Sil)$/ })).toBeNull();
    fireEvent.click(await screen.findByText('Deneme Tedarik'));
    const p = await screen.findByRole('dialog', { name: /Deneme Tedarik/ });
    expect(within(p).getByRole('button', { name: 'Düzenle' })).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Sil' }));
    expect(yazmalar).toHaveLength(0);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kaydı sil' })).getByRole('button', { name: 'Sil' }));
    await waitFor(() => expect(yazmalar.some((y) => y.yol === '/kalite-merkezi/kayitlar/sup/s1/sil')).toBe(true));
  });

  it('mühendis yazar ama silemez; muayeneci ve okuyan yalnız görür', async () => {
    for (const [k, yazar] of [[MUHENDIS, true], [MUAYENECI, false], [OKUYAN, false]] as const) {
      kmAc('tedarikciler', k, { sup: [TED] });
      fireEvent.click(await screen.findByText('Deneme Tedarik'));
      const p = await screen.findByRole('dialog', { name: /Deneme Tedarik/ });
      expect(within(p).queryByRole('button', { name: 'Düzenle' }) !== null).toBe(yazar);
      expect(within(p).queryByRole('button', { name: 'Sil' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Tedarikçi ekle' }) !== null).toBe(yazar);
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it('puanı girilmemiş tedarikçi C görünmez; riski olan üsttedir; arama kategori ve sertifikada da arar', async () => {
    kmAc('tedarikciler', OKUYAN, { sup: [
      { _id: 's1', kod: 'ORN-1', ad: 'ORN Puansız', kategori: 'Kaplama' }, { _id: 's2', kod: 'ORN-2', ad: 'ORN Süresi dolan', kaliteSkor: 90, teslimatSkor: 80, sertBitis: ayEkle(BUGUN, -1), serts: ['NADCAP'] },
    ] });
    await screen.findByText('ORN Puansız');
    const satirlar = within(screen.getByRole('table', { name: 'Tedarikçi karnesi' })).getAllByRole('row').slice(1);
    expect(satirlar.map((x) => /ORN (Puansız|Süresi dolan)/.exec(x.textContent ?? '')?.[1])).toEqual(['Süresi dolan', 'Puansız']);
    expect(within(satirlar[0]!).getByText('A')).toBeTruthy();
    expect(within(satirlar[0]!).getByText('Sertifika süresi dolmuş')).toBeTruthy();
    expect(within(satirlar[1]!).queryByText('C')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tedarikçilerde ara' }), { target: { value: 'nadcap' } });
    await waitFor(() => { expect(screen.queryByText('ORN Puansız')).toBeNull(); });
    expect(screen.getByText('ORN Süresi dolan')).toBeTruthy();
  });

  it('bağlantıdaki tedarikçi yazamayana da açılır; silinmişse söylenir', async () => {
    kmAc('tedarikciler?ac=s1', OKUYAN, { sup: [TED] });
    expect(await screen.findByRole('dialog', { name: /Deneme Tedarik/ })).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    kmAc('tedarikciler?ac=yok', OKUYAN, { sup: [TED] });
    expect(await screen.findByText('Bu kayıt artık yok.')).toBeTruthy();
  });

  it('PPM alınanı olmayan tedarikçide boştur, sıfır yazılmaz', async () => {
    kmAc('tedarikciler', OKUYAN, { sup: [TED, { _id: 's2', kod: 'ORN-2', ad: 'ORN alınan var', firmaId: 8 }], ncr: [{ _id: 'n2', no: 'NCR-2', tedarikci: 's1', tarih: BUGUN, miktar: 3, durum: 'Açık' }] },
      { uc: (_y, yol) => (yol === '/kalite-merkezi/tedarikci-hatali-parca' ? new Response(JSON.stringify({ firmalar: [{ firmaId: 8, lot: 1, gelen: 200, hatali: 1, milyonda: 5000 }] } satisfies KmTedarikciHataliParcaCevabi)) : null) });
    const ppm = async (ad: string) => {
      fireEvent.click(await screen.findByText(ad));
      const p = within(await screen.findByRole('dialog', { name: new RegExp(ad) }));
      const metin = p.getByText('PPM (12 ay)').nextElementSibling?.textContent;
      fireEvent.click(p.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
      return metin;
    };
    // Oran kayıtlardan ayrı bir istekle gelir.
    await screen.findAllByText('5.000');
    expect(await ppm('ORN alınan var')).toBe('5.000');
    expect(await ppm('Deneme Tedarik')).toBe('—');
  });

  it('değerlendirme durumu firma bağıyla gelir; bağsız kayıtta boştur', async () => {
    const firma = { id: 7, kod: null, ad: 'Deneme Tedarik', durum: 'sartli_onayli', kaynak: null, ilkPuan: null, anlikPuan: null, sonrakiDegerlendirme: null, dfBitis: null, belgeBitis: null, uyarilar: [] } satisfies TdListeCevabi['firmalar'][number];
    kmAc('tedarikciler', OKUYAN, { sup: [{ ...TED, firmaId: 7 }, { _id: 's2', kod: 'ORN-2', ad: 'ORN bağsız', onay: 'Onaylı' }] },
      { uc: (_y, yol) => (yol === '/kalite-merkezi/tedarikci-degerlendirmeleri' ? new Response(JSON.stringify({ firmalar: [firma] } satisfies TdListeCevabi)) : null) });
    const satir = (ad: string) => within(screen.getByText(ad).closest('tr')!);
    await screen.findByText('Deneme Tedarik');
    expect(await satir('Deneme Tedarik').findByText('Şartlı onaylı')).toBeTruthy();
    expect(satir('ORN bağsız').queryByText(/onaylı/i)).toBeNull();
  });

  it('"yeni" bağlantısı yazana formu açar, yazamayana açmaz', async () => {
    kmAc('tedarikciler?ac=yeni', MUHENDIS, { sup: [TED] });
    expect(await screen.findByLabelText(/Firma adı/)).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    kmAc('tedarikciler?ac=yeni', OKUYAN, { sup: [TED] });
    await screen.findByText('Deneme Tedarik');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByLabelText(/Firma adı/)).toBeNull();
  });

  it('yeni tedarikçi formu kaydeder', async () => {
    const { yazmalar } = kmAc('tedarikciler', MUHENDIS, {});
    fireEvent.click(await screen.findByRole('button', { name: /Tedarikçi ekle/ }));
    fireEvent.change(await screen.findByLabelText(/Firma adı/), { target: { value: 'Deneme Yeni' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(kayitYazmalari(yazmalar, 'sup')).toHaveLength(1));
    expect(kayitYazmalari(yazmalar, 'sup')[0]?.govde).toMatchObject({ govde: { kod: 'TED-001', ad: 'Deneme Yeni' } });
  });
});

describe('Tedarikçi hatalı parça oranı (5682)', () => {
  const HATALI = { firmalar: [{ firmaId: 7, lot: 2, gelen: 100, hatali: 2, milyonda: 20000 }, { firmaId: 8, lot: 1, gelen: 300, hatali: 0, milyonda: 0 }] };
  const uc = (govde: unknown, durum = 200) => ({ uc: (_y: string, yol: string) => (yol === '/kalite-merkezi/tedarikci-hatali-parca' ? new Response(JSON.stringify(govde), { status: durum }) : null) });
  const SUP = [{ ...TED, firmaId: 7 }, { _id: 's2', kod: 'TED-002', ad: 'Deneme Sıfır', firmaId: 8 }, { _id: 's3', kod: 'TED-003', ad: 'Deneme Gelmeyen', firmaId: 9 }, { _id: 's4', kod: 'TED-004', ad: 'Deneme Bağsız' }];
  const NCR = { _id: 'n', no: 'NCR-1', tarih: BUGUN, durum: 'Açık', ciddiyet: 'Kritik', tedarikci: 's3', miktar: 50 };
  const sayilar = async () => (await screen.findByLabelText('Öteki sayılar')).textContent;

  it('karne firma başına sunucunun oranını gösterir; geleni olmayan ve firmasız tedarikçide boştur, 0 yazılmaz', async () => {
    kmAc('tedarikciler', OKUYAN, { sup: SUP, ncr: [NCR] }, uc(HATALI));
    await screen.findByText('20.000');
    const sutun = screen.getAllByRole('columnheader').findIndex((h) => (h.textContent ?? '').includes('PPM'));
    const oran = (ad: string) => within(screen.getByText(ad).closest('tr')!).getAllByRole('cell')[sutun]!.textContent;
    expect([oran('Deneme Tedarik'), oran('Deneme Sıfır')]).toEqual(['20.000', '0']);
    expect([oran('Deneme Gelmeyen'), oran('Deneme Bağsız')].some((m) => /\d/.test(m ?? ''))).toBe(false);
  });

  it('gösterge gelenlerin toplamını yazar; gelen yoksa "veri yok", okunamazsa söyler', async () => {
    kmAc('gostergeler', OKUYAN, { sup: SUP, ncr: [NCR] }, uc(HATALI));
    await waitFor(async () => { expect(await sayilar()).toContain('5.000Tedarikçi PPM2 hatalı / 400 gelen, son 12 ay'); });
    cleanup();
    kmAc('gostergeler', OKUYAN, { sup: SUP, ncr: [NCR] }, uc({ firmalar: [] }));
    await waitFor(async () => { expect(await sayilar()).toContain('—Tedarikçi PPMVeri yok, son 12 ay'); });
    cleanup();
    kmAc('gostergeler', OKUYAN, { sup: SUP }, uc({ kod: 'SUNUCU', mesaj: 'x' }, 403));
    await waitFor(async () => { expect(await sayilar()).toContain('—Tedarikçi PPMOkunamadı'); }, { timeout: 5000 });
  });
});

describe('Belgeler', () => {
  it('yazan yükler; okuyan yükleyemez', async () => {
    kmAc('belgeler', MUAYENECI, { belge: [BELGE], sup: [TED] });
    expect((await screen.findAllByText('sertifika.pdf')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Yeni kayıt' }));
    expect(await screen.findByRole('menuitem', { name: 'Belge yükle' })).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    kmAc('belgeler', OKUYAN, { belge: [BELGE], sup: [TED] });
    await screen.findAllByText('sertifika.pdf');
    expect(screen.queryByRole('button', { name: 'Yeni kayıt' })).toBeNull();
  });

  it('belge silme mühendiste var, muayenecide yok (260 a)', async () => {
    kmAc('belgeler', MUHENDIS, { belge: [BELGE], sup: [TED] });
    fireEvent.click((await screen.findAllByText('sertifika.pdf'))[0]!);
    expect(within(await screen.findByRole('dialog')).getByRole('button', { name: /Sil/ })).toBeTruthy();
    cleanup();
    vi.unstubAllGlobals();
    kmAc('belgeler', MUAYENECI, { belge: [BELGE], sup: [TED] });
    fireEvent.click((await screen.findAllByText('sertifika.pdf'))[0]!);
    expect(within(await screen.findByRole('dialog')).queryByRole('button', { name: /Sil/ })).toBeNull();
  });
});

describe('Kalite göstergeleri', () => {
  const NCR = { _id: 'n', no: 'NCR-1', tarih: BUGUN, durum: 'Açık', ciddiyet: 'Kritik', hataTipi: 'Boyutsal' };
  it('sayı kartı arkasındaki süzülmüş listeyi açar', async () => {
    for (const [ad, yer] of [['Açık uygunsuzluk', '/kalite-merkezi/uygunsuzluklar'], ['Karar bekleyen', '/kalite-merkezi/uygunsuzluklar?suzgec=karar'], ['Geciken DÖF', '/kalite-merkezi/uygunsuzluklar?suzgec=geciken'], ['Muayene kabul oranı', '/kalite-merkezi/kayitlar?suzgec=muayene']] as const) {
      kmAc('gostergeler', OKUYAN, { ncr: [NCR] });
      const kart = await screen.findByRole('link', { name: new RegExp(`^${ad}`) });
      expect(kart.getAttribute('href')).toBe(yer);
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it('dönem adreste durur ve kartların dönemini değiştirir; karne aynı sayfadadır', async () => {
    kmAc('gostergeler', OKUYAN, { sup: [TED], insp: [{ _id: 'i1', no: 'MUA-1', tur: 'Final', tarih: ayEkle(BUGUN, -2), sonuc: 'Kabul' }] });
    expect(await screen.findByRole('link', { name: /Muayene kabul oranı.*Son 90 gün, 1 muayene/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Son 30 gün' }));
    expect(await screen.findByRole('link', { name: /Muayene kabul oranı.*Veri yok.*Son 30 gün, 0 muayene/ })).toBeTruthy();
    expect(screen.getByText('Deneme Tedarik')).toBeTruthy();
    expect(screen.getByText('Öteki grafikler')).toBeTruthy();
  });
});

describe('Listelerin "…" menüsü', () => {
  const menuAc = async () => { fireEvent.click(await screen.findByTitle('Tablo seçenekleri')); };
  it.each(['', 'uygunsuzluklar', 'parcalar', 'kayitlar', 'gostergeler'])('%s: terimler, resim işaretleri ve büyük yazı menüdedir, ayrı düğme yoktur', async (gorunum) => {
    kmAc(gorunum, OKUYAN, {});
    await menuAc();
    expect(screen.queryByRole('button', { name: 'Büyük yazı' })).toBeNull();
    fireEvent.click(await screen.findByText('Kalite terimleri'));
    const terimler = await screen.findByRole('dialog', { name: 'Kalite terimleri' });
    fireEvent.change(within(terimler).getByLabelText('Terim ara'), { target: { value: 'Cpk' } });
    expect(within(terimler).queryByText('AQL')).toBeNull();
    fireEvent.click(within(terimler).getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    await menuAc();
    fireEvent.click(await screen.findByText('Resim işaretleri ve bayraklar'));
    expect(within(await screen.findByRole('dialog', { name: 'Resim işaretleri ve bayraklar' })).getByText('Düzlemsellik')).toBeTruthy();
  });

  it('büyük yazı açılıp kapanır', async () => {
    kmAc('kayitlar', OKUYAN, {});
    await menuAc();
    fireEvent.click(await screen.findByText('Büyük yazı ve düğme'));
    expect(document.querySelector('.tc-km-atolye')).toBeTruthy();
    await menuAc();
    fireEvent.click(await screen.findByText('Büyük yazıyı kapat'));
    expect(document.querySelector('.tc-km-atolye')).toBeNull();
  });
});
