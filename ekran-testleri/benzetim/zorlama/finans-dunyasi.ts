import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { Hesap } from '../../hesaplar.ts';
import { sayi } from '../senaryolar/uretim.ts';
import { CARI } from './finans-durumu.ts';
import { FINANS_ISLEMLERI, oncekiAy } from './finans-islemleri.ts';
import type { Islem } from './islemler.ts';
import type { KopyaVt } from './kopya.ts';
import { ortamAc } from './kosucu.ts';
import type { Sinanan } from './kosucu.ts';

const MUHASEBE: Hesap = 'ornek.muhasebe';
// Üstündeki ödeme ve iptal ikinci kişinin onayını ister (3673). İptal eşiği daha yüksektir: dizilerde iptal çoğunlukla geçsin.
const ESIKLER = { esikOdeme: '10000', esikIptal: '12000', esikEsitleme: null };
const TUTARLAR = [1000, 4000.5, 9500] as const;

// Kasası ve bankası dolu, geçen aydan ve bugünden açık alacağı ve borcu olan muhasebe. Tek firma hem müşteri hem tedarikçidir: mahsup ve ciro da denenir.
export async function finansDunyasiAc(s: Sinanan, kopya: KopyaVt): Promise<Sinanan> {
  const o = await ortamAc(s, kopya, 'finans_kaynagi');
  let tamam = false;
  try {
    const gonder = async (h: Hesap, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<unknown> => {
      const c = await o.istemci.istek(h, yontem, yol, govde);
      if (c.durum !== 200) throw new Error(`Finans fabrikası kurulamadı: ${h} ${yontem} ${yol} ${String(c.durum)} ${JSON.stringify(c.govde).slice(0, 600)}`);
      return c.govde;
    };
    const bugun = tesisGunu(Date.now());
    const ayar = await gonder('ornek.yonetici', 'GET', '/api/finans/onay-ayari');
    await gonder('ornek.yonetici', 'POST', '/api/finans/onay-ayari', { surum: sayi(ayar, 'ayar', 'surum'), ...ESIKLER });
    const firmaId = sayi(await gonder('ornek.satis', 'POST', '/api/musteri-tedarikci/firmalar/ekle', { ad: CARI, tur: 'ikisi' }), 'firma', 'id');
    for (const [ad, tur, acilisBakiyesi] of [['BNZ zorlama kasası', 'kasa', 5000], ['BNZ zorlama bankası', 'banka', 60_000]] as const) {
      await gonder(MUHASEBE, 'POST', '/api/finans/hesaplar/ekle', { ad, tur, acilisBakiyesi, acilisTarihi: `${oncekiAy(bugun)}-01` });
    }
    for (const [yon, kategori] of [['gelir', 'urun_satisi'], ['gider', 'mal_alimi']] as const) {
      for (const [i, tutar] of TUTARLAR.entries()) {
        const gun = i === 0 ? bugun : `${oncekiAy(bugun)}-1${String(i)}`;
        await gonder(MUHASEBE, 'POST', '/api/finans/belgeler/ekle', { yon, tur: 'fatura', kategori, firmaId, belgeTarihi: gun, vade: gun, tutar, kdvOrani: 20 });
      }
    }
    tamam = true;
  } finally { await o.kapat(tamam ? true : undefined); }
  return { ...s, dunya: o.veritabani };
}

export const finansDizisiIslemleri = (): readonly Islem[] => FINANS_ISLEMLERI;
