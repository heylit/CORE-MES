import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { isHatalari } from '#paylasilan/imza-yetkisi-denetim.ts';
import type { ImzaRevizyonu, ImzaYetkileriCevabi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { Bant, Dugme, DurumKutusu, FiltreCipleri, Rozet, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { ButunIsler } from './ButunIsler.tsx';
import { KimImzalar } from './KimImzalar.tsx';
import { KurallarVeGecmis } from './KurallarVeGecmis.tsx';
import { RolYetkileri } from './RolYetkileri.tsx';
import { TaslakEkrani } from './TaslakEkrani.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { matrisPdfi } from './cikti.ts';
import { useImzaYazma } from './yazma.ts';
import './imza-yetkileri.css';

const GORUNUMLER = [{ deger: 'kim', baslik: 'Kim imzalar?' }, { deger: 'rol', baslik: 'Benim yetkilerim' }, { deger: 'tablo', baslik: 'Bütün işler' }] as const;

type Gosterilen = 'taslak' | 'bekleyen';

function RevizyonGorunumu({ r, bekliyor, eylem }: { r: ImzaRevizyonu; bekliyor: boolean; eylem: ReactNode }) {
  // Görünüm ve seçili iş adreste durur: tablodan işe geçen kişi geri tuşuyla tabloya döner, bağlantı paylaşılabilir.
  const [adres, adresYaz] = useSearchParams();
  const gorunum = GORUNUMLER.find((g) => g.deger === adres.get('gorunum'))?.deger ?? 'kim';
  const secili = r.isler.find((i) => String(i.id) === adres.get('is')) ?? null;
  const git = (p: Record<string, string>) => { adresYaz({ ...(bekliyor ? { revizyon: 'bekleyen' } : {}), ...p }); };
  const isAc = (id: number) => { git({ is: String(id) }); };
  const kaynak = { r, bekliyor };
  const kunye = [r.belgeNo, `revizyon ${String(r.no)}`, r.yururluk === null ? null : tarihMetni(r.yururluk), r.kurulKararNo === null ? null : `kurul kararı ${r.kurulKararNo}`];
  return (
    <div className="iy">
      <div className="iy-ust">
        <p className="iy-kunye">
          {bekliyor ? <Rozet ton="uyari">Yürürlükte değil</Rozet> : <Rozet ton="tamam">Yürürlükte</Rozet>}
          <span>{kunye.filter((m) => m !== null).join(', ')}. {bekliyor ? 'Yönetim Kurulu kararı ve yürürlük günü gelmeden kullanılmaz.' : 'Bu sayfa yalnız bilgi verir, onayı durdurmaz.'}</span>
        </p>
        {eylem}
      </div>
      <FiltreCipleri etiket="Görünüm" secenekler={GORUNUMLER} secili={gorunum} sec={(g) => { git(g === 'kim' ? (secili ? { is: String(secili.id) } : {}) : { gorunum: g }); }} />
      {gorunum === 'kim' && <KimImzalar kaynak={kaynak} secili={secili} sec={isAc} />}
      {gorunum === 'rol' && <RolYetkileri kaynak={kaynak} isAc={isAc} />}
      {gorunum === 'tablo' && <ButunIsler isler={r.isler} isAc={isAc} belge={matrisPdfi(kaynak)} />}
      <KurallarVeGecmis r={r} />
    </div>
  );
}

function DuzenlemeEylemleri({ duzenleme, bosMu, goster }: { duzenleme: NonNullable<ImzaYetkileriCevabi['duzenleme']>; bosMu: boolean; goster: (g: Gosterilen) => void }) {
  const { bildir } = useBildirim();
  const yaz = useImzaYazma();
  const [mesgul, mesgulYaz] = useState(false);
  const eksik = duzenleme.taslak?.isler.filter((i) => isHatalari(i).length > 0).length ?? 0;
  const taslakAc = () => {
    mesgulYaz(true);
    yaz('/taslak').then(() => { goster('taslak'); }, (e: unknown) => { bildir('hata', hataIletisi(e, 'Taslak açılamadı.')); }).finally(() => { mesgulYaz(false); });
  };
  return (
    <div className="iy-eylemler">
      {duzenleme.taslak !== null
        ? <Dugme simge="edit" onClick={() => { goster('taslak'); }}>{eksik > 0 ? `Taslakta ${String(eksik)} iş eksik, tamamla` : 'Taslağı aç'}</Dugme>
        : <Dugme simge="edit" yukleniyor={mesgul} onClick={taslakAc}>{bosMu && duzenleme.bekleyen === null ? 'Taslak oluştur' : 'Düzenle'}</Dugme>}
    </div>
  );
}

// 4674: bilgi sayfası; kimseye yetki vermez, hiçbir onayı durdurmaz.
export function ImzaYetkileri() {
  const [adres, adresYaz] = useSearchParams();
  const d = useQuery({ queryKey: anahtarlar.yetkiler, queryFn: () => api.get<ImzaYetkileriCevabi>('/imza-yetkileri') });
  if (d.isError) return <DurumKutusu durum="hata" hata={d.error} yenile={() => { void d.refetch(); }} />;
  if (d.isPending) return <DurumKutusu durum="yukleniyor" />;
  const { yururlukte, duzenleme } = d.data;
  const goster = (g: Gosterilen | null) => { adresYaz(g === null ? {} : { revizyon: g }); };
  const istenen = adres.get('revizyon');
  const taslak = duzenleme?.taslak ?? null;
  const bekleyen = duzenleme?.bekleyen ?? null;
  if (taslak !== null && istenen === 'taslak') return <TaslakEkrani key={taslak.id} taslak={taslak} onceki={bekleyen ?? yururlukte} don={() => { goster(null); }} />;
  const eylem = duzenleme === undefined ? null : <DuzenlemeEylemleri duzenleme={duzenleme} bosMu={yururlukte === null} goster={goster} />;
  if (bekleyen !== null && istenen === 'bekleyen') {
    return (
      <>
        <Bant rol="note" eylem={<Dugme onClick={() => { goster(null); }}>Yürürlüktekine dön</Dugme>}>Bu revizyon yürürlükte değil; yalnız düzenleme yetkisi olanlar görür.</Bant>
        <RevizyonGorunumu r={bekleyen} bekliyor eylem={eylem} />
      </>
    );
  }
  return (
    <>
      {bekleyen !== null && (
        <Bant rol="note" eylem={<Dugme onClick={() => { goster('bekleyen'); }}>Revizyon {bekleyen.no}: göster</Dugme>}>
          Yürürlüğe girmemiş bir revizyon var; onu yalnız düzenleme yetkisi olanlar görür.
        </Bant>
      )}
      {yururlukte === null ? (
        <div className="iy-bos"><DurumKutusu durum="bos" mesaj="Yürürlükte imza yetkileri yok"><p>Yönetim Kurulu kararı girilen revizyon yürürlük tarihinde burada görünür.</p>{eylem}</DurumKutusu></div>
      ) : <RevizyonGorunumu r={yururlukte} bekliyor={false} eylem={eylem} />}
    </>
  );
}
