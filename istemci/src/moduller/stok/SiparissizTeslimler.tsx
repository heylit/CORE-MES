// Alım kaleminden siparişsiz alınmış teslimler (5588): aynı mal siparişin satırından da alınmış olabilir ya da sipariş onu hâlâ bekliyor. Yalnız
// kayıt varsa görünür; düzeltme düğmesi bilerek yoktur, mal sayılmadan hangi belgenin fazla olduğu bilinmez.
import { Link } from 'react-router-dom';
import type { SiparissizTeslim } from '#paylasilan/sozlesme/stok.ts';
import { Kart, Rozet, type Sutun } from '../../ortak/arayuz/index.ts';
import { birimliMiktar, zamanMetni } from './gorunum.ts';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import './stok.css';

const DURUM = { cift: 'İki kez girmiş olabilir, sayın', bagsiz: 'Siparişe bağlanmamış' } as const;
const YAPILACAK = {
  cift: 'Önce sayın. Elde yalnız siparişten gelen kadar varsa siparişsiz belgeyi iptal edin; ikisinin toplamı varsa iptal edip sipariş satırından yeniden alın.',
  bagsiz: 'Belgeyi iptal edip sipariş satırından yeniden alın. İptal etmeden sipariş satırından alınırsa stok iki kat olur.',
} as const;

export function SiparissizTeslimler({ teslimler }: { teslimler: SiparissizTeslim[] }) {
  if (teslimler.length === 0) return null;
  const malzeme = (t: SiparissizTeslim): string => t.malzemeAd ?? `Kart ${String(t.malzemeId)}`;
  const sutunlar: Sutun<SiparissizTeslim>[] = [
    {
      anahtar: 'belge', baslik: 'Siparişsiz belge', sabit: 'sol', kartta: true, csv: (t) => `${t.malKabulNo} ${zamanMetni(t.zaman)}`,
      hucre: (t) => <div><Link to={`/stok/mal-kabul/${String(t.malKabulId)}`}>{t.malKabulNo}</Link><small className="tc-stok-karsi-alt">{zamanMetni(t.zaman)}</small></div>,
    },
    { anahtar: 'durum', baslik: 'Durum', kartta: true, csv: (t) => DURUM[t.tur], hucre: (t) => <Rozet ton={t.tur === 'cift' ? 'hata' : 'uyari'}>{DURUM[t.tur]}</Rozet> },
    { anahtar: 'miktar', baslik: 'Siparişsiz alınan', hizala: 'sag', kartta: true, siraDegeri: (t) => Number(t.miktar), csv: (t) => t.miktar, hucre: (t) => <strong>{birimliMiktar(t.miktar, t.birim)}</strong> },
    { anahtar: 'siparisten', baslik: 'Siparişten alınan', hizala: 'sag', kartta: true, siraDegeri: (t) => Number(t.siparistenGelen), csv: (t) => t.siparistenGelen, hucre: (t) => birimliMiktar(t.siparistenGelen, t.birim) },
    {
      anahtar: 'siparis', baslik: 'Sipariş ve belgesi', kartta: true, csv: (t) => [t.siparisNo, ...t.siparisKabulleri.map((k) => `${k.no} ${zamanMetni(k.zaman)}`)].join(' '),
      hucre: (t) => <div>{t.siparisNo}{t.siparisKabulleri.map((k) => <small key={k.id} className="tc-stok-karsi-alt"><Link to={`/stok/mal-kabul/${String(k.id)}`}>{k.no}</Link> · {zamanMetni(k.zaman)}</small>)}</div>,
    },
    {
      anahtar: 'malzeme', baslik: 'Malzeme', kes: true, kartta: true, csv: (t) => [t.malzemeKod, malzeme(t)].filter(Boolean).join(' '),
      hucre: (t) => <div><Link to={`/stok/malzemeler/${String(t.malzemeId)}`}>{malzeme(t)}</Link>{t.malzemeKod !== null && <small className="tc-stok-karsi-alt">{t.malzemeKod}</small>}</div>,
    },
  ];
  return (
    <Kart baslik={`Siparişsiz alınmış teslimler · ${String(teslimler.length)} kayıt`}>
      {(['cift', 'bagsiz'] as const).filter((tur) => teslimler.some((t) => t.tur === tur)).map((tur) => <p key={tur} className="tc-stok-not tc-stok-karsi-aciklama"><strong>{DURUM[tur]}:</strong> {YAPILACAK[tur]}</p>)}
      <p className="tc-stok-not tc-stok-karsi-aciklama">Mal kullanıldıysa iptal, bakiye eksiye düşeceği için onay ister; onaydan önce sayın.</p>
      <StokIzgarasi anahtar="stok:siparissiz-teslimler" etiket="Siparişsiz alınmış teslimler" sutunlar={sutunlar} satirlar={teslimler} kip="kayit" satirAnahtari={(t) => String(t.satirId)} bosMesaj="Kayıt yok." />
    </Kart>
  );
}
