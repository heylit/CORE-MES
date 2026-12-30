import { useQuery } from '@tanstack/react-query';
import type { Islem } from '#paylasilan/islemler.ts';
import type { GidisatOlcusu, IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import type { PanelCevabi, StokOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { CubukGrafikKarti, sayi as grafikSayi } from '../../ortak/arayuz/grafik/grafikler.tsx';
import { useKaynakBildir } from '../../ortak/arayuz/pano-baglami.ts';
import type { AnaSayfaKaynagi } from '../../ortak/rota/ana-sayfa.ts';
import { api } from '../../ortak/veri/api.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { anahtarlar } from './anahtarlar.ts';

// Rol panosu kaynakları (kart 1585, 4594 D2). Pano kartlarıyla aynı özet ucu ve sorgu anahtarı; yetkisiz sayı uçta null gelir.
const useOzet = () => useQuery({ queryKey: [...anahtarlar.hepsi, 'ozet'], queryFn: () => api.get<StokOzetiCevabi>('/stok/ozet') });
const usePanel = () => useQuery({ queryKey: [...anahtarlar.hepsi, 'panel'], queryFn: () => api.get<PanelCevabi>('/stok/panel') });
const sayi = (n: number): string => n.toLocaleString('tr-TR');
const dolu = (n: number | null): n is number => n !== null && n > 0;

// Stoku okuyan işlemler; kartlar ve kaynak aynı kümeyi kullanır.
export const STOK_OKUYAN: readonly Islem[] = ['stok.giris', 'stok.cikis', 'stok.transfer', 'stok.sayim', 'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari', 'stok.geri-al', 'stok.toplama'];

export function eksikEmirKalemi(o: StokOzetiCevabi): IsKalemi[] {
  if (o.eksikEmir === null || o.eksikEmir === 0) return [];
  return [{
    anahtar: 'eksik-emir', baslik: `${sayi(o.eksikEmir)} emrin malzemesi stokta yetmiyor`, ayrinti: 'Kalan sarf stoktan fazla, açık emir',
    aciliyet: 'bugun', sonTarih: null, yol: '/uretim-emirleri', eylem: 'Emirlere bak', neden: 'Malzeme gelmezse emir başlayamaz.', adet: o.eksikEmir,
  }];
}

// Deponun günü: üretimden gelen istek (taşıyan), kritik stok (okuyan, satın alma da), süresi dolan sayım (sayan). İşlemleri eski kartlarınki.
export function istekKalemi(o: StokOzetiCevabi): IsKalemi[] {
  if (!dolu(o.acikIstek)) return [];
  return [{ anahtar: 'istek', baslik: `${sayi(o.acikIstek)} malzeme isteği teslim bekliyor`, ayrinti: 'Üretimden gelen, teslim edilmemiş', aciliyet: 'bugun',
    sonTarih: null, yol: '/stok?pencere=istekler', eylem: 'Teslim et', neden: 'Tezgâh malzemesiz bekler.', adet: o.acikIstek }];
}
export function dusukKalemi(o: StokOzetiCevabi): IsKalemi[] {
  if (!dolu(o.dusukStok)) return [];
  return [{ anahtar: 'dusuk', baslik: `${sayi(o.dusukStok)} malzeme kritik seviyede`, ayrinti: 'Kritik seviyede ya da altında', aciliyet: 'hafta',
    sonTarih: null, yol: '/stok/malzemeler?durum=kritik', eylem: 'Listele', neden: null, adet: o.dusukStok }];
}
export function sayimKalemi(o: StokOzetiCevabi): IsKalemi[] {
  if (!dolu(o.sayimBekleyen)) return [];
  return [{ anahtar: 'sayim', baslik: `${sayi(o.sayimBekleyen)} konumun sayımı bekliyor`, ayrinti: 'Süresi dolmuş ya da hiç sayılmamış', aciliyet: 'hafta',
    sonTarih: null, yol: '/stok?tur=sayim', eylem: 'Say', neden: null, adet: o.sayimBekleyen }];
}

const olcu = (anahtar: string, ad: string, deger: number | null, birim: string): GidisatOlcusu =>
  ({ anahtar, ad, deger, birim, kiyas: null, plan: null, seri: [], dagilim: [] });

// Halkalar ayrı kaynaklardır: her biri kendi işlemiyle görünür (istek taşıyana, kritik ve hareket stoğu okuyana).
export const istekOlcusu = (o: StokOzetiCevabi): GidisatOlcusu[] => [olcu('acik-istek', 'Açık malzeme isteği', o.acikIstek, 'istek')];
export const kritikOlcusu = (p: PanelCevabi): GidisatOlcusu[] => [olcu('kritik-eksi', 'Kritik ya da eksi stok', p.kritik + p.eksi, 'malzeme')];

// Bugünkü hareket kaydı yoksa değer bilinmez (null); kıyas önceki kayıtlı gün.
export function hareketOlcusu(p: PanelCevabi, bugun: string): GidisatOlcusu[] {
  const gunler = p.gunluk;
  const son = gunler.at(-1);
  const bugunku = son?.gun === bugun ? son : undefined;
  const onceki = bugunku === undefined ? son : gunler.at(-2);
  const toplam = (g: { giris: number; cikis: number }) => g.giris + g.cikis;
  return [{
    anahtar: 'hareket', ad: 'Bugün stok hareketi', deger: bugunku === undefined ? null : toplam(bugunku), birim: 'hareket', plan: null, dagilim: [],
    kiyas: onceki === undefined ? null : { etiket: `${onceki.gun.slice(8)}.${onceki.gun.slice(5, 7)}`, deger: toplam(onceki), iyiYon: null },
    seri: gunler.map(toplam),
  }];
}

function ozetKaynagi(uret: (o: StokOzetiCevabi) => IsKalemi[]) {
  return function Kaynak() {
    const o = useOzet();
    useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : uret(o.data));
    return null;
  };
}
const Istek = ozetKaynagi(istekKalemi);
const Dusuk = ozetKaynagi(dusukKalemi);
const Sayim = ozetKaynagi(sayimKalemi);

function panelKaynagi(uret: (p: PanelCevabi) => GidisatOlcusu[]) {
  return function Kaynak() {
    const p = usePanel();
    useKaynakBildir(p.isError ? null : p.data === undefined ? undefined : uret(p.data));
    return null;
  };
}
function IstekOlcusu() {
  const o = useOzet();
  useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : istekOlcusu(o.data));
  return null;
}
const KritikOlcusu = panelKaynagi(kritikOlcusu);
const HareketOlcusu = panelKaynagi((p) => hareketOlcusu(p, tesisGunu(Date.now())));

function HareketGrafigi() {
  const p = usePanel();
  const g = p.data?.gunluk ?? [];
  return (
    <CubukGrafikKarti baslik="Stok hareketi, son 7 gün" alt="Giriş ve çıkış sayısı; sayım farkı dahil" simge="box" yol="/stok"
      hata={p.isError} yuklendi={p.data !== undefined} etiketler={g.map((x) => `${x.gun.slice(8)}.${x.gun.slice(5, 7)}`)} bicim={(n) => `${grafikSayi(n, 0)} hareket`}
      seriler={[{ ad: 'Giriş', degerler: g.map((x) => x.giris) }, { ad: 'Çıkış', degerler: g.map((x) => x.cikis) }]} />
  );
}

function EksikEmir() {
  const o = useOzet();
  useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : eksikEmirKalemi(o.data));
  return null;
}

export const anaSayfaKaynaklari: AnaSayfaKaynagi[] = [
  { anahtar: 'stok-istek-is', tur: 'is', baslik: 'Malzeme isteği', simge: 'truck', sira: 200, islem: 'stok.transfer', yolunda: 'Teslim bekleyen istek yok', masaustu: 'evet', kaynak: Istek },
  { anahtar: 'stok-dusuk-is', tur: 'is', baslik: 'Kritik stok', simge: 'alert', sira: 205, islem: 'sayfa.stok', veya: STOK_OKUYAN, yolunda: 'Kritik seviyede malzeme yok', masaustu: 'evet', kaynak: Dusuk },
  { anahtar: 'stok-sayim-is', tur: 'is', baslik: 'Sayım', simge: 'clock', sira: 230, islem: 'stok.sayim', yolunda: 'Sayımı geçen konum yok', masaustu: 'evet', kaynak: Sayim },
  { anahtar: 'stok-istek-olcu', tur: 'gidisat', baslik: 'Malzeme isteği', simge: 'truck', sira: 320, islem: 'stok.transfer', widget: { yol: '/stok?pencere=istekler' }, masaustu: 'evet', kaynak: IstekOlcusu },
  { anahtar: 'stok-kritik-olcu', tur: 'gidisat', baslik: 'Kritik stok', simge: 'alert', sira: 330, islem: 'sayfa.stok', veya: STOK_OKUYAN, widget: { yol: '/stok/malzemeler?durum=kritik' }, masaustu: 'evet', kaynak: KritikOlcusu },
  { anahtar: 'stok-hareket-olcu', tur: 'gidisat', baslik: 'Stok hareketi', simge: 'box', sira: 340, islem: 'sayfa.stok', veya: STOK_OKUYAN, seyrek: true, widget: { yol: '/stok' }, masaustu: 'evet', kaynak: HareketOlcusu },
  { anahtar: 'stok-hareket-grafik', tur: 'grafik', baslik: 'Stok hareketi', simge: 'box', sira: 320, bolum: 'teslim', anaSayfada: true, islem: 'sayfa.stok', veya: STOK_OKUYAN, kaynak: HareketGrafigi },
  { anahtar: 'stok-eksik-emir-is', tur: 'is', baslik: 'Malzeme', simge: 'box', sira: 210, islem: 'sayfa.stok', veya: STOK_OKUYAN, yolunda: 'Malzemesi eksik emir yok', masaustu: 'evet', kaynak: EksikEmir },
];
