import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { FirmaCrmDurumu, FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { LogoCariHazirlikCevabi } from '#paylasilan/sozlesme/logo.ts';
import { AyrintiliRozet, IsaretKutusu, LogoRozeti, Rozet } from '../../ortak/arayuz/index.ts';
import type { LogoRozetBilgisi } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';

// 4764: Logo teklifi CRM satış müşterisi ister; CRM'i olmayan müşteri aranırken ve seçilince görünsün. Hiçbiri kaydı engellemez.
type CrmBilgisi = NonNullable<FirmaSecimCevabi['crm']>;
const DURUM: Readonly<Record<FirmaCrmDurumu, { metin: string; ton: 'bilgi' | 'uyari' | 'pasif' }>> = {
  var: { metin: 'CRM var', ton: 'bilgi' },
  yok: { metin: 'CRM yok', ton: 'uyari' },
  'cari-yok': { metin: 'Logo cari yok', ton: 'uyari' },
  bilinmiyor: { metin: 'CRM bilinmiyor', ton: 'pasif' },
};

export function CrmRozeti({ durum, bilgi }: { durum: FirmaCrmDurumu; bilgi: CrmBilgisi | undefined }) {
  const ipucu = bilgi?.neden ?? (bilgi?.sonOkuma == null ? undefined : `Logo'dan son okuma: ${zamanMetni(bilgi.sonOkuma)}`);
  return <span title={ipucu}><Rozet ton={DURUM[durum].ton} gorunum="cizgi">{DURUM[durum].metin}</Rozet></span>;
}

// Süzgeç her açılışta kapalıdır. Durumlar okunamıyorsa açılamaz; açıkken okunamaz olduysa kapatılabilsin diye kilitlenmez.
export function CrmSuzgeci({ acik, degistir, bilgi, bilinmeyen }: { acik: boolean; degistir: (acik: boolean) => void; bilgi: CrmBilgisi | undefined; bilinmeyen: number }) {
  const neden = bilgi?.neden ?? null;
  return (
    <div className="tc-sp-crm-suzgec">
      <IsaretKutusu etiket="Yalnız CRM'i olanlar" checked={acik} disabled={neden !== null && !acik} onChange={(o) => { degistir(o.target.checked); }} />
      {neden !== null ? <span className="tc-sp-crm-not">{neden}</span>
        : acik && bilinmeyen > 0 && <span className="tc-sp-crm-not" role="status">{`${String(bilinmeyen)} firmanın durumu bilinmiyor`}</span>}
    </div>
  );
}

// Aynı firma ve sipariş için başlıktaki rozet, form uyarısı ve sipariş bandı tek isteği paylaşır.
export function useCariHazirligi(firmaId: number, siparisId?: number, acik = true) {
  return useQuery({
    queryKey: ['logo', 'cari-hazirligi', firmaId, siparisId ?? null],
    queryFn: () => api.get<LogoCariHazirlikCevabi>(`/logo/cari-hazirligi${sorguMetni({ firma: firmaId, siparis: siparisId })}`),
    enabled: acik && Number.isSafeInteger(firmaId) && firmaId > 0,
    staleTime: 0,
    gcTime: 0,
  });
}

// Seçilen müşteri Logo'dan taze okunur; form beklemez. Okuma sunucuda saklandığı için arama listesindeki durum da yenilenir.
export function MusteriCrmUyarisi({ firmaId, belge }: { firmaId: number; belge: 'teklif' | 'rfq' }) {
  const istemci = useQueryClient();
  const { data } = useCariHazirligi(firmaId);
  const okundu = data !== undefined && (data.durum === 'var' || data.durum === 'yok');
  useEffect(() => {
    if (okundu) void istemci.invalidateQueries({ queryKey: anahtarlar.firmaSecimiHepsi });
  }, [okundu, istemci]);
  const neden = data === undefined || !data.teklifGider ? null : data.durum === 'yok' ? 'önce Logo\'da CRM kaydına bağlayın.'
    : data.durum === 'cari-yok' ? 'firma kartında Logo cari kodu yok; önce firmayı Logo\'ya bağlayın.'
      : data.engel;
  // Dar ekranda yapışkan alt şerit uyarıyı örtebilir. Yalnız kişi hâlâ müşteri kutusundayken kayar: geç gelen cevap başka alanda yazanı oynatmaz.
  const oge = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (neden !== null && oge.current?.previousElementSibling?.contains(document.activeElement) === true) oge.current.scrollIntoView?.({ block: 'nearest' });
  }, [neden]);
  if (data === undefined || neden === null) return null;
  const ne = belge === 'teklif' ? 'Bu teklif Logo\'ya gitmez' : 'Bu RFQ\'dan verilecek teklif Logo\'ya gitmez';
  return <p ref={oge} className="tc-sp-bildirim tc-sp-bildirim-uyari tc-sp-crm-uyari" role="status">{data.durum === 'var' ? `${ne}. ${neden}` : `${ne}, ${neden}`}</p>;
}

// Tekliften açılan siparişte teklif Logo'ya gitmeyi beklerken CRM yoksa sipariş de beklemede kalır; teklifsiz siparişi CRM durdurmaz.
interface SiparisLogo { firmaId: number; siparisId: number; logoda: boolean | null }
function useSiparisCrmEngeli({ firmaId, siparisId, logoda }: SiparisLogo): string | null {
  const { data } = useCariHazirligi(firmaId, siparisId, logoda === false);
  if (logoda !== false || data?.teklifGider !== true) return null;
  if (data.durum === 'yok') return 'Müşterinin CRM kaydı yok; teklif Logo\'ya gitmediği için bu sipariş de gitmez.';
  return data.engel === null ? null : `${data.engel} Teklif Logo'ya gitmediği için bu sipariş de gitmez.`;
}

export function SiparisCrmUyarisi(o: SiparisLogo) {
  const engel = useSiparisCrmEngeli(o);
  return engel === null ? null : <p className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status">{engel}</p>;
}

// Sıra kaydı "Sırada" kalır ama CRM bağı gelmeden gitmez; "Kart bekliyor" ve "Proje bekliyor" gibi neyi beklediği yazar.
export function SiparisLogoRozeti({ bilgi, hata, ...o }: SiparisLogo & { bilgi: LogoRozetBilgisi | null; hata: boolean }) {
  const engel = useSiparisCrmEngeli(o);
  if (hata || engel === null || bilgi?.durum !== 'sirada') return <LogoRozeti bilgi={bilgi} hata={hata} baslik />;
  return <AyrintiliRozet ton="uyari" metin="Logo: CRM bekliyor" baslik="Logo durumu" ayrinti={engel} />;
}
