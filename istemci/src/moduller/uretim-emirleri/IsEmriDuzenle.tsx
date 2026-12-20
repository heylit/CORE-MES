import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdimliEmirCevabi, AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { MakinelerCevabi, OperasyonTipleriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { isEmriNumarasi } from '#paylasilan/sozlesme/emir-durumu.ts';
import { DurumKutusu, Dugme, Girdi, IsaretKutusu, Pencere, Secim, Simge } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

type IsEmri = AdimliEmirAyrintisi['isEmirleri'][number];
export type DuzenleBolumu = 'hepsi' | 'is' | 'makineler';

const sureMetni = (s: string | null) => (s === null ? '' : String(Number(s)));
const sureDegeri = (m: string) => (m.trim() === '' ? null : m.trim().replace(',', '.'));

// 4549: iş emrinin düzenlenmesi. "İş" (ad, tür, süreler) yalnız başlamamış iş emrinde; başlamış iş emrinde yalnız makineler (adaylar) değişir.
// Makineler: birincil (iş emrinin makinesi) ve aynı istasyonda işi yapabilen adaylar; terminal işi adaylarda da gösterir, aday makinede
// başlatılınca o makine birincil olur. Kişi adayları bu pencerede görünmez, kayıtta korunur. Yazılar sırayla gider, her biri sonraki sürümü verir.
export function IsEmriDuzenle({ emir, isEmri, emirNo, bolum, kapat }: { emir: AdimliEmirAyrintisi; isEmri: IsEmri; emirNo: string; bolum: DuzenleBolumu; kapat: () => void }) {
  const no = isEmriNumarasi(emirNo, isEmri.opNo);
  const bekliyor = isEmri.durum === 'bekliyor';
  const isGoster = bolum !== 'makineler';
  const makineGoster = bolum !== 'is';
  const istasyonId = isEmri.istasyon?.id ?? null;
  const makineler = useQuery({
    queryKey: ['istasyonlar', 'makineler', istasyonId],
    enabled: makineGoster && istasyonId !== null,
    queryFn: () => api.get<MakinelerCevabi>(`/makineler?istasyonId=${String(istasyonId)}`),
  });
  const tipler = useQuery({ queryKey: ['istasyonlar', 'operasyon-tipleri'], enabled: isGoster, queryFn: () => api.get<OperasyonTipleriCevabi>('/operasyon-tipleri') });
  const ilk = { ad: isEmri.ad, tip: String(isEmri.tip.id), ayar: sureMetni(isEmri.ayarSuresiDk), birim: sureMetni(isEmri.birimSureDk) };
  const [is, setIs] = useState(ilk);
  const ilkBirincil = isEmri.kaynak?.tur === 'makine' ? String(isEmri.kaynak.id) : '';
  const ilkAdaylar = isEmri.adaylar.flatMap((a) => (a.kaynak.tur === 'makine' ? [a.kaynak.id] : []));
  const [birincil, setBirincil] = useState(ilkBirincil);
  const [adaylar, setAdaylar] = useState<number[]>(ilkAdaylar);
  useEffect(() => { setAdaylar((l) => (birincil === '' ? [] : l.filter((m) => String(m) !== birincil))); }, [birincil]);
  const qc = useQueryClient();
  const kaydet = useMutation({
    mutationFn: async () => {
      let surum = emir.surum;
      let son: AdimliEmirCevabi | null = null;
      const yaz = async (yol: string, govde: object) => {
        son = await api.post<AdimliEmirCevabi>(`/adimli-emirler/${String(emir.id)}/${yol}`, { opNo: isEmri.opNo, ...govde, surum }, { istekKimligi: yeniIstekKimligi() });
        surum = son.emir.surum;
      };
      if (isGoster && bekliyor) {
        const fark = {
          ...(is.ad.trim() !== ilk.ad ? { ad: is.ad.trim() } : {}),
          ...(is.tip !== ilk.tip ? { operasyonTipiId: Number(is.tip) } : {}),
          ...(is.ayar !== ilk.ayar ? { ayarSuresiDk: sureDegeri(is.ayar) } : {}),
          ...(is.birim !== ilk.birim ? { birimSureDk: sureDegeri(is.birim) } : {}),
        };
        if (Object.keys(fark).length > 0) await yaz('is-emri-duzenle', fark);
      }
      if (makineGoster) {
        // 4639: "Seçilmedi" makineyi kaldırır, istasyon kalır (sunucu makine adaylarını da düşürür).
        if (bekliyor && birincil !== ilkBirincil) await yaz('adim-kaynagi', { kaynak: birincil === '' ? null : { tur: 'makine', id: Number(birincil) } });
        const ayni = adaylar.length === ilkAdaylar.length && adaylar.every((m) => ilkAdaylar.includes(m));
        if (!ayni && birincil !== '') {
          const kisiler = isEmri.adaylar.flatMap((a) => (a.kaynak.tur === 'kisi' ? [{ tur: 'kisi' as const, id: a.kaynak.id }] : []));
          await yaz('adim-adaylari', { adaylar: [...adaylar.map((id) => ({ tur: 'makine' as const, id })), ...kisiler] });
        }
      }
      return son;
    },
    onSuccess: (c) => { if (c !== null) qc.setQueryData(anahtarlar.adimli(emir.id), c); kapat(); },
    // Yazılardan biri geçip sonraki reddedilirse emir değişmiştir: sürüm ve görünüm yeniden okunur.
    onError: () => { void qc.invalidateQueries({ queryKey: anahtarlar.adimli(emir.id) }); },
  });
  const liste = (makineler.data?.makineler ?? []).filter((m) => m.aktif);
  const digerleri = liste.filter((m) => String(m.id) !== birincil);
  const tipListesi = (tipler.data?.operasyonTipleri ?? []).filter((t) => t.aktif || String(t.id) === ilk.tip);
  const baslik = bolum === 'hepsi' ? `${no} düzenle` : bolum === 'is' ? `${no} işi` : `${no} makineleri`;
  return (
    <Pencere acik kapat={kapat} baslik={baslik}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={kaydet.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" onClick={() => { kaydet.mutate(); }} yukleniyor={kaydet.isPending}
            disabled={isGoster && is.ad.trim() === ''}>Kaydet</Dugme>
        </>
      )}>
      <div className="tc-ie-kaynak">
        <p className="tc-ie-kaynak-not">{isEmri.tip.kod} {isEmri.ad} · {isEmri.istasyon?.ad ?? 'İstasyonsuz'}</p>
        {isGoster && (
          <section className="tc-ie-duzen-bolum" aria-label="İş">
            {bolum === 'hepsi' && <h3 className="tc-ie-duzen-baslik">İş</h3>}
            <Girdi etiket="Ad" value={is.ad} disabled={!bekliyor} maxLength={80} onChange={(e) => { setIs({ ...is, ad: e.target.value }); }} />
            <Secim etiket="Operasyon türü" value={is.tip} disabled={!bekliyor} onChange={(e) => { setIs({ ...is, tip: e.target.value }); }}
              secenekler={tipListesi.map((t) => ({ deger: String(t.id), baslik: `${t.kod} · ${t.ad}` }))} />
            <div className="tc-ie-duzen-sureler">
              <Girdi etiket="Ayar süresi (dk)" inputMode="decimal" value={is.ayar} disabled={!bekliyor} onChange={(e) => { setIs({ ...is, ayar: e.target.value }); }} />
              <Girdi etiket="Birim süre (dk)" inputMode="decimal" value={is.birim} disabled={!bekliyor} onChange={(e) => { setIs({ ...is, birim: e.target.value }); }} />
            </div>
            {!bekliyor && <p className="tc-ie-kaynak-not">İş başladı; yalnız makineler değişir.</p>}
          </section>
        )}
        {makineGoster && (
          <section className="tc-ie-duzen-bolum" aria-label="Makineler">
            {bolum === 'hepsi' && <h3 className="tc-ie-duzen-baslik">Makineler</h3>}
            {makineler.isPending && istasyonId !== null && <DurumKutusu durum="yukleniyor" />}
            {makineler.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(makineler.error, 'Makineler alınamadı.')} />}
            <Secim etiket="Ana makine" value={birincil} disabled={!bekliyor} onChange={(e) => { setBirincil(e.target.value); }} bosSecenek="Seçilmedi (bütün istasyon)"
              secenekler={liste.map((m) => ({ deger: String(m.id), baslik: `${m.kod} · ${m.ad}` }))}
              ipucu={!bekliyor ? 'İş başladı; ana makine çalışan makinedir.' : birincil === '' ? 'İş istasyonun bütün makinelerinde sıradaki iştir; hangisinde başlarsa makine o olur.' : 'Plan ve süre bu makineye göredir.'} />
            <fieldset className="tc-ie-kaynak-adaylar">
              <legend>Bu işi yapabilen öteki makineler</legend>
              {makineler.isSuccess && digerleri.length === 0 && <p className="tc-ie-kaynak-not">Bu istasyonda başka makine yok.</p>}
              {digerleri.map((m) => (
                <IsaretKutusu key={m.id} etiket={`${m.kod} · ${m.ad}`} checked={adaylar.includes(m.id)} disabled={birincil === ''}
                  onChange={(e) => { setAdaylar((l) => (e.target.checked ? [...l, m.id] : l.filter((x) => x !== m.id))); }} />
              ))}
              {digerleri.length > 0 && birincil !== '' && <p className="tc-ie-kaynak-not">İş bu makinelerin terminalinde de görünür; hangisinde başlarsa ana makine o olur.</p>}
            </fieldset>
          </section>
        )}
        {kaydet.isError && <p className="tc-ie-kaynak-hata" role="alert"><Simge ad="x" /> Kaydedilmedi: {hataIletisi(kaydet.error, 'Kaydedilemedi.')}</p>}
      </div>
    </Pencere>
  );
}
