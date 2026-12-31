import { Belge, BelgeBasi, kutu } from '../Belge.tsx';
import { belgeleri } from '../Ekler.tsx';
import { trd } from '../bicim.ts';
import type { Vir } from '../tipler.ts';
import type { KmVerisi } from '../veri.ts';
import { doluOlcumler, enBuyukSapma, olcuMetni, sapma, sapmaMetni, sinirMetni, VIR_KARARLARI } from './vir-kurallari.ts';
import './vir.css';
import '../ncr/ncr.css';

// Müşteriye giden VIR (Vendor Information Request): yedi bölüm, müşteri kararı ve imza kutuları boş basılır (4024 M3: müşteri
// sisteme girmez, imzalı dönüş ek olarak yüklenir).
export function VirBelgesi({ veri, v }: { veri: Pick<KmVerisi, 'ayarlar' | 'tpl' | 'ncr' | 'capa' | 'belge'>; v: Partial<Vir> }) {
  const n = v.ncrRef ? veri.ncr.find((x) => x._id === v.ncrRef) : undefined;
  const dof = v.dofRef ? veri.capa.find((x) => x._id === v.dofRef) : undefined;
  const olcumler = doluOlcumler(v.olcumler);
  const ekler = v._id ? belgeleri(veri, 'vir', v._id) : [];
  const kokNeden = dof ? dof.kokNeden : v.kokNeden;
  const kalici = dof ? dof.aksiyon : v.kaliciOnlem;
  const termin = dof ? dof.termin : v.onlemTermini;
  return (
    <Belge>
      <BelgeBasi veri={veri} kod="KF-VIR" ad="Vendor Information Request (VIR) · müşteri onay talebi" />
      <table className="tc-km-vir-belge">
        <tbody>
          <tr><th colSpan={4}>1. Doküman ve parça kimliği</th></tr>
          <tr><th>VIR no</th><td>{v.no ?? ''}</td><th>Tarih</th><td>{trd(v.tarih)}</td></tr>
          <tr><th>İlişkili NCR</th><td>{n?.no ?? '—'}</td><th>Müşteri PO / proje</th><td>{[v.po, v.proje].filter(Boolean).join(' / ')}</td></tr>
          <tr><th>Parça no / rev</th><td>{v.parcaNo ?? ''}{v.rev ? ` rev ${v.rev}` : ''}</td><th>Parça adı</th><td>{v.parcaAdi ?? ''}</td></tr>
          <tr><th>Hazırlayan</th><td>{v.hazirlayan ?? ''}</td><th>İletişim</th><td>{v.iletisim ?? ''}</td></tr>
          <tr><th colSpan={4}>2. Etkilenen miktar ve izlenebilirlik</th></tr>
          <tr><th>Sipariş / etkilenen adet</th><td>{v.siparisAdet ?? '—'} / {v.etkilenen ?? '—'}</td><th>Lot / döküm (heat) no</th><td>{v.lot ?? ''}{v.heat ? ` / ${v.heat}` : ''}</td></tr>
          <tr><th>Seri numaraları</th><td colSpan={3}>{v.seriler ?? ''}</td></tr>
          <tr><th>Parça durumu</th><td colSpan={3}>{v.karantina ? 'Etkilenen parçalar karantinadadır; onay gelmeden işlem ve sevk yapılmaz.' : '—'}</td></tr>
          <tr><th colSpan={4}>3. Uygunsuzluk: olması gereken ve mevcut durum</th></tr>
          <tr><th>Referans</th><td>{v.referans ?? ''}</td><th>Tespit aşaması</th><td>{v.tespit ?? ''}</td></tr>
          <tr><th>Olması gereken</th><td>{v.nominal ?? ''}</td><th>Sınırlar</th><td>{sinirMetni(v)}</td></tr>
          {olcumler.map((s, i) => (
            <tr key={i}><th>{s.seri || `Ölçüm ${i + 1}`}</th><td>{olcuMetni(s.olcum)}</td><th>Sapma</th><td>{sapmaMetni(sapma(s.olcum, v.alt, v.ust), v.birim)}</td></tr>
          ))}
          <tr><th>En büyük sapma</th><td colSpan={3}><b>{sapmaMetni(enBuyukSapma(v), v.birim)}</b></td></tr>
          <tr><th colSpan={4}>4. Önerilen karar</th></tr>
          <tr><th>Talep</th><td colSpan={3}>{v.talep ?? ''}</td></tr>
          {v.talep === 'Tamir' && <tr><th>Tamir adımları</th><td colSpan={3} className="tc-km3-uzun">{v.tamirAdimlari ?? ''}</td></tr>}
          <tr><th>Teknik gerekçe</th><td colSpan={3} className="tc-km3-uzun">{v.gerekce ?? ''}</td></tr>
          <tr><th colSpan={4}>5. Kök neden ve düzeltici faaliyet</th></tr>
          <tr><th>Anlık önlem</th><td colSpan={3} className="tc-km3-uzun">{v.anlikOnlem ?? ''}</td></tr>
          <tr><th>Kök neden</th><td colSpan={3} className="tc-km3-uzun">{kokNeden ?? ''}</td></tr>
          <tr><th>Kalıcı önlem</th><td colSpan={3} className="tc-km3-uzun">{kalici ?? ''}{termin ? ` (termin ${trd(termin)})` : ''}{dof?.no ? ` · ${dof.no}` : ''}</td></tr>
          <tr><th colSpan={4}>6. Ekler</th></tr>
          <tr><td colSpan={4}>{ekler.length ? ekler.map((e) => e.ad ?? e.tur ?? '').join(' · ') : '—'}</td></tr>
          <tr><th colSpan={4}>7. Müşteri kararı ve onayı</th></tr>
          <tr><td colSpan={4}>{VIR_KARARLARI.map((k) => `${kutu(v.musteriKarari === k)} ${k}`).join('   ')}</td></tr>
          <tr><th>Özel şartlar</th><td colSpan={3}>{v.ozelSartlar ?? ''}</td></tr>
          <tr><th>Müşteri yetkilisi / unvan</th><td>{[v.musteriYetkili, v.musteriUnvan].filter(Boolean).join(' / ')}</td><th>Onay tarihi</th><td>{trd(v.musteriOnayTarihi)}</td></tr>
          <tr><th>Müşteri mühendislik imza</th><td /><th>Müşteri kalite imza</th><td /></tr>
        </tbody>
      </table>
    </Belge>
  );
}
