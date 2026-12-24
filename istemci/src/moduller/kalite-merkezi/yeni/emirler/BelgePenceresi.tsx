import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmBelgeCikarCevabi, KmBelgeCikarGovdesi, KmBelgeKipi, KmCikanBelge, KmOlcumRaporu } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { Bant, BilgiListesi, CokSatir, DurumKutusu, Dugme, Pencere, Simge, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { useKapatmaSorusu, useTekYazim } from '../is-akisi.tsx';

function Baglanti({ belge }: { belge: KmCikanBelge }) {
  return <a className="tc-km-baglanti" href={`/api/kalite-merkezi/belge-kaydi/${String(belge.id)}/pdf`} target="_blank" rel="noopener"><Simge ad="file" />{belge.no}</a>;
}
const BELGE_SUTUNLARI: Sutun<KmCikanBelge>[] = [
  { anahtar: 'no', baslik: 'Rapor', hucre: (b) => <Baglanti belge={b} />, kirilmaz: true },
  { anahtar: 'cikaran', baslik: 'Çıkaran', hucre: (b) => <div>{b.kisi ?? '—'}<span className="tc-km2-iki">{tarihSaatMetni(b.zaman)}</span></div> },
  { anahtar: 'neden', baslik: 'Neden', hucre: (b) => b.neden ?? '' },
];

export interface BelgeVerisi { bekleyen: string[]; kip: KmBelgeKipi; damga: string; belgeler: KmCikanBelge[] }

// Düğmenin neden kapalı olduğu ya da basınca ne olacağı; tek satır, düğmenin yanında.
export function cikarmaDurumu(
  v: Pick<BelgeVerisi, 'bekleyen' | 'kip'> & { rapor: Pick<KmOlcumRaporu, 'satirlar'> }, neden: string, olcumsuz = 'Bu emirde geçerli ölçüm yok; rapor çıkarılamaz.', alanEngeli: string | null = null,
): { acik: boolean; metin: string } {
  if (v.rapor.satirlar.every((s) => s.son === null)) return { acik: false, metin: olcumsuz };
  if (v.bekleyen.length > 0 && v.kip === 'durdur') return { acik: false, metin: 'Karar bekleyenler bitmeden rapor çıkarılamaz.' };
  if (alanEngeli !== null) return { acik: false, metin: alanEngeli };
  if (v.bekleyen.length > 0 && v.kip === 'sor' && neden === '') return { acik: false, metin: 'Karar bekleyen varken çıkarma nedenini yazın.' };
  return { acik: true, metin: 'Rapor numara alır ve değişmez; sonraki ölçüm için yenisi çıkarılır.' };
}

// 4877 D4a: kayıttan çıkan belgelerin ortak penceresi. Bekleyenler, çıkarma nedeni, numaralı ve değişmez çıkış burada; içerik belgenindir.
export function BelgePenceresi<T extends BelgeVerisi>({ tur, uretimEmriId, baslik, cikarabilir, kapat, raporu, ozet, icerik, olcumsuz, uyari, alanlar, alanEngeli = null, alanlarKirli = false, ekGovde = {}, cikinca }: {
  tur: 'olcum-raporu' | 'fai'; uretimEmriId: number; baslik: string; cikarabilir: boolean; kapat: () => void;
  raporu: (v: T) => KmOlcumRaporu; ozet: (v: T) => readonly (readonly [string, ReactNode])[]; icerik: (v: T) => ReactNode; olcumsuz?: string; uyari?: (v: T) => ReactNode;
  // Belgenin kendi seçimleri; engeli varken düğme kapalıdır, kirliyken kapatma sorulur.
  alanlar?: ReactNode; alanEngeli?: string | null; alanlarKirli?: boolean; ekGovde?: object; cikinca?: () => void;
}) {
  const istemci = useQueryClient();
  const tek = useTekYazim();
  const [neden, nedenYaz] = useState('');
  const yol = `/kalite-merkezi/belge-kaydi/${tur}/${String(uretimEmriId)}`;
  const anahtar = ['kalite-merkezi', tur, uretimEmriId];
  const sorgu = useQuery({ queryKey: anahtar, queryFn: () => api.get<T>(yol), retry: false, staleTime: 0 });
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
  const cikis = useKapatmaSorusu(yazilan !== '' || alanlarKirli, kapat);
  const r = veri && raporu(veri);
  const durum = veri && cikarmaDurumu({ ...veri, rapor: r! }, yazilan, olcumsuz, alanEngeli);
  // Çıkan raporun penceresi yeniden çıkarmaya çağırmaz; yenisi için pencere yeniden açılır.
  const cikti = cikar.isSuccess;
  const cikarilir = veri !== undefined && cikarabilir && !cikti && !r!.satirlar.every((s) => s.son === null) && !(veri.kip === 'durdur' && veri.bekleyen.length > 0);
  const nedenIster = cikarilir && veri.kip === 'sor' && veri.bekleyen.length > 0;
  const cikmislar = veri !== undefined && veri.belgeler.length > 0 && (
    <section>
      <h3 className="tc-km2-bolum">Çıkmış raporlar</h3>
      <Tablo etiket="Çıkmış raporlar" satirlar={veri.belgeler} sutunlar={BELGE_SUTUNLARI} satirAnahtari={(b) => String(b.id)} bosMesaj="Rapor yok." />
    </section>
  );
  return (
    <>
      <Pencere
        acik tur="yan" baslik={baslik} kapat={() => { if (!cikar.isPending) cikis.kapat(); }}
        alt={veri && r!.satirlar.length > 0 && !cikti && (cikarabilir ? (
          <>
            <p className="tc-km2-rapor-alt" role="status">{durum!.metin}</p>
            <Dugme
              tur="birincil" simge="file" disabled={!durum!.acik || sorgu.isFetching} yukleniyor={cikar.isPending}
              onClick={() => { if (tek.al()) cikar.mutate({ damga: veri.damga, ...ekGovde, ...(nedenIster ? { neden: yazilan } : {}) }); }}
            >Raporu çıkar</Dugme>
          </>
        ) : <p className="tc-km2-rapor-alt">Raporu kalite yazma ya da onay yetkisi olan kişi çıkarır.</p>)}
      >
        <div className="tc-km2-rapor" ref={govde}>
          {cikar.isSuccess && <Bant ton="tamam" baslik="Rapor çıktı" eylem={<Baglanti belge={cikar.data.belge} />}>PDF saklandı; sonraki ölçümler bu raporu değiştirmez.</Bant>}
          {cikar.isError && <Bant ton="hata">{hataIletisi(cikar.error, 'Rapor çıkarılamadı; yeniden deneyin.')}</Bant>}
          {veri === undefined || r === undefined
            ? sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />
            : r.satirlar.length === 0
              ? <><DurumKutusu durum="bos" mesaj="Bu parçanın balonlanmış resmi yok. Resim ve modeller'de resmi balonlayın." />{cikmislar}</>
              : (
                <>
                  {veri.bekleyen.length > 0 && !cikti && (
                    <Bant ton="uyari" rol="note" baslik="Bu emirde karar bekleyen var">
                      <ul className="tc-km2-rapor-bekleyen">{veri.bekleyen.map((b) => <li key={b}>{b}</li>)}</ul>
                    </Bant>
                  )}
                  {!cikti && uyari?.(veri)}
                  {cikarilir && alanlar}
                  {nedenIster && <CokSatir etiket="Çıkarma nedeni" rows={2} maxLength={500} required value={neden} ipucu="Kayıtta kalır, raporda basılmaz." onChange={(o) => { nedenYaz(o.target.value); }} />}
                  <BilgiListesi satirlar={ozet(veri)} />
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
