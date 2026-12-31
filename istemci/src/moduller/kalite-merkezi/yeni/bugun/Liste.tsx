import { useMemo, type MutableRefObject } from 'react';
import { Dugme, kisaParca, Rozet, Tablo, useIzgaraListesi, type KisaTarif, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { sadelestir } from '../../../../ortak/veri/arama-metni.ts';
import { trd } from '../bicim.ts';
import { useKmMenusu } from '../KmMenusu.tsx';
import { bugun } from '../kurallar.ts';
import { Iki } from '../uygunsuzluk/ortak.tsx';
import { gecikti, KATEGORILER, suzgecAdi, suzgeceUyar, SUZGECLER, suzgecOku, type IsGrubu, type SiralananIs, type Suzgec } from './kategoriler.ts';

export interface IsSatiri extends SiralananIs {
  anahtar: string; konu: string;
  // `alt` konunun altında yazar; `ayrinti` yalnız aramada, ipucunda ve CSV'dedir.
  alt: string | null; ayrinti: string | null;
  parcaNo: string | null; parcaAd: string | null; emir: string | null; lot: string | null; miktar: string | null; kimde: string | null;
  // Beklemenin saati bilinmiyor, yalnız günü: gün içinde saat yazılmaz.
  yalnizGun?: true;
  // Yalnız giriş kontrolünde: satın almadan gelen üç bilgi.
  gelis: { firma: string | null; siparis: string | null; sertifika: 'Var' | 'Yok' | 'Eksik' | null } | null;
}

const turu = (i: IsSatiri): string => KATEGORILER[i.kategori].ad;
const parcaMetni = (i: IsSatiri): string => [i.parcaNo, i.parcaAd].filter(Boolean).join(' ');
const isaret = (i: IsSatiri, simdi: string): string => (i.durduran ? 'Üretimi durduruyor' : gecikti(i, simdi) ? 'Gecikti' : '');
function sure({ beklemeMs, yalnizGun }: IsSatiri): string {
  if (beklemeMs === null) return '';
  const saat = Math.floor(beklemeMs / 3_600_000);
  if (yalnizGun && saat < 24) return 'bugün';
  return saat < 1 ? `${String(Math.floor(beklemeMs / 60_000))} dk` : saat < 24 ? `${String(saat)} saat` : `${String(Math.floor(saat / 24))} gün`;
}
const aramaMetni = (i: IsSatiri): string => sadelestir([turu(i), i.konu, i.alt, i.ayrinti, parcaMetni(i), i.emir, i.lot, i.miktar, i.kimde, i.gelis?.firma, i.gelis?.siparis].filter(Boolean).join(' '));

function sutunlariKur(simdi: string): { is: Sutun<IsSatiri>[]; giris: Sutun<IsSatiri>[] } {
  const konu = (i: IsSatiri) => {
    const m = isaret(i, simdi);
    return <span className="tc-km1-konu" title={i.ayrinti ?? undefined}><Iki ust={<strong>{i.konu}</strong>} alt={m || i.alt ? <>{m && <b className="tc-km-u-gec">{m}</b>}{m && i.alt ? ' · ' : ''}{i.alt}</> : null} /></span>;
  };
  const konuCsv = (i: IsSatiri) => [i.konu, isaret(i, simdi), i.alt, i.ayrinti].filter(Boolean).join(', ');
  const parca: Sutun<IsSatiri> = { anahtar: 'parca', baslik: 'Parça', csv: parcaMetni, hucre: (i) => (i.parcaNo ? <span className="tc-km-u-parca" title={i.parcaAd ?? undefined}><Iki ust={<span className="mono">{i.parcaNo}</span>} alt={i.parcaAd} /></span> : null) };
  const bekliyor: Sutun<IsSatiri> = { anahtar: 'bekliyor', baslik: 'Bekliyor', kirilmaz: true, hizala: 'sag', siraDegeri: (i) => i.beklemeMs, suzgecMetni: (i) => sure(i), csv: (i) => sure(i), hucre: (i) => (i.beklemeMs === null ? null : <span className={i.termin === null && gecikti(i, simdi) ? 'tc-km-u-gec' : undefined}>{sure(i)}</span>) };
  const kimde: Sutun<IsSatiri> = { anahtar: 'kimde', baslik: 'Kimde', csv: (i) => i.kimde, hucre: (i) => (i.kimde ? <span className="tc-km-u-kisi">{i.kimde}</span> : null) };
  const termin: Sutun<IsSatiri> = { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, siraDegeri: (i) => i.termin, suzgecMetni: (i) => (i.termin ? trd(i.termin) : ''), csv: (i) => i.termin, hucre: (i) => (i.termin ? <span className={i.termin < simdi ? 'tc-km-u-gec' : undefined}>{trd(i.termin)}</span> : null) };
  const emir: Sutun<IsSatiri> = { anahtar: 'emir', baslik: 'İş emri / lot', kirilmaz: true, csv: (i) => [i.emir, i.lot].filter(Boolean).join(' '), hucre: (i) => (i.emir || i.lot ? <Iki ust={<span className="mono">{i.emir ?? i.lot}</span>} alt={i.emir ? i.lot : null} /> : null) };
  const miktar: Sutun<IsSatiri> = { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, csv: (i) => i.miktar, hucre: (i) => i.miktar };
  return {
    is: [
      { anahtar: 'tur', baslik: 'İş', kirilmaz: true, csv: turu, hucre: (i) => <Rozet ton={KATEGORILER[i.kategori].ton}>{turu(i)}</Rozet> },
      { anahtar: 'konu', baslik: 'Konu', csv: konuCsv, hucre: konu }, emir, parca, bekliyor, kimde, termin, miktar,
    ],
    giris: [
      { anahtar: 'konu', baslik: 'Gelen', csv: konuCsv, hucre: konu }, parca,
      { anahtar: 'firma', baslik: 'Tedarikçi ve sipariş', csv: (i) => [i.gelis?.firma, i.gelis?.siparis].filter(Boolean).join(' '), hucre: (i) => (i.gelis?.firma || i.gelis?.siparis ? <Iki ust={i.gelis.firma ?? i.gelis.siparis} alt={i.gelis.firma ? i.gelis.siparis : null} /> : null) },
      { anahtar: 'sertifika', baslik: 'Sertifika', kirilmaz: true, csv: (i) => i.gelis?.sertifika ?? null, hucre: (i) => (i.gelis?.sertifika ? <Rozet ton={i.gelis.sertifika === 'Var' ? 'tamam' : 'uyari'}>{i.gelis.sertifika}</Rozet> : null) },
      miktar, bekliyor, kimde, emir,
    ],
  };
}

const kisaKur = (simdi: string): KisaTarif<IsSatiri> => (i) => {
  const m = isaret(i, simdi);
  return {
    baslik: kisaParca(i.konu, 'konu'), rozet: kisaParca(<Rozet ton={i.durduran ? 'hata' : KATEGORILER[i.kategori].ton}>{i.durduran ? m : turu(i)}</Rozet>, 'tur'),
    alt: [parcaMetni(i) ? kisaParca(parcaMetni(i), 'parca') : null, i.emir || i.lot ? kisaParca([i.emir, i.lot].filter(Boolean).join(' / '), 'emir') : null],
    satirlar: [
      [m === 'Gecikti' ? kisaParca(<b className="tc-km-u-gec">{m}</b>, 'konu') : null, i.alt ? kisaParca(i.alt, 'konu') : null],
      [i.miktar ? kisaParca(i.miktar, 'miktar') : null, i.beklemeMs === null ? null : kisaParca(sure(i) === 'bugün' ? 'Bugün açıldı' : `${sure(i)} bekliyor`, 'bekliyor'), i.termin ? kisaParca(`Termin ${trd(i.termin)}`, 'termin') : null, i.kimde ? kisaParca(i.kimde, 'kimde') : null],
    ],
  };
};

interface Ozellikler {
  satirlar: readonly IsSatiri[];
  // Kaynağı gelmeyen süzgecin sayısı yazılmaz: eksik sayı "iş yok" sanılır.
  bilinmeyen: ReadonlySet<IsGrubu>;
  durum: 'tamam' | 'bekliyor' | 'alinamadi';
  suzgec: Suzgec; suzgecYaz: (s: Suzgec) => void; ara: string; araYaz: (v: string) => void;
  gorunen: MutableRefObject<readonly string[]>;
  ac: (anahtar: string) => void;
  menuEki: ReturnType<typeof useKmMenusu>;
}
export function IsListesi({ satirlar: hepsi, bilinmeyen, durum, suzgec, suzgecYaz, ara, araYaz, gorunen, ac, menuEki }: Ozellikler) {
  const menu = useKmMenusu();
  const simdi = bugun();
  const kume = useMemo(() => sutunlariKur(simdi), [simdi]);
  const kisa = useMemo(() => kisaKur(simdi), [simdi]);
  const v = sadelestir(ara.trim());
  const uygun = v === '' ? hepsi : hepsi.filter((i) => { const m = aramaMetni(i); return v.split(/\s+/).every((s) => m.includes(s)); });
  const satirlar = uygun.filter((i) => suzgeceUyar(i, suzgec, simdi));
  const giriste = suzgec === 'giris';
  const sutunlar = giriste ? kume.giris : kume.is;
  const l = useIzgaraListesi<IsSatiri>({ anahtar: giriste ? 'km-kalite-isleri-giris' : 'km-kalite-isleri-5365', sutunlar, satirlar, degerListesi: true });
  gorunen.current = l.satirlar.map((x) => x.anahtar);
  const sayi = (s: Suzgec): number => uygun.filter((i) => suzgeceUyar(i, s, simdi)).length;
  const sayili = (s: Suzgec): boolean => (s === 'tumu' || s === 'geciken' ? bilinmeyen.size === 0 : !bilinmeyen.has(s));
  const bosMesaj = durum === 'bekliyor' ? 'Bekleyen işler okunuyor.'
    : v !== '' ? `“${ara.trim()}” için ${suzgec === 'tumu' ? '' : `${suzgecAdi(suzgec)} süzgecinde `}bekleyen iş yok.`
      : durum === 'alinamadi' ? 'Okunabilen listelerde iş yok.' : suzgec === 'tumu' ? 'Bekleyen iş yok.' : 'Bu süzgeçte bekleyen iş yok.';
  return (
    <Tablo<IsSatiri>
      key={giriste ? 'giris' : 'is'} etiket="Kalite işleri" kip="kayit" kisa={kisa} sutunlar={sutunlar} satirlar={l.satirlar} satirAnahtari={(i) => i.anahtar} satirSec={(i) => { ac(i.anahtar); }}
      siralama={l.siralama} siralamaDegistir={l.siralamaDegistir} izgara={l.izgara}
      arac={{
        arama: { deger: ara, degistir: araYaz, etiket: 'İşlerde ara', yerTutucu: 'Parça, iş emri, lot, kişi' },
        suzgec: {
          etiket: 'İş türü', secili: suzgec, sec: (d) => { suzgecYaz(suzgecOku(d)); },
          secenekler: SUZGECLER.filter((s) => s === 'tumu' || s === suzgec || sayi(s) > 0).map((s) => ({ deger: s, baslik: sayili(s) ? `${suzgecAdi(s)} ${String(sayi(s))}` : suzgecAdi(s) })),
        },
        gorunum: l.gorunum, csv: { ad: `kalite-isleri-${simdi}` }, secenekler: [...menuEki, ...menu],
      }}
      bosMesaj={bosMesaj}
      bosEylem={(
        <span className="tc-km-u-sira">
          {suzgec !== 'tumu' && sayi('tumu') > 0 && <Dugme onClick={() => { suzgecYaz('tumu'); }}>Tümünde {sayi('tumu')} iş</Dugme>}
          {l.suzuluyor && <Dugme simge="x" onClick={l.suzgeciTemizle}>Süzgeci temizle</Dugme>}
        </span>
      )}
    />
  );
}
