import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import type { SablonIcerigi } from '#paylasilan/sozlesme/formlar.ts';
import { GIZLILIK_ADI, tarihMetni } from './gorunum.ts';

// Ortak başlık (4016): her formda aynı. Kurum logosu Sistem Ayarları'ndan bir kez yüklenir; yoksa yer tutucu kutu çizilir.
// 4102: gizlilik derecesi (varsa) en üstte, bölüm (varsa) sayfanın üstünde; PDF başlığı aynı sırayla basılır.
export function FormBasligi({ ad, kod, revNo, revTarihi, sayfa = '1 / 1', gizlilik = null, bolum = null }: {
  ad: string; kod: string; revNo: string | null; revTarihi: string | null; sayfa?: string; gizlilik?: SablonIcerigi['gizlilik']; bolum?: string | null;
}) {
  const logo = useKurumLogosu();
  const resim = logo.data?.logo ?? null;
  return (
    <div className="tc-frm-bas" role="group" aria-label="Form başlığı">
      <div className="tc-frm-bas-logo">
        {resim === null ? <span className="tc-frm-bas-logo-bos">Logo</span> : <img src={resim} alt="Kurum logosu" />}
      </div>
      <div className="tc-frm-bas-ad">{ad}</div>
      <dl className="tc-frm-bas-kimlik">
        {gizlilik && <div><dt>Gizlilik</dt><dd>{GIZLILIK_ADI[gizlilik]}</dd></div>}
        <div><dt>Doküman no</dt><dd>{kod}</dd></div>
        <div><dt>Rev no</dt><dd>{revNo ?? '—'}</dd></div>
        <div><dt>Rev tarihi</dt><dd>{tarihMetni(revTarihi)}</dd></div>
        {bolum && <div><dt>Bölüm</dt><dd>{bolum}</dd></div>}
        <div><dt>Sayfa</dt><dd>{sayfa}</dd></div>
      </dl>
    </div>
  );
}
