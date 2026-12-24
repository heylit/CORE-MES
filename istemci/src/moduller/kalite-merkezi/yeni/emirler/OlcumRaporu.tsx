import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { raporAraligi, raporDegeri, raporSiniri, raporSonucu } from '#paylasilan/olcum-raporu.ts';
import type { KmBelgeCikarCevabi, KmBelgeCikarGovdesi, KmBelgeKipi, KmCikanBelge, KmOlcumRaporuCevabi, KmRaporSatiri } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { Bant, BilgiListesi, CokSatir, DurumKutusu, Dugme, Pencere, Rozet, Simge, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { useKapatmaSorusu, useTekYazim } from '../is-akisi.tsx';

const resimAdi = (s: KmRaporSatiri) => [s.resim, s.revizyon === null ? '' : `Rev ${s.revizyon}`].filter(Boolean).join(', ');
const sutunlar = (tekResim: boolean): Sutun<KmRaporSatiri>[] => [
  { anahtar: 'no', baslik: 'No', hucre: (s) => s.no, hizala: 'sag', mono: true },
  { anahtar: 'olcu', baslik: 'Ölçü', hucre: (s) => <div>{s.nominal}{s.kritik && <> <Rozet ton="uyari">Kritik</Rozet></>}{s.kaldirildi && <span className="tc-km2-iki">Resimden kaldırıldı</span>}{!tekResim && <span className="tc-km2-iki">{resimAdi(s)}</span>}</div> },
  { anahtar: 'sinir', baslik: 'Sınır', hucre: raporSiniri, kirilmaz: true },
  { anahtar: 'olculen', baslik: 'Ölçülen', hucre: (s) => <div>{raporDegeri(s)}{s.adet > 1 && <span className="tc-km2-iki">{[`${String(s.adet)} ölçüm`, s.enAz === null ? '' : raporAraligi(s)].filter(Boolean).join(': ')}</span>}</div>, kirilmaz: true },
  { anahtar: 'olcen', baslik: 'Alet ve ölçen', hucre: (s) => (s.son === null ? '' : <div>{s.son.alet ?? 'Alet yazılmamış'}<span className="tc-km2-iki">{[s.son.kisi, tarihSaatMetni(s.son.zaman)].filter(Boolean).join(', ')}</span></div>) },
  {
    anahtar: 'sonuc', baslik: 'Sonuç',
    hucre: (s) => (s.son === null && s.oncekiDisi === 0 ? '—' : <div className="tc-km2-rapor-sonuc">{s.son !== null && <Rozet ton={s.son.uygun ? 'tamam' : 'hata'}>{raporSonucu(s)}</Rozet>}{s.oncekiDisi > 0 && <Rozet ton="uyari">{`Önceki ${String(s.oncekiDisi)} ölçüm sınır dışı`}</Rozet>}</div>),
  },
];

function Baglanti({ belge }: { belge: KmCikanBelge }) {
  return <a className="tc-km-baglanti" href={`/api/kalite-merkezi/belge-kaydi/${String(belge.id)}/pdf`} target="_blank" rel="noopener"><Simge ad="file" />{belge.no}</a>;
}
const BELGE_SUTUNLARI: Sutun<KmCikanBelge>[] = [
  { anahtar: 'no', baslik: 'Rapor', hucre: (b) => <Baglanti belge={b} />, kirilmaz: true },
  { anahtar: 'cikaran', baslik: 'Çıkaran', hucre: (b) => <div>{b.kisi ?? '—'}<span className="tc-km2-iki">{tarihSaatMetni(b.zaman)}</span></div> },
  { anahtar: 'neden', baslik: 'Bekleyen varken çıkarma nedeni', hucre: (b) => b.neden ?? '' },
];

// Düğmenin neden kapalı olduğu ya da basınca ne olacağı; tek satır, düğmenin yanında.
export function cikarmaDurumu(v: Pick<KmOlcumRaporuCevabi, 'rapor' | 'bekleyen'> & { kip: KmBelgeKipi }, neden: string): { acik: boolean; metin: string } {
  if (v.rapor.satirlar.every((s) => s.son === null)) return { acik: false, metin: 'Bu emirde geçerli ölçüm yok; rapor çıkarılamaz.' };
  if (v.bekleyen.length > 0 && v.kip === 'durdur') return { acik: false, metin: 'Karar bekleyenler bitmeden rapor çıkarılamaz.' };
  if (v.bekleyen.length > 0 && v.kip === 'sor' && neden === '') return { acik: false, metin: 'Karar bekleyen varken çıkarma nedenini yazın.' };
  return { acik: true, metin: 'Rapor numara alır ve değişmez; sonraki ölçüm için yenisi çıkarılır.' };
}

// 4877 D4a: rapor emrin ölçümlerinden dolar, elle değer yazılmaz.
export function OlcumRaporuPenceresi({ uretimEmriId, emirNo, cikarabilir, kapat }: { uretimEmriId: number; emirNo: string; cikarabilir: boolean; kapat: () => void }) {
  const istemci = useQueryClient();
  const tek = useTekYazim();
  const [neden, nedenYaz] = useState('');
  const yol = `/kalite-merkezi/belge-kaydi/olcum-raporu/${String(uretimEmriId)}`;
  const anahtar = ['kalite-merkezi', 'olcum-raporu', uretimEmriId];
  const sorgu = useQuery({ queryKey: anahtar, queryFn: () => api.get<KmOlcumRaporuCevabi>(yol), retry: false, staleTime: 0 });
  const veri = sorgu.isError ? undefined : sorgu.data;
  const cikar = useMutation({
    mutationFn: (g: KmBelgeCikarGovdesi) => tekrarKorumaliGonder((d) => api.post<KmBelgeCikarCevabi>(yol, g, {
      istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}),
    })),
    onSuccess: () => { nedenYaz(''); },
    onSettled: () => { tek.birak(); void istemci.invalidateQueries({ queryKey: anahtar }); },
  });
  const yazilan = neden.trim();
  const cikis = useKapatmaSorusu(yazilan !== '', kapat);
  const durum = veri && cikarmaDurumu(veri, yazilan);
  const r = veri?.rapor;
  // Çıkan raporun penceresi yeniden çıkarmaya çağırmaz; yenisi için pencere yeniden açılır.
  const cikti = cikar.isSuccess;
  const nedenIster = veri !== undefined && cikarabilir && !cikti && veri.kip === 'sor' && veri.bekleyen.length > 0 && !r!.satirlar.every((s) => s.son === null);
  const resimler = [...new Set(r?.satirlar.map(resimAdi))];
  const cikmislar = veri !== undefined && veri.belgeler.length > 0 && (
    <section>
      <h3 className="tc-km2-bolum">Çıkmış raporlar</h3>
      <Tablo etiket="Çıkmış raporlar" satirlar={veri.belgeler} sutunlar={BELGE_SUTUNLARI} satirAnahtari={(b) => String(b.id)} bosMesaj="Rapor yok." />
    </section>
  );
  return (
    <>
      <Pencere
        acik tur="yan" baslik={`Ölçüm raporu · ${emirNo}`} kapat={() => { if (!cikar.isPending) cikis.kapat(); }}
        alt={veri && r!.satirlar.length > 0 && !cikti && (cikarabilir ? (
          <>
            <p className="tc-km2-rapor-alt" role="status">{durum!.metin}</p>
            <Dugme
              tur="birincil" simge="file" disabled={!durum!.acik || sorgu.isFetching} yukleniyor={cikar.isPending}
              onClick={() => { if (tek.al()) cikar.mutate({ damga: veri.damga, ...(nedenIster ? { neden: yazilan } : {}) }); }}
            >Raporu çıkar</Dugme>
          </>
        ) : <p className="tc-km2-rapor-alt">Raporu kalite yazma ya da onay yetkisi olan kişi çıkarır.</p>)}
      >
        <div className="tc-km2-rapor">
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
                  {nedenIster && <CokSatir etiket="Çıkarma nedeni" rows={2} maxLength={500} required value={neden} ipucu="Kayıtta kalır, raporda basılmaz." onChange={(o) => { nedenYaz(o.target.value); }} />}
                  <BilgiListesi satirlar={[
                    ['Parça', `${r.parcaNo} ${r.parcaAd}`.trim()],
                    ['Teknik resim', resimler.join('; ')],
                    ['Ölçü', String(r.satirlar.length)],
                    ['Ölçülmedi', r.olculmemis === 0 ? 'Yok' : <Rozet key="o" ton="uyari">{r.olculmemis}</Rozet>],
                    ['Uygun değil', r.sinirDisi === 0 ? 'Yok' : <Rozet key="s" ton="hata">{r.sinirDisi}</Rozet>],
                    ...(r.oncekiDisi > 0 ? [['Önceki ölçümü sınır dışı', <Rozet key="d" ton="uyari">{r.oncekiDisi}</Rozet>] as const] : []),
                    ...(r.yanlisYazim > 0 ? [['Yanlış yazılıp düşürülen', `${String(r.yanlisYazim)} ölçüm`] as const] : []),
                    ...(veri.ayriKollar.length > 0 ? [['Ayrı raporlanan kollar', veri.ayriKollar.join(', ')] as const] : []),
                  ]} />
                  {cikmislar}
                  <Tablo etiket="Rapordaki ölçüler" satirlar={r.satirlar} sutunlar={sutunlar(resimler.length === 1)} satirAnahtari={(s) => String(s.balonId)} bosMesaj="Ölçü yok." />
                </>
              )}
        </div>
      </Pencere>
      {cikis.soru}
    </>
  );
}
