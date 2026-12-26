import { Fragment, isValidElement, type ReactNode } from 'react';
import { Simge } from './Simge.tsx';

// Telefonda kısa kayıt: listenin bir satırı başlık, soluk kimlik satırı ve bir iki bilgi satırıyla durur; kalan sütunlar "Ayrıntı"da
// açılır. Parça, yazısıyla birlikte hangi sütunların yerini tuttuğunu da söyler: çizilen parçanın sütunu "Ayrıntı"da yinelenmez,
// çizilmeyen parçanın dolu sütunu orada kalır. Hangi sütunun düştüğü ayrı bir listede tutulmaz; unutulan sütun kaybolmaz, "Ayrıntı"da görünür.
export interface KisaParca { icerik: ReactNode; sutunlar: readonly string[] }

// Sütunun söylediğinin yalnız bir kısmını yazan parça o sütunu bildirmez; sütun bütünüyle "Ayrıntı"da kalır.
export const kisaParca = (icerik: ReactNode, ...sutunlar: string[]): KisaParca => ({ icerik, sutunlar });

type Parca = KisaParca | null;

export interface KisaKayit {
  baslik: KisaParca;
  // Kaydın durumu; başlığın altındaki satırın sağındadır.
  rozet?: Parca;
  // Başlığın altındaki soluk satır: numara, tür, tarih.
  alt?: readonly Parca[];
  // Bilgi satırları; bir satırın parçaları "·" ile ayrılır, boş satır yer tutmaz.
  satirlar?: readonly (readonly Parca[])[];
  // Uyarı satırları: kapalı kayıtta bilgi satırlarının altındadır. Bildirdikleri sütun "Ayrıntı"nın başında bütünüyle (nedeni ve
  // düğmesiyle) durur; kayıt açılınca uyarı burada yinelenmez.
  uyarilar?: readonly (readonly Parca[])[];
  // Serbest metin (kişinin yazdığı açıklama): kapalı kayıtta en çok iki satır, açılınca bütünü.
  not?: Parca;
  // Kapalı kayıtta "Ayrıntı"nın sağında duran; verilmezse sağa sabit sütunun (işlem) hücresi. null: orası boş kalır.
  sag?: ReactNode;
  // Kayda basınca sayfası açılır: rozetin yanında ok.
  ok?: boolean;
}

// `sutun('x')` listenin kendi hücresini parça olarak verir; hücre ikinci kez tarif edilmez.
export type KisaTarif<S> = (satir: S, sutun: (anahtar: string) => KisaParca) => KisaKayit;

export interface KisaDuzen {
  baslik: ReactNode;
  rozet: ReactNode;
  alt: ReactNode[];
  satirlar: ReactNode[][];
  uyarilar: ReactNode[][];
  not: ReactNode;
  sag: ReactNode;
  ok: boolean;
  // Kısa kayıtta yazdığı için "Ayrıntı"da yinelenmeyecek sütunlar.
  yazilan: ReadonlySet<string>;
  // Uyarısı kapalı kayıtta yazan sütunlar; "Ayrıntı"da önce bunlar gelir ki uyarının nedeni aranmasın.
  uyaran: ReadonlySet<string>;
}

// Tek başına çizgi de boştur: listenin "bilgi yok" hücresi kısa kayıtta satır tutmaz.
const bos = (d: ReactNode) => d === null || d === undefined || d === '' || d === false || d === '—';

// `gizli`: kullanıcının Tablo seçenekleri'nden kapattığı sütun; bildirdiği bütün sütunları kapalı olan parça çizilmez, başlık hiç düşmez.
// `hucre`: listenin o sütundaki hücresi; boş hücrenin sütunu "Ayrıntı"da da sayılmaz.
export function kisaDuzen(k: KisaKayit, gizli: (sutun: string) => boolean, hucre: (sutun: string) => ReactNode): KisaDuzen {
  const yazilan = new Set(k.baslik.sutunlar);
  const cizilir = (p: KisaParca) => !bos(p.icerik) && !(p.sutunlar.length > 0 && p.sutunlar.every(gizli));
  const al = (p: Parca | undefined): ReactNode => {
    if (!p) return null;
    for (const s of p.sutunlar) if (cizilir(p) || bos(hucre(s))) yazilan.add(s);
    return cizilir(p) ? p.icerik : null;
  };
  const dizi = (l: readonly Parca[] | undefined) => (l ?? []).map(al).filter((x) => x !== null);
  const uyarilar = (k.uyarilar ?? []).map((l) => l.flatMap((p) => (p && cizilir(p) ? [p] : []))).filter((l) => l.length > 0);
  return {
    baslik: k.baslik.icerik, rozet: al(k.rozet), alt: dizi(k.alt), satirlar: (k.satirlar ?? []).map(dizi).filter((l) => l.length > 0),
    uyarilar: uyarilar.map((l) => l.map((p) => p.icerik)), uyaran: new Set(uyarilar.flat().flatMap((p) => p.sutunlar)),
    not: al(k.not), sag: k.sag, ok: k.ok === true, yazilan,
  };
}

// Kaydın düğmesine erişilebilir ad: başlık ve numarası (aynı adlı iki kayıt ayırt edilsin).
export const kisaAdi = (d: KisaDuzen): string => [d.baslik, d.alt[0]].filter((x) => typeof x === 'string').join(' ');

const tekSozcuk = (d: ReactNode): boolean => {
  const yazi = isValidElement<{ children?: ReactNode }>(d) ? d.props.children : d;
  return typeof yazi === 'number' || (typeof yazi === 'string' && !/\s/.test(yazi));
};

// Ayraç kendinden sonraki parçanın içindedir, satır ayracın önünden bölünür: alt satıra inen parçanın noktası üst satırın sonunda asılı kalmaz.
// Tek sözcük (numara, tarih) ortasından bölünmez, sığmazsa bütün iner. Ayraçtan sonraki öğe de bütündür: bölünmez boşluk, rozet ya da
// kutu gibi çizilen bir öğeye tutunmaz, nokta yine yukarıda kalırdı.
const diz = (parcalar: readonly ReactNode[], ilk = 0) => parcalar.map((p, i) => {
  const ayrac = i + ilk > 0;
  return (
    <Fragment key={i}>
      {ayrac && ' '}
      <span data-tek={tekSozcuk(p) || (ayrac && isValidElement(p)) ? '' : undefined}>{ayrac && <span className="tc-kisa-ayrac">{'·\u00a0'}</span>}{p}</span>
    </Fragment>
  );
});

export function KisaKayitIcerigi({ d, acik }: { d: KisaDuzen; acik: boolean }) {
  return (
    <div className="tc-kisa">
      <div className="tc-kisa-baslik">{d.baslik}</div>
      {(d.alt.length > 0 || !bos(d.rozet)) && (
        // Rozet ilk parçadan (numara) sonra gelir: yanına sığıyorsa aynı satırın sağındadır, kalan parçalar onun yanından akar.
        <div className="tc-kisa-alt">
          {diz(d.alt.slice(0, 1))}
          {!bos(d.rozet) && <span className="tc-kisa-rozet">{d.rozet}{d.ok && <Simge ad="chev-right" boyut="k" />}</span>}
          {diz(d.alt.slice(1), 1)}
        </div>
      )}
      {[...d.satirlar, ...(acik ? [] : d.uyarilar)].map((l, i) => <div key={i} className="tc-kisa-satir">{diz(l)}</div>)}
      {!bos(d.not) && <div className="tc-kisa-not">{d.not}</div>}
    </div>
  );
}
