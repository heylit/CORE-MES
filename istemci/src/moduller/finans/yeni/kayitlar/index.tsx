import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Dugme, DurumKutusu, Girdi, Kart, KAYIT_IZI_BASLIGI, KayitIziHucresi, Rozet } from '../../../../ortak/arayuz/index.ts';
import '../../../../ortak/arayuz/tablo.css';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { kisaTarih, tl, YOK } from '../bicim.ts';
import type { Islem } from '../motor.ts';
import { yeniYol, type EkranOzellikleri } from '../sekmeler.ts';
import { useIptalKayitlari } from '../veri.ts';
import { KayitPenceresi } from './BelgeDuzelt.tsx';
import { IptalEdilenler } from './IptalEdilenler.tsx';
import {
  aylaraBol, CSV_BASLIKLARI, faturaNosu, kayitIzi, ILK_SINIR, IPTAL_CSV_BASLIKLARI, iptalCsvSatirlari, iptalSatirlari, isaretliTutar, kategoriEtiketi, KAYIT_SUZGECLERI, kayitCsvSatirlari, kayitDurumu, kayitlariSuz, SINIR_ADIMI,
  suzgecSayilari, type KayitSuzgeci,
} from './kurallar.ts';
import './kayitlar.css';

// Kayıtlar (prototipte VIEWS.kayit): girilen bütün satış, alış, tahsilat ve ödemeler; tek tabloda ay başlığı satırlarıyla, en yeni üstte.
// Satıra tıklanınca düzeltme penceresi, cari adına tıklanınca firma kartı açılır.
export function Kayitlar({ finans, yetki }: EkranOzellikleri) {
  const [suzgec, suzgecYaz] = useState<KayitSuzgeci>('tum');
  const [iptaller, iptallerYaz] = useState(false);
  const [arama, aramaYaz] = useAdresAramasi();
  const [sinir, sinirYaz] = useState(ILK_SINIR);
  const [secili, seciliYaz] = useState<string | null>(null);
  const iptal = useIptalKayitlari(finans !== null && finans !== undefined);

  const tx = finans?.motor.durum.tx ?? [];
  const bugun = finans?.motor.bugun ?? '';
  const sayilar = useMemo(() => suzgecSayilari(tx, bugun), [tx, bugun]);
  const V = finans?.V;
  const no = useMemo(() => (V ? faturaNosu(V) : () => null), [V]);
  const satirlar = useMemo(() => kayitlariSuz(tx, suzgec, arama, bugun, no), [tx, suzgec, arama, bugun, no]);
  if (!finans) return <DurumKutusu durum="bos" mesaj="Kayıtlar için finans okuma yetkisi gerekir." />;

  const iptalListesi = iptal.data ? iptalSatirlari(finans.V, iptal.data, arama) : [];
  const iptalSayisi = iptal.data ? iptal.data.belgeler.length + iptal.data.odemeler.length : null;
  const gorunen = satirlar.slice(0, sinir), kalan = (iptaller ? iptalListesi : satirlar).length - sinir;
  const firmaYolu = (t: Islem): string | null => {
    const id = finans.V.etiketten.get(t.party);
    return id === undefined ? null : `${yeniYol('firmalar')}?firma=${id}`;
  };
  const sec = (t: Islem) => seciliYaz(t.id);

  return (
    <div className="tc-fk">
      <div className="tc-fk-bas">
        <p className="tc-fk-not">{iptaller ? 'İptal edilen kayıtlar toplamlara girmez.' : `Girilen tüm satış, alış, tahsilat ve ödemeler. ${yetki.yaz ? 'Düzeltmek için satıra tıklayın.' : 'Ayrıntı için satıra tıklayın.'}`}</p>
        <Dugme
          simge="download" disabled={(iptaller ? iptalSayisi ?? 0 : tx.length) === 0}
          onClick={() => { if (iptaller && iptal.data) csvIndir('finans-iptal-edilenler', IPTAL_CSV_BASLIKLARI, iptalCsvSatirlari(iptalSatirlari(finans.V, iptal.data, ''))); else csvIndir('finans-kayitlar', CSV_BASLIKLARI, kayitCsvSatirlari(tx, no)); }}
        >
          Excel'e aktar
        </Dugme>
      </div>
      <div className="tc-fk-arac">
        <div className="tc-fk-cipler" role="group" aria-label="Kayıt süzgeci">
          {KAYIT_SUZGECLERI.map(([k, b]) => (
            <Dugme key={k} aria-pressed={!iptaller && suzgec === k} onClick={() => { iptallerYaz(false); suzgecYaz(k); sinirYaz(ILK_SINIR); }}>
              {b} <span className="tc-fk-sayi">{sayilar[k]}</span>
            </Dugme>
          ))}
          <Dugme aria-pressed={iptaller} onClick={() => { iptallerYaz(true); sinirYaz(ILK_SINIR); }}>
            İptal edilen {iptalSayisi !== null && <span className="tc-fk-sayi">{iptalSayisi}</span>}
          </Dugme>
        </div>
        <div className="tc-fk-arama">
          <Girdi
            etiket="Kayıtlarda ara" type="search" placeholder={iptaller ? 'Cari, fatura no, tür veya iptal nedeni ara' : 'Cari, fatura no, açıklama veya kategori ara'} autoComplete="off"
            value={arama} onChange={(o) => { aramaYaz(o.target.value); sinirYaz(ILK_SINIR); }}
          />
        </div>
      </div>
      {iptaller && iptal.isPending && <DurumKutusu durum="yukleniyor" />}
      {iptaller && iptal.isError && <DurumKutusu durum="hata" hata={iptal.error} mesaj="İptal edilen kayıtlar alınamadı." yenile={() => { void iptal.refetch(); }} />}
      {iptaller && iptal.data && <IptalEdilenler satirlar={iptalListesi.slice(0, sinir)} />}
      {!iptaller && <Kart>
        {gorunen.length === 0 ? (
          <DurumKutusu durum="bos" mesaj="Bu filtrede kayıt yok." />
        ) : (
          <div className="tc-tablo-kap">
            <table className="tc-tablo" aria-label="Kayıtlar">
              <thead>
                <tr>
                  {/* Tablette sığmayan sütunlar yana kayar; tutar ve durum kaydırmadan görünür. */}
                  <th scope="col">Tarih</th><th scope="col">Cari</th><th scope="col" className="tc-tablo-sag">Tutar (KDV dahil)</th><th scope="col">Durum</th>
                  <th scope="col">Fatura no</th><th scope="col">Açıklama</th><th scope="col">Kategori</th><th scope="col">{KAYIT_IZI_BASLIGI}</th>
                </tr>
              </thead>
              <tbody>
                {aylaraBol(gorunen).map((g) => (
                  <Fragment key={g.ay}>
                    <tr className="tc-fk-grup"><td colSpan={8}>{g.baslik}</td></tr>
                    {g.satirlar.map((t) => {
                      const yol = firmaYolu(t);
                      const d = kayitDurumu(t, bugun);
                      const fno = no(t);
                      return (
                        <tr
                          key={t.id} className="tc-tablo-secilir" tabIndex={0} onClick={() => sec(t)}
                          onKeyDown={(o) => { if (o.target === o.currentTarget && (o.key === 'Enter' || o.key === ' ')) { o.preventDefault(); sec(t); } }}
                        >
                          <td className="tc-tablo-kirilmaz">{kisaTarih(t.date)}</td>
                          <td className="tc-fk-yazi">{yol ? <Link to={yol} onClick={(o) => o.stopPropagation()}>{t.party}</Link> : t.party}</td>
                          <td className="tc-tablo-sag mono tc-tablo-kirilmaz">
                            <span className={t.type === 'gelir' ? 'tc-fk-arti' : undefined}>{t.type === 'gider' ? '−' : '+'}{tl(Math.abs(isaretliTutar(t)))}</span>
                          </td>
                          <td><Rozet ton={d.ton}>{d.metin}</Rozet></td>
                          <td className="mono tc-tablo-kirilmaz">{fno ?? YOK}</td>
                          {/* Açıklamasız belgede motorun açıklaması numaranın kendisidir; yan yana iki kez yazılmaz. */}
                          <td className="tc-fk-yazi">{t.desc === fno ? '' : t.desc ?? ''}</td>
                          <td><Rozet ton="bilgi">{kategoriEtiketi(t)}</Rozet></td>
                          <td><KayitIziHucresi iz={kayitIzi(finans.V, t)} /></td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Kart>}
      {kalan > 0 && (
        <div className="tc-fk-daha">
          <Dugme onClick={() => sinirYaz((s) => s + SINIR_ADIMI)}>Daha fazla göster ({kalan})</Dugme>
        </div>
      )}
      {secili !== null && <KayitPenceresi key={secili} txId={secili} finans={finans} yetki={yetki} kapat={() => seciliYaz(null)} />}
    </div>
  );
}
