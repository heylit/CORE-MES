import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useHesaptanSayfayaGit, type UstEylem, type UstEylemOzellikleri } from '../../ortak/rota/ust-eylemler.ts';
import { eskiAdres, izlemeYolu } from './kapanma-yorumu.ts';
import { useSaglikAyrintisi } from './saglik-sorgusu.ts';
import './sistem-durumu.css';

// Uyarılar arka planda oluşur (yedek, iş, disk); yönetici sayfa açmadan görsün diye çubuk kendisi yoklar.
const UYARI_YOKLAMA_MS = 60_000;

// Düğme Hesap menüsünde durduğundan uyarı kişi düğmesinin köşesinde işaretle duyurulur; sayılar Sistem Merkezi'ndedir.
function SistemIsareti() {
  const sayi = useSaglikAyrintisi(UYARI_YOKLAMA_MS)?.data?.uyarilar.length ?? 0;
  if (sayi === 0) return null;
  const ad = `Sistem Merkezi, ${String(sayi)} uyarı`;
  return <span className="tc-kabuk-kisi-isaret" role="img" aria-label={ad} title={ad} />;
}

function SistemDugmesi({ acmaIstegi = 0 }: UstEylemOzellikleri) {
  useHesaptanSayfayaGit('/sistem', acmaIstegi);
  const [parametreler] = useSearchParams();
  const git = useNavigate();
  // Gönderilmiş bildirimler ve yer imleri sistem durumunu her sayfada `?sistem=` ile açardı.
  const eski = eskiAdres(parametreler);
  const yeni = eski === null ? null : izlemeYolu(eski);
  useEffect(() => { if (yeni !== null) void git(yeni, { replace: true }); }, [yeni, git]);
  return null;
}

export const ustEylemler: readonly UstEylem[] = [{
  anahtar: 'sistem-merkezi', sira: 70, islem: 'sayfa.guvenlik', yer: 'hesap', hesapMaddesi: { baslik: 'Sistem Merkezi', simge: 'lock' },
  dugme: SistemDugmesi, isaret: SistemIsareti,
}];
