import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdimliEmirCevabi, AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { MakinelerCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { isEmriNumarasi } from '#paylasilan/sozlesme/emir-durumu.ts';
import { DurumKutusu, Dugme, IsaretKutusu, Pencere, Secim, Simge } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

type IsEmri = AdimliEmirAyrintisi['isEmirleri'][number];

// 4549: iş emrinin makineleri. Birincil (iş emrinin makinesi) ve aynı işi yapabilen adaylar; terminal işi bu istasyondaki adaylarda da
// gösterir, aday makinede başlatılınca o makine birincil olur. Başlamış iş emrinde birincil değişmez, yalnız adaylar.
export function IsEmriKaynaklari({ emir, isEmri, emirNo, kapat }: { emir: AdimliEmirAyrintisi; isEmri: IsEmri; emirNo: string; kapat: () => void }) {
  const istasyonId = isEmri.istasyon?.id ?? null;
  const makineler = useQuery({
    queryKey: ['istasyonlar', 'makineler', istasyonId],
    enabled: istasyonId !== null,
    queryFn: () => api.get<MakinelerCevabi>(`/makineler?istasyonId=${String(istasyonId)}`),
  });
  const ilkBirincil = isEmri.kaynak?.tur === 'makine' ? String(isEmri.kaynak.id) : '';
  const ilkAdaylar = isEmri.adaylar.flatMap((a) => (a.kaynak.tur === 'makine' ? [a.kaynak.id] : []));
  const [birincil, setBirincil] = useState(ilkBirincil);
  const [adaylar, setAdaylar] = useState<number[]>(ilkAdaylar);
  useEffect(() => { setAdaylar((l) => l.filter((m) => String(m) !== birincil)); }, [birincil]);
  const bekliyor = isEmri.durum === 'bekliyor';
  const qc = useQueryClient();
  const kaydet = useMutation({
    mutationFn: async () => {
      let surum = emir.surum;
      if (bekliyor && birincil !== ilkBirincil && birincil !== '') {
        surum = (await api.post<AdimliEmirCevabi>(`/adimli-emirler/${String(emir.id)}/adim-kaynagi`,
          { opNo: isEmri.opNo, kaynak: { tur: 'makine', id: Number(birincil) }, surum }, { istekKimligi: yeniIstekKimligi() })).emir.surum;
      }
      const kisiler = isEmri.adaylar.flatMap((a) => (a.kaynak.tur === 'kisi' ? [{ tur: 'kisi' as const, id: a.kaynak.id }] : []));
      return api.post<AdimliEmirCevabi>(`/adimli-emirler/${String(emir.id)}/adim-adaylari`,
        { opNo: isEmri.opNo, adaylar: [...adaylar.map((id) => ({ tur: 'makine' as const, id })), ...kisiler], surum }, { istekKimligi: yeniIstekKimligi() });
    },
    onSuccess: (c) => { qc.setQueryData(anahtarlar.adimli(emir.id), c); kapat(); },
    // Ana makine yazılıp adaylar reddedilirse emir değişmiştir: sürüm ve görünüm yeniden okunur.
    onError: () => { void qc.invalidateQueries({ queryKey: anahtarlar.adimli(emir.id) }); },
  });
  const liste = (makineler.data?.makineler ?? []).filter((m) => m.aktif);
  return (
    <Pencere acik kapat={kapat} baslik={`${isEmriNumarasi(emirNo, isEmri.opNo)} makineleri`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={kaydet.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" onClick={() => { kaydet.mutate(); }} yukleniyor={kaydet.isPending} disabled={birincil === '' && adaylar.length > 0}>Kaydet</Dugme>
        </>
      )}>
      <div className="tc-ie-kaynak">
        <p className="tc-ie-kaynak-not">{isEmri.tip.kod} {isEmri.ad} · {isEmri.istasyon?.ad ?? 'İstasyonsuz'}</p>
        {makineler.isPending && istasyonId !== null && <DurumKutusu durum="yukleniyor" />}
        {makineler.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(makineler.error, 'Makineler alınamadı.')} />}
        <Secim etiket="Ana makine" value={birincil} disabled={!bekliyor} onChange={(e) => { setBirincil(e.target.value); }} bosSecenek="Seçilmedi"
          secenekler={liste.map((m) => ({ deger: String(m.id), baslik: `${m.kod} · ${m.ad}` }))}
          ipucu={bekliyor ? 'Plan ve süre bu makineye göredir.' : 'İş başladı; ana makine çalışan makinedir.'} />
        <fieldset className="tc-ie-kaynak-adaylar">
          <legend>Bu işi yapabilen öteki makineler</legend>
          {liste.filter((m) => String(m.id) !== birincil).map((m) => (
            <IsaretKutusu key={m.id} etiket={`${m.kod} · ${m.ad}`} checked={adaylar.includes(m.id)}
              onChange={(e) => { setAdaylar((l) => (e.target.checked ? [...l, m.id] : l.filter((x) => x !== m.id))); }} />
          ))}
          <p className="tc-ie-kaynak-not">İş bu makinelerin terminalinde de görünür; hangisinde başlarsa ana makine o olur.</p>
        </fieldset>
        {kaydet.isError && <p className="tc-ie-kaynak-hata" role="alert"><Simge ad="x" /> Kaydedilmedi: {hataIletisi(kaydet.error, 'Kaydedilemedi.')}</p>}
      </div>
    </Pencere>
  );
}
