import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmAletEtkileriCevabi, KmAletEtkisi, KmAletEtkisiCevabi, KmAletEtkisiKapatGovdesi, KmAletEtkisiOlcumu } from '#paylasilan/sozlesme/kalite-merkezi-alet-etkisi.ts';
import { BilgiListesi, CokSatir, DurumKutusu, Dugme, Pencere, Rozet } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { trd } from '../bicim.ts';
import { SonIs, useAcilisKilidi, useKapatmaSorusu, useTekYazim, useVeSiradaki, type PanelAkisi } from '../is-akisi.tsx';
import { olculenMetni, olculenTonu } from './olcum-kurallari.ts';

export const ALET_ETKILERI_ANAHTARI = ['kalite-merkezi', 'alet-etkileri'] as const;
const YOKLAMA_MS = 15_000;

export const useAletEtkileri = (aralik = YOKLAMA_MS) => useQuery({
  queryKey: ALET_ETKILERI_ANAHTARI, queryFn: () => api.get<KmAletEtkileriCevabi>('/kalite-merkezi/alet-etkileri'), refetchInterval: aralik,
});

export const aletMetni = (e: Pick<KmAletEtkisi, 'aletNo' | 'aletTuru'>): string => `${e.aletTuru} ${e.aletNo}`.trim();
export const etkiOzeti = (e: Pick<KmAletEtkisi, 'olcum' | 'aletsiz' | 'oncekiKarar'>): string => {
  if (e.olcum > 0) return `${e.oncekiKarar === null ? '' : 'Karardan sonra '}${String(e.olcum)} ölçüm etkilendi`;
  return `Aleti yazılmamış ${String(e.aletsiz)} ölçüm`;
};
export const etkiAraligi = (e: Pick<KmAletEtkisi, 'oncekiUygun' | 'sonrakiUygun'>): string => {
  if (e.oncekiUygun === null) return `${e.sonrakiUygun === null ? 'Bugüne' : `${trd(e.sonrakiUygun)} gününe`} kadar, daha önce uygun kaydı yok`;
  return `${trd(e.oncekiUygun)} – ${e.sonrakiUygun === null ? 'bugün' : trd(e.sonrakiUygun)}`;
};

// Gerekçe listelerin altındadır: uzun liste kısa açılır ki kutuya kaydırmadan yaklaşılsın. Sunucu sınır dışı olanları önce verir.
const ILK_GOSTERILEN = 10;
function Olcumler({ baslik, olcumler }: { baslik: string; olcumler: readonly KmAletEtkisiOlcumu[] }) {
  const [hepsi, hepsiYaz] = useState(false);
  if (olcumler.length === 0) return null;
  return (
    <section className="tc-km1-grup" aria-label={baslik}>
      <h3 className="tc-km1-grup-baslik">{baslik}</h3>
      <ul className="tc-km1-olculer">
        {(hepsi ? olcumler : olcumler.slice(0, ILK_GOSTERILEN)).map((o) => (
          <li key={o.id} data-disi={o.uygun ? undefined : ''}>
            <div className="tc-km1-olcu-satir">
              <span className="tc-km1-balon"><span className="tc-gizli-etiket">Balon </span>{o.balonNo}</span>
              <span className="tc-km1-gorev-metin">
                <span className="tc-km1-olcu-ad"><b>{o.nominal}</b>{o.emirNo}</span>
                <small>{[o.parcaNo, o.kisi, tarihSaatMetni(o.zaman)].filter(Boolean).join(', ')}</small>
              </span>
              <Rozet ton={olculenTonu(o)}>{olculenMetni(o)}</Rozet>
            </div>
          </li>
        ))}
      </ul>
      {!hepsi && olcumler.length > ILK_GOSTERILEN && <span><Dugme onClick={() => { hepsiYaz(true); }}>{olcumler.length - ILK_GOSTERILEN} ölçüm daha göster</Dugme></span>}
    </section>
  );
}

// 4877 D3a: kalibrasyonu uygunsuz çıkan aletle yapılmış ölçümler. İş ölçümü değiştirmez, parça ayırmaz; ne yapıldığı gerekçeyle kapanır.
export function AletEtkisiPaneli({ etki: satir, kapatabilir, kapat, bitti }: PanelAkisi & { etki: KmAletEtkisi; kapatabilir: boolean }) {
  const istemci = useQueryClient();
  const kilitli = useAcilisKilidi();
  const veSiradaki = useVeSiradaki();
  const tek = useTekYazim();
  const [gerekce, gerekceYaz] = useState('');
  const ayrinti = useQuery({
    queryKey: [...ALET_ETKILERI_ANAHTARI, satir.kayitId],
    queryFn: () => api.get<KmAletEtkisiCevabi>(`/kalite-merkezi/alet-etkileri/${String(satir.kayitId)}`), refetchInterval: YOKLAMA_MS, retry: false,
  });
  const veri = ayrinti.isError ? undefined : ayrinti.data;
  const e = veri?.etki ?? satir;
  const yaz = useMutation({
    mutationFn: (g: KmAletEtkisiKapatGovdesi) => tekrarKorumaliGonder((d) => api.post(
      `/kalite-merkezi/alet-etkileri/${String(satir.kayitId)}/kapat`, g, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )),
    onSuccess: () => bitti({ ileti: `${aletMetni(e)}: ölçümler değerlendirildi` }),
    onSettled: tek.birak,
    onError: () => { void istemci.invalidateQueries({ queryKey: ALET_ETKILERI_ANAHTARI }); },
  });
  const cikis = useKapatmaSorusu(gerekce.trim() !== '', kapat);
  const aletli = veri?.olcumler.filter((o) => o.aletli) ?? [];
  const aletsiz = veri?.olcumler.filter((o) => !o.aletli) ?? [];
  return (
    <>
      <Pencere
        acik tur="yan" baslik={`Uygunsuz alet · ${aletMetni(e)}`} kapat={() => { if (!yaz.isPending) cikis.kapat(); }} yaziSorusu={false}
        alt={veri !== undefined && kapatabilir && (
          <>
            <p className="tc-km1-panel-alt-metin" role="status">{gerekce.trim() === '' ? 'Ne yapıldığını yazın.' : 'Ölçümler değişmez, parça ayrılmaz; bu aletle gelen yeni ölçüm işi yeniden açar.'}</p>
            <Dugme tur="birincil" disabled={gerekce.trim() === '' || kilitli} yukleniyor={yaz.isPending}
              onClick={() => { if (tek.al()) yaz.mutate({ sonOlcumId: e.sonOlcumId, oncekiUygun: e.oncekiUygun, gerekce: gerekce.trim() }); }}>{veSiradaki('Değerlendirildi')}</Dugme>
          </>
        )}
      >
        <div className="tc-km1-panel">
          <SonIs yazildi={gerekce.trim() !== ''} />
          <BilgiListesi satirlar={[
            ['Uygunsuz çıktı', trd(e.tarih)],
            ['Ölçüm aralığı', etkiAraligi(e)],
            ['Bu aletle', `${String(e.olcum)} ölçüm`],
            ...(e.aletsiz > 0 ? [['Aleti yazılmamış', `${String(e.aletsiz)} ölçüm, bu alete ait olduğu bilinmiyor`] as const] : []),
            ...(e.izsiz > 0 ? [['Alet bilgisi tutulmadan önce', `${String(e.izsiz)} ölçüm, aleti bilinmiyor`] as const] : []),
            ...(e.oncekiKarar ? [['Önceki karar', `${e.oncekiKarar.gerekce} (${[e.oncekiKarar.kisi, tarihSaatMetni(e.oncekiKarar.zaman)].filter(Boolean).join(', ')})`] as const] : []),
          ]} />
          {veri === undefined
            ? ayrinti.isError ? <DurumKutusu durum="hata" hata={ayrinti.error} yenile={() => { void ayrinti.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />
            : (
              <>
                {veri.kirpildi && <p className="tc-km1-panel-not" role="status">İlk {veri.olcumler.length} ölçüm gösteriliyor.</p>}
                <Olcumler baslik="Bu aletle ölçülenler" olcumler={aletli} />
                <Olcumler baslik="Aleti yazılmamış ölçümler" olcumler={aletsiz} />
                {kapatabilir
                  ? <CokSatir etiket="Gerekçe" rows={2} maxLength={500} required value={gerekce} ipucu="Örnek: parçalar başka aletle yeniden ölçüldü, sonuç uygun." onChange={(o) => { gerekceYaz(o.target.value); }} />
                  : <p className="tc-km1-panel-etki">Bu işi kalite onay yetkisi olan kişi kapatır.</p>}
                {yaz.isError && <p className="tc-km-gkk-hata" role="alert">{hataIletisi(yaz.error, 'Kaydedilemedi; yeniden deneyin.')}</p>}
              </>
            )}
        </div>
      </Pencere>
      {cikis.soru}
    </>
  );
}
