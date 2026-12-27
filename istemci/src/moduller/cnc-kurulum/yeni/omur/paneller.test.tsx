import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { state as kayit } from '../depo.ts';
import { lifeCompute } from './analiz.ts';
import { AnalizPaneli } from './AnalizPaneli.tsx';
import { OmurKartAkisi, type AkisCarki } from './OmurKartAkisi.tsx';
import { TakipPaneli, type PanelYetkisi } from './TakipPaneli.tsx';
import { depotKartlari, durumKur, lwDefs, state, TAKIMLAR } from './test-verisi.ts';
import type { CarkKarti, DepoKarti } from './tipler.ts';
import { YenilemePaneli } from './YenilemePaneli.tsx';

vi.mock('./cekirdek.ts', () => import('./test-verisi.ts'));

// Her yazma düğmesi yetkiyle görünür, yetkisizken hiç çizilmez (asıl denetim sunucudadır).
const HEPSI: PanelYetkisi = { yazabilir: true, takimDegistirebilir: true, stokDusebilir: true };
const HICBIRI: PanelYetkisi = { yazabilir: false, takimDegistirebilir: false, stokDusebilir: false };
const dugme = (ad: string | RegExp) => screen.queryByRole('button', { name: ad });

beforeEach(() => {
  durumKur();
  delete depotKartlari.d_mill;
  state.wear = { m1: { 0: { id: 'em10', used: 45, parts: 40, since: 1 } } };
  state.inv = { em10: { qty: 3 } };
});
afterEach(cleanup);

function takip(yetki: PanelYetkisi, satir = 0, kart?: CarkKarti) {
  const defs = lwDefs(), degisti = vi.fn();
  render(
    <TakipPaneli
      defs={defs} active={satir} secili={kart ?? defs[satir]!.cards[0] as CarkKarti} yetki={yetki}
      satiraGit={vi.fn()} tezgahaGit={vi.fn()} analiz={vi.fn()} kutuphane={vi.fn()} degisti={degisti}
    />,
  );
  return degisti;
}

describe('Takip paneli yetkisi', () => {
  it('takım değiştirme yetkisiyle değişim onaylanır, depodan bir yedek düşer', () => {
    const degisti = takip(HEPSI);
    fireEvent.click(dugme('Takım değiştirildi')!);
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    expect(state.wear['m1']![0]).toMatchObject({ used: 0, parts: 0 });
    expect(state.inv['em10']!.qty).toBe(2);
    expect(degisti).toHaveBeenCalled();
    expect(screen.getByLabelText('Kullanılan süre (dk)')).not.toHaveProperty('disabled', true);
  });
  it('yetkisizken değişim, depodan düş ve örnek veri düğmeleri yoktur; alanlar kilitlidir', () => {
    takip(HICBIRI);
    expect(dugme('Takım değiştirildi')).toBeNull();
    expect(screen.queryByLabelText('Değiştirince depodan 1 yedek düş')).toBeNull();
    expect(screen.getByLabelText('Kullanılan süre (dk)')).toHaveProperty('disabled', true);
    expect(screen.getByLabelText('Günlük üretim (adet)')).toHaveProperty('disabled', true);
    expect(dugme('Ayrıntılı analiz')).not.toBeNull();
  });
  it('magazini girilmemiş tezgâhta takım sayısı yerine "Girilmedi" yazar (4957)', () => {
    takip(HEPSI);
    expect(screen.getByText('Girilmedi')).toBeTruthy();
    cleanup();
    kayit.tools['m1'] = ['em10'];
    try { takip(HEPSI); expect(screen.queryByText('Girilmedi')).toBeNull(); } finally { delete kayit.tools['m1']; }
  });
  it('örnek veri yükleme düğmesi yoktur (4957)', () => {
    takip(HEPSI);
    expect(dugme('Örnek verileri yükle')).toBeNull();
  });
  it('depo adedi: düşme stok yetkisiyle, artırma yazma yetkisiyle', () => {
    const k: DepoKarti = { depot: true, t: TAKIMLAR[0]!, id: 'em10', key: 'em10', stock: { st: 'ok', avail: 2, qty: 3, used: 1, min: 0 }, shelf: 'Parmak', u: undefined, g: 'd_mill' };
    depotKartlari.d_mill = [k];
    takip({ yazabilir: false, takimDegistirebilir: false, stokDusebilir: true }, 1, k);
    const iki = screen.getAllByRole('button', { name: '1 adet' });
    expect(iki).toHaveLength(1);
    fireEvent.click(iki[0]!);
    expect(state.inv['em10']!.qty).toBe(2);
    cleanup();
    takip(HICBIRI, 1, k);
    expect(screen.queryAllByRole('button', { name: '1 adet' })).toHaveLength(0);
  });
});

describe('Yenileme paneli yetkisi', () => {
  const ciz = (izin: boolean, yazabilir = izin, kart = 0) => {
    const defs = lwDefs(), degisti = vi.fn();
    render(<YenilemePaneli d={defs[0]} c={defs[0]!.cards[kart] as CarkKarti} takimDegistirebilir={izin} yazabilir={yazabilir} kartSec={vi.fn()} degisti={degisti} />);
    return degisti;
  };
  it('bileme ve yeni takım düğmeleri takım değiştirme yetkisiyle görünür ve uygulanır', () => {
    const degisti = ciz(true);
    fireEvent.click(dugme('Bilendi, yeniden takıldı')!);
    expect(state.wear['m1']![0]).toMatchObject({ rg: 1, used: 0 });
    expect(degisti).toHaveBeenCalled();
    expect(dugme('Yeni takım takıldı (sıfırla)')).not.toBeNull();
  });
  it('yetkisizken yenileme düğmesi yoktur', () => {
    ciz(false);
    expect(dugme('Bilendi, yeniden takıldı')).toBeNull();
    expect(dugme('Yeni takım takıldı (sıfırla)')).toBeNull();
    expect(dugme('Düzeltildi')).toBeNull();
  });
  it('yeni uç seti: yazma yetkisiyle kutu işaretliyken depodan düşer; Bakım\'da kutu yoktur, adet değişmez, not yazar (5322)', () => {
    const UC = 'Yeni uç setinde depodan 5 uç düş', NOT = 'Yedek stoktan ayrıca düşülür.';
    state.inv = { 'ins-sekn': { qty: 20 } };
    ciz(true, true, 1);
    expect(screen.getByLabelText(UC)).toHaveProperty('checked', true);
    expect(screen.queryByText(NOT)).toBeNull();
    fireEvent.click(dugme('Yeni uç seti takıldı (kenar 1)')!);
    expect(state.inv['ins-sekn']!.qty).toBe(15);
    cleanup();
    state.wear = { m1: { 1: { id: 'fm50', used: 30, parts: 12, since: 1 } } };
    const degisti = ciz(true, false, 1);
    expect(screen.queryByLabelText(UC)).toBeNull();
    expect(screen.getByText(NOT)).toBeTruthy();
    fireEvent.click(dugme('Yeni uç seti takıldı (kenar 1)')!);
    expect(state.wear['m1']![1]).toMatchObject({ used: 0 });
    expect(state.inv['ins-sekn']!.qty).toBe(15);
    expect(degisti).toHaveBeenCalled();
  });
});

describe('Analiz paneli yetkisi', () => {
  const ciz = (yazabilir: boolean, maliyetGorur = true) => {
    state.life.sel = 'p:0';
    const degisti = vi.fn();
    render(<AnalizPaneli res={lifeCompute()} yazabilir={yazabilir} maliyetGorur={maliyetGorur} geri={vi.fn()} degisti={degisti} />);
    return degisti;
  };
  it('kalibrasyon yazma yetkisiyle kaydedilir', () => {
    const degisti = ciz(true);
    fireEvent.change(screen.getByLabelText('Gözlenen ortalama ömür (dk)'), { target: { value: '90' } });
    fireEvent.click(dugme('Kaydet')!);
    expect(state.life.cal['em10|c45']).toBeCloseTo(1.5);
    expect(degisti).toHaveBeenCalled();
  });
  it('maliyet yetkisi yoksa takım fiyatı ve tezgâh ücreti yerinde kilit yazısı durur, girdi yoktur', () => {
    ciz(true, false);
    expect(screen.queryByLabelText('Takım fiyatı (TL)')).toBeNull();
    expect(screen.queryByLabelText('Tezgâh ücreti (TL/sa)')).toBeNull();
    expect(screen.getAllByText('Yetkiniz yok').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Maliyet görür').length).toBeGreaterThanOrEqual(2);
    // Süre ve ölçü girdileri açık kalır.
    expect(screen.getByLabelText('Parti adedi')).toBeTruthy();
    expect(screen.getByLabelText('Takım değişimi (dk)')).toBeTruthy();
  });
  it('maliyet yetkisiyle fiyat ve ücret girdileri vardır, kilit yazısı yoktur', () => {
    ciz(true, true);
    expect(screen.getByLabelText('Takım fiyatı (TL)')).toBeTruthy();
    expect(screen.getByLabelText('Tezgâh ücreti (TL/sa)')).toBeTruthy();
    expect(screen.queryByText('Yetkiniz yok')).toBeNull();
  });
  it('yetkisizken kalibrasyon kaydedilmez', () => {
    ciz(false);
    expect(dugme('Kaydet')).toBeNull();
    expect(dugme('Sıfırla')).toBeNull();
  });
});

describe('Takım ömrü kartlı akışı (1843)', () => {
  function akis(active = 0) {
    const defs = lwDefs();
    const cark: AkisCarki = {
      defs, active, anim: Object.fromEntries(defs.map((d) => [d.key, { sel: 0, cur: 0 }])),
      goRow: vi.fn(), setSel: vi.fn(), teker: vi.fn(),
    };
    render(<OmurKartAkisi cark={cark} />);
    return cark;
  }
  it('odaktaki tezgâhın takımları kart olarak görünür; ömür, durum ve yedek yazılır', () => {
    const cark = akis();
    const grup = screen.getByRole('group', { name: `${cark.defs[0]!.title} takımları` });
    const kart = grup.querySelector('button')!;
    expect(kart.getAttribute('aria-pressed')).toBe('true');
    expect(kart.textContent).toContain('T01');
    expect(kart.textContent).toMatch(/İyi|Yarılandı|Yakında değiştir|Ömrü doldu|Takip yok/);
    expect(kart.textContent).toMatch(/Yedek|Stok girilmedi/);
  });
  it('karta tıklamak kartı, başka satıra tıklamak satırı seçer', () => {
    const cark = akis();
    fireEvent.click(screen.getByRole('group', { name: `${cark.defs[0]!.title} takımları` }).querySelector('button')!);
    expect(cark.setSel).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByText(cark.defs[1]!.title));
    expect(cark.goRow).toHaveBeenCalledWith(1);
  });
});
