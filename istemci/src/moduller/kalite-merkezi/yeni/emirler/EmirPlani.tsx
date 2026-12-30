import { useState } from 'react';
import type { KmEmirAdimi, KmEmirKalitesi, KmEmirPlani, KmEmirPlaniGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KmNumuneKurali, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { Bant, DurumKutusu, Dugme, OnayPenceresi, ParcaliSecim, Pencere, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { KuralAraclari, KuralListesi } from '../../studyo/KuralListesi.tsx';
import { baslangicKurallari, hedefYazisi, ilkParcaKalkar, kaydetEngeli, planDegisti, secilebilirOlculer } from './emir-plani.ts';
import { useEmirPlani, useEmirPlaniYaz } from './emir-veri.ts';

interface Ozellikler { emir: KmEmirKalitesi; adim: KmEmirAdimi; parca: KmStudyoParcaCevabi; kapat: () => void }

export function EmirPlaniPenceresi({ emir, adim, parca, kapat }: Ozellikler) {
  const { bildir } = useBildirim();
  const sorgu = useEmirPlani(emir.id, adim.isEmriId);
  const yaz = useEmirPlaniYaz(emir, adim.isEmriId);
  // Açılıştaki plan: arkada yenilenen plan, düzenlenen taslağın sürümünü değiştirmez.
  const [ilk, ilkYaz] = useState<KmEmirPlani | null>(null);
  const [baslangic, baslangicYaz] = useState<readonly KmNumuneKurali[]>([]);
  const [taslak, taslakYaz] = useState<readonly KmNumuneKurali[]>([]);
  const [hedef, hedefYaz] = useState<KmEmirPlaniGovdesi['hedef']>('emir');
  const [soru, soruYaz] = useState<'ilkParca' | 'don' | null>(null);
  const plan = sorgu.isFetchedAfterMount ? sorgu.data : undefined;
  if (ilk === null && plan !== undefined) {
    const kurallar = baslangicKurallari(adim, plan);
    ilkYaz(plan); baslangicYaz(kurallar); taslakYaz(kurallar);
  }
  const tur = adim.tur === 'kalite' ? 'kalite' : 'uretim';
  const degisti = ilk !== null && planDegisti(hedef, taslak, baslangic, ilk);
  const engel = kaydetEngeli(parca, taslak);
  const eskidi = ilk !== null && plan !== undefined && ((plan.emir?.surum ?? null) !== (ilk.emir?.surum ?? null) || (plan.parca?.surum ?? null) !== (ilk.parca?.surum ?? null));
  const kapali = ilk === null || eskidi || yaz.isPending;
  const gorunmeyen = taslak.filter((k) => (k.ne === 'aql') !== (tur === 'kalite')).length;
  const gonder = (g: Pick<KmEmirPlaniGovdesi, 'hedef' | 'kurallar'>, ileti: string) => {
    soruYaz(null);
    yaz.mutate({ ...g, emirSurumu: ilk?.emir?.surum ?? null, parcaSurumu: ilk?.parca?.surum ?? null }, { onSuccess: () => { bildir('tamam', ileti); kapat(); } });
  };
  const kaydet = () => { gonder({ hedef, kurallar: [...taslak] }, hedef === 'emir' ? `Numune planı ${emir.emirNo} için kaydedildi.` : 'Parçanın numune planı kaydedildi.'); };
  const op = `OP ${String(adim.opNo)}`;
  return (
    <Pencere acik tur="yan" kapat={kapat} degisti={degisti && !yaz.isSuccess} yaziSorusu={false} simge="ruler" baslik={`${op} ${adim.ad}: numune planı`} altBaslik={[emir.emirNo, emir.parcaNo, emir.parcaAdi].filter(Boolean).join(' · ')}
      alt={<>
        {ilk !== null && engel !== null && <span className="km-ek-hata" role="status">{engel}</span>}
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={kapali || !degisti || engel !== null} onClick={() => { if (ilkParcaKalkar(hedef, adim.tur, taslak, ilk!)) soruYaz('ilkParca'); else kaydet(); }}>Kaydet</Dugme>
      </>}>
      {ilk === null ? (sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />) : (
        <div className="km-ek">
          {eskidi ? (
            <Bant ton="uyari" rol="alert" baslik="Plan siz düzenlerken değişti" eylem={<Dugme simge="rotate" onClick={() => { yaz.reset(); ilkYaz(null); }}>Güncelini yükle</Dugme>}>Güncelini yükleyip değişikliğinizi yeniden yapın.</Bant>
          ) : yaz.isError && <Bant ton="hata" baslik="Plan kaydedilmedi">{hataIletisi(yaz.error, 'Numune planı kaydedilemedi.')}</Bant>}
          {ilk.emir !== null && ilk.emir.kurallar !== null && (
            <Bant ton="bilgi" rol="note" eylem={<Dugme simge="rotate" disabled={kapali} onClick={() => { soruYaz('don'); }}>Parçanın planına dön</Dugme>}>
              {`Bu emrin kendi planı var: ${[ilk.emir.kisi, tarihSaatMetni(ilk.emir.zaman)].filter(Boolean).join(', ')}.`}
            </Bant>
          )}
          <div className="km-ep-hedef">
            <ParcaliSecim etiket="Plan nerede geçsin" deger={hedef} yaz={(x) => { hedefYaz(x === 'parca' ? 'parca' : 'emir'); }} kapali={ilk.parcaYeri === null}
              secenekler={[{ deger: 'emir', baslik: 'Yalnız bu emirde' }, { deger: 'parca', baslik: 'Parçanın planı olsun' }]} />
            <p className="km-ek-soluk" role="status">{hedefYazisi(hedef, plan ?? ilk, adim)}</p>
          </div>
          <section aria-label="Kurallar">
            <h4 className="km-ek-bas">{tur === 'kalite' ? 'Lotun numunesi' : 'Üretirken ölçülecek parçalar'}</h4>
            <div className="km-np km-ep-kurallar">
              <KuralListesi kurallar={taslak} tur={tur} lot={adim.partiler[0]?.adet ?? adim.adet} yaz={taslakYaz}
                gruplar={parca.resimler.filter((r) => r.aktif).flatMap((r) => r.gruplar ?? [])} olculer={secilebilirOlculer(parca, adim.balonlar, taslak)} />
              {tur === 'uretim' && taslak.length === gorunmeyen && <p className="km-ek-soluk">Kural yok: bu operasyonda ölçüm istenmez.</p>}
              {tur === 'uretim' && <KuralAraclari yaz={(f) => { taslakYaz((t) => [...f(t.filter((k) => k.ne !== 'aql')), ...t.filter((k) => k.ne === 'aql')]); }} />}
              {gorunmeyen > 0 && <p className="km-ek-soluk">{tur === 'kalite' ? `Üretirken ölçme için yazılmış ${String(gorunmeyen)} kural kalite adımında geçmez; olduğu gibi durur.` : 'Lot kuralı üretim adımında geçmez; olduğu gibi durur.'}</p>}
            </div>
          </section>
        </div>
      )}
      <OnayPenceresi acik={soru === 'ilkParca'} baslik="İlk parça onayı istenmeyecek" onayMetni="Yine de kaydet" onayla={kaydet} vazgec={() => { soruYaz(null); }}>
        <p>{`Planda kalite kararını bekleyen ilk parça kuralı yok. Kaydedince ${hedef === 'emir' ? 'bu emirde' : 'bu parçada'} ${op} için ilk parça onayı istenmez; sayım kilitlenmez.`}</p>
      </OnayPenceresi>
      <OnayPenceresi acik={soru === 'don'} baslik="Parçanın planına dön" onayMetni="Parçanın planına dön" onayla={() => { gonder({ hedef: 'emir', kurallar: null }, `${emir.emirNo} artık parçanın planıyla ölçülür.`); }} vazgec={() => { soruYaz(null); }}>
        <p>{`Bu emrin kendi planı kalkar; ${op} ${ilk?.parca ? 'parçanın planıyla ölçülür' : 'için parçada yazılmış plan yok, rotadaki ilk parça seçimi ve genel ayar geçer'}. Yapılmış ölçümler durur.`}</p>
      </OnayPenceresi>
    </Pencere>
  );
}
