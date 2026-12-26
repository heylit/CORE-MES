import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { yazilamayanAdedi } from '#paylasilan/sozlesme/uretim-kaynagi-sabitleri.ts';
import { Simge, useTelefon } from '../../ortak/arayuz/index.ts';
import type { SmartesAdimBilgisi, SmartesEmirBilgisi } from './SmartesRozeti.tsx';

// 4761: SmartES'ten okunup CORE'a yazılamayan sayımlar; emir listesinde sütun, emir sayfasında adımın altında aynı metin.
type Yazilamayan = NonNullable<SmartesAdimBilgisi['yazilamayan']>;
type TakiliAdim = SmartesAdimBilgisi & { yazilamayan: Yazilamayan };

const takiliAdimlar = (bilgi: SmartesEmirBilgisi | null): TakiliAdim[] =>
  (bilgi?.adimlar ?? []).filter((a): a is TakiliAdim => a.yazilamayan != null).sort((a, b) => a.opNo - b.opNo);
const tamSatir = (a: TakiliAdim) => `OP ${String(a.opNo)} · ${yazilamayanAdedi(a.yazilamayan)} · ${a.yazilamayan.nedenler.map((n) => n.metin).join(' ')}`;

export function yazilamayanCsv(bilgi: SmartesEmirBilgisi | null): string | null {
  const adimlar = takiliAdimlar(bilgi);
  return adimlar.length === 0 ? null : adimlar.map(tamSatir).join(' | ');
}

// Telefondaki kısa kayıtta (5238) uyarının özeti: ilk takılı adım, adedi ve kısa nedeni. Bütün adımlar, tam nedenleri ve bağlantısı
// "Ayrıntı"daki hücrededir.
export function yazilamayanOzeti(bilgi: SmartesEmirBilgisi | null): string[] {
  const [ilk, ...oteki] = takiliAdimlar(bilgi);
  return ilk === undefined ? [] : [
    `OP ${String(ilk.opNo)}`, yazilamayanAdedi(ilk.yazilamayan), ilk.yazilamayan.nedenler.map((n) => n.kisa).join(', '), ...(oteki.length === 0 ? [] : [`+${String(oteki.length)} adım`]),
  ];
}

function Hucre({ emirId, adimlar, sayfaGorur }: { emirId: number; adimlar: readonly TakiliAdim[]; sayfaGorur: boolean }) {
  // Dokunmatikte ipucu okunmaz: telefon kartında bütün adımlar tam nedeniyle yazılır.
  const telefon = useTelefon();
  const ilk = adimlar[0]!;
  const icerik = telefon ? adimlar.map((a) => <span key={a.isEmriId}>{tamSatir(a)}</span>) : (
    <>
      <span>OP {ilk.opNo} · {yazilamayanAdedi(ilk.yazilamayan)} · {ilk.yazilamayan.nedenler.map((n) => n.kisa).join(', ')}</span>
      {adimlar.length > 1 && <small>+{adimlar.length - 1} adım</small>}
    </>
  );
  const ipucu = adimlar.map(tamSatir).join('\n');
  return sayfaGorur
    ? <Link className="tc-yazilamayan" to={`/smartes/onay-bekleyenler?emir=${String(emirId)}`} title={ipucu}>{icerik}</Link>
    : <span className="tc-yazilamayan" title={ipucu}>{icerik}</span>;
}

// Boş emirde null döner: hiçbir emirde yoksa sütun çizilmez (bossaGizle hücrenin değerine bakar).
export function yazilamayanHucresi(o: { emirId: number; bilgi: SmartesEmirBilgisi | null; hata: boolean; sayfaGorur: boolean }): ReactNode {
  if (o.hata && o.bilgi === null) return <span className="tc-smartes-rozet-yok">Okunamadı</span>;
  const adimlar = takiliAdimlar(o.bilgi);
  return adimlar.length === 0 ? null : <Hucre emirId={o.emirId} adimlar={adimlar} sayfaGorur={o.sayfaGorur} />;
}

export function AdimYazilamayani({ yazilamayan }: { yazilamayan: Yazilamayan }) {
  return (
    <div className="tc-yazilamayan-adim" role="note">
      <b><Simge ad="alert" boyut="k" />Yazılamayan sayım: {yazilamayanAdedi(yazilamayan)}</b>
      {yazilamayan.nedenler.map((n) => <span key={n.kisa}>{n.metin}</span>)}
    </div>
  );
}
