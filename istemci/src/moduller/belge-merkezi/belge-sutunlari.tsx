import type { BelgeSatiri, KucukResim } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { BAGSIZ_ADI, BAG_ADI, type RevizyonGorunumu } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import { Rozet, Simge, kayitIziSutunu, kisaParca, type KisaTarif, type Sutun } from '../../ortak/arayuz/index.ts';
import { KULLANIM_ADLARI, TUR_ADI, TUR_SIMGESI } from './gosterim.ts';
import { revKoduMetni } from './revizyon-kodu.ts';
import { OnizlemeAlani, ResimHucresi } from './SatirOnizlemesi.tsx';
import { KaynakEskiRozeti, KullanimRozeti } from './Turev.tsx';

// Kendi malzeme bağı ya da türevde kaynağınınki; başka kayda bağlı belgede parça yoktur.
export const malzemeNo = (b: BelgeSatiri): number | null => (b.bag?.hedefModul === 'malzemeler' ? b.bag.hedefId : null);

export const REVIZYON_ADI: Record<RevizyonGorunumu, string> = { taslak: 'Yalnız taslak', yayinda: 'Yayında', 'yayinda-taslak': 'Yayında ve yeni taslak' };
// Türev, türünün altında ayrı değerdir ("teknik-resim:kalite"): başlık süzgecinde yalnız orijinaller ya da tek kullanım seçilir.
export function turDegeriAdi(deger: string): string {
  const [tur = '', kullanim] = deger.split(':', 2);
  const ad = (TUR_ADI as Record<string, string>)[tur] ?? tur;
  return kullanim === undefined ? ad : `${ad}, ${((KULLANIM_ADLARI as Record<string, string>)[kullanim] ?? kullanim).toLocaleLowerCase('tr')} türevi`;
}

const digerBaglar = (b: BelgeSatiri): number => (!b.bag || b.bag.kaynaktan ? 0 : b.bagSayisi - 1);
function bagMetni(b: BelgeSatiri): string {
  if (!b.bag) return BAGSIZ_ADI;
  const ad = [b.bag.kod, b.bag.ad].filter((m) => m !== null).join(' ');
  return b.bag.hedefModul === 'malzemeler' && ad !== '' ? ad : [BAG_ADI[b.bag.hedefModul], ad].filter((m) => m !== '').join(' ');
}

// Malzemede stok kodu ve adı, makinede makine adı; adı bilinmeyen kayıtta yalnız türü yazılır.
function BagHucresi({ b }: { b: BelgeSatiri }) {
  if (!b.bag) return <span className="tc-cz-ipucu">{BAGSIZ_ADI}</span>;
  const digerleri = digerBaglar(b);
  return (
    <span className="tc-cz-bag">
      {b.bag.kod !== null ? <span className="tc-cz-bag-kod mono">{b.bag.kod}</span> : <span className="tc-cz-ipucu">{BAG_ADI[b.bag.hedefModul]}</span>}
      {b.bag.ad !== null && <span className="tc-cz-bag-ad">{b.bag.ad}</span>}
      {digerleri > 0 && <span className="tc-cz-ipucu">ve {digerleri} kayıt daha</span>}
      {b.bag.kaynaktan && <span className="tc-cz-ipucu">Kaynak çizimden</span>}
    </span>
  );
}

// Yeni revizyonun dosyasını açandan ve düzenleyenden başkası yüklemiş olabilir; ilk dosyayı yükleyen zaten açandır.
const sonYukleyen = (b: BelgeSatiri): string | null => (b.sonHarf === 'A' ? null : b.yukleyenAd ?? null);
const revizyonMetni = (b: BelgeSatiri): string => {
  const taslak = `Taslak ${revKoduMetni(b.sonRevKodu)}`;
  if (b.yayindakiHarf === null) return taslak;
  return b.sonHarf === b.yayindakiHarf ? revKoduMetni(b.yayindakiRevKodu) : `${revKoduMetni(b.yayindakiRevKodu)}, ${taslak}`;
};
function RevizyonRozetleri({ b }: { b: BelgeSatiri }) {
  return (
    <span className="tc-cz-rev">
      {b.yayindakiHarf !== null && <Rozet ton="tamam">{revKoduMetni(b.yayindakiRevKodu)}</Rozet>}
      {b.sonHarf !== b.yayindakiHarf && <Rozet ton="uyari">Taslak {revKoduMetni(b.sonRevKodu)}</Rozet>}
    </span>
  );
}
function RevizyonHucresi({ b }: { b: BelgeSatiri }) {
  const yukleyen = sonYukleyen(b);
  return (
    <span className="tc-cz-bag">
      <RevizyonRozetleri b={b} />
      {yukleyen !== null && <span className="tc-cz-ipucu">Yükleyen {yukleyen}</span>}
    </span>
  );
}

function AdHucresi({ b }: { b: BelgeSatiri }) {
  // 3468-2 (D): türev orijinalinin altında girintili; kullanımı, kaynağı ve "Kaynağı eski" durumu satırda.
  if (b.kullanim && b.kaynak) {
    return (
      <span className="tc-cz-liste-turev">
        <span className="tc-cz-ad"><Simge ad="layers" />{b.ad}</span>
        <span className="tc-cz-liste-turev-alt">
          <KullanimRozeti kullanim={b.kullanim} />
          <span>Kaynak {b.kaynak.ad} · <span className="mono">Rev {revKoduMetni(b.kaynak.revKodu)}</span></span>
          {b.kaynak.eski && <KaynakEskiRozeti />}
        </span>
      </span>
    );
  }
  return (
    <span className="tc-cz-ad">
      <Simge ad={TUR_SIMGESI[b.tur]} />
      <span className="tc-cz-bag"><span>{b.ad}</span>{(b.turevSayisi ?? 0) > 0 && <span className="tc-cz-ipucu tc-cz-turev-sayisi">{b.turevSayisi} türev</span>}</span>
    </span>
  );
}

const IZ_SUTUNU = kayitIziSutunu<BelgeSatiri>((b) => b.iz);
export const IZ_ANAHTARI = IZ_SUTUNU.anahtar;

export function belgeSutunlari(resimler: ReadonlyMap<number, KucukResim>): Sutun<BelgeSatiri>[] {
  const parca = (b: BelgeSatiri) => { const no = malzemeNo(b); return no === null ? undefined : resimler.get(no); };
  return [
    { anahtar: 'ad', baslik: 'Belge', sirala: true, suzgecsiz: true, csv: (b) => b.ad, hucre: (b) => <OnizlemeAlani b={b} parca={parca(b)}><AdHucresi b={b} /></OnizlemeAlani> },
    { anahtar: 'resim', baslik: 'Resim', csv: false, kartta: true, hucre: (b) => <ResimHucresi b={b} parca={parca(b)} /> },
    { anahtar: 'malzeme', baslik: 'Bağlı malzeme', sirala: true, kartta: true, kartTamSatir: true, csv: bagMetni, hucre: (b) => <BagHucresi b={b} /> },
    { ...IZ_SUTUNU, sirala: true },
    { anahtar: 'revizyon', baslik: 'Revizyon', sirala: true, kartta: true, kirilmaz: true, csv: revizyonMetni, hucre: (b) => <RevizyonHucresi b={b} /> },
    {
      anahtar: 'tur', baslik: 'Tür', sirala: true, kartta: true, csv: (b) => turDegeriAdi(b.kullanim ? `${b.tur}:${b.kullanim}` : b.tur),
      hucre: (b) => <span className="tc-cz-bag"><span>{TUR_ADI[b.tur]}</span><span className="tc-cz-ipucu mono">{b.dosyaTuru.toUpperCase()}</span></span>,
    },
  ];
}

// Dosyada her değer kendi sütunundadır: ekranda hücre altında duran dosya türü, güncelleme ve son yükleyen ayrı yazılır.
const metin = (anahtar: string, baslik: string, deger: (b: BelgeSatiri) => string | null): Sutun<BelgeSatiri> => ({ anahtar, baslik, csv: deger, hucre: deger });
export const csvSutunlari = (): Sutun<BelgeSatiri>[] => [
  ...belgeSutunlari(new Map()),
  metin('dosya', 'Dosya', (b) => b.dosyaTuru.toUpperCase()), metin('guncellendi', 'Güncellendi', (b) => b.guncellendi),
  metin('yuklendi', 'Son dosya yüklendi', (b) => b.yuklendi ?? null), metin('yukleyen', 'Son dosyayı yükleyen', (b) => b.yukleyenAd ?? null),
];

export const belgeKisaTarifi: KisaTarif<BelgeSatiri> = (b, sutun) => {
  const digerleri = digerBaglar(b);
  const yukleyen = sonYukleyen(b);
  return {
    baslik: kisaParca(b.ad, 'ad'),
    rozet: kisaParca(<RevizyonRozetleri b={b} />, 'revizyon'),
    alt: [kisaParca(`${turDegeriAdi(b.kullanim ? `${b.tur}:${b.kullanim}` : b.tur)} ${b.dosyaTuru.toUpperCase()}`, 'tur'), kisaParca(b.kaynak?.eski ? 'Kaynağı eski' : null)],
    satirlar: [
      [kisaParca(`${bagMetni(b)}${digerleri > 0 ? ` ve ${String(digerleri)} kayıt daha` : ''}`, 'malzeme')],
      [kisaParca(`Açan ${b.iz?.acan.ad ?? '—'}`), kisaParca(b.iz?.duzenleyen ? `Düzenleyen ${b.iz.duzenleyen.ad ?? '—'}` : null), kisaParca(yukleyen === null ? null : `Yükleyen ${yukleyen}`)],
    ],
    sag: sutun('resim').icerik,
    ok: true,
  };
};
