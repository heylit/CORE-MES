import { describe, expect, it } from 'vitest';
import { IKINCI_MENU_TANIMLARI } from '../../ortak/rota/ikinci-menu.ts';
import { MALIYET_ANAHTARLARI, MALIYET_ISLEMI, ONERILEN_IKINCI_MENU, PLANLAMA_ANAHTARLARI, PLANLAMA_ISLEMI } from './planlama-menusu.ts';
import { rotalar } from './rotalar.tsx';

describe('planlama menüsü', () => {
  it('Reçete ve Rota menüsünün her maddesinin rotası vardır; eski planlama adresleri Planlama sayfasına yönlenir', () => {
    const yollar = new Set(rotalar.map((r) => r.yol));
    for (const g of ONERILEN_IKINCI_MENU.gruplar) for (const m of g.maddeler) expect(yollar.has(m.yol), m.yol).toBe(true);
    for (const a of PLANLAMA_ANAHTARLARI) expect(yollar.has(`/recete-rota/${a}`)).toBe(true);
  });

  it('önerilen menü çekirdekteki menüyle aynıdır; Planlama menüsünde planlama maddeleri planlama işlemini, maliyet maddeleri maliyet okumasını ister (195 a)', () => {
    expect(IKINCI_MENU_TANIMLARI.find((m) => m.kok === '/recete-rota')).toEqual(ONERILEN_IKINCI_MENU);
    const planMenusu = IKINCI_MENU_TANIMLARI.find((m) => m.kok === '/plan');
    // Sekmeli maddede (3038, 4246) eski görünüm maddenin sekmesidir ve maddenin işlemini taşır; her görünüm menüde bir madde ya da sekmedir.
    const islemi = new Map<string, string>();
    for (const g of planMenusu?.gruplar ?? []) for (const m of g.maddeler) {
      islemi.set(m.anahtar, m.islem);
      for (const b of m.bolumler ?? []) islemi.set(b.anahtar, b.islem ?? m.islem);
    }
    // Motor ('plan') menüde değildir, Kokpit'in Diğer menüsünden açılır (4246); kanban ve stüdyo eski görünümlerdir.
    expect(islemi.has('plan')).toBe(false);
    // Eski üç sipariş ekranının yerine Satış siparişleri, malzeme, termin ve fason ekranlarının yerine Malzeme ve fason, yük, ek mesai ve yıllık plan ekranlarının yerine Kapasite, veri ve maliyet ekranlarının yerine Ayarlar ve raporlar geçti (5121): adresleri
    // o maddelere, maliyetli olanınki maliyet görünümüne yönlenir.
    const YERINE: Readonly<Record<string, string>> = { ysiparis: 'siparisler', sevkiyat: 'siparisler', denge: 'siparis-maliyeti', malzplan: 'malzeme', terminler: 'malzeme', fasonplan: 'malzeme', mesaiplan: 'kapasite', ufuk: 'kapasite', yillik: 'kapasite', veri: 'ayarlar', maliyet: 'ayar-maliyet', giderler: 'ayar-gider' };
    const yerine = (a: string): string => YERINE[a] ?? a;
    for (const a of PLANLAMA_ANAHTARLARI.filter((x) => x !== 'kanban' && x !== 'studio' && x !== 'plan')) {
      expect(islemi.get(yerine(a)), a).toBe(MALIYET_ANAHTARLARI.includes(a) ? MALIYET_ISLEMI : PLANLAMA_ISLEMI);
    }
    // Para gösteren her yer birim maliyet okumasını ister; başka yer istemez.
    expect([...islemi].filter(([, islem]) => islem === MALIYET_ISLEMI).map(([a]) => a)).toEqual(['siparis-maliyeti', 'ayar-maliyet', 'ayar-plan-maliyeti', 'ayar-gider']);
    expect(MALIYET_ANAHTARLARI.every((a) => PLANLAMA_ANAHTARLARI.includes(a))).toBe(true);
  });
});
