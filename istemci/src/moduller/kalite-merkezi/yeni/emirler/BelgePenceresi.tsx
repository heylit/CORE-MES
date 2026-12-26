import { type ReactNode, useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmBelgeCikarCevabi, KmBelgeCikarGovdesi, KmBelgeKipi, KmCikanBelge } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { Bant, BilgiListesi, CokSatir, DurumKutusu, Dugme, Pencere, Simge, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { useKapatmaSorusu, useTekYazim } from '../is-akisi.tsx';

function Baglanti({ belge }: { belge: KmCikanBelge }) {
  return <a className="tc-km-baglanti" href={`/api/kalite-merkezi/belge-kaydi/${String(belge.id)}/pdf`} target="_blank" rel="noopener"><Simge ad="file" />{belge.no}</a>;
}
const BELGE_SUTUNLARI: Sutun<KmCikanBelge>[] = [
  { anahtar: 'no', baslik: 'Belge no', hucre: (b) => <Baglanti belge={b} />, kirilmaz: true },
  { anahtar: 'cikaran', baslik: 'Çıkaran', hucre: (b) => <div>{b.kisi ?? '—'}<span className="tc-km2-iki">{tarihSaatMetni(b.zaman)}</span></div> },
  { anahtar: 'neden', baslik: 'Neden', hucre: (b) => b.neden ?? '' },
];

export function EksikBandi({ baslik, eksikler }: { baslik: string; eksikler: readonly string[] }) {
  return <Bant ton="bilgi" rol="note" baslik={baslik}><ul className="tc-km2-rapor-bekleyen">{eksikler.map((e) => <li key={e}>{e}</li>)}</ul></Bant>;
}

export interface BelgeVerisi { bekleyen: string[]; kip: KmBelgeKipi; damga: string; belgeler: KmCikanBelge[] }

// Düğmenin neden kapalı olduğu ya da basınca ne olacağı; tek satır, düğmenin yanında.
export function cikarmaDurumu(
  v: Pick<BelgeVerisi, 'bekleyen' | 'kip'>, neden: string, icerikEngeli: string | null, alanEngeli: string | null = null,
): { acik: boolean; metin: string } {
  if (icerikEngeli !== null) return { acik: false, metin: icerikEngeli };
  if (v.bekleyen.length > 0 && v.kip === 'durdur') return { acik: false, metin: 'Karar bekleyenler bitmeden belge çıkarılamaz.' };
  if (alanEngeli !== null) return { acik: false, metin: alanEngeli };
  if (v.bekleyen.length > 0 && v.kip === 'sor' && neden === '') return { acik: false, metin: 'Karar bekleyen varken çıkarma nedenini yazın.' };
  return { acik: true, metin: 'Belge numara alır ve değişmez; sonraki değişiklik için yenisi çıkarılır.' };
}

const ADLAR = {
  Rapor: { cikar: 'Raporu çıkar', cikti: 'Rapor çıktı', cikmis: 'Çıkmış raporlar', hata: 'Rapor çıkarılamadı; yeniden deneyin.' },
  Belge: { cikar: 'Belgeyi çıkar', cikti: 'Belge çıktı', cikmis: 'Çıkmış belgeler', hata: 'Belge çıkarılamadı; yeniden deneyin.' },
} as const;

// 4877 D4a: kayıttan çıkan belgelerin ortak penceresi. Bekleyenler, çıkarma nedeni, numaralı ve değişmez çıkış burada; içerik belgenindir.
export function BelgePenceresi<T extends BelgeVerisi>({ tur, uretimEmriId, baslik, cikarabilir, kapat, hazir, ozet, icerik, uyari, alanlar, onay, alanEngeli, alanlarKirli = false, ekGovde, cikinca, ad = 'Rapor', sorguEki = '', belgeSutunlari }: {
  // Çıkmış belgeler listesinde numaradan sonra gelen, belgenin kendi sütunları.
  belgeSutunlari?: (v: T) => readonly Sutun<T['belgeler'][number]>[];
  // İçeriği değiştiren seçim (sorgu metni); değişince içerik ve damga yeniden okunur.
  sorguEki?: string;
  // Belgenin ekrandaki adı: düğme, sonuç ve çıkmışlar listesi bununla yazılır.
  ad?: keyof typeof ADLAR;
  tur: 'olcum-raporu' | 'fai' | 'uygunluk'; uretimEmriId: number; baslik: string; cikarabilir: boolean; kapat: () => void;
  // bos: gösterilecek içerik yok; engel: içerik görünür ama belge çıkmaz.
  hazir: (v: T) => { bos: string | null; engel: string | null }; ozet: (v: T) => readonly (readonly [string, ReactNode])[]; icerik: (v: T) => ReactNode; uyari?: (v: T) => ReactNode;
  // Belgenin kendi seçimleri; engeli varken düğme kapalıdır, kirliyken kapatma sorulur.
  alanlar?: (v: T) => ReactNode; alanEngeli?: (v: T) => string | null; alanlarKirli?: boolean; ekGovde?: (v: T) => object; cikinca?: () => void;
  // Özetin altında duran onay; kişi neye onay verdiğini üstünde görür.
  onay?: (v: T) => ReactNode;
}) {
  const istemci = useQueryClient();
  const tek = useTekYazim();
  const [neden, nedenYaz] = useState('');
  const yol = `/kalite-merkezi/belge-kaydi/${tur}/${String(uretimEmriId)}`;
  const anahtar = ['kalite-merkezi', tur, uretimEmriId];
  const sorgu = useQuery({ queryKey: [...anahtar, sorguEki], queryFn: () => api.get<T>(`${yol}${sorguEki}`), placeholderData: keepPreviousData, retry: false, staleTime: 0 });
  const veri = sorgu.isError ? undefined : sorgu.data;
  const cikar = useMutation({
    mutationFn: (g: KmBelgeCikarGovdesi) => tekrarKorumaliGonder((d) => api.post<KmBelgeCikarCevabi>(yol, g, {
      istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}),
    })),
    onSuccess: () => { nedenYaz(''); cikinca?.(); },
    onSettled: () => { tek.birak(); void istemci.invalidateQueries({ queryKey: anahtar }); },
  });
  // Düğme alttadır, sonuç bandı içeriğin başında: kaydırılmış pencerede kişi sonucu görsün.
  const govde = useRef<HTMLDivElement>(null);
  useEffect(() => { if (cikar.isSuccess || cikar.isError) govde.current?.scrollIntoView?.({ block: 'start' }); }, [cikar.isSuccess, cikar.isError]);
  const yazilan = neden.trim();
  const cikis = useKapatmaSorusu(yazilan !== '' || (alanlarKirli && !cikar.isSuccess), kapat);
  const h = veri && hazir(veri);
  const durum = veri && cikarmaDurumu(veri, yazilan, h!.engel, alanEngeli?.(veri));
  // Çıkan raporun penceresi yeniden çıkarmaya çağırmaz; yenisi için pencere yeniden açılır.
  const cikti = cikar.isSuccess;
  const secilir = veri !== undefined && cikarabilir && !cikti && h!.bos === null && !(veri.kip === 'durdur' && veri.bekleyen.length > 0);
  const cikarilir = secilir && h!.engel === null;
  const alanGorunur = secilir && (cikarilir || alanlarKirli);
  const nedenIster = cikarilir && veri.kip === 'sor' && veri.bekleyen.length > 0;
  const cikmislar = veri !== undefined && veri.belgeler.length > 0 && (
    <section>
      <h3 className="tc-km2-bolum">{ADLAR[ad].cikmis}</h3>
      <Tablo etiket={ADLAR[ad].cikmis} satirlar={veri.belgeler} sutunlar={[BELGE_SUTUNLARI[0]!, ...(belgeSutunlari?.(veri) ?? []), ...BELGE_SUTUNLARI.slice(1)]} satirAnahtari={(b) => String(b.id)} bosMesaj="Belge yok." />
    </section>
  );
  return (
    <>
      <Pencere
        acik tur="yan" baslik={baslik} kapat={() => { if (!cikar.isPending) cikis.kapat(); }} yaziSorusu={false}
        alt={veri && h!.bos === null && !cikti && (cikarabilir ? (
          <>
            <p className="tc-km2-rapor-alt" role="status">{durum!.metin}</p>
            <Dugme
              tur="birincil" simge="file" disabled={!durum!.acik || sorgu.isFetching} yukleniyor={cikar.isPending}
              onClick={() => { if (tek.al()) cikar.mutate({ damga: veri.damga, ...ekGovde?.(veri), ...(nedenIster ? { neden: yazilan } : {}) }); }}
            >{ADLAR[ad].cikar}</Dugme>
          </>
        ) : <p className="tc-km2-rapor-alt">Belgeyi kalite yazma ya da onay yetkisi olan kişi çıkarır.</p>)}
      >
        <div className="tc-km2-rapor" ref={govde}>
          {cikar.isSuccess && <Bant ton="tamam" baslik={ADLAR[ad].cikti} eylem={<Baglanti belge={cikar.data.belge} />}>PDF saklandı; sonraki kayıtlar bu belgeyi değiştirmez.</Bant>}
          {cikar.isError && <Bant ton="hata">{hataIletisi(cikar.error, ADLAR[ad].hata)}</Bant>}
          {veri === undefined || h === undefined
            ? sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />
            : h.bos !== null
              ? <><DurumKutusu durum="bos" mesaj={h.bos} />{cikmislar}</>
              : (
                <>
                  {veri.bekleyen.length > 0 && !cikti && (
                    <Bant ton="uyari" rol="note" baslik="Bu emirde karar bekleyen var">
                      <ul className="tc-km2-rapor-bekleyen">{veri.bekleyen.map((b) => <li key={b}>{b}</li>)}</ul>
                    </Bant>
                  )}
                  {!cikti && uyari?.(veri)}
                  {alanGorunur && alanlar?.(veri)}
                  {nedenIster && <CokSatir etiket="Çıkarma nedeni" rows={2} maxLength={500} required value={neden} ipucu="Kayıtta kalır, belgede basılmaz." onChange={(o) => { nedenYaz(o.target.value); }} />}
                  <BilgiListesi satirlar={ozet(veri)} />
                  {alanGorunur && onay?.(veri)}
                  {cikmislar}
                  {icerik(veri)}
                </>
              )}
        </div>
      </Pencere>
      {cikis.soru}
    </>
  );
}
