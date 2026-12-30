import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  SmartesKapatmaCevabi, SmartesKapatmaDurumu, SmartesKapatmaIslemi, SmartesKapatmaOnizlemesi, SmartesPasifGovdesi, SmartesSilGovdesi,
} from '#paylasilan/sozlesme/smartes-kapatma.ts';
import { Bant, CokSatir, Dugme, DurumKutusu, IsaretKutusu, Pencere, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';

// 5099: yanlış gönderilen işi SmartES'te pasife alma ve silme. İstek birkaç saniyede koşar: pencere sonucu bekler ve olmadıysa nedenini yazar.
type Adim = SmartesKapatmaOnizlemesi['adimlar'][number];
const GEREKCE_ASGARI = 3;
const GEREKCE_AZAMI = 500;
const YOKLAMA_MS = 2_000;
const YOK = '—';
const adimAdi = (a: { opNo: number; ad: string }): string => `OP ${String(a.opNo)} ${a.ad}`;

const METIN = {
  pasif: {
    baslik: 'SmartES\'te pasife al', bant: 'İş SmartES\'te tezgâh listesinden kalkar; kaydı ve sayımları silinmez. Yeniden göndererek açabilirsiniz.', dugme: 'Pasife al', simge: 'pause', tur: 'birincil',
    oldu: 'SmartES\'te pasife alındı', suruyor: 'SmartES\'te pasife alınıyor.', olmadi: 'Pasife alınamadı',
  },
  sil: {
    baslik: 'SmartES\'ten sil', bant: 'İş SmartES\'ten silinir ve geri alınamaz. CORE\'daki emir olduğu gibi kalır; yeniden gönderirseniz SmartES\'te yeni iş açılır.', dugme: 'SmartES\'ten sil', simge: 'trash', tur: 'tehlike',
    oldu: 'SmartES\'ten silindi', suruyor: 'SmartES\'ten siliniyor. Önce çalışma kayıtları okunur; bir dakikayı bulabilir.', olmadi: 'Silinemedi',
  },
} as const;
const engeli = (islem: SmartesKapatmaIslemi, a: Adim): string | null => (islem === 'sil' ? a.silmeEngeli : a.pasifEngeli);
const OLMAZ = { pasif: 'Pasife alınamaz', sil: 'Silinemez' } as const;

const sutunlar = (islem: SmartesKapatmaIslemi, secilen: ReadonlySet<number>, cevir: (a: Adim) => void, kilitli: boolean, olmayan: ReadonlyMap<number, string>): readonly Sutun<Adim>[] => [
  { anahtar: 'adim', baslik: 'Adım', sabit: 'sol', hucre: (a) => (engeli(islem, a) === null
    ? <IsaretKutusu etiket={adimAdi(a)} checked={secilen.has(a.isEmriId)} disabled={kilitli} onChange={() => { cevir(a); }} /> : <span className="tc-smartes-not">{adimAdi(a)}</span>) },
  { anahtar: 'no', baslik: 'SmartES no', mono: true, kirilmaz: true, hucre: (a) => a.smartesNo },
  { anahtar: 'uretilen', baslik: 'SmartES üretimi', hizala: 'sag', mono: true, kirilmaz: true, hucre: (a) => (a.uretilen === null ? YOK : a.uretilen === 0 ? 'Kayıt yok' : a.uretilen.toLocaleString('tr-TR')) },
  { anahtar: 'durum', baslik: 'Durum', kartTamSatir: true, hucre: (a) => {
    const e = engeli(islem, a);
    const son = olmayan.get(a.isEmriId);
    return [e === null && son !== undefined ? `${METIN[islem].olmadi}: ${son}` : e === null ? (islem === 'sil' ? 'Silinebilir' : 'Açık') : `${OLMAZ[islem]}: ${e}`, a.calisiyor ? 'Tezgâhta çalışılıyor' : null, a.kopuk ? 'Bağı koparılmış' : null].filter((x) => x !== null).join('. ');
  } },
];

// `opNo` verilirse yalnız o adım.
export function KapatmaPenceresi({ islem, emirId, opNo, kapat }: { islem: SmartesKapatmaIslemi; emirId: number; opNo: number | undefined; kapat: () => void }) {
  const m = METIN[islem];
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const [cevrilen, cevrilenYaz] = useState<ReadonlySet<number>>(new Set());
  const [gerekce, gerekceYaz] = useState('');
  const [gerekceHatasi, gerekceHatasiYaz] = useState<string | undefined>(undefined);
  // İstenen ve sonucu beklenen adımlar.
  const [izlenen, izlenenYaz] = useState<ReadonlySet<number>>(new Set());
  const [olmayan, olmayanYaz] = useState<SmartesKapatmaDurumu['adimlar']>([]);
  const onizleme = useQuery({
    queryKey: ['smartes-kapatma', emirId], queryFn: () => api.get<SmartesKapatmaOnizlemesi>(`/smartes/kapatma/${String(emirId)}`), staleTime: 0, gcTime: 0, refetchOnWindowFocus: false, retry: false,
  });
  const durumOku = () => api.get<SmartesKapatmaDurumu>(`/smartes/kapatma-durumu/${String(emirId)}`);
  const durum = useQuery({ queryKey: ['smartes-kapatma-durumu', emirId], queryFn: durumOku, enabled: izlenen.size > 0, refetchInterval: YOKLAMA_MS, staleTime: 0, gcTime: 0 });
  const adimlar = (onizleme.data?.adimlar ?? []).filter((a) => opNo === undefined || a.opNo === opNo);
  const uygun = adimlar.filter((a) => engeli(islem, a) === null);
  // Telefonda seçilebilen adım listenin altında kalmasın.
  const sirali = [...uygun, ...adimlar.filter((a) => engeli(islem, a) !== null)];
  // Tek seçenek varsa kişi onu istiyordur.
  const secilen = new Set(uygun.filter((a) => (uygun.length === 1) !== cevrilen.has(a.isEmriId)).map((a) => a.isEmriId));
  const komut = useKorumaliKomut<SmartesPasifGovdesi | SmartesSilGovdesi, SmartesKapatmaCevabi>({
    gonder: (g, d) => api.post<SmartesKapatmaCevabi>(islem === 'sil' ? '/smartes/sil' : '/smartes/pasife-al', g, d),
    onSuccess: (_c, g) => { olmayanYaz([]); izlenenYaz(new Set(g.adimlar.map((a) => a.isEmriId))); },
    onError: (h) => { bildir('hata', hataIletisi(h, `${m.olmadi}.`)); void onizleme.refetch(); },
    onSettled: () => { void istemci.invalidateQueries({ queryKey: ['smartes'] }); },
  });
  const sonuclar = izlenen.size === 0 ? [] : (durum.data?.adimlar ?? []).filter((a) => izlenen.has(a.isEmriId));
  const bitti = izlenen.size > 0 && sonuclar.length === izlenen.size && sonuclar.every((a) => a.durum !== 'bekliyor');
  useEffect(() => {
    if (!bitti) return;
    const kalan = sonuclar.filter((a) => a.durum !== 'tamam');
    void istemci.invalidateQueries({ queryKey: ['smartes'] });
    void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    const olan = sonuclar.length - kalan.length;
    if (olan > 0) bildir('tamam', `${String(olan)} adım ${m.oldu}.`);
    izlenenYaz(new Set());
    istemci.removeQueries({ queryKey: ['smartes-kapatma-durumu', emirId] });
    if (kalan.length === 0) { kapat(); return; }
    olmayanYaz(kalan);
    cevrilenYaz(new Set());
    void onizleme.refetch();
    // Yalnız işin bitişinde bir kez koşar.
  }, [bitti]);
  const gerekceAlani = useRef<HTMLDivElement>(null);
  const suruyor = komut.isPending || izlenen.size > 0;
  const uygula = () => {
    const istenen = uygun.filter((a) => secilen.has(a.isEmriId)).map((a) => ({ isEmriId: a.isEmriId, no: a.smartesNo }));
    if (islem === 'pasif') { komut.mutate({ adimlar: istenen }); return; }
    if (gerekce.trim().length < GEREKCE_ASGARI) { gerekceHatasiYaz('Gerekçe yazın.'); gerekceAlani.current?.querySelector('textarea')?.focus(); return; }
    komut.mutate({ adimlar: istenen, gerekce: gerekce.trim() });
  };
  const calisan = uygun.filter((a) => secilen.has(a.isEmriId) && a.calisiyor);
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={`${onizleme.data?.emirNo ?? 'Emir'}: ${m.baslik}`} alt={(
      <>
        <Dugme onClick={kapat} data-ilk-odak>{suruyor ? 'Kapat' : 'Vazgeç'}</Dugme>
        <Dugme tur={m.tur} simge={m.simge} yukleniyor={suruyor} disabled={secilen.size === 0} onClick={uygula}>{secilen.size === 0 ? 'Adım seçin' : `${m.dugme} (${String(secilen.size)} adım)`}</Dugme>
      </>
    )}>
      {onizleme.isPending ? <DurumKutusu durum="yukleniyor" />
        : onizleme.isError || onizleme.data.okunamadi !== null
          ? <DurumKutusu durum="hata" mesaj={onizleme.isError ? hataIletisi(onizleme.error, 'SmartES kayıtları okunamadı.') : onizleme.data.okunamadi ?? ''} yenile={() => { void onizleme.refetch(); }} />
          : (
            <div className="tc-smartes-ic">
              <Bant ton={islem === 'sil' ? 'uyari' : 'bilgi'} rol="note">{m.bant}</Bant>
              <Tablo etiket="SmartES'teki adımlar" sutunlar={sutunlar(islem, secilen, (a) => { cevrilenYaz((s) => { const y = new Set(s); if (!y.delete(a.isEmriId)) y.add(a.isEmriId); return y; }); }, suruyor, new Map(olmayan.map((a) => [a.isEmriId, a.ileti ?? YOK])))}
                satirlar={sirali} satirAnahtari={(a) => a.isEmriId} bosMesaj="SmartES'te iş yok." />
              {calisan.length > 0 && <Bant ton="uyari" rol="status">{calisan.map(adimAdi).join(', ')}: SmartES'te şu an tezgâhta çalışılıyor. Pasife alınca operatör işi listesinde göremez.</Bant>}
              {olmayan.length > 0 && <Bant ton="hata" rol="alert">{m.olmadi}. {olmayan.map((a) => `OP ${String(a.opNo)}: ${a.ileti ?? YOK}`).join('. ')}.</Bant>}
              {suruyor && <Bant ton="bilgi" rol="status">{m.suruyor} Pencereyi kapatabilirsiniz; olmazsa nedeni yalnız burada yazar.</Bant>}
              {islem === 'sil' && (
                <div className="tc-smartes-ic" ref={gerekceAlani}>
                  <p className="tc-smartes-not">Üretimi olan açık adımı silmek yerine pasife alın.</p>
                  <CokSatir etiket="Gerekçe" required maxLength={GEREKCE_AZAMI} value={gerekce} hata={gerekceHatasi} disabled={suruyor} onChange={(o) => { gerekceYaz(o.target.value); gerekceHatasiYaz(undefined); }} />
                </div>
              )}
            </div>
          )}
    </Pencere>
  );
}
