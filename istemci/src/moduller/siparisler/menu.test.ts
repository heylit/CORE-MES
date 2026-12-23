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

  it('her menü maddesinin rotası vardır; ayrıntı, düzenleme ve eski yeni-kayıt yolları menü dışındadır', () => {
    const yollar = rotalar.map((r) => r.yol);
    for (const m of maddeler) expect(yollar).toContain(m.yol);
    expect(yollar.filter((y) => !maddeler.some((m) => m.yol === y)).sort()).toEqual([
      '/siparisler/:id', '/siparisler/:id/duzenle', '/siparisler/:id/yeni-surum', '/siparisler/logo/:logoKayitNo', '/siparisler/logodan-al', '/siparisler/rfq/:id', '/siparisler/rfq/:id/duzenle', '/siparisler/rfq/yeni',
      '/siparisler/teklifler/:id', '/siparisler/teklifler/:id/duzenle', '/siparisler/teklifler/:id/teklif-ver', '/siparisler/teklifler/logo/:logoKayitNo', '/siparisler/teklifler/yeni', '/siparisler/toplu-yukleme', '/siparisler/yeni',
    ]);
  });

  it('4423: okuyan da yazan da üç listeyi ve teslim performansını görür; yeni kayıt ve toplu yükleme menüde yoktur', () => {
    expect(gorunen(OKUYUCU)).toEqual(['siparisler', 'rfq', 'teklifler', 'teslim-performansi']);
    expect(gorunen([...ONAYLAYAN, 'siparisler.rfq-yaz', 'siparisler.toplu-yukle'])).toEqual(['siparisler', 'rfq', 'teklifler', 'teslim-performansi']);
    expect(maddeler.map((m) => m.anahtar)).toEqual(['siparisler', 'rfq', 'teklifler', 'teslim-performansi']);
  });

  it('3829 dilim 3: siparişleri okumayan değerlendirici (CAM) yalnız Satış RFQ maddesini görür', () => {
    expect(gorunen(['sayfa.siparisler', 'siparisler.rfq-degerlendir'])).toEqual(['rfq']);
  });

  it('işlemi olmayan menüyü görmez', () => {
    expect(gorunen(['sayfa.siparisler'])).toEqual([]);
  });
});
