import type { Hesap } from '../../hesaplar.ts';
import { LOT_AYARI_YOLU, lotlaKayit, sorulanLot } from '../lot-akisi.ts';
import { PARCA_BASI } from './dunya.ts';
import type { Istemci } from './istemci.ts';
import { arkon, isler, kalan, paket } from './islemler.ts';
import type { Istek, Islem } from './islemler.ts';
import { adetSec, eleman, kat, metin } from './secim.ts';

// Üretim lotu akışının işlemleri. Ayrı listededir: yalnız lotlu dizilerde çekilir, üretim tohumlarının dizileri değişmez.
const YONETICI: Hesap = 'ornek.yonetici';
const DEPO: Hesap = 'ornek.depo';

// İşin tamamı, iki lota bölünen verişin iki payı, yarısı ve azı.
export const VERIS_ORANLARI = [1, 0.6, 0.4, 0.5, 0.2] as const;

export const LOT_ISLEMLERI: readonly Islem[] = [
  {
    // Ayar dizinin adımıdır, fabrikanın hâli değil: açılışın dizi içindeki yeri değişebilir ve kısaltma, hatanın ayara bağlı olmadığını adımı atarak gösterir.
    ad: 'lot-akisini-ac', uc: 'POST /ayarlar/:anahtar/degistir', agirlik: 0,
    istek: () => ({ hesap: YONETICI, yontem: 'POST', yol: `/api${LOT_AYARI_YOLU}`, govde: { deger: true } }),
  },
  {
    // Emir akışa ilk depodan verişte girer; istasyonda hazır duran malzemeyle yürüyen iş eski akışta kalır.
    ad: 'depodan-ver', uc: 'POST /stok/teslimler/gonder', agirlik: 3,
    istek({ d, kimlik }, s) {
      const e = kat(d.emirler.filter((x) => x.ustId === null && (x.durum === 'planli' || x.durum === 'basladi')), eleman(s, 0));
      const istasyonId = e?.isler.find((i) => i.istasyonId !== null)?.istasyonId;
      if (e === null || istasyonId === undefined) return null;
      const miktar = Math.max(1, Math.round(e.adet * (VERIS_ORANLARI[eleman(s, 1) % VERIS_ORANLARI.length] ?? 1))) * PARCA_BASI;
      const b = d.bakiyeler.find((x) => x.malzemeId === d.hammaddeNo && x.statuId === null && x.istasyonId === null && x.kalite === 'serbest' && x.miktar - x.yolda >= miktar);
      return b === undefined ? null : {
        hesap: DEPO, yontem: 'POST', yol: '/api/stok/teslimler/gonder',
        govde: { malzemeId: b.malzemeId, miktar: metin(miktar), partiId: b.partiId, statuId: null, kaliteDurumu: b.kalite, kaynak: { konumId: b.konumId }, hedef: { istasyonId }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: kimlik('ham') },
      };
    },
  },
  {
    // Lotlu işin sıradaki adımı: başlatılır, sayılır; makinede başka iş açıksa kişi onu duraklatır. Genel başlat ve say işlemleri bütün işlere dağıldığından
    // dizilerin çoğunda lot doğar ama lotla parça sayılmazdı.
    ad: 'lotla-yurut', uc: 'POST /arkon/kayitlar/:tur/ekle', agirlik: 14,
    istek({ d, kimlik }, s) {
      const lotlu = d.kartlar.filter((k) => k.lotlu);
      const siradaki = isler(d, (i, e) => i.durum !== 'tamam' && i.yayinda && i.fasonFirmaId === null && e.isler.find((y) => y.durum !== 'tamam')?.id === i.id && lotlu.some((k) => k.emirId === e.id));
      const x = kat(siradaki, eleman(s, 0));
      if (x === null) return null;
      const n = eleman(s, 1);
      const yaz = (i: typeof x.i, state: string, ek: object = {}): Istek => arkon('events', { cid: kimlik('olay'), pkgId: paket(i), state, machine: i.istasyonKod, ...ek });
      const baslat = (): Istek => { const k = kat(lotlu.filter((c) => c.emirId === x.e.id), eleman(s, 2)); return yaz(x.i, 'running', k === null ? {} : { refakatPartisiId: k.id }); };
      if (x.i.durum === 'calisiyor' && n % 4 !== 0) {
        const ust = kalan(d, x.e, x.i);
        if (ust < 1) return x.i.islenen >= x.e.adet ? yaz(x.i, 'done') : null;
        return arkon('counts', { cid: kimlik('sayim'), pkgId: paket(x.i), kind: 'good', delta: adetSec(ust, n), machine: x.i.istasyonKod });
      }
      const tutan = kat(isler(d, (i) => i.durum === 'calisiyor' && i.fasonFirmaId === null && i.id !== x.i.id && i.istasyonKod === x.i.istasyonKod), eleman(s, 2));
      return tutan !== null && n % 2 === 0 ? yaz(tutan.i, 'paused') : baslat();
    },
  },
];

// Kişi terminalin "Hangi lotla?" sorusuna cevap verir ve aynı kayıt o lotla yeniden gider. Seçim kaydın kendi kimliğinden gelir ki aynı dizi aynı
// lotu seçsin. Soru yoksa null.
export async function lotuSec(i: Istemci, x: Istek, ileti: string): Promise<unknown> {
  const govde = x.govde as { satirlar?: Record<string, unknown>[] } | undefined;
  const satir = govde?.satirlar?.[0];
  if (satir === undefined) return null;
  const lot = await sorulanLot(ileti, Number(/(\d+)$/.exec(String(satir['cid']))?.[1] ?? 0), async (yol) => (await i.istek(DEPO, 'GET', yol)).govde);
  return lot === null ? null : { ...govde, satirlar: [lotlaKayit(satir, lot)] };
}
