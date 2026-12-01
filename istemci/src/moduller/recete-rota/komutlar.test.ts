import { describe, expect, it } from 'vitest';
import { gorunenKomutlar, komutlariTopla } from '../../ortak/rota/komutlar.ts';
import { IKINCI_MENULER, SAYFALAR } from '#paylasilan/sayfalar.ts';
import { komutlar } from './komutlar.ts';

const topla = () => komutlariTopla({ './komutlar.ts': { komutlar } });
// Kabuk komuta yalnız kişinin gördüğü sayfaları verir.
const gorunen = (islemler: string[]) => gorunenKomutlar(topla(), {
  sayfalar: SAYFALAR.filter((s) => islemler.includes(s.islem)), menuler: IKINCI_MENULER, islemler,
}).map((k) => k.anahtar);

describe('Reçete ve Rota genel komutları (kart #1241)', () => {
  it('komutlar geçerli: yol menü maddesidir, işlem kayıtlıdır', () => {
    expect(topla().map((k) => k.anahtar)).toEqual(['recete-rota-yeni-rota', 'recete-rota-yeni-emir', 'recete-rota-yeni-sartname', 'recete-rota-yeni-talimat']);
  });

  it('izinli: sayfayı gören kişi yalnız düğmesinin işlemi olan komutu görür', () => {
    expect(gorunen(['sayfa.recete-rota', 'rota.taslak-ac'])).toEqual(['recete-rota-yeni-rota']);
    // 3039: yeni emir Üretim Emirleri'nin penceresinde açılır; komut o sayfayı görene çıkar.
    expect(gorunen(['sayfa.uretim-emirleri', 'rota.emre-kopyala'])).toEqual(['recete-rota-yeni-emir']);
    expect(gorunen(['sayfa.recete-rota', 'rota.emre-kopyala'])).toEqual([]);
    // 4099: şartname ve talimat kütüphaneleri Proses menüsündedir; komut Proses'i görene çıkar.
    expect(gorunen(['sayfa.proses', 'proses.oku', 'rota.sartname-yaz', 'rota.talimat-yaz'])).toEqual(['recete-rota-yeni-sartname', 'recete-rota-yeni-talimat']);
    expect(gorunen(['sayfa.recete-rota', 'rota.sartname-yaz', 'rota.talimat-yaz'])).toEqual([]);
  });

  it('reddedilen: Reçete ve Rota sayfası kapalı kişi işlemi olsa da komut görmez; salt okuyan hiç görmez', () => {
    expect(gorunen(['rota.taslak-ac', 'uretim-emirleri.yaz', 'rota.sartname-yaz', 'rota.talimat-yaz'])).toEqual([]);
    expect(gorunen(['sayfa.recete-rota'])).toEqual([]);
    // 3165 a: bölünmüş eski anahtar komutu açmaz.
    expect(gorunen(['sayfa.recete-rota', 'rota.yaz'])).toEqual([]);
  });
});
