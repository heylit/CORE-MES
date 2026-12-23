import { ATOLYE_ROLLERI, DEPO, MUDUR, OPERATOR, hataKos } from '../hata/atolye.ts';
import type { IsEmri } from '../hata/atolye.ts';
import { alan, liste, sayi } from './uretim.ts';
import { senaryo } from '../senaryo.ts';
import type { Hesap } from '../../hesaplar.ts';

// Terminalin saydığını azaltmak sayım düzeltme yetkisi ister (4770 K24); robotun hesaplarından yalnız yöneticide vardır.
const YONETICI: Hesap = 'ornek.yonetici';
const TABLO = '/api/stok/uretim-girisi-tablosu';
interface Toplam { eski: number | null; yeni: number }

// Y7'nin üretim masası yolu (4770 K15-K22): A lotundan 6, B lotundan 4 parça sayılır, A'dan 5 parçalık malzeme istasyonda artar; büroda 5'i tek kayıtta hurdaya çevrilir,
// açık kalmış eski sekmeden gelen kayıt reddedilir, sonra düzeltmenin yanlış olduğu anlaşılır ve geri alınır.
// Beklenen elle hesaptır: yer değiştirme yeni parça işlemez, iki lotun da hammaddesi kıpırdamaz (artan malzeme olmasa hurdanın hangi
// lota yazıldığı stoktan anlaşılmazdı); geri alınca lotlar baştaki 6 ve 4'e döner.
export default senaryo({
  ad: 'hata-tablo-duzeltme',
  roller: [...ATOLYE_ROLLERI, YONETICI],
  sonAdim: () => 'Y7: geri alınan düzeltme iki lotu baştaki hâline getirir',
  kos: (b) => hataKos(b, async (a) => {
    const ist = await a.istasyonlar(['torna', 'freze']);
    const p = await a.parca(ist);
    const e = await a.emirAc(p, ist, 10);
    const lotlar = [await a.malzemeGelsin(p.hammaddeNo, 11), await a.malzemeGelsin(p.hammaddeNo, 4)] as const;
    await a.malzemeVer(e, lotlar[0], 11);
    await a.malzemeVer(e, lotlar[1], 4);
    const op10 = e.isler[0] as IsEmri;
    const yer = `IST-${String(op10.ist.id)}`;
    const durum = async (): Promise<Record<string, number | null>> => {
      const l = await a.durumlar(p.hammaddeNo, yer);
      const net = (partiId: number, islenmis: boolean): number => l.filter((x) => x.partiId === partiId && (x.statuId !== null) === islenmis).reduce((n, x) => n + x.adet, 0);
      const [x, y] = lotlar.map((s) => s.partiId) as [number, number];
      const c = await a.sayim(e, op10.id);
      return { saglam: c.saglam, hurda: c.hurda, hamA: net(x, false), hamB: net(y, false), saglamA: net(x, true), saglamB: net(y, true), duran: net(x, true) + net(y, true), eksi: l.filter((s) => s.adet < 0).length };
    };

    const kartlar = [await a.kartSec(e, lotlar[0].partiId), await a.kartSec(e, lotlar[1].partiId)] as const;
    await a.baslat({ ...e, kart: kartlar[0] }, op10);
    await a.say(op10, 6, OPERATOR, kartlar[0]);
    await a.say(op10, 4, OPERATOR, kartlar[1]);
    // Onaysız ilk parçada geri alınan hurda sağlama geçmez, karar bekler (327 a); burada sınanan o değildir.
    await a.ilkParca(e, op10);
    const secenek = await a.tamam(YONETICI, 'üretenleri ve hurda nedenlerini oku', 'GET', '/api/adimli-emirler/elle-hareket/secenekler');
    const satir = (saglam: Toplam, hurda?: Toplam): Record<string, unknown> => ({
      operasyonlar: [{ isEmriId: op10.id, saglam, ...(hurda === undefined ? {} : { hurda }) }], operatorId: sayi(secenek, 'operatorler', 0, 'id'), tarih: null,
      neden: 'BNZ sayım düzeltmesi', hurdaNedeniId: sayi(secenek, 'hurdaNedenleri', 0, 'id'),
    });
    // Kişi tablodaki sayıyı görür, kontrol penceresini açar, sonra kaydeder.
    const tablodan = async (ad: string, gorulen: Record<string, number | null>, g: Record<string, unknown>): Promise<void> => {
      await a.sayilar(YONETICI, `Y7: tablo ${ad} önce doğru sayıyı gösterir`, '4770 K15', gorulen, async () => {
        const t = await a.oku(YONETICI, `${TABLO}?suzgec=hepsi&ara=${encodeURIComponent(e.no)}`);
        const op = liste(liste(t, 'satirlar').find((x) => alan(x, 'emirId') === e.id), 'operasyonlar').find((x) => alan(x, 'isEmriId') === op10.id);
        return { saglam: alan(op, 'saglam') as number | null, hurda: alan(op, 'hurda') as number | null };
      });
      const k = await a.tamam(YONETICI, `${ad} kontrol et`, 'POST', `${TABLO}/kontrol`, g);
      await a.tamam(YONETICI, `${ad} kaydet`, 'POST', `${TABLO}/kaydet`, { ...g, onaylanan: liste(k, 'engeller') });
    };

    const ilk = { saglam: 10, hurda: 0, hamA: 5, hamB: 0, saglamA: 6, saglamB: 4, eksi: 0 };
    await a.sayilar(DEPO, 'Y7: 10 sağlam iki lottan çıkar (masa)', 'elle hesap: A lotu 6, B lotu 4 parça', ilk, durum);
    await a.tamam(YONETICI, 'yalnız kontrol et, vazgeç', 'POST', `${TABLO}/kontrol`, satir({ eski: 10, yeni: 5 }, { eski: 0, yeni: 5 }));
    await a.ret(MUDUR, 'Y7: sayım düzeltme yetkisi olmayan müdür terminalin sayımını azaltamaz', 'POST', `${TABLO}/kaydet`,
      { ...satir({ eski: 10, yeni: 5 }, { eski: 0, yeni: 5 }), onaylanan: [] }, 403, /sayım düzeltme yetkisi/);
    await a.sayilar(DEPO, 'Y7: kontrol ve yetkisiz kayıt hiçbir şey yazmaz', '4770 K17, K24', ilk, durum);

    await tablodan('düzeltmeyi', { saglam: 10, hurda: 0 }, satir({ eski: 10, yeni: 5 }, { eski: 0, yeni: 5 }));
    const duzelmis = { saglam: 5, hurda: 5, hamA: 5, hamB: 0, duran: 5, eksi: 0 };
    await a.sayilar(DEPO, 'Y7: masadan düzeltmede iki lotun hammaddesi kıpırdamaz', '4770 K20, Risk R2; elle hesap: 5 sağlam + 5 hurda = 10', duzelmis, durum);

    await a.ret(YONETICI, 'Y7: açık kalmış eski sekmeden gelen kayıt reddedilir', 'POST', `${TABLO}/kaydet`, { ...satir({ eski: 10, yeni: 8 }), onaylanan: [] }, 409, /değiş/i);
    await a.sayilar(DEPO, 'Y7: reddedilen kayıt iz bırakmaz', '4770 K22', duzelmis, durum);

    await tablodan('geri almayı', { saglam: 5, hurda: 5 }, satir({ eski: 5, yeni: 10 }, { eski: 5, yeni: 0 }));
    await a.sayilar(DEPO, 'Y7: geri alınan düzeltme iki lotu baştaki hâline getirir', '4770 K20: iki yönde aynı lotlar', ilk, durum);
  }),
});
