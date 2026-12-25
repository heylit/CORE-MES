import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { ATOLYE_ROLLERI, DEPO, OPERATOR, PLANLAMA, Durdu, hataKos } from '../hata/atolye.ts';
import type { Atolye } from '../hata/atolye.ts';
import { logoTaklidiAc } from '../hata/logo-taklidi.ts';
import type { LogoSiparisi, LogoTaklidi } from '../hata/logo-taklidi.ts';
import { alan, liste } from './uretim.ts';
import { senaryo } from '../senaryo.ts';
import type { Hesap } from '../../hesaplar.ts';

// Y10'un Logo yarısı (4861; kart 4422, 4515): Logo aynı satış siparişini iki kez verir, küçük numaralı sipariş büyüğünden sonra gelir ve
// sıra ters döner. Beklenen elle hesaptır: üç sipariş, 10 + 4 + 6 = 20 adet; Logo'ya hiçbir şey yazılmaz.
const YONETICI: Hesap = 'ornek.yonetici';
const SON = 'Y10: Logo siparişi iki kez, geç ve ters sırada gelse de bir kez açılır';
const DURUM = '/api/logo/ayna?tur=satis-siparisi';
const AYARLAR = ['logo.satis-siparisi-otomatik-alma', 'logo.baglanti'] as const;
// Elle istenen tur bir öncekinden en erken bir dakika sonra başlar.
export const BEKLEME = { arakMs: 1000, sureMs: 150_000 };

export default senaryo({
  ad: 'hata-logo-tekrar',
  roller: [...ATOLYE_ROLLERI, YONETICI],
  sonAdim: () => SON,
  async kos(b) {
    const adres = process.env['TMIV2_LOGO_KOPRU_ADRESI'];
    // Sunucu bu adresi açılışta okur; tanımlı değilse taklide istek gelmez ve akışın sonu "denenmedi" yazılır.
    if (adres === undefined || adres === '') return;
    const taklit = await logoTaklidiAc(Number(new URL(adres).port), tesisGunu(Date.now()));
    try {
      await hataKos(b, (a) => akis(a, taklit));
    } finally {
      for (const anahtar of AYARLAR) await b.bekle(YONETICI, `${anahtar} eski hâline`, 'POST', `/api/ayarlar/${anahtar}/degistir`, 200, { deger: false });
      await taklit.kapat();
    }
  },
});

async function akis(a: Atolye, taklit: LogoTaklidi): Promise<void> {
  const ist = await a.istasyonlar(['torna', 'freze']);
  const p = await a.parca(ist);
  const cari = a.kod('cari');
  const firmaId = await a.firmaAc(PLANLAMA, { tur: 'musteri', logoCariKodu: cari });
  const malzeme = String(alan(await a.oku(DEPO, `/api/stok/malzemeler/${String(p.mamulNo)}`), 'satir', 'stokKodu'));
  const kok = Date.now() % 1_000_000_000;
  const siparis = (n: number, adet: number): LogoSiparisi => ({ ref: kok + n, no: a.kod('logo'), cari, malzeme, adet, fiyat: 100 });
  const [ilk, gec, son] = [siparis(1, 10), siparis(2, 6), siparis(3, 4)];

  const sonTur = async (): Promise<unknown> => alan(await a.oku(YONETICI, DURUM), 'sonTur');
  const bekle = async (ad: string, olduMu: () => Promise<boolean>): Promise<void> => {
    const gecti = await a.b.adim(OPERATOR, ad, async () => {
      for (const bitis = Date.now() + BEKLEME.sureMs; Date.now() < bitis;) {
        if (await olduMu()) return { beklenen: 'tur bitti', gelen: 'tur bitti' };
        await new Promise((tamam) => { setTimeout(tamam, BEKLEME.arakMs); });
      }
      return { beklenen: 'tur bitti', gelen: 'süre doldu', sonuc: 'dustu' as const };
    });
    if (!gecti) throw new Durdu(ad);
  };
  // Tur hep istenir: bağlantı kapalıyken de beş dakikalık sıra işlediğinden, ayar açılınca ilk kendiliğinden tur beş dakika gecikebilir.
  const tur = async (ad: string, siparisler: readonly LogoSiparisi[]): Promise<void> => {
    const once = await sonTur();
    taklit.liste = siparisler;
    let basladi = false;
    await bekle(ad, async () => {
      basladi ||= (await a.b.rol(YONETICI).istek('POST', '/api/logo/ayna/satis-siparisi/simdi-al')).durum === 200;
      return basladi && (await sonTur()) !== once;
    });
  };
  for (const anahtar of [...AYARLAR].reverse()) await a.tamam(YONETICI, `${anahtar} ayarı`, 'POST', `/api/ayarlar/${anahtar}/degistir`, { deger: true });
  await tur('Logo aynı siparişi bir cevapta iki kez verir', [ilk, ilk]);
  await tur('büyük numaralı sipariş önce gelir', [ilk, son]);
  await tur('küçük numaralı sipariş sonradan, hepsi iki kez ve ters sırada gelir', [son, gec, ilk, son, gec, ilk]);

  await a.sayilar(PLANLAMA, SON, 'elle hesap: 10 + 4 + 6 = 20 adet, üç sipariş', { siparis: 3, adet: 20, yazma: 0 }, async () => {
    const l = liste(await a.oku(PLANLAMA, `/api/siparisler?firmaId=${String(firmaId)}`), 'satirlar');
    return { siparis: l.length, adet: l.flatMap((s) => liste(s, 'kalemler')).reduce<number>((n, k) => n + Number(alan(k, 'miktar')), 0), yazma: taklit.yazmalar.length };
  });
}
