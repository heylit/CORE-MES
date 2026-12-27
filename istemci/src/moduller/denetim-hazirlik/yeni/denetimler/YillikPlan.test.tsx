import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { DenetciKademeleriCevabi, DenetimPlani, DenetimPlanlariCevabi, KademeYazGovdesi } from '#paylasilan/sozlesme/denetim-plani.ts';
import type { IcDenetimlerCevabi } from '#paylasilan/sozlesme/ic-denetimler.ts';
import { baglamlaAc, sahteSunucu, YONETICI } from '../test-ortak.tsx';
import { IcDenetimler } from './index.tsx';

afterEach(() => { cleanup(); sessionStorage.clear(); vi.unstubAllGlobals(); });

const BEN = { id: 5, ad: 'Deneme Yönetici' };
const BASKASI = { id: 6, ad: 'Deneme Başkası' };
const satir = (denetimId: number, planTarihi: string, ek: Partial<DenetimPlani['satirlar'][number]> = {}): DenetimPlani['satirlar'][number] =>
  ({ denetimId, no: `D-${String(denetimId)}`, bolum: 'Örnek Depo', liste: 'Örnek liste', denetci: BASKASI, planTarihi, ...ek });
const ONAY = { sira: 1, kisi: BEN, zaman: '2030-01-12T10:00:00+03:00', satirlar: [satir(1, '2030-03-01')] };
const PLAN: DenetimPlani = { yil: 2030, ozet: 'a'.repeat(64), satirlar: [satir(1, '2030-03-01')], onaylar: [], fark: [], engel: null };
const ONAYLAYAN: typeof YONETICI = { ...YONETICI, islemler: [...YONETICI.islemler, 'denetim-hazirlik.plan-onayla'] };

function sunucu(planlar: DenetimPlani[], s: { onaylayan?: boolean; yazabilir?: boolean; onayla?: (plan: DenetimPlani[], ozet: string) => { durum: number; govde: unknown } | null } = {}) {
  let plan = planlar;
  let kademeler: DenetciKademeleriCevabi = {
    bugun: '2030-01-15', kisiler: [BEN, BASKASI],
    kademeler: [{ kisi: { id: 9, ad: 'Deneme Ayrılan' }, gecmis: [
      { id: 2, kademe: 'bas_denetci', dayanak: 'Örnek belge 2', gecerlilik: '2029-06-01', yazan: BEN, zaman: '2029-06-02T10:00:00+03:00' },
      { id: 1, kademe: 'aday', dayanak: 'Örnek belge 1', gecerlilik: '2028-06-01', yazan: BEN, zaman: '2028-06-02T10:00:00+03:00' },
    ] }],
  };
  const gidenler: { yol: string; govde: unknown }[] = [];
  const kullanici: typeof YONETICI = s.onaylayan === true ? ONAYLAYAN : s.yazabilir === false ? { ...YONETICI, islemler: ['sayfa.denetim-hazirlik', 'denetim-hazirlik.oku'] } : YONETICI;
  sahteSunucu({ yazabilir: s.yazabilir ?? true, kullanici, ek: (yontem, yol, g) => {
    if (yontem === 'POST') gidenler.push({ yol, govde: g });
    if (yol === '/denetim-hazirlik/ic-denetimler') {
      return { durum: 200, govde: { bugun: '2030-01-15', denetimler: [], departmanlar: [{ no: 3, ad: 'Örnek Depo' }], listeler: [{ id: 7, ad: 'Örnek liste', departmanNo: 3 }],
        denetciler: [{ ...BEN, departmanNo: 4, kademe: 'ic_denetci' }, { ...BASKASI, departmanNo: null, kademe: null }] } satisfies IcDenetimlerCevabi };
    }
    if (yol === '/denetim-hazirlik/denetci-kademeleri') {
      if (yontem === 'POST') {
        const y = g as KademeYazGovdesi;
        kademeler = { ...kademeler, kademeler: [...kademeler.kademeler, { kisi: BASKASI, gecmis: [{ id: 3, kademe: y.kademe, dayanak: y.dayanak, gecerlilik: y.gecerlilik, yazan: BEN, zaman: '2030-01-15T10:00:00+03:00' }] }] };
      }
      return { durum: 200, govde: kademeler };
    }
    if (!yol.startsWith('/denetim-hazirlik/denetim-planlari')) return null;
    if (yontem === 'POST') {
      const c = s.onayla?.(plan, (g as { ozet: string }).ozet);
      if (c) return c;
      plan = plan.map((p) => ({ ...p, onaylar: [ONAY], fark: [], engel: 'Plan onaylı; onaydan sonra değişen bir şey yok.' }));
    }
    return { durum: 200, govde: { bugun: '2030-01-15', planlar: plan } satisfies DenetimPlanlariCevabi };
  } });
  return { gidenler, degistir: (p: DenetimPlani[]) => { plan = p; } };
}
const planlar = () => screen.findByRole('list', { name: 'Yıllık planlar' });
const ac = async () => { await baglamlaAc(<IcDenetimler />, 'icy'); return planlar(); };

describe('yıllık planın onayı (4881 D4)', () => {
  it('yetkili planı görüp onaylar; satır onaylayanı ve günü gösterir', async () => {
    const s = sunucu([PLAN], { onaylayan: true });
    const l = await ac();
    expect(l.textContent).toContain('Onaysız');
    fireEvent.click(within(l).getByRole('button', { name: '2030 planına bak ve onayla' }));
    const pencere = await screen.findByRole('dialog', { name: '2030 iç denetim planı' });
    expect(within(pencere).getByRole('list', { name: 'Planlanan denetimler' }).textContent).toContain('01.03.2030 · Örnek Depo');
    fireEvent.click(within(pencere).getByRole('button', { name: '2030 planını onayla' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(s.gidenler).toEqual([{ yol: '/denetim-hazirlik/denetim-planlari/2030/onayla', govde: { ozet: PLAN.ozet } }]);
    expect((await planlar()).textContent).toContain('12.01.2030 tarihinde Deneme Yönetici onayladı');
  });

  it('T-p: plan arada değiştiyse yeni hâli açılmadan onay düğmesi çalışmaz', async () => {
    const yeni = { ...PLAN, ozet: 'b'.repeat(64), satirlar: [...PLAN.satirlar, satir(2, '2030-05-01')] };
    const s = sunucu([PLAN], { onaylayan: true, onayla: (p, ozet) => (p[0]?.ozet === ozet ? null : { durum: 409, govde: { kod: 'CAKISMA', mesaj: 'Plan siz bakarken değişti.', ayrinti: { neden: 'plan-degisti' } } }) });
    fireEvent.click(within(await ac()).getByRole('button', { name: '2030 planına bak ve onayla' }));
    const pencere = await screen.findByRole('dialog', { name: '2030 iç denetim planı' });
    const dugme = () => within(pencere).getByRole<HTMLButtonElement>('button', { name: '2030 planını onayla' });
    s.degistir([yeni]);
    fireEvent.click(dugme());
    await within(pencere).findByText(/Onay yazılmadı/);
    expect(dugme().disabled).toBe(true);
    await waitFor(() => { expect(screen.getByText(/2 denetim/)).toBeTruthy(); });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yeni hâlini göster' }));
    expect(within(pencere).getByText('Planlanan denetimler (2)')).toBeTruthy();
    fireEvent.click(dugme());
    await waitFor(() => { expect(s.gidenler.map((g) => (g.govde as { ozet: string }).ozet)).toEqual([PLAN.ozet, yeni.ozet]); });
  });

  it('T-n: yetkisi olmayan satırı, farkı ve onaylı kopyayı görür, onay düğmesini görmez', async () => {
    sunucu([{ ...PLAN, onaylar: [ONAY], satirlar: [satir(1, '2030-04-02')], fark: [
      { denetimId: 1, no: 'D-1', bolum: 'Örnek Depo', tur: 'degisti', alanlar: [{ alan: 'tarih', eski: '01.03.2030', yeni: '02.04.2030' }] },
      { denetimId: 2, no: 'D-2', bolum: 'Örnek Kalite', tur: 'cikti', alanlar: [] },
    ] }], { yazabilir: false });
    const l = await ac();
    expect(l.textContent).toContain('Onaydan sonra 2 değişiklik');
    fireEvent.click(within(l).getByRole('button', { name: '2030 planını gör' }));
    const pencere = await screen.findByRole('dialog', { name: '2030 iç denetim planı' });
    expect(within(pencere).queryByRole('button', { name: /onayla/ })).toBeNull();
    const farklar = within(pencere).getByRole('list', { name: 'Onaydan sonra değişenler' });
    expect(within(farklar).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['Örnek DepoD-1 · Tarih: 01.03.2030 yerine 02.04.2030', 'Örnek KaliteD-2 · plandan çıktı']);
    expect(within(pencere).getByText('1. onay: 12.01.2030 tarihinde Deneme Yönetici onayladı')).toBeTruthy();
  });

  it('A6: boş yılda onay düğmesi pasiftir, nedeni yazar', async () => {
    sunucu([{ ...PLAN, satirlar: [], engel: '2030 için planlanmış denetim yok.' }], { onaylayan: true });
    const l = await ac();
    expect(l.textContent).toContain('Plan yok');
    fireEvent.click(within(l).getByRole('button', { name: '2030 planını gör' }));
    const pencere = await screen.findByRole('dialog', { name: '2030 iç denetim planı' });
    expect(within(pencere).getByRole<HTMLButtonElement>('button', { name: '2030 planını onayla' }).disabled).toBe(true);
    expect(within(pencere).getByText('2030 için planlanmış denetim yok.')).toBeTruthy();
  });
});

describe('denetçi kademesi (4881 D4)', () => {
  it('kademe dayanağıyla yazılır; hesabı kapanan kişi geçmişiyle durur', async () => {
    const s = sunucu([PLAN]);
    await ac();
    const l = await screen.findByRole('list', { name: 'Denetçiler' });
    expect(within(l).getByRole('list', { name: 'Deneme Ayrılan kademe geçmişi' }).textContent).toContain('Aday, 01.06.2028');
    expect(within(l).queryByRole('button', { name: 'Deneme Ayrılan: kademe yaz' })).toBeNull();
    fireEvent.click(within(l).getByRole('button', { name: 'Deneme Başkası: kademe yaz' }));
    const pencere = await screen.findByRole('dialog', { name: 'Denetçi kademesi yaz' });
    fireEvent.change(within(pencere).getByLabelText(/^Kademe/), { target: { value: 'aday' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Dayanağını yazın.')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/^Dayanak/), { target: { value: ' Örnek kurs belgesi ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(s.gidenler).toEqual([{ yol: '/denetim-hazirlik/denetci-kademeleri', govde: { kisiId: 6, kademe: 'aday', dayanak: 'Örnek kurs belgesi', gecerlilik: '2030-01-15' } }]);
  });

  it('denetçi seçilirken kademe adın yanında yazar, kademesi olmayan da seçilir', async () => {
    sunucu([PLAN]);
    await ac();
    fireEvent.click(screen.getByRole('button', { name: 'Denetim planla' }));
    await screen.findByRole('dialog', { name: 'Denetim planla' });
    expect([...screen.getByLabelText<HTMLSelectElement>(/^Denetçi/, { selector: 'select' }).options].map((o) => [o.text, o.disabled])).toEqual([
      ['Seçiniz', expect.anything()], ['Deneme Yönetici (İç denetçi)', false], ['Deneme Başkası (kademe yazılmamış, bölümü bilinmiyor)', false],
    ]);
  });
});
