import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { KmEmirAdimi, KmEmirKalitesi, KmEmirPartisi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import { Bant, DurumKutusu, Dugme, OnayPenceresi, Pencere, Rozet, Sekmeler, Simge, Tablo, useBildirim } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { studyoAnahtari, useStudyoParcasi } from '../../studyo/veri.ts';
import { lotAnahtari } from '../aql.ts';
import { sayiMetni, trd } from '../bicim.ts';
import { bugun } from '../kurallar.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { useKmKomutu } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';
import { planKilitYazisi, resimdeOlmayan } from './emir-plani.ts';
import { KAYNAK_ADI, kontrolLotuYazisi, kuralAyrintisi, olcumEngeli, planYazisi } from './emir-metinleri.ts';
import { EmirPlaniPenceresi } from './EmirPlani.tsx';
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

// Kontrol lotunun ne olduğu ve kararının neyi değiştirdiği karardan önce yazar; karar Üretim Terminali'nde verilir.
function LotKarari({ emir, adim, parti }: { emir: KmEmirKalitesi; adim: KmEmirAdimi; parti: KmEmirPartisi }) {
  const sonraki = emir.adimlar[emir.adimlar.findIndex((a) => a.isEmriId === adim.isEmriId) + 1];
  const kabul = `${sayiMetni(parti.adet)} parça OP ${String(adim.opNo)}'da sağlam sayılır${sonraki ? `, OP ${String(sonraki.opNo)} ${sonraki.ad} için hazır olur` : ', stoğa ve sevke açılır'}.`;
  const ret = `${sayiMetni(parti.adet)} parça stokta kırmızı olur; ayıklanıp yeniden sunulana kadar ilerlemez ve sevk edilmez.`;
  return (
    <section className="km-ek-karar" aria-label="Lot kararı">
      <h4 className="km-ek-bas">Lot kararı</h4>
      {parti.siniflar !== null && parti.siniflar.length > 0 && (
        <div className="km-ek-sinir"><Tablo etiket="Kontrol lotunun kabul sınırı" sabitSira satirlar={parti.siniflar} satirAnahtari={(s) => s.sinif} sutunlar={[
          { anahtar: 'sinif', baslik: 'Sınıf', hucre: (s) => s.sinif },
          { anahtar: 'n', baslik: 'Ölçülecek', hizala: 'sag', hucre: (s) => sayiMetni(s.n) },
          { anahtar: 'ac', baslik: 'Kabul sınırı', hizala: 'sag', hucre: (s) => sayiMetni(s.ac) },
          { anahtar: 'bulunan', baslik: 'Bulunan', hizala: 'sag', hucre: (s) => (s.bulunan > s.ac ? <Rozet ton="hata">{sayiMetni(s.bulunan)}</Rozet> : sayiMetni(s.bulunan)) },
        ]} /></div>
      )}
      {parti.karar !== null ? (
        <Bant ton={parti.karar.sonuc === 'Kabul' ? 'tamam' : 'hata'} rol="note" baslik={`${parti.karar.sonuc === 'Kabul' ? 'Lot kabul edildi' : 'Lot reddedildi'} · ${parti.karar.no}`}>
          {parti.karar.sonuc === 'Kabul' ? kabul : ret} {[parti.karar.kisi, trd(parti.karar.tarih)].filter(Boolean).join(', ')}
        </Bant>
      ) : (
        <>
          <dl className="km-ek-etki"><div><dt>Kabul edilirse</dt><dd>{kabul}</dd></div><div><dt>Reddedilirse</dt><dd>{ret}</dd></div></dl>
          <p className="km-ek-soluk">{adim.terminalde ? 'Kararı Üretim Terminali\'ndeki kalite istasyonu verir; buraya girilen ölçümler orada da görünür.' : 'İş terminale gönderilmedi; lot kararı gönderildikten sonra verilir.'}</p>
        </>
      )}
    </section>
  );
}

export function AdimPenceresi({ emir, adim, yetki, git, kapat }: { emir: KmEmirKalitesi; adim: KmEmirAdimi; yetki: KmYetkisi; git: EkranOzellikleri['git']; kapat: () => void }) {
  const { bildir } = useBildirim();
  const komut = useKmKomutu(yetki.rol);
  const istemci = useQueryClient();
  const parca = useStudyoParcasi(emir.malzemeNo);
  const [partiNo, partiNoYaz] = useState<number | null>(adim.partiler[0]?.no ?? null);
  const [planAcik, planAcikYaz] = useState(false);
  const [yenidenSor, yenidenSorYaz] = useState(false);
  const guncel = adim.partiler.find((p) => p.no === partiNo) ?? adim.partiler[0];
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
  const resimAc = () => { git('resimler', { on: { malzemeNo: emir.malzemeNo, emir: `ue-${String(emir.id)}` } }); };
  const yenidenBaslat = async () => {
    yenidenSorYaz(false);
    try {
      await komut.kaydet('lot', { tip: 'reset', anahtar: lotAnahtari(emir.parcaNo, ''), parcaNo: emir.parcaNo ?? '', tedarikci: '', tarih: bugun(), no: `RESET-${bugun()}` });
      await istemci.invalidateQueries({ queryKey: studyoAnahtari.emirKalitesi });
      bildir('tamam', 'Sıkılaştırılmış muayeneyle yeniden başlatıldı');
    } catch { bildir('hata', 'Yeniden başlatılamadı.'); }
  };
  const ayrinti = kuralAyrintisi(adim);
  const kilit = planKilitYazisi(emir, adim);
  const olmayan = parca.data === undefined ? [] : resimdeOlmayan(parca.data, adim.plan?.kurallar ?? []);
  return (
    <>
      <Pencere acik tur="yan" kapat={kapat} yaziSorusu={false} simge="ruler" baslik={`OP ${String(adim.opNo)} ${adim.ad}`} altBaslik={[emir.emirNo, emir.parcaNo, emir.parcaAdi, `${sayiMetni(adim.adet)} parça`].filter(Boolean).join(' · ')}>
        <div className="km-ek">
          {adim.hal === 'durduruldu' && (
            <Bant ton="hata" rol="note" baslik="Bu parçanın kabulü durduruldu" eylem={yetki.kapat ? <Dugme simge="rotate" onClick={() => { yenidenSorYaz(true); }}>Yeniden başlat</Dugme> : undefined}>
              Art arda reddedilen lotlar yüzünden numune planı kesildi. {yetki.kapat ? 'Neden giderildiyse yeniden başlatın.' : 'Kalite mühendisi yeniden başlatabilir.'}
            </Bant>
          )}
          <div className="km-ek-planlar">
            {kalite && <PlanKutusu baslik="Kontrol lotu" simge="layers" alt="Birlikte kabul ya da ret edilen parçalar">{kontrolLotuYazisi(adim)}</PlanKutusu>}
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
          {ayrinti.length > 1 && <ul className="km-ek-kurallar" aria-label="Numune kuralları">{ayrinti.map((a) => <li key={a}>{a}</li>)}</ul>}
          {adim.plan?.tabanGecti === true && <Bant ton="uyari" rol="note" baslik="Emrin lot kuralı uygulanmıyor">Parça sıkılaştırılmış muayenede ve emrin kuralı daha gevşek; lotta parçanın kendi kuralı geçer.</Bant>}
          {olmayan.length > 0 && <Bant ton="uyari" rol="note" baslik={`Planda adı geçen ölçü ${olmayan.join(', ')} resimde yok`}>Resim değişmiş; bu ölçü istenmez. Planı ya da resimdeki işaretleri düzeltin.</Bant>}
          {adim.terminalEski && <Bant ton="uyari" rol="note" baslik="Terminaldeki iş eski numune planıyla duruyor">Parçanın planı iş gönderildikten sonra değişmiş. Hazırlık'ta işin Numune sekmesinde "Güncelle" denince yeni plan terminale geçer.</Bant>}
          {yersiz.length > 0 && (
            <Bant ton="uyari" rol="alert" baslik="Yazdığınız ölçünün parçası artık listede yok" eylem={<Dugme onClick={yersiziBirak}>Yazılanı bırak</Dugme>}>
              İş yeniden bölünmüş ya da numune planı değişmiş; değerler kaydedilmedi. {eski === null ? 'Parçayı yeni listede ölçün.' : 'Aşağıda duruyor: not alın, sonra yeni listede girin.'}
            </Bant>
          )}
          {adim.partiler.length > 1 && parti && (
            <Sekmeler etiket="Partiler" secili={String(parti.no)} sec={(x) => { partiNoYaz(Number(x)); }}
              sekmeler={adim.partiler.map((p) => ({ anahtar: String(p.no), baslik: `Parti ${String(p.no)}: ${sayiMetni(p.adet)} parça${p.karar ? ` · ${p.karar.sonuc}` : ''}`, sayi: p.olculecek }))} />
          )}
          {parti && parti.numuneler.length > 0 && (
            <section aria-label="Ölçüm">
              <h4 className="km-ek-bas">Ölçüm <span className="km-ek-soluk">{`${sayiMetni(parti.yapilan)} / ${sayiMetni(parti.numuneler.length)} parça ölçüldü${parti.olculecek > 0 ? `, ${sayiMetni(parti.olculecek)} parça bekliyor` : ''}`}</span></h4>
              {adim.sirasiz > 0 && <p className="km-ek-soluk">{sayiMetni(adim.sirasiz)} ölçümün hangi parçada yapıldığı yazılmamış; aşağıdaki sayıya girmez.</p>}
              {adim.partisiz > 0 && <p className="km-ek-soluk">{sayiMetni(adim.partisiz)} parçanın hangi partide sayıldığı bilinmiyor; bekleyen parça {adim.durum === 'tamam' ? 'fazla' : 'eksik'} görünebilir.</p>}
              {adim.eskiRevizyon > 0 && <p className="km-ek-soluk">{sayiMetni(adim.eskiRevizyon)} parça resmin eski revizyonuyla ölçülmüş; sayıya girmez.</p>}
              {parca.data ? <OlcumGirisi key={`${String(adim.isEmriId)}-${String(parti.no)}`} emir={emir} adim={adim} parti={parti} olculer={olculer} engel={eski === null ? olcumEngeli(emir, adim, parti, yetki.yaz) : 'Bu parça listede yok; ölçümü kaydedilmez.'} />
                : parca.isError ? <DurumKutusu durum="hata" hata={parca.error} yenile={() => { void parca.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />}
            </section>
          )}
          {parti && kalite && <LotKarari emir={emir} adim={adim} parti={parti} />}
          {!kalite && <p className="km-ek-soluk">Bu adımda lot kararı yoktur; parça üretilirken ölçülür. Sınır dışı parça terminalde "Hatalı ayır" ile kaliteye gider.</p>}
        </div>
      </Pencere>
      {planAcik && parca.data && <EmirPlaniPenceresi emir={emir} adim={adim} parca={parca.data} kapat={() => { planAcikYaz(false); }} />}
      <OnayPenceresi acik={yenidenSor} baslik="Kabul muayenesini yeniden başlat" onayMetni="Yeniden başlat" onayla={() => { void yenidenBaslat(); }} vazgec={() => { yenidenSorYaz(false); }}>
        <p>Düzeltici faaliyet doğrulandıysa bu parça için kabul muayenesi <b>sıkılaştırılmış</b> olarak yeniden başlar.</p>
      </OnayPenceresi>
    </>
  );
}
