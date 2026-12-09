import { describe, expect, it } from 'vitest';
import { SAYFALAR } from '#paylasilan/sayfalar.ts';
import { IKINCI_MENU_TANIMLARI, ikinciMenuyuSuz, menuMaddeleri } from '../../ortak/rota/ikinci-menu.ts';
import { rotalar } from './rotalar.tsx';

// Rol x işlem dağılımı ayrıca onaylanır (kisiler göçü); burada yalnız menünün işlem setlerinden hangi maddeleri gösterdiği denetlenir.
const OKUYUCU = ['sayfa.siparisler', 'siparisler.oku'];
const YAZAR = [...OKUYUCU, 'siparisler.yaz'];
const ONAYLAYAN = [...YAZAR, 'siparisler.onayla'];

describe('Siparişler sayfası ve ikinci menü', () => {
  const tanim = IKINCI_MENU_TANIMLARI.find((m) => m.kok === '/siparisler')!;
  const maddeler = menuMaddeleri(tanim);
  const gorunen = (islemler: readonly string[]) =>
    menuMaddeleri(ikinciMenuyuSuz(tanim, islemler) ?? { ...tanim, gruplar: [] }).map((m) => m.anahtar);

  it('sayfa Planlama grubunda sayfa.siparisler işlemiyle kayıtlıdır', () => {
    const sayfa = SAYFALAR.find((s) => s.yol === '/siparisler');
    expect(sayfa?.islem).toBe('sayfa.siparisler');
    expect(sayfa?.grup).toBe('Planlama');
  });

  it('her menü maddesinin rotası vardır; ayrıntı ve düzenleme yolları menü dışındadır', () => {
    const yollar = rotalar.map((r) => r.yol);
    for (const m of maddeler) expect(yollar).toContain(m.yol);
    expect(yollar.filter((y) => !maddeler.some((m) => m.yol === y)).sort()).toEqual([
      '/siparisler/:id', '/siparisler/:id/duzenle', '/siparisler/:id/yeni-surum', '/siparisler/logodan-al', '/siparisler/rfq/:id', '/siparisler/rfq/:id/duzenle', '/siparisler/teklifler/:id', '/siparisler/teklifler/:id/duzenle', '/siparisler/teklifler/:id/teklif-ver',
    ]);
  });

  it('okuyan üç listeyi ve teslim performansını (4324) görür (3829: Satış RFQ); yeni kayıt maddeleri yalnız yazabilene açılır', () => {
    expect(gorunen(OKUYUCU)).toEqual(['siparisler', 'rfq', 'teklifler', 'teslim-performansi']);
    expect(gorunen(YAZAR)).toEqual(['siparisler', 'rfq', 'teklifler', 'teslim-performansi', 'yeni-teklif', 'yeni-siparis']);
    expect(gorunen([...YAZAR, 'siparisler.rfq-yaz'])).toEqual(['siparisler', 'rfq', 'teklifler', 'teslim-performansi', 'yeni-rfq', 'yeni-teklif', 'yeni-siparis']);
  });

  it('3829 dilim 3: Yeni RFQ yalnız rfq-yaz ile; siparişleri okumayan değerlendirici (CAM) yalnız Satış RFQ maddesini görür', () => {
    expect(gorunen(['sayfa.siparisler', 'siparisler.rfq-degerlendir'])).toEqual(['rfq']);
    expect(gorunen(['sayfa.siparisler', 'siparisler.rfq-yaz'])).toEqual(['yeni-rfq']);
  });

  it('3455-3: toplu yükleme yalnız siparisler.toplu-yukle işlemi olana görünür', () => {
    expect(gorunen(ONAYLAYAN)).not.toContain('toplu-yukleme');
    expect(gorunen([...ONAYLAYAN, 'siparisler.toplu-yukle'])).toEqual(['siparisler', 'rfq', 'teklifler', 'teslim-performansi', 'yeni-teklif', 'yeni-siparis', 'toplu-yukleme']);
  });

  it('işlemi olmayan menüyü görmez', () => {
    expect(gorunen(['sayfa.siparisler'])).toEqual([]);
  });
});
