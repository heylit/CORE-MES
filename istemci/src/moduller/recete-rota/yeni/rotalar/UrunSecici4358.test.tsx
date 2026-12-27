import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 4358-2: kayıtlı rotalar kaydırarak değil yazarak bulunur; ürün seçici kod ya da adla süzer, tür ve rota durumunu yazar;
// bütün rotalar "Rota listesi" düğmesiyle tabloda açılır. Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const kur = (kisi = YONETICI) => {
  const d = rotaDurumu();
  const kart = (id: string, code: string, name: string) => ({ ...d.items![0]!, id, kayitNo: Number(id), code, name });
  const rev13 = { ...revizyonOrnegi('73', 'B', 'taslak', 1, [adimOrnegi({ id: 'o20', seq: 20, opNo: 20 })]), itemId: '13' };
  sunucuKur(kisi, { durum: () => json(200, { ...d, items: [...d.items!, kart('13', 'ORN-0013', 'Örnek kapak'), kart('14', 'ORN-0014', 'Örnek pim')],
    routeRevs: [...d.routeRevs!, rev13] }) });
  rrAc('/recete-rota/schema?urun=11');
};
const bolumAc = async () => {
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(within(bolge).getByRole('button', { name: 'Gösterilen ürün' })).toBeTruthy(); });
  return bolge;
};

describe('4358-2 ürün seçici ve rota listesi', () => {
  it('yazınca koda ya da ada göre süzer; seçenek tür ve rota durumunu yazar; seçilen ürünün rotası açılır', async () => {
    kur();
    const bolge = await bolumAc();
    fireEvent.click(within(bolge).getByRole('button', { name: 'Gösterilen ürün' }));
    const ara = await screen.findByRole('combobox', { name: 'Gösterilen ürün ara' });
    const liste = screen.getByRole('listbox', { name: 'Gösterilen ürün' });
    expect(within(liste).getAllByRole('option')).toHaveLength(3);
    fireEvent.change(ara, { target: { value: 'kapak' } });
    const secenekler = within(liste).getAllByRole('option');
    expect(secenekler).toHaveLength(1);
    expect(secenekler[0]?.textContent).toContain('ORN-0013 Örnek kapak');
    expect(secenekler[0]?.textContent).toContain('Rev B taslak');
    fireEvent.change(ara, { target: { value: '0014' } });
    expect(within(liste).getAllByRole('option')[0]?.textContent).toContain('rota yok');
    fireEvent.change(ara, { target: { value: 'kapak' } });
    fireEvent.click(within(liste).getAllByRole('option')[0] as HTMLElement);
    await waitFor(() => { expect(within(bolge).getByRole('button', { name: 'Gösterilen ürün' }).textContent).toContain('ORN-0013'); });
    expect((await within(bolge).findAllByRole('button', { name: /^OP 20 / })).length).toBeGreaterThan(0);
  }, 30000);

  it('"Rota listesi" düğmesi üst alanda görünür, bütün ürünleri aranır tabloda açar; satır rotaya döndürür', async () => {
    kur();
    const bolge = await bolumAc();
    fireEvent.click(within(bolge).getByRole('button', { name: 'Rota listesi' }));
    const tablo = await within(bolge).findByRole('region', { name: 'Ürün listesi' });
    expect(within(tablo).getByText('ORN-0014')).toBeTruthy();
    fireEvent.click(within(tablo).getByText('ORN-0013'));
    await waitFor(() => { expect(within(bolge).getByRole('button', { name: 'Gösterilen ürün' }).textContent).toContain('ORN-0013'); });
  }, 30000);

  it('boş sonuçta "Aramaya uyan yok." yazar, seçim ve rota değişmez; Escape kapatır, odak düğmeye döner', async () => {
    kur();
    const bolge = await bolumAc();
    const dugme = within(bolge).getByRole('button', { name: 'Gösterilen ürün' });
    fireEvent.click(dugme);
    const ara = await screen.findByRole('combobox', { name: 'Gösterilen ürün ara' });
    fireEvent.change(ara, { target: { value: 'yok-boyle-urun' } });
    expect(screen.getByText('Aramaya uyan yok.')).toBeTruthy();
    fireEvent.keyDown(ara, { key: 'Escape' });
    await waitFor(() => { expect(screen.queryByRole('listbox', { name: 'Gösterilen ürün' })).toBeNull(); });
    expect(document.activeElement).toBe(dugme);
    expect(dugme.textContent).toContain('MM-0001');
  }, 30000);

  it('oklar ve Enter ile seçilir', async () => {
    kur();
    const bolge = await bolumAc();
    fireEvent.click(within(bolge).getByRole('button', { name: 'Gösterilen ürün' }));
    const ara = await screen.findByRole('combobox', { name: 'Gösterilen ürün ara' });
    fireEvent.keyDown(ara, { key: 'ArrowDown' });
    fireEvent.keyDown(ara, { key: 'Enter' });
    await waitFor(() => { expect(within(bolge).getByRole('button', { name: 'Gösterilen ürün' }).textContent).toContain('ORN-0013'); });
  }, 30000);

  it('yalnız okuyan kişi seçiciyi ve Rota listesini görür, düzenleme düğmesi görmez', async () => {
    kur(OKUYAN);
    const bolge = await bolumAc();
    expect(within(bolge).getByRole('button', { name: 'Rota listesi' })).toBeTruthy();
    expect(within(bolge).queryByRole('button', { name: 'Adım ekle' })).toBeNull();
  }, 30000);

  it('rotası olabilecek ürün yoksa seçici ve Rota listesi düğmesi görünmez', async () => {
    const d = rotaDurumu([]);
    sunucuKur(YONETICI, { durum: () => json(200, { ...d, items: (d.items ?? []).filter((m) => m.type !== 'mamul' && m.type !== 'yari'), routeRevs: [], routes: {} }) });
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    await waitFor(() => { expect(bolge.querySelector('.tc-rr1-top')).not.toBeNull(); });
    expect(within(bolge).queryByRole('button', { name: 'Gösterilen ürün' })).toBeNull();
    expect(within(bolge).queryByRole('button', { name: 'Rota listesi' })).toBeNull();
  }, 30000);
});
