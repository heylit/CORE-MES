import { useEffect, useState } from 'react';
import type { SiparisDuzenlemesiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { CokSatir, Dugme, Pencere, Rozet } from '../../../ortak/arayuz/index.ts';
import { backend } from '../merkez/store.ts';
import { toast } from '../merkez/ui.ts';

// 4658 D2: siparişi verilmiş teklifi düzenlemeye açar. Pencere önce sunucunun engelini ve uyarılarını okur; engel varsa düğme kapalıdır,
// uyarılar (Logo iptali, tedarikçiye giden e-posta) okunarak geçilir. Gerekçe zorunludur ve geçmişe yazılır.
export function SiparisDuzenlemePenceresi({ talepId, acik, kapat }: { talepId: string; acik: boolean; kapat: () => void }) {
  const [bakis, bakisYaz] = useState<SiparisDuzenlemesiCevabi | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  const [mesgul, mesgulYaz] = useState(false);
  useEffect(() => {
    if (!acik) return;
    let gecerli = true;
    bakisYaz(null);
    gerekceYaz('');
    void backend.siparisDuzenlemesi(talepId).then((c) => { if (gecerli) bakisYaz(c); });
    return () => { gecerli = false; };
  }, [acik, talepId]);
  const ac = () => {
    if (bakis === null || bakis.engel !== null || gerekce.trim() === '') return;
    mesgulYaz(true);
    void backend.duzenlemeyeAc(talepId, gerekce.trim()).then((c) => {
      mesgulYaz(false);
      if (c === null) return;
      kapat();
      toast('Sipariş iptal edildi; karar değerlendirmede. Yeniden onaya gönderin.');
    });
  };
  const hazir = bakis !== null && bakis.engel === null;
  return (
    <Pencere acik={acik} kapat={kapat} baslik="Siparişi düzenlemeye aç"
      alt={<>
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="tehlike" simge="edit" disabled={!hazir || gerekce.trim() === '' || mesgul} onClick={ac}>Düzenlemeye aç</Dugme>
      </>}>
      <p>Verilen sipariş iptal edilir ve geçmişte kalır. Karar değerlendirmeye döner; değiştirip yeniden onaya gönderin. Yeni sipariş yeni numarayla verilir.</p>
      {bakis === null && <p role="status">Sipariş denetleniyor…</p>}
      {bakis?.engel != null && <p className="sa-tt-uyari" role="alert"><Rozet ton="hata">Açılamaz</Rozet> {bakis.engel}</p>}
      {hazir && bakis.uyarilar.map((u) => <p key={u} className="sa-tt-uyari" role="note"><Rozet ton="uyari">Dikkat</Rozet> {u}</p>)}
      {hazir && <CokSatir etiket="Gerekçe" rows={3} maxLength={500} autoFocus value={gerekce} onChange={(e) => { gerekceYaz(e.target.value); }} />}
    </Pencere>
  );
}
