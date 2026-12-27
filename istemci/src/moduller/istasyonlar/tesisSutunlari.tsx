import { Link } from 'react-router-dom';
import { kaynakMetni } from '#paylasilan/sozlesme/uretim-kaynagi-sabitleri.ts';
import { kayitIziSutunu, Rozet, Simge, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { BagliSayfaBaglantisi, haritaAdresi } from './bagliSayfa.tsx';
import { KAPASITE_KAYNAGI_ADLARI, MAKINE_DURUM_ADLARI, MAKINE_DURUM_TONLARI, TIP_ADLARI } from './etiketler.ts';
import { operatorMetni, tezgahSayisi } from './tesis.ts';
import { ALINAMADI, GIRILMEMIS, istasyonBasligi, type IstasyonSatiri, type MakineSatiri, type TesisSatiri } from './tesisSatirlari.ts';

type S = Sutun<TesisSatiri>;

// Sütun başlığı "Operatör / makine" olduğu için hücre yalnız değeri yazar; uzun anlatım hücrenin ipucundadır.
export const operatorKisa = (oran: number): string => {
  if (oran === 0) return 'Gerekmez';
  const n = tezgahSayisi(oran);
  return n === null || n === 1 ? oran.toLocaleString('tr-TR', { maximumFractionDigits: 2 }) : `1 / ${String(n)} tezgâh`;
};

const durumTonu = (r: MakineSatiri): RozetTonu => (r.durum === null || r.durumAdi === ALINAMADI ? 'pasif' : MAKINE_DURUM_TONLARI[r.durum.durum]);
const DURUM_SIRASI = [MAKINE_DURUM_ADLARI.ariza, MAKINE_DURUM_ADLARI.bakim, ALINAMADI, GIRILMEMIS, MAKINE_DURUM_ADLARI.calisir];
// Hücrede yalnız ilgilenilecek durum rozetlenir; tam döküm ipucundadır.
const ROZETLENEN = 3;
const makineKunyesi = ({ makine: x }: MakineSatiri) => [x.kod, x.ad, x.markaModel, x.seriNo].filter(Boolean).join(' ');
const aktifMakineler = (r: IstasyonSatiri) => r.altlar.filter((x) => x.aktif);

// Boş hücreyi (—) tablo çizer; bunun için hücre bileşen değil, null dönebilen işlevdir.
function makineOzeti(r: IstasyonSatiri) {
  const makineler = aktifMakineler(r);
  if (makineler.length === 0) return null;
  const sayilar = DURUM_SIRASI.map((ad, sira) => ({ ad, sira, ilk: makineler.find((x) => x.durumAdi === ad), n: makineler.filter((x) => x.durumAdi === ad).length }));
  const metin = (x: { ad: string; n: number }) => `${String(x.n)} ${x.ad.toLocaleLowerCase('tr-TR')}`;
  return (
    <span className="tc-ist-rozetler" title={sayilar.filter((x) => x.n > 0).map(metin).join(', ')}>
      {makineler.length} makine
      {sayilar.map((x) => (x.ilk && x.sira < ROZETLENEN ? <Rozet key={x.ad} ton={durumTonu(x.ilk)}>{metin(x)}</Rozet> : null))}
    </span>
  );
}

function kisiHucresi(r: IstasyonSatiri) {
  const l = kisiAdlari(r);
  if (l === null) return <span className="tc-ist-ipucu">{ALINAMADI}</span>;
  if (l.length === 0) return null;
  return <span title={l.join(', ')}>{l[0]}{l.length > 1 && <small className="tc-ist-ipucu"> +{l.length - 1}</small>}</span>;
}
const kisiAdlari = (r: IstasyonSatiri): string[] | null => (r.kisiler === null || r.ekipler === null ? null
  : [...new Map(r.kisiler.map((k) => [k.kisiId, k.ad])).values(), ...r.ekipler.map((e) => `${e.ad} (${String(e.uye)})`)]);

const kodu = (r: TesisSatiri) => (r.tur === 'istasyon' ? r.istasyon.kod : r.tur === 'bos' ? null : r.makine.kod);
const pasifEki = (r: TesisSatiri) => (r.aktif ? null : <> <Rozet ton="pasif">Pasif</Rozet></>);
const istasyonda = <T,>(oku: (r: IstasyonSatiri) => T) => (r: TesisSatiri): T | null => (r.tur === 'istasyon' ? oku(r) : null);
const makinede = <T,>(oku: (r: MakineSatiri) => T) => (r: TesisSatiri): T | null => (r.tur === 'alt' || r.tur === 'makine' ? oku(r) : null);

const KOD: S = { anahtar: 'kod', baslik: 'Kod', mono: true, kirilmaz: true, sabit: 'sol', hucre: kodu };
const NOT: S = { anahtar: 'not', baslik: 'Not', hucre: makinede((r) => r.durum?.aciklama) };
const DURUM: S = { anahtar: 'durum', baslik: 'Durum', csv: (r) => (r.aktif ? 'Aktif' : 'Pasif'), hucre: (r) => (r.tur === 'bos' ? null : <Rozet ton={r.aktif ? 'tamam' : 'pasif'}>{r.aktif ? 'Aktif' : 'Pasif'}</Rozet>) };
const IZ: S = kayitIziSutunu((r) => (r.tur === 'istasyon' ? r.istasyon.iz : r.tur === 'bos' ? null : r.makine.iz));

// Okunamayan plan ayarı sayı uydurmaz; satırı olmayan istasyonu plan verim %100, operatör 1 sayar ve hücre bunun varsayılan olduğunu yazar.
const planHucresi = (oku: (p: NonNullable<IstasyonSatiri['plan']>) => string, ipucu?: (p: NonNullable<IstasyonSatiri['plan']>) => string) => (r: TesisSatiri) => {
  if (r.tur !== 'istasyon') return null;
  if (r.plan === null) return ALINAMADI;
  return <span title={ipucu?.(r.plan)}>{oku(r.plan)}{r.plan.varsayilan && <small className="tc-ist-ipucu"> varsayılan</small>}</span>;
};

// Ağaç: satır istasyon, okla açılan alt satır makinesi. Makinenin markası ve seri numarası satırda yazmaz; aramada ve CSV'de vardır.
export function agacSutunlari({ islemler, haritaVar, istasyonYazar }: { islemler: readonly string[]; haritaVar: boolean; istasyonYazar: boolean }): S[] {
  return [
    KOD,
    { anahtar: 'ad', baslik: 'İstasyon', csv: (r) => (r.tur === 'istasyon' ? r.istasyon.ad : r.tur === 'bos' ? 'İstasyon yok' : r.makine.ad),
      hucre: (r) => {
        if (r.tur === 'istasyon') return <>{r.istasyon.ad}{pasifEki(r)}</>;
        if (r.tur !== 'bos') return <>{r.makine.ad}{pasifEki(r)}</>;
        const metin = r.pasifIstasyonVar ? 'Aktif istasyon yok' : 'İstasyon yok';
        return <span className="tc-ist-rozetler tc-ist-ipucu">{istasyonYazar && r.aktif ? <><Simge ad="plus" boyut="k" /> {metin} · ekle</> : metin}</span>;
      } },
    { anahtar: 'calisma', baslik: 'Makine durumu', siraDegeri: (r) => (r.tur === 'istasyon' ? aktifMakineler(r).length : null),
      csv: (r) => (r.tur === 'istasyon' ? aktifMakineler(r).map((x) => `${makineKunyesi(x)}: ${x.durumAdi}`).join('; ') : r.tur === 'bos' ? null : `${makineKunyesi(r)}: ${r.durumAdi}`),
      hucre: (r) => (r.tur === 'istasyon' ? makineOzeti(r) : r.tur === 'bos' ? null : <Rozet ton={durumTonu(r)}>{r.durumAdi}</Rozet>) },
    // Makine satırında eksik olmaz; arızanın nedeni açılan satırın ilk ekranda görünen yerinde, burada yazar.
    { anahtar: 'eksik', baslik: 'Eksik', csv: (r) => r.eksik.join(', '),
      hucre: (r) => (r.eksik.length > 0 ? <span className="tc-ist-rozetler tc-ist-eksik">{r.eksik.map((e) => <Rozet key={e} ton="uyari">{e}</Rozet>)}</span>
        : r.tur === 'alt' && r.durum?.aciklama ? <span className="tc-ist-ipucu">{r.durum.aciklama}</span> : null) },
    { anahtar: 'sorumlu', baslik: 'Sorumlu', hucre: istasyonda((r) => r.istasyon.sorumluAd) },
    { anahtar: 'kisi', baslik: 'Kişi', csv: istasyonda((r) => kisiAdlari(r)?.join(', ') ?? ALINAMADI), hucre: istasyonda(kisiHucresi) },
    { anahtar: 'tur', baslik: 'Tür', hucre: (r) => (r.tur === 'istasyon' ? TIP_ADLARI[r.istasyon.tip] : r.tur === 'bos' ? null : r.makine.tur) },
    { anahtar: 'kapasite', baslik: 'Kapasite', kirilmaz: true, hucre: istasyonda((r) => (r.istasyon.kapasiteKaynagi ? KAPASITE_KAYNAGI_ADLARI[r.istasyon.kapasiteKaynagi] : null)) },
    { anahtar: 'verim', baslik: 'Verim %', hizala: 'sag', kirilmaz: true, siraDegeri: istasyonda((r) => r.plan?.verim ?? null),
      csv: istasyonda((r) => r.plan?.verim ?? ALINAMADI), hucre: planHucresi((p) => p.verim.toLocaleString('tr-TR', { maximumFractionDigits: 2 })) },
    { anahtar: 'operator', baslik: 'Operatör / makine', kirilmaz: true, siraDegeri: istasyonda((r) => r.plan?.operator ?? null),
      suzgecMetni: istasyonda((r) => (r.plan === null ? ALINAMADI : operatorKisa(r.plan.operator))),
      csv: istasyonda((r) => r.plan?.operator ?? ALINAMADI), hucre: planHucresi((p) => operatorKisa(p.operator), (p) => operatorMetni(p.operator)) },
    NOT,
    { anahtar: 'sayfa', baslik: 'Bağlantı', csv: false, kirilmaz: true, hucre: (r) => (r.tur === 'istasyon' ? (
      <span className="tc-ist-rozetler" onClick={(o) => { o.stopPropagation(); }}>
        <BagliSayfaBaglantisi s={r.istasyon} islemler={islemler} />
        {haritaVar && <Link className="tc-ist-bag" to={haritaAdresi(r.istasyon.id)} aria-label={`${r.istasyon.kod} haritada göster`}><Simge ad="grid" boyut="k" /> Harita</Link>}
      </span>
    ) : null) },
    { anahtar: 'merkez', baslik: 'İş merkezi', hucre: (r) => (r.merkezId === null ? null : r.grup) },
    IZ, DURUM,
  ];
}

const sayimKaynagi = ({ makine: x, istasyon }: MakineSatiri): string =>
  (x.uretimKaynagi == null ? (istasyon ? 'İstasyona uyar' : '') : kaynakMetni(x.uretimKaynagi, x.uretimElle ?? istasyon?.elleGiris ?? false));

// Makine süzgeçleri: aynı tablo, satır makinenin kendisi. Toplu taşıma, durum verme ve hücreden istasyon değiştirme buradadır.
export const MAKINE_SUTUNLARI: S[] = [
  KOD,
  { anahtar: 'ad', baslik: 'Makine', suzgecMetni: makinede((r) => makineKunyesi(r)), csv: makinede((r) => r.makine.ad), hucre: makinede((r) => <>{r.makine.ad}{pasifEki(r)}</>) },
  { anahtar: 'calisma', baslik: 'Makine durumu', csv: makinede((r) => r.durumAdi), hucre: makinede((r) => <Rozet ton={durumTonu(r)}>{r.durumAdi}</Rozet>) },
  NOT,
  { anahtar: 'tur', baslik: 'Tür', hucre: makinede((r) => r.makine.tur) },
  { anahtar: 'istasyon', baslik: 'İstasyon', hucre: makinede((r) => (r.istasyon ? istasyonBasligi(r.istasyon) : null)) },
  { anahtar: 'kaynak', baslik: 'Üretim kaynağı', kirilmaz: true, hucre: makinede(sayimKaynagi) },
  { anahtar: 'merkez', baslik: 'İş merkezi', hucre: (r) => (r.merkezId === null ? null : r.grup) },
  IZ, DURUM,
];
