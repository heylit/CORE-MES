import type { IcDenetimCevabi } from '#paylasilan/sozlesme/ic-denetimler.ts';
import { maddeMetni } from '../sorular/kurallar.ts';
import { gunMetni, SEVIYELER, SONUCLAR, sonucBilgisi } from './kurallar.ts';

const seviye = (s: string | null): string => SEVIYELER.find((x) => x.deger === s)?.baslik ?? '';
const DOF_DURUMU = { acik: 'Açık', kapali: 'Kapalı', silinmis: 'Kaydı silinmiş' } as const;

// Biten denetimin raporu kâğıt düzenindedir: başlık satırları ikinci sayfada yinelenir, satır ortadan bölünmez.
export function Rapor({ d, firma }: { d: IcDenetimCevabi; firma: string }) {
  const bulgular = d.sorular.flatMap((s, i) => (s.cevap?.sonuc === 'uygun_degil' ? [{ s, c: s.cevap, no: i + 1 }] : []));
  return (
    <div className="tc-dhv-rapor" data-theme="light">
      <table className="tc-dhv-rapor-bas">
        <tbody>
          <tr><td>{firma}</td><td><b>İç denetim raporu</b></td><td>{`Rapor no: ${d.no}`}</td></tr>
        </tbody>
      </table>
      <table>
        <tbody>
          <tr><th scope="row">Denetlenen birim</th><td>{d.departman.ad}</td><th scope="row">Denetçi</th><td>{d.denetci.ad}</td></tr>
          <tr><th scope="row">Başlama</th><td>{d.baslama ? gunMetni(d.baslama) : ''}</td><th scope="row">Bitiş</th><td>{d.bitis ? gunMetni(d.bitis) : ''}</td></tr>
          <tr><th scope="row">Soru listesi</th><td>{d.liste.ad}</td><th scope="row">Sonuç</th><td>{SONUCLAR.map((x) => `${x.ad}: ${String(d.sorular.filter((s) => s.cevap?.sonuc === x.anahtar).length)}`).join(', ')}</td></tr>
        </tbody>
      </table>
      <h2>Bulgular</h2>
      {bulgular.length === 0 ? <p>Uygun olmayan bulgu yok.</p> : (
        <table aria-label="Bulgular">
          <thead><tr><th scope="col" className="tc-dhv-rapor-dar">Soru</th><th scope="col">Bulgu</th><th scope="col">Madde</th><th scope="col" className="tc-dhv-rapor-dar">Seviye</th><th scope="col">Sorumlu</th><th scope="col" className="tc-dhv-rapor-dar">Takip tarihi</th><th scope="col" className="tc-dhv-rapor-dar">DÖF</th></tr></thead>
          <tbody>
            {bulgular.map(({ s, c, no }) => (
              <tr key={s.id}>
                <td className="tc-dhv-rapor-dar">{no}</td><td>{c.gorulen}</td><td>{maddeMetni(s.maddeler)}</td><td className="tc-dhv-rapor-dar">{seviye(c.seviye)}</td><td>{c.sorumlu?.ad}</td>
                <td className="tc-dhv-rapor-dar">{c.takipTarihi ? gunMetni(c.takipTarihi) : ''}</td><td className="tc-dhv-rapor-dar">{c.dof ? [c.dof.no, DOF_DURUMU[c.dof.durum]].filter(Boolean).join(', ') : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h2>Sorular ve cevaplar</h2>
      <table aria-label="Sorular ve cevaplar">
        <thead><tr><th scope="col" className="tc-dhv-rapor-dar">No</th><th scope="col">Soru</th><th scope="col">Madde</th><th scope="col" className="tc-dhv-rapor-dar">Sonuç</th><th scope="col">Açıklama</th></tr></thead>
        <tbody>
          {d.sorular.map((s, i) => (
            <tr key={s.id}>
              <td className="tc-dhv-rapor-dar">{i + 1}</td><td>{s.metin}</td><td>{maddeMetni(s.maddeler)}</td><td className="tc-dhv-rapor-dar">{s.cevap ? sonucBilgisi(s.cevap.sonuc).ad : 'Cevap yok'}</td>
              <td>{s.cevap?.gorulen ?? s.cevap?.bakilmamaNedeni ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="tc-dhv-rapor-imza">
        <tbody>
          <tr><th scope="col">Denetçi</th><th scope="col">Denetlenen birim sorumlusu</th></tr>
          <tr><td>{d.denetci.ad}</td><td /></tr>
        </tbody>
      </table>
    </div>
  );
}
