import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmHataliIncelemeCevabi, KmHataliKararCevabi, KmHataliKararGovdesi, KmHataliSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { BilgiListesi, CokSatir, DurumKutusu, Dugme, Girdi, GrupluSecim, Pencere } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { TELAFI_YETKISI, telafiAdresi } from '../../../uretim-emirleri/disari.ts';
import { zamanKisa } from '../bicim.ts';
import { SonIs, useAcilisKilidi, useKapatmaSorusu, useTekYazim, type PanelAkisi } from '../is-akisi.tsx';
import { yeniKimlik } from '../veri.ts';
import { useKararEtiketi } from '../karar-etiketi.tsx';
import { BOS_IS, GeriVermeNotu, OnerilenIsAlanlari } from './ReworkOnerisi.tsx';
import {
  CIDDIYETLER, HATALI_KARARLI_ANAHTARI, HATALI_KOKU, KARAR_ADI, KOK_NEDEN_ADI, eksikBirakir, hataliKayitAnahtari, imzaBekler, kararAdedi, kararBekler, kararEtkisi, kararIletisi, kararinEtiketleri,
  kararSecenekleri, kararZamani, kurulAciklamasi, kurulBilgisi, makineMetni, onerildiMi, sokmeUyarisi,
  type Ciddiyet, type HataliKarari as Karar,
} from './ortak.ts';
import { yerCumlesi } from './yer.ts';

const CIDDIYET_SECENEKLERI = [...CIDDIYETLER].reverse().map((x) => ({ deger: x, baslik: x }));

// 4877: hatalı parçanın kararı iş listesinden, sayfa değişmeden verilir. Karar ve ciddiyet seçimsiz açılır (2754 a/a); etkisi düğmenin
// yanında yazdığından ayrı onay sorulmaz. Adet kaydın tamamıyla gelir; azaltılırsa kalan parça aynı pencerede kendi kararını bekler. Ölçüm, kanıt ve kök neden isteğe bağlıdır ve inceleme formundadır.
export function HataliKarari({ kayit: satir, inceleme, kapat, bitti }: PanelAkisi & { kayit: KmHataliSatiri; inceleme: () => void }) {
  const istemci = useQueryClient();
  const kilitli = useAcilisKilidi();
  const tek = useTekYazim();
  const etiket = useKararEtiketi();
  const telafiAcar = ((useOturum().data?.islemler ?? []) as readonly string[]).includes(TELAFI_YETKISI);
  const [karar, kararYaz] = useState<Karar | null>(null);
  const [ciddiyet, ciddiyetYaz] = useState<Ciddiyet | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  const [onerilen, onerilenYaz] = useState(BOS_IS);
  // null: dokunulmadı, kayıttaki adedi izler.
  const [adet, adetYaz] = useState<string | null>(null);
  const ayrinti = useQuery({ queryKey: hataliKayitAnahtari(satir.id), queryFn: () => api.get<KmHataliIncelemeCevabi>(`/kalite-merkezi/hatali/${String(satir.id)}`) });
  const k = ayrinti.data?.kayit ?? satir;
  const yeri = yerCumlesi(k);
  const yaz = useMutation({
    mutationFn: (g: KmHataliKararGovdesi) => tekrarKorumaliGonder((d) => api.post<KmHataliKararCevabi>(
      `/kalite-merkezi/hatali/${String(k.id)}/karar`, g, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )),
    onSuccess: async (c, g) => {
      void istemci.invalidateQueries({ queryKey: hataliKayitAnahtari(k.id), refetchType: 'none' });
      void istemci.invalidateQueries({ queryKey: HATALI_KARARLI_ANAHTARI });
      const ileti = kararIletisi(g.karar, c);
      const bekler = imzaBekler(c);
      // Bölünen partinin kabul edilen parçası da yeni etiket alır; sökme uyarısı yalnız kaydın tamamı kabul edilince yazar.
      const uyari = [c.kalan || bekler ? null : sokmeUyarisi(g.karar), c.uyari].map((m) => (m ? `. ${m}` : '')).join('');
      if (c.kalan) {
        const { kayitId, adet: kalan } = c.kalan;
        istemci.setQueryData<KmHataliIncelemeCevabi>(hataliKayitAnahtari(kayitId), (e) => e && { ...e, kayit: { ...e.kayit, adet: kalan } });
        await bitti({
          ileti: `${ileti}; ${String(kalan)} adet karar bekliyor${uyari}`, surer: true,
          // Ayrılanın ve kalanın adedi değişti: ikisi de yeni etiket ister.
          ...etiket.panele(kararinEtiketleri(k, c), true),
        });
        return;
      }
      await bitti({
        ileti: `${ileti}${uyari}`, ...etiket.panele(kararinEtiketleri(k, c)),
        ...(eksikBirakir(g.karar) && !bekler && telafiAcar ? { ek: { metin: 'Telafi emri aç', simge: 'plus' as const, yol: telafiAdresi(k.uretimEmri.id) } } : {}),
      });
    },
    onSettled: tek.birak,
    onError: () => { void istemci.invalidateQueries({ queryKey: HATALI_KOKU }); },
  });
  const kararlanan = adet === null ? k.adet : kararAdedi(adet, k.adet);
  const yazildi = (gerekce.trim() !== '' || onerilen !== BOS_IS || (adet !== null && kararlanan !== k.adet)) && kararBekler(k);
  const cikis = useKapatmaSorusu(yazildi, kapat);
  const forma = useKapatmaSorusu(yazildi, inceleme);
  const baslik = `Hatalı parça · ${k.uretimEmri.emirNo} · Op ${String(k.isEmri.opNo)}`;
  // Kararı bu arada başkası verdiyse yazılacak karar kalmaz.
  const verilen = k.karar ?? k.kurul?.karar ?? (onerildiMi(k) ? 'rework' : null);
  if (verilen !== null) {
    return (
      <Pencere acik tur="yan" baslik={baslik} kapat={kapat} alt={<Dugme tur="birincil" onClick={() => { void bitti({ ileti: `${k.uretimEmri.emirNo}: kararı başkası verdi` }); }}>Sıradaki iş</Dugme>}>
        <div className="tc-km1-panel"><DurumKutusu durum="bos" mesaj={onerildiMi(k) ? 'Bu iş bitti: rework önerildi, planlama onayını bekliyor' : k.karar === null ? `Bu iş bitti: ${KARAR_ADI[verilen]} kararı kurul imzasında` : `Bu iş bitti: ${KARAR_ADI[verilen]}, ${k.kararKisi?.ad ?? 'başka biri'}, ${zamanKisa(k.kararZamani)}`} /></div>
      </Pencere>
    );
  }
  const sartli = karar === 'sartli_kabul';
  const rework = karar === 'rework';
  const adetHatasi = kararlanan === null ? `1 ile ${String(k.adet)} arasında tam sayı yazın.` : null;
  const kalan = kararlanan === null ? 0 : k.adet - kararlanan;
  const eksik = adetHatasi !== null ? 'Adedi düzeltin.' : karar === null ? 'Karar seçin.' : ciddiyet === null ? 'Ciddiyet seçin.' : sartli && gerekce.trim() === '' ? 'Şartı yazın.' : null;
  const kurullu = ciddiyet !== null && kurulBilgisi(ciddiyet) !== null;
  const kip = karar === null ? null : ayrinti.data?.kurulKipleri[karar] ?? null;
  const gonder = () => {
    if (eksik !== null || kararlanan === null || karar === null || ciddiyet === null || kilitli || !tek.al()) return;
    yaz.mutate({ karar, ciddiyet, not: gerekce.trim() || null, ncrKimlik: yeniKimlik('ncr'), beklenenAdet: k.adet, ...(rework ? { onerilenIs: onerilen } : {}), ...(kalan > 0 ? { adet: kararlanan } : {}) });
  };
  const son = ayrinti.data?.incelemeler.at(-1);
  const benzer = ayrinti.data?.benzer.parcaOperasyon;
  return (
    <>
      <Pencere
        acik tur="yan" baslik={baslik} kapat={() => { if (!yaz.isPending) cikis.kapat(); }} yaziSorusu={false}
        alt={(
          <>
            <p className="tc-km1-panel-alt-metin" role="status">{eksik ?? `${kararEtkisi(karar!, kararlanan!)}${kalan > 0 ? ` Kalan ${String(kalan)} adet karar bekler.` : ''} ${kararZamani(kurullu, kip, karar)}`.trimEnd()}</p>
            <Dugme tur={karar !== null && eksikBirakir(karar) ? 'tehlike' : 'birincil'} disabled={eksik !== null || kilitli} yukleniyor={yaz.isPending} onClick={gonder}>
              {karar === null ? 'Kararı yaz' : kararlanan === null ? KARAR_ADI[karar] : rework ? `Planlamaya öner: ${String(kararlanan)} adet` : `${kurullu && kip !== null && kip !== 'gec' ? 'Kurula gönder, ' : ''}${KARAR_ADI[karar]}: ${String(kararlanan)} adet`}
            </Dugme>
          </>
        )}
      >
        <div className="tc-km1-panel">
          <SonIs yazildi={yazildi} />
          <GeriVermeNotu oneri={k.oneri} />
          <BilgiListesi satirlar={[
            ['Parça', `${k.uretimEmri.parcaNo} ${k.uretimEmri.parcaAd}`.trim()],
            ['Hatalı', <b key="h">{k.adet} adet, {k.hurdaNedeni.ad}</b>],
            ['Çıktığı yer', [`Op ${String(k.isEmri.opNo)} ${k.isEmri.ad}`, k.makine && makineMetni(k)].filter(Boolean).join(', ')],
            ...(yeri === null ? [] : [['Parçanın yeri', yeri] as const]),
            ['Ayıran', [k.kisi.ad, zamanKisa(k.zaman)].filter(Boolean).join(', ')],
            ...(k.lot?.karantina ? [['Lot', k.lot.karantina] as const] : []),
            ...(k.aciklama ? [['Operatörün notu', k.aciklama] as const] : []),
            ...(benzer && benzer.kayit > 0 ? [['Son 90 günde', `Bu parçanın bu operasyonunda ${String(benzer.kayit)} kayıt, ${String(benzer.adet)} adet hatalı`] as const] : []),
            ...(son ? [['İnceleme', [son.kokNeden && KOK_NEDEN_ADI[son.kokNeden], son.bulgu].filter(Boolean).join(': ') || 'Kaydedildi'] as const] : []),
          ]} />
          {k.adet > 1 && !k.arsivde && k.bolunenKayitId == null && (
            <Girdi
              etiket="Karar verilecek adet" inputMode="numeric" value={adet ?? String(k.adet)} onChange={(o) => { adetYaz(o.target.value); }}
              ipucu={kalan > 0 ? `${String(kalan)} adet karar bekler` : 'Bir kısmına karar vermek için adedi azaltın'} {...(adetHatasi === null ? {} : { hata: adetHatasi })}
            />
          )}
          <GrupluSecim etiket="Karar" secili={karar} sec={kararYaz} gruplar={[{ anahtar: 'karar', baslik: 'Karar', secenekler: kararSecenekleri(k.arsivde) }]} />
          {k.arsivde && <p className="tc-km1-panel-etki">Emir arşivde olduğu için rework verilemez.</p>}
          <GrupluSecim etiket="Ciddiyet" secili={ciddiyet} sec={ciddiyetYaz} gruplar={[{ anahtar: 'ciddiyet', baslik: 'Ciddiyet', secenekler: CIDDIYET_SECENEKLERI }]} />
          {ciddiyet !== null && <p className="tc-km1-panel-etki">{kurulAciklamasi(ciddiyet, kip, karar)}</p>}
          {rework && <OnerilenIsAlanlari secenekler={ayrinti.data?.reworkSecenekleri} deger={onerilen} yaz={onerilenYaz} />}
          <CokSatir etiket={sartli ? 'Şart' : rework ? 'Planlamaya not' : 'Gerekçe'} rows={2} maxLength={500} required={sartli} value={gerekce} onChange={(o) => { gerekceYaz(o.target.value); }} />
          {yaz.isError && <p className="tc-km-gkk-hata" role="alert">{hataIletisi(yaz.error, 'Karar yazılamadı; yeniden deneyin.')}</p>}
          <span><Dugme simge="file" disabled={yaz.isPending} onClick={forma.kapat}>Ölçüm, fotoğraf ve kök neden (isteğe bağlı)</Dugme></span>
        </div>
      </Pencere>
      {cikis.soru}
      {forma.soru}
    </>
  );
}
