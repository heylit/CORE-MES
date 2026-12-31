import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { KmEmirAdimi, KmEmirKalitesi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import { Bant, DurumKutusu, Dugme, Pencere, Sekmeler, Simge, useTelefon } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { useStudyoParcasi } from '../../studyo/veri.ts';
import { sayiMetni } from '../bicim.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import type { KmYetkisi } from '../yetki.ts';
import { planKilitYazisi, resimdeOlmayan } from './emir-plani.ts';
import { KAYNAK_ADI, kontrolLotuYazisi, kuralAyrintisi, olcumEngeli, partiAdi, planYazisi } from './emir-metinleri.ts';
import { useKontrolLotlari } from './emir-veri.ts';
import { EmirPlaniPenceresi } from './EmirPlani.tsx';
import { bolmeEngeli } from './lot-bolme.ts';
import { LotBolmePenceresi } from './LotBolme.tsx';
import { etkinParti } from './lot-karari.ts';
import { LotKarari } from './LotKarari.tsx';
import { YenidenBaslatPenceresi } from './YenidenBaslat.tsx';
import { OlcumGirisi, taslakSil, yersizTaslaklar, type OlcuYeri } from './OlcumGirisi.tsx';

function PlanKutusu({ baslik, simge, alt, eylem, not, children }: { baslik: string; simge: SimgeAdi; alt?: ReactNode; eylem?: ReactNode; not?: string | null; children: ReactNode }) {
  return (
    <div className="km-ek-plan">
      <Simge ad={simge} boyut="k" />
      <p><span className="km-ek-iki">{baslik}</span><b>{children}</b>{alt !== undefined && <span className="km-ek-iki">{alt}</span>}{not && <span className="km-ek-iki">{not}</span>}</p>
      {eylem}
    </div>
  );
}

export function AdimPenceresi({ emir, adim, yetki, git, kapat }: { emir: KmEmirKalitesi; adim: KmEmirAdimi; yetki: KmYetkisi; git: EkranOzellikleri['git']; kapat: () => void }) {
  const parca = useStudyoParcasi(emir.malzemeNo);
  const telefon = useTelefon();
  // Karar bekleyen ilk lotla açılır; bölünmemiş ya da payı ayrılmış işte ilk parti.
  const siradaki = adim.partiler.find((p) => p.lot !== null && (p.karar === null || p.yeniden !== null)) ?? adim.partiler[0];
  const [partiNo, partiNoYaz] = useState<number | null>(siradaki?.no ?? null);
  const [bolAcik, bolAcikYaz] = useState(false);
  const [planAcik, planAcikYaz] = useState(false);
  const [yenidenSor, yenidenSorYaz] = useState(false);
  const partisi = adim.partiler.find((p) => p.no === partiNo) ?? adim.partiler[0];
  const guncel = useMemo(() => (partisi === undefined ? undefined : etkinParti(partisi)), [partisi]);
  // İş yeniden bölününce yazılan değerin parçası listeden kalkar; kişi yazdığını görsün diye eski parti, değerler bırakılana dek ekranda kalır.
  const [sonParti, sonPartiYaz] = useState(guncel);
  const [, yenidenCiz] = useState(0);
  const yersiz = yersizTaslaklar(emir.id, adim);
  const eski = sonParti !== undefined && sonParti.no === partiNo && yersiz.some((y) => y.parti === sonParti.no) ? sonParti : null;
  useEffect(() => { if (eski === null) sonPartiYaz(guncel); }, [guncel, eski]);
  const parti = eski ?? guncel;
  const yersiziBirak = () => { taslakSil(yersiz.map((y) => y.ad)); partiNoYaz(adim.partiler[0]?.no ?? null); yenidenCiz((n) => n + 1); };
  const olculer = useMemo(() => new Map<number, OlcuYeri>((parca.data?.resimler ?? []).flatMap((resim) => resim.balonlar.map((balon) => [balon.id, { balon, resim }]))), [parca.data]);
  const kalite = adim.tur === 'kalite';
  // Bölündükten sonra istasyonu değişen operasyonun lotları da buradan birleştirilir.
  const lotlu = kalite || adim.partiler.some((p) => p.lot !== null);
  const bolme = useKontrolLotlari(emir.id, adim.isEmriId, lotlu).data?.bolme ?? null;
  const bolunmez = bolme === null ? null : bolmeEngeli(bolme);
  const resimAc = () => { git('resimler', { on: { malzemeNo: emir.malzemeNo, emir: `ue-${String(emir.id)}` } }); };
  const ayrinti = kuralAyrintisi(adim);
  const kilit = planKilitYazisi(emir, adim);
  const olmayan = parca.data === undefined ? [] : resimdeOlmayan(parca.data, adim.plan?.kurallar ?? []);
  return (
    <>
      <Pencere acik tur="yan" kapat={kapat} yaziSorusu={false} simge="ruler" baslik={`OP ${String(adim.opNo)} ${adim.ad}`} altBaslik={[emir.emirNo, emir.parcaNo, emir.parcaAdi, `${sayiMetni(adim.adet)} parça`].filter(Boolean).join(' · ')}>
        <div className="km-ek">
          {adim.hal === 'durduruldu' && (
            <Bant ton="hata" rol="note" baslik="Bu parçanın kabulü durduruldu" eylem={yetki.onayla ? <Dugme simge="rotate" onClick={() => { yenidenSorYaz(true); }}>Yeniden başlat</Dugme> : undefined}>
              Art arda reddedilen lotlar yüzünden numune planı kesildi. {yetki.onayla ? 'Neden giderildiyse yeniden başlatın.' : 'Kalite mühendisi yeniden başlatabilir.'}
            </Bant>
          )}
          <div className="km-ek-planlar">
            {lotlu && (
              <PlanKutusu baslik="Kontrol lotu" simge="layers" alt={adim.partiler.length > 1 ? 'Her birinin kararı ayrı' : 'Birlikte kabul ya da ret edilen parçalar'} not={yetki.onayla ? bolunmez : null}
                eylem={yetki.onayla && bolme !== null && bolunmez === null && <Dugme onClick={() => { bolAcikYaz(true); }}>{bolme.bolunmus ? 'Lotları değiştir' : 'Lotlara böl'}</Dugme>}>
                {kontrolLotuYazisi(adim)}
              </PlanKutusu>
            )}
            <PlanKutusu baslik="Kontrol planı" simge="clipboard-check" alt={adim.balonlar.length === 0 ? 'Bu operasyon için resimde işaretli ölçü yok' : emir.resimler.map((r) => `${r.ad}${r.revizyon ? ` Rev ${r.revizyon}` : ''}`).join(', ')}
              eylem={emir.malzemeNo !== null && <Dugme onClick={resimAc}>{adim.balonlar.length === 0 ? 'Resimde işaretle' : 'Resimde aç'}</Dugme>}>
              {adim.balonlar.length === 0 ? 'Ölçü yok' : `${String(adim.balonlar.length)} ölçü, ${String(adim.kritik)} kritik`}
            </PlanKutusu>
            <PlanKutusu baslik="Numune planı" simge="ruler" alt={adim.plan === null ? 'Hangi parçanın ölçüleceği belli değil' : `${KAYNAK_ADI[adim.plan.kaynak]}${ayrinti.length === 1 ? ` · ${ayrinti[0]!}` : ''}${kalite && adim.plan.siddet !== null ? ` · ${adim.plan.siddet} muayene` : ''}`}
              not={yetki.onayla && emir.malzemeNo !== null ? kilit : null}
              eylem={yetki.onayla && emir.malzemeNo !== null && kilit === null && <Dugme disabled={!parca.data} onClick={() => { planAcikYaz(true); }}>{adim.plan === null ? 'Plan yaz' : 'Değiştir'}</Dugme>}>
              {planYazisi(adim)}
            </PlanKutusu>
          </div>
          {bolme !== null && bolme.eksik > 0 && <Bant ton="uyari" rol="note" baslik={`Lotların toplamı gelen parçadan ${sayiMetni(bolme.eksik)} fazla`}>Önceki operasyonda hurda çıkmış ya da iş bölünmüş; karara bağlanmış lotların adedi değişmez.</Bant>}
          {ayrinti.length > 1 && <ul className="km-ek-kurallar" aria-label="Numune kuralları">{ayrinti.map((a) => <li key={a}>{a}</li>)}</ul>}
          {adim.plan?.tabanGecti === true && <Bant ton="uyari" rol="note" baslik="Emrin lot kuralı uygulanmıyor">Parça sıkılaştırılmış muayenede ve emrin kuralı daha gevşek ya da ölçü çıkarıyor; lotta parçanın kendi sınırı geçer, bütün ölçüler istenir.</Bant>}
          {olmayan.length > 0 && <Bant ton="uyari" rol="note" baslik={`Planda adı geçen ölçü ${olmayan.join(', ')} resimde yok`}>Resim değişmiş; bu ölçü istenmez. Planı ya da resimdeki işaretleri düzeltin.</Bant>}
          {adim.terminalEski && <Bant ton="uyari" rol="note" baslik="Terminaldeki iş eski numune planıyla duruyor">Parçanın planı iş gönderildikten sonra değişmiş. Hazırlık'ta işin Numune sekmesinde "Güncelle" denince yeni plan terminale geçer.</Bant>}
          {yersiz.length > 0 && (
            <Bant ton="uyari" rol="alert" baslik="Yazdığınız ölçünün parçası artık listede yok" eylem={<Dugme onClick={yersiziBirak}>Yazılanı bırak</Dugme>}>
              İş yeniden bölünmüş ya da numune planı değişmiş; değerler kaydedilmedi. {eski === null ? 'Parçayı yeni listede ölçün.' : 'Aşağıda duruyor: not alın, sonra yeni listede girin.'}
            </Bant>
          )}
          {adim.partiler.length > 1 && parti && (
            <Sekmeler etiket={parti.lot === null ? 'Partiler' : 'Kontrol lotları'} secili={String(parti.no)} sec={(x) => { partiNoYaz(Number(x)); }}
              sekmeler={adim.partiler.map((p) => ({ anahtar: String(p.no), baslik: `${partiAdi(p)}${telefon ? '' : `: ${sayiMetni(p.adet)} parça`}${p.karar ? ` · ${p.karar.sonuc}` : ''}`, sayi: etkinParti(p).olculecek }))} />
          )}
          {parti && parti.numuneler.length > 0 && (
            <section aria-label="Ölçüm">
              <h4 className="km-ek-bas">Ölçüm <span className="km-ek-soluk">{`${sayiMetni(parti.yapilan)} / ${sayiMetni(parti.numuneler.length)} parça ölçüldü${parti.olculecek > 0 ? `, ${sayiMetni(parti.olculecek)} parça bekliyor` : ''}`}</span></h4>
              {adim.sirasiz > 0 && <p className="km-ek-soluk">{sayiMetni(adim.sirasiz)} ölçümün hangi parçada yapıldığı yazılmamış; aşağıdaki sayıya girmez.</p>}
              {adim.partisiz > 0 && <p className="km-ek-soluk">{sayiMetni(adim.partisiz)} parçanın hangi partide sayıldığı bilinmiyor; bekleyen parça {adim.durum === 'tamam' ? 'fazla' : 'eksik'} görünebilir.</p>}
              {adim.eskiRevizyon > 0 && <p className="km-ek-soluk">{sayiMetni(adim.eskiRevizyon)} parça resmin eski revizyonuyla ölçülmüş; sayıya girmez.</p>}
              {parca.data ? <OlcumGirisi key={`${String(adim.isEmriId)}-${String(parti.no)}-${parti.yeniden?.onceki ?? ''}`} emir={emir} adim={adim} parti={parti} olculer={olculer} engel={eski === null ? olcumEngeli(emir, adim, parti, yetki.yaz) : 'Bu parça listede yok; ölçümü kaydedilmez.'} />
                : parca.isError ? <DurumKutusu durum="hata" hata={parca.error} yenile={() => { void parca.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />}
            </section>
          )}
          {partisi && kalite && <LotKarari emir={emir} adim={adim} parti={partisi} yetki={yetki} git={git} />}
          {!kalite && <p className="km-ek-soluk">Bu adımda lot kararı yoktur; parça üretilirken ölçülür. Sınır dışı parça terminalde "Hatalı ayır" ile kaliteye gider.</p>}
        </div>
      </Pencere>
      {planAcik && parca.data && <EmirPlaniPenceresi emir={emir} adim={adim} parca={parca.data} kapat={() => { planAcikYaz(false); }} />}
      {bolAcik && bolme !== null && <LotBolmePenceresi emir={emir} adim={adim} bolme={bolme} kapat={() => { bolAcikYaz(false); }} />}
      {yenidenSor && <YenidenBaslatPenceresi parcaNo={emir.parcaNo ?? ''} kapat={() => { yenidenSorYaz(false); }} />}
    </>
  );
}
