import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { KmHataliIncelemeCevabi, KmHataliKararCevabi, KmHataliKararGovdesi, KmHataliSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { BilgiListesi, CokSatir, DurumKutusu, Dugme, GrupluSecim, Pencere } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { TELAFI_YETKISI, telafiAdresi } from '../../../uretim-emirleri/disari.ts';
import { zamanKisa } from '../bicim.ts';
import { SonIs, useAcilisKilidi, useKapatmaSorusu, useTekYazim, type PanelAkisi } from '../is-akisi.tsx';
import { yeniKimlik } from '../veri.ts';
import {
  CIDDIYETLER, HATALI_KARARLI_ANAHTARI, HATALI_KOKU, KARAR_ADI, KARAR_SONUCU, KOK_NEDEN_ADI, eksikBirakir, hataliKayitAnahtari, kararEtkisi, kararSecenekleri, makineMetni,
  type Ciddiyet, type HataliKarari as Karar,
} from './ortak.ts';

const CIDDIYET_SECENEKLERI = [...CIDDIYETLER].reverse().map((x) => ({ deger: x, baslik: x }));

// 4877: hatalı parçanın kararı iş listesinden, sayfa değişmeden verilir. Karar ve ciddiyet seçimsiz açılır (2754 a/a); etkisi düğmenin
// yanında yazdığından ayrı onay sorulmaz. Ölçüm, kanıt ve kök neden isteğe bağlıdır ve inceleme formundadır.
export function HataliKarari({ kayit: satir, inceleme, kapat, bitti }: PanelAkisi & { kayit: KmHataliSatiri; inceleme: () => void }) {
  const istemci = useQueryClient();
  const gezin = useNavigate();
  const kilitli = useAcilisKilidi();
  const tek = useTekYazim();
  const telafiAcar = ((useOturum().data?.islemler ?? []) as readonly string[]).includes(TELAFI_YETKISI);
  const [karar, kararYaz] = useState<Karar | null>(null);
  const [ciddiyet, ciddiyetYaz] = useState<Ciddiyet | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  const ayrinti = useQuery({ queryKey: hataliKayitAnahtari(satir.id), queryFn: () => api.get<KmHataliIncelemeCevabi>(`/kalite-merkezi/hatali/${String(satir.id)}`) });
  const k = ayrinti.data?.kayit ?? satir;
  const yaz = useMutation({
    mutationFn: (g: KmHataliKararGovdesi) => tekrarKorumaliGonder((d) => api.post<KmHataliKararCevabi>(
      `/kalite-merkezi/hatali/${String(k.id)}/karar`, g, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )),
    onSuccess: async (c, g) => {
      void istemci.invalidateQueries({ queryKey: hataliKayitAnahtari(k.id), refetchType: 'none' });
      void istemci.invalidateQueries({ queryKey: HATALI_KARARLI_ANAHTARI });
      await bitti({
        ileti: `${k.uretimEmri.emirNo}: ${String(k.adet)} adet ${KARAR_SONUCU[g.karar]}, ${c.ncrNo} açıldı${c.uyari ? `. ${c.uyari}` : ''}`,
        ...(eksikBirakir(g.karar) && telafiAcar ? { ek: <Dugme simge="plus" onClick={() => { void gezin(telafiAdresi(k.uretimEmri.id)); }}>Telafi emri aç</Dugme> } : {}),
      });
    },
    onSettled: tek.birak,
    onError: () => { void istemci.invalidateQueries({ queryKey: HATALI_KOKU }); },
  });
  const yazildi = gerekce.trim() !== '' && k.karar === null;
  const cikis = useKapatmaSorusu(yazildi, kapat);
  const forma = useKapatmaSorusu(yazildi, inceleme);
  const baslik = `Hatalı parça · ${k.uretimEmri.emirNo} · Op ${String(k.isEmri.opNo)}`;
  // Kararı bu arada başkası verdiyse yazılacak karar kalmaz.
  if (k.karar !== null) {
    return (
      <Pencere acik tur="yan" baslik={baslik} kapat={kapat} alt={<Dugme tur="birincil" onClick={() => { void bitti({ ileti: `${k.uretimEmri.emirNo}: kararı başkası verdi` }); }}>Sıradaki iş</Dugme>}>
        <div className="tc-km1-panel"><DurumKutusu durum="bos" mesaj={`Bu iş bitti: ${KARAR_ADI[k.karar]}, ${k.kararKisi?.ad ?? 'başka biri'}, ${zamanKisa(k.kararZamani)}`} /></div>
      </Pencere>
    );
  }
  const sartli = karar === 'sartli_kabul';
  const eksik = karar === null ? 'Karar seçin.' : ciddiyet === null ? 'Ciddiyet seçin.' : sartli && gerekce.trim() === '' ? 'Şartı yazın.' : null;
  const gonder = () => {
    if (eksik !== null || karar === null || ciddiyet === null || kilitli || !tek.al()) return;
    yaz.mutate({ karar, ciddiyet, not: gerekce.trim() || null, ncrKimlik: yeniKimlik('ncr') });
  };
  const son = ayrinti.data?.incelemeler.at(-1);
  const benzer = ayrinti.data?.benzer.parcaOperasyon;
  return (
    <>
      <Pencere
        acik tur="yan" baslik={baslik} kapat={() => { if (!yaz.isPending) cikis.kapat(); }}
        alt={(
          <>
            <p className="tc-km1-panel-alt-metin" role="status">{eksik ?? `${kararEtkisi(karar!, k.adet)} Karar geri alınamaz; uygunsuzluk kaydı açılır.`}</p>
            <Dugme tur={karar !== null && eksikBirakir(karar) ? 'tehlike' : 'birincil'} disabled={eksik !== null || kilitli} yukleniyor={yaz.isPending} onClick={gonder}>
              {karar === null ? 'Kararı yaz' : `${KARAR_ADI[karar]}: ${String(k.adet)} adet`}
            </Dugme>
          </>
        )}
      >
        <div className="tc-km1-panel">
          <SonIs />
          <BilgiListesi satirlar={[
            ['Parça', `${k.uretimEmri.parcaNo} ${k.uretimEmri.parcaAd}`.trim()],
            ['Hatalı', <b key="h">{k.adet} adet, {k.hurdaNedeni.ad}</b>],
            ['Çıktığı yer', [`Op ${String(k.isEmri.opNo)} ${k.isEmri.ad}`, k.makine && makineMetni(k)].filter(Boolean).join(', ')],
            ['Ayıran', [k.kisi.ad, zamanKisa(k.zaman)].filter(Boolean).join(', ')],
            ...(k.lot?.karantina ? [['Lot', k.lot.karantina] as const] : []),
            ...(k.aciklama ? [['Operatörün notu', k.aciklama] as const] : []),
            ...(benzer && benzer.kayit > 0 ? [['Son 90 günde', `Bu parçanın bu operasyonunda ${String(benzer.kayit)} kayıt, ${String(benzer.adet)} adet hatalı`] as const] : []),
            ...(son ? [['İnceleme', [son.kokNeden && KOK_NEDEN_ADI[son.kokNeden], son.bulgu].filter(Boolean).join(': ') || 'Kaydedildi'] as const] : []),
          ]} />
          <GrupluSecim etiket="Karar" secili={karar} sec={kararYaz} gruplar={[{ anahtar: 'karar', baslik: 'Karar', secenekler: kararSecenekleri(k.arsivde) }]} />
          {k.arsivde && <p className="tc-km1-panel-etki">Emir arşivde olduğu için rework verilemez.</p>}
          <GrupluSecim etiket="Ciddiyet" secili={ciddiyet} sec={ciddiyetYaz} gruplar={[{ anahtar: 'ciddiyet', baslik: 'Ciddiyet', secenekler: CIDDIYET_SECENEKLERI }]} />
          <CokSatir etiket={sartli ? 'Şart' : 'Gerekçe'} rows={2} maxLength={500} required={sartli} value={gerekce} onChange={(o) => { gerekceYaz(o.target.value); }} />
          {yaz.isError && <p className="tc-km-gkk-hata" role="alert">{hataIletisi(yaz.error, 'Karar yazılamadı; yeniden deneyin.')}</p>}
          <span><Dugme simge="file" disabled={yaz.isPending} onClick={forma.kapat}>Ölçüm, fotoğraf ve kök neden (isteğe bağlı)</Dugme></span>
        </div>
      </Pencere>
      {cikis.soru}
      {forma.soru}
    </>
  );
}
