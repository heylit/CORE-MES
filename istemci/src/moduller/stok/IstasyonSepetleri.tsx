import { useQuery } from '@tanstack/react-query';
import type { IsMalzemeleriCevabi, IstasyonSepetiSatiri, IstasyonSepetleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { malzemeYetmesi, TESLIM_KUTUSU, useIsMalzemeleri } from './is-malzeme-durumu.ts';
import { hataMetni } from './ortak.tsx';
import { satirAnahtari, teslimeUygun } from './sepet-kalitesi.ts';
import { GelenTeslim, OncekiSepetSatiri, SepetSatiri } from './sepet-satirlari.tsx';
import './stok.css';

// Terminalin iki sepeti (745, karar 758 a): seçili emir için gelen (önceki istasyonda üretilen; Teslim al çeker) ve çıkan (burada
// üretilen; sonraki istasyona gönderilir). Düğmeler Malzeme · Teslim panelinin satırlarıdır; bir komut bütün stok okumalarını yeniler.
export const istasyonSepetleriAnahtari = (istasyonId: number, uretimEmriId: number) => [...TESLIM_KUTUSU, 'istasyon-sepetleri', istasyonId, uretimEmriId] as const;

export const useIstasyonSepetleri = (istasyonId: number | null, uretimEmriId: number | null) => useQuery({
  queryKey: istasyonSepetleriAnahtari(istasyonId ?? 0, uretimEmriId ?? 0),
  queryFn: () => api.get<IstasyonSepetleriCevabi>(`/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${istasyonId}&uretimEmriId=${uretimEmriId}`),
  enabled: istasyonId !== null && uretimEmriId !== null,
  refetchInterval: 60_000,
  retry: false,
});

// Çıkan, burada üretilen parçadır. Teslim alınıp burada bekleyen girdi de istasyonun sepetindedir; işlenmeden gönderilmez, çıkan sayılmaz.
export const buradaUretilen = (x: Pick<IstasyonSepetiSatiri, 'koken'>): boolean => x.koken !== 'teslim';
// Teslim et'in açtığı pencerede gönderilecek satır var mı: SepetSatiri'nın "Etiket bas ve teslim et" düğmesiyle aynı koşul.
export const teslimEdilir = (x: Pick<IstasyonSepetiSatiri, 'koken' | 'sonraki' | 'sonrakiYok' | 'miktar' | 'kaliteDurumu' | 'depoda'>): boolean =>
  x.koken === 'uretim' && x.depoda === undefined && Number(x.miktar) > 0 && teslimeUygun(x) && (x.sonraki !== null || x.sonrakiYok === 'son-adim');

type AdetSatiri = { malzemeId: number; statuId?: number | null | undefined; miktar: string };
// Terminal tüpleri adet gösterir; sepette kg ya da metre satırı da olabilir, onlar adete katılmaz. Birim işin girdilerinden bilinir
// (is-malzemeleri, kartın birimi). Girdi olmayan satır emrin ürünüyse (kodu ürün kodu) üretilen parçadır, adet sayılır. Birimi
// adet olmayan ya da bilinmeyen satır toplama girmez; bütün satırlar sepet penceresinde birimiyle görünür. Emrin ara adım parçası
// (statülü) hammaddenin biriminde durur; sunucunun verdiği bir parçalık miktarla adede çevrilir (4698). Gelende hiçbir satır adede
// çevrilemiyorsa adet bilinmez (null): 40 kg yoldayken 0 yazılmaz.
export function sepetAdetleri(d: IstasyonSepetleriCevabi, isler: IsMalzemeleriCevabi['isler'], uretimEmriId: number, urunKodu: string | null): { gelenAdet: number | null; cikanAdet: number; edilenAdet: number; etiketliAdet: number } {
  const birimler = new Map(isler.filter((x) => x.uretimEmriId === uretimEmriId).flatMap((x) => x.malzemeler).map((m) => [m.malzemeId, m.birim] as const));
  const kodlar = new Map([...d.gelen.bekleyen, ...d.cikan, ...d.edilen].map((x) => [x.malzemeId, x.kod] as const));
  const adetMi = (malzemeId: number): boolean => {
    if (birimler.has(malzemeId)) return birimler.get(malzemeId)?.trim().toLocaleLowerCase('tr') === 'adet';
    const kod = kodlar.get(malzemeId) ?? null;
    return urunKodu !== null && kod !== null && kod === urunKodu;
  };
  const birAdetler = new Map((d.parcaBirimleri ?? []).map((x) => [`${x.malzemeId}:${x.statuId ?? ''}`, x.birAdet] as const));
  const topla = (l: readonly AdetSatiri[]): { adet: number; cevrilmeyen: boolean } => {
    const parcalar = new Map<number, number>();
    let adet = 0;
    let cevrilmeyen = false;
    for (const x of l) {
      const birAdet = birAdetler.get(`${x.malzemeId}:${x.statuId ?? ''}`);
      if (birAdet !== undefined) parcalar.set(birAdet, (parcalar.get(birAdet) ?? 0) + Number(x.miktar));
      else if (adetMi(x.malzemeId)) adet += Number(x.miktar);
      else if (Number(x.miktar) > 0) cevrilmeyen = true;
    }
    // Pay, yuvarlanan stok ve kayan noktalı bölme tam parçayı düşürmesin diyedir.
    for (const [birAdet, miktar] of parcalar) adet += birAdet === 1 ? miktar : Math.floor(miktar / birAdet + 0.01);
    return { adet, cevrilmeyen };
  };
  // 4569: çıkan sepetin etiketli payı (4570 üretim etiketi); satırın miktarını aşan pay sayılmaz.
  const cikan = d.cikan.filter(buradaUretilen);
  const etiketli = cikan.map((x) => ({ malzemeId: x.malzemeId, statuId: x.statuId, miktar: String(Math.min(Number(x.miktar), Number(x.etiketlenen ?? '0'))) }));
  const gelen = topla([...d.gelen.bekleyen, ...d.gelen.yolda]);
  return { gelenAdet: gelen.adet === 0 && gelen.cevrilmeyen ? null : gelen.adet, cikanAdet: topla(cikan).adet, edilenAdet: topla(d.edilen).adet, etiketliAdet: topla(etiketli).adet };
}

// Terminal çipi için iki sepetin satır sayısı ve tüpler için adetleri (aynı okumalar, aynı önbellek); okunamadıysa null.
// edilenAdet (4564): emrin bu istasyondan teslim edilmiş adedi (yoldaki dahil). teslimHazir (4698): şimdi teslim edilebilecek satır var.
export function useIstasyonSepetiSayilari(istasyonId: number | null, uretimEmriId: number | null, urunKodu: string | null = null): { gelen: number; cikan: number; teslimHazir: boolean; gelenAdet: number | null; cikanAdet: number | null; edilenAdet: number | null; etiketliAdet: number | null } | null {
  const s = useIstasyonSepetleri(istasyonId, uretimEmriId);
  const girdiler = useIsMalzemeleri(istasyonId, uretimEmriId);
  if (!s.data || uretimEmriId === null) return null;
  const d = s.data;
  const adet = girdiler.data ? sepetAdetleri(d, girdiler.data.isler, uretimEmriId, urunKodu) : null;
  return { gelen: d.gelen.bekleyen.length + d.gelen.yolda.length, cikan: d.cikan.filter(buradaUretilen).length, teslimHazir: d.cikan.some(teslimEdilir), gelenAdet: adet?.gelenAdet ?? null, cikanAdet: adet?.cikanAdet ?? null, edilenAdet: adet?.edilenAdet ?? null, etiketliAdet: adet?.etiketliAdet ?? null };
}

// 4646: Rota sekmesinde adımın giren ve çıkan malzemesi; tüplerle aynı tanım ve aynı okumalar, adımın istasyonu için. Elde, o istasyondaki
// girdinin adımın kalan işine kaç adet yettiğidir (bir adetliği bilinen en kısıtlı girdi); hesaplanacak girdi yoksa null. Okunamayan
// (kapsam dışı istasyon dahil) ya da istasyonu olmayan adımda null döner; sıfır uydurulmaz. Okunurken undefined.
// girdi (4646 D2): adımın en kısıtlı girdisi; rotadaki Malzeme iste bunu ister. Bir adetliği bilinen girdi yoksa null.
export interface AdimGirdisi { malzemeId: number; kod: string | null; ad: string | null; birim: string | null; birAdet: string }
export interface AdimMalzemeSayilari {
  elde: number | null; eksik: number | null; gelecek: number | null; edildi: number | null; bekliyor: number | null; girdi: AdimGirdisi | null;
}
export function useAdimMalzemeSayilari(istasyonId: number | null, uretimEmriId: number | null, opNo: number, urunKodu: string | null): AdimMalzemeSayilari | null | undefined {
  const s = useIstasyonSepetleri(istasyonId, uretimEmriId);
  const girdiler = useIsMalzemeleri(istasyonId, uretimEmriId);
  if (istasyonId === null || uretimEmriId === null) return null;
  if (s.isError) return null;
  if (!s.data || girdiler.isPending) return undefined;
  return adimMalzemeSayilari(s.data, girdiler.data?.isler ?? null, uretimEmriId, opNo, urunKodu);
}
// Girdiler okunamadıysa adet ve elde bilinmez (null); sepet satırları yine okunmuştur ama birimleri bilinmeden adete katılmaz.
export function adimMalzemeSayilari(d: IstasyonSepetleriCevabi, tumIsler: IsMalzemeleriCevabi['isler'] | null, uretimEmriId: number, opNo: number, urunKodu: string | null): AdimMalzemeSayilari {
  const isler = tumIsler?.filter((x) => x.uretimEmriId === uretimEmriId) ?? null;
  const adet = isler ? sepetAdetleri(d, isler, uretimEmriId, urunKodu) : null;
  const y = isler ? malzemeYetmesi(isler.filter((x) => x.opNo === opNo)) : null;
  return {
    elde: y?.adetlik ?? null, eksik: y && y.adetlik < y.kalanAdet ? y.kalanAdet - y.adetlik : null,
    gelecek: adet?.gelenAdet ?? null, edildi: adet?.edilenAdet ?? null, bekliyor: adet?.cikanAdet ?? null,
    girdi: y && { malzemeId: y.malzemeId, kod: y.kod, ad: y.ad, birim: y.birim, birAdet: y.birAdet },
  };
}

// once (4698): pencereyi açan eylemin sepeti başta gelir; telefonda Teslim et, gelen listesinin altında aranmaz.
export function IstasyonSepetleri({ istasyonId, uretimEmriId, once = 'gelen' }: { istasyonId: number; uretimEmriId: number; once?: 'gelen' | 'cikan' }) {
  const s = useIstasyonSepetleri(istasyonId, uretimEmriId);
  if (s.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (s.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(s.error)} yenile={() => { void s.refetch(); }} />;
  const { gelen, cikan } = s.data;
  const gelenSayi = gelen.bekleyen.length + gelen.yolda.length;
  const elde = cikan.filter((x) => !buradaUretilen(x));
  const cikanBolumu = <CikanBolumu istasyonId={istasyonId} cikan={cikan} />;
  return (
    <div className="tc-stok-iki">
      {once === 'cikan' ? cikanBolumu : null}
      <section aria-label="Gelen sepet">
        <h3 className="tc-stok-teslim-baslik"><Simge ad="download" boyut="k" /> Gelen {gelenSayi > 0 && <Rozet ton="bilgi">{gelenSayi}</Rozet>}</h3>
        {gelenSayi === 0 ? <DurumKutusu durum="bos" mesaj="Önceki istasyondan bekleyen parça yok." /> : (
          <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Gelen">
            {gelen.yolda.map((t) => <GelenTeslim key={`t-${t.id}`} t={t} />)}
            {gelen.bekleyen.map((x) => <OncekiSepetSatiri key={`${x.kaynak.id}-${satirAnahtari(x)}`} istasyonId={istasyonId} x={x} />)}
          </ul>
        )}
        {/* Teslim alınıp burada işlenmeyi bekleyen girdi: terminaldeki Giren · Elde. */}
        {elde.length === 0 ? null : (
          <>
            <h4 className="tc-stok-teslim-baslik">Elde <Rozet ton="bilgi">{elde.length}</Rozet></h4>
            <SepetListesi ad="Elde" istasyonId={istasyonId} satirlar={elde} />
          </>
        )}
      </section>
      {once === 'cikan' ? null : cikanBolumu}
    </div>
  );
}

function CikanBolumu({ istasyonId, cikan }: { istasyonId: number; cikan: IstasyonSepetleriCevabi['cikan'] }) {
  const uretilen = cikan.filter(buradaUretilen);
  return (
    <section aria-label="Çıkan sepet">
      <h3 className="tc-stok-teslim-baslik"><Simge ad="upload" boyut="k" /> Çıkan {uretilen.length > 0 && <Rozet ton="bilgi">{uretilen.length}</Rozet>}</h3>
      {uretilen.length === 0
        ? <DurumKutusu durum="bos" mesaj="Teslim edilecek parça yok. Sayılan iyi parça burada çıkar." />
        : <SepetListesi ad="Çıkan" istasyonId={istasyonId} satirlar={uretilen} />}
    </section>
  );
}

function SepetListesi({ ad, istasyonId, satirlar }: { ad: string; istasyonId: number; satirlar: IstasyonSepetiSatiri[] }) {
  return (
    <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label={ad}>
      {satirlar.map((x) => <SepetSatiri key={satirAnahtari(x)} istasyonId={istasyonId} x={x} emirler={[]} emirli />)}
    </ul>
  );
}

// 1337 a: iş bitince terminalin özetindeki sepet: çıkan ("Sonraki istasyona"); iki sepetle aynı okuma ve önbellek. 4808: emrin buraya
// yoldaki, alınmamış teslimi de yazar; özet kapanınca terminal sıradaki işe geçer ve teslim başka yerde görünmezdi.
export function CikanSepet({ istasyonId, uretimEmriId }: { istasyonId: number; uretimEmriId: number }) {
  const s = useIstasyonSepetleri(istasyonId, uretimEmriId);
  if (s.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (s.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(s.error)} yenile={() => { void s.refetch(); }} />;
  const { yolda } = s.data.gelen;
  return (
    <>
      {yolda.length === 0 ? null : (
        <section aria-label="Alınmamış teslim">
          <h3 className="tc-stok-teslim-baslik"><Simge ad="download" boyut="k" /> Alınmamış teslim <Rozet ton="uyari">{yolda.length}</Rozet></h3>
          <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Alınmamış teslim">
            {yolda.map((t) => <GelenTeslim key={t.id} t={t} />)}
          </ul>
        </section>
      )}
      <CikanBolumu istasyonId={istasyonId} cikan={s.data.cikan} />
    </>
  );
}
